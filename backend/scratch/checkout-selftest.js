// Runnable check for the pure checkout logic: node scratch/checkout-selftest.js
const assert = require('assert');
const { validateCheckoutInput, round2 } = require('../services/checkoutService');

const ok = validateCheckoutInput({
  deliveryMethod: 'COURIER', paymentMethod: 'cod',
  contact: { fullName: "Nimal O'Perera", phone: '0771234567', email: 'n@example.com' },
  shipping: { line1: '45 Galle Road', city: 'Dehiwala', district: 'Colombo' },
});
assert.deepStrictEqual(ok.fieldErrors, {});
assert.strictEqual(ok.contact.phone, '+94771234567');

const bad = validateCheckoutInput({ deliveryMethod: 'COURIER', paymentMethod: 'pay_at_branch', contact: {}, shipping: {} });
['fullName', 'phone', 'email', 'line1', 'city', 'district', 'paymentMethod'].forEach((k) => assert(bad.fieldErrors[k], k));

const pick = validateCheckoutInput({ deliveryMethod: 'PICKUP', paymentMethod: 'pay_at_branch',
  contact: { fullName: 'A B', phone: '+94771234567', email: 'a@b.co' } });
assert.deepStrictEqual(pick.fieldErrors, {});
assert.strictEqual(round2(0.1 + 0.2), 0.3);
console.log('checkout self-test passed');

// legacy body -> current contract
const { normaliseLegacyBody, validateCheckoutInput: v } = require('../services/checkoutService');
const legacy = normaliseLegacyBody(
  { items: [{ productId: 'x', quantity: 1, price: 1 }], deliveryAddress: { street: '45 Galle Road', city: 'Dehiwala', state: 'Colombo' }, paymentMethod: 'cod' },
  { name: 'Nimal Perera', phone: '0771234567', email: 'n@example.com' }
);
assert.deepStrictEqual(v(legacy).fieldErrors, {});
console.log('legacy body self-test passed');
