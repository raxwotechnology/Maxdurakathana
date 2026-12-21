const Product = require('../models/Product');
const Order = require('../models/Order');
const User = require('../models/User');
const Store = require('../models/Store');
const PosSession = require('../models/PosSession');
const { isValidSLPhone, formatSLPhone, isValidEmail } = require('../utils/validators');
const { sendSms, buildPosReceiptMessage, buildInstallmentInfo } = require('../utils/smsService');
const { paymentFeeRate, paymentFee } = require('../utils/paymentFees');
const { buildKokoSchedule } = require('../utils/koko');
const { sendEmail, posReceiptEmail } = require('../utils/emailService');
const Quotation = require('../models/Quotation');
const Transaction = require('../models/Transaction');
const { dayRange, businessDateOf } = require('../utils/businessDate');
const HirePurchase = require('../models/HirePurchase');


// Helper: resolve store ID for the current user (cashier, manager, or admin)
const resolveStoreId = async (user) => {
  // Cashier / stockEmployee — use assignedStore
  if (user.assignedStore) return user.assignedStore;

  // Manager — find store they manage, falling back to any active store like
  // cashier/admin below (a manager not yet linked via managerId on a Store
  // doc was otherwise hard-blocked from every POS/EOD action with "No store
  // found for your account").
  if (user.role === 'manager') {
    const store = await Store.findOne({ managerId: user._id });
    if (store) return store._id;
    const fallback = await Store.findOne({ isActive: true });
    return fallback?._id || null;
  }

  // Admin — use first store (they can access any)
  if (user.role === 'admin') {
    const store = await Store.findOne({ isActive: true });
    return store?._id || null;
  }

  // Cashier / stockEmployee / deliveryGuy fallback if assignedStore is not set
  if (['cashier', 'stockEmployee', 'deliveryGuy'].includes(user.role)) {
    const store = await Store.findOne({ isActive: true });
    return store?._id || null;
  }

  return null;
};

const ALLOWED_DENOMS_LKR = [5000, 1000, 500, 100, 50, 20];
const calcDenomsTotal = (lines = []) =>
  (lines || []).reduce((s, l) => s + (Number(l.denom || 0) * Number(l.qty || 0)), 0);

// @desc Get active POS session
// @route GET /api/pos/session/active
// @access Private/Cashier/Manager/Admin
// Shifts start at Rs. 0 by themselves; they only attribute sales to a cashier. Cash reconciliation is the daily Balance module.
const getActiveSession = async (req, res, next) => {
  try {
    const storeId = await resolveStoreId(req.user);
    if (!storeId) { res.status(400); return next(new Error('No store found for your account')); }
    // upsert so two simultaneous requests can't both create a shift for the same cashier
    const session = await PosSession.findOneAndUpdate(
      { storeId, cashierId: req.user._id, status: 'open' },
      { $setOnInsert: { startedAt: new Date(), openingCashAmount: 0, openingDenoms: [] } },
      { upsert: true, new: true });
    if (session.openingCashAmount) { session.openingCashAmount = 0; await session.save(); } // clear a float saved by the old system
    res.json({ ...session.toObject(), fixedOpening: true });
  } catch (error) { next(error); }
};

// @desc Start POS session (opening cash + denominations)
// @route POST /api/pos/session/start
// @access Private/Cashier/Manager/Admin
const startSession = async (req, res, next) => {
  try {
    const storeId = await resolveStoreId(req.user);
    if (!storeId) { res.status(400); return next(new Error('No store found for your account')); }

    const existing = await PosSession.findOne({ storeId, cashierId: req.user._id, status: 'open' });
    if (existing) return res.status(200).json(existing);

    const openingDenoms = [];
    const openingCashAmount = 0;

    const session = await PosSession.create({
      storeId,
      cashierId: req.user._id,
      startedAt: new Date(),
      status: 'open',
      openingCashAmount,
      openingDenoms,
    });

    res.status(201).json(session);
  } catch (error) { next(error); }
};

// @desc Get products for POS
// @route GET /api/pos/products
// @access Private/Cashier/Manager/Admin
const getPosProducts = async (req, res, next) => {
  try {
    const storeId = await resolveStoreId(req.user);
    if (!storeId) {
      res.status(400);
      return next(new Error('No store found for your account'));
    }

    const { search, category } = req.query;
    const filter = {
      storeId,
      status: 'active',
    };

    if (category) {
      filter.categoryId = category;
    }

    let products;
    if (search) {
      const trimmedSearch = search.trim();
      const escaped = trimmedSearch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.$or = [
        { name: { $regex: escaped, $options: 'i' } },
        { barcode: { $regex: `^${escaped}$`, $options: 'i' } },
        { sku: { $regex: `^${escaped}$`, $options: 'i' } },
        { barcode: { $regex: escaped, $options: 'i' } },
        { sku: { $regex: escaped, $options: 'i' } },
        { imei: trimmedSearch },
      ];
      products = await Product.find(filter)
        .select('name price mrp minPrice stock images unit barcode sku variants discount allowKokoPos imei ram storage categoryId')
        .populate('categoryId', 'name')
        .limit(50)
        .lean();
    } else {
      products = await Product.find(filter)
        .select('name price mrp minPrice stock images unit barcode sku variants discount allowKokoPos imei ram storage categoryId')
        .populate('categoryId', 'name')
        .limit(100)
        .lean();
    }

    res.json(products);
  } catch (error) {
    next(error);
  }
};

// @desc Look up a product by barcode or IMEI or SKU
// @route GET /api/pos/products/barcode/:code
// @access Private/Cashier/Manager/Admin
const getProductByBarcode = async (req, res, next) => {
  try {
    const storeId = await resolveStoreId(req.user);
    if (!storeId) {
      res.status(400);
      return next(new Error('No store found for your account'));
    }

    const code = req.params.code.trim();
    const escaped = code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    // 1. Try exact barcode, SKU, or IMEI match (case-insensitive)
    let product = await Product.findOne({
      $or: [
        { barcode: { $regex: `^${escaped}$`, $options: 'i' } },
        { sku: { $regex: `^${escaped}$`, $options: 'i' } },
        { imei: code },
      ],
      storeId,
      status: 'active',
    })
      .select('name price mrp minPrice stock images unit barcode sku variants discount allowKokoPos imei ram storage categoryId')
      .populate('categoryId', 'name')
      .lean();

    // 2. Fallback to substring or name match
    if (!product) {
      product = await Product.findOne({
        $or: [
          { name: { $regex: escaped, $options: 'i' } },
          { barcode: { $regex: escaped, $options: 'i' } },
          { sku: { $regex: escaped, $options: 'i' } },
        ],
        storeId,
        status: 'active',
      })
        .select('name price mrp minPrice stock images unit barcode sku variants discount allowKokoPos imei ram storage categoryId')
        .populate('categoryId', 'name')
        .lean();
    }

    if (!product) {
      res.status(404);
      return next(new Error('Product not found with this barcode or IMEI'));
    }

    const isImeiMatch = Array.isArray(product.imei) && product.imei.some(im => im.toLowerCase() === code.toLowerCase());
    res.json({
      ...product,
      scannedImei: isImeiMatch ? code : undefined,
    });
  } catch (error) {
    next(error);
  }
};

