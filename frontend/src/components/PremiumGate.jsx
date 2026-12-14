'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { Crown, Lock } from 'lucide-react';
import useSettingsStore from '../store/settingsStore';
import useAuthStore from '../store/authStore';

// Wraps premium-package features. The backend enforces the same rule (HTTP 402), this just explains it.
const PremiumGate = ({ feature, children }) => {
  const { settings, fetchSettings } = useSettingsStore();
  const { user } = useAuthStore();

  useEffect(() => { fetchSettings(); }, [fetchSettings]);

  if ((settings?.subscriptionPlan || 'premium') === 'premium') return children;

  const canUpgrade = user?.role === 'admin' || user?.isSuperAdmin;
  return (
    <div className="ds-card p-10 text-center max-w-xl mx-auto">
      <div className="w-14 h-14 rounded-2xl bg-amber-50 border border-amber-100 flex items-center justify-center mx-auto mb-4 text-amber-500">
        <Lock size={24} />
      </div>
      <span className="ds-badge ds-badge-amber inline-flex items-center gap-1 mb-3">
        <Crown size={12} /> Premium Package
      </span>
      <h2 className="text-lg font-bold text-slate-900 m-0">{feature} is a Premium feature</h2>
      <p className="text-sm text-slate-500 mt-2 mb-6">
        AI sales forecasting, target tracking, the Website Analyzer, Social Media Analytics and Campaign Tracking
        are included in the Premium package.
      </p>
      {canUpgrade ? (
        <Link href="/admin/settings" className="ds-btn ds-btn-primary">Upgrade in Settings → Advanced</Link>
      ) : (
        <p className="text-xs font-bold text-slate-400 m-0">Ask your administrator to upgrade the plan.</p>
      )}
    </div>
  );
};

export default PremiumGate;
