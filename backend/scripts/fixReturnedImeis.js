// One-off: returns approved before IMEIs were restored put stock back but not the IMEIs (stock > IMEI list).
// Restores good-returned IMEIs missing from the product, unless that IMEI is in another live order. Dry run; pass --apply to write.
// shortcut: restores the first `qty` IMEIs of the order line (returns don't record which), fine for single-unit phone returns.
require('dotenv').config();
const connectDB = require('../config/db');
const Order = require('../models/Order');
const Product = require('../models/Product');
const CustomerReturn = require('../models/CustomerReturn');

const apply = process.argv.includes('--apply');

(async () => {
  try {
    await connectDB();
    const rets = await CustomerReturn.find({ status: { $in: ['approved', 'resolved'] } }).lean();
    for (const r of rets) {
      const order = await Order.findById(r.orderId).lean();
      for (const it of r.items) {
        if (it.condition !== 'good') continue;
        const line = (order?.items || []).find((i) => String(i.productId) === String(it.productId));
        const prod = await Product.findById(it.productId).lean();
        for (const imei of (line?.imei || []).slice(0, it.qty)) {
          if (!prod || (prod.imei || []).includes(imei)) continue;
          const live = await Order.exists({ _id: { $ne: order._id }, 'items.imei': imei, orderStatus: { $ne: 'cancelled' } });
          if (live) continue;
          console.log(`${apply ? 'FIX' : 'would fix'} ${prod.name}: restore IMEI ${imei} (return ${r._id})`);
          if (apply) await Product.findByIdAndUpdate(prod._id, { $addToSet: { imei } });
        }
      }
    }
    process.exit(0);
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
})();
