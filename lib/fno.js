'use strict';
/**
 * F&O calculations — pure math only. This module contains NO market data:
 * live OI / option-chain / futures premium are not available from free
 * sources in this deployment, so nothing here invents them. Chain-based
 * functions (maxPain, pcr) operate only on a chain the caller supplies.
 * Black-Scholes outputs are model estimates, not traded prices.
 */
const { buildFnoSymbols } = require('./universe');

const LOT_SIZE_NOTE = 'Bundled best-effort lot sizes — verify lot size with the exchange, it revises periodically.';

/** Index + major stock lot sizes (best-effort, verify with exchange). */
const LOT_SIZES = {
  NIFTY: 25, BANKNIFTY: 15, FINNIFTY: 25, MIDCPNIFTY: 50, SENSEX: 10,
  RELIANCE: 250, TCS: 175, HDFCBANK: 550, INFY: 400, SBIN: 750,
  ICICIBANK: 700, ITC: 1600, LT: 175, AXISBANK: 625, KOTAKBANK: 400,
  BHARTIARTL: 475, HINDUNILVR: 300, BAJFINANCE: 125, MARUTI: 100,
  'M&M': 350, SUNPHARMA: 350, TITAN: 375, TATASTEEL: 5500, JSWSTEEL: 1350,
  HINDALCO: 1400, ONGC: 3850, NTPC: 3000, POWERGRID: 2700, COALINDIA: 2100,
  ADANIENT: 300, ADANIPORTS: 400, ULTRACEMCO: 100, ASIANPAINT: 250,
  NESTLEIND: 50, WIPRO: 3000, HCLTECH: 700, TECHM: 600, DRREDDY: 125,
  CIPLA: 650, APOLLOHOSP: 125, BAJAJFINSV: 500, 'BAJAJ-AUTO': 125,
  EICHERMOT: 175, HEROMOTOCO: 300, DIVISLAB: 150, GRASIM: 250,
  INDUSINDBK: 450, BANKBARODA: 2925, PNB: 8000, DLF: 1650, VEDL: 2300,
  BPCL: 1800, IOC: 4750, TATAPOWER: 3375, DMART: 250, ETERNAL: 2250,
  PAYTM: 2225, TRENT: 200, INDIGO: 300, IRCTC: 875, IDEA: 70000,
  CANBK: 6750, ADANIGREEN: 600, ADANIPOWER: 1400, NHPC: 6400, IRFC: 6250,
  PFC: 2700, RECLTD: 2000, BEL: 1425, HAL: 150, BHEL: 2625, RVNL: 3125,
  JIOFIN: 2350, POLICYBZR: 975, NYKAA: 1500, SWIGGY: 1500, TMPV: 1400,
  GODREJPROP: 425, OBEROIRLTY: 700, PRESTIGE: 950, LODHA: 450,
  SHRIRAMFIN: 300, CHOLAFIN: 500, MUTHOOTFIN: 375, SBILIFE: 375,
  HDFCLIFE: 1100, BSE: 200, MPHASIS: 350, PERSISTENT: 100, COFORGE: 150,
  MAXHEALTH: 500, LUPIN: 425, TORNTPHARM: 250, ZYDUSLIFE: 900,
  BRITANNIA: 200, TATACONSUM: 550, DABUR: 1250, MARICO: 1200, VBL: 1000,
  JINDALSTEL: 1250, NMDC: 6750, SAIL: 4200, SIEMENS: 200, ABB: 125,
  INDUSTOWER: 1700, ASHOKLEY: 2500, TVSMOTOR: 700,
};

const FNO_SYMBOLS = buildFnoSymbols(LOT_SIZES);

/** Lot size for 'NIFTY', 'RELIANCE' or 'RELIANCE.NS'; null if not bundled. */
function lotSize(symbol) {
  if (!symbol) return null;
  const base = String(symbol).toUpperCase().replace(/\.NS$/, '');
  return LOT_SIZES[base] ?? null;
}

// ---- Black-Scholes -------------------------------------------------------
function normCdf(x) {
  // Abramowitz-Stegun erf approximation (|error| < 1.5e-7).
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * ax);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t
    - 0.284496736) * t + 0.254829592) * t * Math.exp(-ax * ax);
  return 0.5 * (1 + sign * y);
}
const normPdf = (x) => Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);
const isCall = (type) => ['CE', 'CALL', 'C'].includes(String(type || 'CE').toUpperCase());

/**
 * Black-Scholes price + Greeks (European, no dividends).
 * iv and rate are decimals (0.12 = 12%). theta is per calendar day,
 * vega is per 1 percentage-point move in IV.
 */
