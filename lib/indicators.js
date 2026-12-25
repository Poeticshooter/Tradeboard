'use strict';
/** Pure technical-indicator math. Series functions return arrays aligned
 *  with the input, using null where there is not enough history yet. */

const round = (x, d = 2) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d);
const last = (arr) => {
  for (let i = arr.length - 1; i >= 0; i--) if (arr[i] != null) return arr[i];
  return null;
};
const closes = (candles) => candles.map((c) => c.c);

function sma(values, period) {
  const out = new Array(values.length).fill(null);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

function ema(values, period) {
  const out = new Array(values.length).fill(null);
  if (values.length < period) return out;
  const k = 2 / (period + 1);
  let prev = values.slice(0, period).reduce((a, b) => a + b, 0) / period; // SMA seed
  out[period - 1] = prev;
  for (let i = period; i < values.length; i++) {
    prev = values[i] * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

/** Wilder's RSI. */
function rsi(values, period = 14) {
  const out = new Array(values.length).fill(null);
  if (values.length <= period) return out;
  let gain = 0, loss = 0;
  for (let i = 1; i <= period; i++) {
    const d = values[i] - values[i - 1];
    if (d > 0) gain += d; else loss -= d;
  }
  gain /= period; loss /= period;
  out[period] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  for (let i = period + 1; i < values.length; i++) {
    const d = values[i] - values[i - 1];
    gain = (gain * (period - 1) + Math.max(d, 0)) / period;
    loss = (loss * (period - 1) + Math.max(-d, 0)) / period;
    out[i] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  }
  return out;
}

function macd(values, fast = 12, slow = 26, signalPeriod = 9) {
  const emaFast = ema(values, fast);
  const emaSlow = ema(values, slow);
  const macdLine = values.map((_, i) =>
    emaFast[i] != null && emaSlow[i] != null ? emaFast[i] - emaSlow[i] : null);
  // Signal = EMA of the MACD line over its non-null segment.
  const start = macdLine.findIndex((x) => x != null);
  const signal = new Array(values.length).fill(null);
  if (start >= 0) {
    const seg = ema(macdLine.slice(start), signalPeriod);
    seg.forEach((v, i) => { signal[start + i] = v; });
  }
  const hist = values.map((_, i) =>
    macdLine[i] != null && signal[i] != null ? macdLine[i] - signal[i] : null);
  return { macd: macdLine, signal, hist };
}

/** Wilder's ATR over candles [{h,l,c}]. */
function atr(candles, period = 14) {
  const out = new Array(candles.length).fill(null);
  if (candles.length <= period) return out;
  const tr = (i) => Math.max(
    candles[i].h - candles[i].l,
    Math.abs(candles[i].h - candles[i - 1].c),
    Math.abs(candles[i].l - candles[i - 1].c),
  );
  let prev = 0;
  for (let i = 1; i <= period; i++) prev += tr(i);
  prev /= period;
  out[period] = prev;
  for (let i = period + 1; i < candles.length; i++) {
    prev = (prev * (period - 1) + tr(i)) / period;
    out[i] = prev;
  }
  return out;
}

/** Classic floor pivots from the previous session's H/L/C. */
function pivots(prev) {
  if (!prev) return null;
  const { h, l, c } = prev;
  const p = (h + l + c) / 3;
  return {
    p: round(p),
    r1: round(2 * p - l),
    r2: round(p + (h - l)),
    s1: round(2 * p - h),
    s2: round(p - (h - l)),
  };
}

/** Swing highs/lows: a bar whose high/low beats `lookback` bars each side. */
function swingPoints(candles, lookback = 5) {
  const highs = [], lows = [];
  for (let i = lookback; i < candles.length - lookback; i++) {
    let isHigh = true, isLow = true;
    for (let j = i - lookback; j <= i + lookback; j++) {
      if (j === i) continue;
      if (candles[j].h >= candles[i].h) isHigh = false;
      if (candles[j].l <= candles[i].l) isLow = false;
    }
    if (isHigh) highs.push({ t: candles[i].t, price: candles[i].h, index: i });
    if (isLow) lows.push({ t: candles[i].t, price: candles[i].l, index: i });
  }
  return { highs, lows };
}

/**
 * Nearest support/resistance from swing points relative to last price.
 * Returns up to 3 each side, nearest first: [{price, t, distancePct}].
 */
function supportResistance(candles, lookback = 5) {
  if (!candles.length) return { supports: [], resistances: [] };
  const price = candles[candles.length - 1].c;
  const { highs, lows } = swingPoints(candles, lookback);
  const shape = (pts) => pts
    .map((pt) => ({ price: round(pt.price), t: pt.t, distancePct: round(((pt.price - price) / price) * 100) }))
    .sort((a, b) => Math.abs(a.distancePct) - Math.abs(b.distancePct))
    .slice(0, 3);
  return {
    supports: shape(lows.filter((pt) => pt.price < price)),
    resistances: shape(highs.filter((pt) => pt.price > price)),
  };
}

module.exports = {
  sma, ema, rsi, macd, atr, pivots, swingPoints, supportResistance,
  closes, last, round,
};