// @desc Create a quotation
// @route POST /api/pos/quotation
// @access Private/Cashier/Manager/Admin
const createQuotation = async (req, res, next) => {
  try {
    const { items, customerName, customerPhone, discount, discountType, notes } = req.body;

    if (!items || items.length === 0) {
      res.status(400);
      return next(new Error('No items for quotation'));
    }

    const storeId = await resolveStoreId(req.user);

    let subtotal = 0;
    const quotItems = [];
    for (const item of items) {
      if (!(Number(item.price) >= 0) || !(Number(item.quantity) > 0)) {
        res.status(400);
        return next(new Error(`Invalid price or quantity for ${product.name}.`));
      }
      const lineTotal = item.price * item.quantity;
      subtotal += lineTotal;
      quotItems.push({
        productId: item.productId,
        name: item.name,
        quantity: item.quantity,
        price: item.price,
        total: lineTotal
      });
    }

    let discountAmt = items.reduce((sum, i) => sum + Math.min(Math.max(Number(i.discountAmount) || 0, 0), i.price * i.quantity), 0);
    if (discountType === 'percentage') {
      discountAmt += (subtotal * discount) / 100;
    } else {
      discountAmt += discount || 0;
    }

    const totalAmount = subtotal - discountAmt;

    // Generate quotation number (QUO-YYYYMMDD-XXXX)
    const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const count = await Quotation.countDocuments({ createdAt: { $gte: new Date().setHours(0, 0, 0, 0) } });
    const quotationNumber = `QUO-${dateStr}-${String(count + 1).padStart(4, '0')}`;

    const quotation = await Quotation.create({
      quotationNumber,
      storeId,
      customerName: customerName || 'Walk-in',
      customerPhone,
      items: quotItems,
      subtotal,
      discount: discountAmt,
      totalAmount,
      validUntil: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000), // Valid for 7 days
      createdBy: req.user._id,
      notes
    });


    res.status(201).json(quotation);
  } catch (error) {
    next(error);
  }
};


