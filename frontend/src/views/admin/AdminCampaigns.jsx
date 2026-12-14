'use client';

import { useState, useEffect, useCallback } from 'react';
import { Megaphone, Plus, X, Pencil, Trash2, Crown } from 'lucide-react';
import DashboardLayout from '../../components/DashboardLayout';
import PremiumGate from '../../components/PremiumGate';
import { adminNavGroups as navItems } from './adminNavItems';
import { getCampaigns, createCampaign, updateCampaign, deleteCampaign } from '../../services/api';
import { toast } from 'react-toastify';

const CHANNELS = ['facebook', 'instagram', 'tiktok', 'linkedin', 'youtube', 'google', 'email', 'sms', 'other'];
const STATUSES = ['planned', 'active', 'paused', 'completed'];
const STATUS_BADGE = { planned: 'ds-badge-slate', active: 'ds-badge-green', paused: 'ds-badge-amber', completed: 'ds-badge-blue' };
const NUMBERS = [['spend', 'Ad Spend (Rs.)'], ['impressions', 'Impressions'], ['clicks', 'Clicks'], ['leads', 'Leads'], ['conversions', 'Sales / Conversions'], ['revenue', 'Revenue Generated (Rs.)']];
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const rs = (n) => `Rs. ${Math.round(Number(n || 0)).toLocaleString()}`;
const ratio = (a, b) => (b > 0 ? a / b : null);
const toDateInput = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');
const emptyForm = () => ({ name: '', channel: 'facebook', status: 'active', startDate: '', endDate: '', spend: '', impressions: '', clicks: '', leads: '', conversions: '', revenue: '', notes: '' });

// ROI = (revenue - spend) / spend; ROAS = revenue / spend
const kpis = (c) => ({
  ctr: ratio(c.clicks, c.impressions),
  cpc: ratio(c.spend, c.clicks),
  cpl: ratio(c.spend, c.leads),
  roi: ratio(c.revenue - c.spend, c.spend),
  roas: ratio(c.revenue, c.spend),
});

