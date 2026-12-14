const mongoose = require('mongoose');

const invoiceSchema = new mongoose.Schema(
  {
    invoiceNumber: { type: String, required: true, unique: true },
    orderId: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', required: true, unique: true },
    orderNumber: { type: String },
    customerName: { type: String },
    customerPhone: { type: String },
    amount: { type: Number, required: true },
    paymentMethod: { type: String },
    status: { type: String, enum: ['UNPAID', 'PAID', 'VOID'], default: 'UNPAID' },
    issuedAt: { type: Date, default: Date.now },
    paidAt: { type: Date },
    payments: [
      {
        method: String,
        amount: Number,
        receivedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        receivedAt: { type: Date, default: Date.now },
      },
    ],
  },
  { timestamps: true }
);

module.exports = mongoose.model('Invoice', invoiceSchema);
