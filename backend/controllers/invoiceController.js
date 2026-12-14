const PDFDocument = require('pdfkit');
const Invoice = require('../models/Invoice');
const Order = require('../models/Order');
const { round2 } = require('../services/checkoutService');
const { escapeRegex } = require('../utils/searchUtils');

// @desc    List invoices (Billing page)
// @route   GET /api/admin/invoices?status=&search=&page=
const listInvoices = async (req, res, next) => {
  try {
    const { status, search } = req.query;
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = 25;
    const filter = {};
    if (status) filter.status = status;
    if (search) {
      const rx = new RegExp(escapeRegex(String(search)), 'i');
      filter.$or = [{ invoiceNumber: rx }, { orderNumber: rx }, { customerName: rx }];
    }
    const [total, invoices] = await Promise.all([
      Invoice.countDocuments(filter),
      Invoice.find(filter).sort({ issuedAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    ]);
    res.json({ invoices, page, pages: Math.ceil(total / limit), total });
  } catch (error) {
    next(error);
  }
};

// @desc    Record a cash / branch payment against an invoice
// @route   POST /api/admin/invoices/:id/payments  { amount, method }
const recordPayment = async (req, res, next) => {
  try {
    const inv = await Invoice.findById(req.params.id);
    if (!inv) { res.status(404); return next(new Error('Invoice not found')); }
    if (inv.status === 'VOID') { res.status(400); return next(new Error('Invoice is void')); }

    const amount = Number(req.body.amount);
    if (!(amount > 0)) { res.status(422); return next(new Error('Enter a valid amount')); }

    inv.payments.push({ method: req.body.method || 'cash', amount, receivedBy: req.user._id });
    const paid = round2(inv.payments.reduce((s, p) => s + p.amount, 0));
    if (paid >= inv.amount) {
      inv.status = 'PAID';
      inv.paidAt = new Date();
      const order = await Order.findById(inv.orderId);
      if (order) {
        order.paymentStatus = 'completed';
        order.amountPaid = paid;
        order.statusHistory.push({ status: 'payment_received', changedBy: req.user._id });
        await order.save();
      }
    }
    await inv.save();
    res.json(inv);
  } catch (error) {
    next(error);
  }
};

// @desc    Printable invoice PDF (same lines and totals as the confirmation page)
// @route   GET /api/admin/invoices/:id/pdf
const invoicePdf = async (req, res, next) => {
  try {
    const inv = await Invoice.findById(req.params.id).lean();
    if (!inv) { res.status(404); return next(new Error('Invoice not found')); }
    const order = await Order.findById(inv.orderId).lean();
    if (!order) { res.status(404); return next(new Error('Order not found')); }

    const money = (n) => `Rs ${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    const doc = new PDFDocument({ margin: 50 });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${inv.invoiceNumber}.pdf"`);
    doc.pipe(res);

    doc.fontSize(20).text('INVOICE', { align: 'right' });
    doc.fontSize(10)
      .text(inv.invoiceNumber, { align: 'right' })
      .text(`Order ${order.orderNumber || order._id}`, { align: 'right' })
      .text(`Status: ${inv.status}`, { align: 'right' });
    doc.moveDown().fontSize(11)
      .text(`Customer: ${order.customerName || ''}`)
      .text(`Phone: ${order.customerPhone || ''}`)
      .text(order.customerAddress || '');
    doc.moveDown();
    (order.items || []).forEach((i) => {
      doc.fontSize(10).text(`${i.name}  x${i.quantity}  @ ${money(i.price)}   ${money(i.price * i.quantity)}`);
    });
    doc.moveDown();
    doc.text(`Subtotal: ${money(order.subtotal ?? order.totalAmount)}`, { align: 'right' });
    if (order.discountAmount) doc.text(`Discount: -${money(order.discountAmount)}`, { align: 'right' });
    doc.text(`Shipping: ${money(order.deliveryFee)}`, { align: 'right' });
    if (order.tax) doc.text(`Tax: ${money(order.tax)}`, { align: 'right' });
    doc.fontSize(13).text(`Total: ${money(order.totalAmount)}`, { align: 'right' });
    doc.end();
  } catch (error) {
    next(error);
  }
};

module.exports = { listInvoices, recordPayment, invoicePdf };
