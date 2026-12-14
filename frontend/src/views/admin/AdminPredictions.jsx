'use client';

import { useState, useEffect } from 'react';
import { Brain, TrendingUp, TrendingDown, Minus, CheckCircle2, XCircle, Target, Crown, Cpu } from 'lucide-react';
import { ResponsiveContainer, ComposedChart, Bar, Area, XAxis, YAxis, Tooltip, CartesianGrid, Legend } from 'recharts';
import DashboardLayout from '../../components/DashboardLayout';
import { adminNavGroups as navItems } from './adminNavItems';
import { getSalesPredictions } from '../../services/api';
import { toast } from 'react-toastify';
import PremiumGate from '../../components/PremiumGate';

const METRIC_LABELS = { revenue: 'Revenue', expenses: 'Expenses', profit: 'Profit', orders: 'Orders' };
const fmtMetric = (metric, v) => (metric === 'orders' ? Number(v).toLocaleString() : `Rs. ${Number(v).toLocaleString()}`);

const TargetRows = ({ metrics }) => (
  <div className="space-y-3">
    {metrics.map((m) => {
      const pct = m.pct ?? 0;
      return (
        <div key={m.metric}>
          <div className="flex items-center justify-between text-xs mb-1">
            <span className="font-bold text-slate-700 flex items-center gap-1.5">
              {m.achieved ? <CheckCircle2 size={14} className="text-emerald-600" /> : <XCircle size={14} className="text-rose-500" />}
              {METRIC_LABELS[m.metric]}{m.metric === 'expenses' && <span className="text-slate-400 font-medium">(limit)</span>}
            </span>
            <span className="text-slate-500">
              <span className="font-bold text-slate-900">{fmtMetric(m.metric, m.actual)}</span> / {fmtMetric(m.metric, m.target)}
            </span>
          </div>
          <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden">
            <div
              className={`h-full rounded-full ${m.achieved ? 'bg-emerald-500' : 'bg-rose-400'}`}
              style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
            />
          </div>
        </div>
      );
    })}
  </div>
);

const NO_HISTORY = <p className="text-xs text-slate-400 m-0">Needs at least one earlier month of sales data to set a target.</p>;
const NO_TARGET_BADGE = <span className="ds-badge ds-badge-slate">NO TARGET</span>;

// Revenue decides the headline result; the rows show every metric.
const ResultBadge = ({ result, live }) => {
  if (!result.metrics) return NO_TARGET_BADGE;
  const ok = result.metrics[0].achieved;
  const text = live ? (ok ? 'ON TRACK' : 'BEHIND TARGET') : (ok ? 'TARGET ACHIEVED' : 'TARGET MISSED');
  return <span className={`ds-badge ${ok ? 'ds-badge-green' : 'ds-badge-red'}`}>{ok ? '✓' : '✗'} {text}</span>;
};