export const CampaignsBody = () => {
  const [campaigns, setCampaigns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [channelFilter, setChannelFilter] = useState('all');

  const load = useCallback(async () => {
    try {
      const { data } = await getCampaigns();
      setCampaigns(data);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to load campaigns');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const openCreate = () => { setEditingId(null); setForm(emptyForm()); };
  const openEdit = (c) => {
    setEditingId(c._id);
    setForm({ ...emptyForm(), ...c, startDate: toDateInput(c.startDate), endDate: toDateInput(c.endDate) });
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editingId) await updateCampaign(editingId, form);
      else await createCampaign(form);
      toast.success(editingId ? 'Campaign updated' : 'Campaign created');
      setForm(null);
      load();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Delete this campaign?')) return;
    try {
      await deleteCampaign(id);
      load();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Delete failed');
    }
  };

  const shown = channelFilter === 'all' ? campaigns : campaigns.filter((c) => c.channel === channelFilter);
  const sum = (key) => shown.reduce((s, c) => s + (c[key] || 0), 0);
  const totals = { spend: sum('spend'), revenue: sum('revenue'), leads: sum('leads'), conversions: sum('conversions'), clicks: sum('clicks'), impressions: sum('impressions') };
  const totalKpi = kpis(totals);

  return (
    <div className="ds-page">
      <div className="ds-page-header">
        <div className="ds-page-header-left">
          <div className="ds-page-header-icon"><Megaphone size={20} strokeWidth={1.75} /></div>
          <div>
            <h1 className="ds-page-title flex items-center gap-2">
              Marketing Campaigns <span className="ds-badge ds-badge-amber inline-flex items-center gap-1"><Crown size={11} /> Premium</span>
            </h1>
            <p className="ds-page-subtitle">Track ad spend, leads and sales per campaign — see which channel pays back</p>
          </div>
        </div>
        <div className="ds-page-header-right flex gap-2">
          <select value={channelFilter} onChange={(e) => setChannelFilter(e.target.value)} className="ds-select">
            <option value="all">All Channels</option>
            {CHANNELS.map((c) => <option key={c} value={c}>{cap(c)}</option>)}
          </select>
          <button onClick={openCreate} className="ds-btn ds-btn-primary"><Plus size={16} /> New Campaign</button>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="ds-stat"><span className="ds-stat-label">Total Spend</span><div className="ds-stat-value">{rs(totals.spend)}</div></div>
        <div className="ds-stat"><span className="ds-stat-label">Revenue Generated</span><div className="ds-stat-value">{rs(totals.revenue)}</div></div>
        <div className="ds-stat">
          <span className="ds-stat-label">ROI</span>
          <div className={`ds-stat-value ${totalKpi.roi === null ? '' : totalKpi.roi >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
            {totalKpi.roi === null ? '—' : `${Math.round(totalKpi.roi * 100)}%`}
          </div>
          <p className="ds-stat-sub">{totalKpi.roas === null ? 'No spend yet' : `ROAS ${totalKpi.roas.toFixed(2)}x`}</p>
        </div>
        <div className="ds-stat"><span className="ds-stat-label">Leads</span><div className="ds-stat-value">{totals.leads.toLocaleString()}</div><p className="ds-stat-sub">{totalKpi.cpl === null ? '—' : `${rs(totalKpi.cpl)} per lead`}</p></div>
        <div className="ds-stat"><span className="ds-stat-label">Conversions</span><div className="ds-stat-value">{totals.conversions.toLocaleString()}</div><p className="ds-stat-sub">{totalKpi.ctr === null ? '—' : `CTR ${(totalKpi.ctr * 100).toFixed(2)}%`}</p></div>
      </div>

      <div className="ds-table-wrap">
        <div className="overflow-x-auto">
          <table className="ds-table">
            <thead>
              <tr>{['Campaign', 'Channel', 'Status', 'Spend', 'Clicks', 'CTR', 'CPC', 'Leads', 'Sales', 'Revenue', 'ROI', ''].map((h) => <th key={h}>{h}</th>)}</tr>
            </thead>
            <tbody>
              {loading && <tr><td colSpan={12} className="text-center text-xs text-slate-400 py-8">Loading campaigns...</td></tr>}
              {!loading && shown.map((c) => {
                const k = kpis(c);
                return (
                  <tr key={c._id}>
                    <td>
                      <p className="text-xs font-bold text-slate-900 m-0">{c.name}</p>
                      {(c.startDate || c.endDate) && (
                        <p className="text-xs text-slate-400 m-0">{toDateInput(c.startDate) || '…'} → {toDateInput(c.endDate) || 'ongoing'}</p>
                      )}
                    </td>
                    <td className="text-xs">{cap(c.channel)}</td>
                    <td><span className={`ds-badge ${STATUS_BADGE[c.status]}`}>{c.status.toUpperCase()}</span></td>
                    <td className="text-xs">{rs(c.spend)}</td>
                    <td className="text-xs">{(c.clicks || 0).toLocaleString()}</td>
                    <td className="text-xs">{k.ctr === null ? '—' : `${(k.ctr * 100).toFixed(2)}%`}</td>
                    <td className="text-xs">{k.cpc === null ? '—' : rs(k.cpc)}</td>
                    <td className="text-xs">{(c.leads || 0).toLocaleString()}</td>
                    <td className="text-xs">{(c.conversions || 0).toLocaleString()}</td>
                    <td className="text-xs font-bold">{rs(c.revenue)}</td>
                    <td className={`text-xs font-bold ${k.roi === null ? 'text-slate-400' : k.roi >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                      {k.roi === null ? '—' : `${Math.round(k.roi * 100)}%`}
                    </td>
                    <td className="whitespace-nowrap">
                      <button onClick={() => openEdit(c)} className="p-1.5 text-slate-500 hover:text-slate-900 bg-transparent border-0 cursor-pointer" title="Edit"><Pencil size={14} /></button>
                      <button onClick={() => handleDelete(c._id)} className="p-1.5 text-slate-500 hover:text-rose-600 bg-transparent border-0 cursor-pointer" title="Delete"><Trash2 size={14} /></button>
                    </td>
                  </tr>
                );
              })}
              {!loading && shown.length === 0 && (
                <tr><td colSpan={12} className="text-center text-xs text-slate-400 py-8">No campaigns yet — add your first one to start measuring ROI</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {form && (
        <div className="ds-modal-overlay" onClick={() => setForm(null)}>
          <div className="ds-modal ds-modal-lg" onClick={(e) => e.stopPropagation()}>
            <div className="ds-modal-header">
              <h2 className="ds-modal-title">{editingId ? 'Edit Campaign' : 'New Campaign'}</h2>
              <button onClick={() => setForm(null)} className="p-1.5 rounded-lg hover:bg-gray-100"><X size={20} /></button>
            </div>
            <form onSubmit={handleSave} className="ds-modal-body space-y-4">
              <div className="ds-form-group">
                <label className="ds-label">Campaign Name *</label>
                <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. iPhone 16 Launch — Facebook Ads" className="ds-input" />
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="ds-form-group">
                  <label className="ds-label">Channel</label>
                  <select value={form.channel} onChange={(e) => setForm({ ...form, channel: e.target.value })} className="ds-select">
                    {CHANNELS.map((c) => <option key={c} value={c}>{cap(c)}</option>)}
                  </select>
                </div>
                <div className="ds-form-group">
                  <label className="ds-label">Status</label>
                  <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} className="ds-select">
                    {STATUSES.map((s) => <option key={s} value={s}>{cap(s)}</option>)}
                  </select>
                </div>
                <div className="ds-form-group">
                  <label className="ds-label">Start Date</label>
                  <input type="date" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} className="ds-input" />
                </div>
                <div className="ds-form-group">
                  <label className="ds-label">End Date</label>
                  <input type="date" value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} className="ds-input" />
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {NUMBERS.map(([key, label]) => (
                  <div key={key} className="ds-form-group">
                    <label className="ds-label">{label}</label>
                    <input type="number" min="0" value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} className="ds-input" />
                  </div>
                ))}
              </div>
              <div className="ds-form-group">
                <label className="ds-label">Notes</label>
                <input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className="ds-input" placeholder="Audience, creative, offer..." />
              </div>
              <div className="ds-modal-footer px-0 pb-0">
                <button type="button" onClick={() => setForm(null)} className="ds-btn ds-btn-ghost">Cancel</button>
                <button type="submit" disabled={saving} className="ds-btn ds-btn-primary">{saving ? 'Saving...' : 'Save Campaign'}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

const AdminCampaigns = () => (
  <DashboardLayout navItems={navItems} title="Marketing Campaigns">
    <PremiumGate feature="Campaign Tracking">
      <CampaignsBody />
    </PremiumGate>
  </DashboardLayout>
);

export default AdminCampaigns;
