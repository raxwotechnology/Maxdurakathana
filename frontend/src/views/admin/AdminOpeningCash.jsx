'use client';

import { useState, useEffect } from 'react';
import DashboardLayout from '../../components/DashboardLayout';
import { toast } from 'react-toastify';
import { adminNavGroups } from './adminNavItems';
import { managerNavGroups } from '../storeOwner/managerNavItems';
import useAuthStore from '../../store/authStore';
import { getPosSessions } from '../../services/api';

const AdminOpeningCash = () => {
  const { user } = useAuthStore();
  const navItems = user?.role === 'admin' ? adminNavGroups : managerNavGroups;
  const [shifts, setShifts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  useEffect(() => {
    getPosSessions()
      .then(({ data }) => setShifts(data || []))
      .catch(() => toast.error('Failed to load opening cash'))
      .finally(() => setLoading(false));
  }, []);

  const day = (s) => new Date(s.startedAt).toLocaleDateString('en-CA');
  const rows = shifts.filter((s) => (!from || day(s) >= from) && (!to || day(s) <= to));
  const total = rows.reduce((sum, s) => sum + Number(s.openingCashAmount || 0), 0);

  return (
    <DashboardLayout navItems={navItems} title="Opening Cash">
      <div className="ds-card p-4">
        <div className="flex flex-wrap items-end gap-3 mb-4">
          <div><label className="block text-xs font-bold text-slate-500 mb-1">From</label>
            <input type="date" className="ds-input" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
          <div><label className="block text-xs font-bold text-slate-500 mb-1">To</label>
            <input type="date" className="ds-input" value={to} onChange={(e) => setTo(e.target.value)} /></div>
          <p className="ml-auto text-sm text-slate-500">{rows.length} shifts · Total <b className="text-slate-900">Rs. {total.toLocaleString('en-LK')}</b></p>
        </div>
        <div className="overflow-x-auto">
          <table className="ds-table">
            <thead><tr><th>Date</th><th>Cashier</th><th className="text-right">Opening Cash</th><th>Status</th></tr></thead>
            <tbody>
              {loading ? (
                <tr><td colSpan="4" className="py-16 text-center"><span className="pos-spinner-sm" /></td></tr>
              ) : rows.length === 0 ? (
                <tr><td colSpan="4" className="py-16 text-center text-slate-400">No shifts found</td></tr>
              ) : rows.map((s) => (
                <tr key={s._id}>
                  <td>{new Date(s.startedAt).toLocaleDateString('en-GB')}</td>
                  <td>{s.cashierId?.name || '-'}</td>
                  <td className="text-right font-bold">Rs. {Number(s.openingCashAmount || 0).toLocaleString('en-LK')}</td>
                  <td>{s.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </DashboardLayout>
  );
};

export default AdminOpeningCash;
