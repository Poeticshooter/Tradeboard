'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { sma, ema, rsi, macd, atr, pivots, last } = require('../lib/indicators');
const { parseCandles } = require('../lib/yahoo');
const { detectOrderBlocks, liquidityZones } = require('../lib/orderblocks');
const { scoreStock } = require('../lib/scoring');
const { UNIVERSE, INDICES } = require('../lib/universe');

/** Deterministic candle builder: closes -> OHLCV around the close. */
function makeCandles(closes, { vol = 100000, spread = 0.5 } = {}) {
  return closes.map((c, i) => {
    const o = i === 0 ? c : closes[i - 1];
    return {
      t: 1700000000 + i * 86400, o,
      h: Math.max(o, c) + spread, l: Math.min(o, c) - spread,
      c, v: typeof vol === 'function' ? vol(i) : vol,
    };
  });
}
const rising = (n, start = 100, step = 1) =>
  Array.from({ length: n }, (_, i) => start + i * step);

test('universe is ~80-110 unique .NS symbols plus 5 indices', () => {
  assert.ok(UNIVERSE.length >= 75 && UNIVERSE.length <= 110, `got ${UNIVERSE.length}`);
  assert.equal(new Set(UNIVERSE.map((s) => s.symbol)).size, UNIVERSE.length);
  assert.ok(UNIVERSE.every((s) => s.symbol.endsWith('.NS') && s.name && s.sector));
  assert.deepEqual(INDICES.map((i) => i.symbol), ['^NSEI', '^BSESN', '^NSEBANK', 'NIFTY_FIN_SERVICE.NS', '^NSMIDCP']);
});

test('sma and ema on a linear series', () => {
  const values = rising(30); // 100..129
  assert.equal(last(sma(values, 10)), 124.5); // mean of 120..129
  const e = ema(values, 10);
  assert.equal(e[8], null);
  assert.ok(Math.abs(last(e) - 124.5) < 0.6 && last(e) < 129,
    'EMA10 lags a linear series by ~(period-1)/2 bars');
  assert.equal(last(ema([5, 5, 5, 5], 3)), 5);
});

test('rsi: 100 on monotonic rise, 0 on monotonic fall, ~50 flat-ish', () => {
  assert.equal(last(rsi(rising(40), 14)), 100);
  assert.equal(last(rsi(rising(40).reverse(), 14)), 0);
  const zigzag = Array.from({ length: 60 }, (_, i) => 100 + (i % 2 ? 1 : -1));
  const r = last(rsi(zigzag, 14));
  assert.ok(r > 35 && r < 65, `zigzag RSI ${r}`);
});

test('macd histogram positive in an uptrend, atr positive', () => {
  const closes = rising(80, 100, 1.5);
  const m = macd(closes);
  assert.ok(last(m.macd) > 0 && last(m.hist) != null);
  const a = last(atr(makeCandles(closes), 14));
  assert.ok(a > 0);
});

test('classic pivots math', () => {
  // H=110 L=90 C=100 -> P=100, R1=110, R2=120, S1=90, S2=80
  assert.deepEqual(pivots({ h: 110, l: 90, c: 100 }),
    { p: 100, r1: 110, r2: 120, s1: 90, s2: 80 });
  assert.equal(pivots(null), null);
});

test('parseCandles filters null bars', () => {
  const json = { chart: { result: [{
    timestamp: [1, 2, 3],
    indicators: { quote: [{
      open: [10, null, 12], high: [11, 12, 13],
      low: [9, 10, 11], close: [10.5, 11, null], volume: [100, 200, 300],
    }] },
  }] } };
  const candles = parseCandles(json);
  assert.equal(candles.length, 1);
  assert.deepEqual(candles[0], { t: 1, o: 10, h: 11, l: 9, c: 10.5, v: 100 });
  assert.deepEqual(parseCandles(null), []);
  assert.deepEqual(parseCandles({ chart: { result: null } }), []);
});

