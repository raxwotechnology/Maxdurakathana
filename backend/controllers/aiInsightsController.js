const Order = require('../models/Order');
const Product = require('../models/Product');
const SocialMetric = require('../models/SocialMetric');
const MarketingCampaign = require('../models/MarketingCampaign');
const { buildSalesForecast, storeFilterFor } = require('./predictionController');

const DAY = 24 * 60 * 60 * 1000;
const rs = (n) => `Rs. ${Math.round(n).toLocaleString('en')}`;
const pct = (a, b) => (b > 0 ? Math.round(((a - b) / b) * 1000) / 10 : null);

// Units sold per product in the last 30 days vs the 30 before, joined with current stock.
async function productVelocity(storeFilter, now) {
  const since = new Date(now - 60 * DAY);
  const cut = new Date(now - 30 * DAY);
  const sold = await Order.aggregate([
    { $match: { ...storeFilter, orderStatus: { $nin: ['cancelled'] }, createdAt: { $gte: since } } },
    { $unwind: '$items' },
    { $group: {
      _id: '$items.productId',
      name: { $last: '$items.name' },
      units30: { $sum: { $cond: [{ $gte: ['$createdAt', cut] }, '$items.quantity', 0] } },
      unitsPrev30: { $sum: { $cond: [{ $lt: ['$createdAt', cut] }, '$items.quantity', 0] } },
      revenue30: { $sum: { $cond: [{ $gte: ['$createdAt', cut] }, { $multiply: ['$items.quantity', '$items.price'] }, 0] } },
    } },
  ]);

  const products = await Product.find({ _id: { $in: sold.map((s) => s._id) } }).select('name stock price status').lean();
  const byId = new Map(products.map((p) => [String(p._id), p]));
  const rows = sold
    .map((s) => ({ ...s, product: byId.get(String(s._id)) }))
    .filter((s) => s.product);

  const stockOutRisks = rows
    .filter((r) => r.units30 > 0)
    .map((r) => {
      const perDay = r.units30 / 30;
      const daysLeft = Math.floor(r.product.stock / perDay);
      return {
        productId: r._id,
        name: r.product.name || r.name,
        stock: r.product.stock,
        soldLast30: r.units30,
        perDay: Math.round(perDay * 10) / 10,
        daysLeft,
        stockOutDate: new Date(now.getTime() + daysLeft * DAY),
        reorderQty: Math.max(0, Math.ceil(perDay * 30 - r.product.stock)), // 30 days of cover
      };
    })
    .filter((r) => r.daysLeft <= 30)
    .sort((a, b) => a.daysLeft - b.daysLeft)
    .slice(0, 10);

  const topProducts = rows
    .filter((r) => r.revenue30 > 0)
    .sort((a, b) => b.revenue30 - a.revenue30)
    .slice(0, 5)
    .map((r) => ({ productId: r._id, name: r.product.name || r.name, units: r.units30, revenue: Math.round(r.revenue30), growth: pct(r.units30, r.unitsPrev30) }));

  // In stock but not sold for 60 days — cash tied up on the shelf
  const slowDocs = await Product.find({ ...storeFilter, status: 'active', stock: { $gt: 0 }, _id: { $nin: rows.map((r) => r._id) } })
    .select('name stock price').sort({ stock: -1 }).limit(50).lean();
  const slowMovers = slowDocs
    .map((p) => ({ productId: p._id, name: p.name, stock: p.stock, stockValue: Math.round(p.stock * (p.price || 0)) }))
    .sort((a, b) => b.stockValue - a.stockValue)
    .slice(0, 5);

  return { stockOutRisks, topProducts, slowMovers, slowMoverValue: slowDocs.reduce((s, p) => s + p.stock * (p.price || 0), 0) };
}

