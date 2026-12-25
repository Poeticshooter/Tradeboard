'use strict';
/**
 * Yahoo Finance chart endpoint client (delayed public data).
 * Only the v8 chart endpoint is used; the v7 quote endpoint requires auth.
 * Never fabricates data: any failure resolves to null.
 */

const CACHE_TTL_MS = 5 * 60 * 1000;
const TIMEOUT_MS = 10000;
const cache = new Map(); // key -> { at:number, value:{meta,candles} }

/** Parse a Yahoo chart JSON payload into clean candles [{t,o,h,l,c,v}]. */
function parseCandles(json) {
  const result = json && json.chart && Array.isArray(json.chart.result)
    ? json.chart.result[0]
    : null;
  if (!result || !Array.isArray(result.timestamp)) return [];
  const quote = result.indicators && Array.isArray(result.indicators.quote)
    ? result.indicators.quote[0] || {}
    : {};
  const { open = [], high = [], low = [], close = [], volume = [] } = quote;
  const candles = [];
  for (let i = 0; i < result.timestamp.length; i++) {
    const o = open[i], h = high[i], l = low[i], c = close[i];
    // Drop incomplete/null bars (holidays, halted sessions).
    if (![o, h, l, c].every((x) => typeof x === 'number' && Number.isFinite(x))) continue;
    const v = typeof volume[i] === 'number' && Number.isFinite(volume[i]) ? volume[i] : 0;
    candles.push({ t: result.timestamp[i], o, h, l, c, v });
  }
  return candles;
}

/**
 * Fetch chart data for a symbol.
 * @returns {Promise<{meta:object, candles:Array}|null>} null on any failure.
 */
async function fetchChart(symbol, range = '1y', interval = '1d') {
  const key = `${symbol}|${range}|${interval}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.value;

  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}`
    + `?range=${encodeURIComponent(range)}&interval=${encodeURIComponent(interval)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const json = await res.json();
    const result = json && json.chart && Array.isArray(json.chart.result)
      ? json.chart.result[0]
      : null;
    if (!result || !result.meta) return null;
    const candles = parseCandles(json);
    if (candles.length === 0) return null;
    const value = { meta: result.meta, candles };
    cache.set(key, { at: Date.now(), value });
    return value;
  } catch (_) {
    return null; // network error / timeout / bad JSON — caller decides
  } finally {
    clearTimeout(timer);
  }
}

function _clearCache() { cache.clear(); }

module.exports = { fetchChart, parseCandles, _clearCache };
