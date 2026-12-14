const Order = require('../models/Order');
const Store = require('../models/Store');
const Settings = require('../models/Settings');
const { KOKO_ORDER_FILTER, detailsFor, settlementState } = require('../utils/koko');

const storeScope = async (user) => {
  if (user.role !== 'manager') return {};
  const store = await Store.findOne({ managerId: user._id }).select('_id').lean();
  return store ? { storeId: store._id } : { _id: null }; // manager without a store sees nothing
};

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

// @desc    Koko orders: what Koko owes the shop, when, and whether it has arrived
// @route   GET /api/orders/koko
// @access  Private/Admin/Manager
const getKokoOrders = async (req, res, next) => {
  try {
    const now = new Date();
    const [orders, settings] = await Promise.all([
      Order.find({ ...KOKO_ORDER_FILTER, ...(await storeScope(req.user)), orderStatus: { $ne: 'cancelled' } })
        .select('orderNumber invoiceNumber customerName customerPhone totalAmount paymentFeeRate paymentMethod payments kokoDetails isPosOrder createdAt')
        .sort({ createdAt: -1 })
        .lean(),
      Settings.findOne().select('kokoSettlementDays kokoInterestRate').lean(),
    ]);

    const rows = orders.map((o) => {
      const d = detailsFor(o, settings);
      return {
        _id: o._id,
        orderNumber: o.invoiceNumber || o.orderNumber || String(o._id).slice(-8).toUpperCase(),
        source: o.isPosOrder ? 'POS' : 'WEB',
        customerName: o.customerName,
        customerPhone: o.customerPhone,
        orderTotal: o.totalAmount,
        createdAt: o.createdAt,
        transactionId: d.transactionId,
        kokoRef: d.kokoRef,
        settlement: settlementState(d.settlement, now),
      };
    });

    const pick = (status) => rows.filter((r) => r.settlement.status === status);
    const net = (list) => round2(list.reduce((s, r) => s + (r.settlement.netAmount || 0), 0));
    const weekAhead = pick('pending').filter((r) => r.settlement.daysLeft <= 7);
    res.json({
      orders: rows,
      settings: { settlementDays: Number(settings?.kokoSettlementDays ?? 15), kokoChargeRate: Number(settings?.kokoInterestRate || 0) },
      summary: {
        count: rows.length,
        totalSales: round2(rows.reduce((s, r) => s + (r.settlement.grossAmount || 0), 0)),
        totalFees: round2(rows.reduce((s, r) => s + (r.settlement.feeAmount || 0), 0)),
        toReceive: net([...pick('pending'), ...pick('late')]),
        received: round2(pick('settled').reduce((s, r) => s + (r.settlement.receivedAmount ?? r.settlement.netAmount ?? 0), 0)),
        late: pick('late').length,
        lateAmount: net(pick('late')),
        dueThisWeek: weekAhead.length,
        dueThisWeekAmount: net(weekAhead),
        pending: pick('pending').length,
        settled: pick('settled').length,
      },
    });
  } catch (error) { next(error); }
};

// Applies a received / not-received change to one order (stores derived details for older orders)
async function applySettlement(order, settings, { status, receivedAmount, reference, receivedDate }) {
  const details = detailsFor(order.toObject(), settings);
  const settlement = { ...details.settlement };
  if (status === 'pending') {
    Object.assign(settlement, { status: 'pending', settledAt: undefined, receivedAmount: undefined, reference: undefined });
  } else {
    const received = receivedAmount === undefined || receivedAmount === '' ? settlement.netAmount : Number(receivedAmount);
    if (!(received >= 0)) throw Object.assign(new Error('Enter the amount received from Koko'), { status: 400 });
    const when = receivedDate ? new Date(receivedDate) : new Date();
    if (Number.isNaN(when.getTime())) throw Object.assign(new Error('Invalid received date'), { status: 400 });
    Object.assign(settlement, {
      status: 'settled',
      settledAt: when,
      receivedAmount: round2(received),
      reference: String(reference || '').trim().slice(0, 100),
    });
  }
  order.kokoDetails = { ...details, settlement };
  order.markModified('kokoDetails');
  await order.save();
  return settlement;
}

const kokoSettings = () => Settings.findOne().select('kokoSettlementDays').lean();

// @desc    Record that Koko's payment for an order arrived (or undo it)
// @route   PUT /api/orders/:id/koko/settlement   body: { status: 'settled' | 'pending', receivedAmount?, reference?, receivedDate? }
// @access  Private/Admin/Manager
const updateKokoSettlement = async (req, res, next) => {
  try {
    const order = await Order.findOne({ _id: req.params.id, ...KOKO_ORDER_FILTER, ...(await storeScope(req.user)) });
    if (!order) { res.status(404); throw new Error('Koko order not found'); }
    const settlement = await applySettlement(order, await kokoSettings(), req.body);
    res.json({ settlement: settlementState(settlement) });
  } catch (error) {
    if (error.status) res.status(error.status);
    next(error);
  }
};

// @desc    Mark many Koko orders as received in one go (one Koko deposit usually covers several sales)
// @route   PUT /api/orders/koko/settlement/bulk   body: { ids: [...], reference?, receivedDate? }
// @access  Private/Admin/Manager
const bulkKokoSettlement = async (req, res, next) => {
  try {
    const ids = [...new Set((Array.isArray(req.body.ids) ? req.body.ids : []).map(String))];
    if (!ids.length) { res.status(400); throw new Error('Select at least one order'); }
    if (ids.length > 500) { res.status(400); throw new Error('Select up to 500 orders at a time'); }

    const [orders, settings] = await Promise.all([
      Order.find({ _id: { $in: ids }, ...KOKO_ORDER_FILTER, ...(await storeScope(req.user)) }),
      kokoSettings(),
    ]);
    let total = 0;
    let updated = 0;
    for (const order of orders) {
      if (order.kokoDetails?.settlement?.status === 'settled') continue; // never overwrite an earlier receipt
      const s = await applySettlement(order, settings, { status: 'settled', reference: req.body.reference, receivedDate: req.body.receivedDate });
      total += s.receivedAmount;
      updated += 1;
    }
    res.json({ updated, skipped: ids.length - updated, total: round2(total) });
  } catch (error) {
    if (error.status) res.status(error.status);
    next(error);
  }
};

module.exports = { getKokoOrders, updateKokoSettlement, bulkKokoSettlement };
