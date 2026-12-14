'use client';

import { useState } from 'react';
import { Globe, Search, CheckCircle2, XCircle, Loader2, ExternalLink, Crown } from 'lucide-react';
import DashboardLayout from '../../components/DashboardLayout';
import PremiumGate from '../../components/PremiumGate';
import { adminNavGroups as navItems } from './adminNavItems';
import { analyzeWebsite } from '../../services/api';
import { toast } from 'react-toastify';

const scoreTone = (score) => (score >= 80 ? '#059669' : score >= 50 ? '#d97706' : '#e11d48');
const scoreLabel = (score) => (score >= 80 ? 'Good' : score >= 50 ? 'Needs Work' : 'Poor');

export const WebsiteAnalyzerBody = () => {
  const [url, setUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);

  const handleAnalyze = async (e) => {
    e.preventDefault();
    if (!url.trim()) return;
    setLoading(true);
    try {
      const { data } = await analyzeWebsite(url.trim());
      setResult(data);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Website analysis failed');
    } finally {
      setLoading(false);
    }
  };

  const groups = result ? [...new Set(result.checks.map((c) => c.group))] : [];
  const failed = result ? result.checks.filter((c) => !c.pass).sort((a, b) => b.weight - a.weight) : [];

  return (
    <div className="ds-page">
      <div className="ds-page-header">
        <div className="ds-page-header-left">
          <div className="ds-page-header-icon"><Globe size={20} strokeWidth={1.75} /></div>
          <div>
            <h1 className="ds-page-title flex items-center gap-2">
              Website Analyzer <span className="ds-badge ds-badge-amber inline-flex items-center gap-1"><Crown size={11} /> Premium</span>
            </h1>
            <p className="ds-page-subtitle">SEO, speed, mobile and social-sharing health check for any website</p>
          </div>
        </div>
      </div>

      <form onSubmit={handleAnalyze} className="ds-card p-5 flex flex-col sm:flex-row gap-3">
        <div className="ds-search flex-1">
          <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="Enter your website, e.g. www.yourshop.lk"
            className="ds-input pl-10"
            inputMode="url"
          />
        </div>
        <button type="submit" disabled={loading || !url.trim()} className="ds-btn ds-btn-primary justify-center">
          {loading ? <><Loader2 size={16} className="animate-spin" /> Analyzing...</> : 'Analyze Website'}
        </button>
      </form>

      {!result && !loading && (
        <div className="ds-card p-12">
          <div className="ds-empty">
            <Globe size={40} className="mx-auto mb-3 text-slate-300" />
            <p className="ds-empty-title">Enter a URL to run the analysis</p>
            <p className="ds-empty-desc">Checks 16 factors across SEO, performance, mobile, accessibility and social previews.</p>
          </div>
        </div>
      )}

      {result && (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="ds-card p-6 flex flex-col items-center justify-center text-center">
              <div
                className="w-36 h-36 rounded-full flex items-center justify-center"
                style={{ background: `conic-gradient(${scoreTone(result.score)} ${result.score * 3.6}deg, #e2e8f0 0deg)` }}
              >
                <div className="w-28 h-28 rounded-full bg-white flex flex-col items-center justify-center">
                  <span className="text-3xl font-bold" style={{ color: scoreTone(result.score) }}>{result.score}</span>
                  <span className="text-xs font-bold text-slate-400">/ 100</span>
                </div>
              </div>
              <p className="text-sm font-bold mt-3 mb-0" style={{ color: scoreTone(result.score) }}>{scoreLabel(result.score)}</p>
              <a href={result.url} target="_blank" rel="noopener noreferrer" className="text-xs text-slate-500 mt-1 flex items-center gap-1 break-all">
                {result.url} <ExternalLink size={12} className="flex-shrink-0" />
              </a>
            </div>

            <div className="ds-card p-5 lg:col-span-2">
              <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider m-0 mb-4 pb-2 border-b border-slate-100">Page Overview</h3>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[
                  ['Response', `${result.stats.responseTime} ms`],
                  ['HTML Size', `${result.stats.sizeKb} KB`],
                  ['HTTP Status', result.stats.status],
                  ['Redirects', result.stats.redirects],
                  ['Words', result.stats.wordCount.toLocaleString()],
                  ['Images', result.stats.images],
                  ['Internal Links', result.stats.internalLinks],
                  ['External Links', result.stats.externalLinks],
                  ['H1 / H2', `${result.stats.h1Count} / ${result.stats.h2Count}`],
                  ['Scripts', result.stats.scripts],
                  ['Stylesheets', result.stats.stylesheets],
                  ['Server', result.stats.server || '—'],
                ].map(([label, value]) => (
                  <div key={label} className="p-3 rounded-xl bg-slate-50 border border-slate-100">
                    <p className="text-xs font-bold uppercase tracking-wider text-slate-400 m-0">{label}</p>
                    <p className="text-sm font-bold text-slate-900 m-0 mt-1 truncate">{value}</p>
                  </div>
                ))}
              </div>
              <div className="mt-4 text-xs text-slate-500">
                <span className="font-bold text-slate-700">Social profiles linked: </span>
                {result.stats.socialProfiles.length ? result.stats.socialProfiles.join(', ') : 'none found on this page'}
              </div>
            </div>
          </div>

          {failed.length > 0 && (
            <div className="ds-card p-5">
              <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider m-0 mb-3">Fix These First</h3>
              <ol className="space-y-2 m-0 pl-5">
                {failed.slice(0, 5).map((c) => (
                  <li key={c.id} className="text-xs text-slate-700">
                    <span className="font-bold">{c.label}</span> — {c.detail}
                  </li>
                ))}
              </ol>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {groups.map((group) => {
              const items = result.checks.filter((c) => c.group === group);
              return (
                <div key={group} className="ds-card p-5">
                  <div className="flex items-center justify-between mb-3 pb-2 border-b border-slate-100">
                    <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider m-0">{group}</h3>
                    <span className="text-xs font-bold text-slate-400">{items.filter((c) => c.pass).length}/{items.length} passed</span>
                  </div>
                  <div className="space-y-3">
                    {items.map((c) => (
                      <div key={c.id} className="flex items-start gap-2.5">
                        {c.pass
                          ? <CheckCircle2 size={16} className="text-emerald-600 flex-shrink-0 mt-0.5" />
                          : <XCircle size={16} className="text-rose-500 flex-shrink-0 mt-0.5" />}
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-800 m-0">{c.label}</p>
                          <p className="text-xs text-slate-500 m-0 break-words">{c.detail}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
};

const AdminWebsiteAnalyzer = () => (
  <DashboardLayout navItems={navItems} title="Website Analyzer">
    <PremiumGate feature="Website Analyzer">
      <WebsiteAnalyzerBody />
    </PremiumGate>
  </DashboardLayout>
);

export default AdminWebsiteAnalyzer;
