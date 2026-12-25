'use strict';
/**
 * Transparent 0-100 screening scores. Every score ships with human-readable
 * reasons so the UI can show *why*, not just a number. These are simple
 * rule-based heuristics on delayed data for education — not advice, and
 * not a prediction. Liquidity is a volume/turnover proxy only: open
 * interest (OI) is not available from this data source.
 */
const { ema, rsi, macd, atr, closes, last, round } = require('./indicators');

const clamp = (x, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, x));
const score = (x) => Math.round(clamp(x));
const pct = (a, b) => (b ? ((a - b) / b) * 100 : 0);
const fmt = (x, d = 2) => (x == null ? 'n/a' : Number(x).toFixed(d));

function snapshot(candles, meta = {}) {
  const cs = closes(candles);
  const today = candles[candles.length - 1] || {};
  const prev = candles[candles.length - 2] || today;
  // NOTE: meta.chartPreviousClose is relative to the chart range, not the
  // previous session, so prevClose always comes from the candles.
  const price = meta.regularMarketPrice ?? today.c ?? null;
  const prevClose = prev.c ?? null;
  const vols = candles.slice(-21, -1).map((c) => c.v || 0);
  const avgVol20 = vols.length ? vols.reduce((a, b) => a + b, 0) / vols.length : 0;
  const volume = meta.regularMarketVolume ?? today.v ?? 0;
  const ema20 = last(ema(cs, 20));
  const ema50 = last(ema(cs, 50));
  const ema200 = last(ema(cs, 200));
  const m = macd(cs);
  const week52High = meta.fiftyTwoWeekHigh ?? (candles.length ? Math.max(...candles.map((c) => c.h)) : null);
  const week52Low = meta.fiftyTwoWeekLow ?? (candles.length ? Math.min(...candles.map((c) => c.l)) : null);
  const dayHigh = meta.regularMarketDayHigh ?? today.h ?? null;
  const dayLow = meta.regularMarketDayLow ?? today.l ?? null;

  let trend = 'sideways';
  if (price != null && ema20 != null && ema50 != null) {
    if (price > ema50 && ema20 > ema50) trend = 'up';
    else if (price < ema50 && ema20 < ema50) trend = 'down';
  } else if (price != null && ema20 != null) {
    trend = price > ema20 ? 'up' : 'down';
  }

  return {
    price: round(price),
    prevClose: round(prevClose),
    changePct: round(pct(price, prevClose)),
    open: round(today.o),
    gapPct: round(pct(today.o, prevClose)),
    dayHigh: round(dayHigh),
    dayLow: round(dayLow),
    volume,
    avgVol20: Math.round(avgVol20),
    volRatio: avgVol20 > 0 ? round(volume / avgVol20) : null,
    turnoverCr: price != null ? round((price * volume) / 1e7) : null,
    avgTurnoverCr: price != null ? round((price * avgVol20) / 1e7) : null,
    rsi: round(last(rsi(cs, 14)), 1),
    ema20: round(ema20),
    ema50: round(ema50),
    ema200: round(ema200),
    macd: { macd: round(last(m.macd)), signal: round(last(m.signal)), hist: round(last(m.hist)) },
    atr: round(last(atr(candles, 14))),
    trend,
    week52High: round(week52High),
    week52Low: round(week52Low),
    dist52wHighPct: round(pct(price, week52High)),
    dist52wLowPct: round(pct(price, week52Low)),
    rangePosition: dayHigh != null && dayLow != null && dayHigh > dayLow
      ? round((price - dayLow) / (dayHigh - dayLow), 3) : null,
  };
}

