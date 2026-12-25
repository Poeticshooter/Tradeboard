'use strict';
/**
 * GET /api/fno?symbol=NIFTY|BANKNIFTY|FINNIFTY|MIDCPNIFTY|RELIANCE.NS
 *   Spot (delayed Yahoo) + lot size + computed expiries + spot levels/scores.
 *   Live futures/OI/option-chain are NOT available from free sources here
 *   (NSE blocks with Akamai 403; Yahoo options need auth) — dataStatus says
 *   so explicitly. No OI/premium/IV number is ever invented.
 * GET /api/fno?calc=bs&spot=&strike=&days=&iv=&type=CE|PE[&rate=]
 *   Black-Scholes estimate + Greeks. iv>1 is read as percent (12 = 12%).
 * GET /api/fno?calc=payoff&legs=[{type,strike,premium,action,qty,lotSize}]
 *   [&from=&to=&steps=]  Expiry payoff points + breakevens.
 * GET /api/fno?calc=iv&spot=&strike=&days=&price=&type=CE
 * GET /api/fno?calc=buildup&priceChangePct=&oiChangePct=
 */
const { UNIVERSE, INDICES } = require('../lib/universe');
const { fetchChart } = require('../lib/yahoo');
const { pivots, supportResistance } = require('../lib/indicators');
const { detectOrderBlocks, liquidityZones } = require('../lib/orderblocks');
const { scoreStock } = require('../lib/scoring');
const fno = require('../lib/fno');

const NOTE = 'Delayed public spot data. Educational screening only, not investment advice.';
const DATA_STATUS = {
  futures: 'unavailable_free_source',
  options: 'unavailable_free_source',
  oi: 'unavailable_free_source',
  message: 'Live F&O OI/option chain needs a licensed/broker data feed. Showing spot + calculated tools only.',
};

function query(req) {
  if (req.query && Object.keys(req.query).length) return req.query;
  try { return Object.fromEntries(new URL(req.url, 'http://localhost').searchParams); }
  catch (_) { return {}; }
}
const num = (v) => (v === undefined || v === '' ? NaN : Number(v));
const round2 = (x) => (x == null ? null : Math.round(x * 100) / 100);

function calcBs(q, res) {
  const spot = num(q.spot), strike = num(q.strike), days = num(q.days);
  let iv = num(q.iv);
  const type = String(q.type || 'CE').toUpperCase();
  const rate = q.rate === undefined ? 0.065 : num(q.rate);
  if (!(spot > 0) || !(strike > 0) || !(days >= 0) || !(iv > 0) || !['CE', 'PE'].includes(type)
      || !(rate >= 0 && rate < 1)) {
    return res.status(400).json({ ok: false, error: 'calc=bs needs spot>0, strike>0, days>=0, iv>0 (decimal or %), type=CE|PE, optional rate decimal.' });
  }
  if (iv > 1) iv /= 100; // 12 -> 12%
  const g = fno.blackScholes({ spot, strike, days, iv, rate, type });
  return res.status(200).json({
    ok: true, calc: 'bs', estimate: true,
    label: 'Black-Scholes model estimate (European, no dividends) — not a traded premium.',
    inputs: { spot, strike, days, iv, rate, type },
    price: round2(g.price),
    greeks: {
      delta: round2(g.delta), gamma: Math.round(g.gamma * 1e6) / 1e6,
      thetaPerDay: round2(g.theta), vegaPerVolPoint: round2(g.vega),
    },
    note: NOTE,
  });
}

function calcIv(q, res) {
  const spot = num(q.spot), strike = num(q.strike), days = num(q.days), price = num(q.price);
  const type = String(q.type || 'CE').toUpperCase();
  if (!(spot > 0) || !(strike > 0) || !(days > 0) || !(price > 0) || !['CE', 'PE'].includes(type)) {
    return res.status(400).json({ ok: false, error: 'calc=iv needs spot>0, strike>0, days>0, price>0 (premium you supply), type=CE|PE.' });
  }
  const iv = fno.impliedVol({ spot, strike, days, price, type });
  if (iv == null) {
    return res.status(400).json({ ok: false, error: 'No implied vol reproduces that premium (below intrinsic value or otherwise unattainable).' });
  }
  return res.status(200).json({
    ok: true, calc: 'iv', estimate: true,
    label: 'Implied vol solved from the premium you supplied — not live market IV.',
    inputs: { spot, strike, days, price, type },
    iv: Math.round(iv * 10000) / 10000, ivPct: round2(iv * 100), note: NOTE,
  });
}

