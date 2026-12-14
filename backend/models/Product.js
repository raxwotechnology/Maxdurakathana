const mongoose = require('mongoose');

const priceRowSchema = mongoose.Schema({
  costPrice: { type: Number, required: true },
  qty: { type: Number, required: true, default: 0 },
  receivedAt: { type: Date, default: Date.now },
}, { _id: true });

const variantSchema = mongoose.Schema({
  name: { type: String, required: true }, // e.g., '500g', '1L'
  price: { type: Number, required: true },
  priceLKR: { type: Number },
  priceUSD: { type: Number },
  mrp: { type: Number, required: true },
  stock: { type: Number, required: true, default: 0 },
});

const productSchema = mongoose.Schema(
  {
    storeId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      ref: 'Store',
    },
    name: {
      type: String,
      required: true,
    },
    slug: {
      type: String,
      required: true,
      unique: true,
    },
    categoryId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
      ref: 'Category',
    },
    subCategory: {
      type: String,
    },
    brand: {
      type: String,
    },
    supplierId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Supplier',
    },
    description: {
      type: String,
    },
    imei: [{ type: String }],
    // When each IMEI entered stock (stamped in pre-save); IMEIs sold via $pull just go stale here
    imeiLog: [{ _id: false, imei: String, addedAt: Date }],
    modelNumber: { type: String },
    ram: { type: String }, // e.g., '8GB'
    storage: { type: String }, // e.g., '128GB'
    color: { type: String },
    condition: { 
      type: String, 
      enum: ['new', 'used', 'refurbished'], 
      default: 'new' 
    },
    warranty: { type: String },

    // Default price (kept for backward compat, same as priceLKR)
    price: {
      type: Number,
      required: true,
    },
    // Multi-currency prices
    priceLKR: {
      type: Number,
    },
    priceUSD: {
      type: Number,
    },
    // Advanced Pricing
    buyingPrice: { type: Number },
    customerSpecialPrice: { type: Number },
    supplierPrice: { type: Number },
    minPrice: { type: Number, default: 0 },
    mrp: {
      type: Number,
      required: true,
    },
    discount: {
      type: Number,
      default: 0,
    },
    unit: {
      type: String,
      required: true,
    },
    variants: [variantSchema],
    stock: {
      type: Number,
      required: true,
      default: 0,
    },
    lowStockLimit: {
      type: Number,
      default: 5,
    },
    images: [
      {
        type: String,
      },
    ],
    averageRating: {
      type: Number,
      default: 0,
    },
    totalReviews: {
      type: Number,
      default: 0,
    },
    isFeatured: {
      type: Boolean,
      default: false,
    },
    isOnSale: {
      type: Boolean,
      default: false,
    },
    allowKokoOnline: {
      type: Boolean,
      default: true,
    },
    allowKokoPos: {
      type: Boolean,
      default: true,
    },
    status: {
      type: String,
      enum: ['active', 'inactive', 'out_of_stock'],
      default: 'active',
    },
    barcode: {
      type: String,
      sparse: true,
    },
    sku: {
      type: String,
    },
    // Inventory valuation (for supplier receiving/returns)
    lastCost: {
      type: Number,
      default: 0,
    },
    avgCost: {
      type: Number,
      default: 0,
    },
    defaultSupplierId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Supplier',
    },
    // Stock tracking: old vs new
    stockType: {
      type: String,
      enum: ['new', 'old', 'mixed'],
      default: 'new',
    },
    oldStock: {
      type: Number,
      default: 0,
    },
    newStock: {
      type: Number,
      default: 0,
    },
    costPrice: {
      type: Number,
      default: 0,
    },
    productLink: {
      type: String,
    },
    priceRows: [priceRowSchema],
  },
  {
    timestamps: true,
  }
);

productSchema.post('init', function () {
  this._origImei = [...(this.imei || [])];
});

// Auto-set priceLKR from price if not provided
productSchema.pre('save', async function () {
  // An IMEI is one physical unit: reject newly added IMEIs already in stock on any product (or twice in this one)
  const imeis = (this.imei || []).filter(Boolean).map((i) => String(i).trim());
  const orig = new Set(this._origImei || []);
  const added = imeis.filter((i) => !orig.has(i));
  if (new Set(imeis).size !== imeis.length) throw new Error('Duplicate IMEI in the same product');
  if (added.length) {
    // imeiLog keeps sold IMEIs too, so a used IMEI can never be entered again
    const own = this.imeiLog.find((l) => added.includes(l.imei));
    if (own) throw new Error(`IMEI ${own.imei} was already used in the system`);
    const dup = await this.constructor.findOne(
      { _id: { $ne: this._id }, $or: [{ imei: { $in: added } }, { 'imeiLog.imei': { $in: added } }] },
      'name imei imeiLog'
    ).lean();
    if (dup) {
      const hit = added.find((i) => dup.imei.includes(i) || dup.imeiLog.some((l) => l.imei === i));
      throw new Error(`IMEI ${hit} already exists in the system (${dup.name})`);
    }
  }
  // Stamp IMEIs not logged yet; ones already on the loaded doc predate tracking, so use createdAt
  const logged = new Set(this.imeiLog.map((l) => l.imei));
  (this.imei || []).forEach((i) => {
    if (i && !logged.has(i)) this.imeiLog.push({ imei: i, addedAt: orig.has(i) ? this.createdAt : new Date() });
  });
  if (!this.priceLKR && this.price) {
    this.priceLKR = this.price;
  }
});

productSchema.index({ name: 'text', description: 'text' });

const Product = mongoose.model('Product', productSchema);

module.exports = Product;
