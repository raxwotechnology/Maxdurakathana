const mongoose = require('mongoose');
const Order = require('../models/Order');
const Store = require('../models/Store');
const Cart = require('../models/Cart');
const Product = require('../models/Product');
const User = require('../models/User');
const Voucher = require('../models/Voucher');
const PaymentOtp = require('../models/PaymentOtp');
const crypto = require('crypto');
const { sendEmail, paymentReceiptEmail, orderConfirmationEmail } = require('../utils/emailService');
const { sendSms, buildPaymentMessage, buildOtpMessage } = require('../utils/smsService');
const { isValidSLPhone, formatSLPhone } = require('../utils/validators');
const { markVoucherAsUsed } = require('./loyaltyController');
const { createNotification } = require('../utils/notificationService');
const { nextSequence, validateCheckoutInput, normaliseLegacyBody, calculateTotals, publicTotals } = require('../services/checkoutService');
const { createInvoiceForOrder, syncInvoice } = require('../services/invoiceService');

const PAYMENT_OTP_EXPIRY_MINUTES = 5;
const PAYMENT_OTP_VERIFY_WINDOW_MINUTES = 15;
const hashOtp = (otp) => crypto.createHash('sha256').update(otp).digest('hex');
const generateOtp = () => Math.floor(100000 + Math.random() * 900000).toString();

const { buildKokoSchedule } = require('../utils/koko');

const orderPayload = (order) => ({
  ...order.toObject(),
  next: order.paymentMethod === 'payhere' ? 'PAYHERE' : 'CONFIRMATION',
});

