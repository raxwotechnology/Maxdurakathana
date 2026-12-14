'use client';

import { useState, useEffect, useCallback } from 'react';
import { Share2, Plus, X, Pencil, Trash2, RefreshCw, Crown, TrendingUp, TrendingDown, KeyRound, CheckCircle2, AlertTriangle, Sparkles, Unplug } from 'lucide-react';
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, Tooltip, CartesianGrid, Legend } from 'recharts';
import DashboardLayout from '../../components/DashboardLayout';
import PremiumGate from '../../components/PremiumGate';
import { adminNavGroups as navItems } from './adminNavItems';
import { getSocialMetrics, saveSocialMetric, deleteSocialMetric, connectSocialApi, disconnectSocialApi, syncSocialNow } from '../../services/api';
import useAuthStore from '../../store/authStore';
import { toast } from 'react-toastify';

const PLATFORMS = [
  { key: 'facebook', label: 'Facebook', color: '#1877f2' },
  { key: 'instagram', label: 'Instagram', color: '#e1306c' },
  { key: 'tiktok', label: 'TikTok', color: '#0f172a' },
  { key: 'linkedin', label: 'LinkedIn', color: '#0a66c2' },
  { key: 'youtube', label: 'YouTube', color: '#ff0000' },
];

// What each platform's API needs, and where to get it
const API_SETUP = {
  facebook: {
    title: 'Facebook Graph API Key',
    tokenLabel: 'Page Access Token',
    tokenHint: 'Paste your Facebook Graph API PAGE access token here...',
    help: 'Meta Graph API Explorer → choose your Page → permissions pages_read_engagement, read_insights → copy the Page token. Short tokens expire in ~60 days; add a new one here when yours expires.',
    account: { label: 'Page ID (optional)', hint: 'Detected from the token' },
  },
  instagram: {
    title: 'Instagram Graph API Key',
    tokenLabel: 'Page Access Token (linked to your Instagram Business account)',
    tokenHint: 'Paste the Facebook Page token that is linked to your Instagram account...',
    help: 'Instagram must be a Business/Creator account linked to a Facebook Page. Use that Page\'s token with instagram_basic and instagram_manage_insights permissions.',
    account: { label: 'Instagram Business ID (optional)', hint: 'Detected from the Page' },
  },
  tiktok: {
    title: 'TikTok API Access Token',
    tokenLabel: 'User Access Token',
    tokenHint: 'Paste your TikTok Display API access token here...',
    help: 'TikTok for Developers → your app → Login Kit with scopes user.info.basic and user.info.stats → access token. Syncs followers, total likes and video count.',
  },
  linkedin: {
    title: 'LinkedIn API Access Token',
    tokenLabel: 'Access Token',
    tokenHint: 'Paste your LinkedIn access token here...',
    help: 'LinkedIn Developer app with Community Management API (r_organization_social). You must be an admin of the company page.',
    account: { label: 'Organization ID', hint: 'Number from linkedin.com/company/<ID>/admin', required: true },
  },
  youtube: {
    title: 'YouTube Data API Key',
    tokenLabel: 'API Key',
    tokenHint: 'Paste your YouTube Data API v3 key here (AIza...)',
    help: 'Google Cloud Console → enable "YouTube Data API v3" → Credentials → API key. Syncs subscribers, total views and video count.',
    account: { label: 'Channel ID', hint: 'UC... (YouTube Studio → Settings → Channel → Advanced)', required: true },
  },
};

