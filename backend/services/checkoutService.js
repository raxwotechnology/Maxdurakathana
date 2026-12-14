const mongoose = require('mongoose');
const Product = require('../models/Product');
const Voucher = require('../models/Voucher');
const User = require('../models/User');
const Settings = require('../models/Settings');
const Counter = require('../models/Counter');
const { isValidEmail, formatSLPhone } = require('../utils/validators');
const { paymentFeeRate, paymentFee: feeFor } = require('../utils/paymentFees');

const DISTRICTS = [
  'Ampara', 'Anuradhapura', 'Badulla', 'Batticaloa', 'Colombo', 'Galle', 'Gampaha', 'Hambantota',
  'Jaffna', 'Kalutara', 'Kandy', 'Kegalle', 'Kilinochchi', 'Kurunegala', 'Mannar', 'Matale',
  'Matara', 'Monaragala', 'Mullaitivu', 'Nuwara Eliya', 'Polonnaruwa', 'Puttalam', 'Ratnapura',
  'Trincomalee', 'Vavuniya',
];

// Which payment methods are valid for each delivery method
const PAYMENTS_BY_DELIVERY = {
  COURIER: ['payhere', 'cod', 'koko', 'bank_transfer', 'hire_purchase'],
  PICKUP: ['payhere', 'pay_at_branch', 'koko', 'bank_transfer'],
};

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

// "MOB-2026-000123" / "INV-2026-000123"
const nextSequence = async (prefix) => {
  const year = new Date().getFullYear();
  const c = await Counter.findOneAndUpdate(
    { _id: `${prefix}-${year}` },
    { $inc: { seq: 1 } },
    { new: true, upsert: true }
  );
  return `${prefix}-${year}-${String(c.seq).padStart(6, '0')}`;
};

const getSettings = async () => (await Settings.findOne().lean()) || {};

const getShippingFee = (settings, deliveryMethod, amountAfterDiscount) => {
  if (deliveryMethod === 'PICKUP') return 0;
  const fee = Number(settings.deliveryFee ?? 350);
  const threshold = Number(settings.deliveryFeeThreshold ?? 5000);
  return threshold > 0 && amountAfterDiscount >= threshold ? 0 : fee;
};

/**
 * Field validation for place-order (spec section 8).
 * Returns { fieldErrors, contact, shipping, notes } with normalised values.
 */