// @desc    Place an order (web shop). Guests allowed. Prices are always re-read from the DB.
// @route   POST /api/orders
// @access  Public (optional auth)
const createOrder = async (req, res, next) => {
  const deducted = [];
  let order = null;
  const rollback = async () => {
    for (const l of deducted) await Product.findByIdAndUpdate(l.productId, { $inc: { stock: l.quantity } });
    if (order) await Order.deleteOne({ _id: order._id });
  };

  try {
    const body = normaliseLegacyBody(req.body || {}, req.user);
    const idemKey = String(req.get('Idempotency-Key') || '').trim() || undefined;

    // 1. Duplicate protection (double click / network retry)
    if (idemKey) {
      const existing = await Order.findOne({ idempotencyKey: idemKey }).select('+guestToken');
      if (existing) return res.status(200).json(orderPayload(existing));
    }

    // 2. Validate input; a saved address id is resolved from the caller's own profile only
    const isPickup = body.deliveryMethod === 'PICKUP';
    let input = body;
    if (!isPickup && body.shipping?.addressId) {
      const a = req.user?.addresses?.id(body.shipping.addressId);
      input = {
        ...body,
        shipping: a ? { line1: a.street, line2: a.line2, city: a.city, district: a.district || a.state } : {},
      };
    }
    const { fieldErrors, contact, shipping, notes } = validateCheckoutInput(input);

    let pickupStore = null;
    if (isPickup) {
      pickupStore = mongoose.isValidObjectId(body.storeId)
        ? await Store.findOne({ _id: body.storeId, isActive: true, pickupEnabled: { $ne: false } })
        : null;
      if (!pickupStore) fieldErrors.storeId = 'Please select a pickup branch';
    }
    const method = body.paymentMethod;
    if (method === 'payhere' && !req.user) fieldErrors.paymentMethod = 'Please sign in to pay by card';
    if (Object.keys(fieldErrors).length) {
      return res.status(422).json({ message: 'Please correct the highlighted fields', fieldErrors });
    }

    // 3. Recalculate everything on the server
    const t = await calculateTotals({
      items: body.items,
      deliveryMethod: isPickup ? 'PICKUP' : 'COURIER',
      promoCode: body.promoCode,
      userId: req.user?._id,
      paymentMethod: method,
    });
    if (t.lines.length === 0 && t.errors.length === 0) {
      return res.status(409).json({ message: 'Your cart is empty' });
    }
    if (t.errors.length) {
      return res.status(409).json({ message: 'Some items are no longer available', errors: t.errors });
    }
    if (body.promoCode && !t.promo?.valid) {
      return res.status(409).json({ message: t.promo?.reason || 'Invalid code', code: 'PROMO_INVALID', totals: publicTotals(t) });
    }
    if (body.expectedTotal != null && Math.abs(Number(body.expectedTotal) - t.total) > 0.005) {
      return res.status(409).json({ message: 'Prices changed since you last reviewed your order', code: 'PRICE_CHANGED', totals: publicTotals(t) });
    }
    const codMax = Number(t.settings.codMaxAmount || 0);
    if (method === 'cod' && codMax > 0 && t.total > codMax) {
      return res.status(422).json({
        message: 'Please correct the highlighted fields',
        fieldErrors: { paymentMethod: `Cash on Delivery is available up to Rs. ${codMax.toLocaleString('en-US')}` },
      });
    }
    if (method === 'koko' && t.lines.some((l) => l.product.allowKokoOnline === false)) {
      return res.status(422).json({
        message: 'Please correct the highlighted fields',
        fieldErrors: { paymentMethod: 'Some items in your cart are not eligible for Koko Pay' },
      });
    }

    // 4. Deduct stock atomically per product (conditional update = the "row lock").
    // PayHere orders deduct on verified payment instead (payHereNotify).
    // ponytail: compensating rollback instead of a DB transaction (standalone Mongo has none); use sessions on a replica set.
    if (method !== 'payhere') {
      for (const l of t.lines) {
        const ok = await Product.findOneAndUpdate(
          { _id: l.productId, stock: { $gte: l.quantity } },
          { $inc: { stock: -l.quantity } }
        );
        if (!ok) {
          await rollback();
          return res.status(409).json({
            message: `Not enough stock for "${l.name}"`,
            errors: [{ productId: l.productId, name: l.name, reason: 'OUT_OF_STOCK' }],
          });
        }
        deducted.push(l);
      }
    }

    // 5. Order (items are embedded, so they can never be detached from it) + invoice
    const isKoko = method === 'koko';
    const addressText = isPickup
      ? `Pickup: ${pickupStore.name}`
      : [shipping.line1, shipping.line2, shipping.city, shipping.district].filter(Boolean).join(', ');
    try {
      order = await Order.create({
        userId: req.user?._id,
        source: 'WEB',
        orderNumber: await nextSequence('MOB'),
        idempotencyKey: idemKey,
        guestToken: req.user ? undefined : crypto.randomBytes(24).toString('hex'),
        storeId: t.lines[0].product.storeId,
        deliveryMethod: isPickup ? 'PICKUP' : 'COURIER',
        pickupStoreId: pickupStore?._id,
        customerName: contact.fullName,
        customerPhone: contact.phone,
        receiptEmail: contact.email,
        sendReceiptEmail: true,
        customerAddress: addressText,
        deliveryAddress: isPickup ? undefined : {
          street: shipping.line1,
          line2: shipping.line2,
          city: shipping.city,
          district: shipping.district,
          country: 'Sri Lanka',
        },
        notes,
        deliverySlot: body.deliverySlot,
        items: t.lines.map((l) => ({
          productId: l.productId,
          name: l.name,
          image: l.image,
          sku: l.product.sku,
          barcode: l.product.barcode,
          quantity: l.quantity,
          price: l.unitPrice,
        })),
        subtotal: t.subtotal,
        discountAmount: t.discount,
        deliveryFee: t.shipping,
        tax: t.tax,
        paymentFee: t.paymentFee,
        paymentFeeRate: t.paymentFeeRate,
        totalAmount: t.total,
        voucherCode: t.promo?.valid ? t.promo.voucher.code : undefined,
        paymentMethod: method,
        paymentStatus: isKoko ? 'completed' : 'pending',
        kokoDetails: isKoko ? buildKokoSchedule(t.total, body.kokoDetails, new Date(), t.settings, t.paymentFeeRate) : undefined,
        orderStatus: isKoko ? 'confirmed' : 'pending',
        paymentOtpRequired: method === 'payhere',
        inventoryDeducted: method !== 'payhere',
        statusHistory: [{ status: isKoko ? 'confirmed' : 'pending', changedBy: req.user?._id }],
      });
      await createInvoiceForOrder(order);
    } catch (err) {
      await rollback();
      if (err.code === 11000 && idemKey) {
        const existing = await Order.findOne({ idempotencyKey: idemKey }).select('+guestToken');
        if (existing) return res.status(200).json(orderPayload(existing));
      }
      throw err;
    }

    // 6. Post-order side effects. Failures here must not undo the order.
    if (t.promo?.valid && req.user && method !== 'payhere') {
      await markVoucherAsUsed(req.user._id, t.promo.voucher.code);
    }
    if (req.user) await Cart.findOneAndUpdate({ userId: req.user._id }, { items: [] });

    // Hire Purchase Initialization for Online Orders
    if (method === 'hire_purchase') {
      const { hirePurchaseData } = body;
      const hpStartDate = new Date();
      const hpNextDueDate = new Date(hpStartDate);
      hpNextDueDate.setMonth(hpNextDueDate.getMonth() + 1);
      const down = hirePurchaseData?.downPayment || Math.round(order.totalAmount * 0.3);
      const installments = hirePurchaseData?.numberOfInstallments || 3;

      const HirePurchase = require('../models/HirePurchase');
      await HirePurchase.create({
        storeId: order.storeId,
        orderId: order._id,
        invoiceNo: order.orderNumber,
        customer: {
          name: contact.fullName,
          phone: contact.phone,
          nic: hirePurchaseData?.customerNic || '',
          address: addressText,
        },
        totalAmount: order.totalAmount,
        interestRate: 0,
        interestAmount: 0,
        netTotal: order.totalAmount,
        downPayment: down,
        balanceAmount: order.totalAmount - down,
        installmentType: 'Monthly',
        numberOfInstallments: installments,
        installmentAmount: Math.round((order.totalAmount - down) / installments),
        totalPaid: down,
        startDate: hpStartDate,
        nextDueDate: hpNextDueDate,
        createdBy: req.user?._id,
        notes: 'Online Hire Purchase checkout',
      }).catch((e) => console.error('[Order] Hire purchase record failed:', e.message));
    }

    // Email + SMS confirmation to the contact entered at checkout
    try {
      const receipt = orderConfirmationEmail(order, contact.fullName);
      const sent = await sendEmail(contact.email, receipt.subject, receipt.html);
      order.receiptEmailSentAt = sent ? new Date() : undefined;
      order.receiptEmailError = sent ? undefined : 'Email service failed to deliver receipt';
      await order.save();
    } catch (eErr) {
      console.error('[Email] Dispatch error:', eErr.message);
    }
    sendSms(contact.phone, `Mobixa: order ${order.orderNumber} received. Total Rs. ${order.totalAmount.toFixed(2)}. Thank you!`)
      .catch((e) => console.error('[SMS] Order confirmation failed:', e.message));

    // Tell admins a web order arrived
    try {
      const admins = await User.find({ role: 'admin' }).select('_id').lean();
      await Promise.all(admins.map((a) => createNotification({
        userId: a._id,
        type: 'new_web_order',
        title: 'New web order',
        message: `Order ${order.orderNumber} - Rs. ${order.totalAmount.toLocaleString('en-US')} from ${contact.fullName}`,
        link: '/admin/orders',
      })));
    } catch (nErr) {
      console.error('[Order] Admin notification failed:', nErr.message);
    }

    try {
      const { recordTransaction } = require('../services/ledgerService');
      const Account = require('../models/Account');
      const defaultAccount = await Account.findOne({ isDefault: true }).lean() || await Account.findOne().lean();
      const resolvedStoreId = order.storeId || (await Store.findOne({ isActive: true }))?._id;

      if (order.totalAmount > 0 && resolvedStoreId) {
        const itemNames = t.lines.map((l) => `${l.name} (x${l.quantity})`).join(', ');
        await recordTransaction({
          storeId: resolvedStoreId,
          accountId: defaultAccount?._id || undefined,
          type: 'income',
          category: 'Sales',
          amount: order.totalAmount,
          paymentMethod: method === 'payhere' ? 'Card' : (method === 'koko' ? 'Koko' : (method === 'hire_purchase' ? 'Hire Purchase' : 'Cash')),
          referenceNo: order.orderNumber,
          description: `Online Order ${order.orderNumber} - ${itemNames.slice(0, 120)}`,
          createdBy: req.user?._id,
          date: new Date(),
        });
      }
    } catch (txErr) {
      console.error('[Order] Ledger Income auto-record failed:', txErr.message);
    }

    res.status(201).json(orderPayload(order));
  } catch (error) {
    next(error);
  }
};

