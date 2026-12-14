'use client';

import { useState, useEffect } from 'react';
import { Smartphone, Search } from 'lucide-react';
import DashboardLayout from '../../components/DashboardLayout';
import { toast } from 'react-toastify';
import { adminNavGroups } from './adminNavItems';
import { managerNavGroups } from '../storeOwner/managerNavItems';
import { getEmployeeNavGroups } from '../employee/employeeNav';
import useAuthStore from '../../store/authStore';
import API from '../../services/api';

const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');

const AdminImeiStock = () => {
  const { user } = useAuthStore();
  const navItems = user?.role === 'admin' ? adminNavGroups
    : user?.role === 'manager' ? managerNavGroups
    : getEmployeeNavGroups(user?.role);

  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  const [sold, setSold] = useState(new Set());

  useEffect(() => {
    // Already-invoiced IMEIs must never show as stock (failure here just shows the list unfiltered)
    API.get('/pos/sold-imeis').then((res) => setSold(new Set(res.data?.imeis || []))).catch(() => {});
    API.get('/products', { params: { limit: 10000 } })
      .then((res) => setProducts(res.data?.products || res.data || []))
      .catch(() => toast.error('Failed to load IMEI stock'))
      .finally(() => setLoading(false));
  }, []);

  const q = search.trim().toLowerCase();
  // One group per model; only IMEIs currently in stock, newest first
  const groups = products
    .map((p) => {
      const added = new Map((p.imeiLog || []).map((l) => [l.imei, l.addedAt]));
      const rows = (p.imei || []).filter((i) => i && !sold.has(i))
        .map((imei) => ({ imei, addedAt: added.get(imei) || p.createdAt }))
        .sort((a, b) => new Date(b.addedAt) - new Date(a.addedAt));
      const modelMatch = `${p.brand || ''} ${p.name} ${p.modelNumber || ''}`.toLowerCase().includes(q);
      return { p, rows: modelMatch ? rows : rows.filter((r) => r.imei.includes(q)) };
    })
    .filter((g) => g.rows.length > 0)
    .sort((a, b) => a.p.name.localeCompare(b.p.name));

  const total = groups.reduce((s, g) => s + g.rows.length, 0);

  return (
    <DashboardLayout navItems={navItems} title="IMEI Stock">
      {loading ? (
        <div className="ds-loading"><div className="ds-spinner" /></div>
      ) : (
        <div className="ds-page">
          <div className="ds-page-header">
            <div className="ds-page-header-left">
              <div className="ds-page-header-icon"><Smartphone size={20} strokeWidth={1.75} /></div>
              <div>
                <h1 className="ds-page-title">IMEI Stock by Model</h1>
                <p className="ds-page-subtitle">Available IMEI numbers per phone model with the date each was added</p>
              </div>
            </div>
            <div className="ds-page-header-right">
              <span className="ds-badge ds-badge-slate">{total} IMEIs · {groups.length} models</span>
            </div>
          </div>

          <div className="ds-card">
            <div className="ds-filter-bar">
              <div className="ds-search">
                <Search size={14} />
                <input placeholder="Search by model or IMEI…" value={search} onChange={(e) => setSearch(e.target.value)} />
              </div>
            </div>
          </div>

          {groups.length === 0 && (
            <div className="ds-card ds-empty">
              <Smartphone className="ds-empty-icon" />
              <p className="ds-empty-title">No IMEI stock found</p>
            </div>
          )}

          {groups.map(({ p, rows }) => (
            <div className="ds-card" key={p._id}>
              <div className="ds-card-header">
                <h3 className="ds-card-title">
                  <Smartphone size={15} /> {p.name}
                  {[p.storage, p.color].filter(Boolean).length > 0 && ` — ${[p.storage, p.color].filter(Boolean).join(' / ')}`}
                </h3>
                <span className="ds-badge ds-badge-green">{rows.length} in stock</span>
              </div>
              <div className="ds-table-wrap">
                <table className="ds-table">
                  <thead><tr><th>IMEI</th><th>Selling Price</th><th>Min Price</th><th>Date Added</th></tr></thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.imei}>
                        <td style={{ fontFamily: 'monospace', fontWeight: 600 }}>{r.imei}</td>
                        <td style={{ fontWeight: 600 }}>{p.price != null ? `Rs. ${Number(p.price).toLocaleString()}` : '—'}</td>
                        <td style={{ fontWeight: 600, color: '#dc2626' }}>{p.minPrice ? `Rs. ${Number(p.minPrice).toLocaleString()}` : '—'}</td>
                        <td>{fmtDate(r.addedAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      )}
    </DashboardLayout>
  );
};

export default AdminImeiStock;
