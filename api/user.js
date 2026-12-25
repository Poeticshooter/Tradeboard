'use strict';
// Real per-user data in Supabase Postgres (stock_* tables):
// watchlist, alerts, paper-trading account + trades. Paper P&L is
// recomputed from DB trades against latest delayed market prices.
const db = require('../lib/db');
const auth = require('../lib/auth');
const { fetchChart } = require('../lib/yahoo');

const INDEX_YAHOO = { NIFTY: '^NSEI', BANKNIFTY: '^NSEBANK', FINNIFTY: 'NIFTY_FIN_SERVICE.NS', MIDCPNIFTY: '^NSMIDCP', SENSEX: '^BSESN' };
function yahooSymbol(symbol) {
  const s = String(symbol || '').toUpperCase().replace(/\.NS$/, '');
  return INDEX_YAHOO[s] || (s + '.NS');
}
async function ltp(symbol) {
  const d = await fetchChart(yahooSymbol(symbol), '5d', '1d');
  if (!d) return null;
  return d.meta.regularMarketPrice || (d.candles.length ? d.candles[d.candles.length - 1].c : null);
}

async function portfolio(userId) {
  const [acct] = await db.select('stock_paper_account', 'user_id=eq.' + userId + '&select=cash');
  const trades = await db.select('stock_paper_trades',
    'user_id=eq.' + userId + '&order=created_at.asc&select=id,symbol,instrument,side,qty,price,note,meta,created_at');
  const pos = {};
  let realised = 0;
  for (const t of trades) {
    const key = t.instrument + ':' + t.symbol + ':' + ((t.meta && t.meta.strike) || '') + ':' + ((t.meta && t.meta.expiry) || '');
    const qty = Number(t.qty), price = Number(t.price);
    const signed = t.side === 'buy' ? qty : -qty;
    if (!pos[key]) pos[key] = { key, symbol: t.symbol, instrument: t.instrument, qty: 0, avgPrice: 0, meta: t.meta || {} };
    const p = pos[key];
    if (p.qty === 0 || Math.sign(p.qty) === Math.sign(signed)) {
      p.avgPrice = (Math.abs(p.qty) * p.avgPrice + qty * price) / (Math.abs(p.qty) + qty);
      p.qty += signed;
    } else {
      const closing = Math.min(Math.abs(p.qty), qty);
      realised += closing * (price - p.avgPrice) * Math.sign(p.qty);
      p.qty += signed;
      if (p.qty === 0) p.avgPrice = 0;
      else if (Math.sign(p.qty) === Math.sign(signed)) p.avgPrice = price;
    }
  }
  const positions = [];
  let unrealised = 0, holdingsValue = 0;
  for (const p of Object.values(pos)) {
    if (p.qty === 0) continue;
    // Options MTM needs live premium (unavailable free) — value at avg price, labelled.
    const price = p.instrument === 'option' ? p.avgPrice : await ltp(p.symbol);
    const cur = price == null ? p.avgPrice : price;
    const pnl = (cur - p.avgPrice) * p.qty;
    unrealised += pnl; holdingsValue += cur * Math.abs(p.qty);
    positions.push({ symbol: p.symbol, instrument: p.instrument, qty: p.qty, avgPrice: +p.avgPrice.toFixed(2), ltp: cur, pnl: +pnl.toFixed(2), meta: p.meta, mtmNote: p.instrument === 'option' ? 'At entry premium — live option premium unavailable from free feed' : 'Delayed spot price' });
  }
  const cash = acct ? Number(acct.cash) : 1000000;
  return {
    cash, trades: trades.slice().reverse(), positions,
    realisedPnl: +realised.toFixed(2), unrealisedPnl: +unrealised.toFixed(2),
    equity: +(cash + holdingsValue).toFixed(2),
  };
}

async function fullState(userId) {
  const [watchlist, alerts, paper] = await Promise.all([
    db.select('stock_watchlist', 'user_id=eq.' + userId + '&order=created_at.asc&select=symbol,created_at'),
    db.select('stock_alerts', 'user_id=eq.' + userId + '&order=created_at.desc&select=id,symbol,kind,threshold,active,created_at'),
    portfolio(userId),
  ]);
  return { watchlist, alerts, paper };
}

