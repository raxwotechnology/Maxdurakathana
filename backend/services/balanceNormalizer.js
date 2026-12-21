// Pure: turns raw records (already fetched for ONE store and ONE business day) into classified entries.
// Each entry keeps a pointer to its source record. Nothing here talks to the database.
const { toCents } = require('../utils/money');
const R = require('../utils/balanceRules');

const sid = (v) => (v === undefined || v === null ? '' : String(v._id || v));
const normMethod = (m) => {
  const x = String(m || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (['bank', 'bank_transfer'].includes(x)) return 'bank';
  if (x === 'due') return 'credit';
  return x;
};
const KNOWN_NONCASH = ['card', 'bank', 'koko', 'payhere', 'cheque', 'hire_purchase'];

const mk = (base) => ({
  key: base.key, ref: base.ref || '', at: base.at, source: base.source, sourceId: sid(base.sourceId),
  category: base.category, bucket: base.bucket, description: base.description || '',
  method: base.method || '', direction: base.direction, amountCents: base.amountCents,
  impact: base.impact, note: base.note || '', cashierId: sid(base.cashierId),
  cashierName: base.cashierName || '', related: base.related || '', storeId: sid(base.storeId),
});

// Put a classified money movement into cash / none / exception depending on the payment method.
const byMethod = (base, method, cashBucket) => {
  const m = normMethod(method);
  if (m === 'cash') return mk({ ...base, method: 'cash', bucket: cashBucket, impact: 'cash' });
  if (KNOWN_NONCASH.includes(m)) return mk({ ...base, method: m, bucket: cashBucket, impact: 'none', note: base.note || 'Not paid in cash' });
  return mk({ ...base, method: m || 'unknown', bucket: cashBucket, impact: 'exception',
    note: 'Payment method missing or not recognised, so it is not counted as cash' });
};

const orderEntries = (orders, name) => {
  const out = [];
  for (const o of orders) {
    if (String(o.orderStatus || '').toLowerCase() === 'cancelled') continue;
    const common = { source: 'POS Invoice', sourceId: o._id, ref: o.invoiceNumber || String(o._id).slice(-8),
      at: o.createdAt, cashierId: o.cashierId, cashierName: name(o.cashierId), storeId: o.storeId,
      description: `POS sale ${o.invoiceNumber || ''}`.trim() };
    const payments = Array.isArray(o.payments) ? o.payments : [];
    let tendered = 0;
    if (payments.length) {
      payments.forEach((p, i) => {
        const m = normMethod(p.method);
        const amountCents = toCents(p.amount);
        if (amountCents <= 0) return;
        const base = { ...common, key: `order:${o._id}:${i}`, category: 'Sale', direction: 'in', amountCents };
        if (m === 'credit') return; // unpaid remainder, shown as one credit row below
        if (m === 'hire_purchase') {
          out.push(mk({ ...base, method: m, bucket: 'cashSales', impact: 'none', note: 'Financed through hire purchase, not cash' }));
          return;
        }
        tendered += amountCents;
        out.push(byMethod(base, m, 'cashSales'));
      });
    } else if (toCents(o.totalAmount) > 0) {
      // Legacy invoice with no payment lines: trust only an explicit single method.
      const amountCents = toCents(o.totalAmount);
      tendered += normMethod(o.paymentMethod) === 'credit' ? 0 : amountCents;
      if (normMethod(o.paymentMethod) !== 'credit') {
        out.push(byMethod({ ...common, key: `order:${o._id}:0`, category: 'Sale', direction: 'in', amountCents,
          note: 'Legacy invoice without payment lines' }, o.paymentMethod, 'cashSales'));
      }
    }
    const isHP = normMethod(o.paymentMethod) === 'hire_purchase' || payments.some((p) => normMethod(p.method) === 'hire_purchase');
    if (o.isCredit && !isHP) {
      const creditCents = Math.max(0, toCents(o.totalAmount) - tendered);
      if (creditCents > 0) {
        out.push(mk({ ...common, key: `order:${o._id}:credit`, category: 'Credit Sale', bucket: 'creditSales', direction: 'in',
          method: 'credit', amountCents: creditCents, impact: 'none', note: 'Given on credit, no cash received at sale' }));
      }
    }
  }
  return out;
};

const ledgerEntries = (src, name, meta) => {
  const { ledger = [], reloadStocks = [], reloads = [], hpPayments = [] } = src;
  const stockTx = new Map(reloadStocks.filter((s) => s.transactionId).map((s) => [sid(s.transactionId), s]));
  const reloadTx = new Map(reloads.filter((r) => r.transactionId).map((r) => [sid(r.transactionId), r]));
  const stockSheetUsed = ledger.some((t) => stockTx.has(sid(t._id)));
  const hpByReceipt = new Map(hpPayments.filter((p) => p.receiptNo).map((p) => [p.receiptNo, p]));
  const out = [];

  for (const t of ledger) {
    const cat = String(t.category || '');
    const rule = R.LEDGER_RULES.find((r) => r.test(cat));
    if (rule && rule.kind === 'skip') { meta.skipped[rule.reason] = (meta.skipped[rule.reason] || 0) + 1; continue; }
    const amountCents = toCents(t.amount);
    if (amountCents <= 0) continue;
    const dir = t.type === 'expense' ? 'out' : 'in';
    const base = { key: `tx:${t._id}`, source: 'Ledger', sourceId: t._id, ref: t.referenceNo || String(t._id).slice(-8),
      at: t.date || t.createdAt, category: cat, description: t.description || '', direction: dir, amountCents,
      cashierId: t.createdBy, cashierName: name(t.createdBy), storeId: t.storeId };
    const m = normMethod(t.paymentMethod);

    if (rule?.kind === 'reversal' || rule?.kind === 'transfer') {
      out.push(mk({ ...base, bucket: 'other', method: m, impact: 'none', note: rule.kind === 'reversal' ? 'Reversal entry; the original is voided' : 'Account transfer, not a drawer movement' }));
      continue;
    }
    if (rule?.kind === 'credit') {
      out.push(mk({ ...base, bucket: 'creditSales', method: 'credit', impact: 'none', note: 'Credit reload, no cash received' }));
      continue;
    }
    if (rule?.kind === 'unverified') {
      out.push(mk({ ...base, bucket: 'other', method: m, impact: 'exception', note: rule.reason }));
      continue;
    }
    if (!rule) {
      out.push(mk({ ...base, bucket: 'other', method: m, impact: m === 'cash' ? 'exception' : 'none',
        note: m === 'cash' ? 'Unrecognised ledger category paid in cash, not auto-counted' : 'Not paid in cash' }));
      continue;
    }
    if ((rule.type === 'income') !== (t.type === 'income')) {
      out.push(mk({ ...base, bucket: rule.bucket, method: m, impact: 'exception', note: 'Direction does not match the category' }));
      continue;
    }

    let bucket = rule.bucket;
    let related = '';
    if (cat === 'Reload & Bill Payment') {
      const stock = stockTx.get(sid(t._id));
      const single = reloadTx.get(sid(t._id));
      if (stock) {
        if (Number(stock.cardValue) !== 1) bucket = 'cardReload';
        related = `ReloadStock ${sid(stock._id)}`;
      } else if (single) {
        related = `Reload ${sid(single._id)}`;
        if (stockSheetUsed) {
          out.push(mk({ ...base, bucket, method: m, related, impact: 'suppressed',
            note: 'Not counted: this day is recorded through the daily reload stock sheet' }));
          continue;
        }
      }
    }
    if (cat === 'Hire Purchase Payment' && hpByReceipt.has(t.referenceNo)) {
      const hp = hpByReceipt.get(t.referenceNo);
      related = `HP ${hp.invoiceNo || hp.recordId}`;
      hp._matched = true;
    }
    out.push(byMethod({ ...base, related }, m, bucket));
  }
  return out;
};

const hpEntries = (hpPayments, name) => {
  const out = [];
  for (const p of hpPayments) {
    if (p._matched) continue; // already represented by its ledger entry
    const amountCents = toCents(p.amount);
    if (amountCents <= 0) continue;
    const base = { key: `hp:${p.recordId}:${p.receiptNo || p.at}`, source: 'HP Payment', sourceId: p.recordId,
      ref: p.receiptNo || p.invoiceNo || '', at: p.at, category: 'Hire Purchase Payment', description: `HP installment ${p.invoiceNo || ''}`.trim(),
      direction: 'in', amountCents, cashierId: p.receivedBy, cashierName: name(p.receivedBy), storeId: p.storeId,
      related: `HP ${p.invoiceNo || p.recordId}` };
    const e = byMethod({ ...base, note: 'No ledger entry found for this installment' }, p.paymentMethod, 'installments');
    out.push(e);
  }
  return out;
};

const collectionEntries = (expenses, name) => expenses.map((x) => byMethod({
  key: `exp:${x._id}`, source: 'Credit Collection', sourceId: x._id, ref: String(x._id).slice(-8), at: x.date || x.createdAt,
  category: x.category, description: x.title || x.notes || '', direction: 'in', amountCents: toCents(x.amount),
  cashierId: x.createdBy, cashierName: name(x.createdBy), storeId: x.storeId, related: x.notes || '',
}, x.paymentMethod, 'creditCollections')).filter((e) => e.amountCents > 0);

// Counter cash-ledger entries that never got a ledger row (the app only writes one when an account exists).
// They carry an explicit payment method, so they are counted from the expense record itself.
const looseExpenseEntries = (rows, name) => rows.map((x) => {
  const income = x.type === 'Income';
  return byMethod({
    key: `exp:${x._id}`, source: 'Expense (no ledger entry)', sourceId: x._id, ref: String(x._id).slice(-8), at: x.date || x.createdAt,
    category: `${income ? 'Income' : 'Expense'}: ${x.category || 'General'}`, description: x.title || x.notes || '',
    direction: income ? 'in' : 'out', amountCents: toCents(x.amount), cashierId: x.createdBy, cashierName: name(x.createdBy),
    storeId: x.storeId, note: 'No ledger entry found for this record',
  }, x.paymentMethod, income ? 'cashIn' : 'pettyCashOut');
}).filter((e) => e.amountCents > 0);

const pettyInEntries = (rows, name) => rows.map((p) => mk({
  key: `pc:${p._id}`, source: 'Petty Cash', sourceId: p._id, ref: p.referenceNo || String(p._id).slice(-8), at: p.date || p.createdAt,
  category: 'Petty Cash In', bucket: 'pettyCashIn', description: p.description || '', direction: 'in', method: 'cash',
  amountCents: toCents(p.amount), impact: R.COUNT_PETTY_CASH_IN ? 'cash' : 'none',
  note: 'Cash taken from the bank into the till', cashierId: p.loggedBy, cashierName: name(p.loggedBy), storeId: p.storeId,
})).filter((e) => e.amountCents > 0);

const supplierEntries = (rows, name) => rows
  // Reload float payments also write a "Reload Supplier Cost" ledger row, which is the one we count
  .filter((s) => !String(s.description || '').startsWith(R.RELOAD_SUPPLIER_DESC_PREFIX))
  .map((s) => mk({
    key: `sp:${s._id}`, source: 'Supplier Payment', sourceId: s._id, ref: String(s._id).slice(-8), at: s.date || s.createdAt,
    category: 'Supplier Payment (cash)', bucket: 'supplier', description: s.description || '', direction: 'out', method: 'cash',
    amountCents: toCents(s.amount), impact: 'cash', cashierId: s.createdBy, cashierName: name(s.createdBy), storeId: s.storeId,
  })).filter((e) => e.amountCents > 0);

// Sales split by product category. Information only: the cash from these sales is already in Cash Sales.
const salesByCategory = (orders, categoryByProduct = {}) => {
  const t = { mobile: 0, accessories: 0, simCards: 0 };
  for (const o of orders) {
    if (String(o.orderStatus || '').toLowerCase() === 'cancelled') continue;
    const items = o.items || [];
    const gross = items.reduce((s, it) => s + Number(it.price || 0) * Number(it.quantity || 0), 0);
    const factor = gross > 0 ? Math.max(0, gross - Number(o.discountAmount || 0)) / gross : 1;
    for (const it of items) {
      const type = categoryByProduct[sid(it.productId)] || 'accessories';
      const key = type === 'mobile' ? 'mobile' : type === 'sim' ? 'simCards' : 'accessories';
      t[key] += Math.round(Number(it.price || 0) * Number(it.quantity || 0) * factor * 100);
    }
  }
  return t;
};

const normalizeSources = (src) => {
  const users = src.users || {};
  const name = (id) => users[sid(id)] || '';
  const meta = { skipped: {} };
  const hp = (src.hpPayments || []).map((p) => ({ ...p }));
  const entries = [
    ...orderEntries(src.orders || [], name),
    ...ledgerEntries({ ...src, hpPayments: hp }, name, meta),
    ...hpEntries(hp, name),
    ...collectionEntries(src.expenses || [], name),
    ...looseExpenseEntries(src.looseExpenses || [], name),
    ...pettyInEntries(src.pettyCash || [], name),
    ...supplierEntries(src.supplierPayments || [], name),
  ].sort((a, b) => new Date(a.at) - new Date(b.at) || a.key.localeCompare(b.key));
  return { entries, meta, salesByCategory: salesByCategory(src.orders || [], src.categoryByProduct) };
};

module.exports = { normalizeSources, normMethod };
