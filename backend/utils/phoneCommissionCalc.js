/**
 * Phone-sale commission for payroll. A "phone" is a POS order item that carries IMEIs;
 * each unit earns the amount of the highest tier whose minPrice <= its unit price.
 * Same attribution as sales targets: cashierId, sale date, non-failed orders.
 * shortcut: customer returns are not netted off, add if returns after commission become common.
 */
const Order = require('../models/Order');
const Settings = require('../models/Settings');
const { monthRange } = require('./attendanceSalaryCalc');

const commissionForPrice = (price, tiers) =>
  tiers.filter((t) => price >= t.minPrice).reduce((best, t) => Math.max(best, t.amount), 0);

const computeMonthlyPhoneCommission = async (employeeId, month, year) => {
  const settings = await Settings.findOne().select('phoneCommissionTiers').lean();
  const tiers = settings?.phoneCommissionTiers || [];
  if (!tiers.length) return { phoneCommission: 0, phonesSold: 0 };

  const { start, end } = monthRange(year, month);
  const orders = await Order.find({
    isPosOrder: true,
    cashierId: employeeId,
    createdAt: { $gte: start, $lte: end },
    paymentStatus: { $ne: 'failed' },
  }).select('items');

  let phoneCommission = 0;
  let phonesSold = 0;
  for (const order of orders) {
    for (const item of order.items) {
      const units = (item.imei || []).filter(Boolean).length;
      if (!units) continue;
      phonesSold += units;
      phoneCommission += units * commissionForPrice(item.price, tiers);
    }
  }
  return { phoneCommission, phonesSold };
};

module.exports = { computeMonthlyPhoneCommission, commissionForPrice };
