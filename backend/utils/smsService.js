const { formatSLPhone, isStrictSLE164Phone } = require('./validators');

const SMSLENZ_BASE_URL = process.env.SMSLENZ_BASE_URL || 'https://www.smslenz.lk/api';
const SMSLENZ_USER_ID = process.env.SMSLENZ_USER_ID;
const SMSLENZ_API_KEY = process.env.SMSLENZ_API_KEY;
const SMSLENZ_SENDER = process.env.SMSLENZ_SENDER || 'ZAGE';

const assertSmsConfig = () => {
  if (!SMSLENZ_USER_ID || !SMSLENZ_API_KEY || !SMSLENZ_SENDER) {
    throw new Error('SMS configuration missing. Set SMSLENZ_USER_ID, SMSLENZ_API_KEY, SMSLENZ_SENDER.');
  }
};

const postSmslenz = async (endpoint, payload) => {
  assertSmsConfig();
  const response = await fetch(`${SMSLENZ_BASE_URL}${endpoint}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  let data = null;
  try {
    data = await response.json();
  } catch (err) {
    data = { raw: await response.text() };
  }

  if (!response.ok) {
    throw new Error(data?.message || 'SMS provider request failed');
  }

  return data;
};

const sendSms = async (phone, message) => {
  const contact = formatSLPhone(phone);
  if (!isStrictSLE164Phone(contact)) {
    throw new Error('Invalid phone number format. Use +947XXXXXXXX.');
  }
  if (!message || message.length > 621) {
    throw new Error('SMS message must be between 1 and 621 characters.');
  }

  const data = await postSmslenz('/send-sms', {
    user_id: SMSLENZ_USER_ID,
    api_key: SMSLENZ_API_KEY,
    sender_id: SMSLENZ_SENDER,
    contact,
    message,
  });

  return { success: true, provider: 'smslenz', data };
};

const sendBulkSms = async (contacts, message) => {
  const normalizedContacts = (contacts || []).map((c) => formatSLPhone(c));
  if (!normalizedContacts.length || normalizedContacts.some((c) => !isStrictSLE164Phone(c))) {
    throw new Error('Bulk SMS requires valid contacts in +947XXXXXXXX format.');
  }

  const data = await postSmslenz('/send-bulk-sms', {
    user_id: SMSLENZ_USER_ID,
    api_key: SMSLENZ_API_KEY,
    sender_id: SMSLENZ_SENDER,
    contacts: normalizedContacts,
    message,
  });

  return { success: true, provider: 'smslenz', data };
};

const applyTemplate = (template, values) => String(template || '').replace(/\{(\w+)\}/g, (_, key) => {
  const value = values[key];
  return value === undefined || value === null ? '' : String(value);
});

const getSmsTemplates = async () => {
  try {
    const Settings = require('../models/Settings');
    const settings = await Settings.findOne().lean();
    return {
      shopName: settings?.shopName || 'Mobixa',
      templates: settings?.smsTemplates || {},
    };
  } catch {
    return { shopName: 'Mobixa', templates: {} };
  }
};

const DEFAULT_OTP_TEMPLATE = '🔐 {shopName} - VERIFICATION CODE\n----------------------------------------\nYour OTP is: {code}\n\nDo not share this code with anyone.\n----------------------------------------\n🏬 Thank you for choosing {shopName}!';
const DEFAULT_PAYMENT_TEMPLATE = '✅ {shopName} - PAYMENT RECEIVED\n----------------------------------------\nThank you for your payment!\n\n📄 Invoice No: {invoiceNo}\n💰 Total Paid: Rs. {total}\n----------------------------------------\n📞 Store Hotline: {shopPhone}\n🏬 Thank you for shopping with us!';
// old short defaults saved in the DB; use the new defaults instead
const LEGACY_OTP_PAYMENT_TEMPLATE = /^\s*(Your \{shopName\} OTP is \{code\}\.|Payment received( for \{invoiceNo\})?\. Total: Rs\. \{total\}\. Thank you - \{shopName\})\s*$/;
const savedOr = (saved, fallback) => (saved && !LEGACY_OTP_PAYMENT_TEMPLATE.test(saved) ? saved : fallback);

const buildOtpMessage = async (otp) => {
  const { shopName, templates } = await getSmsTemplates();
  return applyTemplate(savedOr(templates.otp, DEFAULT_OTP_TEMPLATE), { shopName, code: otp });
};

const buildPaymentMessage = async (amount, values = {}) => {
  const { shopName, templates } = await getSmsTemplates();
  return applyTemplate(savedOr(templates.payment, DEFAULT_PAYMENT_TEMPLATE), {
    shopName,
    total: Number(amount || 0).toFixed(2),
    shopPhone: '0777 215 235',
    invoiceNo: '',
    ...values,
  });
};

const DEFAULT_POS_RECEIPT_TEMPLATE = '🧾 {shopName} - DIGITAL RECEIPT\n----------------------------------------\nHi {customerName}, thank you for your purchase!\n\n📄 Invoice No: {invoiceNo}\n📅 Date: {date}\n\nPURCHASED ITEMS:\n{items}\n{imei}\n\n💰 Total Paid: Rs. {total}\n💳 Payment Method: {paymentMethod}\n\n🔗 View Official Receipt & Warranty:\n{warrantyLink}\n----------------------------------------\n📞 Store Hotline: {shopPhone}\n🏬 Thank you for shopping with us!';

// old short template saved in the DB before the full receipt existed; use the default instead
const LEGACY_POS_RECEIPT_TEMPLATE = /^\s*Thank you for shopping at \{shopName\}\. Invoice \{invoiceNo\},?\s*$/;

const money = (n) => Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtDate = (d) => new Date(d).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });

// Partial / installment payment details for the receipt SMS; null when the bill is paid in full
const buildInstallmentInfo = (order, hp) => {
  const total = Number(order?.totalAmount || 0);
  if (hp && Number(hp.balanceAmount) > 0) {
    const n = hp.numberOfInstallments || 1;
    const per = String(hp.installmentType || 'Monthly').toLowerCase();
    return {
      paid: hp.downPayment, balance: hp.balanceAmount,
      note: `🗓️ HIRE PURCHASE (${hp.hpCode || hp.invoiceNo})\nPaid today (down payment): Rs. ${money(hp.downPayment)}\nBalance: Rs. ${money(hp.balanceAmount)} in ${n} ${per} installment${n > 1 ? 's' : ''} of Rs. ${money(hp.installmentAmount)}${hp.nextDueDate ? `\nFirst installment due: ${fmtDate(hp.nextDueDate)}` : ''}`,
    };
  }
  const kokoRow = (order?.payments || []).find((p) => p.method === 'koko');
  if (kokoRow || order?.paymentMethod === 'koko') {
    const k = order.kokoDetails || {};
    const kokoAmt = Number(kokoRow?.amount ?? total);
    const inst = Number(k.installmentAmount) || Math.ceil(kokoAmt / (k.installmentsCount || 3));
    const paid = total - kokoAmt + inst;
    const next = k.nextPaymentDate || (k.installmentsSchedule || []).find((s) => s.status !== 'paid')?.dueDate;
    return {
      paid, balance: Math.max(0, total - paid),
      note: `🗓️ KOKO INSTALLMENTS\nPaid today: Rs. ${money(paid)}\nBalance: Rs. ${money(total - paid)} in ${(k.installmentsCount || 3) - 1} monthly payments of Rs. ${money(inst)} via Koko${next ? `\nNext payment: ${fmtDate(next)}` : ''}`,
    };
  }
  const balance = Number(order?.creditBalance || 0);
  if (order?.isCredit && balance > 0) {
    return { paid: total - balance, balance, note: `⏳ PARTIAL PAYMENT\nPaid today: Rs. ${money(total - balance)}\nBalance due: Rs. ${money(balance)}` };
  }
  return null;
};

const buildPosReceiptMessage = async (amount, values = {}) => {
  const { shopName, templates } = await getSmsTemplates();
  const { installment, ...rest } = values;
  const template = (!LEGACY_POS_RECEIPT_TEMPLATE.test(templates.posReceipt || '') && templates.posReceipt) || DEFAULT_POS_RECEIPT_TEMPLATE;
  // "Total Paid" would be wrong for a bill still being paid off: show the bill total and append the breakdown
  const adjusted = installment ? `${template.replace(/Total Paid/g, 'Bill Total')}\n\n${installment.note}` : template;
  return applyTemplate(
    adjusted,
    {
      shopName,
      total: Number(amount || 0).toFixed(2),
      shopPhone: '0777 215 235',
      customerName: 'Valued Customer',
      items: '',
      imei: '',
      paymentMethod: 'CASH',
      warrantyLink: '',
      ...rest,
    }
  );
};

module.exports = {
  sendSms,
  sendBulkSms,
  buildOtpMessage,
  buildPaymentMessage,
  buildPosReceiptMessage,
  buildInstallmentInfo,
};
