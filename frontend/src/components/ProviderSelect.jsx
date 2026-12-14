import { useState } from 'react';
import useSettingsStore from '../store/settingsStore';

// Hire-purchase provider dropdown with an "Add new provider" modal (adding is admin-only)
export default function ProviderSelect({ value, onChange, noneLabel = 'None / Direct', style, className }) {
  const providers = useSettingsStore((s) => s.settings?.hpProviders) ?? ['Knox', 'SnapPay'];
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const close = () => { setOpen(false); setName(''); setError(''); };

  const save = async () => {
    const n = name.trim();
    if (!n) return setError('Enter a provider name.');
    if (providers.some((p) => p.toLowerCase() === n.toLowerCase())) return setError('That provider already exists.');
    setSaving(true);
    try {
      await useSettingsStore.getState().addHpProvider(n);
      onChange(n);
      close();
    } catch (e) {
      setError(e.response?.data?.message || 'Could not save.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <select
        value={value || ''}
        onChange={(e) => (e.target.value === '__add' ? setOpen(true) : onChange(e.target.value))}
        style={style}
        className={className}
      >
        <option value="">{noneLabel}</option>
        {providers.map((p) => <option key={p} value={p}>{p}</option>)}
        <option value="__add">+ Add new provider…</option>
      </select>

      {open && (
        <div
          onClick={close}
          style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100000, padding: 16 }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ background: '#fff', borderRadius: 20, padding: 24, width: '100%', maxWidth: 380, boxShadow: '0 20px 50px rgba(0,0,0,0.25)' }}
          >
            <h3 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: '#0f172a' }}>Add Payment Provider</h3>
            <p style={{ margin: '4px 0 16px', fontSize: 12, color: '#64748b' }}>It will be available in all hire-purchase dropdowns.</p>
            <input
              autoFocus
              value={name}
              onChange={(e) => { setName(e.target.value); setError(''); }}
              onKeyDown={(e) => { if (e.key === 'Enter') save(); if (e.key === 'Escape') close(); }}
              placeholder="e.g. PayHere"
              style={{ width: '100%', padding: '12px 14px', fontSize: 14, fontWeight: 600, border: '2px solid #cbd5e1', borderRadius: 12, outline: 'none', boxSizing: 'border-box' }}
            />
            {error && <p style={{ margin: '8px 0 0', fontSize: 12, color: '#dc2626', fontWeight: 600 }}>{error}</p>}
            <div style={{ display: 'flex', gap: 10, marginTop: 18 }}>
              <button type="button" onClick={close} style={{ flex: 1, padding: '11px 0', borderRadius: 12, border: '1px solid #e2e8f0', background: '#fff', fontWeight: 700, color: '#475569', cursor: 'pointer' }}>Cancel</button>
              <button type="button" onClick={save} disabled={saving} style={{ flex: 1, padding: '11px 0', borderRadius: 12, border: 'none', background: '#4f46e5', color: '#fff', fontWeight: 700, cursor: 'pointer', opacity: saving ? 0.6 : 1 }}>{saving ? 'Saving…' : 'Add'}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