const FIELDS = [
  ['followers', 'Followers / Subscribers'],
  ['reach', 'Reach'],
  ['impressions', 'Impressions / Views'],
  ['engagements', 'Engagements (likes, comments, shares)'],
  ['posts', 'Posts / Videos'],
  ['clicks', 'Link Clicks'],
];
const thisMonth = () => new Date().toISOString().slice(0, 7);
const emptyForm = (platform) => ({ platform, period: thisMonth(), followers: '', reach: '', impressions: '', engagements: '', posts: '', clicks: '', notes: '' });
const pctChange = (cur, prev) => (prev > 0 ? Math.round(((cur - prev) / prev) * 1000) / 10 : null);
const engagementRate = (m) => (m?.reach > 0 ? Math.round((m.engagements / m.reach) * 1000) / 10 : 0);
const fmt = (n) => Number(n || 0).toLocaleString();
const compact = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}K` : String(n || 0));
const timeAgo = (d) => {
  if (!d) return 'never';
  const mins = Math.round((Date.now() - new Date(d)) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  if (mins < 1440) return `${Math.round(mins / 60)} h ago`;
  return new Date(d).toLocaleDateString('en-GB');
};

const Change = ({ value }) => {
  if (value === null) return <span className="text-slate-400">—</span>;
  const up = value >= 0;
  const Icon = up ? TrendingUp : TrendingDown;
  return (
    <span className={`inline-flex items-center gap-1 ${up ? 'text-emerald-600' : 'text-rose-600'}`}>
      <Icon size={12} /> {up ? '+' : ''}{value}%
    </span>
  );
};

// "Add API" panel: pick a platform, paste its key, the server validates it with a live sync
const ApiKeyPanel = ({ platform, setPlatform, integration, onClose, onConnected }) => {
  const setup = API_SETUP[platform];
  const [token, setToken] = useState('');
  const [accountId, setAccountId] = useState('');
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);

  useEffect(() => { setToken(''); setAccountId(integration?.accountId || ''); }, [platform, integration?.accountId]);

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const { data } = await connectSocialApi(platform, { accessToken: token.trim(), accountId: accountId.trim() });
      toast.success(`${data.integration.accountName || platform} connected — data synced`);
      setToken('');
      onConnected();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not connect — check the key');
    } finally {
      setSaving(false);
    }
  };

  const disconnect = async () => {
    if (!window.confirm(`Disconnect ${platform}? Synced numbers are kept, but they will stop updating.`)) return;
    setRemoving(true);
    try {
      await disconnectSocialApi(platform);
      toast.success('Disconnected');
      onConnected();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Disconnect failed');
    } finally {
      setRemoving(false);
    }
  };

  return (
    <div className="ds-card p-5 space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center flex-shrink-0"><KeyRound size={18} /></div>
          <div>
            <h3 className="text-sm font-bold text-slate-900 m-0">{setup.title}</h3>
            <p className="text-xs text-slate-500 m-0 mt-0.5 max-w-2xl">{setup.help}</p>
          </div>
        </div>
        <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 bg-transparent border-0 cursor-pointer text-slate-400"><X size={18} /></button>
      </div>

      <div className="flex flex-wrap gap-2">
        {PLATFORMS.map((p) => (
          <button
            key={p.key}
            type="button"
            onClick={() => setPlatform(p.key)}
            className={`px-3 py-1.5 rounded-full border text-xs font-bold cursor-pointer ${platform === p.key ? 'text-white border-transparent' : 'bg-white text-slate-600 border-slate-200'}`}
            style={platform === p.key ? { background: p.color } : undefined}
          >
            {p.label}
          </button>
        ))}
      </div>

      {integration && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {integration.status === 'active' ? (
            <span className="ds-badge ds-badge-green inline-flex items-center gap-1"><CheckCircle2 size={12} /> ACTIVE</span>
          ) : (
            <span className="ds-badge ds-badge-red inline-flex items-center gap-1"><AlertTriangle size={12} /> NEEDS NEW KEY</span>
          )}
          <span className="font-mono text-slate-500">{integration.tokenPreview}</span>
          <span className="text-slate-400">· {integration.accountName} · synced {timeAgo(integration.lastSyncedAt)}</span>
          <button type="button" onClick={disconnect} disabled={removing} className="ml-auto inline-flex items-center gap-1 text-rose-600 bg-transparent border-0 cursor-pointer font-bold">
            <Unplug size={13} /> Disconnect
          </button>
          {integration.status === 'error' && <p className="w-full text-rose-600 m-0">Last error: {integration.lastError}</p>}
        </div>
      )}

      <form onSubmit={submit} className="space-y-3">
        <div className="ds-form-group">
          <label className="ds-label">{setup.tokenLabel}{integration ? ' (replace)' : ''}</label>
          <textarea
            required
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder={setup.tokenHint}
            rows={3}
            className="ds-input font-mono text-xs"
            autoComplete="off"
            spellCheck={false}
          />
        </div>
        {setup.account && (
          <div className="ds-form-group">
            <label className="ds-label">{setup.account.label}</label>
            <input value={accountId} onChange={(e) => setAccountId(e.target.value)} placeholder={setup.account.hint} required={setup.account.required} className="ds-input font-mono" />
          </div>
        )}
        <div className="flex gap-2">
          <button type="submit" disabled={saving || !token.trim()} className="ds-btn ds-btn-primary">
            {saving ? <><RefreshCw size={14} className="animate-spin" /> Checking key...</> : 'Submit Key'}
          </button>
          <button type="button" onClick={onClose} className="ds-btn ds-btn-ghost">Cancel</button>
        </div>
        <p className="text-xs text-slate-400 m-0">The key is tested with a live sync before it is saved, stored encrypted, and never shown again.</p>
      </form>
    </div>
  );
};

const PredictionCard = ({ forecast, label }) => {
  if (!forecast) return null;
  return (
    <div className="ds-card p-5 border-violet-200 bg-violet-50/40 flex flex-col md:flex-row md:items-center gap-4">
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-violet-100 text-violet-600 flex items-center justify-center flex-shrink-0"><Sparkles size={18} /></div>
        <div>
          <p className="ds-stat-label m-0">AI Prediction · Next Month</p>
          <p className="text-xl font-bold text-slate-900 m-0">{fmt(forecast.followers)} followers</p>
          <p className="text-xs text-slate-500 m-0">Likely {fmt(forecast.followersLow)} – {fmt(forecast.followersHigh)}</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-6 md:ml-auto text-xs">
        <div>
          <p className="ds-stat-label m-0">Expected Growth</p>
          <p className="text-sm font-bold m-0"><Change value={forecast.growthPct} /></p>
        </div>
        <div>
          <p className="ds-stat-label m-0">Expected Engagements</p>
          <p className="text-sm font-bold text-slate-900 m-0">{fmt(forecast.engagements)}</p>
        </div>
        <div>
          <p className="ds-stat-label m-0">Model</p>
          <p className="text-sm font-bold text-slate-900 m-0">{forecast.model}</p>
          <p className="text-slate-400 m-0">{forecast.months} month{forecast.months === 1 ? '' : 's'} of {label} data{forecast.accuracy !== null ? ` · ${forecast.accuracy}% accurate` : ''}</p>
        </div>
      </div>
    </div>
  );
};

export const SocialAnalyticsBody = () => {
  const { user } = useAuthStore();
  const isAdmin = user?.role === 'admin' || user?.isSuperAdmin;
  const [metrics, setMetrics] = useState([]);
  const [integrations, setIntegrations] = useState([]);
  const [forecasts, setForecasts] = useState({});
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('overview');
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [apiPanel, setApiPanel] = useState(null); // platform key while the "Add API" panel is open

  const load = useCallback(async () => {
    try {
      const { data } = await getSocialMetrics();
      setMetrics(data.metrics);
      setIntegrations(data.integrations || []);
      setForecasts(data.forecasts || {});
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to load social metrics');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const integrationFor = (platform) => integrations.find((i) => i.platform === platform);
  const rowsFor = (platform) => metrics.filter((m) => m.platform === platform);
  const latestTwo = (platform) => rowsFor(platform).slice(-2).reverse();
  const live = integrations.filter((i) => i.status === 'active');
  const lastSync = integrations.map((i) => i.lastSyncedAt).filter(Boolean).sort().pop();

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await saveSocialMetric(form);
      toast.success('Metrics saved');
      setForm(null);
      load();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Delete this month\'s metrics?')) return;
    try {
      await deleteSocialMetric(id);
      load();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Delete failed');
    }
  };

  const handleRefresh = async () => {
    if (!integrations.length) {
      toast.info('Connect a platform with "Add API" first');
      return;
    }
    setSyncing(true);
    try {
      const { data } = await syncSocialNow();
      const failed = data.integrations.filter((i) => i.status === 'error');
      if (failed.length) toast.warn(`${failed.map((i) => i.platform).join(', ')}: ${failed[0].lastError}`);
      else toast.success('All connected platforms updated');
      load();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Refresh failed');
    } finally {
      setSyncing(false);
    }
  };

  // Overview chart: followers per platform per month
  const periods = [...new Set(metrics.map((m) => m.period))].sort();
  const chartData = periods.map((period) => {
    const point = { period };
    PLATFORMS.forEach((p) => {
      const m = metrics.find((x) => x.platform === p.key && x.period === period);
      if (m) point[p.key] = m.followers;
    });
    return point;
  });

  const active = PLATFORMS.find((p) => p.key === tab);
  const totals = PLATFORMS.reduce((acc, p) => {
    const [cur] = latestTwo(p.key);
    acc.followers += cur?.followers || 0;
    acc.engagements += cur?.engagements || 0;
    acc.reach += cur?.reach || 0;
    acc.predicted += forecasts[p.key]?.followers || 0;
    return acc;
  }, { followers: 0, engagements: 0, reach: 0, predicted: 0 });

  return (
    <div className="ds-page">
      <div className="ds-page-header">
        <div className="ds-page-header-left">
          <div className="ds-page-header-icon"><Share2 size={20} strokeWidth={1.75} /></div>
          <div>
            <h1 className="ds-page-title flex items-center gap-2">
              Social Media Analytics <span className="ds-badge ds-badge-amber inline-flex items-center gap-1"><Crown size={11} /> Premium</span>
              {live.length > 0 && <span className="ds-badge ds-badge-green">● LIVE API</span>}
            </h1>
            <p className="ds-page-subtitle">
              {live.length}/{PLATFORMS.length} platforms live{lastSync ? ` · Updated ${timeAgo(lastSync)}` : ''} · AI predictions update after every sync
            </p>
          </div>
        </div>
        <div className="ds-page-header-right flex flex-wrap gap-2">
          {isAdmin && (
            <button type="button" onClick={() => setApiPanel(apiPanel ? null : (tab !== 'overview' ? tab : 'facebook'))} className="ds-btn ds-btn-outline">
              <KeyRound size={16} /> Add API
            </button>
          )}
          <button type="button" onClick={handleRefresh} disabled={syncing} className="ds-btn ds-btn-primary">
            <RefreshCw size={16} className={syncing ? 'animate-spin' : ''} /> {syncing ? 'Refreshing...' : 'Refresh Data'}
          </button>
          <button type="button" onClick={() => setForm(emptyForm(active?.key || 'facebook'))} className="ds-btn ds-btn-ghost">
            <Plus size={16} /> Manual Entry
          </button>
        </div>
      </div>

      {apiPanel && (
        <ApiKeyPanel
          platform={apiPanel}
          setPlatform={setApiPanel}
          integration={integrationFor(apiPanel)}
          onClose={() => setApiPanel(null)}
          onConnected={load}
        />
      )}

      <div className="ds-tab-bar flex-wrap">
        <button onClick={() => setTab('overview')} className={`ds-tab-btn ${tab === 'overview' ? 'active' : ''}`}>Global</button>
        {PLATFORMS.map((p) => {
          const [cur] = latestTwo(p.key);
          const intg = integrationFor(p.key);
          return (
            <button key={p.key} onClick={() => setTab(p.key)} className={`ds-tab-btn inline-flex items-center gap-1.5 ${tab === p.key ? 'active' : ''}`}>
              {intg && <span className={`w-1.5 h-1.5 rounded-full ${intg.status === 'active' ? 'bg-emerald-500' : 'bg-rose-500'}`} title={intg.status === 'active' ? 'API connected' : 'API key needs replacing'} />}
              {p.label}
              {cur && <span className="text-[0.65rem] font-bold px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-500">{compact(cur.followers)}</span>}
            </button>
          );
        })}
      </div>

      {loading ? (
        <div className="ds-card p-12 text-center text-xs font-bold text-slate-400">Loading social metrics...</div>
      ) : tab === 'overview' ? (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="ds-stat"><span className="ds-stat-label">Total Audience</span><div className="ds-stat-value">{fmt(totals.followers)}</div><p className="ds-stat-sub">Latest month, all platforms</p></div>
            <div className="ds-stat"><span className="ds-stat-label">Predicted Next Month</span><div className="ds-stat-value text-violet-700">{fmt(totals.predicted)}</div><p className="ds-stat-sub">AI forecast, all platforms</p></div>
            <div className="ds-stat"><span className="ds-stat-label">Total Reach</span><div className="ds-stat-value">{fmt(totals.reach)}</div><p className="ds-stat-sub">Latest month, all platforms</p></div>
            <div className="ds-stat"><span className="ds-stat-label">Engagement Rate</span><div className="ds-stat-value">{totals.reach ? Math.round((totals.engagements / totals.reach) * 1000) / 10 : 0}%</div><p className="ds-stat-sub">Engagements ÷ reach</p></div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            {PLATFORMS.map((p) => {
              const [cur, prev] = latestTwo(p.key);
              const intg = integrationFor(p.key);
              const f = forecasts[p.key];
              return (
                <button key={p.key} type="button" onClick={() => setTab(p.key)} className="ds-card p-4 text-left cursor-pointer hover:shadow-md transition-all" style={{ borderTop: `3px solid ${p.color}` }}>
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-bold text-slate-500 uppercase tracking-wider m-0">{p.label}</p>
                    <span className={`text-[0.6rem] font-bold px-1.5 py-0.5 rounded-full ${intg?.status === 'active' ? 'bg-emerald-100 text-emerald-700' : intg ? 'bg-rose-100 text-rose-700' : 'bg-slate-100 text-slate-500'}`}>
                      {intg?.status === 'active' ? 'API' : intg ? 'KEY ERROR' : 'MANUAL'}
                    </span>
                  </div>
                  <p className="text-xl font-bold text-slate-900 m-0 mt-1">{cur ? fmt(cur.followers) : '—'}</p>
                  <p className="text-xs m-0 mt-1">{cur ? <Change value={pctChange(cur.followers, prev?.followers)} /> : <span className="text-slate-400">No data yet</span>}</p>
                  {f && <p className="text-xs text-violet-700 font-bold m-0 mt-1">→ {fmt(f.followers)} next month</p>}
                </button>
              );
            })}
          </div>

          <div className="ds-card p-5">
            <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider m-0 mb-4">Audience Growth by Platform</h3>
            {chartData.length ? (
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                    <XAxis dataKey="period" tick={{ fontSize: 11, fill: '#64748b' }} />
                    <YAxis tick={{ fontSize: 11, fill: '#64748b' }} tickFormatter={(v) => v.toLocaleString()} />
                    <Tooltip formatter={(v) => v.toLocaleString()} />
                    <Legend />
                    {PLATFORMS.map((p) => (
                      <Line key={p.key} type="monotone" dataKey={p.key} name={p.label} stroke={p.color} strokeWidth={2} connectNulls dot={{ r: 3 }} />
                    ))}
                  </LineChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="ds-empty"><p className="ds-empty-title">No data yet</p><p className="ds-empty-desc">Click “Add API” to connect a platform, or add numbers manually.</p></div>
            )}
          </div>
        </>
      ) : (
        <>
          {!integrationFor(tab) && isAdmin && (
            <div className="ds-alert ds-alert-info text-xs flex items-center justify-between gap-3 flex-wrap">
              <span>{active.label} is not connected — numbers here are manual. Connect its API to update automatically.</span>
              <button type="button" onClick={() => setApiPanel(tab)} className="ds-btn ds-btn-sm ds-btn-primary"><KeyRound size={14} /> Add {active.label} API</button>
            </div>
          )}

          <PredictionCard forecast={forecasts[tab]} label={active.label} />

          {(() => {
            const [cur, prev] = latestTwo(tab);
            return (
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                {[
                  ['Followers', cur?.followers, pctChange(cur?.followers, prev?.followers)],
                  ['Reach', cur?.reach, pctChange(cur?.reach, prev?.reach)],
                  ['Engagements', cur?.engagements, pctChange(cur?.engagements, prev?.engagements)],
                  ['Engagement Rate', `${engagementRate(cur)}%`, null],
                ].map(([label, value, change]) => (
                  <div key={label} className="ds-stat">
                    <span className="ds-stat-label">{label}</span>
                    <div className="ds-stat-value">{cur ? (typeof value === 'number' ? fmt(value) : value) : '—'}</div>
                    <p className="ds-stat-sub">{cur ? <>{cur.period} · vs last month <Change value={change} /></> : 'No data yet'}</p>
                  </div>
                ))}
              </div>
            );
          })()}

          <div className="ds-table-wrap">
            <div className="p-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 m-0">{active.label} Monthly Log</h3>
              <button onClick={() => setForm(emptyForm(tab))} className="ds-btn ds-btn-sm ds-btn-outline"><Plus size={14} /> Add Month</button>
            </div>
            <div className="overflow-x-auto">
              <table className="ds-table">
                <thead>
                  <tr>{['Month', 'Followers', 'Reach', 'Impressions', 'Engagements', 'Eng. Rate', 'Posts', 'Clicks', 'Source', ''].map((h) => <th key={h}>{h}</th>)}</tr>
                </thead>
                <tbody>
                  {rowsFor(tab).slice().reverse().map((m) => (
                    <tr key={m._id}>
                      <td className="font-semibold text-xs text-slate-900">{m.period}</td>
                      <td className="text-xs">{fmt(m.followers)}</td>
                      <td className="text-xs">{fmt(m.reach)}</td>
                      <td className="text-xs">{fmt(m.impressions)}</td>
                      <td className="text-xs">{fmt(m.engagements)}</td>
                      <td className="text-xs font-bold">{engagementRate(m)}%</td>
                      <td className="text-xs">{fmt(m.posts)}</td>
                      <td className="text-xs">{fmt(m.clicks)}</td>
                      <td><span className={`ds-badge ${m.source === 'api' ? 'ds-badge-blue' : 'ds-badge-slate'}`}>{m.source === 'api' ? 'API' : 'MANUAL'}</span></td>
                      <td className="whitespace-nowrap">
                        <button onClick={() => setForm({ ...emptyForm(m.platform), ...m })} className="ds-btn-icon p-1.5 text-slate-500 hover:text-slate-900 bg-transparent border-0 cursor-pointer" title="Edit"><Pencil size={14} /></button>
                        <button onClick={() => handleDelete(m._id)} className="ds-btn-icon p-1.5 text-slate-500 hover:text-rose-600 bg-transparent border-0 cursor-pointer" title="Delete"><Trash2 size={14} /></button>
                      </td>
                    </tr>
                  ))}
                  {rowsFor(tab).length === 0 && (
                    <tr><td colSpan={10} className="text-center text-xs text-slate-400 py-8">No {active.label} data yet</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {form && (
        <div className="ds-modal-overlay" onClick={() => setForm(null)}>
          <div className="ds-modal" onClick={(e) => e.stopPropagation()}>
            <div className="ds-modal-header">
              <h2 className="ds-modal-title">Social Media Monthly Data</h2>
              <button onClick={() => setForm(null)} className="p-1.5 rounded-lg hover:bg-gray-100"><X size={20} /></button>
            </div>
            <form onSubmit={handleSave} className="ds-modal-body space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="ds-form-group">
                  <label className="ds-label">Platform</label>
                  <select value={form.platform} onChange={(e) => setForm({ ...form, platform: e.target.value })} className="ds-select">
                    {PLATFORMS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
                  </select>
                </div>
                <div className="ds-form-group">
                  <label className="ds-label">Month</label>
                  <input type="month" required value={form.period} onChange={(e) => setForm({ ...form, period: e.target.value })} className="ds-input" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                {FIELDS.map(([key, label]) => (
                  <div key={key} className="ds-form-group">
                    <label className="ds-label">{label}</label>
                    <input type="number" min="0" value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} className="ds-input" />
                  </div>
                ))}
              </div>
              <div className="ds-form-group">
                <label className="ds-label">Notes</label>
                <input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="e.g. Ran a giveaway this month" className="ds-input" />
              </div>
              <p className="text-xs text-slate-400 m-0">Saving a month that already exists for this platform updates it.</p>
              <div className="ds-modal-footer px-0 pb-0">
                <button type="button" onClick={() => setForm(null)} className="ds-btn ds-btn-ghost">Cancel</button>
                <button type="submit" disabled={saving} className="ds-btn ds-btn-primary">{saving ? 'Saving...' : 'Save'}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

const AdminSocialAnalytics = () => (
  <DashboardLayout navItems={navItems} title="Social Media Analytics">
    <PremiumGate feature="Social Media Analytics">
      <SocialAnalyticsBody />
    </PremiumGate>
  </DashboardLayout>
);

export default AdminSocialAnalytics;
