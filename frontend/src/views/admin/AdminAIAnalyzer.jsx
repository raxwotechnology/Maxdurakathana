'use client';

import { useState, useEffect, useCallback } from 'react';
import { Sparkles, Brain, Globe, Share2, Megaphone, Lightbulb, AlertOctagon, AlertTriangle, TrendingUp, Info, RefreshCw, PackageX, Crown } from 'lucide-react';
import DashboardLayout from '../../components/DashboardLayout';
import PremiumGate from '../../components/PremiumGate';
import { adminNavGroups as navItems } from './adminNavItems';
import { getAIInsights } from '../../services/api';
import { PredictionsBody } from './AdminPredictions';
import { WebsiteAnalyzerBody } from './AdminWebsiteAnalyzer';
import { SocialAnalyticsBody } from './AdminSocialAnalytics';
import { CampaignsBody } from './AdminCampaigns';
import { toast } from 'react-toastify';

const TABS = [
  { key: 'business', label: 'Business AI', icon: Brain },
  { key: 'website', label: 'Website', icon: Globe },
  { key: 'social', label: 'Social Media', icon: Share2 },
  { key: 'marketing', label: 'Marketing', icon: Megaphone },
  { key: 'suggestions', label: 'AI Suggestions', icon: Lightbulb },
];

const SEVERITY = {
  critical: { label: 'Act now', icon: AlertOctagon, card: 'border-rose-200 bg-rose-50/40', iconCls: 'text-rose-600 bg-rose-100', badge: 'ds-badge-red' },
  warning: { label: 'Watch', icon: AlertTriangle, card: 'border-amber-200 bg-amber-50/40', iconCls: 'text-amber-600 bg-amber-100', badge: 'ds-badge-amber' },
  opportunity: { label: 'Opportunity', icon: TrendingUp, card: 'border-emerald-200 bg-emerald-50/40', iconCls: 'text-emerald-600 bg-emerald-100', badge: 'ds-badge-green' },
  info: { label: 'Info', icon: Info, card: 'border-slate-200 bg-white', iconCls: 'text-slate-500 bg-slate-100', badge: 'ds-badge-slate' },
};
const rs = (n) => `Rs. ${Math.round(n || 0).toLocaleString()}`;

