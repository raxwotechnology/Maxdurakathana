'use client';

import { useState, useEffect, useCallback, Fragment } from 'react';
import { ChevronDown, CheckCircle2, AlertTriangle, Search, ArrowRight, Info, X, CalendarDays } from 'lucide-react';
import DashboardLayout from '../../components/DashboardLayout';
import KokoLogo from '../../components/KokoLogo';
import { Link } from '../../utils/navigation';
import { adminNavGroups as navItems } from './adminNavItems';
import { getKokoOrders, updateKokoSettlement, bulkKokoSettlement } from '../../services/api';
import { toast } from 'react-toastify';

const rs = (n) => `Rs. ${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const date = (d) => (d ? new Date(d).toLocaleDateString('en-GB') : '—');
const pad = (n) => String(n).padStart(2, '0');
// Local calendar day "YYYY-MM-DD" — same format as <input type="date">
const dayKey = (d) => { const x = new Date(d); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`; };
const shiftDays = (n) => { const x = new Date(); x.setDate(x.getDate() + n); return dayKey(x); };
const net = (o) => (o.settlement.status === 'settled' ? o.settlement.receivedAmount ?? o.settlement.netAmount : o.settlement.netAmount);

const STATUS = {
  pending: { label: 'AWAITING KOKO', badge: 'ds-badge-amber' },
  late: { label: 'KOKO LATE', badge: 'ds-badge-red' },
  settled: { label: 'RECEIVED', badge: 'ds-badge-green' },
};

// Which date the From/To filter looks at
const DATE_FIELDS = {
  expected: { label: 'Koko pays by', get: (o) => o.settlement.expectedDate },
  sale: { label: 'Sale date', get: (o) => o.createdAt },
  received: { label: 'Received date', get: (o) => o.settlement.settledAt },
};

