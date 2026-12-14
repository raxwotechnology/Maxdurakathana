import { create } from 'zustand';
import { persist } from 'zustand/middleware';

const THEME_ACCENTS = {
  sapphire: {
    name: 'Sapphire & Royal Blue (Default)',
    primary: '#2563eb',
    secondary: '#3b82f6',
    accent: '#0284c7',
    gradient: 'from-blue-600 via-sky-600 to-cyan-600',
    bgLight: 'bg-blue-50',
    textPrimary: 'text-blue-600',
    borderPrimary: 'border-blue-200',
  },
  indigo: {
    name: 'Indigo & Deep Violet',
    primary: '#6366f1',
    secondary: '#8b5cf6',
    accent: '#ec4899',
    gradient: 'from-indigo-600 via-violet-600 to-fuchsia-600',
    bgLight: 'bg-indigo-50',
    textPrimary: 'text-indigo-600',
    borderPrimary: 'border-indigo-200',
  },
  emerald: {
    name: 'Emerald & Fresh Teal',
    primary: '#0d9488',
    secondary: '#14b8a6',
    accent: '#06b6d4',
    gradient: 'from-emerald-600 via-teal-600 to-cyan-600',
    bgLight: 'bg-teal-50',
    textPrimary: 'text-teal-600',
    borderPrimary: 'border-teal-200',
  },
  amber: {
    name: 'Amber & Luxury Gold',
    primary: '#d97706',
    secondary: '#ea580c',
    accent: '#ca8a04',
    gradient: 'from-amber-500 via-orange-600 to-yellow-600',
    bgLight: 'bg-amber-50',
    textPrimary: 'text-amber-600',
    borderPrimary: 'border-amber-200',
  },
  rose: {
    name: 'Rose & Cyberpunk Pink',
    primary: '#e11d48',
    secondary: '#db2777',
    accent: '#c026d3',
    gradient: 'from-rose-600 via-pink-600 to-fuchsia-600',
    bgLight: 'bg-rose-50',
    textPrimary: 'text-rose-600',
    borderPrimary: 'border-rose-200',
  },
  crimson: {
    name: 'Crimson Red & Flame',
    primary: '#dc2626',
    secondary: '#ef4444',
    accent: '#f97316',
    gradient: 'from-red-600 via-rose-600 to-orange-600',
    bgLight: 'bg-red-50',
    textPrimary: 'text-red-600',
    borderPrimary: 'border-red-200',
  },
};

// Legacy preset keys -> Google family names (older persisted state stored these keys).
const LEGACY_FONT_KEYS = { poppins: 'Poppins', inter: 'Inter', outfit: 'Outfit', jakarta: 'Plus Jakarta Sans' };
const resolveFontName = (name) => LEGACY_FONT_KEYS[name] || name || 'Poppins';
const fontCss = (name) => `'${resolveFontName(name)}', sans-serif`;

// Size is a % scale, weight a CSS weight; older persisted state stored preset keys instead.
const LEGACY_SIZES = { compact: 92, normal: 100, large: 108, xlarge: 116 };
const LEGACY_WEIGHTS = { normal: 400, medium: 500, semibold: 600, bold: 700 };
const resolveFontSize = (v) => Number(LEGACY_SIZES[v] ?? v) || 100;
const resolveFontWeight = (v) => Number(LEGACY_WEIGHTS[v] ?? v) || 400;

// Loads any Google Font on demand; weights must be ones the family ships or css2 returns 400.
const googleFontHref = (name, weights, text) => {
  const family = encodeURIComponent(resolveFontName(name)).replace(/%20/g, '+');
  const w = weights?.length ? `:wght@${weights.join(';')}` : '';
  const t = text ? `&text=${encodeURIComponent(text)}` : '';
  return `https://fonts.googleapis.com/css2?family=${family}${w}${t}&display=swap`;
};

// Full spectrum color palette grid (vibrant brand accent shades)
const SPECTRUM_GRID = [
  '#ef4444', '#f97316', '#f59e0b', '#eab308', '#84cc16', '#22c55e', '#10b981', '#14b8a6', '#06b6d4', '#0891b2', '#0284c7', '#2563eb', '#3b82f6', '#4f46e5', '#6366f1', '#8b5cf6', '#a855f7', '#d946ef', '#ec4899', '#f43f5e',
  '#dc2626', '#ea580c', '#d97706', '#ca8a04', '#65a30d', '#16a34a', '#059669', '#0d9488', '#0891b2', '#0369a1', '#1d4ed8', '#4338ca', '#6d28d9', '#7e22ce', '#c026d3', '#db2777', '#e11d48', '#991b1b', '#9a3412', '#854d0e'
];

