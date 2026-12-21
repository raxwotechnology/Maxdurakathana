// All balance maths runs on integer cents so Rs. 0.10 + Rs. 0.20 is exactly Rs. 0.30.
const toCents = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
};

// Strict parser for user-typed amounts ("1500", "1500.5"). Returns null when invalid.
const parseAmountToCents = (v, { max = 1e9 } = {}) => {
  if (v === null || v === undefined || v === '') return null;
  const s = String(v).trim().replace(/,/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const n = Number(s);
  return n > max ? null : Math.round(n * 100);
};

const fromCents = (c) => Number((c / 100).toFixed(2));

module.exports = { toCents, parseAmountToCents, fromCents };
