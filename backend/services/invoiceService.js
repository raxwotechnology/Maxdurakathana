const Invoice = require('../models/Invoice');
const { nextSequence } = require('./checkoutService');

const createInvoiceForOrder = async (order) =>
  Invoice.create({
    invoiceNumber: await nextSequence('INV'),
    orderId: order._id,
    orderNumber: order.orderNumber,
    customerName: order.customerName,
    customerPhone: order.customerPhone,
    amount: order.totalAmount,
    paymentMethod: order.paymentMethod,
    status: order.paymentStatus === 'completed' ? 'PAID' : 'UNPAID',
    paidAt: order.paymentStatus === 'completed' ? new Date() : undefined,
  });

/**
 * Keep the invoice in step with the order: cancelled -> VOID, payment completed -> PAID.
 * Never throws: billing bookkeeping must not break the caller.
 */
const syncInvoice = async (order) => {
  try {
    const inv = await Invoice.findOne({ orderId: order._id });
    if (!inv) return;
    if (order.orderStatus === 'cancelled') {
      inv.status = 'VOID';
    } else if (order.paymentStatus === 'completed' && inv.status !== 'PAID') {
      inv.status = 'PAID';
      inv.paidAt = new Date();
    } else {
      return;
    }
    await inv.save();
  } catch (err) {
    console.error('[Invoice] sync failed:', err.message);
  }
};

module.exports = { createInvoiceForOrder, syncInvoice };
