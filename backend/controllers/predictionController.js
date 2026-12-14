const Order = require('../models/Order');
const Expense = require('../models/Expense');
const Store = require('../models/Store');
const { forecastSeries, linearFit } = require('../utils/forecasting');

// Repeating cycle the seasonal model looks for: day-of-week for daily data, month-of-year for monthly.
const SEASON_LENGTH = { daily: 7, weekly: null, monthly: 12 };

const monthKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const monthLabel = (d) => d.toLocaleDateString('en', { month: 'long', year: 'numeric' });

// A month's target = what the trend of the complete months before it projected.
// `ahead` skips months (1 = target for the month after `key`). With one earlier month the target is
// simply "match that month"; null only when there is no earlier data at all.
function monthTargets(historical, key, ahead = 0) {
  const prior = historical.filter((h) => h.key < key);
  if (!prior.length) return null;
  const at = (field) => Math.round(forecastSeries(prior.map((h) => h[field]), ahead + 1, SEASON_LENGTH.monthly).values[ahead]);
  const revenue = at('revenue');
  const expenses = at('expenses');
  return { revenue, expenses, profit: revenue - expenses, orders: at('orders') };
}

// Compares actuals to targets; expenses are a ceiling (staying under it counts as achieved).
function scoreTargets(targets, actual, paceRatio = 1) {
  if (!targets) return null;
  const metrics = ['revenue', 'expenses', 'profit', 'orders'].map((metric) => {
    const target = targets[metric];
    const value = actual?.[metric] || 0;
    const pacedTarget = target * paceRatio;
    const achieved = metric === 'expenses' ? value <= pacedTarget : value >= pacedTarget;
    const pct = target > 0 ? Math.round((value / target) * 1000) / 10 : null;
    return { metric, target, actual: value, pct, achieved };
  });
  return { metrics, achieved: metrics.filter((m) => m.achieved).length, total: metrics.length };
}

// Previous month: met or missed. Current month: progress vs expected pace. Next month: the new targets.
function buildTargetTracking(historical, now) {
  const prevDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const nextDate = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const curKey = monthKey(now);
  const prevKey = monthKey(prevDate);
  const row = (key) => historical.find((h) => h.key === key);

  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const pace = now.getDate() / daysInMonth;

  return {
    previous: { key: prevKey, label: monthLabel(prevDate), ...scoreTargets(monthTargets(historical, prevKey), row(prevKey)) },
    current: {
      key: curKey,
      label: monthLabel(now),
      daysElapsed: now.getDate(),
      daysInMonth,
      ...scoreTargets(monthTargets(historical, curKey), row(curKey), pace),
    },
    next: { key: monthKey(nextDate), label: monthLabel(nextDate), targets: monthTargets(historical, curKey, 1) },
    // Every complete month that had a target, newest first: was it achieved?
    history: historical
      .filter((h) => h.key < curKey)
      .map((h) => {
        const [y, m] = h.key.split('-').map(Number);
        return { key: h.key, label: monthLabel(new Date(y, m - 1, 1)), ...scoreTargets(monthTargets(historical, h.key), h) };
      })
      .filter((h) => h.metrics)
      .reverse(),
  };
}

// Helper: group orders by period
async function aggregateByPeriod(storeFilter, startDate, periodType) {
  let groupId;
  if (periodType === 'daily') {
    groupId = {
      year: { $year: '$createdAt' },
      month: { $month: '$createdAt' },
      day: { $dayOfMonth: '$createdAt' },
    };
  } else if (periodType === 'weekly') {
    groupId = {
      year: { $isoWeekYear: '$createdAt' },
      week: { $isoWeek: '$createdAt' },
    };
  } else {
    groupId = {
      year: { $year: '$createdAt' },
      month: { $month: '$createdAt' },
    };
  }

  return Order.aggregate([
    {
      $match: {
        ...storeFilter,
        orderStatus: { $nin: ['cancelled'] },
        createdAt: { $gte: startDate },
      },
    },
    {
      $group: {
        _id: groupId,
        revenue: { $sum: '$totalAmount' },
        orders: { $sum: 1 },
        items: { $sum: { $cond: [{ $isArray: '$items' }, { $size: '$items' }, 0] } },
      },
    },
    { $sort: { '_id.year': 1, '_id.month': 1, '_id.day': 1, '_id.week': 1 } },
  ]);
}

