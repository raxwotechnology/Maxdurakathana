import { create } from 'zustand';
import { getSettings, addHpProviderApi } from '../services/api';

/**
 * Converts a path (relative or absolute) to a fully-accessible URL.
 * - If already a full URL → return as-is
 * - If relative like /uploads/img.png → prefix with backend base URL
 */
export const toAbsoluteUrl = (path) => {
  if (!path) return '';
  if (typeof path === 'string' && path.startsWith('data:')) return path;
  if (path === '/logo.png' || path === 'logo.png' || path.startsWith('/favicon') || path.startsWith('/assets/')) {
    return path.startsWith('/') ? path : `/${path}`;
  }
  // If it starts with http/https or looks like an external domain
  const isExternal = path.startsWith('http') || (/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9][a-z0-9-]{0,61}[a-z0-9](?:\/.*)?$/i.test(path));
  if (isExternal) {
    if (!path.startsWith('http')) return `https://${path}`;
    return path;
  }
  const apiUrl = (typeof process !== 'undefined' && process.env?.NEXT_PUBLIC_API_URL) || (typeof window !== 'undefined' ? window.location.origin : '') || '';
  const backendBase = apiUrl.replace(/\/api\/?$/, '').replace(/\/$/, '');
  // Ensure path starts with /
  const p = path.startsWith('/') ? path : `/${path}`;
  return `${backendBase}${p}`;
};

const toAbsoluteLogoUrl = toAbsoluteUrl;

const useSettingsStore = create((set) => ({
  settings: null,
  loading: false,
  loaded: false,

  fetchSettings: async (force = false) => {
    if (!force && useSettingsStore.getState().loaded) return;
    set({ loading: true });
    try {
      const { data } = await getSettings();
      set({
        settings: {
          ...data,
          // Build accessible logoUrl from relative logo path
          logoUrl: toAbsoluteLogoUrl(data.logo || data.logoUrl),
        },
        loaded: true,
      });
    } catch (err) {
      // keep defaults in UI
    } finally {
      set({ loading: false });
    }
  },

  // Saves a new HP provider name to settings (admin only); throws on failure
  addHpProvider: async (name) => {
    const { data } = await addHpProviderApi(name);
    useSettingsStore.getState().setSettingsLocal({ ...useSettingsStore.getState().settings, hpProviders: data.hpProviders });
  },

  setSettingsLocal: (settings) => {
    set({
      settings: settings
        ? {
            ...settings,
            logoUrl: toAbsoluteLogoUrl(settings.logo || settings.logoUrl),
          }
        : null,
      loaded: true,
    });
  },
}));

export default useSettingsStore;
