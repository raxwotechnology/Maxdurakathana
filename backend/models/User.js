const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const userSchema = mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true, // Bug 29
      trim: true, // Bug 29 
    },
    password: {
      type: String,
      required: true,
    },
    phone: {
      type: String,
    },
    role: {
      type: String,
      enum: ['customer', 'manager', 'admin', 'cashier', 'deliveryGuy', 'stockEmployee'],
      default: 'customer',
    },
    isSuperAdmin: {
      type: Boolean,
      default: false,
    },
    assignedStore: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Store',
    },
    avatar: {
      type: String,
    },
    agreements: [
      {
        name: String,
        url: String,
        uploadedAt: { type: Date, default: Date.now },
      }
    ],
    permissions: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    addresses: [
      {
        label: String,
        street: String, // address line 1
        line2: String,
        district: String,
        city: String,
        state: String,
        zipCode: String,
        country: String,
        isDefault: { type: Boolean, default: false },
      },
    ],
    // Loyalty Program
    loyaltyPoints: {
      type: Number,
      default: 0,
    },
    vouchers: [
      {
        voucherId: {
          type: mongoose.Schema.Types.ObjectId,
          ref: 'Voucher',
        },
        code: String,
        type: { type: String, enum: ['percentage', 'fixed'] },
        value: Number,
        minOrderAmount: Number,
        expiresAt: Date,
        isUsed: { type: Boolean, default: false },
        claimedAt: { type: Date, default: Date.now },
        usedAt: Date,
      },
    ],
    // Employee Info (for cashier, deliveryGuy, and other staff)
    employeeInfo: {
      salary: { type: Number, default: 0 },
      department: { type: String },
      joinDate: { type: Date },
      bankAccount: { type: String },
      bankName: { type: String },
      bankBranch: { type: String },
      epfNo: { type: String },
      etfNo: { type: String },
      nic: { type: String },
      payType: { type: String, enum: ['monthly', 'weekly', 'daily'], default: 'monthly' },
      status: { type: String, enum: ['active', 'on_leave', 'terminated'], default: 'active' },
      leavePolicyId: { type: mongoose.Schema.Types.ObjectId, ref: 'LeavePolicy' },
      attendancePolicyId: { type: mongoose.Schema.Types.ObjectId, ref: 'AttendancePolicy' },
    },

    // Credit Management
    creditLimit: { type: Number, default: 0 },
    pendingBalance: { type: Number, default: 0 },
    
    // Preferred currency
    preferredCurrency: {
      type: String,
      enum: ['LKR', 'USD'],
      default: 'LKR',
    },
    // Account status
    isActive: {
      type: Boolean,
      default: true,
    },
    // POS quick-switch PIN (bcrypt hash only; never selected or serialised by default)
    posPinHash: { type: String, select: false },
    posPinSetAt: { type: Date },
    posPinFailedAttempts: { type: Number, default: 0 },
    posPinLockedUntil: { type: Date },
  },
  {
    timestamps: true,
  }
);

// Never leak the PIN hash, even when a doc loaded with +posPinHash is passed to res.json()
userSchema.set('toJSON', {
  transform: (_doc, ret) => {
    delete ret.posPinHash;
    return ret;
  },
});

// Match user entered password to hashed password in database
userSchema.methods.matchPassword = async function (enteredPassword) {
  return await bcrypt.compare(enteredPassword, this.password);
};

// Encrypt password using bcrypt
// Use promise-style middleware (no callback `next`) for Mongoose v8/v9 compatibility.
userSchema.pre('save', async function () {
  if (!this.isModified('password')) {
    return;
  }

  // Allow controlled flows (e.g., OTP-completed registrations) to persist an already-hashed password.
  if (/^\$2[aby]\$\d{2}\$/.test(this.password || '')) {
    return;
  }

  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
});

const User = mongoose.model('User', userSchema);

module.exports = User;
