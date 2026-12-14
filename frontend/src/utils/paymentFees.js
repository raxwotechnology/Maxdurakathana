// Mirror of backend/utils/paymentFees.js — the server recalculates and is the source of truth.
// Fee = rate % of the final bill (after discount, delivery, tax), added on top.

export const KOKO_INSTALLMENTS = 3;

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

const methodRate = (settings, method) => {
  const m = String(method).toLowerCase();
  if (m === 'koko') return Number(settings?.kokoInterestRate || 0); // Koko keeps this charge
  if (m === 'card' || m === 'payhere') return Number(settings?.cardSurchargeRate || 0);
  return 0;
};

export const paymentFeeRate = (settings, methods) =>
  Math.max(0, ...[].concat(methods || []).map((m) => methodRate(settings, m)));

export const paymentFee = (base, rate) => round2((Math.max(0, Number(base) || 0) * (Number(rate) || 0)) / 100);

// The charge inside an amount that already includes it: 1,650 at 10% → 150 (what Koko keeps)
export const chargeIncluded = (amount, rate) => round2(((Number(amount) || 0) * (Number(rate) || 0)) / (100 + (Number(rate) || 0)));

// 11.111… → "11.11" for labels
export const formatRate = (rate) => String(Math.round((Number(rate) || 0) * 100) / 100);

// Price the customer pays with a method, e.g. priceWith(100000, settings, 'koko') -> 103000 at 3%
export const priceWith = (base, settings, method) => round2(Number(base || 0) + paymentFee(base, paymentFeeRate(settings, method)));

// Koko splits the (surcharged) price into 3 equal payments
export const kokoInstallment = (base, settings) => Math.ceil(priceWith(base, settings, 'koko') / KOKO_INSTALLMENTS);
