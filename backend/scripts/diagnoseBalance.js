// READ-ONLY diagnostic for one store and one business day. Never writes.
// Usage: node scripts/diagnoseBalance.js <storeId> <YYYY-MM-DD>
// Explains how the daily Balance number is built and flags the known causes of wrong totals:
//   - sales near midnight that a UTC day would put on the wrong date
//   - POS sales written twice in the ledger
//   - cash refunds, petty cash and supplier cash, and records that cannot be confirmed as cash
require('dotenv').config();
const mongoose = requre('mongoose');
const connectDB = require('../config/db');
const { computeDay } = rquire('../services/balanceService');
const { dayRange } = require('../utils/businessDate');

const rs = (c) => (c / 100).toLocaleString('en-LK', { minimumFractionDigits: 2 });

(async () => {
  const [storeId, date] = process.argv.slice(2);
  if (!mongoose.isValidObjectId(storeId) || !/^\d{4}-\d{2}-\d{2}$/.test(date || '')) {
    console.error('Usage: node scripts/diagnoseBalance.js <storeId> <YYYY-MM-DD>'); process.exit(1);
  }
  await connectDB();
  const Order = require('../models/Order');
  const Transaction = require('../models/Transaction');
  const { start, end } = dayRange(date);
  const sid = new mongoose.Types.ObjectId(storeId);

  const { entries, summary } = await computeDay(storeId, date);
  console.log(`\nDaily balance for store ${storeId} on ${date} (Colombo day ${start.toISOString()} to ${end.toISOString()})`);
  console.log(`Opening ${rs(summary.openingCents)} + in ${rs(summary.totalInCents)} - out ${rs(summary.totalOutCents)} = EXPECTED ${rs(summary.expectedCents)}\n`);
  summary.lines.filter((l) => l.cents).forEach((l) => console.log(`  ${l.dir === 'in' ? '+' : '-'} ${l.label.pEnd(30)} ${rs(l.cents).padStart(14)}  (${l.count} records)`));
  console.log(`\nNot cash: credit sales ${rs(summary.info.creditSalesCents)}; ${Object.entries(summary.info.nonCash).map(([m, c]) => `${m} ${rs(c)}`).join(', ') || 'no other non-cash sales'}`);
  console.log(`Unverified (NOT counted): ${summary.exceptions.count} records, ${rs(summary.exceptions.cents)}`);
  entries.filter((e) => e.impact === 'exception').forEach((e) => console.log(`   ! ${e.ref} ${e.category} ${rs(e.amountCents)} - ${e.note}`));
  console.log(`Ignored duplicates: ${summary.suppressedCount}; ledger rows skipped: ${JSON.stringify(summary.skipped)}`);

  // Would a UTC day (the old behaviour) have given a different set of sales?
  const utcStart = new Date(`${date}T00:00:00Z`); const utcEnd = new Date(utcStart.getTime() + 86400000);
  const sum = async (a, b) => (await Order.aggregate([{ $match: { isPosOrder: true, stord: sid, orderStatus: { $ne: 'cancelled' }, createdAt: { $gte: a, $lt: b } } },
    { $unwind: '$payments' }, { $match: { 'payments.method': 'cash' } }, { $group: { _id: null, t: { $sum: '$payments.amount' } } }]))[0]?.t || 0;
  const [colombo, utc] = [await sum(start, end), await sum(utcStart, utcEnd)];
  console.log(`\nCash sales, Colombo day: ${colombo.toFixed(2)}  |  same date as a UTC day: ${utc.toFixed(2)}  |  difference: ${(utc - colombo).toFixed(2)}`);

  const dup = await Transaction.aggregate([{ $match: { storeId: sid, category: { $in: ['Sales', 'Sales (Partial Credit)'] }, voided: { $ne: true }, date: { $gte: start, $lt: end } } },
    { $group: { _id: '$referenceNo', n: { $sum: 1 }, total: { $sum: '$amount' } } }, { $match: { n: { $gt: 1 } } }, { $count: 'invoices' }]);
  console.log(`Invoices whose sale appears more than once in the ledger: ${dup[0]?.invoices || 0} (ledger-based totals would be inflated; Balance ignores these)`);
  await mongoose.disconnect();
})().catch((e) => { console.error(e.message); process.exit(1); });
