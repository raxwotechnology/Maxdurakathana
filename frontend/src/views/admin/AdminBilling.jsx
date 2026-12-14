'use client';

import { useState, useEffect, useCallback } from 'react';
import { FileText, Printer, Banknote } from 'lucide-react';
import { toast } from 'react-toastify';
import DashboardLayout from '../../components/DashboardLayout';
import { adminNavGroups as defaultNavItems } from './adminNavItems';
import { getAdminInvoices, recordInvoicePayment, getInvoicePdf } from '../../services/api';

const statusCls = {
  UNPAID: 'bg-amber-100 text-amber-700',
  PAID: 'bg-emerald-100 text-emerald-700',
  VOID: 'bg-slate-100 text-slate-500',
};

const money = (n) => `Rs ${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const AdminBilling = ({ navItems: propNavItems }) => {
  const navItems = propNavItems || defaultNavItems;
  const [data, setData] = useState({ invoices: [], pages: 1 });
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await getAdminInvoices({ status: status || undefined, search: search || undefined, page });
      setData(data);
    } catch {
      toast.error('Failed to load invoices');
    } finally {
      setLoading(false);
    }
  }, [status, search, page]);

  useEffect(() => {
    load();
  }, [load]);

  const openPdf = async (inv) => {
    try {
      const { data: blob } = await getInvoicePdf(inv._id);
      window.open(URL.createObjectURL(new Blob([blob], { type: 'application/pdf' })), '_blank');
    } catch {
      toast.error('Could not open the invoice PDF');
    }
  };

  const markPaid = async (inv) => {
    const paid = (inv.payments || []).reduce((s, p) => s + p.amount, 0);
    const input = window.prompt(`Amount received for ${inv.invoiceNumber}`, String(inv.amount - paid));
    if (!input) return;
    try {
      await recordInvoicePayment(inv._id, { amount: Number(input), method: inv.paymentMethod === 'pay_at_branch' ? 'branch' : 'cash' });
      toast.success('Payment recorded');
      load();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to record payment');
    }
  };

  return (
    <DashboardLayout navItems={navItems} title="Mobixa Admin Panel">
      <div className="ds-page">
        <div className="ds-page-header">
          <div className="ds-page-header-left">
            <div className="ds-page-header-icon"><FileText size={20} strokeWidth={1.75} /></div>
            <div>
              <h1 className="ds-page-title">Billing</h1>
              <p className="ds-page-subtitle">Invoices for website orders, payment status and printable PDFs</p>
            </div>
          </div>
        </div>

        <div className="ds-card">
          <div className="ds-filter-bar flex flex-wrap items-center gap-2">
            <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className="ds-select">
              <option value="">All Statuses</option>
              <option value="UNPAID">Unpaid</option>
              <option value="PAID">Paid</option>
              <option value="VOID">Void</option>
            </select>
            <input
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              placeholder="Search invoice, order or customer"
              className="ds-input"
            />
          </div>
        </div>

        <div className="ds-card overflow-x-auto">
          <table className="ds-table">
            <thead>
              <tr>
                <th>Invoice</th><th>Order</th><th>Customer</th><th>Amount</th>
                <th>Payment Method</th><th>Status</th><th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={7}><div className="ds-loading"><div className="ds-spinner" /></div></td></tr>
              ) : data.invoices.length === 0 ? (
                <tr><td colSpan={7}><div className="ds-empty"><p className="ds-empty-title">No invoices found</p></div></td></tr>
              ) : data.invoices.map((inv) => (
                <tr key={inv._id}>
                  <td className="font-mono font-bold text-brand-indigo">{inv.invoiceNumber}</td>
                  <td className="font-mono">{inv.orderNumber}</td>
                  <td>
                    <p className="font-bold text-slate-900 text-sm m-0">{inv.customerName || '—'}</p>
                    <p className="text-xs text-slate-400 m-0">{inv.customerPhone}</p>
                  </td>
                  <td className="font-bold whitespace-nowrap">{money(inv.amount)}</td>
                  <td className="uppercase text-xs">{(inv.paymentMethod || '').replace(/_/g, ' ')}</td>
                  <td>
                    <span className={`ds-badge font-bold px-2 py-1 text-xs ${statusCls[inv.status]}`}>{inv.status}</span>
                  </td>
                  <td className="text-right whitespace-nowrap">
                    <button onClick={() => openPdf(inv)} className="ds-btn ds-btn-secondary mr-2"><Printer size={14} /> PDF</button>
                    {inv.status === 'UNPAID' && (
                      <button onClick={() => markPaid(inv)} className="ds-btn ds-btn-secondary"><Banknote size={14} /> Record payment</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {data.pages > 1 && (
          <div className="flex justify-center gap-2 mt-4">
            <button disabled={page <= 1} onClick={() => setPage(page - 1)} className="ds-btn ds-btn-secondary">Previous</button>
            <span className="text-xs font-bold self-center">{page} / {data.pages}</span>
            <button disabled={page >= data.pages} onClick={() => setPage(page + 1)} className="ds-btn ds-btn-secondary">Next</button>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
};

export default AdminBilling;