const validateCheckoutInput = (body) => {
  const fieldErrors = {};
  const isPickup = body.deliveryMethod === 'PICKUP';
  const c = body.contact || {};
  const fullName = String(c.fullName || '').trim();
  const rawPhone = String(c.phone || '').replace(/[\s\-()]/g, '');
  const email = String(c.email || '').trim();

  if (!/^[\p{L}\s.'-]{2,80}$/u.test(fullName)) fieldErrors.fullName = 'Please enter your full name';
  if (!/^(?:\+94|0)7\d{8}$/.test(rawPhone)) fieldErrors.phone = 'Enter a valid mobile number (e.g. 0771234567)';
  if (!isValidEmail(email) || email.length > 120) fieldErrors.email = 'Enter a valid email address';

  const notes = String(body.notes || '').trim();
  if (notes.length > 300) fieldErrors.notes = 'Maximum 300 characters';

  let shipping = null;
  if (!isPickup) {
    const s = body.shipping || {};
    shipping = {
      line1: String(s.line1 || '').trim(),
      line2: String(s.line2 || '').trim(),
      city: String(s.city || '').trim(),
      district: String(s.district || '').trim(),
    };
    if (shipping.line1.length < 5 || shipping.line1.length > 120) fieldErrors.line1 = 'Please enter your address';
    if (shipping.line2.length > 120) fieldErrors.line2 = 'Maximum 120 characters';
    if (shipping.city.length < 2 || shipping.city.length > 60) fieldErrors.city = 'Please enter your city';
    if (!DISTRICTS.includes(shipping.district)) fieldErrors.district = 'Please select your district';
  }

  const allowed = PAYMENTS_BY_DELIVERY[isPickup ? 'PICKUP' : 'COURIER'];
  if (!allowed.includes(body.paymentMethod)) fieldErrors.paymentMethod = 'Please choose a payment method';

  return {
    fieldErrors,
    contact: { fullName, phone: formatSLPhone(rawPhone), email },
    shipping,
    notes,
  };
};

/**
 * Old API clients send { deliveryAddress, voucherCode, ... } and no contact block.
 * Map that to the current contract; contact comes from the logged-in account.
 * Prices in the body are ignored either way.
 */
const normaliseLegacyBody = (body, user) => {
  if (body.deliveryMethod) return body;
  const a = body.deliveryAddress || {};
  return {
    ...body,
    deliveryMethod: 'COURIER',
    contact: body.contact || { fullName: user?.name, phone: user?.phone, email: body.receiptEmail || user?.email },
    shipping: { line1: a.street, line2: a.line2, city: a.city, district: a.district || a.state },
    promoCode: body.promoCode || body.voucherCode,
    paymentMethod: body.paymentMethod || 'cod',
  };
};

/**
 * Loads products from the DB and prices each line. The client only supplies
 * { productId, quantity }; any price it sends is ignored.
 */
const resolveLines = async (items) => {
  const errors = [];
  const merged = new Map();
  for (const it of Array.isArray(items) ? items : []) {
    const id = String(it?.productId?._id || it?.productId || '');
    const qty = Math.floor(Number(it?.quantity));
    if (!mongoose.isValidObjectId(id) || !(qty >= 1)) {
      errors.push({ productId: id, reason: 'INVALID_ITEM' });
      continue;
    }
    merged.set(id, (merged.get(id) || 0) + qty);
  }

  const products = await Product.find({ _id: { $in: [...merged.keys()] } })
    .select('name price images productLink stock status storeId categoryId sku barcode allowKokoOnline')
    .lean();
  const byId = new Map(products.map((p) => [String(p._id), p]));

  const lines = [];
  for (const [id, quantity] of merged) {
    const p = byId.get(id);
    if (!p || p.status !== 'active') {
      errors.push({ productId: id, name: p?.name, reason: 'NOT_AVAILABLE' });
      continue;
    }
    if (quantity > p.stock) {
      errors.push({ productId: id, name: p.name, reason: 'OUT_OF_STOCK', available: Math.max(0, p.stock) });
    }
    lines.push({
      product: p,
      productId: id,
      name: p.name,
      image: p.productLink || p.images?.[0] || '',
      quantity,
      stock: p.stock,
      unitPrice: p.price,
      lineTotal: round2(p.price * quantity),
    });
  }
  return { lines, errors };
};

/**
 * Promo / voucher rules (spec P4). `user` is a User doc (needs _id, vouchers) or null for guests.
 * Returns { valid, reason, amount, voucher }.
 */
const evaluatePromo = async (code, { subtotal, lines, user }) => {
  const invalid = (reason) => ({ valid: false, reason, amount: 0 });
  const voucher = await Voucher.findOne({ code: String(code).trim().toUpperCase(), isActive: true });
  if (!voucher) return invalid('Invalid code');
  if (voucher.expiresAt && new Date() > voucher.expiresAt) return invalid('This code has expired');
  if (!user) return invalid('Sign in to use this code');

  const owned = (user.vouchers || []).find((v) => v.code === voucher.code && v.isUsed !== true);
  if (!owned) return invalid('This voucher must be claimed before checkout');

  const used = (voucher.usedBy || []).filter((e) => String(e?.userId) === String(user._id)).length;
  if (voucher.perUserMaxUses && used >= voucher.perUserMaxUses) return invalid('You have already used this code');
  if (voucher.minOrderAmount && subtotal < voucher.minOrderAmount) {
    return invalid(`Minimum order Rs. ${voucher.minOrderAmount.toLocaleString('en-US')}`);
  }

  const prodIds = new Set((voucher.applicableProductIds || []).map(String));
  const catIds = new Set((voucher.applicableCategoryIds || []).map(String));
  const restricted = prodIds.size > 0 || catIds.size > 0;
  const eligible = restricted
    ? lines.filter((l) => prodIds.has(l.productId) || catIds.has(String(l.product.categoryId)))
    : lines;
  if (eligible.length === 0) return invalid('This code does not apply to the items in your cart');

  const base = eligible.reduce((s, l) => s + l.lineTotal, 0);
  let amount = voucher.type === 'percentage' ? round2((base * voucher.value) / 100) : Number(voucher.value || 0);
  if (voucher.type === 'percentage' && voucher.maxDiscountAmount) amount = Math.min(amount, voucher.maxDiscountAmount);
  return { valid: true, amount: Math.min(amount, base), voucher };
};

/**
 * Single source of truth for money (spec P3). Used by quote and place-order.
 */
const calculateTotals = async ({ items, deliveryMethod, promoCode, userId, paymentMethod }) => {
  const { lines, errors } = await resolveLines(items);
  const settings = await getSettings();
  const subtotal = round2(lines.reduce((s, l) => s + l.lineTotal, 0));

  let discount = 0;
  let promo = null;
  if (promoCode) {
    const user = userId ? await User.findById(userId).select('vouchers').lean() : null;
    promo = await evaluatePromo(promoCode, { subtotal, lines, user });
    if (promo.valid) discount = round2(promo.amount);
  }

  const afterDiscount = Math.max(0, subtotal - discount);
  const shipping = getShippingFee(settings, deliveryMethod, afterDiscount);
  const tax = round2((afterDiscount * Number(settings.taxRate || 0)) / 100);
  const beforeFee = round2(afterDiscount + shipping + tax);
  const paymentFeeRateValue = paymentMethod ? paymentFeeRate(settings, paymentMethod) : 0;
  const paymentFee = feeFor(beforeFee, paymentFeeRateValue);
  const total = round2(beforeFee + paymentFee);

  return { lines, errors, subtotal, discount, shipping, tax, beforeFee, paymentFee, paymentFeeRate: paymentFeeRateValue, total, promo, settings };
};

// Shape sent to the browser (no DB internals)
const publicTotals = (t) => ({
  lines: t.lines.map((l) => ({
    productId: l.productId,
    name: l.name,
    image: l.image,
    quantity: l.quantity,
    stock: l.stock,
    unitPrice: l.unitPrice,
    lineTotal: l.lineTotal,
  })),
  subtotal: t.subtotal,
  discount: t.discount,
  shipping: t.shipping,
  tax: t.tax,
  taxIncluded: !Number(t.settings.taxRate),
  paymentFee: t.paymentFee,
  paymentFeeRate: t.paymentFeeRate,
  // Lets the page show every payment option's price before one is picked
  totalBeforeFee: t.beforeFee,
  paymentRates: { koko: paymentFeeRate(t.settings, 'koko'), card: paymentFeeRate(t.settings, 'card') },
  total: t.total,
  promo: t.promo && { valid: t.promo.valid, reason: t.promo.reason },
  errors: t.errors,
});

module.exports = {
  DISTRICTS,
  PAYMENTS_BY_DELIVERY,
  round2,
  nextSequence,
  validateCheckoutInput,
  normaliseLegacyBody,
  calculateTotals,
  publicTotals,
};
