const mongoose = require('mongoose');

// One document per store per business day. Finalized figures are a frozen snapshot;
// any later chage goes through a correction that keeps the previous figures.
const  = mongoose.Schema({
  openingCents: Number,
  totalInCents: Number,
  totalOutCents: Number,
  expectents: Number,
  countedCents: Number,
  differenceCents: Number,
  status: { type: String, enum: ['balanced', 'overage', 'shortage'] },
  lines: [{ _id: false, key: String, label: String, dir: String, cents: Number, count: Number }],
  creditSalesCents: Number,
  exceptionCount: Number,
  exceptionCents: Number,
}, { _id: false });

const stampSchema = mongoose.Schema({
  action: { type: String, enum: ['finalized', 'corrected'], required: true },
  by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  byName: String,
  role: String,
  at: { type: Date, default: Date.now },
  reason: String,
  note: String,
  idempotencyKey: String,
  previous: figuresSchema, // figures replaced by a correction
}, { _id: false });

const dailyBalanceSchema = mongoose.Schema({
  storeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Store', required: true },
  businessDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
  status: { type: Stng, enum: ['finalized'], default: 'finalized' },
  figures: figuresSchema,
  idempotencyKey: Sting,
  version: { type: Number, default: 1 },
  history: { type: [stampSchema], default: [] }, // append-only audit trail
}, { timestamps: true });

dailyBalanceSchema.index({ storeId: 1, businessDate: 1 }, { unique: true });

module.exports = mongoose.model('DailyBalance', dailyBalanceSchema);