async function aggregateExpensesByPeriod(storeFilter, startDate, periodType) {
  let groupId;
  if (periodType === 'daily') {
    groupId = { year: { $year: '$date' }, month: { $month: '$date' }, day: { $dayOfMonth: '$date' } };
  } else if (periodType === 'weekly') {
    groupId = { year: { $isoWeekYear: '$date' }, week: { $isoWeek: '$date' } };
  } else {
    groupId = { year: { $year: '$date' }, month: { $month: '$date' } };
  }

  return Expense.aggregate([
    { $match: { ...storeFilter, date: { $gte: startDate } } },
    { $group: { _id: groupId, expenses: { $sum: '$amount' } } },
    { $sort: { '_id.year': 1, '_id.month': 1, '_id.day': 1, '_id.week': 1 } },
  ]);
}

function buildPeriodKey(id, periodType) {
  if (periodType === 'daily') return `${id.year}-${String(id.month).padStart(2, '0')}-${String(id.day).padStart(2, '0')}`;
  if (periodType === 'weekly') return `${id.year}-W${String(id.week).padStart(2, '0')}`;
  return `${id.year}-${String(id.month).padStart(2, '0')}`;
}

function buildPeriodLabel(id, periodType) {
  if (periodType === 'daily') {
    const d = new Date(id.year, id.month - 1, id.day);
    return d.toLocaleDateString('en', { day: 'numeric', month: 'short' });
  }
  if (periodType === 'weekly') return `W${id.week} '${String(id.year).slice(-2)}`;
  const d = new Date(id.year, id.month - 1, 1);
  return d.toLocaleDateString('en', { month: 'short', year: '2-digit' });
}

// Calendar id for a date in the same shape the aggregations group by (ISO weeks for weekly).
function periodId(date, periodType) {
  if (periodType === 'daily') return { year: date.getFullYear(), month: date.getMonth() + 1, day: date.getDate() };
  if (periodType === 'weekly') {
    const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
    const dow = d.getUTCDay() || 7;
    d.setUTCDate(d.getUTCDate() + 4 - dow); // Thursday decides the ISO year
    const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    return { year: d.getUTCFullYear(), week: Math.ceil(((d - yearStart) / 86400000 + 1) / 7) };
  }
  return { year: date.getFullYear(), month: date.getMonth() + 1 };
}

// Moves a date by n periods.
function shiftPeriod(date, periodType, n) {
  if (periodType === 'daily') return new Date(date.getFullYear(), date.getMonth(), date.getDate() + n);
  if (periodType === 'weekly') return new Date(date.getFullYear(), date.getMonth(), date.getDate() + 7 * n);
  return new Date(date.getFullYear(), date.getMonth() + n, 1);
}