// @desc    Get logged in user orders
// @route   GET /api/orders/my
// @access  Private
const getMyOrders = async (req, res, next) => {
  try {
    const orders = await Order.find({ userId: req.user._id })
      .sort({ createdAt: -1 })
      .populate('storeId', 'name logo');

    res.json(orders);
  } catch (error) {
    next(error);
  }
};

// @desc    Get order by ID
// @route   GET /api/orders/:id
// @access  Private
const getOrderById = async (req, res, next) => {
  try {
    const ref = req.params.id;
    const order = await Order.findOne(mongoose.isValidObjectId(ref) ? { _id: ref } : { orderNumber: ref })
      .select('+guestToken')
      .populate('storeId', 'name logo phone')
      .populate('pickupStoreId', 'name address city phone operatingHours')
      .populate('userId', 'name email phone');

    if (!order) {
      res.status(404);
      return next(new Error('Order not found'));
    }

    // Owner, staff, or a guest holding the order's token
    const isOwner = req.user && order.userId && order.userId._id.toString() === req.user._id.toString();
    const isStaff = req.user && ['admin', 'manager'].includes(req.user.role);
    const hasToken = order.guestToken && req.query.token === order.guestToken;
    if (!isOwner && !isStaff && !hasToken) {
      res.status(403);
      return next(new Error('Not authorized'));
    }

    const out = order.toObject();
    delete out.guestToken;
    res.json(out);
  } catch (error) {
    next(error);
  }
};

