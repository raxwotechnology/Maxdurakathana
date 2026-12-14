const mongoose = require('mongoose');

const settingsSchema = new mongoose.Schema({
  shopName: { type: String, default: 'Mobixa' },
  tagline: { type: String, default: 'Where style meets accessories' },
  logo: { type: String, default: '' },
  logoUrl: { type: String, default: '' },
  seal: { type: String, default: '' },
  sealUrl: { type: String, default: '' },
  letterheadHeader: { type: String, default: '' },
  letterheadFooter: { type: String, default: '' },
  email: { type: String, default: 'hello@mobixa.com' },
  phone: { type: String, default: '+94 11 255 5000' },
  phone2: { type: String, default: '' },
  address: { type: String, default: '88 tech Avenue, Colombo 03, Sri Lanka' },
  city: { type: String, default: 'Colombo' },
  country: { type: String, default: 'Sri Lanka' },
  currency: { type: String, default: 'LKR' },
  exchangeRate: { type: Number, default: 320 },
  deliveryFeeThreshold: { type: Number, default: 5000 },
  deliveryFee: { type: Number, default: 350 },
  taxRate: { type: Number, default: 0 }, // % added on top; 0 = prices are tax-inclusive
  codMaxAmount: { type: Number, default: 0 }, // Cash on Delivery limit; 0 = no limit
  kokoInterestRate: { type: Number, default: 0, min: 0, max: 100 }, // % added to the bill when paying with Koko — Koko keeps it, the shop gets the price before it
  cardSurchargeRate: { type: Number, default: 0, min: 0, max: 100 }, // % added to the bill when paying by card
  posOpeningCash: { type: Number, default: 25000, min: 0 }, // daily drawer float set by admin; shifts start with it and cashiers aren't asked. 0 = ask the cashier
  hpProviders: { type: [String], default: ['Knox', 'SnapPay'] }, // hire-purchase payment providers offered in POS and the HP page
  maxPosDiscount: { type: Number, default: 0, min: 0 }, // max manual discount a POS sale may carry; 0 = no limit
  maxPosDiscountPercent: { type: Number, default: 0, min: 0, max: 100 }, // max manual discount as % of the bill; 0 = no limit. Both limits apply, the lower wins
  // Phone-sale commission: a phone sold at unit price >= minPrice earns the amount of the highest matching tier
  phoneCommissionTiers: [{ _id: false, minPrice: { type: Number, min: 0, required: true }, amount: { type: Number, min: 0, required: true } }],
  kokoSettlementDays: { type: Number, default: 15, min: 0, max: 120 }, // days until Koko pays the shop

  loyaltyPointsPerUnit: { type: Number, default: 100 },
  loyaltyPointValue: { type: Number, default: 1 },
  socialLinks: {
    facebook: { type: String, default: '' },
    instagram: { type: String, default: '' },
    twitter: { type: String, default: '' },
    tiktok: { type: String, default: '' },
    youtube: { type: String, default: '' },
  },
  footerText: { type: String, default: '© 2026 Raxwo (Pvt) LTD. All rights reserved.' },
  heroProducts: [{
    name: { type: String },
    price: { type: Number },
    emoji: { type: String },
  }],
  maintenanceMode: { type: Boolean, default: false },
  // Package tier: AI forecasting, target tracking and the marketing analyzers are premium-only.
  subscriptionPlan: { type: String, enum: ['basic', 'premium'], default: 'premium' },
  youtubeChannelId: { type: String, default: '' },
  rolePermissions: {
    cashier: {
      canGenerateBarcodes: { type: Boolean, default: true },
      canAccessReturns: { type: Boolean, default: false },
      canViewInventory: { type: Boolean, default: false },
      canApplyDiscounts: { type: Boolean, default: true },
      canViewSalesReports: { type: Boolean, default: false },
      canManageStock: { type: Boolean, default: false },
    },
    manager: {
      canGenerateBarcodes: { type: Boolean, default: true },
      canAccessReturns: { type: Boolean, default: true },
      canManagePayroll: { type: Boolean, default: true },
      canManageSupplierPayments: { type: Boolean, default: true },
      canViewPredictions: { type: Boolean, default: false },
      canManagePromotions: { type: Boolean, default: true },
    },
  },
  receiptSettings: {
    warrantyTerms: { type: String, default: 'Standard 1-year manufacturer warranty applies unless otherwise stated.' },
    termsAndConditions: { type: String, default: 'Thank you for your business! Goods sold are not returnable/exchangeable unless there is a manufacturing defect.' },
    showWarranty: { type: Boolean, default: true },
    showLogo: { type: Boolean, default: true },
    logoWidth: { type: Number, default: 120 },
    logoAlignment: { type: String, default: 'center' },
    layoutStyle: { type: String, default: 'receipt' }, // 'receipt' | 'a4'
    themeColor: { type: String, default: '#3b82f6' },
    headerTitle: { type: String, default: 'Mobixa' },
    subtitle: { type: String, default: '88 Tech Avenue, Colombo 03' },
    footerMessage: { type: String, default: 'Thank you for your purchase!' }
  },
  documentTemplates: {
    paysheet: {
      title: { type: String, default: 'Paysheet' },
      layout: { type: String, default: 'standard' },
      accentColor: { type: String, default: '#2563eb' },
      footerText: { type: String, default: 'This is a system-generated paysheet.' },
      fields: {
        showEmployeeRole: { type: Boolean, default: true },
        showStore: { type: Boolean, default: true },
        showProcessedBy: { type: Boolean, default: true },
        showEmployerContributions: { type: Boolean, default: true },
      },
    },
    invoice: {
      title: { type: String, default: 'Invoice' },
      layout: { type: String, default: 'a4' },
      accentColor: { type: String, default: '#2563eb' },
      footerText: { type: String, default: 'Thank you for your business.' },
      showTax: { type: Boolean, default: true },
      showWarranty: { type: Boolean, default: true },
    },
    posReceipt: {
      title: { type: String, default: 'Receipt' },
      layout: { type: String, default: 'thermal' },
      footerText: { type: String, default: 'Thank you. Come again!' },
      showCashier: { type: Boolean, default: true },
      showBarcode: { type: Boolean, default: true },
      showWarranty: { type: Boolean, default: true },
    },
  },
  smsTemplates: {
    otp: { type: String, default: '🔐 {shopName} - VERIFICATION CODE\n----------------------------------------\nYour OTP is: {code}\n\nDo not share this code with anyone.\n----------------------------------------\n🏬 Thank you for choosing {shopName}!' },
    payment: { type: String, default: '✅ {shopName} - PAYMENT RECEIVED\n----------------------------------------\nThank you for your payment!\n\n📄 Invoice No: {invoiceNo}\n💰 Total Paid: Rs. {total}\n----------------------------------------\n📞 Store Hotline: {shopPhone}\n🏬 Thank you for shopping with us!' },
    posReceipt: { type: String, default: '🧾 {shopName} - DIGITAL RECEIPT\n----------------------------------------\nHi {customerName}, thank you for your purchase!\n\n📄 Invoice No: {invoiceNo}\n📅 Date: {date}\n\nPURCHASED ITEMS:\n{items}\n{imei}\n\n💰 Total Paid: Rs. {total}\n💳 Payment Method: {paymentMethod}\n\n🔗 View Official Receipt & Warranty:\n{warrantyLink}\n----------------------------------------\n📞 Store Hotline: {shopPhone}\n🏬 Thank you for shopping with us!' },
    orderStatus: { type: String, default: 'Your order {orderNo} is now {status}. - {shopName}' },
  },
  labelPrinters: [{
    name: { type: String, required: true },
    layout: { type: String, enum: ['50x30', '38x25', 'a4_3col', '80mm'], default: '50x30' },
    connection: { type: String, default: 'USB' },
    isDefault: { type: Boolean, default: false }
  }],
}, { timestamps: true });

module.exports = mongoose.model('Settings', settingsSchema);
