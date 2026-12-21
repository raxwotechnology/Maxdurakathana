// Pure calculation engine: no database, no clock. Everything is integer cents.
const { BUCKETS, OPENING_CASH_CENTS } = require('./balanceRules');

// entry.impact: 'cash' (moves the drawer) | 'none' (non-cash, shown for info) |
//               'exception' (unverified, NOT counted) | 'suppressed' (duplicate of another record, NOT counted)
const summarize = (entries, openingCents = OPENING_CASH_CENTS) => {
  const lines = {};
  for (const [key, b] of Object.entries(BUCKETS)) lines[key] = { key, label: b.label, dir: b.dir, cents: 0, count: 0 };
  const info = { creditSalesCents: 0, creditSalesCount: 0, nonCash: {} };
  const exceptions = { count: 0, cents: 0 };
  let suppressed = 0;

  for (const e of entries) {
    if (e.impact === 'cash') {
      const l = lines[e.bucket];
      if (!l) throw new Error(`Unknown bucket ${e.bucket}`);
      l.cents += e.amountCents;
      l.count += 1;
    } else if (e.impact === 'none') {
      if (e.bucket === 'creditSales') { info.creditSalesCents += e.amountCents; info.creditSalesCount += 1; }
      else if (e.direction === 'in' && BUCKETS[e.bucket]) info.nonCash[e.method] = (info.nonCash[e.method] || 0) + e.amountCents;
    } else if (e.impact === 'exception') {
      exceptions.count += 1; exceptions.cents += e.amountCents;
    } else if (e.impact === 'suppressed') suppressed += 1;
  }

  const totalInCents = Object.values(lines).filter((l) => l.dir === 'in').reduce((s, l) => s + l.cents, 0);
  const totalOutCents = Object.values(lines).filter((l) => l.dir === 'out').reduce((s, l) => s + l.cents, 0);
  return {
    openingCents,
    lines: Object.values(lines),
    totalInCents,
    totalOutCents,
    expectedCents: openingCents + totalInCents - totalOutCents,
    info,
    exceptions,
    suppressedCount: suppressed,
  };
};

const reconcile = (expectedCents, countedCents) => {
  if (!Number.isInteger(expectedCents) || !Number.isInteger(countedCents) || countedCents < 0) {
    throw new Error('Amounts must be whole cents and counted cash cannot be negative');
  }
  const differenceCents = countedCents - expectedCents;
  return {
    expectedCents,
    countedCents,
    differenceCents,
    overageCents: Math.max(differenceCents, 0),
    shortageCents: Math.max(-differenceCents, 0),
    status: differenceCents === 0 ? 'balanced' : differenceCents > 0 ? 'overage' : 'shortage',
  };
};

module.exports = { summarize, reconcile };