// Turns the numbers into prioritised, actionable suggestions.
function buildSuggestions({ forecast, inventory, social, campaigns }) {
  const out = [];
  const add = (severity, area, title, detail, action) => out.push({ severity, area, title, detail, action });

  // Sales forecast vs last complete month
  const complete = forecast.historical.filter((h) => h.key < forecast.targetTracking?.current.key);
  const last = complete[complete.length - 1];
  const next = forecast.predictions[0];
  if (last && next && last.revenue > 0) {
    const change = pct(next.revenue, last.revenue);
    if (change <= -10) add('warning', 'Sales', `Revenue forecast to fall ${Math.abs(change)}% next month`, `${forecast.model.name} projects ${rs(next.revenue)} for ${next.label} vs ${rs(last.revenue)} in ${last.label}.`, 'Plan a promotion or voucher campaign now to lift demand before the dip.');
    else if (change >= 10) add('opportunity', 'Sales', `Revenue forecast to grow ${change}% next month`, `Projected ${rs(next.revenue)} for ${next.label} (range ${rs(next.revenueLow)}–${rs(next.revenueHigh)}).`, 'Stock up on top sellers and schedule enough staff for the extra demand.');
  }

  // This month's target pace
  const cur = forecast.targetTracking?.current;
  const revenue = cur?.metrics?.find((m) => m.metric === 'revenue');
  if (revenue) {
    const daysLeft = cur.daysInMonth - cur.daysElapsed;
    const gap = revenue.target - revenue.actual;
    if (!revenue.achieved && gap > 0) {
      add('critical', 'Sales', `${cur.label} is behind its revenue target`, `${rs(revenue.actual)} of ${rs(revenue.target)} after ${cur.daysElapsed} days (${revenue.pct ?? 0}%).`, daysLeft > 0 ? `Sell about ${rs(gap / daysLeft)} per day for the remaining ${daysLeft} days to hit the target.` : 'Review what held sales back before setting next month\'s plan.');
    } else if (revenue.achieved) {
      add('opportunity', 'Sales', `${cur.label} is on track for its revenue target`, `${rs(revenue.actual)} so far against a ${rs(revenue.target)} target.`, 'Keep the current pace; consider a stretch goal of +10%.');
    }
    const expenses = cur.metrics.find((m) => m.metric === 'expenses');
    if (expenses && !expenses.achieved) add('warning', 'Finance', 'Expenses are running above plan', `${rs(expenses.actual)} spent vs a paced limit of ${rs(expenses.target * (cur.daysElapsed / cur.daysInMonth))}.`, 'Review the Expenses page for avoidable costs this month.');
  }
  const prev = forecast.targetTracking?.previous;
  if (prev?.metrics && !prev.metrics[0].achieved) {
    add('warning', 'Sales', `${prev.label} missed its revenue target`, `${rs(prev.metrics[0].actual)} vs ${rs(prev.metrics[0].target)} target (${prev.achieved}/${prev.total} goals met).`, 'Compare top products and campaigns against the month before to find what dropped.');
  }
  if (forecast.regression.expenseSlope > 0 && forecast.regression.expenseSlope > forecast.regression.revenueSlope) {
    add('warning', 'Finance', 'Costs are growing faster than revenue', `Expenses trend +${rs(forecast.regression.expenseSlope)}/period vs revenue ${forecast.regression.revenueSlope >= 0 ? '+' : ''}${rs(forecast.regression.revenueSlope)}/period.`, 'Profit margin will shrink if this continues — cap discretionary spending.');
  }

  // Inventory
  const urgent = inventory.stockOutRisks.filter((r) => r.daysLeft <= 7);
  if (urgent.length) {
    add('critical', 'Inventory', `${urgent.length} product${urgent.length > 1 ? 's' : ''} will run out within 7 days`, urgent.slice(0, 3).map((r) => `${r.name} (${r.daysLeft}d left)`).join(', '), `Reorder now — suggested quantities are in the stock-out table below.`);
  } else if (inventory.stockOutRisks.length) {
    add('warning', 'Inventory', `${inventory.stockOutRisks.length} products will run out this month`, inventory.stockOutRisks.slice(0, 3).map((r) => `${r.name} (${r.daysLeft}d)`).join(', '), 'Place supplier orders this week to avoid lost sales.');
  }
  if (inventory.slowMovers.length && inventory.slowMoverValue > 0) {
    add('info', 'Inventory', `${rs(inventory.slowMoverValue)} tied up in stock with no sales for 60 days`, `Biggest: ${inventory.slowMovers.slice(0, 3).map((p) => p.name).join(', ')}.`, 'Bundle or discount these items to free up cash.');
  }
  const rising = inventory.topProducts.find((p) => p.growth !== null && p.growth >= 25);
  if (rising) add('opportunity', 'Inventory', `${rising.name} demand is up ${rising.growth}%`, `${rising.units} units sold in the last 30 days (${rs(rising.revenue)}).`, 'Feature it in ads and keep extra stock on hand.');

  // Social
  const latestByPlatform = {};
  social.forEach((m) => { (latestByPlatform[m.platform] ||= []).push(m); });
  let best = null;
  Object.entries(latestByPlatform).forEach(([platform, rows]) => {
    const [cur2, prev2] = rows.slice(-2).reverse();
    const rate = (m) => (m?.reach > 0 ? m.engagements / m.reach : null);
    const name = platform.charAt(0).toUpperCase() + platform.slice(1);
    if (rate(cur2) !== null && rate(prev2) !== null && rate(cur2) < rate(prev2) * 0.8) {
      add('warning', 'Social', `${name} engagement dropped ${Math.round((1 - rate(cur2) / rate(prev2)) * 100)}%`, `${(rate(cur2) * 100).toFixed(1)}% engagement in ${cur2.period} vs ${(rate(prev2) * 100).toFixed(1)}% in ${prev2.period}.`, 'Post more short videos and reply to comments within the first hour.');
    }
    if (prev2 && cur2.followers < prev2.followers) add('warning', 'Social', `${name} lost followers`, `${cur2.followers.toLocaleString()} in ${cur2.period}, down from ${prev2.followers.toLocaleString()}.`, 'Check recent posts for what caused unfollows; run a giveaway to recover.');
    if (rate(cur2) !== null && (!best || rate(cur2) > best.rate)) best = { name, rate: rate(cur2) };
  });
  // Only meaningful when there is something to compare against
  if (best && Object.keys(latestByPlatform).length > 1) add('opportunity', 'Social', `${best.name} has your best engagement (${(best.rate * 100).toFixed(1)}%)`, 'Your audience responds most on this platform.', `Shift more of your content and ad budget to ${best.name}.`);
  if (!social.length) add('info', 'Social', 'No social media data yet', 'Social growth and engagement are not being tracked.', 'Add monthly numbers in the Social Media tab (or connect YouTube) to unlock social insights.');

  // Campaigns
  const losing = campaigns.filter((c) => c.status === 'active' && c.spend > 0 && c.revenue < c.spend);
  if (losing.length) add('warning', 'Marketing', `${losing.length} active campaign${losing.length > 1 ? 's are' : ' is'} losing money`, losing.slice(0, 3).map((c) => `${c.name} (ROI ${Math.round(((c.revenue - c.spend) / c.spend) * 100)}%)`).join(', '), 'Pause or rework these and move the budget to your best channel.');
  const channels = {};
  campaigns.forEach((c) => { const ch = (channels[c.channel] ||= { spend: 0, revenue: 0 }); ch.spend += c.spend || 0; ch.revenue += c.revenue || 0; });
  const bestChannel = Object.entries(channels).filter(([, v]) => v.spend > 0).sort((a, b) => b[1].revenue / b[1].spend - a[1].revenue / a[1].spend)[0];
  if (bestChannel && bestChannel[1].revenue > bestChannel[1].spend) {
    add('opportunity', 'Marketing', `${bestChannel[0].charAt(0).toUpperCase() + bestChannel[0].slice(1)} gives the best return`, `ROAS ${(bestChannel[1].revenue / bestChannel[1].spend).toFixed(2)}x across ${rs(bestChannel[1].spend)} spend.`, 'Scale this channel\'s budget gradually while ROAS stays above 2x.');
  }

  if (forecast.model.accuracy !== null && forecast.model.accuracy < 70) {
    add('info', 'Sales', `Forecast accuracy is ${forecast.model.accuracy}%`, 'Sales vary a lot month to month, so forecasts carry a wide range.', 'Accuracy improves automatically as more months of data build up.');
  } else if (forecast.model.completePeriods < 3) {
    add('info', 'Sales', 'Forecasts will sharpen with more history', `Only ${forecast.model.completePeriods} complete month${forecast.model.completePeriods === 1 ? '' : 's'} of sales so far.`, 'Seasonal patterns are detected automatically after 2 years of data.');
  }

  const order = { critical: 0, warning: 1, opportunity: 2, info: 3 };
  return out.sort((a, b) => order[a.severity] - order[b.severity]);
}

// @desc    AI business insights: suggestions, stock-out predictions, top & slow products
// @route   GET /api/predictions/insights
// @access  Private/Admin/Manager (Premium)
const getAIInsights = async (req, res, next) => {
  try {
    const now = new Date();
    const storeFilter = await storeFilterFor(req.user);
    const [forecast, inventory, social, campaigns] = await Promise.all([
      buildSalesForecast(storeFilter, { period: 'monthly' }, now),
      productVelocity(storeFilter, now),
      SocialMetric.find().sort({ period: 1 }).lean(),
      MarketingCampaign.find().lean(),
    ]);
    const suggestions = buildSuggestions({ forecast, inventory, social, campaigns });
    res.json({
      generatedAt: now,
      suggestions,
      counts: suggestions.reduce((acc, s) => ({ ...acc, [s.severity]: (acc[s.severity] || 0) + 1 }), {}),
      forecast: { model: forecast.model, next: forecast.predictions[0] || null, trend: forecast.trend },
      ...inventory,
    });
  } catch (error) { next(error); }
};

module.exports = { getAIInsights, buildSuggestions };
