// Business day = calendar day in the shop's local time (Sri Lanka, UTC+05:30, no DST).
// Override with BUSINESS_TZ_OFFSET_MINUTES if the shop ever moves. Ranges are [start, end).
const OFFSET_MIN = Number.isFinite(Number(process.env.BUSINESS_TZ_OFFSET_MINUTES))
  ? Number(process.env.BUSINESS_TZ_OFFSET_MINUTES)
  : 330;
const MIN_MS = 60000;
const DAY_MS = 86400000;

const isValidDateStr = (s) => {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

const dayRange = (dateStr) => {
  if (!isValidDateStr(dateStr)) throw new Error('Invalid business date');
  const [y, m, d] = dateStr.split('-').map(Number);
  const startMs = Date.UTC(y, m - 1, d) - OFFSET_MIN * MIN_MS;
  return { start: new Date(startMs), end: new Date(startMs + DAY_MS) };
};

const businessDateOf = (date = new Date()) =>
  new Date(new Date(date).getTime() + OFFSET_MIN * MIN_MS).toISOString().slice(0, 10);

module.exports = { OFFSET_MIN, isValidDateStr, dayRange, businessDateOf };
