// Daily balance: reads the day's money movements for ONE store, classifies them
// (balanceNormalizer), sums them (balanceEngine) and stores the finalized result.
const mongoose = require('mongoose');
const { summarize, reconcile } = require('../utils/balanceEngine');
const { normalizeSources } = require('./balanceNormalizer');
const { dayRange, businessDateOf } = require('../utils/businessDate');
const R = require('../utils/balanceRules');

class BalanceError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// ---------- reading the day ----------
const fetchSources = async (storeId, date) => {
  const Order = require('../models/Order');
  const Transaction = require('../models/Transaction');
  const Expense = require('../models/Expense');
  const PettyCash = require('../models/PettyCash');
  const SupplierPayment = require('../models/SupplierPayment');
  const HirePurchase = require('../models/HirePurchase');
  const ReloadStock = require('../models/ReloadStock');
  const Reload = require('../models/Reload');
  const Product = require('../models/Product');
  const User = require('../models/User');

  const { start, end } = dayRange(date);
  const sid = new mongoose.Types.ObjectId(String(storeId));
  const win = { $gte: start, $lt: end };

  const [orders, ledger, expenses, looseExpenses, pettyCash, supplierPayments, hpRecords] = await Promise.all([
    Order.find({ isPosOrder: true, storeId: sid, createdAt: win }).lean(),
    Transaction.find({ storeId: sid, date: win, voided: { $ne: true } }).lean(),
    Expense.find({ storeId: sid, type: 'Income', status: 'Paid', category: { $in: R.CREDIT_COLLECTION_CATEGORIES }, date: win }).lean(),
    Expense.find({ storeId: sid, status: 'Paid', ledgerTransactionId: null, category: { $nin: R.CREDIT_COLLECTION_CATEGORIES }, date: win }).lean(),
    PettyCash.find({ storeId: sid, type: 'in', date: win }).lean(),
    SupplierPayment.find({ storeId: sid, type: 'payment', paymentMethod: 'cash', ledgerTransactionId: null, date: win }).lean(),
    HirePurchase.find({ storeId: sid, 'payments.date': win }).lean(),
  ]);

  const hpPayments = [];
  for (const rec of hpRecords) {
    for (const p of rec.payments || []) {
      const d = new Date(p.date);
      if (d >= start && d < end) {
        hpPayments.push({ recordId: String(rec._id), invoiceNo: rec.invoiceNo, storeId: rec.storeId, amount: p.amount,
          paymentMethod: p.paymentMethod, receiptNo: p.receiptNo || p.referenceNo, at: d, receivedBy: p.receivedBy });
      }
    }
  }

  const reloadTxIds = ledger.filter((t) => t.category === 'Reload & Bill Payment').map((t) => t._id);
  const [reloadStocks, reloads] = reloadTxIds.length
    ? await Promise.all([
        ReloadStock.find({ transactionId: { $in: reloadTxIds } }).select('transactionId cardValue').lean(),
        Reload.find({ transactionId: { $in: reloadTxIds } }).select('transactionId').lean(),
      ])
    : [[], []];

  const productIds = [...new Set(orders.flatMap((o) => (o.items || []).map((i) => String(i.productId || ''))).filter(Boolean))];
  const products = productIds.length
    ? await Product.find({ _id: { $in: productIds } }).populate('categoryId', 'name').select('categoryId ram storage imei').lean()
    : [];
  const categoryByProduct = {};
  for (const p of products) {
    const cat = p.categoryId?.name || '';
    categoryByProduct[String(p._id)] = /sim|card|phone card/i.test(cat) ? 'sim'
      : (/mobile|phone|tablet|smartphone/i.test(cat) || p.ram || p.storage || (p.imei && p.imei.length)) ? 'mobile' : 'accessories';
  }

  const userIds = new Set();
  [...orders.map((o) => o.cashierId), ...ledger.map((t) => t.createdBy), ...expenses.map((x) => x.createdBy), ...looseExpenses.map((x) => x.createdBy),
    ...pettyCash.map((x) => x.loggedBy), ...supplierPayments.map((x) => x.createdBy), ...hpPayments.map((x) => x.receivedBy)]
    .forEach((id) => id && userIds.add(String(id)));
  const users = {};
  if (userIds.size) (await User.find({ _id: { $in: [...userIds] } }).select('name').lean()).forEach((u) => { users[String(u._id)] = u.name; });

  return { orders, ledger, expenses, looseExpenses, pettyCash, supplierPayments, hpPayments, reloadStocks, reloads, categoryByProduct, users };
};

const computeDay = async (storeId, date, fetcher = fetchSources) => {
  const src = await fetcher(storeId, date);
  const { entries, meta, salesByCategory } = normalizeSources(src);
  const summary = summarize(entries, R.OPENING_CASH_CENTS);
  const cashiers = [...new Map(entries.filter((e) => e.cashierId).map((e) => [e.cashierId, { id: e.cashierId, name: e.cashierName || 'Unknown' }])).values()];
  return { entries, summary: { ...summary, salesByCategory, skipped: meta.skipped }, cashiers };
};

