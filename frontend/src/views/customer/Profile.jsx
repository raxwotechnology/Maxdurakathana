'use client';

import { useState, useEffect } from 'react';
import { User, MapPin, Phone, Mail, Save, Plus, Trash2, Shield, Package, Heart, Gift, Tag, Globe, Camera } from 'lucide-react';
import DashbardLayout from '../../components/DashboardLayout';
import { getMe, updateProfile, uploadImage } from '../../services/api';
import { toast } from 'react-toastify';
import useAuthStore from '../../store/authStore';
import { getImageUrl } from '../../utils/imageHelper';
import { Link } from '../../utils/navigation';

import { adminNvGroups } from '../admin/adminNavItems';
import { managerNavGroups } from '../storeOwner/managerNavItems';
import { getEmployeeNavGroups } from '../employee/employeeNav';
import useThemeStore, { THEME_ACENTS } from '../../store/themeStore';

const customerNavItems = [
  { path: '/profile', label: 'My Profile', icon: User },
  { path: '/orders', label: 'My Orders', icon: Package },
  { path: '/wishlist', label: 'Wishlist', icon: Heart },
  { path: '/loyalty', label: 'Loyalty & Rewards', icon: Gift },
  { path: '/shop', label: 'Shop', icon: Tag },
  { path: '/', label: 'Back to Store', icon: Globe },
];

const inputCls =
  'w-full bg-white border border-slate-200 rounded-xl py-2.5 text-sm text-slate-800 placeholder-slate-400 ' +
  'focus:outline-none focus:ring-2 focus:ring-blue-500/25 focus:border-blue-500 transition-all';

// Defined outside Profile so inputs keep focus while typing.
const Field = ({ label, hint, icon: Icon, ...props }) => (
  <label className="block">
    <span className="block text-xs font-semibold text-slate-600 mb-1.5">
      {label}
      {hint && <span className="text-slate-400 font-normal"> {hint}</span>}
    </span>
    <span className="relative block">
      {Icon && <Icon size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />}
      <input {...props} className={`${inputCls} ${Icon ? 'pl-10 pr-4' : 'px-3.5'}`} />
    </span>
  </label>
);

const Card = ({ icon: Icon, title, subtitle, action, color, children }) => (
  <section className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-5 sm:p-6">
    <div className="flex items-center justify-between gap-3 mb-5">
      <div className="flex items-center gap-3 min-w-0">
        <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0" style={{ backgroundColor: `${color}15`, color }}>
          <Icon size={18} />
        </div>
        <div className="min-w-0">
          <h2 className="text-base font-bold text-slate-900 m-0">{title}</h2>
          <p className="text-xs text-slate-500 m-0 mt-0.5">{subtitle}</p>
        </div>
      </div>
      {action}
    </div>
    {children}
  </section>
);