function blackScholes({ spot, strike, days, iv, rate = 0.065, type = 'CE' }) {
  const call = isCall(type);
  const intrinsic = call ? Math.max(spot - strike, 0) : Math.max(strike - spot, 0);
  const T = Math.max(days, 0) / 365;
  if (T <= 0 || !(iv > 0) || !(spot > 0) || !(strike > 0)) {
    return { price: intrinsic, delta: call ? (spot > strike ? 1 : 0) : (spot < strike ? -1 : 0), gamma: 0, theta: 0, vega: 0 };
  }
  const sqrtT = Math.sqrt(T);
  const d1 = (Math.log(spot / strike) + (rate + 0.5 * iv * iv) * T) / (iv * sqrtT);
  const d2 = d1 - iv * sqrtT;
  const disc = Math.exp(-rate * T);
  const price = call
    ? spot * normCdf(d1) - strike * disc * normCdf(d2)
    : strike * disc * normCdf(-d2) - spot * normCdf(-d1);
  const delta = call ? normCdf(d1) : normCdf(d1) - 1;
  const gamma = normPdf(d1) / (spot * iv * sqrtT);
  const thetaYear = -(spot * normPdf(d1) * iv) / (2 * sqrtT)
    + (call ? -rate * strike * disc * normCdf(d2) : rate * strike * disc * normCdf(-d2));
  const vega = (spot * normPdf(d1) * sqrtT) / 100; // per 1 vol point
  return { price, delta, gamma, theta: thetaYear / 365, vega };
}

/** Implied vol (decimal) via bisection; null if price is not attainable. */
function impliedVol({ spot, strike, days, price, rate = 0.065, type = 'CE' }) {
  if (!(price > 0) || !(days > 0)) return null;
  let lo = 0.0001, hi = 5;
  const at = (iv) => blackScholes({ spot, strike, days, iv, rate, type }).price;
  if (price < at(lo) - 1e-9 || price > at(hi)) return null;
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2;
    if (at(mid) < price) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

// ---- Chain analytics (caller-supplied chain only) ------------------------
function normChain(chain) {
  return (chain || []).map((row) => ({
    strike: Number(row.strike),
    ceOI: Number(row.ceOI ?? row.callOI ?? row.ce?.oi ?? 0),
    peOI: Number(row.peOI ?? row.putOI ?? row.pe?.oi ?? 0),
    ceVol: Number(row.ceVol ?? row.callVolume ?? row.ce?.volume ?? 0),
    peVol: Number(row.peVol ?? row.putVolume ?? row.pe?.volume ?? 0),
  })).filter((r) => Number.isFinite(r.strike));
}

/** Strike minimising total option-writer payout at expiry. */
function maxPain(chain) {
  const rows = normChain(chain);
  if (!rows.length) return null;
  const byStrike = rows.map(({ strike: s }) => {
    let payout = 0;
    for (const r of rows) {
      payout += r.ceOI * Math.max(s - r.strike, 0); // calls ITM
      payout += r.peOI * Math.max(r.strike - s, 0); // puts ITM
    }
    return { strike: s, totalPayout: payout };
  });
  const best = byStrike.reduce((a, b) => (b.totalPayout < a.totalPayout ? b : a));
  return { strike: best.strike, totalPayout: best.totalPayout, byStrike };
}

/** Put-call ratio by open interest and by volume. */
function pcr(chain) {
  const rows = normChain(chain);
  const sum = (k) => rows.reduce((a, r) => a + r[k], 0);
  const [ceOI, peOI, ceVol, peVol] = [sum('ceOI'), sum('peOI'), sum('ceVol'), sum('peVol')];
  return {
    oi: ceOI > 0 ? peOI / ceOI : null,
    volume: ceVol > 0 ? peVol / ceVol : null,
    totalCallOI: ceOI, totalPutOI: peOI, totalCallVolume: ceVol, totalPutVolume: peVol,
  };
}

/** Classic OI buildup classification from % changes. */
function classifyBuildup(priceChangePct, oiChangePct) {
  if (!priceChangePct || !oiChangePct) return 'Neutral';
  if (priceChangePct > 0 && oiChangePct > 0) return 'Long Buildup';
  if (priceChangePct < 0 && oiChangePct > 0) return 'Short Buildup';
  if (priceChangePct < 0 && oiChangePct < 0) return 'Long Unwinding';
  return 'Short Covering'; // price up, OI down
}

/** Futures premium/discount vs spot (inputs must be real quotes). */
function futuresPremium(fut, spot) {
  if (!(fut > 0) || !(spot > 0)) return null;
  const premium = fut - spot;
  return {
    premium: Math.round(premium * 100) / 100,
    premiumPct: Math.round((premium / spot) * 10000) / 100,
    basis: premium > 0 ? 'premium' : premium < 0 ? 'discount' : 'flat',
  };
}

// ---- Payoff --------------------------------------------------------------
/**
 * Legs: [{type:'CE'|'PE'|'FUT', strike, premium, action:'BUY'|'SELL',
 *         qty=1, lotSize=1}]. spotRange: number[] or {from,to,steps}.
 * Returns [{spot, pnl}] at expiry (pnl in ₹ if lotSize supplied).
 */
function payoff(legs, spotRange) {
  let spots;
  if (Array.isArray(spotRange)) spots = spotRange;
  else {
    const { from, to, steps = 41 } = spotRange || {};
    spots = Array.from({ length: steps }, (_, i) => from + ((to - from) * i) / (steps - 1));
  }
  return spots.map((spot) => {
    let pnl = 0;
    for (const leg of legs || []) {
      const dir = String(leg.action || 'BUY').toUpperCase() === 'SELL' ? -1 : 1;
      const mult = dir * (leg.qty || 1) * (leg.lotSize || 1);
      const type = String(leg.type || 'CE').toUpperCase();
      let value;
      if (type === 'FUT' || type === 'FUTURE') value = spot - leg.strike; // strike = entry
      else if (isCall(type)) value = Math.max(spot - leg.strike, 0) - (leg.premium || 0);
      else value = Math.max(leg.strike - spot, 0) - (leg.premium || 0);
      pnl += mult * value;
    }
    return { spot: Math.round(spot * 100) / 100, pnl: Math.round(pnl * 100) / 100 };
  });
}

/** Named strategy leg builders. Premiums must be supplied by the caller. */
function strategyLegs(name, { strike, lowerStrike, upperStrike, callPremium = 0, putPremium = 0, lowerPremium = 0, upperPremium = 0, lotSize: ls = 1 } = {}) {
  switch (String(name).toLowerCase()) {
    case 'long-call': return [{ type: 'CE', strike, premium: callPremium, action: 'BUY', lotSize: ls }];
    case 'long-put': return [{ type: 'PE', strike, premium: putPremium, action: 'BUY', lotSize: ls }];
    case 'bull-call-spread': return [
      { type: 'CE', strike: lowerStrike, premium: lowerPremium, action: 'BUY', lotSize: ls },
      { type: 'CE', strike: upperStrike, premium: upperPremium, action: 'SELL', lotSize: ls },
    ];
    case 'bear-put-spread': return [
      { type: 'PE', strike: upperStrike, premium: upperPremium, action: 'BUY', lotSize: ls },
      { type: 'PE', strike: lowerStrike, premium: lowerPremium, action: 'SELL', lotSize: ls },
    ];
    case 'straddle': return [
      { type: 'CE', strike, premium: callPremium, action: 'BUY', lotSize: ls },
      { type: 'PE', strike, premium: putPremium, action: 'BUY', lotSize: ls },
    ];
    case 'strangle': return [
      { type: 'CE', strike: upperStrike, premium: callPremium, action: 'BUY', lotSize: ls },
      { type: 'PE', strike: lowerStrike, premium: putPremium, action: 'BUY', lotSize: ls },
    ];
    default: return null;
  }
}

/** Spot levels where expiry pnl crosses zero (linear interpolation). */
function breakevens(points) {
  const out = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    if ((a.pnl < 0 && b.pnl >= 0) || (a.pnl > 0 && b.pnl <= 0)) {
      const t = a.pnl === b.pnl ? 0 : -a.pnl / (b.pnl - a.pnl);
      out.push(Math.round((a.spot + t * (b.spot - a.spot)) * 100) / 100);
    }
  }
  return out;
}