function momentumScore(s) {
  let v = 50; const reasons = [];
  const vs = (label, level, pts) => {
    if (s.price == null || level == null) return;
    if (s.price > level) { v += pts; reasons.push(`Price above ${label} (${fmt(level)}) +${pts}`); }
    else { v -= pts; reasons.push(`Price below ${label} (${fmt(level)}) -${pts}`); }
  };
  vs('EMA20', s.ema20, 10); vs('EMA50', s.ema50, 10); vs('EMA200', s.ema200, 8);
  if (s.ema20 != null && s.ema50 != null) {
    if (s.ema20 > s.ema50) { v += 7; reasons.push('EMA20 above EMA50 (short-term trend up) +7'); }
    else { v -= 7; reasons.push('EMA20 below EMA50 (short-term trend down) -7'); }
  }
  if (s.rsi != null) {
    if (s.rsi >= 55 && s.rsi <= 70) { v += 10; reasons.push(`RSI ${fmt(s.rsi, 1)} in strong zone (55-70) +10`); }
    else if (s.rsi > 70) { v -= 6; reasons.push(`RSI ${fmt(s.rsi, 1)} overbought (>70), momentum stretched -6`); }
    else if (s.rsi >= 45) { v += 4; reasons.push(`RSI ${fmt(s.rsi, 1)} neutral-positive (45-55) +4`); }
    else if (s.rsi >= 30) { v -= 4; reasons.push(`RSI ${fmt(s.rsi, 1)} weak (30-45) -4`); }
    else { v -= 10; reasons.push(`RSI ${fmt(s.rsi, 1)} oversold/weak (<30) -10`); }
  }
  if (s.changePct != null) {
    const pts = clamp(s.changePct * 3, -15, 15);
    v += pts; reasons.push(`Day change ${fmt(s.changePct)}% ${pts >= 0 ? '+' : ''}${fmt(pts, 0)}`);
  }
  if (s.volRatio != null && s.changePct != null) {
    if (s.volRatio >= 1.5 && s.changePct > 0) { v += 8; reasons.push(`Volume ${fmt(s.volRatio)}x 20d avg on an up day +8`); }
    else if (s.volRatio >= 1.5 && s.changePct < 0) { v -= 8; reasons.push(`Volume ${fmt(s.volRatio)}x 20d avg on a down day -8`); }
    else if (s.volRatio < 0.6) { v -= 3; reasons.push(`Volume only ${fmt(s.volRatio)}x 20d avg (quiet) -3`); }
  }
  return { value: score(v), reasons };
}

function swingScore(s) {
  let v = 50; const reasons = [];
  if (s.trend === 'up') { v += 18; reasons.push('Uptrend: price & EMA20 above EMA50 +18'); }
  else if (s.trend === 'down') { v -= 18; reasons.push('Downtrend: price & EMA20 below EMA50 -18'); }
  else reasons.push('Sideways trend (mixed EMA signals) +0');

  // Pullback entry quality (only meaningful inside an uptrend).
  if (s.trend === 'up' && s.price != null) {
    const d20 = s.ema20 ? pct(s.price, s.ema20) : null;
    const d50 = s.ema50 ? pct(s.price, s.ema50) : null;
    if (d20 != null && d20 >= -2 && d20 <= 2) { v += 14; reasons.push(`Pullback near EMA20 (${fmt(d20)}% away) in uptrend +14`); }
    else if (d50 != null && d50 >= -2 && d50 <= 3) { v += 10; reasons.push(`Pullback near EMA50 (${fmt(d50)}% away) in uptrend +10`); }
    else if (d20 != null && d20 > 8) { v -= 6; reasons.push(`Extended ${fmt(d20)}% above EMA20 (chasing risk) -6`); }
  }
  if (s.dist52wHighPct != null) {
    if (s.dist52wHighPct >= -3) { v += 14; reasons.push(`Near 52-week high (${fmt(s.dist52wHighPct)}% away, breakout zone) +14`); }
    else if (s.dist52wHighPct >= -10) { v += 7; reasons.push(`Within 10% of 52-week high (${fmt(s.dist52wHighPct)}%) +7`); }
    else if (s.dist52wHighPct <= -30) { v -= 6; reasons.push(`${fmt(Math.abs(s.dist52wHighPct))}% below 52-week high (weak structure) -6`); }
  }
  if (s.rsi != null) {
    if (s.rsi >= 40 && s.rsi <= 60) { v += 10; reasons.push(`RSI ${fmt(s.rsi, 1)} reset zone (40-60), room to run +10`); }
    else if (s.rsi > 60 && s.rsi <= 70) { v += 4; reasons.push(`RSI ${fmt(s.rsi, 1)} firm (60-70) +4`); }
    else if (s.rsi > 75) { v -= 8; reasons.push(`RSI ${fmt(s.rsi, 1)} overbought (>75) -8`); }
    else if (s.rsi < 35) { v -= 6; reasons.push(`RSI ${fmt(s.rsi, 1)} weak (<35) -6`); }
  }
  if (s.volRatio != null) {
    if (s.volRatio >= 1.3) { v += 8; reasons.push(`Volume ${fmt(s.volRatio)}x 20d avg (participation) +8`); }
    else if (s.volRatio < 0.7) { v -= 4; reasons.push(`Volume ${fmt(s.volRatio)}x 20d avg (thin) -4`); }
  }
  return { value: score(v), reasons };
}