const AISuggestionsBody = () => {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('all');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data: res } = await getAIInsights();
      setData(res);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to generate AI suggestions');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  if (loading && !data) {
    return (
      <div className="ds-card p-12 text-center">
        <Sparkles size={40} className="mx-auto mb-3 text-violet-400 animate-pulse" />
        <p className="text-xs font-bold uppercase tracking-wider text-slate-500 m-0">Analyzing sales, stock, social &amp; campaigns...</p>
      </div>
    );
  }
  if (!data) return <div className="ds-card p-12 text-center text-xs font-bold text-slate-400">Could not load suggestions</div>;

  const shown = filter === 'all' ? data.suggestions : data.suggestions.filter((s) => s.severity === filter);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        {['all', 'critical', 'warning', 'opportunity', 'info'].map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => setFilter(key)}
            className={`px-3 py-1.5 rounded-full border text-xs font-bold cursor-pointer ${filter === key ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-600 border-slate-200'}`}
          >
            {key === 'all' ? `All (${data.suggestions.length})` : `${SEVERITY[key].label} (${data.counts[key] || 0})`}
          </button>
        ))}
        <button type="button" onClick={load} disabled={loading} className="ds-btn ds-btn-sm ds-btn-outline ml-auto">
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Re-analyze
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {shown.map((s, i) => {
          const sev = SEVERITY[s.severity];
          const Icon = sev.icon;
          return (
            <div key={i} className={`rounded-2xl border p-4 flex gap-3 ${sev.card}`}>
              <div className={`w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 ${sev.iconCls}`}><Icon size={18} /></div>
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className={`ds-badge ${sev.badge}`}>{sev.label.toUpperCase()}</span>
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-400">{s.area}</span>
                </div>
                <p className="text-sm font-bold text-slate-900 m-0">{s.title}</p>
                <p className="text-xs text-slate-600 m-0">{s.detail}</p>
                <p className="text-xs font-bold text-slate-800 m-0 pt-1">→ {s.action}</p>
              </div>
            </div>
          );
        })}
        {shown.length === 0 && <p className="text-xs text-slate-400 m-0">Nothing in this category right now.</p>}
      </div>

      <div className="ds-table-wrap">
        <div className="p-4 border-b border-slate-100 flex items-center gap-2">
          <PackageX size={16} className="text-rose-500" />
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 m-0">Stock-Out Predictions (next 30 days)</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="ds-table">
            <thead><tr>{['Product', 'In Stock', 'Sold (30d)', 'Per Day', 'Runs Out', 'Suggested Reorder'].map((h) => <th key={h}>{h}</th>)}</tr></thead>
            <tbody>
              {data.stockOutRisks.map((r) => (
                <tr key={r.productId}>
                  <td className="text-xs font-bold text-slate-900">{r.name}</td>
                  <td className="text-xs">{r.stock}</td>
                  <td className="text-xs">{r.soldLast30}</td>
                  <td className="text-xs">{r.perDay}</td>
                  <td>
                    <span className={`ds-badge ${r.daysLeft <= 7 ? 'ds-badge-red' : 'ds-badge-amber'}`}>
                      {r.daysLeft <= 0 ? 'OUT NOW' : `${r.daysLeft} DAYS · ${new Date(r.stockOutDate).toLocaleDateString('en', { day: 'numeric', month: 'short' })}`}
                    </span>
                  </td>
                  <td className="text-xs font-bold">{r.reorderQty > 0 ? `${r.reorderQty} units` : '—'}</td>
                </tr>
              ))}
              {data.stockOutRisks.length === 0 && (
                <tr><td colSpan={6} className="text-center text-xs text-slate-400 py-6">No products expected to run out in the next 30 days</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="ds-card p-5">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 m-0 mb-3">Top Products (last 30 days)</h3>
          <div className="space-y-2.5">
            {data.topProducts.map((p, i) => (
              <div key={p.productId} className="flex items-center gap-3 text-xs">
                <span className="w-6 h-6 rounded-lg bg-slate-100 flex items-center justify-center font-bold text-slate-500">{i + 1}</span>
                <span className="font-bold text-slate-800 flex-1 truncate">{p.name}</span>
                <span className="text-slate-500">{p.units} sold</span>
                <span className="font-bold text-slate-900 w-28 text-right">{rs(p.revenue)}</span>
                <span className={`w-14 text-right font-bold ${p.growth === null ? 'text-slate-400' : p.growth >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                  {p.growth === null ? 'new' : `${p.growth > 0 ? '+' : ''}${p.growth}%`}
                </span>
              </div>
            ))}
            {data.topProducts.length === 0 && <p className="text-xs text-slate-400 m-0">No sales in the last 30 days</p>}
          </div>
        </div>
        <div className="ds-card p-5">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 m-0 mb-3">Slow Movers (no sales in 60 days)</h3>
          <div className="space-y-2.5">
            {data.slowMovers.map((p) => (
              <div key={p.productId} className="flex items-center gap-3 text-xs">
                <span className="font-bold text-slate-800 flex-1 truncate">{p.name}</span>
                <span className="text-slate-500">{p.stock} in stock</span>
                <span className="font-bold text-rose-600 w-28 text-right">{rs(p.stockValue)}</span>
              </div>
            ))}
            {data.slowMovers.length === 0 && <p className="text-xs text-slate-400 m-0">Every stocked product sold in the last 60 days</p>}
          </div>
        </div>
      </div>

      <p className="text-xs text-slate-400 m-0">
        Generated {new Date(data.generatedAt).toLocaleString()} from your sales, expenses, stock, social media and campaign data.
      </p>
    </div>
  );
};

const AIAnalyzerBody = () => {
  const [tab, setTab] = useState('business');

  // Remember the tab in the URL (?tab=social) so links and refreshes land on it
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get('tab');
    if (TABS.some((x) => x.key === t)) setTab(t);
  }, []);
  const select = (key) => {
    setTab(key);
    const url = new URL(window.location.href);
    url.searchParams.set('tab', key);
    window.history.replaceState(null, '', url);
  };

  return (
    <div className="ds-page">
      <div className="ds-page-header">
        <div className="ds-page-header-left">
          <div className="ds-page-header-icon"><Sparkles size={20} strokeWidth={1.75} /></div>
          <div>
            <h1 className="ds-page-title flex items-center gap-2">
              AI Analyzer <span className="ds-badge ds-badge-amber inline-flex items-center gap-1"><Crown size={11} /> Premium</span>
            </h1>
            <p className="ds-page-subtitle">AI-powered analytics, predictions and marketing intelligence</p>
          </div>
        </div>
      </div>

      <div className="ds-tab-bar flex-wrap">
        {TABS.map(({ key, label, icon: Icon }) => (
          <button key={key} type="button" onClick={() => select(key)} className={`ds-tab-btn inline-flex items-center gap-1.5 ${tab === key ? 'active' : ''}`}>
            <Icon size={14} /> {label}
          </button>
        ))}
      </div>

      {tab === 'business' && <PredictionsBody />}
      {tab === 'website' && <WebsiteAnalyzerBody />}
      {tab === 'social' && <SocialAnalyticsBody />}
      {tab === 'marketing' && <CampaignsBody />}
      {tab === 'suggestions' && <AISuggestionsBody />}
    </div>
  );
};

const AdminAIAnalyzer = () => (
  <DashboardLayout navItems={navItems} title="AI Analyzer">
    <PremiumGate feature="AI Analyzer">
      <AIAnalyzerBody />
    </PremiumGate>
  </DashboardLayout>
);

export default AdminAIAnalyzer;
