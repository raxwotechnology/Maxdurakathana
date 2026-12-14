// Self-check for Koko / card surcharges. Run: node scripts/checkPaymentFees.js
const assert = require('assert');
const { paymentFeeRate, paymentFee } = require('../utils/paymentFees');
const { buildSettlement } = require('../utils/koko');

const settings = { kokoInterestRate: '3', cardSurchargeRate: 2.5 }; // admin form saves strings sometimes
assert.strictEqual(paymentFeeRate(settings, 'koko'), 3);
assert.strictEqual(paymentFeeRate(settings, 'payhere'), 2.5); // online card
assert.strictEqual(paymentFeeRate(settings, 'card'), 2.5); // POS card
assert.strictEqual(paymentFeeRate(settings, 'cod'), 0);
assert.strictEqual(paymentFeeRate(settings, ['cash', 'koko']), 3); // split bill takes the highest
assert.strictEqual(paymentFeeRate(null, 'koko'), 0);
assert.strictEqual(paymentFee(100000, 3), 3000);
assert.strictEqual(paymentFee(99999, 2.5), 2499.98);

// The flow the shop cares about: Koko keeps the Koko charge, the shop receives the price before it
const flow = (rate, price) => {
  const customerPays = price + paymentFee(price, paymentFeeRate({ kokoInterestRate: rate }, 'koko'));
  const st = buildSettlement(customerPays, rate, {});
  return { customerPays, kokoKeeps: st.feeAmount, shopGets: st.netAmount };
};
assert.deepStrictEqual(flow(10, 1500), { customerPays: 1650, kokoKeeps: 150, shopGets: 1500 }); // the POS example
assert.deepStrictEqual(flow(10, 1800), { customerPays: 1980, kokoKeeps: 180, shopGets: 1800 });
for (const [rate, price] of [[3, 85000], [7.5, 1999], [12, 420000]]) {
  assert.ok(Math.abs(flow(rate, price).shopGets - price) <= 0.01, `rate ${rate}% price ${price}`);
}
assert.deepStrictEqual(flow(0, 1500), { customerPays: 1500, kokoKeeps: 0, shopGets: 1500 });

console.log('ok');