// @desc Process POS checkout
// @route POST /api/pos/checkout
// @access Private/Cashier
const posCheckout = async (req, res, next) => {
  try {
    const {
      items,
      paymentMethod,
      tenderedAmount,
      discount,
      discountType,
      couponCode,
      customerName,
      customerPhone,
      customerNic,
      customerAddress,
      sendReceiptEmail = false,
      receiptEmail,
      printReceipt = true,
      isCredit = false,
      amountPaid = 0,
      creditNote = '',
      loyaltyPointsRedeemed,
      loyaltyDiscount,
      accountId,
      chequeDetails,
      hirePurchaseData,
      payments = [], // Split payment rows
      exchangeReturnId, // Return reference
      exchangeCredit = 0, // Return store credit
      taxRate: customTaxRate, // Custom tax rate override
    } = req.body;

    const finalAccountId = (accountId && accountId !== "") ? accountId : undefined;
    const exchangeCreditAmt = Number(exchangeCredit || 0);

    let normalizedCustomerPhone = customerPhone ? formatSLPhone(customerPhone) : undefined;
    if (customerPhone && !isValidSLPhone(customerPhone)) {
      res.status(400);
      return next(new Error('Customer phone must be a valid Sri Lankan mobile number.'));
    }
    if (sendReceiptEmail && receiptEmail && !isValidEmail(receiptEmail)) {
      res.status(400);
      return next(new Error('Please enter a valid email address for receipt delivery.'));
    }

    if (!items || items.length === 0) {
      res.status(400);
      return next(new Error('No items in cart'));
    }

    const storeId = await resolveStoreId(req.user);
    if (!storeId) {
      res.status(400);
      return next(new Error('No store found for your account'));
    }

    const activeSession = await PosSession.findOne({ storeId, cashierId: req.user._id, status: 'open' });
    if (!activeSession) {
      res.status(400);
      return next(new Error('No open POS session. Please start the day (opening cash) before checkout.'));
    }

    const store = await Store.findById(storeId);
    if (!store) {
      res.status(404);
      return next(new Error('Store not found'));
    }

    // Determine if any item is a mobile device and validate stock
    let hasMobiles = false;
    let subtotal = 0;
    let itemDiscountTotal = 0; // per-product discounts set at the POS
    const validatedItems = [];

    for (const item of items) {
      const product = await Product.findById(item.productId).populate('categoryId');
      if (!product) {
        res.status(404);
        return next(new Error(`Product not found: ${item.name || item.productId}`));
      }

      const catName = product.categoryId?.name || '';
      const isMobile = /mobile|phone|tablet|smartphone/i.test(catName) || !!product.ram || !!product.storage || (product.imei && product.imei.length > 0);
      if (isMobile) hasMobiles = true;

      // Validate stock
      if (product.stock < item.quantity) {
        res.status(400);
        return next(new Error(`Insufficient stock for ${product.name}. Available: ${product.stock}`));
      }

      // Validate Koko POS eligibility
      if (paymentMethod === 'koko' && product.allowKokoPos === false) {
        res.status(400);
        return next(new Error(`${product.name} is not eligible for Koko Pay in POS.`));
      }

      // Enforce IMEI list scan if mobile device
      if (isMobile) {
        if (!item.imei || item.imei.length !== item.quantity) {
          res.status(400);
          return next(new Error(`Please scan/select exactly ${item.quantity} IMEI number(s) for ${product.name}.`));
        }
        for (const im of item.imei) {
          if (product.imei && product.imei.length > 0 && !product.imei.includes(im)) {
            res.status(400);
            return next(new Error(`IMEI ${im} is not available in stock for ${product.name}.`));
          }
        }
      }

      // Block an IMEI already sold (or repeated in this cart) unless that sale was cancelled/returned.
      // Runs for any item carrying IMEIs, not only ones detected as mobiles.
      for (const raw of item.imei || []) {
        const im = String(raw).trim();
        const dupInCart = validatedItems.some((v) => v.imei.includes(im)) || item.imei.filter((x) => String(x).trim() === im).length > 1;
        const sold = await Order.exists({
          'items.imei': im,
          orderStatus: { $ne: 'cancelled' },
          returnStatus: { $nin: ['approved', 'resolved'] },
        });
        if (dupInCart || sold) {
          res.status(400);
          return next(new Error(`IMEI ${im} has already been invoiced. Return the previous sale before selling it again.`));
        }
      }

      if (!(Number(item.price) >= 0) || !(Number(item.quantity) > 0)) {
        res.status(400);
        return next(new Error(`Invalid price or quantity for ${product.name}.`));
      }
      const lineTotal = item.price * item.quantity;
      subtotal += lineTotal;
      itemDiscountTotal += Math.min(Math.max(Number(item.discountAmount) || 0, 0), lineTotal);

      validatedItems.push({
        productId: product._id,
        name: product.name,
        image: product.images?.[0] || '',
        barcode: product.barcode || '',
        sku: product.sku || '',
        quantity: item.quantity,
        price: item.price,
        discountAmount: Math.min(Math.max(Number(item.discountAmount) || 0, 0), item.price * item.quantity),
        unitCostAtSale: Number(product.avgCost || product.lastCost || 0),
        imei: item.imei || [],
      });
    }

    // Require Customer details for mobiles, credit sales, or Hire Purchase
    const isHP = paymentMethod === 'hire_purchase';
    if (hasMobiles || isCredit || isHP) {
      if (!customerName || !customerPhone) {
        res.status(400);
        return next(new Error('Customer name and phone number are required for credit sales, mobile device purchases, or Installment/HP sales.'));
      }
    }

    // Calculate manual discount
    let discountAmount = itemDiscountTotal;
    if (discount && discount > 0) {
      if (discountType === 'percentage') {
        discountAmount += (subtotal * discount) / 100;
      } else {
        discountAmount += discount;
      }
    }

    // Apply coupon/voucher discount
    let couponDiscount = 0;
    let appliedCoupon = null;
    if (couponCode) {
      try {
        const Voucher = require('../models/Voucher');
        const voucher = await Voucher.findOne({
          code: couponCode.toUpperCase(),
          isActive: true,
        });
        if (voucher) {
          if (voucher.expiresAt && new Date(voucher.expiresAt) < new Date()) {
            // Expired — skip
          } else if (voucher.usedCount >= voucher.maxUses) {
            // Max uses reached — skip
          } else if (voucher.minOrderAmount && subtotal < voucher.minOrderAmount) {
            // Min order not met — skip
          } else {
            if (voucher.type === 'percentage') {
              couponDiscount = (subtotal * voucher.value) / 100;
              if (voucher.maxDiscountAmount) {
                couponDiscount = Math.min(couponDiscount, voucher.maxDiscountAmount);
              }
            } else {
              couponDiscount = Math.min(voucher.value, subtotal);
            }
            voucher.usedCount = (voucher.usedCount || 0) + 1;
            await voucher.save();
            appliedCoupon = voucher.code;
          }
        }
      } catch (err) { /* ignore */ }
    }

    const totalDiscount = discountAmount + couponDiscount;

    // Minimum Price Safeguard Check
    // Bill-level part (bill discount + coupon) is spread over every item; per-product discount hits only its own line
    const discountRatio = subtotal > 0 ? ((totalDiscount - itemDiscountTotal) / subtotal) : 0;
    for (const item of items) {
      const product = await Product.findById(item.productId).populate('categoryId', 'name');
      const lineDisc = Math.min(Math.max(Number(item.discountAmount) || 0, 0), item.price * item.quantity);
      const effectiveUnitPrice = (item.price - lineDisc / item.quantity) * (1 - discountRatio);
      if (effectiveUnitPrice < (product.minPrice || 0) - 0.005) { // 0.005 = rounding tolerance, so exactly-minimum sales pass
        res.status(400);
        return next(new Error(`Cannot sell for this price. ${product.name} minimum price is LKR ${product.minPrice}. (Meka me ganata denna ba)`));
      }
    }

    // Dynamic tax from settings or custom input override
    const posSettings = await require('../models/Settings').findOne().lean().catch(() => null);
    let taxRate = 0.05; // default 5%
    if (customTaxRate !== undefined) {
      taxRate = Number(customTaxRate) / 100;
    } else if (posSettings?.taxRate !== undefined) {
      taxRate = posSettings.taxRate;
    }

    const taxableAmount = Math.max(0, subtotal - totalDiscount);
    const tax = parseFloat((taxableAmount * taxRate).toFixed(2));

    // Koko / card surcharge on the bill (Settings → Payments), whichever methods the bill is paid with
    const feeMethods = payments.length ? payments.map((p) => p.method) : [paymentMethod || 'cash'];
    const posFeeRate = paymentFeeRate(posSettings, feeMethods);
    const posPaymentFee = paymentFee(taxableAmount + tax, posFeeRate);
    let totalAmount = parseFloat((taxableAmount + tax + posPaymentFee).toFixed(2));

    // Deduct exchange return credit from grand total
    if (exchangeCreditAmt > 0) {
      totalAmount = parseFloat(Math.max(0, totalAmount - exchangeCreditAmt).toFixed(2));
    }

    // Determine payments made
    const actualPayments = payments.length > 0 ? payments : [{
      method: paymentMethod || 'cash',
      amount: isCredit ? Number(amountPaid || 0) : totalAmount,
      accountId: finalAccountId,
      chequeDetails
    }];

    // Only money actually tendered counts as paid: 'credit'/'due'/'hire_purchase' rows are the unpaid
    // remainder, and counting them would wipe out the invoice's balance.
    const totalPaidFromPayments = actualPayments
      .filter((p) => !['credit', 'due', 'hire_purchase'].includes(String(p.method || '').toLowerCase()))
      .reduce((sum, p) => sum + (p.amount || 0), 0);

    // Calculate change given for cash split
    let changeGiven = 0;
    const cashPayment = actualPayments.find(p => p.method === 'cash');
    if (cashPayment && tenderedAmount && tenderedAmount > cashPayment.amount) {
      changeGiven = parseFloat((tenderedAmount - cashPayment.amount).toFixed(2));
    } else if (!payments.length && (paymentMethod || 'cash') === 'cash' && tenderedAmount && tenderedAmount > totalAmount && !isCredit) {
      changeGiven = parseFloat((tenderedAmount - totalAmount).toFixed(2));
    }

    // Generate invoice number
    const today = new Date();
    const dateStr = today.toISOString().slice(0, 10).replace(/-/g, '');
    const todayStart = new Date(today);
    todayStart.setHours(0, 0, 0, 0);
    const todayPosCount = await Order.countDocuments({
      isPosOrder: true,
      createdAt: { $gte: todayStart },
    });
    const invoiceNumber = `INV-${dateStr}-${String(todayPosCount + 1).padStart(4, '0')}`;

    // Credit sale handling
    const isOrderCredit = isCredit || isHP;
    const creditBalance = isOrderCredit ? Math.max(0, totalAmount - (isHP ? (hirePurchaseData?.downPayment || 0) : totalPaidFromPayments)) : 0;

    // Create the POS order
    const order = await Order.create({
      userId: req.user._id,
      storeId,
      items: validatedItems,
      totalAmount,
      tax,
      paymentFee: posPaymentFee,
      paymentFeeRate: posFeeRate,
      deliveryFee: 0,
      paymentMethod: paymentMethod || (actualPayments[0]?.method) || 'cash',
      paymentStatus: isOrderCredit && creditBalance > 0 ? 'pending' : 'completed',
      orderStatus: 'completed',
      isPosOrder: true,
      invoiceNumber,
      invoiceCode: (isHP && hirePurchaseData?.manualCode?.trim()) || undefined,
      cashierId: req.user._id,
      posSessionId: activeSession._id,
      tenderedAmount: isOrderCredit ? (isHP ? (hirePurchaseData?.downPayment || 0) : totalPaidFromPayments) : (tenderedAmount || totalAmount),
      changeGiven: isOrderCredit ? 0 : changeGiven,
      customerName: customerName || undefined,
      customerPhone: normalizedCustomerPhone || undefined,
      customerNic: customerNic || undefined,
      customerAddress: customerAddress || undefined,
      couponCode: appliedCoupon || undefined,
      sendReceiptEmail: !!sendReceiptEmail,
      receiptEmail: receiptEmail || undefined,
      printReceipt: !!printReceipt,
      isCredit: !!isOrderCredit,
      amountPaid: isOrderCredit ? (totalAmount - creditBalance) : totalAmount,
      creditBalance,
      creditNote: creditNote || undefined,
      loyaltyPointsRedeemed: loyaltyPointsRedeemed || 0,
      discountAmount: totalDiscount || 0,
      payments: actualPayments,
      // Koko on the bill (alone or as one split row) gets the same 3-payment schedule as web orders
      kokoDetails: actualPayments.some((p) => p.method === 'koko')
        ? buildKokoSchedule(Number(actualPayments.find((p) => p.method === 'koko').amount) || totalAmount, undefined, new Date(), posSettings || {}, posFeeRate)
        : undefined,
      exchangeReturnId: exchangeReturnId || undefined,
      exchangeCredit: exchangeCreditAmt,
    });

    // Deduct stock and remove sold IMEIs
    for (const item of validatedItems) {
      const updateData = {
        $inc: { stock: -item.quantity },
      };
      if (item.imei && item.imei.length > 0) {
        updateData.$pull = { imei: { $in: item.imei } };
      }
      await Product.findByIdAndUpdate(item.productId, updateData);
    }

    // Auto-record Income Transaction for Financial Ledger (Expenses & Income)
    try {
      const { recordTransaction } = require('../services/ledgerService');
      const Account = require('../models/Account');
      const defaultAccount = await Account.findOne({ isDefault: true }).lean() || await Account.findOne().lean();

      const receivedAmt = isOrderCredit 
        ? (isHP ? (hirePurchaseData?.downPayment || 0) : (totalAmount - creditBalance)) 
        : totalAmount;

      if (receivedAmt > 0) {
        const itemNames = validatedItems.map(i => `${i.name} (x${i.quantity})`).join(', ');
        await recordTransaction({
          storeId,
          accountId: defaultAccount?._id || undefined,
          type: 'income',
          category: 'Sales',
          amount: receivedAmt,
          paymentMethod: paymentMethod || (actualPayments[0]?.method) || 'Cash',
          referenceNo: invoiceNumber || order._id.toString().slice(-8).toUpperCase(),
          description: `POS Sale ${invoiceNumber} - ${itemNames.slice(0, 120)}`,
          createdBy: req.user._id,
          date: new Date(),
        });
      }
    } catch (txErr) {
      console.error('[POS] Ledger Income auto-record failed:', txErr.message);
    }

    // Resolve CustomerReturn if exchangeReturnId was applied
    if (exchangeReturnId) {
      const CustomerReturn = require('../models/CustomerReturn');
      const ret = await CustomerReturn.findById(exchangeReturnId);
      if (ret && ret.status !== 'resolved') {
        // 1. Sync returned items back to stock (conditional on condition === 'good')
        for (const it of ret.items) {
          if (it.condition === 'good') {
            await Product.findByIdAndUpdate(it.productId, { $inc: { stock: it.qty } });
          }
        }
        await require('../utils/restoreReturnedImeis')(ret.orderId, ret.items);

        // 2. Record remainder difference as ledger income
        const totalReturnValue = ret.items.reduce((sum, item) => sum + (item.unitPrice * item.qty), 0);
        const remainder = totalReturnValue - exchangeCreditAmt;
        if (remainder > 0) {
          const { recordTransaction } = require('../services/ledgerService');
          const Account = require('../models/Account');
          const defaultAccount = await Account.findOne({ isDefault: true }).lean() || await Account.findOne().lean();

          await recordTransaction({
            storeId,
            accountId: defaultAccount?._id || undefined,
            type: 'income',
            category: 'Returns & Exchange',
            amount: remainder,
            paymentMethod: 'Cash',
            description: `Unpaid remainder from POS return/exchange ${ret.holdBillNo || ret._id.toString().slice(-8)}. Return Value: Rs. ${totalReturnValue.toFixed(2)}, Applied Credit: Rs. ${exchangeCreditAmt.toFixed(2)}`,
            createdBy: req.user._id,
          });
        }

        ret.status = 'resolved';
        ret.resolution = 'exchange';
        await ret.save();
      }
    }

    // Return full order with store info for invoice
    const populatedOrder = await Order.findById(order._id)
      .populate('storeId', 'name address phone email logo')
      .populate('cashierId', 'name')
      .lean();

    populatedOrder.subtotal = subtotal;
    populatedOrder.discountAmount = discountAmount;
    populatedOrder.discountType = discountType || null;
    populatedOrder.discountValue = discount || 0;
    populatedOrder.couponCode = appliedCoupon;
    populatedOrder.couponDiscount = couponDiscount;
    populatedOrder.sendReceiptEmail = !!sendReceiptEmail;
    populatedOrder.receiptEmail = receiptEmail || undefined;
    populatedOrder.printReceipt = !!printReceipt;

    if (sendReceiptEmail) {
      try {
        const cashier = await User.findById(req.user._id).select('name email phone').lean();
        const targetEmail = receiptEmail || cashier?.email;
        if (targetEmail) {
          const template = posReceiptEmail(populatedOrder, {
            name: customerName || 'Walk-in Customer',
            email: targetEmail,
            phone: normalizedCustomerPhone || '',
          });
          const sent = await sendEmail(targetEmail, template.subject, template.html);
          if (sent) {
            await Order.findByIdAndUpdate(order._id, { receiptEmailSentAt: new Date(), receiptEmailError: undefined });
          } else {
            await Order.findByIdAndUpdate(order._id, { receiptEmailError: 'Email service failed to deliver receipt' });
            populatedOrder.receiptEmailError = 'Email service failed to deliver receipt';
          }
        }
      } catch (emailErr) {
        populatedOrder.receiptEmailError = emailErr.message;
      }
    }

    if (paymentMethod === 'hire_purchase') {
      populatedOrder.hirePurchaseData = hirePurchaseData;
    }

    // Record in Transaction Ledger via Ledger Service
    const { recordTransaction } = require('../services/ledgerService');

    for (const p of actualPayments) {
      if (p.amount > 0 && p.method !== 'hire_purchase') {
        await recordTransaction({
          storeId,
          accountId: p.accountId,
          type: 'income',
          category: isOrderCredit ? 'Sales (Partial Credit)' : 'Sales',
          amount: p.amount,
          paymentMethod: p.method,
          chequeDetails: p.chequeDetails,
          referenceNo: invoiceNumber,
          description: `POS Sale - ${invoiceNumber}`,
          createdBy: req.user._id,
        });
      }
    }

    // Hire Purchase Initialization
    if (paymentMethod === 'hire_purchase' && hirePurchaseData) {
      if (!hirePurchaseData.customer?.name || !hirePurchaseData.customer?.phone || !hirePurchaseData.customer?.nic) {
        res.status(400);
        return next(new Error('Customer name, phone, and NIC are required for Hire Purchase agreements.'));
      }
      const hpStartDate = hirePurchaseData.startDate ? new Date(hirePurchaseData.startDate) : new Date();
      const hpNextDueDate = new Date(hpStartDate);
      if (hirePurchaseData.installmentType === 'Weekly') {
        hpNextDueDate.setDate(hpNextDueDate.getDate() + 7);
      } else {
        hpNextDueDate.setMonth(hpNextDueDate.getMonth() + 1);
      }

      const hpCount = await HirePurchase.countDocuments({});
      const hpCode = `HP-${String(hpCount + 1).padStart(4, '0')}`;

      const hpRecord = await HirePurchase.create({
        storeId,
        orderId: order._id,
        invoiceNo: order.invoiceNumber || `HP-INV-${Date.now().toString().slice(-6)}`,
        hpCode,
        manualCode: hirePurchaseData.manualCode,
        provider: String(hirePurchaseData.provider || '').trim(),
        customer: hirePurchaseData.customer,
        totalAmount: totalAmount,
        interestRate: hirePurchaseData.interestRate || 0,
        interestAmount: hirePurchaseData.interestAmount || 0,
        netTotal: hirePurchaseData.netTotal || totalAmount,
        downPayment: hirePurchaseData.downPayment || 0,
        balanceAmount: (hirePurchaseData.netTotal || totalAmount) - (hirePurchaseData.downPayment || 0),
        installmentType: hirePurchaseData.installmentType || 'Monthly',
        numberOfInstallments: hirePurchaseData.numberOfInstallments || 1,
        installmentAmount: hirePurchaseData.installmentAmount || 0,
        totalPaid: hirePurchaseData.downPayment || 0,
        startDate: hpStartDate,
        nextDueDate: hpNextDueDate,
        createdBy: req.user._id,
        notes: hirePurchaseData.notes
      });

      populatedOrder.hirePurchaseData = {
        ...populatedOrder.hirePurchaseData,
        hpCode: hpRecord.hpCode,
        invoiceNo: hpRecord.invoiceNo,
      };
    }

    res.status(201).json(populatedOrder);

  } catch (error) {
    next(error);
  }
};


