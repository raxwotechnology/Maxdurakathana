// Single place for the Balance module's business rules. Change rules here, not in the engine.

// Opening cash was removed on purpose (commit 6ea4f7f): every day starts at Rs. 0.
const OPENING_CASH_CENTS = 0;

// Petty-cash "in" = cash withdrawn from the bank into the till. Set false to show it as info only.
const COUNT_PETTY_CASH_IN = true;

// Who may do what (existing roles only; admin always allowed).
const FINALIZE_ROLES = ['admin', 'manager', 'cashier'];
const CORRECT_ROLES = ['admin', 'manager'];
// Cashiers may only finalize the current business day; managers/admins any past day.
const CASHIER_FINALIZE_PAST_DAYS = false;

// bucket -> display + direction. Cash buckets feed Expected Cash.
const BUCKETS = {
  cashSales:        { label: 'Cash Sales',                 dir: 'in'  },
  creditCollections:{ label: 'Credit Collections (cash)',  dir: 'in'  },
  reload:           { label: 'Reload',                     dir: 'in'  },
  cardReload:       { label: 'Card Reload',                dir: 'in'  },
  cashIn:           { label: 'Cash In',                    dir: 'in'  },
  installments:     { label: 'Installment Payments',       dir: 'in'  },
  repairs:          { label: 'Repairs',                    dir: 'in'  },
  pettyCashIn:      { label: 'Petty Cash In',              dir: 'in'  },
  pettyCashOut:     { label: 'Petty Cash & Expenses',      dir: 'out' },
  supplier:         { label: 'Supplier Payments',          dir: 'out' },
  refunds:          { label: 'Cash Refunds',               dir: 'out' },
};

// Ledger (Transaction) categories written by the app. Order matters: first match wins.
// kind: skip = not an entry at all (counted from another source), else classified below.
const LEDGER_RULES = [
  { test: (c) => c === 'Sales' || c === 'Sales (Partial Credit)', kind: 'skip',
    reason: 'POS sales are counted from invoices (the ledger writes each sale twice)' },
  { test: (c) => c === 'Credit Settle' || c === 'Credit Reload Settle', kind: 'skip',
    reason: 'Credit settlements are counted from their collection record' },
  { test: (c) => c.startsWith('Reversal:'), kind: 'reversal' },
  { test: (c) => c.startsWith('Internal Transfer'), kind: 'transfer' },
  { test: (c) => c === 'Credit Reload', kind: 'credit' },
  { test: (c) => c === 'Reload & Bill Payment', bucket: 'reload', type: 'income' },
  { test: (c) => c === 'Hire Purchase Payment', bucket: 'installments', type: 'income' },
  { test: (c) => c === 'Phone Repair', bucket: 'repairs', type: 'income' },
  { test: (c) => c === 'Petty Cash', bucket: 'pettyCashOut', type: 'expense' },
  { test: (c) => c.startsWith('Income:'), bucket: 'cashIn', type: 'income' },
  { test: (c) => c.startsWith('Expense:'), bucket: 'pettyCashOut', type: 'expense' },
  { test: (c) => ['Supplier Payment', 'Stock Purchase Payment', 'Reload Supplier Cost'].includes(c), bucket: 'supplier', type: 'expense' },
  { test: (c) => c === 'Returns & Exchange Refund', bucket: 'refunds', type: 'expense' },
  { test: (c) => c === 'Returns & Exchange', kind: 'unverified',
    reason: 'Exchange remainder is recorded as Cash by the app without a real payment method' },
];

const CREDIT_COLLECTION_CATEGORIES = ['Credit Settle Collection', 'Credit Reload Collection'];
const RELOAD_SUPPLIER_DESC_PREFIX = 'Reload Float / Card Payment';

module.exports = {
  OPENING_CASH_CENTS, COUNT_PETTY_CASH_IN, FINALIZE_ROLES, CORRECT_ROLES, CASHIER_FINALIZE_PAST_DAYS,
  BUCKETS, LEDGER_RULES, CREDIT_COLLECTION_CATEGORIES, RELOAD_SUPPLIER_DESC_PREFIX,
};
