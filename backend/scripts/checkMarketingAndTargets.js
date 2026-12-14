// Self-check for target tracking + the website analyzer's private-network guard. Run: node scripts/checkMarketingAndTargets.js
const assert = require('assert');
const { buildTargetTracking } = require('../controllers/predictionController');
const { isPublicAddress } = require('../controllers/marketingController');

// Revenue grows 100/month from Jan to Apr; it's 10 May, so April is "previous", May "current".
const row = (key, revenue, expenses = 50, orders = 10) => ({ key, revenue, expenses, orders, profit: revenue - expenses });
const historical = [row('2026-01', 100), row('2026-02', 200), row('2026-03', 300), row('2026-04', 350), row('2026-05', 100)];
const t = buildTargetTracking(historical, new Date(2026, 4, 10));

const prevRevenue = t.previous.metrics.find((m) => m.metric === 'revenue');
assert.strictEqual(t.previous.key, '2026-04');
assert.strictEqual(prevRevenue.target, 400); // trend 100,200,300 -> 400
assert.strictEqual(prevRevenue.actual, 350);
assert.strictEqual(prevRevenue.achieved, false);

const curRevenue = t.current.metrics.find((m) => m.metric === 'revenue');
assert.strictEqual(t.current.daysInMonth, 31);
assert.strictEqual(curRevenue.achieved, curRevenue.actual >= curRevenue.target * (10 / 31)); // paced, not full-month
const curExpenses = t.current.metrics.find((m) => m.metric === 'expenses');
assert.strictEqual(curExpenses.achieved, curExpenses.actual <= curExpenses.target * (10 / 31)); // ceiling
assert.strictEqual(t.next.key, '2026-06');
assert.ok(t.next.targets.revenue > 0);

// Too little history -> no targets rather than made-up ones
assert.strictEqual(buildTargetTracking([row('2026-04', 1)], new Date(2026, 4, 10)).previous.metrics, undefined);

// Screenshot case: only September (full) + 5 days of October -> targets = "match September"
const sepOct = buildTargetTracking([row('2026-09', 2000000, 100000, 40), row('2026-10', 200000, 10000, 4)], new Date(2026, 9, 5));
assert.strictEqual(sepOct.previous.metrics, undefined); // nothing before September
assert.strictEqual(sepOct.current.metrics.find((m) => m.metric === 'revenue').target, 2000000);
assert.strictEqual(sepOct.next.targets.revenue, 2000000);
assert.strictEqual(sepOct.history.length, 0); // September had no target; October not finished

// History: newest first, only months that had a target, each marked achieved or missed
assert.deepStrictEqual(t.history.map((h) => [h.key, h.metrics[0].achieved]), [['2026-04', false], ['2026-03', true], ['2026-02', true]]);

for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.1.1', '172.20.0.1', '169.254.169.254', '0.0.0.0']) assert.strictEqual(isPublicAddress(ip, 4), false, ip);
for (const ip of ['::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1']) assert.strictEqual(isPublicAddress(ip, 6), false, ip);
for (const [ip, f] of [['8.8.8.8', 4], ['142.250.72.14', 4], ['2606:4700::1111', 6]]) assert.strictEqual(isPublicAddress(ip, f), true, ip);

// Forecasting engine: picks the seasonal model when the data has a weekly cycle, and the range brackets the forecast
const { forecastSeries } = require('../utils/forecasting');
const weekly = [];
for (let w = 0; w < 5; w++) for (const v of [50, 60, 55, 70, 120, 200, 180]) weekly.push(v + w * 5);
const f = forecastSeries(weekly, 7, 7);
assert.strictEqual(f.model.key, 'holt_winters');
assert.ok(Math.abs(f.values[5] - 225) < 5, 'Saturday peak continues the trend');
f.values.forEach((v, i) => assert.ok(f.lower[i] <= v && v <= f.upper[i]));
assert.deepStrictEqual(forecastSeries([100, 200, 300], 1).values.map(Math.round), [400]);
assert.strictEqual(forecastSeries([], 2).model.key, 'none');

console.log('ok');
