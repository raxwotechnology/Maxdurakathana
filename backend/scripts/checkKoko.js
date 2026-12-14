// Self-check for Koko settlement. Run: node scripts/checkKoko.js
const assert = require('assert');
const { buildKokoSchedule, settlementState, detailsFor, isKokoOrder, kokoAmount } = require('../utils/koko');

const start = new Date(2026, 9, 1);
const settings = { kokoSettlementDays: 15 };

// Rs. 1,500 item + 10% Koko charge = Rs. 1,650 paid → Koko keeps 150 → shop gets 1,500 after 15 days
const d = buildKokoSchedule(1650, {}, start, settings, 10);
assert.deepStrictEqual([d.settlement.grossAmount, d.settlement.feeAmount, d.settlement.netAmount], [1650, 150, 1500]);
assert.strictEqual(d.settlement.expectedDate.getTime() - start.getTime(), 15 * 86400000);
assert.strictEqual(d.installmentsSchedule.reduce((t, r) => t + r.amount, 0), 1650); // stored for the record

let s = settlementState(d.settlement, new Date(2026, 9, 10));
assert.deepStrictEqual([s.status, s.daysLeft], ['pending', 6]);
s = settlementState(d.settlement, new Date(2026, 9, 20)); // day 19, not paid yet
assert.strictEqual(s.status, 'late');
assert.strictEqual(settlementState({ ...d.settlement, status: 'settled' }, new Date(2026, 9, 20)).status, 'settled');

// No Koko charge → Koko pays the whole amount; default period is 15 days
assert.strictEqual(buildKokoSchedule(300, {}, start).settlement.netAmount, 300);

// Older orders saved with a stale settlement get amounts from the order; received status is kept
const old = {
  _id: 'x1', totalAmount: 1650, paymentFeeRate: 10, paymentMethod: 'koko', createdAt: start,
  kokoDetails: { settlement: { expectedDate: start, grossAmount: 1650, feeAmount: 0, netAmount: 1650, status: 'settled', receivedAmount: 1500 } },
};
const od = detailsFor(old, settings);
assert.deepStrictEqual([od.settlement.feeAmount, od.settlement.netAmount, od.settlement.status, od.settlement.receivedAmount], [150, 1500, 'settled', 1500]);

// POS split bill: only the Koko row counts
const pos = { _id: 'abc123', totalAmount: 99000, paymentFeeRate: 10, payments: [{ method: 'cash', amount: 33000 }, { method: 'koko', amount: 66000 }], createdAt: start };
assert.ok(isKokoOrder(pos));
assert.strictEqual(kokoAmount(pos), 66000);
assert.deepStrictEqual([detailsFor(pos, settings).settlement.feeAmount, detailsFor(pos, settings).settlement.netAmount], [6000, 60000]);
assert.ok(!isKokoOrder({ paymentMethod: 'cash', payments: [] }));

console.log('ok');
