// One-off: HP records deleted before the delete handler cancelled their order left the sale (and its IMEIs) "already invoiced".
// Cancels those orders and puts stock + IMEIs back. Dry run by default; pass --apply to write.
require('dotenv').config();
const connectDB = require('../config/db');
const Order = require('../models/Order');
const Product = require('../models/Product');
const HirePurchase = require('../models/HirePurchase');

const apply = process.argv.includes('--apply');

(async () => {
  try {
    await connectDB();
    const orders = await Order.find({ paymentMethod: 'hire_purchase', orderStatus: { $ne: 'cancelled' } });
    for (const o of orders) {
      if (await HirePurchase.exists({ orderId: o._id })) continue;
      const imeis = o.items.flatMap((i) => i.imei || []);
      console.log(`${apply ? 'FIX' : 'would fix'} order ${o.invoiceNumber || o._id} IMEIs: ${imeis.join(', ') || '-'}`);
      if (!apply) continue;
      o.orderStatus = 'cancelled';
      await o.save();
      for (const i of o.items) {
        if (!i.productId) continue;
        await Product.findByIdAndUpdate(i.productId, {
          $inc: { stock: i.quantity || 0 },
          ...(i.imei?.length ? { $addToSet: { imei: { $each: i.imei } } } : {}),
        });
      }
    }
    process.exit(0);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
})();
