'use strict';
/**
 * Order-block & liquidity-zone detection (educational, heuristic).
 * A demand zone is the last down candle before an impulsive up move;
 * a supply zone is the last up candle before an impulsive down move.
 * "Impulsive" = >= 1.5x ATR or > 2% travelled within <= 3 candles.
 * These are pattern labels on delayed data, not institutional order flow.
 */
const { atr, swingPoints, round } = require('./indicators');

const clamp = (x, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, x));

function avgVolume(candles, endExclusive, n = 20) {
  const slice = candles.slice(Math.max(0, endExclusive - n), endExclusive);
  if (!slice.length) return 0;
  return slice.reduce((a, c) => a + (c.v || 0), 0) / slice.length;
}

function detectOrderBlocks(candles, maxZones = 6) {
  if (!candles || candles.length < 20) return [];
  const atrSeries = atr(candles, 14);
  const zones = [];
  const seen = new Set();

  for (let i = 15; i < candles.length - 1; i++) {
    const a = atrSeries[i] || atrSeries[i - 1];
    if (!a) continue;
    const base = candles[i];
    // Look at the move over the next 1-3 candles.
    const window = candles.slice(i + 1, Math.min(candles.length, i + 4));
    if (!window.length) continue;
    const upMove = Math.max(...window.map((c) => c.c)) - base.c;
    const downMove = base.c - Math.min(...window.map((c) => c.c));
    const threshold = Math.min(1.5 * a, 0.02 * base.c); // >=1.5xATR OR >2%
    const isUp = upMove >= threshold && upMove > downMove;
    const isDown = downMove >= threshold && downMove > upMove;
    if (!isUp && !isDown) continue;

    // Walk back to the last opposite-colour candle (the "block").
    let block = null, blockIdx = -1;
    for (let j = i; j >= Math.max(0, i - 5); j--) {
      const c = candles[j];
      if (isUp && c.c < c.o) { block = c; blockIdx = j; break; }
      if (isDown && c.c > c.o) { block = c; blockIdx = j; break; }
    }
    if (!block) continue;
    const type = isUp ? 'demand' : 'supply';
    const key = `${type}|${block.t}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const move = isUp ? upMove : downMove;
    const movePct = (move / base.c) * 100;
    const impulseVol = window.reduce((s, c) => s + (c.v || 0), 0) / window.length;
    const baseVol = avgVolume(candles, blockIdx);
    const volRatio = baseVol > 0 ? impulseVol / baseVol : 1;

    // Mitigated = price later traded fully through the zone.
    const top = Math.max(block.o, block.c);
    const bottom = Math.min(block.o, block.c);
    let mitigated = false;
    for (let k = blockIdx + 4; k < candles.length; k++) {
      if (type === 'demand' && candles[k].l < bottom) { mitigated = true; break; }
      if (type === 'supply' && candles[k].h > top) { mitigated = true; break; }
    }

    const age = candles.length - 1 - blockIdx;
    let strength = 35
      + clamp(movePct * 8, 0, 30)                 // bigger impulse
      + clamp((volRatio - 1) * 20, 0, 20)         // volume expansion
      + clamp(15 - age / 10, 0, 15);              // recency
    if (mitigated) strength -= 30;

    zones.push({
      type,
      top: round(top),
      bottom: round(bottom),
      t: block.t,
      strength: Math.round(clamp(strength)),
      mitigated,
    });
  }
  // Most recent first, capped.
  return zones.sort((x, y) => y.t - x.t).slice(0, maxZones);
}

/**
 * Liquidity reference levels: equal highs/lows (within 0.2%), recent
 * swing highs/lows, and previous session high/low.
 * @returns {Array<{type:string, price:number, label:string}>}
 */
function liquidityZones(candles) {
  if (!candles || candles.length < 15) return [];
  const zones = [];
  const { highs, lows } = swingPoints(candles, 5);

  const equalClusters = (pts, type, label) => {
    const used = new Set();
    for (let i = 0; i < pts.length; i++) {
      if (used.has(i)) continue;
      const group = [pts[i]];
      for (let j = i + 1; j < pts.length; j++) {
        if (Math.abs(pts[j].price - pts[i].price) / pts[i].price <= 0.002) {
          group.push(pts[j]); used.add(j);
        }
      }
      if (group.length >= 2) {
        const price = group.reduce((a, p) => a + p.price, 0) / group.length;
        zones.push({ type, price: round(price), label: `${label} x${group.length}` });
      }
    }
  };
  equalClusters(highs, 'equal-highs', 'Equal highs');
  equalClusters(lows, 'equal-lows', 'Equal lows');

  highs.slice(-3).forEach((p) => zones.push({ type: 'swing-high', price: round(p.price), label: 'Swing high' }));
  lows.slice(-3).forEach((p) => zones.push({ type: 'swing-low', price: round(p.price), label: 'Swing low' }));

  const prev = candles[candles.length - 2];
  if (prev) {
    zones.push({ type: 'prev-day-high', price: round(prev.h), label: 'Previous day high' });
    zones.push({ type: 'prev-day-low', price: round(prev.l), label: 'Previous day low' });
  }
  // Dedupe near-identical levels, keep first (equal-* labels win).
  const out = [];
  for (const z of zones) {
    if (!out.some((o) => Math.abs(o.price - z.price) / z.price <= 0.001)) out.push(z);
  }
  return out.sort((a, b) => b.price - a.price);
}

module.exports = { detectOrderBlocks, liquidityZones };