// @desc Get POS orders (order list / invoice search / shift sales summary). Cash reconciliation lives in the Balance module.
// @route GET /api/pos/orders
// @access Private/Cashier/Manager/Admin
const getPosOrders = async (req, res, next) => {
  try {
    const orderFilter = { isPosOrder: true };
    if (req.query.date || (req.query.all !== 'true' && !req.query.search)) {
      const { start, end } = dayRange(req.query.date || businessDateOf());
      orderFilter.createdAt = { $gte: start, $lt: end };
    }
    if (req.query.search && req.query.search.trim()) {
      const searchRegex = new RegExp(req.query.search.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      orderFilter.$or = [
        { invoiceNumber: searchRegex }, { invoiceCode: searchRegex }, { orderId: searchRegex },
        { 'customer.name': searchRegex }, { 'customer.phone': searchRegex },
        { 'items.imei': searchRegex }, { 'items.serialNumber': searchRegex },
      ];
    }
    if (req.user.role === 'cashier') {
      const cashierStore = req.user.assignedStore || req.user.assignedStoreId || req.user.storeId;
      const roleFilter = [{ cashierId: req.user._id }, cashierStore ? { storeId: cashierStore } : null].filter(Boolean);
      if (orderFilter.$or) { orderFilter.$and = [{ $or: orderFilter.$or }, { $or: roleFilter }]; delete orderFilter.$or; }
      else orderFilter.$or = roleFilter;
    } else if (req.user.role === 'manager') {
      const storeId = await resolveStoreId(req.user);
      if (storeId) orderFilter.storeId = storeId;
    }

    const orders = await Order.find(orderFilter).sort({ createdAt: -1 }).populate('storeId', 'name').lean();

    // Sales by payment method for the shift-summary popup (sales figures only, not cash reconciliation)
    const by = { cash: 0, card: 0, bank: 0, koko: 0, payhere: 0, cheque: 0 };
    orders.forEach((o) => {
      if (String(o.orderStatus || '').toLowerCase() === 'cancelled') return;
      (o.payments || []).forEach((p) => {
        const m = String(p.method || '').toLowerCase();
        const key = m === 'bank_transfer' ? 'bank' : m;
        if (key in by) by[key] += Number(p.amount || 0);
      });
    });
    const live = orders.filter((o) => String(o.orderStatus || '').toLowerCase() !== 'cancelled');
    res.json({
      orders,
      summary: {
        totalSales: Number(live.reduce((s, o) => s + Number(o.totalAmount || 0), 0).toFixed(2)),
        totalOrders: live.length,
        cashSales: by.cash, cardSales: by.card, bankSales: by.bank, kokoSales: by.koko, payhereSales: by.payhere, chequeSales: by.cheque,
      },
    });
  } catch (error) {
    next(error);
  }
};

// @desc Get single POS order (invoice)
// @route GET /api/pos/orders/:id
// @access Private/Cashier
const getPosOrderById = async (req, res, next) => {
  try {
    const order = await Order.findById(req.params.id)
      .populate('storeId', 'name address phone email logo')
      .populate('cashierId', 'name')
      .lean();

    if (!order) {
      res.status(404);
      return next(new Error('Order not found'));
    }

    if (!order.isPosOrder) {
      res.status(400);
      return next(new Error('This is not a POS order'));
    }

    res.json(order);
  } catch (error) {
    next(error);
  }
};

// @desc Get cashier-wise sales report
// @route GET /api/pos/cashier-report
// @access Private/Admin/Manager
const getCashierSalesReport = async (req, res, next) => {
  try {
    const { startDate, endDate } = req.query;
    const filter = { isPosOrder: true, orderStatus: { $ne: 'cancelled' } };

    if (req.user.role === 'manager') {
      const storeId = await resolveStoreId(req.user);
      if (storeId) filter.storeId = storeId;
    }

    if (startDate || endDate) {
      filter.createdAt = {};
      if (startDate) filter.createdAt.$gte = new Date(startDate);
      if (endDate) filter.createdAt.$lte = new Date(endDate);
    } else {
      // Default: last 30 days
      const d = new Date();
      d.setDate(d.getDate() - 30);
      filter.createdAt = { $gte: d };
    }

    const report = await Order.aggregate([
      { $match: filter },
      {
        $group: {
          _id: '$cashierId',
          totalSales: { $sum: '$totalAmount' },
          transactionCount: { $sum: 1 },
          totalItems: { $sum: { $reduce: { input: '$items', initialValue: 0, in: { $add: ['$$value', '$$this.quantity'] } } } },
          avgTransaction: { $avg: '$totalAmount' },
          cashSales: { $sum: { $cond: [{ $eq: ['$paymentMethod', 'cash'] }, '$totalAmount', 0] } },
          cardSales: { $sum: { $cond: [{ $eq: ['$paymentMethod', 'card'] }, '$totalAmount', 0] } },
          lastSale: { $max: '$createdAt' },
        },
      },
      { $sort: { totalSales: -1 } },
    ]);

    // Populate cashier names
    const cashierIds = report.map((r) => r._id).filter(Boolean);
    const cashiers = await User.find({ _id: { $in: cashierIds } }).select('name email role').lean();
    const cashierMap = {};
    cashiers.forEach((c) => { cashierMap[String(c._id)] = c; });

    const enriched = report.map((r) => ({
      cashier: cashierMap[String(r._id)] || { name: 'Unknown', email: '' },
      totalSales: Math.round(r.totalSales * 100) / 100,
      transactionCount: r.transactionCount,
      totalItems: r.totalItems,
      avgTransaction: Math.round(r.avgTransaction * 100) / 100,
      cashSales: Math.round(r.cashSales * 100) / 100,
      cardSales: Math.round(r.cardSales * 100) / 100,
      lastSale: r.lastSale,
    }));

    const totals = {
      totalSales: enriched.reduce((s, r) => s + r.totalSales, 0),
      totalTransactions: enriched.reduce((s, r) => s + r.transactionCount, 0),
      totalItems: enriched.reduce((s, r) => s + r.totalItems, 0),
    };

    res.json({ cashiers: enriched, totals });
  } catch (error) { next(error); }
};

// @desc Get credit orders (unpaid/partial)
// @route GET /api/pos/credit-orders
// @access Private/Cashier/Manager/Admin
const getCreditOrders = async (req, res, next) => {
  try {
    const storeId = await resolveStoreId(req.user);
    const filter = {
      isPosOrder: true,
      $or: [
        { isCredit: true },
        { paymentMethod: 'credit' },
        { creditBalance: { $gt: 0 } }
      ]
    };
    if (storeId) filter.storeId = storeId;

    if (req.query.status === 'pending') {
      filter.creditBalance = { $gt: 0 };
    } else if (req.query.status === 'settled') {
      filter.creditBalance = 0;
    }

    if (req.query.search) {
      const search = req.query.search.trim();
      const cleanPhone = search.replace(/\D/g, '');
      const searchConditions = [
        { invoiceNumber: { $regex: search, $options: 'i' } },
        { customerName: { $regex: search, $options: 'i' } },
        { customerPhone: { $regex: search, $options: 'i' } },
        { customerNic: { $regex: search, $options: 'i' } }
      ];
      if (cleanPhone.length >= 6) {
        searchConditions.push({ customerPhone: { $regex: cleanPhone.slice(-9), $options: 'i' } });
      }

      filter.$and = [
        {
          $or: [
            { isCredit: true },
            { paymentMethod: 'credit' },
            { creditBalance: { $gt: 0 } }
          ]
        },
        { $or: searchConditions }
      ];
      delete filter.$or;
    }

    const orders = await Order.find(filter)
      .sort({ createdAt: -1 })
      .populate('cashierId', 'name')
      .lean();
    res.json(orders);
  } catch (error) { next(error); }
};

// @desc Get customer credit summary by phone number
// @route GET /api/pos/customer-credit/:phone
// @access Private/Cashier/Manager/Admin
const getCustomerCreditSummary = async (req, res, next) => {
  try {
    const rawPhone = (req.params.phone || '').trim();
    if (!rawPhone || rawPhone.length < 5) {
      return res.json({ totalDue: 0, unpaidOrdersCount: 0, orders: [] });
    }

    const cleanPhone = rawPhone.replace(/\D/g, '');
    const phonePattern = cleanPhone.length >= 7 ? cleanPhone.slice(-9) : cleanPhone;

    const orders = await Order.find({
      isPosOrder: true,
      $or: [
        { isCredit: true },
        { paymentMethod: 'credit' },
        { creditBalance: { $gt: 0 } }
      ],
      customerPhone: { $regex: phonePattern, $options: 'i' },
      creditBalance: { $gt: 0 }
    })
      .sort({ createdAt: -1 })
      .populate('cashierId', 'name')
      .lean();

    const totalDue = orders.reduce((sum, o) => {
      const bal = o.creditBalance !== undefined && o.creditBalance !== null
        ? Number(o.creditBalance)
        : Math.max(0, Number(o.totalAmount || 0) - Number(o.amountPaid || 0));
      return sum + bal;
    }, 0);

    const customerName = orders.length > 0 ? (orders[0].customerName || '') : '';

    res.json({
      phone: rawPhone,
      customerName,
      totalDue: Math.max(0, totalDue),
      unpaidOrdersCount: orders.length,
      orders
    });
  } catch (error) {
    next(error);
  }
};

// @desc Look up a returning customer's saved details by phone (for checkout auto-fill)
// @route GET /api/pos/customer-lookup/:phone
// @access Private (cashier, manager, admin)
const getCustomerByPhone = async (req, res, next) => {
  try {
    const rawPhone = (req.params.phone || '').trim();
    const cleanPhone = rawPhone.replace(/\D/g, '');
    if (!cleanPhone || cleanPhone.length < 9) {
      return res.json({ found: false });
    }

    const phonePattern = cleanPhone.slice(-9);
    const order = await Order.findOne({
      customerPhone: { $regex: phonePattern, $options: 'i' }
    })
      .sort({ createdAt: -1 })
      .select('customerName customerPhone customerNic customerAddress')
      .lean();

    if (!order) {
      return res.json({ found: false });
    }

    res.json({
      found: true,
      customerName: order.customerName || '',
      customerPhone: order.customerPhone || '',
      customerNic: order.customerNic || '',
      customerAddress: order.customerAddress || '',
    });
  } catch (error) {
    next(error);
  }
};

// @desc Settle credit order (mark remaining as paid)
// @route PUT /api/pos/credit-orders/:id/settle
// @access Private/Cashier/Manager/Admin
const settleCreditOrder = async (req, res, next) => {
  try {
    const order = await Order.findById(req.params.id);
    if (!order) { res.status(404); return next(new Error('Order not found')); }
    if (!order.isCredit) { res.status(400); return next(new Error('This is not a credit order')); }

    const payAmount = Number(req.body.amount || order.creditBalance);
    if (!(payAmount > 0)) { res.status(400); return next(new Error('Invalid payment amount')); }
    if (!(Number(order.creditBalance) > 0)) { res.status(400); return next(new Error('This invoice has no balance left to settle')); }
    if (payAmount > Number(order.creditBalance) + 0.005) { res.status(400); return next(new Error(`Amount exceeds the outstanding balance (Rs. ${Number(order.creditBalance).toFixed(2)})`)); }

    const paymentMethod = req.body.paymentMethod || 'Cash';
    const accountId = req.body.accountId;

    order.amountPaid = Number(order.amountPaid || 0) + payAmount;
    order.creditBalance = Math.max(0, Number(order.totalAmount) - Number(order.amountPaid));
    if (order.creditBalance <= 0) {
      order.creditBalance = 0;
      order.paymentStatus = 'completed';
      order.creditPaidAt = new Date();
    }
    if (req.body.note) order.creditNote = (order.creditNote || '') + ' | ' + req.body.note;
    await order.save();

    // Record in Transaction Ledger
    try {
      await Transaction.create({
        storeId: order.storeId,
        accountId: accountId || null,
        type: 'income',
        category: 'Credit Settle',
        amount: payAmount,
        paymentMethod: paymentMethod,
        referenceNo: order.invoiceNumber,
        description: `Customer Credit Settle for ${order.customerName || order.customerPhone || 'Customer'} (${order.invoiceNumber})`,
        createdBy: req.user._id,
        date: new Date()
      });
    } catch (txErr) {
      console.error('[Credit Settle] Transaction log notice:', txErr.message);
    }

    // Expense(type: Income) — the "Other Cash In (Ledger)" mechanism that
    // actually flows into cashInOther / Total Day Revenue / the Expected Cash
    // reconciliation. Same pattern as the sibling settleCreditReload feature;
    // without this, a credit sale paid off in cash would show up nowhere and
    // look like an unexplained overage in the drawer at shift close.
    try {
      const Expense = require('../models/Expense');
      const allowedMethods = ['Cash', 'Bank Transfer', 'Card', 'Cheque'];
      await Expense.create({
        storeId: order.storeId,
        type: 'Income',
        category: 'Credit Settle Collection',
        title: `Credit Settled - ${order.customerName || order.customerPhone || order.invoiceNumber}`,
        amount: payAmount,
        paymentMethod: allowedMethods.includes(paymentMethod) ? paymentMethod : 'Cash',
        status: 'Paid',
        date: new Date(),
        notes: `Order ${order.invoiceNumber}`,
        createdBy: req.user._id,
      });
    } catch (expErr) {
      console.error('[Credit Settle] Expense(Income) log notice:', expErr.message);
    }

    res.json(order);
  } catch (error) { next(error); }
};


// @desc Get POS order by invoice number, IMEI, or Barcode
// @route GET /api/pos/orders/invoice/:invoiceNumber
// @access Private/Cashier/Manager/Admin
const getPosOrderByInvoice = async (req, res, next) => {
  try {
    const rawInvoice = req.params.invoiceNumber || '';
    const trimmed = rawInvoice.trim();

    // 1. Try search by Invoice Number (relaxed pattern matching)
    let clean = rawInvoice.toUpperCase().trim().replace(/^[#\s]+/, '').replace(/^INV-?/, '').replace(/\s+/g, '');
    clean = clean.replace(/[\u2010\u2011\u2012\u2013\u2014\u2212]/g, '-');
    clean = clean.replace(/-/g, '');

    let pattern;
    if (/^\d{12}$/.test(clean)) {
      const datePart = clean.slice(0, 8);
      const seqPart = clean.slice(8);
      pattern = `^INV-?${datePart}-?${seqPart}$`;
    } else {
      pattern = `^INV-?${clean}$`;
    }

    let order = await Order.findOne({ invoiceNumber: { $regex: new RegExp(pattern, 'i') } })
      .populate('storeId', 'name address phone email logo')
      .populate('cashierId', 'name')
      .lean();

    let matchedType = 'invoice';
    let matchedProductId = null;
    let matchedImei = null;
    let matchedBarcode = null;

    // 2. If not found by invoice, try searching by IMEI
    if (!order && trimmed.length >= 8) {
      order = await Order.findOne({
        'items.imei': { $regex: new RegExp(trimmed.replace(/[^\w]/g, ''), 'i') }
      })
        .populate('storeId', 'name address phone email logo')
        .populate('cashierId', 'name')
        .sort({ createdAt: -1 })
        .lean();

      if (order) {
        matchedType = 'imei';
        matchedImei = trimmed;
        const matchedItem = (order.items || []).find(it => 
          Array.isArray(it.imei) 
            ? it.imei.some(im => String(im).toLowerCase().includes(trimmed.toLowerCase()))
            : String(it.imei || '').toLowerCase().includes(trimmed.toLowerCase())
        );
        if (matchedItem) matchedProuctId = matchedItem.productId;
      }
    }

    // 3. If still not found, try searching by Barcode or SKU
    if (!order && trimmed.length >= 2) {
      // First check if any order directly contains this barcode / SKU
      order = await Order.findOne({
        $or: [
          { 'items.barcode': { $regex: new RegExp(trimmed, 'i') } },
          { 'items.sku': { $regex: new RegExp(trimmed, 'i') } }
        ]
      })
        .populate('storeId', 'name address phone email logo')
        .populate('cashierId', 'name')
        .sort({ createdAt: -1 })
        .lean();

      if (order) {
        matchedType = 'barcode';
        matchedBarcode = trimmed;
        const matchedItem = (order.items || []).find(it => 
          String(it.barcode || '').toLowerCase() === trimmed.toLowerCase() ||
          String(it.sku || '').toLowerCase() === trimmed.toLowerCase()
        );
        if (matchedItem) matchedProductId = matchedItem.productId;
      } else {
        // Find product by barcode, then get most recent order containing this product
        const product = await Product.findOne({
          $or: [
            { barcode: trimmed },
            { sku: trimmed }
          ]
        }).select('_id barcode sku name').lean();

        if (product) {
          order = aait Order.findOne({ 'items.productId': product._id })
            .populate('storeId', 'name address phone email logo')
            .populate('cashierId', 'name')
            .sort({ createdAt: -1 })
            .lean();

          if (order) {
            matchedType = 'barcode';
            matchedBarcode = trimmed;
            matchedProductId = product._id;
          }
        }
      }
    }

    if (!order) {
      res.status(404);
      return next(new Error('Invoice, IMEI, or Barcode not found in sales history'));
    }

    res.json({
      ...order,
      matchedSearch: {
        type: matchedType,
        query: trimmed,
        matchedProductId,
        matchedImei,
        matchedBarcode
      }
    });
  } catch (error) {
    next(error);
  }
};

// @desc Send receipt via SMS or Email manually
// @route POST /api/pos/orders/:id/send-receipt
// @access Private/Cashier/Manager/Admin
const sendReeipt = async (req, res, next) => {
  try {
    const { type, recipient } = req.body;
    const order = await Order.findById(req.params.id)
      .populate('storeId', 'name address phone email logo')
      .populate('cashierId', 'name')
      .lean();

    if (!order) {
      res.status(404);
      return next(new Error('Order not found'));
    }

    if (type === 'sms') {
      if (!recipient || !isValidSLPhone(recipient)) {
        res.status(400);
        return next(new Error('Valid Sri Lankan phone number (+947XXXXXXXX) is required'));
      }
      const invoiceNo = order.invoiceNumber || order._id.toString().slice(-8).toUpperCase();
      const itemsList = (order.items || [])
        .map((item) => `• ${item.name} (x${item.quantity || 1}) - Rs. ${Number(item.price ?? item.unitPrice ?? 0).toFixed(2)}`)
        .join('\n');
      const imeiList = (order.items || [])
        .filter((item) => Array.isArray(item.imei) && item.imei.length > 0)
        .map((item) => `IMEI (${item.name}): ${item.imei.join(', ')}`)
        .join('\n');
      const baseUrl = (process.env.FRONTEND_URL || 'https://max-mobile.vercel.app').replace(/\/$/, '');
      cost warrantyImei = order.items?.[0]?.imei?.[0] || invoiceNo;
      const message = await buildPosReceiptMessage(order.totalAmount, {
        customerName: order.customerName || 'Valued Customer',
        invoiceNo,
        orderNo: invoiceNo,
        date: new Date(order.createdAt || Date.now()).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' }),
        shopPhone: order.storeId?.phone || '0777 215 235',
        items: itemsList,
        imei: imeiList,
        paymentMethod: (order.paymentMethod || 'cash').replace(/_/g, ' ').toUpperCase(),
        warrantyLink: `${baseUrl}/warranty-check?imei=${encodeURIComponent(warrantyImei)}`,
        installment: buildInstallmentInfo(order, order.paymentMethod === 'hire_purchase' ? await HirePurchase.findOne({ orderId: order._id }).lean() : null),
      });
      await sendSms(formatSLPhone(recipient), message);
      res.json({ success: true, message: 'SMS receipt sent' });
    } else if (type === 'email') {
      if (!recipient || !isValidEmail(recipient)) {
        res.status(400);
        return next(new Error('Valid email address is required'));
      }
      const template = posReceiptEmail(order, {
        name: order.customerName || 'Customer',
        email: recipient,
        phone: order.customerPhone || '',
      });
      await sendEmail(recipient, template.subject, template.html);
      res.json({ success: true, message: 'Email receipt sent' });
    } else {
      res.status(400);
      return next(new Error('Invlid type. Must be sms or email'));
    }
  } catch (error) { next(error); }
};

// @desc IMEIs already invoiced (excluding cancelled/returned sales) — used to hide them from IMEI stock
// @route GET /api/pos/sold-imeis
const getSoldImeis = async (req, res, next) => {
  try {
    const sold = await Order.distinct('items.imei', {
      orderStatus: { $ne: 'cancelled' },
      returnStatus: { $nin: ['approved', 'resolved'] },
    });
    res.json({ success: true, imeis: sold.filter(Boolean) });
  } catch (error) { next(error); }
};

module.exports = {
  getSoldImeis,
  getPosProducts,
  getProductByBarcode,
  posCheckut,
  getPosOrders,
  getPosOrderById,
  getPosOrderByInvoice,
  getActiveSession,
  startSession,
  getCashierSalesReport,
  getCreditOrders,
  getCustomerCreditSummary,
  getCustomerByPhone,
  settleCreditOrder,
  createQuotation,
  sendReceipt,
};
