'use strict';
/**
 * GET /api/stock?symbol=RELIANCE.NS&range=1mo|3mo|6mo|1y
 * Detail view: candles, indicators, pivots, order blocks, liquidity
 * levels and scores with reasons. Delayed data; educational only.
 * Indicators/scores always use a full year of history for stability;
 * `range` only trims the returned candles.
 */
const { UNIVERSE, INDICES } = require('../lib/universe');
const { fetchChart } = require('../lib/yahoo');
const { pivots, supportResistance } = require('../lib/indicators');
const { detectOrderBlocks, liquidityZones } = require('../lib/orderblocks');
const { scoreStock } = require('../lib/scoring');
const { FNO_SYMBOLS } = require('../lib/fno');

const RANGE_SESSIONS = { '1mo': 22, '3mo': 66, '6mo': 132, '1y': Infinity };

function query(req) {
  if (req.query && Object.keys(req.query).length) return req.query;
  try { return Object.fromEntries(new URL(req.url, 'http://localhost').searchParams); }
  catch (_) { return {}; }
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.method && req.method !== 'GET') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }
  const q = query(req);
  const symbol = String(q.symbol || '').toUpperCase();
  const range = RANGE_SESSIONS[q.range] !== undefined ? q.range : '6mo';
  const entry = UNIVERSE.find((s) => s.symbol === symbol)
    || FNO_SYMBOLS.find((s) => s.symbol === symbol)
    || INDICES.find((s) => s.symbol === symbol || s.key === symbol);
  if (!entry) {
    return res.status(400).json({
      ok: false,
      error: 'Unknown symbol. Use a symbol from the dashboard universe (e.g. RELIANCE.NS) or an index (^NSEI, ^BSESN, ^NSEBANK).',
    });
  }

  const data = await fetchChart(entry.symbol, '1y', '1d');
  if (!data) {
    return res.status(502).json({
      ok: false,
      error: `Could not load data for ${entry.symbol} from the delayed public source. Try again shortly.`,
      delayed: true,
      note: 'Delayed public data. Educational screening only, not investment advice.',
    });
  }

  const { meta, candles } = data;
  const scored = scoreStock(candles, meta);
  const s = scored.indicators;
  const prevDay = candles.length > 1 ? candles[candles.length - 2] : null;
  const sessions = RANGE_SESSIONS[range];

  res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=600');
  return res.status(200).json({
    ok: true,
    symbol: entry.symbol,
    name: entry.name,
    sector: entry.sector || 'Index',
    price: s.price,
    changePct: s.changePct,
    asOf: meta.regularMarketTime
      ? new Date(meta.regularMarketTime * 1000).toISOString()
      : new Date().toISOString(),
    delayed: true,
    note: 'Delayed public data. Educational screening only, not investment advice.',
    range,
    stats: {
      dayHigh: s.dayHigh, dayLow: s.dayLow, volume: s.volume,
      week52High: s.week52High, week52Low: s.week52Low, prevClose: s.prevClose,
      open: s.open, gapPct: s.gapPct, volRatio: s.volRatio,
      dist52wHighPct: s.dist52wHighPct, dist52wLowPct: s.dist52wLowPct,
      trend: s.trend,
    },
    candles: sessions === Infinity ? candles : candles.slice(-sessions),
    indicators: {
      rsi: s.rsi, macd: s.macd, ema20: s.ema20, ema50: s.ema50,
      ema200: s.ema200, atr: s.atr,
    },
    pivots: pivots(prevDay),
    supportResistance: supportResistance(candles),
    orderBlocks: detectOrderBlocks(candles),
    liquidity: liquidityZones(candles),
    scores: {
      momentum: scored.momentumScore, swing: scored.swingScore,
      intraday: scored.intradayScore, strength: scored.strengthScore,
      liquidity: scored.liquidityScore,
    },
    reasons: scored.reasons,
  });
};