// The person saw an expected figure on screen; refuse to freeze a different one without telling them.
const assertSeen = (seenExpectedCents, summary) => {
  if (seenExpectedCents !== undefined && seenExpectedCents !== null && seenExpectedCents !== summary.expectedCents) {
    throw new BalanceError(409, `The day's figures changed while you were counting (expected cash is now Rs. ${(summary.expectedCents / 100).toFixed(2)}). Review the new figures and try again.`);
  }
};

const toFigures = (summary, countedCents) => {
  const r = reconcile(summary.expectedCents, countedCents);
  return {
    openingCents: summary.openingCents, totalInCents: summary.totalInCents, totalOutCents: summary.totalOutCents,
    expectedCents: r.expectedCents, countedCents: r.countedCents, differenceCents: r.differenceCents, status: r.status,
    lines: summary.lines.map(({ key, label, dir, cents, count }) => ({ key, label, dir, cents, count })),
    creditSalesCents: summary.info.creditSalesCents,
    exceptionCount: summary.exceptions.count, exceptionCents: summary.exceptions.cents,
  };
};

// ---------- storing the result ----------
// init() waits for the unique {storeId, businessDate} index, so two first-ever requests can never both insert
const model = async () => { const m = require('../models/DailyBalance'); await m.init(); return m; };
const mongoRepo = {
  find: async (storeId, date) => (await model()).findOne({ storeId, businessDate: date }).lean(),
  insert: async (doc) => (await (await model()).create(doc)).toObject(),
  // optimistic lock: only succeeds if nobody changed the day since it was read
  update: async (id, version, set, push) => (await model())
    .findOneAndUpdate({ _id: id, version }, { $set: set, $inc: { version: 1 }, $push: { history: push } }, { returnDocument: 'after' }).lean(),
};

const stampOf = (user, action, extra = {}) => ({
  action, by: user._id, byName: user.name, role: user.role, at: new Date(), ...extra,
});

const finalizeDay = async ({ storeId, date, countedCents, user, idempotencyKey, note, seenExpectedCents, now = new Date(), repo = mongoRepo, compute = computeDay }) => {
  if (!R.FINALIZE_ROLES.includes(user.role)) throw new BalanceError(403, 'You are not allowed to finalize the daily balance');
  const today = businessDateOf(now);
  if (date > today) throw new BalanceError(400, 'A future day cannot be finalized');
  if (date < today && user.role === 'cashier' && !R.CASHIER_FINALIZE_PAST_DAYS) {
    throw new BalanceError(403, 'Only a manager or admin can finalize a past day');
  }
  const replayOrConflict = (existing) => {
    if (idempotencyKey && existing.idempotencyKey === idempotencyKey) return { doc: existing, replay: true };
    throw new BalanceError(409, 'This day is already finalized. Ask a manager or admin to make a correction.');
  };
  const existing = await repo.find(storeId, date);
  if (existing) return replayOrConflict(existing);

  const { summary } = await compute(storeId, date);
  assertSeen(seenExpectedCents, summary);
  const figures = toFigures(summary, countedCents);
  try {
    const doc = await repo.insert({
      storeId, businessDate: date, status: 'finalized', figures, idempotencyKey, version: 1,
      history: [stampOf(user, 'finalized', { note, idempotencyKey })],
    });
    return { doc, replay: false };
  } catch (e) {
    if (e && e.code === 11000) return replayOrConflict(await repo.find(storeId, date));
    throw e;
  }
};

const correctDay = async ({ storeId, date, countedCents, user, reason, seenExpectedCents, repo = mongoRepo, compute = computeDay }) => {
  if (!R.CORRECT_ROLES.includes(user.role)) throw new BalanceError(403, 'Only a manager or admin can correct a finalized day');
  if (!reason || String(reason).trim().length < 5) throw new BalanceError(400, 'A reason of at least 5 characters is required');
  const existing = await repo.find(storeId, date);
  if (!existing) throw new BalanceError(404, 'This day has not been finalized yet');
  const { summary } = await compute(storeId, date);
  assertSeen(seenExpectedCents, summary);
  const figures = toFigures(summary, countedCents);
  const updated = await repo.update(existing._id, existing.version, { figures },
    stampOf(user, 'corrected', { reason: String(reason).trim(), previous: existing.figures }));
  if (!updated) throw new BalanceError(409, 'The day was changed by someone else. Reload and try again.');
  return updated;
};

const withDrift = (record, summary) => {
  if (!record) return null;
  return { ...record, drift: record.figures.expectedCents !== summary.expectedCents,
    liveExpectedCents: summary.expectedCents };
};

module.exports = { BalanceError, fetchSources, computeDay, toFigures, finalizeDay, correctDay, withDrift, mongoRepo, mongoose };