const AdminKoko = () => {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [dateField, setDateField] = useState('expected');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [expandedId, setExpandedId] = useState(null);
  const [selected, setSelected] = useState(() => new Set());
  const [receiving, setReceiving] = useState(null); // one order, or 'bulk'
  const [form, setForm] = useState({ receivedAmount: '', reference: '', receivedDate: '' });
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const { data: res } = await getKokoOrders();
      setData(res);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to load Koko orders');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const orders = (data?.orders || []).filter((o) => {
    if (filter !== 'all' && o.settlement.status !== filter) return false;
    if (from || to) {
      const d = DATE_FIELDS[dateField].get(o);
      if (!d) return false;
      const k = dayKey(d);
      if ((from && k < from) || (to && k > to)) return false;
    }
    const q = search.trim().toLowerCase();
    return !q || [o.orderNumber, o.customerName, o.customerPhone, o.transactionId].some((v) => String(v || '').toLowerCase().includes(q));
  });
  const unpaidShown = orders.filter((o) => o.settlement.status !== 'settled');
  const selectedOrders = (data?.orders || []).filter((o) => selected.has(o._id));
  const selectedTotal = selectedOrders.reduce((t, o) => t + net(o), 0);
  const allShownSelected = unpaidShown.length > 0 && unpaidShown.every((o) => selected.has(o._id));

  const toggle = (id) => setSelected((prev) => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const toggleAllShown = () => setSelected((prev) => {
    const n = new Set(prev);
    unpaidShown.forEach((o) => (allShownSelected ? n.delete(o._id) : n.add(o._id)));
    return n;
  });

  const quickRange = (key) => {
    setDateField('expected');
    if (key === 'today') { setFilter('all'); setFrom(shiftDays(0)); setTo(shiftDays(0)); }
    if (key === 'week') { setFilter('all'); setFrom(shiftDays(0)); setTo(shiftDays(7)); }
    if (key === 'late') { setFilter('late'); setFrom(''); setTo(''); }
    if (key === 'clear') { setFilter('all'); setFrom(''); setTo(''); setSearch(''); }
  };

  const openReceive = (o) => {
    setReceiving(o);
    setForm({ receivedAmount: String(o.settlement.netAmount), reference: '', receivedDate: shiftDays(0) });
  };
  const openBulk = () => {
    setReceiving('bulk');
    setForm({ receivedAmount: '', reference: '', receivedDate: shiftDays(0) });
  };

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (receiving === 'bulk') {
        const { data: res } = await bulkKokoSettlement({ ids: [...selected], reference: form.reference, receivedDate: form.receivedDate });
        toast.success(`${res.updated} Koko payment${res.updated === 1 ? '' : 's'} marked received — ${rs(res.total)}`);
        setSelected(new Set());
      } else {
        await updateKokoSettlement(receiving._id, { status: 'settled', ...form });
        toast.success(`Koko payment for ${receiving.orderNumber} recorded`);
      }
      setReceiving(null);
      load();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Update failed');
    } finally {
      setSaving(false);
    }
  };

  const undo = async (o) => {
    if (!window.confirm(`Mark Koko's payment for ${o.orderNumber} as NOT received?`)) return;
    try {
      await updateKokoSettlement(o._id, { status: 'pending' });
      load();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Update failed');
    }
  };

  const s = data?.summary;
  const cfg = data?.settings;

  return (
    <DashboardLayout navItems={navItems} title="Koko Payments">
      <div className="ds-page">
        <div className="ds-page-header">
          <div className="ds-page-header-left">
            <div className="ds-page-header-icon bg-pink-50"><KokoLogo height={18} /></div>
            <div>
              <h1 className="ds-page-title">Koko Payments</h1>
              <p className="ds-page-subtitle">Money Koko owes the shop for Koko sales — when it is due and whether it has arrived</p>
            </div>
          </div>
        </div>

        {/* How Koko pays */}
        <div className="ds-card p-4 flex flex-col md:flex-row md:items-center gap-3 text-xs border-pink-200 bg-pink-50/40">
          <Info size={16} className="text-pink-600 shrink-0" />
          <div className="flex flex-wrap items-center gap-2 text-slate-700">
            <span className="font-bold">Customer buys with Koko</span>
            <ArrowRight size={14} className="text-slate-400" />
            <span>Koko keeps the Koko charge{cfg?.kokoChargeRate ? ` (${cfg.kokoChargeRate}%)` : ''} and pays you <b>the product price</b> within <b>{cfg?.settlementDays ?? 15} days</b></span>
          </div>
          <Link to="/admin/settings?tab=payments" className="md:ml-auto font-bold text-pink-700 whitespace-nowrap">Change days / fee</Link>
        </div>

        {s && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <button type="button" onClick={() => setFilter('all')} className="ds-stat text-left cursor-pointer">
              <span className="ds-stat-label">To Receive From Koko</span>
              <div className="ds-stat-value text-amber-600">{rs(s.toReceive)}</div>
              <p className="ds-stat-sub">{s.pending + s.late} order{s.pending + s.late === 1 ? '' : 's'} not yet paid</p>
            </button>
            <button type="button" onClick={() => quickRange('week')} className="ds-stat text-left cursor-pointer">
              <span className="ds-stat-label">Due Within 7 Days</span>
              <div className="ds-stat-value">{rs(s.dueThisWeekAmount)}</div>
              <p className="ds-stat-sub">{s.dueThisWeek} settlement{s.dueThisWeek === 1 ? '' : 's'} coming up</p>
            </button>
            <button type="button" onClick={() => quickRange('late')} className="ds-stat text-left cursor-pointer">
              <span className="ds-stat-label">Koko Is Late</span>
              <div className={`ds-stat-value ${s.late ? 'text-rose-600' : ''}`}>{rs(s.lateAmount)}</div>
              <p className="ds-stat-sub">{s.late ? `${s.late} past the ${cfg?.settlementDays ?? 15}-day date — contact Koko` : 'Nothing overdue'}</p>
            </button>
            <button type="button" onClick={() => setFilter('settled')} className="ds-stat text-left cursor-pointer">
              <span className="ds-stat-label">Received</span>
              <div className="ds-stat-value text-emerald-600">{rs(s.received)}</div>
              <p className="ds-stat-sub">{s.settled} settled{s.totalFees > 0 ? ` · Koko fees ${rs(s.totalFees)}` : ''}</p>
            </button>
          </div>
        )}

        {/* Filters: status, date range, search */}
        <div className="ds-card p-4 space-y-3">
          <div className="flex flex-col sm:flex-row gap-3 sm:items-center">
            <div className="ds-tab-bar flex-wrap">
              {[
                ['all', `All (${s?.count || 0})`],
                ['pending', `Awaiting Koko (${s?.pending || 0})`],
                ['late', `Late (${s?.late || 0})`],
                ['settled', `Received (${s?.settled || 0})`],
              ].map(([key, label]) => (
                <button key={key} type="button" onClick={() => setFilter(key)} className={`ds-tab-btn ${filter === key ? 'active' : ''}`}>{label}</button>
              ))}
            </div>
            <div className="ds-search sm:ml-auto sm:w-72">
              <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Order, customer, phone, Koko txn..." className="ds-input pl-10" />
            </div>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <div className="ds-form-group">
              <label className="ds-label flex items-center gap-1"><CalendarDays size={13} /> Search by</label>
              <select value={dateField} onChange={(e) => setDateField(e.target.value)} className="ds-select">
                {Object.entries(DATE_FIELDS).map(([key, f]) => <option key={key} value={key}>{f.label}</option>)}
              </select>
            </div>
            <div className="ds-form-group">
              <label className="ds-label">From</label>
              <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="ds-input" />
            </div>
            <div className="ds-form-group">
              <label className="ds-label">To</label>
              <input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} className="ds-input" />
            </div>
            <div className="flex flex-wrap gap-2 pb-0.5">
              {[['today', 'Due today'], ['week', 'Next 7 days'], ['late', 'Late'], ['clear', 'Clear']].map(([key, label]) => (
                <button key={key} type="button" onClick={() => quickRange(key)} className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-600 cursor-pointer hover:bg-slate-50">{label}</button>
              ))}
            </div>
          </div>
          <p className="text-xs text-slate-500 m-0">
            Showing <b className="text-slate-900">{orders.length}</b> order{orders.length === 1 ? '' : 's'} · you receive <b className="text-emerald-700">{rs(orders.reduce((t, o) => t + net(o), 0))}</b>
            {unpaidShown.length > 0 && <> · not yet received <b className="text-amber-700">{rs(unpaidShown.reduce((t, o) => t + net(o), 0))}</b></>}
            <span className="text-slate-400"> — match this against Koko&apos;s bank deposit, then select and mark received.</span>
          </p>
        </div>

        {/* Bulk action bar */}
        {selected.size > 0 && (
          <div className="sticky top-2 z-10 ds-card p-3 flex flex-wrap items-center gap-3 border-emerald-300 bg-emerald-50 shadow-md">
            <CheckCircle2 size={18} className="text-emerald-600" />
            <span className="text-sm font-bold text-slate-900">{selected.size} selected</span>
            <span className="text-sm text-slate-600">You receive <b className="text-emerald-700">{rs(selectedTotal)}</b></span>
            <button type="button" onClick={() => setSelected(new Set())} className="ml-auto text-xs font-bold text-slate-500 bg-transparent border-0 cursor-pointer">Clear selection</button>
            <button type="button" onClick={openBulk} className="ds-btn ds-btn-success">Mark {selected.size} as Received</button>
          </div>
        )}

        <div className="ds-table-wrap">
          <div className="overflow-x-auto">
            <table className="ds-table">
              <thead>
                <tr>
                  <th style={{ width: 36 }}>
                    <input type="checkbox" checked={allShownSelected} onChange={toggleAllShown} disabled={!unpaidShown.length} title="Select all not-yet-received orders shown" className="w-4 h-4 cursor-pointer" />
                  </th>
                  {['Order', 'Customer', 'Customer Paid', 'Koko Keeps', 'You Receive', 'Koko Pays By', 'Status', ''].map((h) => <th key={h}>{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {loading && <tr><td colSpan={9} className="text-center text-xs text-slate-400 py-8">Loading Koko orders...</td></tr>}
                {!loading && orders.map((o) => {
                  const open = expandedId === o._id;
                  const st = o.settlement;
                  const badge = STATUS[st.status];
                  const isSel = selected.has(o._id);
                  return (
                    <Fragment key={o._id}>
                      <tr onClick={() => setExpandedId(open ? null : o._id)} className={`cursor-pointer ${isSel ? 'bg-emerald-50/70' : open ? 'bg-pink-50/60' : ''}`}>
                        <td onClick={(e) => e.stopPropagation()}>
                          {st.status !== 'settled' && (
                            <input type="checkbox" checked={isSel} onChange={() => toggle(o._id)} className="w-4 h-4 cursor-pointer" />
                          )}
                        </td>
                        <td>
                          <div className="flex items-center gap-2 font-mono font-bold text-brand-indigo text-xs">
                            <ChevronDown size={14} className={`text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`} />
                            {o.orderNumber}
                          </div>
                          <span className="text-xs text-slate-400">{o.source} · {date(o.createdAt)}</span>
                        </td>
                        <td>
                          <p className="font-bold text-slate-900 text-sm m-0">{o.customerName || 'Walk-in'}</p>
                          <p className="text-xs text-slate-400 m-0">{o.customerPhone || '—'}</p>
                        </td>
                        <td className="text-slate-700 whitespace-nowrap">{rs(st.grossAmount)}</td>
                        <td className="text-xs text-rose-600 whitespace-nowrap">{st.feeAmount > 0 ? `− ${rs(st.feeAmount)} (${st.feeRate}%)` : '—'}</td>
                        <td className="font-bold text-emerald-700 whitespace-nowrap">{rs(net(o))}</td>
                        <td className="whitespace-nowrap text-xs">
                          {st.status === 'settled' ? (
                            <span className="text-emerald-700">Received {date(st.settledAt)}</span>
                          ) : (
                            <>
                              <p className={`font-bold m-0 ${st.status === 'late' ? 'text-rose-600' : 'text-slate-800'}`}>{date(st.expectedDate)}</p>
                              <p className={`m-0 ${st.status === 'late' ? 'text-rose-600' : 'text-slate-500'}`}>
                                {st.daysLeft < 0 ? `${Math.abs(st.daysLeft)} days late` : st.daysLeft === 0 ? 'Due today' : `in ${st.daysLeft} days`}
                              </p>
                            </>
                          )}
                        </td>
                        <td><span className={`ds-badge ${badge.badge}`}>{badge.label}</span></td>
                        <td onClick={(e) => e.stopPropagation()} className="whitespace-nowrap">
                          {st.status === 'settled' ? (
                            <button type="button" onClick={() => undo(o)} className="text-xs text-slate-400 hover:text-rose-600 bg-transparent border-0 cursor-pointer">Undo</button>
                          ) : (
                            <button type="button" onClick={() => openReceive(o)} className="inline-flex items-center justify-center gap-1.5 min-w-[150px] px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold shadow-sm border-0 cursor-pointer transition-colors"><CheckCircle2 size={16} /> Mark Received</button>
                          )}
                        </td>
                      </tr>

                      {open && (
                        <tr className="bg-pink-50/30">
                          <td colSpan={9}>
                            <div className="p-3 space-y-3">
                              <div className="flex flex-wrap gap-4 text-xs text-slate-500">
                                <span>Koko Txn: <b className="font-mono text-slate-800">{o.transactionId}</b></span>
                                <span>Koko Ref: <b className="font-mono text-slate-800">{o.kokoRef}</b></span>
                                <span>Order total: <b className="text-slate-800">{rs(o.orderTotal)}</b></span>
                                {st.reference && <span>Settlement ref: <b className="font-mono text-slate-800">{st.reference}</b></span>}
                              </div>
                              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                                {[
                                  ['Customer paid', st.grossAmount, 'text-slate-900', st.feeRate ? `price + ${st.feeRate}% Koko charge` : 'no Koko charge'],
                                  ['Koko keeps', -st.feeAmount, 'text-rose-600', 'the Koko charge'],
                                  ['Koko pays you', net(o), 'text-emerald-700', st.status === 'settled' ? `received ${date(st.settledAt)}` : `by ${date(st.expectedDate)}`],
                                ].map(([label, value, cls, sub]) => (
                                  <div key={label} className="rounded-2xl border border-slate-200 bg-white p-3">
                                    <p className="text-xs font-bold uppercase tracking-wider text-slate-500 m-0">{label}</p>
                                    <p className={`text-sm font-bold m-0 mt-1 ${cls}`}>{value < 0 ? '− ' : ''}{rs(Math.abs(value))}</p>
                                    <p className="text-xs text-slate-400 m-0">{sub}</p>
                                  </div>
                                ))}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
                {!loading && orders.length === 0 && (
                  <tr><td colSpan={9} className="text-center text-xs text-slate-400 py-8">No Koko orders match these filters</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {receiving && (
        <div className="ds-modal-overlay" onClick={() => setReceiving(null)}>
          <div className="ds-modal ds-modal-sm" onClick={(e) => e.stopPropagation()}>
            <div className="ds-modal-header">
              <h2 className="ds-modal-title">{receiving === 'bulk' ? `Mark ${selected.size} Koko Payments Received` : 'Koko Payment Received'}</h2>
              <button onClick={() => setReceiving(null)} className="p-1.5 rounded-lg hover:bg-gray-100"><X size={20} /></button>
            </div>
            <form onSubmit={save} className="ds-modal-body space-y-4">
              {receiving === 'bulk' ? (
                <div className="rounded-xl bg-emerald-50 border border-emerald-100 p-3 text-xs text-slate-700 max-h-40 overflow-y-auto space-y-1">
                  {selectedOrders.map((o) => (
                    <div key={o._id} className="flex justify-between gap-3">
                      <span className="font-mono">{o.orderNumber}</span>
                      <span className="font-bold">{rs(net(o))}</span>
                    </div>
                  ))}
                  <div className="flex justify-between gap-3 pt-1 border-t border-emerald-200 font-bold text-emerald-800">
                    <span>Total received</span>
                    <span>{rs(selectedTotal)}</span>
                  </div>
                </div>
              ) : (
                <>
                  <p className="text-xs text-slate-500 m-0">
                    {receiving.orderNumber} · customer paid {rs(receiving.settlement.grossAmount)}
                    {receiving.settlement.feeAmount > 0 && <> − Koko fee {rs(receiving.settlement.feeAmount)}</>}
                  </p>
                  <div className="ds-form-group">
                    <label className="ds-label">Amount Received (Rs.)</label>
                    <input type="number" step="0.01" min="0" required value={form.receivedAmount} onChange={(e) => setForm({ ...form, receivedAmount: e.target.value })} className="ds-input" />
                    {Number(form.receivedAmount) !== receiving.settlement.netAmount && form.receivedAmount !== '' && (
                      <p className="text-xs text-amber-600 m-0 mt-1">
                        <AlertTriangle size={12} className="inline" /> Expected {rs(receiving.settlement.netAmount)} — difference {rs(Number(form.receivedAmount) - receiving.settlement.netAmount)}
                      </p>
                    )}
                  </div>
                </>
              )}
              <div className="ds-form-group">
                <label className="ds-label">Date Received</label>
                <input type="date" required value={form.receivedDate} max={shiftDays(0)} onChange={(e) => setForm({ ...form, receivedDate: e.target.value })} className="ds-input" />
              </div>
              <div className="ds-form-group">
                <label className="ds-label">Bank / Koko Reference (optional)</label>
                <input value={form.reference} onChange={(e) => setForm({ ...form, reference: e.target.value })} placeholder="e.g. bank transfer ref" className="ds-input" />
              </div>
              <div className="ds-modal-footer px-0 pb-0">
                <button type="button" onClick={() => setReceiving(null)} className="ds-btn ds-btn-ghost">Cancel</button>
                <button type="submit" disabled={saving} className="ds-btn ds-btn-success">{saving ? 'Saving...' : 'Save'}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </DashboardLayout>
  );
};

export default AdminKoko;
