// Payment-method surcharges set in Admin → Settings → Payments.
// The fee is a % of the final bill (after discount, delivery and tax) and is added on top of it.
// Mirrored in frontend/src/utils/paymentFees.js — keep the two in sync.

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

const methodRate = (settings, method) => {
  const m = String(method).toLowerCase();
  if (m === 'koko') return Number(settings?.kokoInterestRate || 0); // Koko keeps this charge
  if (m === 'card' || m === 'payhere') return Number(settings?.cardSurchargeRate || 0); // PayHere = online card
  return 0;
};

// A split bill uses the highest rate among its methods.
// ponytail: whole-bill rate for split payments; charge per payment row if mixed Koko/cash bills become common.
const paymentFeeRate = (settings, methods) =>
  Math.max(0, ...[].concat(methods || []).map((m) => methodRate(settings, m)));

const paymentFee = (base, rate) => round2((Math.max(0, Number(base) || 0) * (Number(rate) || 0)) / 100);

module.exports = { paymentFeeRate, paymentFee };
