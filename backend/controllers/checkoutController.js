const mongoose = require('mongoose');
const User = require('../models/User');
const { calculateTotals, publicTotals } = require('../services/checkoutService');

// @desc    Server-calculated totals for the checkout summary
// @route   POST /api/checkout/quote
// @access  Public (optional auth)
const quote = async (req, res, next) => {
  try {
    const { items, deliveryMethod, promoCode, paymentMethod } = req.body || {};
    const t = await calculateTotals({
      items,
      deliveryMethod: deliveryMethod === 'PICKUP' ? 'PICKUP' : 'COURIER',
      promoCode: promoCode ? String(promoCode) : undefined,
      userId: req.user?._id,
      paymentMethod: paymentMethod ? String(paymentMethod) : undefined,
    });
    res.json(publicTotals(t));
  } catch (error) {
    next(error);
  }
};

const toAddress = (a) => ({
  id: a._id,
  label: a.label || '',
  line1: a.street || '',
  line2: a.line2 || '',
  city: a.city || '',
  district: a.district || a.state || '',
  isDefault: !!a.isDefault,
});

// @desc    Logged-in user's own contact details + saved addresses
// @route   GET /api/me/checkout-profile
// @access  Private (401 for guests)
const getCheckoutProfile = async (req, res, next) => {
  try {
    const user = await User.findById(req.user._id).select('name phone email addresses').lean();
    const addresses = (user.addresses || [])
      .map(toAddress)
      .sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
    res.json({ fullName: user.name || '', phone: user.phone || '', email: user.email || '', addresses });
  } catch (error) {
    next(error);
  }
};

// @desc    Save a new address for the logged-in user
// @route   POST /api/me/addresses
// @access  Private
const addAddress = async (req, res, next) => {
  try {
    const { label, line1, line2, city, district } = req.body || {};
    if (!line1 || !city || !district) {
      res.status(422);
      return next(new Error('Address line 1, city and district are required'));
    }
    const user = await User.findById(req.user._id);
    user.addresses.push({
      label: label || '',
      street: line1,
      line2: line2 || '',
      city,
      district,
      country: 'Sri Lanka',
      isDefault: user.addresses.length === 0,
    });
    await user.save();
    res.status(201).json(user.addresses.map(toAddress));
  } catch (error) {
    next(error);
  }
};

module.exports = { quote, getCheckoutProfile, addAddress };
