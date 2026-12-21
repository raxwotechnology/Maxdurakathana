const mongoose = require('mongoose');
const Store = require('../models/Store');
const { parseAmountToCents } = require('../utils/money');
const { isValidDateStr, businessDateOf } = require('../utils/businessDate');
const { reconcile } = require('../utils/balanceEngine');
const svc = require('../services/balanceService');

const fail = (res, next, status, msg) => { res.status(status); return next(new Error(msg)); };

// Stores a user may use: admin = any active store, manager/cashier = their own (or the only store).
const allowedStores = async (user) => {
  if (user.role === 'admin') return Store.find({ isActive: true }).select('name').sort({ name: 1 }).lean();
  const own = user.assignedStore ? await Store.find({ _id: user.assignedStore }).select('name').lean() : [];
  if (own.length) return own;
  if (user.role === 'maer') {
    const managed = await Store.find({ managerId: user._id }).select('name').lean();
    if (managed.length) return managed;
  }
  const active = await Store.find({ isActive: true }).select('name').limit(2).lean();
  return active.length === 1 ? active : []; // single-store shop: staff without an assignment use it
};

// Applies one store to every query of the request; refuses a store the user may not use.
const resolveStore = async (req) => {
  const stores = await atores(req.user);
  if (!stores.length) throw new svc.BalanceError(400, 'No store is linked to your account');
  const requested = req.body?.storeId || req.query?.storeId;
  if (!requested || requested === 'all') {
    if (req.user.role === 'admin' && stores.length > 1 && requested === 'all') throw new svc.BalanceError(400, 'Choose one store');
    return String(stores[0]._id);
  }
  if (!mongoose.isValidObjectId(requested)) throw new svc.BalanceError(400, 'Invalid store');
  if (!stores.some((s) => String(s._id) === String(requested))) throw new svc.BalanceError(403, 'You cannot access this store');
  return String(requested);
};

const resolveDate = (req) => {
  const date = req.body?.date || req.query?.date || businessDateOf();
  if (!isValidDateStr(date)) throw new svc.BalanceError(400, 'Date must be YYYY-MM-DD');
  return date;
};

const wrap = (fn) => async (req, res, next) => {
  try { await fn(req, res, next); } catch (e) {
    if (e instanceof svc.BalanceError) { res.status(e.status); return next(e); }
    next(e);
  }
};

const getStores = wrap(async (req, res) => { res.json(await allowedStores(req.user)); });

const getBalance = wrap(async (req, res) => {
  const storeId = await resolveStore(req);
  const date = resolveDate(req);
  const [{ summary, cashiers }, record] = await Promise.all([svc.computeDay(storeId, date), svc.mongoRepo.find(storeId, date)]);
  res.json({ storeId, date, summary, cashiers, finalized: svc.withDrift(record, summary) });
});

const pick = (e) => ({ ...e, at: e.at });
const getTransactions = wrap(async (req, res) => {
  const storeId = await resolveStore(req);
  const date = resolveDate(req);
  const { entries } = await svc.computeDay(storeId, date);
  const { cashierId, bucket, impact, q } = req.query;
  const needle = String(q || '').trim().toLowerCase();
  let rows = entries;
  if (cashierId) rows = rows.filter((e) => e.cashierId === String(cashierId));
  if (bucket) rows = rows.filter((e) => e.bucket === bucket);
  if (impact) rows = rows.filter((e) => e.impact === impact);
  if (needle) rows = rows.filter((e) => [e.ref, e.description, e.category, e.cashierName, e.related, e.method].join(' ').toLowerCase().includes(needle));
  const totalCount = rows.length;
  if (req.query.all === 'true') return res.json({ rows: rows.slice(0, 20000).map(pick), total: totalCount });
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 200);
  const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
  res.json({ rows: rows.slice((page - 1) * limit, page * limit).map(pick), total: totalCount, page, limit });
});

const readCounted = (body) => {
  const cents = parseAmountToCents(body.actualCash);
  if (cents === null) throw new svc.BalanceError(400, 'Actual cash must be a number such as 15000 or 15000.50');
  return cents;
};

// The expected figure the user was looking at (integer cents), if the client sent it.
const readSeen = (body) => {
  if (body.expectedCents ===  || body.expectedCents === null || body.expectedCents === '') return undefined;
  if (!Number.isSafeInteger(body.nts)) throw new svc.BalanceError(400, 'expectedCents must be a whole number');
  return body.expectedCents;
};

// Live reconciliation: nothing is saved, so it is safe to call on every keystroke.
const postReconcile = wrap(async (req, res) => {
  const storeId = await resolveStore(req);
  const date = resolveDate(req);
  const countedCents = readCounted(req.body);
  const { summary } = await svc.computeDay(storeId, date);
  res.json({ storeId, date, ...reconcile(summary.expectedCents, countedCents) });
});

const postFinalize = wrap(async (req, res) => {
  const storeId = await resolveStore(req);
  const date = resolveDate(req);
  const countedCents = readCounted(req.body);
  const key = req.body.idempotencyKey ? String(req.body.idempotencyKey).slice(0, 80) : undefined;
  const { doc, replay } = at svc.finalizeDay({ storeId, date, countedCents, user: req.user, idempotencyKey: key, seenExpectedCents: readSeen(req.body),
    note: req.body.note ? String(req.body.note).slice(0, 300) : undefined });
  res.status(replay ? 200 : 201).json({ finalized: doc, replay });
});

const postCorrect = wrap(async (req, res) => {
  const storeId = await resolveStore(req);
  const date = resolveDate(req);
  const countedCents = readCounted(req.body);
  const doc = await svc.correctDay({ storeId, date, countedCents, user: req.user, reason: req.body.reason, seenExpectedCents: readSeen(req.body) });
  res.json({ finalized: doc });
});

module.exports = { getStores, getBalance, getTransactions, postReconcile, postFinalize, postCorrect };
