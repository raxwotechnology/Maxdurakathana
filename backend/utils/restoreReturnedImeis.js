const Order = require('../models/Order');
const Product = require('../models/Product');

// Put the IMEIs of good returned items back on their product (a POS sale $pulls them).
// shortcut: a partial return restores the first `qty` IMEIs of that order line, not the exact ones, since returns don't record IMEIs.
module.exports = async function restoreReturnedImeis(orderId, returnItems) {
  const order = await Order.findById(orderId).lean();
  if (!order) return;
  for (const it of returnItems) {
    if (it.condition !== 'good') continue;
    const line = (order.items || []).find((i) => String(i.productId) === String(it.productId));
    const imeis = (line?.imei || []).slice(0, it.qty);
    // findByIdAndUpdate skips the Product duplicate-IMEI hook on purpose: these IMEIs are coming back, not new
    if (imeis.length) await Product.findByIdAndUpdate(it.productId, { $addToSet: { imei: { $each: imeis } } });
  }
};