// @desc    Update order status
// @route   PUT /api/orders/:id/status
// @access  Private/StoreOwner/Admin
const updateOrderStatus = async (req, res, next) => {
  try {
    const order = await Order.findById(req.params.id);

    if (!order) {
      res.status(404);
      return next(new Error('Order not found'));
    }

    const nextOrderStatus = req.body.orderStatus || order.orderStatus;
    const nextPaymentStatus = req.body.paymentStatus || order.paymentStatus;

    const shouldRestoreStock =
      nextOrderStatus === 'cancelled' &&
      order.orderStatus !== 'cancelled' &&
      order.isPosOrder !== true;

    if (nextOrderStatus !== order.orderStatus) {
      order.statusHistory.push({ status: nextOrderStatus, changedBy: req.user._id });
    }
    order.orderStatus = nextOrderStatus;
    order.paymentStatus = nextPaymentStatus;

    const updated = await order.save();
    await syncInvoice(updated);

    // If a store owner cancels an order via /orders/:id/status, ensure stock is restored
    if (shouldRestoreStock) {
      for (const item of order.items || []) {
        if (!item?.productId || !item?.quantity) continue;
        await Product.findByIdAndUpdate(item.productId, {
          $inc: { stock: item.quantity },
          ...(item.imei?.length ? { $addToSet: { imei: { $each: item.imei } } } : {}),
        });
      }
    }

    res.json(updated);
  } catch (error) {
    next(error);
  }
};