// Revenue/expense history + model-selected forecast. Shared by the predictions page and AI insights.
async function buildSalesForecast(storeFilter, { months = 12, period = 'monthly' } = {}, now = new Date()) {
  let startDate;
  let forecastPeriods;
  if (period === 'daily') {
    startDate = new Date(now.getTime() - Number(months) * 30 * 24 * 60 * 60 * 1000);
    forecastPeriods = 7;
  } else if (period === 'weekly') {
    startDate = new Date(now.getTime() - Number(months) * 30 * 24 * 60 * 60 * 1000);
    forecastPeriods = 4;
  } else {
    startDate = new Date(now.getFullYear(), now.getMonth() - Number(months), 1);
    forecastPeriods = 3;
  }

  const [revenueAgg, expenseAgg] = await Promise.all([
    aggregateByPeriod(storeFilter, startDate, period),
    aggregateExpensesByPeriod(storeFilter, startDate, period),
  ]);

  const dataMap = new Map();
  const rowFor = (id) => {
    const key = buildPeriodKey(id, period);
    if (!dataMap.has(key)) dataMap.set(key, { key, label: buildPeriodLabel(id, period), revenue: 0, orders: 0, expenses: 0, profit: 0 });
    return dataMap.get(key);
  };
  revenueAgg.forEach((r) => { const row = rowFor(r._id); row.revenue = r.revenue || 0; row.orders = r.orders || 0; });
  expenseAgg.forEach((e) => { rowFor(e._id).expenses = e.expenses || 0; });

  // Periods with no sales are real zeros, not missing points — fill them from the first data point
  // to now so the models see true spacing (a quiet month must not vanish from the series).
  const curKey = buildPeriodKey(periodId(now, period), period);
  const firstKey = [...dataMap.keys()].sort()[0];
  if (firstKey) {
    for (let i = 0; ; i--) {
      const id = periodId(shiftPeriod(now, period, i), period);
      const key = buildPeriodKey(id, period);
      if (key < firstKey) break;
      rowFor(id);
    }
  }

  const historical = [...dataMap.values()].sort((a, b) => a.key.localeCompare(b.key));
  historical.forEach((h) => { h.profit = h.revenue - h.expenses; });

  // Train on complete periods only — today's / this week's / this month's partial numbers would
  // read as a collapse — then forecast one extra step to cover the current period and drop it.
  const training = historical.filter((h) => h.key < curKey);
  const season = SEASON_LENGTH[period];
  const run = (field) => {
    const f = forecastSeries(training.map((h) => h[field]), forecastPeriods + 1, season);
    return { ...f, values: f.values.slice(1), lower: f.lower.slice(1), upper: f.upper.slice(1) };
  };
  const rev = run('revenue');
  const exp = run('expenses');
  const ord = run('orders');

  const predictions = Array.from({ length: forecastPeriods }, (_, i) => {
    const id = periodId(shiftPeriod(now, period, i + 1), period);
    const revenue = Math.round(rev.values[i]);
    const expenses = Math.round(exp.values[i]);
    return {
      key: buildPeriodKey(id, period),
      label: buildPeriodLabel(id, period),
      revenue,
      revenueLow: Math.round(rev.lower[i]),
      revenueHigh: Math.round(rev.upper[i]),
      expenses,
      orders: Math.round(ord.values[i]),
      profit: revenue - expenses,
      isPrediction: true,
    };
  });

  // Growth: last 3 complete periods vs the 3 before them
  const recent = training.slice(-3);
  const older = training.slice(-6, -3);
  const avg = (rows) => rows.reduce((s, h) => s + h.revenue, 0) / (rows.length || 1);
  const growthRate = older.length && avg(older) > 0 ? ((avg(recent) - avg(older)) / avg(older)) * 100 : 0;
  const trend = growthRate > 5 ? 'up' : growthRate < -5 ? 'down' : 'stable';

  const totalRevenue = historical.reduce((s, h) => s + h.revenue, 0);
  const totalExpenses = historical.reduce((s, h) => s + h.expenses, 0);
  const avgRevenue = Math.round(avg(training.length ? training : historical));
  const nextPrediction = predictions[0]?.revenue || 0;
  const revFit = linearFit(training.map((h) => h.revenue));
  const expFit = linearFit(training.map((h) => h.expenses));

  return {
    historical,
    predictions,
    period,
    trend,
    growthRate: Math.round(growthRate * 10) / 10,
    model: { ...rev.model, completePeriods: training.length },
    summary: {
      totalRevenue,
      totalExpenses,
      avgMonthlyRevenue: avgRevenue,
      nextMonthPrediction: nextPrediction,
      nextLow: predictions[0]?.revenueLow || 0,
      nextHigh: predictions[0]?.revenueHigh || 0,
      predictedGrowth: Math.round(((nextPrediction - avgRevenue) / (avgRevenue || 1)) * 1000) / 10,
    },
    regression: { revenueSlope: Math.round(revFit.slope), expenseSlope: Math.round(expFit.slope) },
    targetTracking: period === 'monthly' ? buildTargetTracking(historical, now) : null,
  };
}

// Managers only see their own store
async function storeFilterFor(user) {
  if (user.role !== 'manager') return {};
  const store = await Store.findOne({ managerId: user._id });
  return store ? { storeId: store._id } : {};
}

// @desc    Get sales predictions (supports daily/weekly/monthly)
// @route   GET /api/predictions/sales
// @access  Private/Admin/Manager
const getSalesPredictions = async (req, res, next) => {
  try {
    const { months = 12, period = 'monthly' } = req.query;
    if (!['daily', 'weekly', 'monthly'].includes(period)) { res.status(400); throw new Error('Invalid period'); }
    res.json(await buildSalesForecast(await storeFilterFor(req.user), { months, period }));
  } catch (error) { next(error); }
};

module.exports = { getSalesPredictions, buildTargetTracking, buildSalesForecast, storeFilterFor, periodId };
