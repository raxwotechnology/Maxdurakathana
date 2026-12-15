'use client';

import { useState, useEffect } from 'react';
import { 
  Clock, 
  Search, 
  Filter, 
  Calendar, 
  User, 
  CreditCard, 
  CheckCircle, 
  AlertCircle, 
  ChevronRight,
  Printer,
  Download,
  Plus,
  Trash2,
  Edit,
  Lock,
  X
} from 'lucide-react';
import { getHPRecords, recordHPPayment, deleteHPRecord, updateHPRecord, getAccounts, getHPById } from '../../services/api';
import { toast } from 'react-toastify';
import DashboardLayout from '../../components/DashboardLayout';
import { adminNavGroups as defaultNavItems } from './adminNavItems';
import { managerNavGroups } from '../storeOwner/managerNavItems';
import { getEmployeeNavGroups } from '../employee/employeeNav';
import useAuthStore from '../../store/authStore';
import useSettingsStore from '../../store/settingsStore';
import ProviderSelect from '../../components/ProviderSelect';
import DeleteConfirmationModal from '../../components/DeleteConfirmationModal';

const AdminHP = ({ navItems: propNavItems }) => {
  const { user } = useAuthStore();
  const savedProviders = useSettingsStore((s) => s.settings?.hpProviders) ?? ['Knox', 'SnapPay'];
  useEffect(() => { useSettingsStore.getState().fetchSettings(true); }, []); // force: providers may have been added from the POS since the cache was filled
  const navItems = propNavItems || (
    user?.role === 'cashier'
      ? getEmployeeNavGroups('cashier')
      : user?.role === 'manager'
      ? managerNavGroups
      : defaultNavItems
  );
  const [records, setRecords] = useState([]);
  // saved list plus any provider already used on a record, so none is ever missing from the filter
  const providers = [...new Set([...savedProviders, ...records.map((r) => r.provider).filter(Boolean)])];
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [providerFilter, setProviderFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  // Completion date = last installment payment (no completedAt field exists), falling back to last update
  const completedOn = (r) => new Date(r.payments?.length ? r.payments[r.payments.length - 1].date : r.updatedAt);
  const inCompletedRange = (r) => {
    // Completed tab filters by completion date; the other tabs by the date the HP was created
    const d = statusFilter === 'completed' ? completedOn(r) : new Date(r.createdAt);
    // a single picked date means just that day
    const from = dateFrom || dateTo, to = dateTo || dateFrom;
    return (!from || d >= new Date(`${from}T00:00:00`)) && (!to || d <= new Date(`${to}T23:59:59.999`));
  };
  const completedInRange = records.filter(inCompletedRange);
  const [showHistory, setShowHistory] = useState(false);
  const [historySearch, setHistorySearch] = useState('');
  const [historyDate, setHistoryDate] = useState(() => new Date().toLocaleDateString('en-CA'));
  const [showPayModal, setShowPayModal] = useState(false);
  const [selectedHP, setSelectedHP] = useState(null);
  
  // Details Modal states
  const [showDetailsModal, setShowDetailsModal] = useState(false);
  const [selectedHPDetails, setSelectedHPDetails] = useState(null);
  const [loadingDetails, setLoadingDetails] = useState(false);

  // Edit HP Invoice Modal state
  const [showEditModal, setShowEditModal] = useState(false);
  const [editForm, setEditForm] = useState({
    id: '',
    invoiceNo: '',
    customerName: '',
    customerPhone: '',
    customerNic: '',
    customerAddress: '',
    guarantor1Name: '',
    guarantor1Phone: '',
    guarantor1Nic: '',
    guarantor2Name: '',
    guarantor2Phone: '',
    totalAmount: 0,
    downPayment: 0,
    monthlyInstallment: 0,
    status: 'Active'
  });

  const [passcode, setPasscode] = useState('');
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [itemToDelete, setItemToDelete] = useState(null);

  const [payForm, setPayForm] = useState({ amount: '', paymentMethod: 'Cash', accountId: '', referenceNo: '', provider: '', notes: '' });
  const [accounts, setAccounts] = useState([]);

  useEffect(() => {
    fetchData();
    fetchAccounts();
  }, [statusFilter]);

  const fetchData = async () => {
    try {
      setLoading(true);
      const { data } = await getHPRecords({ 
        status: statusFilter === 'all' ? undefined : statusFilter,
        search: search || undefined
      });
      setRecords(data);
    } catch (err) {
      toast.error('Failed to load installment records');
    } finally {
      setLoading(false);
    }
  };

  const fetchAccounts = async () => {
    try {
      const { data } = await getAccounts();
      setAccounts(data || []);
    } catch (err) { console.error(err); }
  };

  const handleOpenDetails = async (recordId) => {
    try {
      setLoadingDetails(true);
      setShowDetailsModal(true);
      const { data } = await getHPById(recordId);
      setSelectedHPDetails(data);
    } catch (err) {
      toast.error('Failed to load agreement details');
      setShowDetailsModal(false);
    } finally {
      setLoadingDetails(false);
    }
  };

  const handlePay = async (e) => {
    e.preventDefault();
    try {
      const { data } = await recordHPPayment(selectedHP._id, payForm);
      if (data?.ledgerWarning) {
        toast.warning(data.ledgerWarning);
      } else {
        toast.success('Payment recorded successfully!');
      }
      setShowPayModal(false);
      fetchData();
      if (showDetailsModal && selectedHPDetails?._id === selectedHP._id) {
        // Refresh details too
        const { data } = await getHPById(selectedHP._id);
        setSelectedHPDetails(data);
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Payment failed');
    }
  };

  const openEditModal = (record) => {
    setEditForm({
      id: record._id,
      invoiceNo: record.invoiceNo || `HP-INV-${record._id.slice(-6).toUpperCase()}`,
      customerName: record.customer?.name || '',
      customerPhone: record.customer?.phone || '',
      customerNic: record.customer?.nic || '',
      customerAddress: record.customer?.address || '',
      guarantor1Name: record.guarantors?.[0]?.name || '',
      guarantor1Phone: record.guarantors?.[0]?.phone || '',
      guarantor1Nic: record.guarantors?.[0]?.nic || '',
      guarantor2Name: record.guarantors?.[1]?.name || '',
      guarantor2Phone: record.guarantors?.[1]?.phone || '',
      totalAmount: record.financials?.totalAmount || 0,
      downPayment: record.financials?.downPayment || 0,
      monthlyInstallment: record.financials?.monthlyInstallment || 0,
      status: record.status || 'Active'
    });
    setShowEditModal(true);
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    try {
      await updateHPRecord(editForm.id, {
        invoiceNo: editForm.invoiceNo,
        customer: {
          name: editForm.customerName,
          phone: editForm.customerPhone,
          nic: editForm.customerNic,
          address: editForm.customerAddress
        },
        guarantors: [
          { name: editForm.guarantor1Name, phone: editForm.guarantor1Phone, nic: editForm.guarantor1Nic },
          { name: editForm.guarantor2Name, phone: editForm.guarantor2Phone }
        ],
        totalAmount: Number(editForm.totalAmount),
        downPayment: Number(editForm.downPayment),
        monthlyInstallment: Number(editForm.monthlyInstallment),
        status: editForm.status
      });
      toast.success('Installment agreement & invoice updated successfully');
      setShowEditModal(false);
      fetchData();
      if (showDetailsModal && selectedHPDetails?._id === editForm.id) {
        const { data } = await getHPById(editForm.id);
        setSelectedHPDetails(data);
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to update installment invoice');
    }
  };

  const handleDeleteClick = (record) => {
    setItemToDelete({ id: record._id, name: `HP Agreement #${record.invoiceNo || record._id.slice(-6).toUpperCase()} (${record.customer?.name || 'Customer'})` });
    setPasscode('');
    setDeleteModalOpen(true);
  };

  const handleDeleteConfirm = async () => {
    if (!itemToDelete) return;
    if (passcode !== '1234' && passcode !== '8888' && passcode !== '0000') {
      toast.error('Invalid Security Passcode! Deletion denied.');
      return;
    }
    try {
      await deleteHPRecord(itemToDelete.id);
      toast.success('Installment agreement deleted successfully');
      setDeleteModalOpen(false);
      setItemToDelete(null);
      setPasscode('');
      fetchData();
      if (showDetailsModal && selectedHPDetails?._id === itemToDelete.id) {
        setShowDetailsModal(false);
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to delete installment agreement');
    }
  };

  const getStatusColor = (status) => {
    switch (status) {
      case 'Completed': return 'bg-emerald-100 text-emerald-700 border-emerald-200';
      case 'Overdue': return 'bg-rose-100 text-rose-700 border-rose-200';
      case 'Defaulted': return 'bg-slate-100 text-slate-700 border-slate-200';
      default: return 'bg-amber-100 text-amber-700 border-amber-200';
    }
  };

  return (
    <DashboardLayout navItems={navItems} title="Hire Purchase">
      <div className="ds-page">
        {/* Header */}
        <div className="ds-page-header">
          <div className="ds-page-header-left">
            <div className="ds-page-header-icon">
              <Clock size={20} strokeWidth={1.75} />
            </div>
            <div>
              <h1 className="ds-page-title">Credit Sales &amp; Installments (HP)</h1>
              <p className="ds-page-subtitle">Monitor credit customer registry, billing installments, and cash receipts history</p>
            </div>
          </div>
          
          <div className="ds-page-header-right">
            <button onClick={() => setShowHistory(true)} className="ds-btn ds-btn-primary">
              History
            </button>
            <button
              onClick={fetchData}
              className="ds-btn ds-btn-secondary"
            >
              Refresh List
            </button>
          </div>
        </div>

        {/* Stats (admin only) */}
        {user?.role === 'admin' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          <div className="ds-stat">
            <div className="ds-stat-label">Active Credit Sales</div>
            <div className="ds-stat-value text-slate-900">{records.filter(r => r.status === 'Active').length}</div>
            <p className="ds-stat-sub">Active agreements</p>
          </div>
          <div className="ds-stat">
            <div className="ds-stat-label text-amber-600">Outstanding Balance</div>
            <div className="ds-stat-value text-amber-600">Rs. {records.reduce((s, r) => s + (r.balanceAmount), 0).toLocaleString()}</div>
            <p className="ds-stat-sub">Pending collection</p>
          </div>
          <div className="ds-stat">
            <div className="ds-stat-label text-emerald-600">Completed Agreements</div>
            <div className="ds-stat-value text-emerald-600">{records.filter(r => r.status === 'Completed').length}</div>
            <p className="ds-stat-sub">Fully settled</p>
          </div>
          <div className="ds-stat">
            <div className="ds-stat-label text-rose-600">Overdue Payments</div>
            <div className="ds-stat-value text-rose-600">{records.filter(r => r.status === 'Overdue').length}</div>
            <p className="ds-stat-sub">Requires follow-up</p>
          </div>
          <div className="ds-stat">
            <div className="ds-stat-label text-indigo-600">Interest Added</div>
            <div className="ds-stat-value text-indigo-600">
              Rs. {records
                .filter(r => (!providerFilter || (providerFilter === 'none' ? !r.provider : r.provider === providerFilter)) && inCompletedRange(r))
                .reduce((s, r) => s + (r.interestAmount || 0), 0)
                .toLocaleString()}
            </div>
            <p className="ds-stat-sub">Total across filtered agreements</p>
          </div>
        </div>
        )}

        {/* Filters & Table */}
        <div className="ds-card">
          <div className="p-4 border-b border-slate-100 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4">
            {/* Tab filter buttons */}
            <div className="ds-tab-bar">
              <button
                onClick={() => setStatusFilter('all')}
                className={`ds-tab-btn ${statusFilter === 'all' ? 'active' : ''}`}
              >
                All HP ({records.length})
              </button>
              <button
                onClick={() => setStatusFilter('outstanding')}
                className={`ds-tab-btn ${statusFilter === 'outstanding' ? 'active' : ''}`}
              >
                Outstanding ({records.filter(r => r.status === 'Active' || r.status === 'Overdue').length})
              </button>
              <button
                onClick={() => setStatusFilter('completed')}
                className={`ds-tab-btn ${statusFilter === 'completed' ? 'active' : ''}`}
              >
                Completed ({records.filter(r => r.status === 'Completed').length})
              </button>
            </div>

            <div className="flex items-center gap-2 flex-1 max-w-xl">
              <select value={providerFilter} style={{ width: "auto", flexShrink: 0 }} onChange={(e) => setProviderFilter(e.target.value)} className="ds-input w-auto shrink-0">
              <option value="">All providers</option>
              {providers.map(p => <option key={p} value={p}>{p} ({records.filter(r => r.provider === p).length})</option>)}
              <option value="none">No provider</option>
            </select>
              <div className="relative flex-1">
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" size={15} />
                <input 
                  type="text" 
                  placeholder="Search invoice, customer, phone, NIC..."
                  className="ds-input pl-10"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && fetchData()}
                />
              </div>
              <button
                onClick={fetchData}
                className="ds-btn ds-btn-primary"
              >
                Search
              </button>
            </div>
          </div>

          {(
            <div className="p-4 border-b border-slate-100 flex flex-wrap items-center gap-3">
              <span className="text-xs font-bold text-slate-500 whitespace-nowrap">{statusFilter === 'completed' ? 'Completed between' : 'Created between'}</span>
              <input type="date" className="ds-input" style={{ width: "150px", flexShrink: 0 }} value={dateFrom} max={dateTo || undefined} onChange={(e) => setDateFrom(e.target.value)} />
              <span className="text-xs text-slate-400">to</span>
              <input type="date" className="ds-input" style={{ width: "150px", flexShrink: 0 }} value={dateTo} min={dateFrom || undefined} onChange={(e) => setDateTo(e.target.value)} />
              {(dateFrom || dateTo) && <button type="button" className="ds-btn ds-btn-secondary" onClick={() => { setDateFrom(''); setDateTo(''); }}>Clear</button>}
              <div className="flex flex-wrap items-center gap-2 ml-auto">
                <span className="px-2 py-1 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-lg text-[11px] font-bold">{statusFilter === 'completed' ? 'Completed' : 'Total'}: {completedInRange.length}</span>
                {[...providers, 'none'].map((p) => {
                  const n = completedInRange.filter((r) => (p === 'none' ? !r.provider : r.provider === p)).length;
                  return (p !== 'none' || n > 0) && <span key={p} className="px-2 py-1 bg-sky-50 text-sky-700 border border-sky-200 rounded-lg text-[11px] font-bold">{p === 'none' ? 'No provider' : p}: {n}</span>;
                })}
              </div>
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="ds-table [&_th]:!px-2 [&_th]:!whitespace-normal [&_td]:!px-2 [&_td]:!text-xs">
              <thead>
                <tr>
                  <th>Invoice / Code</th>
                  <th>Customer</th>
                  <th>Product Sold</th>
                  <th>Original Price</th>
                  <th>Interest</th>
                  <th>Advance Paid</th>
                  <th>Total Payable</th>
                  <th>Total Paid</th>
                  <th>Installment</th>
                  <th>Next Due</th>
                  <th>Outstanding</th>
                  <th className="text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td colSpan="12" className="py-20 text-center"><span className="pos-spinner-sm" /></td></tr>
                ) : records.length === 0 ? (
                  <tr><td colSpan="12" className="py-20 text-center text-slate-400 font-medium">No installment plans found</td></tr>
                ) : records.filter(r => (!providerFilter || (providerFilter === 'none' ? !r.provider : r.provider === providerFilter)) && inCompletedRange(r)).map((record) => {
                  const invoiceDisplay = record.invoiceNo || record.orderId?.invoiceNo || record.orderId?.orderNumber || `HP-${record._id.slice(-6).toUpperCase()}`;
                  return (
                    <tr key={record._id} className="hover:bg-slate-50/50 transition-all group">
                      <td className="px-4 py-4 whitespace-nowrap">
                        <span className="inline-block px-2.5 py-1 bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-lg text-xs font-bold tracking-wide">
                          {record.hpCode || `#${invoiceDisplay}`}
                        </span>
                        <div className="mt-1 flex items-center gap-2">
                          {record.provider && (
                            <span className="inline-block px-2 py-0.5 bg-sky-50 text-sky-700 border border-sky-200 rounded-lg text-[10px] font-bold">{record.provider}</span>
                          )}
                          <span className="text-[11px] text-slate-400 font-medium">
                            {new Date(record.startDate || record.createdAt).toLocaleDateString()}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-4 whitespace-nowrap">
                        <p className="text-xs font-bold text-dark-navy">{record.customer.name}</p>
                        <p className="text-[11px] text-slate-500 font-medium">{record.customer.phone}</p>
                        <p className="text-[11px] text-slate-500 font-medium">{record.customer.nic}</p>
                      </td>
                      <td className="px-4 py-4 text-slate-600 max-w-[160px]" title={record.orderId?.items?.map(i => `${i.name} (x${i.quantity})${i.imei?.length ? ` IMEI: ${i.imei.join(', ')}` : ''}`).join(', ')}>
                        <p className="truncate">{record.orderId?.items?.map(i => i.name).join(', ') || 'HP Order Items'}</p>
                        {record.orderId?.items?.flatMap(i => i.imei || []).map(e => (
                          <p key={e} className="text-[10px] text-slate-400 font-medium">IMEI: {e}</p>
                        ))}
                      </td>
                      <td className="px-4 py-4 text-slate-700">
                        Rs. {record.totalAmount.toLocaleString()}
                      </td>
                      <td className="px-4 py-4 text-indigo-600">
                        Rs. {(record.interestAmount || 0).toLocaleString()}
                      </td>
                      <td className="px-4 py-4 text-emerald-600">
                        Rs. {record.downPayment.toLocaleString()}
                      </td>
                      <td className="px-4 py-4 text-slate-900">
                        Rs. {record.netTotal.toLocaleString()}
                      </td>
                      <td className="px-4 py-3 align-top min-w-[230px]">
                        <p className="font-bold text-emerald-600">Rs. {(record.totalPaid || 0).toLocaleString()}</p>
                        <div className="mt-1.5 space-y-1.5">
                          {record.payments?.map((p, i) => (
                            <div key={p._id || i} className="rounded-lg border border-emerald-100 bg-emerald-50/50 px-2.5 py-1.5">
                              <div className="flex items-center justify-between gap-3">
                                <span className="font-bold text-emerald-700">Rs. {p.amount.toLocaleString()}</span>
                                <span className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-[10px] font-bold text-slate-600">
                                  {p.paymentMethod}{p.provider ? ` · ${p.provider}` : ''}
                                </span>
                              </div>
                              <p className="text-[10px] text-slate-500">{new Date(p.date || p.createdAt).toLocaleString()}</p>
                              <p className="text-[10px] text-slate-400">
                                {[p.accountId?.name, p.receivedBy?.name && `by ${p.receivedBy.name}`].filter(Boolean).join(' · ')}
                              </p>
                              {p.receiptNo && <p className="text-[10px] text-slate-400 font-mono">{p.receiptNo}</p>}
                              {(p.notes || p.referenceNo) && <p className="txt-[10px] italic text-slate-400">{p.notes || p.referenceNo}</p>}
                            </div>
                          ))}
                        </div>
                      </td>
                      <td className="px-4 py-4">
                        <p className="font-semibold text-dark-navy">Rs. {record.installmentAmount.toLocaleString()}/mo</p>
                        <p className="text-xs text-slate-400 font-medium">{record.numberOfInstallments} installments ({record.installmentType})</p>
                      </td>
                      <td className="px-4 py-4 text-slate-600">
                        {record.nextDueDate ? new Date(record.nextDueDate).toLocaleDateString() : 'N/A'}
                      </td>
                      <td className="px-4 py-4">
                        <span className={`text-xs font-bold block ${record.balanceAmount > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                          Rs. {record.balanceAmount.toLocaleString()}
                        </span>
                        <span className={`inline-block px-2 py-0.5 mt-1 rounded-full text-xs font-bold border ${getStatusColor(record.status)}`}>
                          {record.status.toUpperCase()}
                        </span>
                      </td>
                      <td className="px-4 py-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button 
                            onClick={() => handleOpenDetails(record._id)}
                            className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-dark-navy rounded-lg text-xs font-bold transition-all"
                          >
                            Details
                          </button>
                          <button 
                            onClick={() => { setSelectedHP(record); setPayForm({ ...payForm, amount: record.installmentAmount }); setShowPayModal(true); }}
                            disabled={record.status === 'Completed'}
                            className="px-2.5 py-1 bg-primary-blue text-white rounded-lg text-xs font-bold hover:bg-blue-600 transition-all shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
                          >
                            Pay
                          </button>
                          <button 
                            onClick={() => openEditModal(record)}
                            className="p-1 rounded text-amber-600 hover:text-amber-700 hover:bg-amber-50 transition-all"
                            title="Edit Agreement & Invoice"
                          >
                            <Edit size={14} />
                          </button>
                          <button 
                            onClick={() => handleDeleteClick(record)}
                            className="p-1 rounded text-red-400 hover:text-red-600 hover:bg-red-50 transition-all"
                            title="Delete Agreement"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Payment history popup: every HP payment (incl. advance) by date */}
      {showHistory && (() => {
        const day = (d) => new Date(d).toLocaleDateString('en-CA');
        const entries = records.flatMap((r) => [
          ...(r.downPayment > 0 ? [{ key: `${r._id}-adv`, r, amount: r.downPayment, method: 'Advance', date: r.startDate || r.createdAt }] : []),
          ...(r.payments || []).map((p, i) => ({ key: p._id || `${r._id}-${i}`, r, p, amount: p.amount, method: p.paymentMethod, date: p.date || p.createdAt })),
        ]).filter((e) => !historyDate || day(e.date) === historyDate)
          .filter((e) => {
            const q = historySearch.trim().toLowerCase();
            return !q || [e.r.hpCode, e.r.invoiceNo, e.r.customer?.name, e.r.customer?.phone, e.r.customer?.nic, e.p?.receiptNo, e.p?.receivedBy?.name, e.method]
              .some((v) => v && String(v).toLowerCase().includes(q));
          })
          .sort((a, b) => new Date(b.date) - new Date(a.date));
        const total = entries.reduce((s, e) => s + e.amount, 0);
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-dark-navy/40 backdrop-blur-[2px]">
            <div className="bg-white rounded-3xl w-full max-w-3xl overflow-hidden shadow-2xl max-h-[90vh] flex flex-col">
              <div className="shrink-0 px-5 py-3 border-b border-card-border bg-indigo-50/50 space-y-2.5">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-4">
                    <button onClick={() => setShowHistory(false)} className="shrink-0 h-9 px-4 mr-2 rounded-lg bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700">← Back</button>
                    <h3 className="text-lg font-bold text-dark-navy whitespace-nowrap">HP Payment History</h3>
                  </div>
                  <button onClick={() => setShowHistory(false)} aria-label="Close" className="text-slate-400 hover:text-rose-500 text-lg font-bold leading-none">✕</button>
                </div>
                <div className="flex items-center gap-2">
                  <input type="text" value={historySearch} onChange={(e) => setHistorySearch(e.target.value)} placeholder="Search name, phone, HP code, receipt..." className="flex-1 min-w-0 h-9 px-3 rounded-lg border border-card-border bg-white text-xs outline-none focus:border-indigo-400" />
                  <input type="date" value={historyDate} onChange={(e) => setHistoryDate(e.target.value)} className="shrink-0 w-36 h-9 px-2 rounded-lg border border-card-border bg-white text-xs outline-none focus:border-indigo-400" />
                  <button onClick={() => setHistoryDate('')} className={`shrink-0 h-9 px-3 rounded-lg text-xs font-bold border ${historyDate ? 'bg-white border-card-border text-slate-500 hover:text-slate-800' : 'bg-indigo-600 border-indigo-600 text-white'}`}>All dates</button>
                </div>
              </div>
              <div className="px-5 py-2 text-xs font-bold text-slate-600 border-b border-slate-100">
                {entries.length} payment(s) · Total <span className="text-emerald-600">Rs. {total.toLocaleString()}</span>
              </div>
              <div className="overflow-y-auto p-5 space-y-2">
                {entries.length === 0 ? (
                  <p className="py-10 text-center text-slate-400 font-medium">No HP payments on this date</p>
                ) : entries.map((e) => (
                  <div key={e.key} className="rounded-xl border border-emerald-100 bg-emerald-50/50 px-3 py-2 flex justify-between gap-4">
                    <div>
                      <p className="text-xs font-bold text-dark-navy">
                        {e.r.hpCode || e.r.invoiceNo} · {e.r.customer?.name}
                        <span className="ml-2 font-medium text-slate-400">{e.r.customer?.phone}</span>
                      </p>
                      <p className="text-[10px] text-slate-500">
                        {e.p ? new Date(e.date).toLocaleString() : new Date(e.date).toLocaleDateString()}
                        {e.p && [e.p.accountId?.name, e.p.receivedBy?.name && `by ${e.p.receivedBy.name}`].filter(Boolean).map((t) => ` · ${t}`)}
                        {e.p?.receiptNo && ` · ${e.p.receiptNo}`}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-bold text-emerald-700 text-sm">Rs. {e.amount.toLocaleString()}</p>
                      <p className="text-[10px] font-bold text-slate-500">{e.method}{e.p?.provider ? ` · ${e.p.provider}` : ''}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Details & History Modal */}
      {showDetailsModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-dark-navy/40 backdrop-blur-[2px]">
          <div className="bg-white rounded-3xl w-full max-w-4xl overflow-hidden shadow-2xl animate-fade-in max-h-[90vh] flex flex-col">
            <div className="p-6 border-b border-card-border flex justify-between items-center bg-indigo-50/50">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-lg font-bold text-dark-navy">Credit Sale Agreement Details</h3>
                  {selectedHPDetails && (
                    <span className="px-2.5 py-0.5 bg-indigo-600 text-white rounded-lg text-xs font-bold">
                      #{selectedHPDetails.invoiceNo || selectedHPDetails.orderId?.invoiceNo || selectedHPDetails.orderId?.orderNumber || `HP-${selectedHPDetails._id.slice(-6).toUpperCase()}`}
                    </span>
                  )}
                </div>
                {selectedHPDetails && (
                  <span className={`inline-block mt-1 px-2.5 py-0.5 rounded-full text-xs font-bold border ${getStatusColor(selectedHPDetails.status)}`}>
                    {selectedHPDetails.status.toUpperCase()}
                  </span>
                )}
              </div>
              <button onClick={() => setShowDetailsModal(false)} className="text-slate-400 hover:text-rose-500 text-sm font-bold">Close</button>
            </div>
            
            {loadingDetails ? (
              <div className="p-20 text-center flex-1 flex items-center justify-center">
                <span className="pos-spinner-sm" />
              </div>
            ) : selectedHPDetails ? (
              <div className="p-6 overflow-y-auto space-y-6 flex-1">
                {/* 2-Column Overview */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {/* Left Column: Customer & Guarantors */}
                  <div className="space-y-4">
                    <div className="bg-slate-50 p-4 rounded-2xl border border-slate-100">
                      <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">Customer Information</h4>
                      <p className="text-sm font-bold text-dark-navy">{selectedHPDetails.customer.name}</p>
                      <p className="text-xs text-slate-600">Phone: {selectedHPDetails.customer.phone}</p>
                      <p className="text-xs text-slate-600">NIC: {selectedHPDetails.customer.nic}</p>
                      {selectedHPDetails.customer.address && (
                        <p className="text-xs text-slate-500 mt-1">Address: {selectedHPDetails.customer.address}</p>
                      )}
                    </div>

                    {selectedHPDetails.customer.guarantors && selectedHPDetails.customer.guarantors.length > 0 && (
                      <div className="bg-slate-50 p-4 rounded-2xl border border-slate-100">
                        <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">Guarantor Details</h4>
                        {selectedHPDetails.customer.guarantors.map((g, idx) => (
                          <div key={idx} className="border-t border-slate-200/60 first:border-0 pt-2 first:pt-0 mt-2 first:mt-0">
                            <p className="text-xs font-bold text-dark-navy">{g.name}</p>
                            <p className="text-xs text-slate-600">Phone: {g.phone} | NIC: {g.nic}</p>
                            {g.address && <p className="text-xs text-slate-500">Address: {g.address}</p>}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Right Column: Financial breakdown */}
                  <div className="space-y-4">
                    <div className="bg-slate-50 p-4 rounded-2xl border border-slate-100">
                      <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">Products Purchased</h4>
                      {selectedHPDetails.orderId?.items?.map((item, idx) => (
                        <div key={idx} className="flex justify-between text-xs py-1 border-b border-slate-200/40 last:border-0">
                          <span className="font-semibold text-slate-700">{item.name} (x{item.quantity})</span>
                          <span className="text-slate-500">Rs. {(item.price * item.quantity).toLocaleString()}</span>
                        </div>
                      )) || <p className="text-xs text-slate-400 italic">No products listed</p>}
                    </div>

                    <div className="bg-slate-50 p-4 rounded-2xl border border-slate-100 space-y-1.5 text-xs">
                      <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">Financial Summary</h4>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Original Product Price:</span>
                        <span className="font-bold text-slate-700">Rs. {selectedHPDetails.totalAmount.toLocaleString()}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Advance Paid:</span>
                        <span className="font-bold text-emerald-600">Rs. {selectedHPDetails.downPayment.toLocaleString()}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Principal Balance:</span>
                        <span className="font-bold text-slate-700">Rs. {(selectedHPDetails.totalAmount - selectedHPDetails.downPayment).toLocaleString()}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Interest Added:</span>
                        <span className="font-bold text-amber-600">Rs. {(selectedHPDetails.interestAmount || 0).toLocaleString()}</span>
                      </div>
                      <div className="flex justify-between pt-1 border-t border-slate-200">
                        <span className="font-bold text-slate-700">Total Payable Amount:</span>
                        <span className="font-bold text-slate-900">Rs. {selectedHPDetails.netTotal.toLocaleString()}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Installment Plan:</span>
                        <span className="font-bold text-slate-700">Rs. {selectedHPDetails.installmentAmount.toLocaleString()}/mo ({selectedHPDetails.numberOfInstallments}x)</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slte-500">Total Payments Paid:</span>
                        <span className="font-bold text-emerald-600">Rs. {selectedHPDetails.totalPaid.toLocaleString()}</span>
                      </div>
                      <div className="flex justify-between pt-1 border-t border-slate-200">
                        <span className="font-bold text-slate-700">Current Outstanding Balance:</span>
                        <span className="font-bold text-rose-600">Rs. {selectedHPDetails.balanceAmount.toLocaleString()}</span>
                      </div>
                      <div className="flex justify-between text-xs text-slate-500 pt-1">
                        <span>Agreement Date:</span>
                        <span className="font-semibold text-slate-700">{new Date(selectedHPDetails.startDate || selectedHPDetails.createdAt).toLocaleDateString()}</span>
                      </div>
                      <div className="flex justify-between text-xs text-slate-500">

                        <span>Original Cashier:</span>
                        <span>{selectedHPDetails.createdBy?.name || 'System'}</span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Bottom section: Detailed Payment History */}
                <div className="bg-white rounded-2xl border border-card-border overflow-hidden">
                  <div className="bg-slate-50 p-4 border-b border-card-border">
                    <h4 className="text-xs font-bold text-dark-navy uppercase tracking-wider">Installment Payments Ledger</h4>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="ds-table">
                      <thead>
                        <tr className="bg-slate-50/50 border-b border-card-border text-slate-500 font-bold">
                          <th className="px-4 py-2.5">Receipt No</th>
                          <th className="px-4 py-2.5">Date</th>
                          <th className="px-4 py-2.5">Amount</th>
                          <th className="px-4 py-2.5">Method</th>
                          <th className="px-4 py-2.5">Bank Account</th>
                          <th className="px-4 py-2.5">Cashier</th>
                          <th className="px-4 py-2.5">Notes</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {(!selectedHPDetails.payments || selectedHPDetails.payments.length === 0) ? (
                          <tr>
                            <td colSpan="7" className="px-4 py-8 text-center text-slate-400 italic">No payments received yet</td>
                          </tr>
                        ) : (
                          selectedHPDetails.payments.map((p) => (
                            <tr key={p._id} className="hover:bg-slate-50/50">
                              <td className="px-4 py-2.5 font-bold text-slate-700">{p.receiptNo || 'N/A'}</td>
                              <td className="px-4 py-2.5">{new Date(p.date || p.createdAt).toLocaleString()}</td>
                              <td className="px-4 py-2.5 font-bold text-emerald-600">Rs. {p.amount.toLocaleString()}</td>
                              <td className="px-4 py-2.5 text-slate-600">{p.paymentMethod}{p.provider ? ` · ${p.provider}` : ''}</td>
                              <td className="px-4 py-2.5 text-slate-600">{p.accountId?.name || 'N/A'}</td>
                              <td className="px-4 py-2.5 text-slate-600">{p.receivedBy?.name || 'N/A'}</td>
                              <td className="px-4 py-2.5 text-slate-500 italic">{p.notes || p.referenceNo || '-'}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      )}

      {/* Pay Modal */}
      {showPayModal && selectedHP && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-dark-navy/40 backdrop-blur-[2px]">
          <div className="bg-white rounded-3xl w-full max-w-md overflow-hidden shadow-2xl animate-fade-in">
            <div className="p-6 border-b border-card-border flex justify-between items-center bg-indigo-50/50">
              <h3 className="text-lg font-bold text-dark-navy">Record Payment</h3>
              <button onClick={() => setShowPayModal(false)} className="text-slate-400 hover:text-rose-500 font-bold text-sm">Close</button>
            </div>
            <form onSubmit={handlePay} className="p-6 space-y-4">
              <div className="p-4 bg-slate-50 rounded-2xl border border-slate-100">
                <p className="text-xs txt-slate-500 font-bold uppercase tracking-wider mb-1">Customer</p>
                <p className="text-sm font-bold text-dark-navy">{selectedHP.customer.name}</p>
                <p className="text-xs text-slate-400">{selectedHP.customer.phone}</p>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-500 mb-1.5">Amount (Rs.) *</label>
                <input required type="number" value={payForm.amount} onChange={(e) => setPayForm({...payForm, amount: e.target.value})}
                  className="w-full border border-card-border rounded-xl py-3 px-4 text-sm focus:outline-none focus:ring-2 focus:ring-primary-blue font-bold text-primary-blue" />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-500 mb-1.5">Method</label>
                  <select value={payForm.paymentMethod} onChange={(e) => setPayForm({...payForm, paymentMethod: e.target.value})}
                    className="w-full border border-card-border rounded-xl py-3 px-4 text-sm focus:outline-none">
                    <option value="Cash">Cash</option>
                    <option value="Bank Transfer">Bank Transfer</option>
                    <option value="Card">Card</option>
                  </select>
                  <ProviderSelect value={payForm.provider} noneLabel="No provider" onChange={(v) => setPayForm((f) => ({...f, provider: v}))}
                    className="w-full border border-card-border rounded-xl py-3 px-4 text-sm focus:outline-none mt-2" />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-500 mb-1.5">Account</label>
                  <select required value={payForm.accountId} onChange={(e) => setPayForm({...payForm, accountId: e.target.value})}
                    className="w-full border border-card-border rounded-xl py-3 px-4 text-sm focus:outline-none">
                    <option value="">Select Account</option>
                    {accounts.map(a => <option key={a._id} value={a._id}>{a.name}</option>)}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-500 mb-1.5">Reference / Notes</label>
                <input value={payForm.notes} onChange={(e) => setPayForm({...payForm, notes: e.target.value})}
                  placeholder="Additional notes..." className="w-full border border-card-border rounded-xl py-3 px-4 text-sm focus:outline-none" />
              </div>

              <button type="submit" className="w-full bg-primary-blue text-white py-3.5 rounded-xl font-bold shadow-lg shadow-blue-200 hover:bg-blue-600 transition-all">
                Record Payment
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Edit HP Agreement & Invoice Modal */}
      {showEditModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-[2px] z-[100] flex items-center justify-center p-4 animate-fade-in" onClick={() => setShowEditModal(false)}>
          <div className="bg-white rounded-3xl border border-slate-100 shadow-2xl w-full max-w-2xl p-6 text-left max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
            <div className="flex items-center jusify-between border-b border-slate-100 pb-3 mb-4">
              <h3 className="font-bold text-slate-900 text-base flex items-center gap-2 m-0 text-amber-600">
                <Edit size={18} /> Edit Installment Agreement & Invoice Details
              </h3>
              <button onClick={() => setShowEditModal(false)} className="p-1 text-slate-400 hover:text-slate-600 bg-slate-100 rounded-full border-0 cursor-pointer">
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">Invoice Number (#)</label>
                  <input
                    type="text"
                    value={editForm.invoiceNo}
                    onChange={(e) => setEditForm({ ...editForm, invoiceNo: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl py-2.5 px-3.5 text-xs font-bold text-slate-900"
                    placeholder="e.g. HP-INV-00123"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">Agreement Status</label>
                  <select
                    value={editForm.status}
                    onChange={(e) => setEditForm({ ...editForm, status: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl py-2.5 px-3.5 text-xs font-bold text-slate-900 cursor-pointer"
                  >
                    <option value="Active">Active</option>
                    <option value="Completed">Completed</option>
                    <option value="Overdue">Overdue</option>
                    <option value="Defaulted">Defaulted</option>
                  </select>
                </div>
              </div>

              {/* Customer Details */}
              <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200/60 space-y-3">
                <h4 className="font-bold text-slate-800 m-0 uppercase tracking-wider text-xs">Customer Details</h4>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-bold text-slate-600 block mb-1">Customer Name</label>
                    <input
                      type="text"
                      value={editForm.customerName}
                      onChange={(e) => setEditForm({ ...editForm, customerName: e.target.value })}
                      className="w-full bg-white border border-slate-200 rounded-xl py-2 px-3 text-xs font-semibold text-slate-800"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-slate-600 block mb-1">Phone Number</label>
                    <input
                      type="text"
                      value={editForm.customerPhone}
                      onChange={(e) => setEditForm({ ...editForm, customerPhone: e.target.value })}
                      className="w-full bg-white border border-slate-200 rounded-xl py-2 px-3 text-xs font-semibold text-slate-800"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-slate-600 block mb-1">NIC Number</label>
                    <input
                      type="text"
                      value={editForm.customerNic}
                      onChange={(e) => setEditForm({ ...editForm, customerNic: e.target.value })}
                      className="w-full bg-white border border-slate-200 rounded-xl py-2 px-3 text-xs font-semibold text-slate-800"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-slate-600 block mb-1">Address</label>
                    <input
                      type="text"
                      value={editForm.customerAddress}
                      onChange={(e) => setEditForm({ ...editForm, customerAddress: e.target.value })}
                      className="w-full bg-whte border border-slate-200 rounded-xl py-2 px-3 text-xs font-semibold text-slate-800"
                    />
                  </div>
                </div>
              </div>

              {/* Financial Terms */}
              <div className="bg-amber-50/60 p-4 rounded-2xl border border-amber-200/60 space-y-3">
                <h4 className="font-bold text-amber-900 m-0 uppercase tracking-wider text-xs">Financial Agreement Terms</h4>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <label className="text-xs font-bold text-slate-700 block mb-1">Total Agreement Price (Rs.)</label>
                    <input
                      type="number"
                      value={editForm.totalAmount}
                      onChange={(e) => setEditForm({ ...editForm, totalAmount: e.target.value })}
                      className="w-full bg-white border border-amber-200 rounded-xl py-2 px-3 text-xs font-bold text-amber-900"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-slate-700 block mb-1">Down Payment (Rs.)</label>
                    <input
                      type="number"
                      value={editForm.downPayment}
                      onChange={(e) => setEditForm({ ...editForm, downPayment: e.target.value })}
                      className="w-full bg-white border border-amber-200 rounded-xl py-2 px-3 text-xs font-bold text-amber-900"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-slate-700 block mb-1">Monthly Installment (Rs.)</label>
                    <input
                      type="number"
                      value={editForm.monthlyInstallment}
                      onChange={(e) => setEditForm({ ...editForm, monthlyInstallment: e.target.value })}
                      className="w-full bg-white border border-amber-200 rounded-xl py-2 px-3 text-xs font-bold text-amber-900"
                    />
                  </div>
                </div>
              </div>

              {/* Guarantors Info */}
              <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200/60 space-y-3">
                <h4 className="font-bold text-slate-800 m-0 uppercase tracking-wider text-xs">Guarantor Information</h4>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <span className="font-bold text-slate-700 text-xs uppercase">Guarantor 1</span>
                    <input
                      type="text"
                      value={editForm.guarantor1Name}
                      onChange={(e) => setEditForm({ ...editForm, guarantor1Name: e.target.value })}
                      placeholder="Name"
                      className="w-full bg-white border border-slate-200 rounded-xl py-2 px-3 text-xs"
                    />
                    <input
                      type="text"
                      value={editForm.guarantor1Phone}
                      onChange={(e) => setEditForm({ ...editForm, guarantor1Phone: e.target.value })}
                      placeholder="Phone"
                      className="w-full bg-white border border-slate-200 rounded-xl py-2 px-3 text-xs"
                    />
                  </div>
                  <div className="space-y-2">
                    <span className="font-bold text-slate-700 text-xs uppercase">Guarantor 2</span>
                    <input
                      type="text"
                      value={editForm.guarantor2Name}
                      onChange={(e) => setEditForm({ ...editForm, guarantor2Name: e.target.value })}
                      placeholder="Name"
                      className="w-full bg-white border border-slate-200 rounded-xl py-2 px-3 text-xs"
                    />
                    <input
                      type="text"
                      value={editForm.guarantor2Phone}
                      onChange={(e) => setEditForm({ ...editForm, guarantor2Phone: e.target.value })}
                      placeholder="Phone"
                      className="w-full bg-white border border-slate-200 rounded-xl py-2 px-3 text-xs"
                    />
                  </div>
                </div>
              </div>

              <div className="flex gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowEditModal(false)}
                  className="px-5 bg-slate-100 hover:bg-slate-200 text-slate-700 py-3 rounded-xl font-bold text-xs uppercase tracking-wider border-0 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 bg-amber-600 hover:bg-amber-700 text-white py-3 rounded-xl font-bold text-xs uppercase tracking-wider transition-all border-0 cursor-pointer shadow-md"
                >
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Passcode Protected HP Deletion Modal */}
      {deleteModalOpen && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-[2px] z-[100] flex items-center justify-center p-4 animate-fade-in" onClick={() => setDeleteModalOpen(false)}>
          <div className="bg-white rounded-3xl border border-slate-100 shadow-2xl w-full max-w-md p-6 text-left" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-4">
              <h3 className="font-bold text-slate-900 text-base flex items-center gap-2 m-0 text-rose-600">
                <Lock size={18} /> Confirm HP Invoice Deletion
              </h3>
              <button onClick={() => setDeleteModalOpen(false)} className="p-1 text-slate-400 hover:text-slate-600 bg-slate-100 rounded-full border-0 cursor-pointer">
                <X size={16} />
              </button>
            </div>

            <p className="text-xs text-slate-600 mb-4 leading-relaxed">
              Are you sure you want to permanently delete <strong>{itemToDelete?.name}</strong>? This action cannot be undone.
            </p>

            <div className="mb-5">
              <label className="text-xs font-bold text-slate-700 block mb-1.5 flex items-center gap-1">
                <Lock size={13} className="text-amber-600" /> Enter Security Passcode (Admin/Manager):
              </label>
              <input
                type="password"
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder="Enter passcode (e.g. 1234)"
                className="w-full bg-slate-50 border border-slate-200 rounded-xl py-2.5 px-3.5 text-sm font-bold text-slate-900 text-center tracking-widest"
                autoFocus
              />
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setDeleteModalOpen(false)}
                className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-700 py-3 rounded-xl font-bold text-xs uppercase tracking-wider border-0 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDeleteConfirm}
                className="flex-1 bg-rose-600 hover:bg-rose-700 text-white py-3 rounded-xl font-bold text-xs uppercase tracking-wider transition-all border-0 cursor-pointer shadow-md"
              >
                Delete Invoice
              </button>
            </div>
          </div>
        </div>
      )}
    </DashboardLayout>
  );
};

export default AdminHP;
