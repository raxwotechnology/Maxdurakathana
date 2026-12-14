import { create } from 'zustand';
import { getExchangeRate } from '../services/api';

// ponytail: LKR-only for now; restore the localStorage read + toggle to bring USD back
const getInitialCurrency = () => 'LKR';

const getInitialRate = () => {
  if (typeof window === 'undefined') return 320;
  return parseFloat(localStorage.getItem('mobilehub_rate')) || 320;
};

const getInitialTimestamp = () => {
  if (typeof window === 'undefined') return 0;
  return parseInt(localStorage.getItem('mobilehub_rate_ts')) || 0;
};

const useCurrencyStore = create((set, get) => ({
  currency: getInitialCurrency(),
  exchangeRate: getInitialRate(),
  lastFetched: getInitialTimestamp(),

  setCurrency: (currency) => {
    if (typeof window !== 'undefined') {
      localStorage.setItem('mobilehub_currency', currency);
    }
    set({ currency });
  },

  toggleCurrency: () => {},

  setExchangeRate: (rate) => {
    const now = Date.now();
    if (typeof window !== 'undefined') {
      localStorage.setItem('mobilehub_rate', rate.toString());
      localStorage.setItem('mobilehub_rate_ts', now.toString());
    }
    set({ exchangeRate: rate, lastFetched: now });
  },

  // Fetch live exchange rate from backend
  fetchRate: async () => {
    const now = Date.now();
    const lastFetched = get().lastFetched;
    // Only fetch if older than 30 minutes
    if (now - lastFetched < 30 * 60 * 1000) return;

    try {
      const { data } = await getExchangeRate();
      if (data.rate) {
        get().setExchangeRate(data.rate);
      }
    } catch (err) {
      // Use fallback rate (320 LKR) gracefully without throwing
      get().setExchangeRate(320);
    }
  },

  /**
   * Convert a price (stored in LKR) to the selected currency
   * @param {number} priceLKR - Price in LKR
   * @param {number|null} priceUSD - Pre-calculated USD price (optional)
   * @returns {number} Converted price
   */
  convertPrice: (priceLKR, priceUSD = null) => {
    const { currency, exchangeRate } = get();
    if (currency === 'USD') {
      if (priceUSD && priceUSD > 0) return priceUSD;
      return parseFloat((priceLKR / exchangeRate).toFixed(2));
    }
    return priceLKR;
  },

  /**
   * Format price with currency symbol
   * @param {number} amount - Amount to format
   * @returns {string} Formatted price string
   */
  formatPrice: (amount) => {
    const { currency } = get();
    if (currency === 'USD') {
      return `$${amount.toFixed(2)}`;
    }
    return `Rs. ${amount.toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  },

  /**
   * Get the price display for a product
   * @param {object} product - Product object with price, priceLKR, priceUSD fields
   * @returns {string} Formatted price string
   */
  getProductPrice: (product) => {
    const { currency, exchangeRate } = get();
    if (currency === 'USD') {
      const price = product.priceUSD || parseFloat((product.price / exchangeRate).toFixed(2));
      return `$${price.toFixed(2)}`;
    }
    const price = product.priceLKR || product.price;
    return `Rs. ${price.toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  },

  /**
   * Get raw numeric price for a product in selected currency
   */
  getProductPriceRaw: (product) => {
    const { currency, exchangeRate } = get();
    if (currency === 'USD') {
      return product.priceUSD || parseFloat((product.price / exchangeRate).toFixed(2));
    }
    return product.priceLKR || product.price;
  },

  /**
   * Get currency symbol
   */
  getSymbol: () => {
    return get().currency === 'USD' ? '$' : 'Rs.';
  },
}));

export default useCurrencyStore;