test('scores stay within 0-100 with reasons, uptrend beats downtrend', () => {
  const up = scoreStock(makeCandles(rising(260, 100, 0.8), { vol: (i) => 500000 + i * 1000 }), {});
  const down = scoreStock(makeCandles(rising(260, 300, -0.8)), {});
  for (const s of [up, down]) {
    for (const k of ['momentumScore', 'swingScore', 'intradayScore', 'strengthScore', 'liquidityScore']) {
      assert.ok(s[k] >= 0 && s[k] <= 100, `${k}=${s[k]}`);
    }
    assert.ok(s.reasons.momentum.length > 0 && s.reasons.swing.length > 0);
    assert.ok(s.reasons.liquidity.some((r) => /OI|open interest/i.test(r)),
      'liquidity must disclose it is a volume proxy, OI unavailable');
  }
  assert.ok(up.momentumScore > down.momentumScore);
  assert.ok(up.swingScore > down.swingScore);
  assert.equal(up.indicators.trend, 'up');
  assert.equal(down.indicators.trend, 'down');
});

test('scoreStock handles short history neutrally', () => {
  const s = scoreStock(makeCandles(rising(10)), {});
  assert.equal(s.momentumScore, 50);
  assert.match(s.reasons.momentum[0], /Insufficient history/);
});

test('order blocks: demand zone before impulsive up move', () => {
  // 30 quiet bars ~100, one down candle, then a sharp 3-candle rally.
  const closes = [...Array(30).fill(100), 98, 102, 106, 110, 111, 112];
  const candles = makeCandles(closes, { vol: (i) => (i > 30 ? 400000 : 100000) });
  // Force the block candle to be a clear down candle 100 -> 98.
  candles[30] = { ...candles[30], o: 100, c: 98, h: 100.5, l: 97.5 };
  const zones = detectOrderBlocks(candles);
  const demand = zones.find((z) => z.type === 'demand');
  assert.ok(demand, `expected a demand zone, got ${JSON.stringify(zones)}`);
  assert.equal(demand.top, 100);
  assert.equal(demand.bottom, 98);
  assert.equal(demand.mitigated, false);
  assert.ok(demand.strength >= 0 && demand.strength <= 100);
});

test('order blocks: supply zone before impulsive down move, capped at 6', () => {
  const closes = [...Array(30).fill(100), 102, 98, 94, 90, 89, 88];
  const candles = makeCandles(closes, { vol: (i) => (i > 30 ? 400000 : 100000) });
  candles[30] = { ...candles[30], o: 100, c: 102, h: 102.5, l: 99.5 };
  const zones = detectOrderBlocks(candles);
  assert.ok(zones.some((z) => z.type === 'supply'));
  assert.ok(zones.length <= 6);
  assert.deepEqual(detectOrderBlocks(makeCandles(rising(10))), []);
});

test('liquidity zones include previous day high/low', () => {
  const candles = makeCandles(rising(60, 100, 0.3));
  const zones = liquidityZones(candles);
  const prev = candles[candles.length - 2];
  assert.ok(zones.some((z) => z.type === 'prev-day-high' && z.price === Math.round(prev.h * 100) / 100));
  assert.ok(zones.some((z) => z.type === 'prev-day-low'));
  assert.ok(zones.every((z) => z.type && z.price > 0 && z.label));
});

// ---- F&O calculations ----------------------------------------------------
const fno = require('../lib/fno');

test('black-scholes known value, put-call parity, greek signs', () => {
  // S=K=100, T=1y, r=5%, sigma=20% -> call ~10.45, put ~5.57
  const call = fno.blackScholes({ spot: 100, strike: 100, days: 365, iv: 0.2, rate: 0.05, type: 'CE' });
  const put = fno.blackScholes({ spot: 100, strike: 100, days: 365, iv: 0.2, rate: 0.05, type: 'PE' });
  assert.ok(Math.abs(call.price - 10.45) < 0.05, `call ${call.price}`);
  assert.ok(Math.abs(put.price - 5.57) < 0.05, `put ${put.price}`);
  // Parity: C - P = S - K e^-rT
  assert.ok(Math.abs((call.price - put.price) - (100 - 100 * Math.exp(-0.05))) < 1e-6);
  assert.ok(call.delta > 0.5 && call.delta < 0.7);
  assert.ok(put.delta < 0 && put.delta > -0.5);
  assert.ok(call.gamma > 0 && call.vega > 0 && call.theta < 0);
  // Expiry collapses to intrinsic.
  assert.equal(fno.blackScholes({ spot: 110, strike: 100, days: 0, iv: 0.2, type: 'CE' }).price, 10);
  assert.equal(fno.blackScholes({ spot: 110, strike: 100, days: 0, iv: 0.2, type: 'PE' }).price, 0);
});

