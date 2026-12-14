// Time-series forecasting: several classic models compete on a walk-forward backtest of the
// business's own history and the most accurate one produces the forecast + a confidence range.

const GRID = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9];
const mean = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);

function linearFit(y) {
  const n = y.length;
  if (n < 2) return { slope: 0, intercept: y[0] || 0 };
  let sx = 0, sy = 0, sxy = 0, sxx = 0;
  y.forEach((v, i) => { sx += i; sy += v; sxy += i * v; sxx += i * i; });
  const denom = n * sxx - sx * sx;
  const slope = denom ? (n * sxy - sx * sy) / denom : 0;
  return { slope, intercept: (sy - slope * sx) / n };
}

const linear = (y, h) => {
  const { slope, intercept } = linearFit(y);
  return Array.from({ length: h }, (_, i) => intercept + slope * (y.length + i));
};

// Holt's double exponential smoothing (level + trend), smoothing factors picked by in-sample SSE.
function holt(y, h) {
  let best = null;
  for (const a of GRID) for (const b of GRID) {
    let level = y[0], trend = y[1] - y[0], sse = 0;
    for (let t = 1; t < y.length; t++) {
      const err = y[t] - (level + trend);
      sse += err * err;
      const prev = level;
      level = a * y[t] + (1 - a) * (level + trend);
      trend = b * (level - prev) + (1 - b) * trend;
    }
    if (!best || sse < best.sse) best = { sse, level, trend };
  }
  return Array.from({ length: h }, (_, i) => best.level + best.trend * (i + 1));
}

// Additive Holt-Winters (level + trend + repeating season of length m). Needs 2 full seasons.
function holtWinters(y, h, m) {
  const init = () => {
    const s1 = mean(y.slice(0, m)), s2 = mean(y.slice(m, 2 * m));
    return { level: s1, trend: (s2 - s1) / m, season: y.slice(0, m).map((v) => v - s1) };
  };
  const steps = [0.1, 0.3, 0.5, 0.7, 0.9];
  let best = null;
  for (const a of steps) for (const b of steps) for (const g of steps) {
    let { level, trend, season } = init();
    season = [...season];
    let sse = 0;
    for (let t = m; t < y.length; t++) {
      const s = season[t % m];
      const err = y[t] - (level + trend + s);
      sse += err * err;
      const prev = level;
      level = a * (y[t] - s) + (1 - a) * (level + trend);
      trend = b * (level - prev) + (1 - b) * trend;
      season[t % m] = g * (y[t] - level) + (1 - g) * s;
    }
    if (!best || sse < best.sse) best = { sse, level, trend, season };
  }
  return Array.from({ length: h }, (_, i) => best.level + best.trend * (i + 1) + best.season[(y.length + i) % m]);
}

const movingAverage = (y, h) => Array(h).fill(mean(y.slice(-3)));

function candidates(n, seasonLength) {
  const list = [
    { key: 'linear', name: 'Linear Trend Regression', min: 1, run: linear },
    { key: 'moving_average', name: '3-Period Moving Average', min: 1, run: movingAverage },
    { key: 'holt', name: "Holt's Exponential Smoothing", min: 4, run: holt },
  ];
  if (seasonLength) {
    list.push({ key: 'holt_winters', name: `Holt-Winters Seasonal (${seasonLength}-period cycle)`, min: 2 * seasonLength + 2, run: (y, h) => holtWinters(y, h, seasonLength) });
  }
  return list.filter((c) => n >= c.min);
}

/**
 * @param {number[]} y        history, oldest first
 * @param {number}   horizon  periods to forecast
 * @param {number}   [seasonLength] e.g. 7 for daily data, 12 for monthly
 * @returns {{ values:number[], lower:number[], upper:number[], model:{key,name,accuracy,mae,backtestPoints,compared} }}
 */
function forecastSeries(y, horizon, seasonLength) {
  const n = y.length;
  if (!n) {
    const zeros = Array(horizon).fill(0);
    return { values: zeros, lower: zeros, upper: zeros, model: { key: 'none', name: 'Not enough data', accuracy: null, mae: null, backtestPoints: 0, compared: [] } };
  }

  // Walk-forward backtest: forecast each of the last k points from the data before it.
  const k = Math.min(6, Math.floor(n / 3));
  const scored = candidates(n, seasonLength).map((c) => {
    const errors = [];
    const pctErrors = [];
    for (let t = n - k; t < n; t++) {
      if (t < c.min) continue;
      const pred = Math.max(0, c.run(y.slice(0, t), 1)[0]);
      errors.push(y[t] - pred);
      if (y[t] > 0) pctErrors.push(Math.abs(y[t] - pred) / y[t]);
    }
    const mae = errors.length ? mean(errors.map(Math.abs)) : null;
    return { ...c, errors, mae, mape: pctErrors.length ? mean(pctErrors) : null };
  });

  const tested = scored.filter((c) => c.mae !== null);
  const chosen = tested.length
    ? tested.reduce((a, b) => (b.mae < a.mae ? b : a))
    : scored.find((c) => c.key === 'linear');

  const values = chosen.run(y, horizon).map((v) => Math.max(0, v));
  // 80% range from backtest error spread, widening with distance; falls back to 15% of the level.
  const sigma = chosen.errors.length >= 2
    ? Math.sqrt(mean(chosen.errors.map((e) => e * e)))
    : 0.15 * Math.max(...values, mean(y));
  const band = (i) => 1.28 * sigma * Math.sqrt(i + 1);

  return {
    values,
    lower: values.map((v, i) => Math.max(0, v - band(i))),
    upper: values.map((v, i) => v + band(i)),
    model: {
      key: chosen.key,
      name: chosen.name,
      accuracy: chosen.mape === null ? null : Math.max(0, Math.round((1 - chosen.mape) * 1000) / 10),
      mae: chosen.mae === null ? null : Math.round(chosen.mae),
      backtestPoints: chosen.errors.length,
      compared: scored.map((c) => ({ key: c.key, name: c.name, mae: c.mae === null ? null : Math.round(c.mae) })),
    },
  };
}

module.exports = { forecastSeries, linearFit };