module.exports = async (req, res) => {
  try {
    if (!db.configured()) return auth.json(res, 503, { ok: false, error: 'Database not configured on server' });
    const user = await auth.currentUser(req);
    if (!user) return auth.json(res, 401, { ok: false, error: 'Login required' });
    if (req.method === 'GET') return auth.json(res, 200, { ok: true, ...(await fullState(user.id)) });
    if (req.method !== 'POST') return auth.json(res, 405, { ok: false, error: 'Method not allowed' });
    const b = await auth.readBody(req);
    const symbol = String(b.symbol || '').toUpperCase().replace(/\.NS$/, '').slice(0, 30);

    switch (b.action) {
      case 'watch_add':
        if (!symbol) return auth.json(res, 400, { ok: false, error: 'symbol required' });
        await db.upsert('stock_watchlist', { user_id: user.id, symbol }, 'user_id,symbol');
        break;
      case 'watch_remove':
        await db.remove('stock_watchlist', 'user_id=eq.' + user.id + '&symbol=eq.' + encodeURIComponent(symbol));
        break;
      case 'alert_add': {
        if (!symbol || !['above', 'below', 'pct'].includes(b.kind) || !(Number(b.threshold) > 0))
          return auth.json(res, 400, { ok: false, error: 'Invalid alert' });
        await db.insert('stock_alerts', { user_id: user.id, symbol, kind: b.kind, threshold: Number(b.threshold) });
        break;
      }
      case 'alert_delete':
        await db.remove('stock_alerts', 'user_id=eq.' + user.id + '&id=eq.' + encodeURIComponent(b.id || ''));
        break;
      case 'paper_trade': {
        const qty = Number(b.qty), price = Number(b.price);
        const instrument = ['equity', 'futures', 'option'].includes(b.instrument) ? b.instrument : 'equity';
        const side = b.side === 'sell' ? 'sell' : 'buy';
        if (!symbol || !(qty > 0) || !(price > 0)) return auth.json(res, 400, { ok: false, error: 'Invalid trade' });
        const [acct] = await db.select('stock_paper_account', 'user_id=eq.' + user.id + '&select=cash');
        let cash = acct ? Number(acct.cash) : 1000000;
        const value = qty * price;
        // Equity buy needs cash; sell needs position. F&O: premium/margin simplified, labelled paper.
        const before = await portfolio(user.id);
        const held = before.positions.filter(p => p.symbol === symbol && p.instrument === instrument)
          .reduce((s, p) => s + p.qty, 0);
        if (instrument === 'equity' && side === 'buy' && value > cash)
          return auth.json(res, 400, { ok: false, error: 'Insufficient paper cash' });
        if (instrument === 'equity' && side === 'sell' && qty > held)
          return auth.json(res, 400, { ok: false, error: 'You do not hold that quantity' });
        if (instrument === 'option' && side === 'buy' && value > cash)
          return auth.json(res, 400, { ok: false, error: 'Insufficient paper cash for premium' });
        const [trade] = await db.insert('stock_paper_trades', {
          user_id: user.id, symbol, instrument, side, qty, price,
          note: String(b.note || '').slice(0, 500), meta: b.meta || {},
        });
        if (instrument === 'equity' || instrument === 'option') {
          cash += side === 'buy' ? -value : value;
          await db.upsert('stock_paper_account', { user_id: user.id, cash, updated_at: new Date().toISOString() }, 'user_id');
        }
        return auth.json(res, 201, { ok: true, trade, ...(await fullState(user.id)) });
      }
      case 'paper_reset':
        await db.remove('stock_paper_trades', 'user_id=eq.' + user.id);
        await db.upsert('stock_paper_account', { user_id: user.id, cash: 1000000, updated_at: new Date().toISOString() }, 'user_id');
        break;
      default:
        return auth.json(res, 400, { ok: false, error: 'Unknown action' });
    }
    return auth.json(res, 200, { ok: true, ...(await fullState(user.id)) });
  } catch (e) {
    return auth.json(res, 500, { ok: false, error: e.message });
  }
};