// Last month met/missed, this month's pace, and next month's targets — all derived from the sales trend.
const TargetTracking = ({ tracking }) => {
  const { previous, current, next } = tracking;
  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <div className="ds-card p-5 space-y-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="ds-stat-label m-0">Last Month Result</p>
            <h3 className="text-sm font-bold text-slate-900 m-0 mt-1">{previous.label}</h3>
          </div>
          <ResultBadge result={previous} />
        </div>
        {previous.metrics ? (
          <>
            <TargetRows metrics={previous.metrics} />
            <p className="text-xs text-slate-500 m-0">{previous.achieved} of {previous.total} goals met</p>
          </>
        ) : (
          <p className="text-xs text-slate-400 m-0">
            No target was set for {previous.label} — it is the first month with sales data, so there was nothing earlier to set a target from.
          </p>
        )}
      </div>

      <div className="ds-card p-5 space-y-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="ds-stat-label m-0">This Month Progress</p>
            <h3 className="text-sm font-bold text-slate-900 m-0 mt-1">{current.label}</h3>
          </div>
          <ResultBadge result={current} live />
        </div>
        {current.metrics ? (
          <>
            <TargetRows metrics={current.metrics} />
            <p className="text-xs text-slate-500 m-0">
              Day {current.daysElapsed}/{current.daysInMonth} · {current.achieved} of {current.total} goals on pace so far
            </p>
          </>
        ) : NO_HISTORY}
      </div>

      <div className="ds-card p-5 space-y-4 border-amber-200 bg-amber-50/30">
        <div>
          <p className="ds-stat-label m-0 flex items-center gap-1.5"><Target size={13} /> Next Month Targets</p>
          <h3 className="text-sm font-bold text-slate-900 m-0 mt-1">{next.label}</h3>
        </div>
        {next.targets ? (
          <div className="space-y-2.5">
            {Object.entries(METRIC_LABELS).map(([metric, label]) => (
              <div key={metric} className="flex items-center justify-between text-xs">
                <span className="font-bold text-slate-600">{label}{metric === 'expenses' ? ' (keep under)' : ''}</span>
                <span className="font-bold text-slate-900">{fmtMetric(metric, next.targets[metric])}</span>
              </div>
            ))}
            <p className="text-xs text-slate-500 m-0 pt-2 border-t border-amber-100">
              Targets the business must work towards, projected from the revenue &amp; expense trend.
            </p>
          </div>
        ) : NO_HISTORY}
      </div>

      <div className="ds-card p-5 lg:col-span-3">
        <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider m-0 mb-3 pb-2 border-b border-slate-100">
          Target Achievement History
        </h3>
        {tracking.history?.length ? (
          <div className="overflow-x-auto">
            <table className="ds-table">
              <thead>
                <tr>{['Month', 'Revenue (actual / target)', 'Expenses', 'Profit', 'Orders', 'Goals Met', 'Result'].map((h) => <th key={h}>{h}</th>)}</tr>
              </thead>
              <tbody>
                {tracking.history.map((h) => (
                  <tr key={h.key}>
                    <td className="text-xs font-bold text-slate-900">{h.label}</td>
                    {h.metrics.map((m) => (
                      <td key={m.metric} className={`text-xs ${m.achieved ? 'text-emerald-700' : 'text-rose-600'}`}>
                        {m.achieved ? '✓' : '✗'} {fmtMetric(m.metric, m.actual)}
                        <span className="text-slate-400"> / {fmtMetric(m.metric, m.target)}</span>
                      </td>
                    ))}
                    <td className="text-xs font-bold">{h.achieved}/{h.total}</td>
                    <td><ResultBadge result={h} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-xs text-slate-400 m-0">
            Results appear here once a full month with a target has finished. {current.label}&apos;s result will be recorded when the month ends.
          </p>
        )}
      </div>
    </div>
  );
};

const PERIOD_OPTIONS = [
  { key: 'daily', label: 'Daily', icon: '' },
  { key: 'weekly', label: 'Weekly', icon: '' },
  { key: 'monthly', label: 'Monthly', icon: '' },
];

export const PredictionsBody = () => {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [period, setPeriod] = useState('monthly');

  useEffect(() => {
    const fetch = async () => {
      try {
        setLoading(true);
        const res = await getSalesPredictions({ months: 12, period });
        setData(res.data);
      } catch (err) {
        toast.error(err.response?.data?.message || 'Failed to load predictions');
      } finally {
        setLoading(false);
      }
    };
    fetch();
  }, [period]);

  if (loading) {
    return (
      <>
        <div className="flex items-center justify-center min-h-[400px] text-slate-400">
          <div className="text-center">
            <Brain size={48} className="text-brand-fuchsia mb-4 mx-auto animate-pulse" />
            <p className="text-xs font-bold uppercase tracking-wider text-brand-indigo">Analyzing {period} sales data...</p>
          </div>
        </div>
      </>
    );
  }

  if (!data) {
    return <div className="text-center p-12 text-xs font-bold uppercase tracking-wider text-slate-400">Failed to load prediction data</div>;
  }

  const TrendIcon = data.trend === 'up' ? TrendingUp : data.trend === 'down' ? TrendingDown : Minus;
  const trendColorClass = data.trend === 'up' ? 'text-brand-fuchsia' : data.trend === 'down' ? 'text-rose-600' : 'text-slate-500';
  const trendBgClass = data.trend === 'up' ? 'bg-teal-50 border-teal-100/60' : data.trend === 'down' ? 'bg-rose-50 border-rose-100/60' : 'bg-slate-50';
  const trendLabel = data.trend === 'up' ? 'Growing' : data.trend === 'down' ? 'Declining' : 'Stable';
  const periodLabel = period === 'daily' ? 'Next Day' : period === 'weekly' ? 'Next Week' : 'Next Month';

  const allData = [...data.historical, ...data.predictions];

  return (
      <div className="ds-page">
        <div className="ds-page-header">
          <div className="ds-page-header-left">
            <div className="ds-page-header-icon">
              <Brain size={20} strokeWidth={1.75} />
            </div>
            <div>
              <h1 className="ds-page-title flex items-center gap-2">
                AI Sales Predictions <span className="ds-badge ds-badge-amber inline-flex items-center gap-1"><Crown size={11} /> Premium</span>
              </h1>
              <p className="ds-page-subtitle">Statistical forecasting &amp; trend analysis — {period} view</p>
            </div>
          </div>

          {/* Period Selector */}
          <div className="ds-page-header-right">
            <div className="ds-tab-bar">
              {PERIOD_OPTIONS.map((p) => (
                <button
                  key={p.key}
                  onClick={() => setPeriod(p.key)}
                  className={`ds-tab-btn ${period === p.key ? 'active' : ''}`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Key Metrics */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="ds-stat">
            <span className="ds-stat-label">{periodLabel} Forecast</span>
            <div className="ds-stat-value text-slate-900">Rs. {data.summary.nextMonthPrediction.toLocaleString()}</div>
            <p className="ds-stat-sub">
              {data.summary.nextHigh > 0
                ? <>Likely Rs. {data.summary.nextLow.toLocaleString()} – {data.summary.nextHigh.toLocaleString()}</>
                : 'Projected gross revenue'}
            </p>
          </div>
          <div className="ds-stat">
            <span className="ds-stat-label">Avg {period === 'daily' ? 'Daily' : period === 'weekly' ? 'Weekly' : 'Monthly'}</span>
            <div className="ds-stat-value text-slate-900">Rs. {data.summary.avgMonthlyRevenue.toLocaleString()}</div>
            <p className="ds-stat-sub">Historical run rate</p>
          </div>
          <div className="ds-stat">
            <span className={`ds-stat-label ${data.growthRate >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>Growth Rate</span>
            <div className={`ds-stat-value ${data.growthRate >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
              {data.growthRate > 0 ? '+' : ''}{data.growthRate}%
            </div>
            <p className="ds-stat-sub">Compared to previous period</p>
          </div>
          <div className="ds-stat">
            <span className="ds-stat-label">Forecast Status</span>
            <div className="ds-stat-value text-slate-900 flex items-center gap-1.5">
              <TrendIcon size={18} className={trendColorClass} />
              <span>{trendLabel}</span>
            </div>
            <p className="ds-stat-sub">Trend trajectory</p>
          </div>
        </div>

        {/* Model selection */}
        <div className="ds-card p-4 flex flex-col lg:flex-row lg:items-center gap-3 lg:gap-6">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-violet-50 text-violet-600 flex items-center justify-center flex-shrink-0"><Cpu size={18} /></div>
            <div>
              <p className="ds-stat-label m-0">AI Model Selected</p>
              <p className="text-sm font-bold text-slate-900 m-0">{data.model.name}</p>
            </div>
          </div>
          <div>
            <p className="ds-stat-label m-0">Backtest Accuracy</p>
            <p className="text-sm font-bold text-slate-900 m-0">
              {data.model.accuracy === null ? 'Needs more history' : `${data.model.accuracy}%`}
              {data.model.backtestPoints > 0 && <span className="text-xs font-medium text-slate-400"> · tested on last {data.model.backtestPoints} periods</span>}
            </p>
          </div>
          <div className="lg:ml-auto flex flex-wrap gap-1.5">
            {data.model.compared.map((m) => (
              <span key={m.key} className={`ds-badge ${m.key === data.model.key ? 'ds-badge-violet' : 'ds-badge-slate'}`} title={m.mae === null ? 'Not enough data to test' : `Average error Rs. ${m.mae.toLocaleString()}`}>
                {m.name}{m.mae !== null ? ` · ±${m.mae.toLocaleString()}` : ''}
              </span>
            ))}
          </div>
        </div>
        <p className="text-xs text-slate-400 -mt-2 m-0">
          Every model forecasts your past periods without seeing them; the one with the smallest error is used. {data.model.completePeriods} complete periods analysed — seasonality is detected automatically once there is enough history.
        </p>

        {/* Target Tracking (monthly view) */}
        {data.targetTracking ? (
          <TargetTracking tracking={data.targetTracking} />
        ) : (
          <div className="ds-alert ds-alert-info text-xs">
            Switch to the <button type="button" onClick={() => setPeriod('monthly')} className="font-bold underline bg-transparent border-0 cursor-pointer p-0">Monthly</button> view to see target achievements and next month&apos;s targets.
          </div>
        )}

        {/* Revenue Chart */}
        <div className="ds-card p-5">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center mb-6 gap-3 pb-3 border-b border-slate-100">
            <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider m-0">Revenue — Actual vs Predicted ({period})</h3>
          </div>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={allData.slice(-30).map((d) => ({
                  label: d.label,
                  actual: d.isPrediction ? null : d.revenue,
                  predicted: d.isPrediction ? d.revenue : null,
                  range: d.isPrediction ? [d.revenueLow, d.revenueHigh] : null,
                }))}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} tickFormatter={(v) => (v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `${Math.round(v / 1e3)}k` : v)} width={48} />
                <Tooltip
                  formatter={(v, name) => (Array.isArray(v) ? [`Rs. ${v[0].toLocaleString()} – ${v[1].toLocaleString()}`, name] : [`Rs. ${Number(v).toLocaleString()}`, name])}
                />
                <Legend />
                <Area dataKey="range" name="Likely range (80%)" fill="#fde68a" stroke="none" fillOpacity={0.6} />
                <Bar dataKey="actual" name="Actual" fill="var(--user-theme-primary, #2563eb)" radius={[4, 4, 0, 0]} maxBarSize={32} />
                <Bar dataKey="predicted" name="Predicted" fill="#f59e0b" radius={[4, 4, 0, 0]} maxBarSize={32} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Forecast Breakdown */}
        <div className="ds-card p-5">
          <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider mb-4 pb-2 border-b border-slate-100 m-0">
            {period === 'daily' ? '7-Day' : period === 'weekly' ? '4-Week' : '3-Month'} Forecast Breakdown
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {data.predictions.map((p, i) => (
              <div key={i} className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/50 text-center">
                <p className="text-[0.7rem] font-bold uppercase tracking-wider text-slate-500 mb-1">{p.label}</p>
                <p className="text-sm font-bold text-slate-900 mb-0.5">Rs. {p.revenue.toLocaleString()}</p>
                <p className="text-[0.65rem] text-slate-400 mb-1.5">Rs. {p.revenueLow.toLocaleString()} – {p.revenueHigh.toLocaleString()}</p>
                <div className="flex justify-center gap-2 text-[0.7rem] font-semibold text-slate-500">
                  <span>Exp: Rs. {p.expenses.toLocaleString()}</span>
                  <span className={p.profit >= 0 ? 'text-emerald-600' : 'text-rose-600'}>
                    ({p.profit >= 0 ? '+' : ''}{p.profit.toLocaleString()})
                  </span>
                </div>
                <p className="mt-1 text-[0.65rem] text-slate-400 font-medium">~{p.orders} orders</p>
              </div>
            ))}
          </div>
        </div>

        {/* Data Table */}
        <div className="ds-table-wrap">
          <div className="p-4 border-b border-slate-100">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 m-0">
              {period === 'daily' ? 'Daily' : period === 'weekly' ? 'Weekly' : 'Monthly'} Data Log
            </h3>
          </div>
          <div className="overflow-x-auto max-h-[400px]">
            <table className="ds-table">
              <thead>
                <tr>
                  {['Period', 'Revenue', 'Expenses', 'Profit', 'Orders', 'Type'].map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {allData.slice(-30).map((d, i) => (
                  <tr key={i} className={d.isPrediction ? 'bg-amber-50/20' : ''}>
                    <td className="font-semibold text-xs text-slate-900">{d.label}</td>
                    <td className="text-xs font-medium text-slate-800">Rs. {d.revenue.toLocaleString()}</td>
                    <td className="text-xs font-medium text-rose-600">Rs. {d.expenses.toLocaleString()}</td>
                    <td className={`text-xs font-bold ${d.profit >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                      Rs. {d.profit.toLocaleString()}
                    </td>
                    <td className="text-slate-500 text-xs font-mono">{d.orders || '—'}</td>
                    <td>
                      <span className={`ds-badge ${
                        d.isPrediction ? 'ds-badge-amber' : 'ds-badge-green'
                      }`}>
                        {d.isPrediction ? 'PREDICTED' : 'ACTUAL'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
  );
};

const AdminPredictions = () => (
  <DashboardLayout navItems={navItems} title="AI Predictions">
    <PremiumGate feature="AI Sales Predictions">
      <PredictionsBody />
    </PremiumGate>
  </DashboardLayout>
);

export default AdminPredictions;