const Profile = () => {
  const { user, login } = useAuthStore();
  const { accent, customColor } = useThemeStore();
  const themeConfig = THEME_ACCENTS[accent] || THEME_ACCENTS.sapphire;
  const primaryColor = accent === 'custom' && customColor ? customColor : (themeConfig.primary || '#2563eb');

  const isStaff = user && ['admin', 'manager', 'cashier', 'deliveryGuy', 'stockEmployee'].includes(user.role);

  const getStaffNavGroups = () => {
    if (user?.role === 'admin') return adminNavGroups;
    if (user?.role === 'manager') return managerNavGroups;
    return getEmployeeNavGroups(user.role);
  };

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [form, setForm] = useState({
    name: '',
    email: '',
    phone: '',
    password: '',
    addresses: [],
  });

  useEffect(() => {
    const fetchProfile = async () => {
      try {
        const { data } = await getMe();
        setForm({
          name: data.name || '',
          email: data.email || '',
          phone: data.phone || '',
          password: '',
          addresses: data.addresses || [],
        });
      } catch (err) {
        toast.error('Failed to load profile');
      } finally {
        setLoading(false);
      }
    };
    fetchProfile();
  }, []);

  const handleChange = (e) => {
    setForm({ ...form, [e.target.name]: e.target.value });
  };

  const handleAddressChange = (index, field, value) => {
    const updated = [...form.addresses];
    updated[index] = { ...updated[index], [field]: value };
    setForm({ ...form, addresses: updated });
  };

  const addAddress = () => {
    setForm({
      ...form,
      addresses: [...form.addresses, { street: '', city: '', state: '', zipCode: '', country: '', isDefault: form.addresses.length === 0 }],
    });
  };

  const removeAddress = (index) => {
    const updated = form.addresses.filter((_, i) => i !== index);
    setForm({ ...form, addresses: updated });
  };

  const setDefaultAddress = (index) => {
    const updated = form.addresses.map((addr, i) => ({ ...addr, isDefault: i === index }));
    setForm({ ...form, addresses: updated });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = { name: form.name, email: form.email, phone: form.phone, addresses: form.addresses };
      if (form.password) payload.password = form.password;
      const { data } = await updateProfile(payload);
      login(data);
      toast.success('Profile updated successfully!');
      setForm((prev) => ({ ...prev, password: '' }));
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to update profile');
    } finally {
      setSaving(false);
    }
  };

  const handleAvatarUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    setUploading(true);
    try {
      const fd = new FormData(); fd.append('image', file);
      const { data: uploadData } = await uploadImage(fd);

      const { data: profileData } = await updateProfile({ avatar: uploadData.url });
      login(profileData);
      toast.success('Profile photo updated!');
    } catch (err) {
      toast.error('Failed to update photo');
    } finally {
      setUploading(false);
    }
  };

  const handleRemoveAvatar = async () => {
    setUploading(true);
    try {
      const { data: profileData } = await updateProfile({ avatar: '' });
      login(profileData);
      toast.success('Profile photo removed!');
    } catch (err) {
      toast.error('Failed to remove photo');
    } finally {
      setUploading(false);
    }
  };

  // Customers keep the storefront navbar from AppLayout, so they get an account
  // sidebar inside the page. Staff have no storefront chrome and use DashboardLayout.
  const wrap = (children) => {
    if (isStaff) {
      return (
        <DashboardLayout navItems={getStaffNavGroups()} activePath="/profile" title="My Account">
          <div className="max-w-4xl mx-auto p-4 sm:p-6">{children}</div>
        </DashboardLayout>
      );
    }
    return (
      <div className="flex-1 bg-slate-50">
        <div className="max-w-6xl mx-auto w-full px-4 sm:px-6 py-8 lg:py-10 grid grid-cols-1 lg:grid-cols-[17rem_minmax(0,1fr)] gap-6 items-start">
          <aside className="bg-white rounded-2xl border border-slate-200/80 shadow-sm p-4 lg:sticky lg:top-24">
            <div className="flex items-center gap-3 pb-4 mb-3 border-b border-slate-100">
              {user?.avatar ? (
                <img src={getImageUrl(user.avatar)} alt="" className="w-11 h-11 rounded-full object-cover border border-slate-200" />
              ) : (
                <div className="w-11 h-11 rounded-full flex items-center justify-center text-white font-bold" style={{ backgroundColor: primaryColor }}>
                  {(user?.name || 'C').charAt(0).toUpperCase()}
                </div>
              )}
              <div className="min-w-0">
                <p className="text-sm font-bold text-slate-900 m-0 truncate">{user?.name || 'Customer'}</p>
                <p className="text-xs text-slate-500 m-0 truncate">{user?.email}</p>
              </div>
            </div>
            <nav className="flex lg:flex-col gap-1 overflow-x-auto lg:overflow-visible -mx-1 px-1">
              {customerNavItems.map(({ path, label, icon: Icon }) => {
                const active = path === '/profile';
                return (
                  <Link
                    key={path}
                    to={path}
                    className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-semibold whitespace-nowrap no-underline transition-colors hover:bg-slate-50"
                    style={active ? { backgroundColor: `${primaryColor}12`, color: primaryColor } : { color: '#475569' }}
                  >
                    <Icon size={16} />
                    {label}
                  </Link>
                );
              })}
            </nav>
          </aside>
          <div className="min-w-0">{children}</div>
        </div>
      </div>
    );
  };

  if (loading) {
    return wrap(
      <div className="flex items-center justify-center h-64">
        <div className="w-10 h-10 border-4 border-t-transparent rounded-full animate-spin" style={{ borderColor: `${primaryColor} transparent ${primaryColor} ${primaryColor}` }} />
      </div>
    );
  }

  return wrap(
    <div className="space-y-6 animate-fade-in">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 m-0">My Account</h1>
        <p className="text-sm text-slate-500 mt-1 m-0">Personal details, contact numbers and saved delivery locations</p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Personal information */}
        <section className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
          <div className="h-24 sm:h-28" style={{ background: `linear-gradient(135deg, ${primaryColor}, ${primaryColor}80)` }} />
          <div className="px-5 sm:px-6 pb-6">
            <div className="flex flex-col sm:flex-row sm:items-end gap-4 -mt-10 sm:-mt-12 mb-6">
              {user?.avatar ? (
                <img src={getImageUrl(user.avatar)} alt="Profile" className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl object-cover border-4 border-white shadow-md bg-white" />
              ) : (
                <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl border-4 border-white shadow-md flex items-center justify-center text-white" style={{ backgroundColor: primaryColor }}>
                  <User size={36} />
                </div>
              )}
              <div className="flex-1 min-w-0 sm:pb-1">
                <h2 className="text-lg font-bold text-slate-900 m-0 truncate">{user?.name || 'Customer'}</h2>
                <p className="text-xs text-slate-500 m-0 mt-0.5">Manage your account profile and profile image</p>
              </div>
              <div className="flex items-center gap-2 sm:pb-1">
                <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer transition-colors">
                  <Camera size={14} />
                  {uploading ? 'Uploading...' : 'Change photo'}
                  <input type="file" accept="image/*" onChange={handleAvatarUpload} className="hidden" disabled={uploading} />
                </label>
                {user?.avatar && (
                  <button
                    type="button"
                    onClick={() => setShowDeleteConfirm(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-rose-200 bg-rose-50 text-xs font-semibold text-rose-600 hover:bg-rose-100 cursor-pointer transition-colors"
                  >
                    <Trash2 size={14} />
                    Remove
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Full Name" icon={User} name="name" value={form.name} onChange={handleChange} />
              <Field label="Email" icon={Mail} name="email" type="email" value={form.email} onChange={handleChange} />
              <Field label="Phone" icon={Phone} name="phone" value={form.phone} onChange={handleChange} />
              <Field
                label="New Password"
                hint="(optional)"
                icon={Shield}
                name="password"
                type="password"
                autoComplete="new-password"
                value={form.password}
                onChange={handleChange}
                placeholder="Leave blank to keep current"
              />
            </div>
          </div>
        </section>

        {/* Addresses */}
        <Card
          icon={MapPin}
          color={primaryColor}
          title="Delivery Addresses"
          subtitle="Manage your saved addresses"
          action={
            <button
              type="button"
              onClick={addAddress}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer border-0 transition-opacity hover:opacity-80"
              style={{ backgroundColor: `${primaryColor}12`, color: primaryColor }}
            >
              <Plus size={14} /> Add address
            </button>
          }
        >
          {form.addresses.length === 0 ? (
            <div className="text-center py-10 rounded-xl border border-dashed border-slate-200 bg-slate-50/60">
              <MapPin size={28} className="mx-auto mb-2 text-slate-300" />
              <p className="text-sm font-semibold text-slate-500 m-0">No addresses saved yet</p>
              <p className="text-xs text-slate-400 m-0 mt-1">Add one to speed up checkout</p>
            </div>
          ) : (
            <div className="space-y-4">
              {form.addresses.map((addr, i) => (
                <div
                  key={i}
                  className={`rounded-xl border p-4 transition-colors ${addr.isDefault ? 'bg-blue-50/40' : 'border-slate-200 bg-slate-50/50'}`}
                  style={addr.isDefault ? { borderColor: `${primaryColor}55` } : undefined}
                >
                  <div className="flex items-center justify-between mb-3">
                    <button
                      type="button"
                      onClick={() => setDefaultAddress(i)}
                      className={`text-xs font-semibold px-3 py-1.5 rounded-lg transition-colors cursor-pointer border ${
                        addr.isDefault
                          ? 'bg-slate-900 border-slate-900 text-white'
                          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {addr.isDefault ? 'Default address' : 'Set as default'}
                    </button>
                    <button
                      type="button"
                      onClick={() => removeAddress(i)}
                      className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors bg-transparent border-0 cursor-pointer"
                      title="Remove address"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Field label="Street" value={addr.street || ''} onChange={(e) => handleAddressChange(i, 'street', e.target.value)} />
                    <Field label="City" value={addr.city || ''} onChange={(e) => handleAddressChange(i, 'city', e.target.value)} />
                    <Field label="State / Province" value={addr.state || ''} onChange={(e) => handleAddressChange(i, 'state', e.target.value)} />
                    <Field label="Zip Code" value={addr.zipCode || ''} onChange={(e) => handleAddressChange(i, 'zipCode', e.target.value)} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            style={{ backgroundColor: primaryColor, boxShadow: `0 8px 20px -6px ${primaryColor}80` }}
            className="inline-flex items-center gap-2 text-white px-8 py-3 rounded-xl font-semibold text-sm transition-all hover:opacity-90 disabled:opacity-50 cursor-pointer border-0"
          >
            <Save size={15} />
            {saving ? 'Saving...' : 'Save Changes'}
          </button>
        </div>
      </form>

      {showDeleteConfirm && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl w-full max-w-sm overflow-hidden shadow-2xl border border-slate-100 p-6 space-y-4">
            <div className="text-center space-y-2">
              <div className="w-12 h-12 bg-red-50 text-red-500 rounded-full flex items-center justify-center mx-auto mb-2">
                <Trash2 size={20} />
              </div>
              <h3 className="font-bold text-slate-900 text-lg m-0">Delete Profile Photo</h3>
              <p className="text-sm text-slate-500 m-0">Are you sure you want to permanently delete your profile photo?</p>
            </div>
            <div className="flex gap-3 justify-center pt-2">
              <button
                type="button"
                onClick={() => setShowDeleteConfirm(false)}
                className="flex-1 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold hover:bg-slate-50 text-slate-600 transition-colors cursor-pointer bg-white"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowDeleteConfirm(false);
                  handleRemoveAvatar();
                }}
                className="flex-1 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-bold shadow-md transition-colors cursor-pointer border-0"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Profile;
