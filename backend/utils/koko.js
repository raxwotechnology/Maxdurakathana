// Koko "buy now, pay later" — two separate money flows:
//  1. Settlement: Koko pays the SHOP the full amount (minus Koko's merchant fee) within N days (default 15).
//     This is what the shop tracks: is the money in, and is Koko late?
//  2. Installments: the CUSTOMER pays Koko in 3 monthly payments. Koko collects these and carries the
//     risk; the shop only shows the schedule for reference.

const INSTALLMENTS = 3;
const DAY = 24 * 60 * 60 * 1000;
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

// Koko orders: web orders paid with Koko, and POS bills with a Koko payment row
const KOKO_ORDER_FILTER = { $or: [{ paymentMethod: 'koko' }, { 'payments.method': 'koko' }] };

const isKokoOrder = (order) =>
  order?.paymentMethod === 'koko' || (order?.payments || []).some((p) => p.method === 'koko');

// Amount financed by Koko: the Koko row of a split POS bill, else the whole bill
const kokoAmount = (order) => {
  const row = (order?.payments || []).find((p) => p.method === 'koko');
  return Number(row?.amount ?? order?.totalAmount ?? 0);
};

// What Koko owes the shop for this sale, and when. The Koko charge added to the customer's bill is
// what Koko keeps, so the shop receives the price before that charge: 1,650 paid at 10% → 150 to Koko, 1,500 to the shop.
const buildSettlement = (gross, chargeRate, settings, start = new Date()) => {
  const days = Number(settings?.kokoSettlementDays ?? 15);
  const feeRate = Number(chargeRate) || 0;
  const feeAmount = round2((gross * feeRate) / (100 + feeRate)); // the charge inside an amount that already includes it
  return {
    expectedDate: new Date(start.getTime() + days * DAY),
    grossAmount: round2(gross),
    feeRate,
    feeAmount,
    netAmount: round2(gross - feeAmount),
    status: 'pending',
  };
};

const buildKokoSchedule = (amt, kokoDetails, start = new Date(), settings = {}, chargeRate = 0) => {
  const transactionId = kokoDetails?.transactionId || `KOKO-TXN-${Date.now().toString().slice(-6)}${Math.floor(100 + Math.random() * 900)}`;
  const kokoRef = kokoDetails?.kokoRef || `KOKO-REF-${Math.floor(100000 + Math.random() * 900000)}`;
  const instAmt = Math.ceil(amt / INSTALLMENTS);
  const due = (i) => new Date(start.getTime() + i * 30 * DAY);

  return {
    transactionId,
    kokoRef,
    installmentsCount: INSTALLMENTS,
    installmentAmount: instAmt,
    paidInstallments: 1,
    nextPaymentDate: due(1),
    installmentsSchedule: [
      { installmentNo: 1, amount: instAmt, dueDate: due(0), status: 'paid', paidAt: start },
      { installmentNo: 2, amount: instAmt, dueDate: due(1), status: 'pending' },
      { installmentNo: 3, amount: Math.max(0, amt - instAmt * 2), dueDate: due(2), status: 'pending' },
    ],
    settlement: buildSettlement(amt, chargeRate, settings, start),
  };
};

// Stored details, filling in anything older Koko orders were saved without. Amounts always come from the
// order itself (its Koko amount and the charge rate it was sold at); only dates and the received status are stored.
const detailsFor = (order, settings) => {
  const stored = order.kokoDetails || {};
  const derived = buildKokoSchedule(kokoAmount(order), { transactionId: stored.transactionId || `KOKO-${String(order._id).slice(-6).toUpperCase()}`, kokoRef: stored.kokoRef || '—' }, new Date(order.createdAt), settings, order.paymentFeeRate);
  const s = stored.settlement || {};
  return {
    ...derived,
    ...stored,
    installmentsSchedule: stored.installmentsSchedule?.length ? stored.installmentsSchedule : derived.installmentsSchedule,
    settlement: {
      ...derived.settlement,
      expectedDate: s.expectedDate || derived.settlement.expectedDate,
      status: s.status || 'pending',
      settledAt: s.settledAt,
      receivedAmount: s.receivedAmount,
      reference: s.reference,
    },
  };
};

// pending → late once the expected date passes without the money arriving
const settlementState = (s, now = new Date()) => {
  const daysLeft = Math.ceil((new Date(s.expectedDate) - now) / DAY);
  const status = s.status === 'settled' ? 'settled' : daysLeft < 0 ? 'late' : 'pending';
  return { ...s, status, daysLeft };
};

module.exports = {
  INSTALLMENTS, KOKO_ORDER_FILTER, isKokoOrder, kokoAmount,
  buildKokoSchedule, buildSettlement, detailsFor, settlementState,
};