const useThemeStore = create(
  persist(
    (set, get) => ({
      accent: 'sapphire', // 'sapphire' | 'indigo' | 'emerald' | 'amber' | 'rose' | 'crimson' | 'custom'
      customColor: '#2563eb',
      mode: 'light', // 'light' | 'dark'
      fontSize: 100, // % text scale
      fontWeight: 400, // base CSS font-weight (100-900)
      fontFamily: 'Poppins', // any Google Fonts family name
      fontWeights: [400, 500, 600, 700], // weights that family ships (all 4 legacy presets have these)
      notifications: {
        whatsappAlerts: true,
        smsAlerts: true,
        emailInvoices: true,
      },
      setAccent: (accentKey) => {
        set({ accent: accentKey });
        get().applyThemeToDocument();
      },
      setCustomColor: (hexColor) => {
        set({ accent: 'custom', customColor: hexColor });
        get().applyThemeToDocument();
      },
      setMode: (modeKey) => {
        set({ mode: modeKey });
        get().applyThemeToDocument();
      },
      setFontFamily: (name, weights) => {
        set({ fontFamily: name, fontWeights: weights || [400, 700] });
        get().applyThemeToDocument();
      },
      setFontSize: (size) => {
        set({ fontSize: size });
        get().applyThemeToDocument();
      },
      setFontWeight: (weight) => {
        set({ fontWeight: weight });
        get().applyThemeToDocument();
      },
      toggleNotificationPref: (key) =>
        set((state) => ({
          notifications: {
            ...state.notifications,
            [key]: !state.notifications[key],
          },
        })),
      applyThemeToDocument: () => {
        if (typeof window === 'undefined' || typeof document === 'undefined') return;
        const { accent, customColor, mode, fontFamily, fontWeights, fontSize, fontWeight } = get();
        const root = document.documentElement;
        if (!root) return;

        let link = document.getElementById('user-font-link');
        if (!link) {
          link = document.createElement('link');
          link.id = 'user-font-link';
          link.rel = 'stylesheet';
          document.head.appendChild(link);
        }
        const href = googleFontHref(fontFamily, fontWeights);
        if (link.href !== href) link.href = href;

        const font = fontCss(fontFamily);
        root.style.setProperty('--font-user', font);
        root.style.setProperty('--font-sans', font);

        // Apply font scale
        root.style.setProperty('--font-scale', `${resolveFontSize(fontSize)}%`);

        // Apply font weight
        const w = resolveFontWeight(fontWeight);
        root.style.setProperty('--font-weight-user', String(w));
        // Tailwind v4 weight utilities read these vars, so the choice reaches every page.
        // At w=400 they equal Tailwind's defaults; nothing drops below the base, headings keep their hierarchy.
        root.style.setProperty('--font-weight-light', String(Math.max(100, w - 100)));
        root.style.setProperty('--font-weight-normal', String(w));
        root.style.setProperty('--font-weight-medium', String(Math.max(w, Math.min(w + 100, 500))));
        root.style.setProperty('--font-weight-semibold', String(Math.max(600, w)));
        root.style.setProperty('--font-weight-bold', String(Math.max(700, w)));

        if (document.body) {
          document.body.style.fontFamily = font;
        }

        if (mode === 'dark') {
          root.classList.add('dark');
          if (document.body) {
            document.body.classList.add('dark');
            document.body.style.backgroundColor = '#0f172a';
            document.body.style.color = '#f8fafc';
          }
        } else {
          root.classList.remove('dark');
          if (document.body) {
            document.body.classList.remove('dark');
            document.body.style.backgroundColor = '#f8fafc';
            document.body.style.color = '#0f172a';
          }
        }

        let primaryHex = '#2563eb';
        let secondaryHex = '#3b82f6';
        let accentHex = '#0284c7';

        if (accent === 'custom' && customColor) {
          primaryHex = customColor;
          secondaryHex = customColor;
          accentHex = customColor;
        } else {
          const themeConfig = THEME_ACCENTS[accent] || THEME_ACCENTS.sapphire;
          primaryHex = themeConfig.primary;
          secondaryHex = themeConfig.secondary || primaryHex;
          accentHex = themeConfig.accent || primaryHex;
        }

        root.style.setProperty('--color-brand-indigo', primaryHex);
        root.style.setProperty('--color-brand-violet', secondaryHex);
        root.style.setProperty('--color-brand-fuchsia', accentHex);
        root.style.setProperty('--color-primary-blue', primaryHex);
        root.style.setProperty('--user-theme-primary', primaryHex);
        root.style.setProperty('--user-theme-secondary', secondaryHex);
        root.style.setProperty('--user-theme-accent', accentHex);
        root.setAttribute('data-user-accent', accent);
      },
    }),
    {
      name: 'user-theme-preferences',
    }
  )
);

const getPrimaryColorFromStore = (state) => {
  if (state.accent === 'custom' && state.customColor) {
    return state.customColor;
  }
  const config = THEME_ACCENTS[state.accent] || THEME_ACCENTS.sapphire;
  return config?.primary || '#2563eb';
};

export { THEME_ACCENTS, SPECTRUM_GRID, resolveFontName, fontCss, googleFontHref, resolveFontSize, resolveFontWeight, getPrimaryColorFromStore };
export default useThemeStore;