test('implied vol round-trips black-scholes', () => {
  const price = fno.blackScholes({ spot: 25000, strike: 25200, days: 7, iv: 0.13, type: 'CE' }).price;
  const iv = fno.impliedVol({ spot: 25000, strike: 25200, days: 7, price, type: 'CE' });
  assert.ok(Math.abs(iv - 0.13) < 0.001, `iv ${iv}`);
  assert.equal(fno.impliedVol({ spot: 25000, strike: 24000, days: 7, price: 10, type: 'CE' }), null,
    'premium below intrinsic has no IV');
});

test('max pain and PCR on a supplied chain', () => {
  const chain = [
    { strike: 90, ceOI: 100, peOI: 500, ceVol: 10, peVol: 40 },
    { strike: 100, ceOI: 400, peOI: 400, ceVol: 50, peVol: 50 },
    { strike: 110, ceOI: 500, peOI: 100, ceVol: 40, peVol: 10 },
  ];
  // Payout at 90: puts 400*10+100*20=6000; at 100: 100*10+100*10=2000; at 110: 100*20+400*10=6000
  const mp = fno.maxPain(chain);
  assert.equal(mp.strike, 100);
  assert.equal(mp.totalPayout, 2000);
  const p = fno.pcr(chain);
  assert.equal(p.oi, 1);
  assert.equal(p.volume, 1);
  assert.equal(fno.maxPain([]), null);
});

test('buildup classification matrix', () => {
  assert.equal(fno.classifyBuildup(1.2, 3), 'Long Buildup');
  assert.equal(fno.classifyBuildup(-1.2, 3), 'Short Buildup');
  assert.equal(fno.classifyBuildup(-1.2, -3), 'Long Unwinding');
  assert.equal(fno.classifyBuildup(1.2, -3), 'Short Covering');
  assert.equal(fno.classifyBuildup(0, 3), 'Neutral');
});

test('payoff: long call, bull call spread, straddle breakevens', () => {
  const call = fno.payoff(
    [{ type: 'CE', strike: 100, premium: 5, action: 'BUY' }], [90, 100, 105, 120]);
  assert.deepEqual(call.map((p) => p.pnl), [-5, -5, 0, 15]);

  const spreadLegs = fno.strategyLegs('bull-call-spread',
    { lowerStrike: 100, upperStrike: 110, lowerPremium: 6, upperPremium: 2 });
  const spread = fno.payoff(spreadLegs, { from: 90, to: 120, steps: 31 });
  assert.equal(Math.max(...spread.map((p) => p.pnl)), 6); // width 10 - net debit 4
  assert.equal(Math.min(...spread.map((p) => p.pnl)), -4);
  assert.deepEqual(fno.breakevens(spread), [104]);

  const straddle = fno.payoff(fno.strategyLegs('straddle',
    { strike: 100, callPremium: 4, putPremium: 3 }), { from: 80, to: 120, steps: 41 });
  assert.deepEqual(fno.breakevens(straddle), [93, 107]);

  // Lot size scales pnl to rupees.
  const lot = fno.payoff([{ type: 'CE', strike: 100, premium: 5, action: 'BUY', lotSize: 25 }], [120]);
  assert.equal(lot[0].pnl, 375);
});

test('futures premium, lot sizes, F&O universe size, expiries are Thursdays', () => {
  assert.deepEqual(fno.futuresPremium(25100, 25000),
    { premium: 100, premiumPct: 0.4, basis: 'premium' });
  assert.equal(fno.futuresPremium(24900, 25000).basis, 'discount');
  assert.equal(fno.lotSize('NIFTY'), 25);
  assert.equal(fno.lotSize('RELIANCE.NS'), 250);
  assert.equal(fno.lotSize('NOTREAL.NS'), null);
  assert.ok(fno.FNO_SYMBOLS.length >= 120 && fno.FNO_SYMBOLS.length <= 180,
    `FNO_SYMBOLS=${fno.FNO_SYMBOLS.length}`);
  assert.ok(fno.FNO_SYMBOLS.every((s) => s.symbol.endsWith('.NS')));
  const exp = fno.expiries(new Date('2026-12-26T10:00:00+05:30'));
  for (const d of [...exp.weekly, ...exp.monthly]) {
    assert.equal(new Date(`${d}T12:00:00Z`).getUTCDay(), 4, `${d} should be Thursday`);
  }
});
