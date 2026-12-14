// Idempotent: sets `source` on old orders, creates missing invoices, ensures new indexes.
// Run once after deploy:  node scripts/backfillWebOrders.js
require('dotenv').config();
const connectDB = require('../config/db');
const Order = require('../models/Order');
const Invoice = require('../models/Invoice');
const { nextSequence } = require('../services/checkoutService');

const run = async () => {
  try {
    await connectDB();
    const src = await Promise.all([
      Order.updateMany({ source: { $exists: false }, isPosOrder: true }, { $set: { source: 'POS' } }),
      Order.updateMany({ source: { $exists: false }, isPosOrder: { $ne: true } }, { $set: { source: 'WEB' } }),
    ]);
    console.log(`source backfilled: ${src[0].modifiedCount} POS, ${src[1].modifiedCount} WEB`);

    // Invoices for existing web orders (POS orders keep their own invoiceNumber)
    let created = 0;
    for await (const o of Order.find({ source: 'WEB' }).select('_id orderNumber customerName customerPhone totalAmount paymentMethod paymentStatus orderStatus createdAt').lean()) {
      if (await Invoice.exists({ orderId: o._id })) continue;
      await Invoice.create({
        invoiceNumber: await nextSequence('INV'),
        orderId: o._id,
        orderNumber: o.orderNumber,
        customerName: o.customerName,
        customerPhone: o.customerPhone,
        amount: o.totalAmount,
        paymentMethod: o.paymentMethod,
        status: o.orderStatus === 'cancelled' ? 'VOID' : o.paymentStatus === 'completed' ? 'PAID' : 'UNPAID',
        issuedAt: o.createdAt,
      });
      created += 1;
    }
    console.log(`invoices created: ${created}`);

    await Order.syncIndexes(); // orderNumber / idempotencyKey unique-sparse; userId no longer required
    await Invoice.syncIndexes();
    console.log('indexes synced');
    process.exit(0);
  } catch (error) {
    console.error('Backfill failed:', error.message);
    process.exit(1);
  }
};

run();