// ---- Expiry calendar (computed, verify exchange holidays) ----------------
/** Next weekly (Thursday) and monthly (last Thursday) expiry dates. */
function expiries(from = new Date(), weeklyCount = 4, monthlyCount = 3) {
  const ist = new Date(from.toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
  const day = new Date(ist.getFullYear(), ist.getMonth(), ist.getDate());
  const fmt = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const nextThursday = (d) => {
    const x = new Date(d);
    x.setDate(x.getDate() + ((4 - x.getDay() + 7) % 7)); // 4 = Thursday
    return x;
  };
  const weekly = [];
  let w = nextThursday(day);
  for (let i = 0; i < weeklyCount; i++) {
    weekly.push(fmt(w));
    w = new Date(w); w.setDate(w.getDate() + 7);
  }
  const monthly = [];
  let cursor = new Date(day.getFullYear(), day.getMonth(), 1);
  while (monthly.length < monthlyCount) {
    const lastDay = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0);
    const lastThu = new Date(lastDay);
    lastThu.setDate(lastDay.getDate() - ((lastDay.getDay() - 4 + 7) % 7));
    if (lastThu >= day) monthly.push(fmt(lastThu));
    cursor = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1);
  }
  return {
    weekly, monthly,
    note: 'Computed Thursday expiries — verify against the exchange holiday calendar; expiry weekday rules can change.',
  };
}

module.exports = {
  LOT_SIZES, LOT_SIZE_NOTE, FNO_SYMBOLS, lotSize,
  blackScholes, impliedVol, maxPain, pcr, classifyBuildup,
  futuresPremium, payoff, strategyLegs, breakevens, expiries,
};