function intradayScore(s) {
  let v = 50; const reasons = [];
  if (s.gapPct != null) {
    if (s.gapPct >= 0.3 && s.gapPct <= 2) { v += 10; reasons.push(`Gap-up open ${fmt(s.gapPct)}% +10`); }
    else if (s.gapPct > 2) { v += 2; reasons.push(`Large gap-up ${fmt(s.gapPct)}% (extended, fade risk) +2`); }
    else if (s.gapPct <= -0.3) { v -= 10; reasons.push(`Gap-down open ${fmt(s.gapPct)}% -10`); }
    else reasons.push(`Flat open (gap ${fmt(s.gapPct)}%) +0`);
  }
  if (s.rangePosition != null) {
    const rp = Math.round(s.rangePosition * 100);
    if (s.rangePosition >= 0.8) { v += 14; reasons.push(`Trading at ${rp}% of day range (near high) +14`); }
    else if (s.rangePosition >= 0.6) { v += 8; reasons.push(`Trading at ${rp}% of day range +8`); }
    else if (s.rangePosition <= 0.2) { v -= 14; reasons.push(`Trading at ${rp}% of day range (near low) -14`); }
    else if (s.rangePosition <= 0.4) { v -= 8; reasons.push(`Trading at ${rp}% of day range -8`); }
    else reasons.push(`Mid-range at ${rp}% of day range +0`);
  }
  if (s.volRatio != null) {
    if (s.volRatio >= 2) { v += 14; reasons.push(`Volume ${fmt(s.volRatio)}x 20d avg (very active) +14`); }
    else if (s.volRatio >= 1.5) { v += 10; reasons.push(`Volume ${fmt(s.volRatio)}x 20d avg +10`); }
    else if (s.volRatio >= 1) { v += 5; reasons.push(`Volume ${fmt(s.volRatio)}x 20d avg +5`); }
    else if (s.volRatio < 0.5) { v -= 8; reasons.push(`Volume only ${fmt(s.volRatio)}x 20d avg (inactive) -8`); }
  }
  if (s.changePct != null) {
    const pts = clamp(s.changePct * 4, -16, 16);
    v += pts; reasons.push(`Day move ${fmt(s.changePct)}% ${pts >= 0 ? '+' : ''}${fmt(pts, 0)}`);
  }
  if (s.price != null && s.open != null) {
    if (s.price > s.open) { v += 6; reasons.push('Price above open (buyers in control today) +6'); }
    else if (s.price < s.open) { v -= 6; reasons.push('Price below open (sellers in control today) -6'); }
  }
  return { value: score(v), reasons };
}

function liquidityScore(s) {
  const reasons = [];
  const turnover = s.avgTurnoverCr ?? 0;
  // Log scale: ~₹1cr/day -> ~22, ₹100cr -> ~59, ₹1000cr -> ~81.
  let v = 15 + 22 * Math.log10(turnover + 1);
  reasons.push(`Avg daily turnover proxy ~₹${fmt(turnover, 1)} cr (price x 20d avg volume)`);
  if (s.avgVol20 >= 1e6) { v += 6; reasons.push(`Avg volume ${(s.avgVol20 / 1e6).toFixed(1)}M shares/day +6`); }
  else if (s.avgVol20 > 0 && s.avgVol20 < 5e4) { v -= 8; reasons.push(`Avg volume only ${s.avgVol20.toLocaleString('en-IN')} shares/day (thin) -8`); }
  reasons.push('Volume-based proxy only — open interest (OI) unavailable from this data source');
  return { value: score(v), reasons };
}

/**
 * Score one stock from daily candles + Yahoo meta.
 * @returns scores (0-100), per-score reasons, and an indicators snapshot.
 */
function scoreStock(candles, meta = {}) {
  const s = snapshot(candles || [], meta);
  if (!candles || candles.length < 30) {
    const reasons = ['Insufficient history (<30 sessions) — neutral scores'];
    return {
      momentumScore: 50, swingScore: 50, intradayScore: 50,
      strengthScore: 50, liquidityScore: 50,
      reasons: { momentum: reasons, swing: reasons, intraday: reasons, strength: reasons, liquidity: reasons },
      indicators: s,
    };
  }
  const momentum = momentumScore(s);
  const swing = swingScore(s);
  const intraday = intradayScore(s);
  const liquidity = liquidityScore(s);
  const strength = score(
    0.35 * momentum.value + 0.30 * swing.value + 0.20 * intraday.value + 0.15 * liquidity.value,
  );
  return {
    momentumScore: momentum.value,
    swingScore: swing.value,
    intradayScore: intraday.value,
    strengthScore: strength,
    liquidityScore: liquidity.value,
    reasons: {
      momentum: momentum.reasons,
      swing: swing.reasons,
      intraday: intraday.reasons,
      strength: [`Composite: 35% momentum (${momentum.value}) + 30% swing (${swing.value}) + 20% intraday (${intraday.value}) + 15% liquidity (${liquidity.value})`],
      liquidity: liquidity.reasons,
    },
    indicators: s,
  };
}

module.exports = { scoreStock, snapshot };
