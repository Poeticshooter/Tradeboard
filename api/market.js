'use strict';
/**
 * GET /api/market?tf=day|swing
 * Screens the curated NSE universe on delayed Yahoo Finance data.
 * Educational tool only — not investment advice. If most fetches fail
 * this returns ok:false rather than inventing numbers.
 */
const { UNIVERSE, INDICES } = require('../lib/universe');
const { fetchChart } = require('../lib/yahoo');
const { scoreStock } = require('../lib/scoring');
const fno = require('../lib/fno');

const NOTE = 'Delayed public data. Educational screening only, not investment advice.';

function query(req) {
  if (req.query && Object.keys(req.query).length) return req.query;
  try { return Object.fromEntries(new URL(req.url, 'http://localhost').searchParams); }
  catch (_) { return {}; }
}

function isMarketOpen(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(now);
  const get = (t) => parts.find((p) => p.type === t).value;
  const day = get('weekday');
  if (day === 'Sat' || day === 'Sun') return false;
  const mins = (Number(get('hour')) % 24) * 60 + Number(get('minute'));
  return mins >= 9 * 60 + 15 && mins <= 15 * 60 + 30;
}

/** Run async fn over items with a concurrency cap. */
async function pool(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

function indexRow(entry, data) {
  if (!data) return null;
  const { meta, candles } = data;
  const price = meta.regularMarketPrice ?? candles[candles.length - 1].c;
  const prevClose = candles.length > 1 ? candles[candles.length - 2].c : price;
  return {
    symbol: entry.symbol,
    name: entry.name,
    price: Math.round(price * 100) / 100,
    changePct: prevClose ? Math.round(((price - prevClose) / prevClose) * 10000) / 100 : 0,
  };
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.method && req.method !== 'GET') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }
  const tf = query(req).tf === 'swing' ? 'swing' : 'day';

  const [stockData, indexData] = await Promise.all([
    pool(UNIVERSE, 15, (s) => fetchChart(s.symbol, '1y', '1d')),
    pool(INDICES, 3, (s) => fetchChart(s.symbol, '5d', '1d')),
  ]);

  const loaded = stockData.filter(Boolean).length;
  if (loaded < UNIVERSE.length / 2) {
    return res.status(502).json({
      ok: false,
      error: `Data source unavailable: only ${loaded}/${UNIVERSE.length} symbols loaded. No data shown rather than stale or invented numbers.`,
      delayed: true, note: NOTE,
    });
  }

  let latestTime = 0;
  const stocks = [];
  UNIVERSE.forEach((entry, i) => {
    const data = stockData[i];
    if (!data) return;
    if (data.meta.regularMarketTime) latestTime = Math.max(latestTime, data.meta.regularMarketTime);
    const scored = scoreStock(data.candles, data.meta);
    const s = scored.indicators;
    stocks.push({
      symbol: entry.symbol, name: entry.name, sector: entry.sector,
      price: s.price, changePct: s.changePct, open: s.open, gapPct: s.gapPct,
      dayHigh: s.dayHigh, dayLow: s.dayLow, volume: s.volume, volRatio: s.volRatio,
      rsi: s.rsi, ema20: s.ema20, ema50: s.ema50, ema200: s.ema200,
      trend: s.trend, dist52wHighPct: s.dist52wHighPct, dist52wLowPct: s.dist52wLowPct,
      momentumScore: scored.momentumScore, swingScore: scored.swingScore,
      intradayScore: scored.intradayScore, strengthScore: scored.strengthScore,
      liquidityScore: scored.liquidityScore,
      reasons: [...(tf === 'day' ? scored.reasons.intraday : scored.reasons.swing),
        ...scored.reasons.momentum.slice(0, 2)],
      reasonsByScore: scored.reasons,
      spark: data.candles.slice(-30).map((c) => Math.round(c.c * 100) / 100),
    });
  });

  const byChange = [...stocks].sort((a, b) => b.changePct - a.changePct);
  const tfScore = (s) => (tf === 'day' ? s.intradayScore : s.swingScore);

  const sectorMap = new Map();
  for (const s of stocks) {
    const cur = sectorMap.get(s.sector) || { name: s.sector, sum: 0, count: 0 };
    cur.sum += s.changePct; cur.count += 1;
    sectorMap.set(s.sector, cur);
  }

  res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=600');
  return res.status(200).json({
    ok: true,
    asOf: latestTime ? new Date(latestTime * 1000).toISOString() : new Date().toISOString(),
    marketOpen: isMarketOpen(),
    delayed: true,
    note: NOTE,
    tf,
    universeSize: UNIVERSE.length,
    loaded: stocks.length,
    indices: INDICES.map((e, i) => indexRow(e, indexData[i])).filter(Boolean),
    breadth: {
      adv: stocks.filter((s) => s.changePct > 0).length,
      dec: stocks.filter((s) => s.changePct < 0).length,
      unch: stocks.filter((s) => s.changePct === 0).length,
    },
    sectors: [...sectorMap.values()]
      .map((s) => ({ name: s.name, changePct: Math.round((s.sum / s.count) * 100) / 100, count: s.count }))
      .sort((a, b) => b.changePct - a.changePct),
    gainers: byChange.slice(0, 10),
    losers: byChange.slice(-10).reverse(),
    active: [...stocks].sort((a, b) => b.volume - a.volume).slice(0, 10),
    high52: stocks.filter((s) => s.dist52wHighPct >= -5)
      .sort((a, b) => b.dist52wHighPct - a.dist52wHighPct).slice(0, 15),
    low52: stocks.filter((s) => s.dist52wLowPct <= 5)
      .sort((a, b) => a.dist52wLowPct - b.dist52wLowPct).slice(0, 15),
    bullish: stocks.filter((s) => s.trend === 'up')
      .sort((a, b) => tfScore(b) - tfScore(a)).slice(0, 20),
    bearish: stocks.filter((s) => s.trend === 'down')
      .sort((a, b) => tfScore(a) - tfScore(b)).slice(0, 20),
    fnoBoards: buildFnoBoards(stocks),
    stocks,
  });
};

/**
 * F&O boards ranked from SPOT momentum/volume proxies only. There is no
 * OI, futures or option-chain data behind these ranks — see proxyNote.
 */
function buildFnoBoards(stocks) {
  const fnoSet = new Set(fno.FNO_SYMBOLS.map((s) => s.symbol));
  const eligible = stocks.filter((s) => fnoSet.has(s.symbol));
  const board = (scoreOf) => eligible
    .map((s) => ({
      symbol: s.symbol, name: s.name, sector: s.sector, price: s.price,
      changePct: s.changePct, volRatio: s.volRatio, rsi: s.rsi, trend: s.trend,
      momentumScore: s.momentumScore, swingScore: s.swingScore,
      intradayScore: s.intradayScore, liquidityScore: s.liquidityScore,
      lotSize: fno.lotSize(s.symbol),
      proxyScore: Math.round(scoreOf(s)),
      reasons: s.reasons,
    }))
    .sort((a, b) => b.proxyScore - a.proxyScore)
    .slice(0, 20);
  return {
    proxyNote: 'Ranked by spot momentum/volume proxy only — no open interest (OI), futures or option-chain data is available from free sources. Not a buildup/OI signal.',
    intraday: board((s) => 0.6 * s.intradayScore + 0.4 * s.liquidityScore),
    swing: board((s) => 0.6 * s.swingScore + 0.4 * s.liquidityScore),
  };
}

// Exported for tests / local verification scripts.
module.exports.isMarketOpen = isMarketOpen;