// @desc    Generate PayHere hash for payment
// @route   POST /api/orders/:id/payhere-hash
// @access  Private
const generatePayHereHash = async (req, res, next) => {
  try {
    const order = await Order.findById(req.params.id);
    if (!order) {
      res.status(404);
      return next(new Error('Order not found'));
    }
    if (order.userId.toString() !== req.user._id.toString()) {
      res.status(403);
      return next(new Error('Not authorized for this order'));
    }

    if (order.paymentMethod === 'payhere') {
      if (!order.paymentOtpVerifiedAt) {
        res.status(403);
        return next(new Error('Payment OTP verification is required before payment.'));
      }
      const maxAgeMs = PAYMENT_OTP_VERIFY_WINDOW_MINUTES * 60 * 1000;
      if (Date.now() - new Date(order.paymentOtpVerifiedAt).getTime() > maxAgeMs) {
        order.paymentOtpVerifiedAt = undefined;
        await order.save();
        res.status(403);
        return next(new Error('Payment OTP expired. Please verify again.'));
      }
    }

    const merchantId = process.env.PAYHERE_MERCHANT_ID;
    const merchantSecret = process.env.PAYHERE_MERCHANT_SECRET;

    if (!merchantId || !merchantSecret) {
      res.status(500);
      return next(new Error('Payment service configuration unavailable'));
    }

    const orderId = order._id.toString();
    const amount = order.totalAmount.toFixed(2);
    const currency = 'LKR';

    // PayHere hash generation: md5(merchantId + orderId + amountFormatted + currency + md5(merchantSecret))
    const secretHash = crypto
      .createHash('md5')
      .update(merchantSecret)
      .digest('hex')
      .toUpperCase();

    const hash = crypto
      .createHash('md5')
      .update(merchantId + orderId + amount + currency + secretHash)
      .digest('hex')
      .toUpperCase();

    res.json({
      merchant_id: merchantId,
      order_id: orderId,
      amount,
      currency,
      hash,
      sandbox: process.env.PAYHERE_SANDBOX === 'true',
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Request payment OTP for an order
// @route   POST /api/orders/:id/payment-otp/request
// @access  Private
const requestPaymentOtp = async (req, res, next) => {
  try {
    const order = await Order.findById(req.params.id);
    if (!order) {
      res.status(404);
      return next(new Error('Order not found'));
    }
    if (order.userId.toString() !== req.user._id.toString()) {
      res.status(403);
      return next(new Error('Not authorized for this order'));
    }
    if (order.paymentMethod !== 'payhere') {
      res.status(400);
      return next(new Error('Payment OTP is only required for online payment orders.'));
    }

    const user = await User.findById(req.user._id);
    if (!user?.phone || !isValidSLPhone(user.phone)) {
      res.status(400);
      return next(new Error('A valid Sri Lankan phone number is required to receive OTP.'));
    }

    const otp = generateOtp();
    const expiresAt = new Date(Date.now() + PAYMENT_OTP_EXPIRY_MINUTES * 60 * 1000);

    await PaymentOtp.findOneAndUpdate(
      { orderId: order._id },
      {
        orderId: order._id,
        userId: req.user._id,
        otpHash: hashOtp(otp),
        expiresAt,
        attempts: 0,
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    order.paymentOtpVerifiedAt = undefined;
    order.paymentOtpRequired = true;
    await order.save();

    await sendSms(formatSLPhone(user.phone), await buildOtpMessage(otp));

    res.json({
      message: 'Payment OTP sent successfully',
      expiresInSeconds: PAYMENT_OTP_EXPIRY_MINUTES * 60,
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Verify payment OTP for an order
// @route   POST /api/orders/:id/payment-otp/verify
// @access  Private
const verifyPaymentOtp = async (req, res, next) => {
  try {
    const { otp } = req.body;
    if (!otp) {
      res.status(400);
      return next(new Error('OTP is required'));
    }

    const order = await Order.findById(req.params.id);
    if (!order) {
      res.status(404);
      return next(new Error('Order not found'));
    }
    if (order.userId.toString() !== req.user._id.toString()) {
      res.status(403);
      return next(new Error('Not authorized for this order'));
    }

    const paymentOtp = await PaymentOtp.findOne({ orderId: order._id });
    if (!paymentOtp) {
      res.status(400);
      return next(new Error('No payment OTP found. Please request a new OTP.'));
    }
    if (paymentOtp.expiresAt < new Date()) {
      await PaymentOtp.deleteOne({ _id: paymentOtp._id });
      res.status(400);
      return next(new Error('OTP expired. Please request a new OTP.'));
    }
    if (paymentOtp.attempts >= 5) {
      await PaymentOtp.deleteOne({ _id: paymentOtp._id });
      res.status(429);
      return next(new Error('Too many invalid attempts. Request a new OTP.'));
    }

    if (paymentOtp.otpHash !== hashOtp(String(otp).trim())) {
      paymentOtp.attempts += 1;
      await paymentOtp.save();
      res.status(400);
      return next(new Error('Invalid OTP'));
    }

    order.paymentOtpVerifiedAt = new Date();
    order.paymentOtpRequired = false;
    await order.save();
    await PaymentOtp.deleteOne({ _id: paymentOtp._id });

    res.json({ message: 'Payment OTP verified successfully' });
  } catch (error) {
    next(error);
  }
};

// @desc    PayHere IPN notification handler
// @route   POST /api/orders/payhere-notify
// @access  Public (called by PayHere)
const payHereNotify = async (req, res, next) => {
  try {
    const {
      merchant_id,
      order_id,
      payhere_amount,
      payhere_currency,
      status_code,
      md5sig,
    } = req.body;

    const merchantSecret = process.env.PAYHERE_MERCHANT_SECRET;
    const secretHash = crypto
      .createHash('md5')
      .update(merchantSecret)
      .digest('hex')
      .toUpperCase();

    const localSig = crypto
      .createHash('md5')
      .update(
        merchant_id +
          order_id +
          payhere_amount +
          payhere_currency +
          status_code +
          secretHash
      )
      .digest('hex')
      .toUpperCase();

    if (localSig !== md5sig) {
      console.error('PayHere IPN signature mismatch');
      return res.status(400).send('Signature mismatch');
    }

    const order = await Order.findById(order_id);
    if (!order) {
      return res.status(404).send('Order not found');
    }

    // status_code: 2 = success, 0 = pending, -1 = canceled, -2 = failed, -3 = chargeback
    if (status_code === '2') {
      order.paymentStatus = 'completed';
      order.orderStatus = 'confirmed';

      // Atomically deduct inventory upon verified payment if not already deducted
      if (!order.inventoryDeducted) {
        for (const item of (order.items || [])) {
          if (item.productId) {
            await Product.findOneAndUpdate(
              { _id: item.productId, stock: { $gte: item.quantity } },
              { $inc: { stock: -item.quantity } },
              { new: true }
            );
          }
        }
        order.inventoryDeducted = true;
      }
      
      if (order.voucherCode) {
        await markVoucherAsUsed(order.userId, order.voucherCode);
      }

      // Send payment receipt email
      try {
        const customer = await User.findById(order.userId);
        const targetEmail = order.receiptEmail || customer?.email;
        if (targetEmail && order.sendReceiptEmail !== false) {
          const receipt = paymentReceiptEmail(order, customer?.name || 'Valued Customer');
          const sent = await sendEmail(targetEmail, receipt.subject, receipt.html);
          if (sent) {
            order.receiptEmailSentAt = new Date();
            order.receiptEmailError = undefined;
          } else {
            order.receiptEmailError = 'Email service failed to deliver receipt';
          }
        }
      } catch (emailErr) {
        console.error('[Email] PayHere receipt failed:', emailErr.message);
        order.receiptEmailError = emailErr.message;
      }

      // Send payment confirmation SMS if customer has a valid Sri Lankan phone.
      try {
        const customer = await User.findById(order.userId);
        if (customer?.phone && isValidSLPhone(customer.phone)) {
          await sendSms(formatSLPhone(customer.phone), await buildPaymentMessage(order.totalAmount, {
            invoiceNo: order.invoiceNumber || order._id.toString().slice(-8).toUpperCase(),
            orderNo: order._id.toString().slice(-8).toUpperCase(),
          }));
        }
      } catch (smsErr) {
        console.error('[SMS] Payment confirmation failed:', smsErr.message);
      }
    } else if (status_code === '0') {
      order.paymentStatus = 'pending';
    } else {
      order.paymentStatus = 'failed';
    }

    await order.save();
    await syncInvoice(order);
    res.status(200).send('OK');
  } catch (error) {
    console.error('PayHere IPN Error:', error);
    res.status(500).send('Server Error');
  }
};

// @desc    KoKo Pay payment notification handler
// @route   POST /api/orders/koko-notify
// @access  Public (called by KoKo)
const kokoNotify = async (req, res) => {
  try {
    const { order_id, status, payment_id, amount } = req.body;
    if (!order_id) return res.status(400).send('Missing order_id');

    const order = await Order.findById(order_id);
    if (!order) return res.status(404).send('Order not found');

    if (status === 'SUCCESS' || status === 'COMPLETED' || status === 'APPROVED') {
      order.paymentStatus = 'completed';
      order.orderStatus = 'confirmed';
      order.paymentMethod = 'koko';
      if (payment_id) order.kokoPaymentId = payment_id;

      if (order.voucherCode) {
        await markVoucherAsUsed(order.userId, order.voucherCode);
      }

      try {
        const customer = await User.findById(order.userId);
        const installment = (order.totalAmount / 3).toFixed(2);
        const targetEmail = order.receiptEmail || customer?.email;
        if (targetEmail && order.sendReceiptEmail !== false) {
          const receipt = paymentReceiptEmail(order, customer?.name || 'Customer');
          await sendEmail(targetEmail, receipt.subject, receipt.html);
          order.receiptEmailSentAt = new Date();
        }
        if (customer?.phone && isValidSLPhone(customer.phone)) {
          await sendSms(
            formatSLPhone(customer.phone),
            `Payment successful via Koko Pay. You will be charged LKR ${installment} for 3 months.`
          );
        }
      } catch (notifyErr) {
        console.error('[KoKo] Post-payment notification failed:', notifyErr.message);
      }
    } else if (status === 'FAILED' || status === 'CANCELLED') {
      order.paymentStatus = 'failed';
    }

    await order.save();
    res.status(200).send('OK');
  } catch (error) {
    console.error('KoKo IPN Error:', error);
    res.status(500).send('Server Error');
  }
};

// @desc    Generate PayHere hash for POS orders
// @route   POST /api/pos/payhere-hash
// @access  Private/Cashier/Admin/Manager
const generatePosPayHereHash = async (req, res, next) => {
  try {
    const { orderId, amount } = req.body;
    if (!orderId || !amount) {
      res.status(400);
      return next(new Error('orderId and amount are required'));
    }
    const merchantId = process.env.PAYHERE_MERCHANT_ID;
    const merchantSecret = process.env.PAYHERE_MERCHANT_SECRET;
    const amountStr = parseFloat(amount).toFixed(2);
    const currency = 'LKR';

    const secretHash = crypto.createHash('md5').update(merchantSecret).digest('hex').toUpperCase();
    const hash = crypto.createHash('md5').update(merchantId + orderId + amountStr + currency + secretHash).digest('hex').toUpperCase();

    res.json({
      merchant_id: merchantId,
      order_id: orderId,
      amount: amountStr,
      currency,
      hash,
      sandbox: process.env.PAYHERE_SANDBOX === 'true',
    });
  } catch (error) { next(error); }
};

// @desc    Get orders for a store owner's store
// @route   GET /api/orders/store
// @access  Private/StoreOwner
const getStoreOrders = async (req, res, next) => {
  try {
    const Store = require('../models/Store');
    const store = await Store.findOne({ managerId: req.user._id });
    if (!store) {
      res.status(404);
      return next(new Error('No store found for this user'));
    }
    const { startDate, endDate, status } = req.query;
    const filter = { storeId: store._id };
    if (status) filter.orderStatus = status;
    if (startDate || endDate) {
      filter.createdAt = {};
      if (startDate) filter.createdAt.$gte = new Date(startDate);
      if (endDate) filter.createdAt.$lte = new Date(endDate);
    }

    const orders = await Order.find(filter)
      .populate('userId', 'name email phone')
      .populate('deliveryGuyId', 'name email phone')
      .sort({ createdAt: -1 });
    res.json(orders);
  } catch (error) {
    next(error);
  }
};

// @desc    Cancel own order (within 1 hour)
// @route   PUT /api/orders/:id/cancel
// @access  Private
const cancelMyOrder = async (req, res, next) => {
  try {
    const order = await Order.findById(req.params.id);
    if (!order) {
      res.status(404);
      return next(new Error('Order not found'));
    }
    if (!order.userId || order.userId.toString() !== req.user._id.toString()) {
      res.status(403);
      return next(new Error('Not authorized'));
    }
    if (order.orderStatus === 'cancelled') {
      res.status(400);
      return next(new Error('Order is already cancelled'));
    }
    if (['shipped', 'out_for_delivery', 'delivered', 'completed'].includes(order.orderStatus)) {
      res.status(400);
      return next(new Error('Cannot cancel order at this stage'));
    }
    // 1-hour cancellation window
    const hoursSinceOrder = (Date.now() - new Date(order.createdAt).getTime()) / (1000 * 60 * 60);
    if (hoursSinceOrder > 1) {
      res.status(400);
      return next(new Error('Cancellation window (1 hour) has expired'));
    }
    order.orderStatus = 'cancelled';
    order.cancelledAt = new Date();
    order.cancellationReason = req.body.reason || 'Cancelled by customer';
    order.statusHistory.push({ status: 'cancelled', changedBy: req.user._id });
    await order.save();
    await syncInvoice(order);
    // Restore stock
    for (const item of order.items || []) {
      if (item?.productId && item?.quantity) {
        await Product.findByIdAndUpdate(item.productId, {
          $inc: { stock: item.quantity },
          ...(item.imei?.length ? { $addToSet: { imei: { $each: item.imei } } } : {}),
        });
      }
    }
    res.json({ message: 'Order cancelled successfully', order });
  } catch (error) {
    next(error);
  }
};

const escapeRegex = (string) => string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// @desc    Public IMEI warranty lookup
// @route   GET /api/orders/warranty-check/:imei
// @access  Public
const checkWarrantyByImei = async (req, res, next) => {
  try {
    const rawImei = String(req.params.imei || '').trim();
    if (!rawImei) {
      return res.json({
        found: false,
        message: 'IMEI or Serial number is required'
      });
    }

    const safeRegex = new RegExp(escapeRegex(rawImei), 'i');

    const order = await Order.findOne({
      $or: [
        { 'items.imei': rawImei },
        { 'items.imei': { $regex: safeRegex } },
        { invoiceNumber: { $regex: safeRegex } },
        { quotationNumber: { $regex: safeRegex } }
      ]
    }).populate('storeId', 'name address phone').populate('userId', 'name email phone');

    if (!order) {
      return res.json({
        found: false,
        message: 'No warranty record found for this IMEI / Serial number'
      });
    }

    const matchedItem = order.items?.find(item => 
      Array.isArray(item.imei) && item.imei.some(i => String(i).toLowerCase() === rawImei.toLowerCase())
    ) || order.items?.[0] || {};

    const purchaseDate = order.createdAt ? new Date(order.createdAt) : new Date();
    const warrantyMonths = matchedItem?.warrantyMonths || 12;
    
    const expiryDate = new Date(purchaseDate);
    expiryDate.setMonth(expiryDate.getMonth() + warrantyMonths);

    const now = new Date();
    const isExpired = now > expiryDate;
    const diffTime = expiryDate.getTime() - now.getTime();
    const daysRemaining = Math.max(0, Math.ceil(diffTime / (1000 * 60 * 60 * 24)));

    res.json({
      found: true,
      imei: rawImei,
      productName: matchedItem?.name || 'Smart Mobile Device',
      invoiceNumber: order.invoiceNumber || order.quotationNumber || `INV-${order._id.toString().slice(-6).toUpperCase()}`,
      purchaseDate,
      warrantyMonths,
      expiryDate,
      isExpired,
      daysRemaining,
      customerName: order.customerName || order.userId?.name || 'Valued Customer',
      storeName: order.storeId?.name || 'Mobixa',
      storePhone: order.storeId?.phone || '+94 11 255 5000',
    });
  } catch (error) {
    console.error('Error in checkWarrantyByImei:', error);
    res.status(500).json({ found: false, message: 'Server error checking warranty' });
  }
};

module.exports = {
  createOrder,
  getMyOrders,
  getOrderById,
  updateOrderStatus,
  generatePayHereHash,
  generatePosPayHereHash,
  requestPaymentOtp,
  verifyPaymentOtp,
  payHereNotify,
  kokoNotify,
  getStoreOrders,
  cancelMyOrder,
  checkWarrantyByImei,
};