function calcPayoff(q, res) {
  let legs;
  try { legs = JSON.parse(q.legs || ''); } catch (_) { legs = null; }
  const valid = Array.isArray(legs) && legs.length >= 1 && legs.length <= 8 && legs.every((l) =>
    ['CE', 'PE', 'FUT'].includes(String(l.type || '').toUpperCase())
    && num(l.strike) > 0
    && (l.premium === undefined || num(l.premium) >= 0)
    && ['BUY', 'SELL'].includes(String(l.action || 'BUY').toUpperCase()));
  if (!valid) {
    return res.status(400).json({ ok: false, error: 'calc=payoff needs legs=JSON array of {type:CE|PE|FUT, strike>0, premium>=0, action:BUY|SELL, qty?, lotSize?} (max 8 legs). Premiums are yours to supply — none are fetched.' });
  }
  const strikes = legs.map((l) => num(l.strike));
  const mid = strikes.reduce((a, b) => a + b, 0) / strikes.length;
  const from = q.from !== undefined ? num(q.from) : Math.round(mid * 0.85);
  const to = q.to !== undefined ? num(q.to) : Math.round(mid * 1.15);
  const steps = Math.min(Math.max(Math.round(num(q.steps)) || 61, 5), 201);
  if (!(from > 0) || !(to > from)) {
    return res.status(400).json({ ok: false, error: 'Payoff range needs 0 < from < to.' });
  }
  const points = fno.payoff(legs, { from, to, steps });
  return res.status(200).json({
    ok: true, calc: 'payoff', estimate: true,
    label: 'Expiry payoff from the legs/premiums you supplied. Excludes brokerage, STT, slippage and early-exit value.',
    legs, points, breakevens: fno.breakevens(points),
    maxProfitInRange: Math.max(...points.map((p) => p.pnl)),
    maxLossInRange: Math.min(...points.map((p) => p.pnl)),
    note: NOTE,
  });
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.method && req.method !== 'GET') {
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }
  const q = query(req);
  if (q.calc === 'bs') return calcBs(q, res);
  if (q.calc === 'iv') return calcIv(q, res);
  if (q.calc === 'payoff') return calcPayoff(q, res);
  if (q.calc === 'buildup') {
    const p = num(q.priceChangePct), o = num(q.oiChangePct);
    if (!Number.isFinite(p) || !Number.isFinite(o)) {
      return res.status(400).json({ ok: false, error: 'calc=buildup needs numeric priceChangePct and oiChangePct (from your own feed).' });
    }
    return res.status(200).json({ ok: true, calc: 'buildup', classification: fno.classifyBuildup(p, o), note: NOTE });
  }
  if (q.calc) return res.status(400).json({ ok: false, error: 'Unknown calc. Use bs, iv, payoff or buildup.' });

  const raw = String(q.symbol || 'NIFTY').toUpperCase();
  const index = INDICES.find((i) => i.key === raw || i.symbol === raw);
  const stockSymbol = raw.endsWith('.NS') ? raw : `${raw}.NS`;
  const stock = !index && (fno.FNO_SYMBOLS.find((s) => s.symbol === stockSymbol)
    || UNIVERSE.find((s) => s.symbol === stockSymbol));
  if (!index && !stock) {
    return res.status(400).json({
      ok: false,
      error: 'Unknown symbol. Use NIFTY, BANKNIFTY, FINNIFTY, MIDCPNIFTY, SENSEX or an F&O stock like RELIANCE.NS.',
      dataStatus: DATA_STATUS,
    });
  }
  const entry = index || stock;
  const data = await fetchChart(entry.symbol, '1y', '1d');
  if (!data) {
    return res.status(502).json({
      ok: false,
      error: `Spot data for ${raw} unavailable from the delayed public source right now. Nothing shown rather than invented numbers.`,
      dataStatus: DATA_STATUS, delayed: true, note: NOTE,
    });
  }
  const { meta, candles } = data;
  const scored = scoreStock(candles, meta);
  const s = scored.indicators;
  const prevDay = candles.length > 1 ? candles[candles.length - 2] : null;

  res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=600');
  return res.status(200).json({
    ok: true,
    symbol: raw,
    yahooSymbol: entry.symbol,
    name: entry.name,
    sector: entry.sector || 'Index',
    spot: {
      price: s.price, changePct: s.changePct, open: s.open, gapPct: s.gapPct,
      dayHigh: s.dayHigh, dayLow: s.dayLow, volume: s.volume, volRatio: s.volRatio,
      asOf: meta.regularMarketTime
        ? new Date(meta.regularMarketTime * 1000).toISOString()
        : new Date().toISOString(),
    },
    lotSize: fno.lotSize(raw),
    lotSizeNote: fno.LOT_SIZE_NOTE,
    expiries: fno.expiries(),
    dataStatus: DATA_STATUS,
    delayed: true,
    note: NOTE,
    levels: {
      pivots: pivots(prevDay),
      orderBlocks: detectOrderBlocks(candles),
      liquidity: liquidityZones(candles),
      supportResistance: supportResistance(candles),
      ema20: s.ema20, ema50: s.ema50, ema200: s.ema200, rsi: s.rsi, atr: s.atr,
      week52High: s.week52High, week52Low: s.week52Low, trend: s.trend,
    },
    scores: {
      momentum: scored.momentumScore, swing: scored.swingScore,
      intraday: scored.intradayScore, strength: scored.strengthScore,
      liquidity: scored.liquidityScore,
    },
    reasons: scored.reasons,
    spark: candles.slice(-30).map((c) => Math.round(c.c * 100) / 100),
  });
};
