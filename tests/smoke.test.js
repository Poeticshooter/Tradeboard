'use strict';

/**
 * Smoke tests for TradeBoard India.
 *
 * Boots the real dev server (scripts/dev-server.js) on an ephemeral port
 * and exercises the same routes a browser would:
 *   GET /api/health  -> { ok: true, ... }
 *   GET /            -> 200 HTML containing the educational disclaimer
 *   GET /api/market  -> { ok: true, stocks: [ ...non-empty, shaped... ] }
 *
 * /api/market talks to live Yahoo Finance data, so it gets a generous
 * timeout. If the network/upstream is unreachable the test is SKIPPED
 * with an explicit reason (never a silent pass) — a red run locally with
 * no internet should be obvious, not hidden. Shape/contract failures
 * (wrong fields, ok:false for a non-network reason) still FAIL.
 *
 * Run: npm test
 */

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const { createServer } = require('../scripts/dev-server');

let server;
let baseUrl;

before(async () => {
  server = createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve); // 0 = ephemeral port
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (!server) return;
  // Drop keep-alive sockets so the test process can exit promptly.
  if (typeof server.closeAllConnections === 'function') {
    server.closeAllConnections();
  }
  await new Promise((resolve) => server.close(resolve));
});

async function fetchJson(pathname, timeoutMs = 10_000) {
  const res = await fetch(`${baseUrl}${pathname}`, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: { accept: 'application/json' },
  });
  const text = await res.text();
  let body = null;
  try {
    body = JSON.parse(text);
  } catch {
    // Leave body null; assertions below report the raw text.
  }
  return { res, body, text };
}

test('GET /api/health reports ok', async () => {
  const { res, body, text } = await fetchJson('/api/health');
  assert.equal(
    res.status,
    200,
    `/api/health expected HTTP 200, got ${res.status}: ${text.slice(0, 300)}`
  );
  assert.ok(body && typeof body === 'object', `/api/health did not return JSON: ${text.slice(0, 300)}`);
  assert.equal(body.ok, true, `/api/health expected { ok: true }, got: ${text.slice(0, 300)}`);
});

test('GET / serves index.html with the educational disclaimer', async () => {
  const res = await fetch(`${baseUrl}/`, {
    signal: AbortSignal.timeout(10_000),
  });
  const html = await res.text();

  assert.equal(res.status, 200, `/ expected HTTP 200, got ${res.status}`);
  assert.match(
    res.headers.get('content-type') || '',
    /text\/html/,
    `/ expected an HTML content type, got ${res.headers.get('content-type')}`
  );
  assert.match(html, /<html[\s>]/i, '/ did not return an HTML document');
  // The disclaimer is a product requirement (educational tool, delayed
  // data, not financial advice) — fail loudly if it ever disappears.
  assert.match(
    html,
    /disclaimer|not financial advice|educational (?:tool|purposes?)/i,
    '/ is missing the educational / not-financial-advice disclaimer text'
  );
});

test(
  'GET /api/market returns a non-empty, well-shaped stocks array',
  { timeout: 60_000 },
  async (t) => {
    let result;
    try {
      // Live upstream (Yahoo Finance) can be slow — be generous.
      result = await fetchJson('/api/market', 45_000);
    } catch (err) {
      // Network-level failure (DNS, connection, our own timeout): report
      // it explicitly as a skip instead of silently passing or failing
      // a contract test for an environment problem.
      t.skip(
        `/api/market unreachable — network/upstream failure, contract NOT verified: ${err && err.message}`
      );
      return;
    }

    const { res, body, text } = result;

    // Upstream trouble surfaced by the handler (502/503/504, or an
    // explicit upstream/network error) is an environment problem, not a
    // shape regression — skip, but say so plainly.
    const upstreamError =
      [502, 503, 504].includes(res.status) ||
      (body &&
        body.ok === false &&
        /upstream|yahoo|network|fetch failed|timed? ?out|ECONN|ENOTFOUND/i.test(
          String(body.error || body.message || '')
        ));
    if (upstreamError) {
      t.skip(
        `/api/market upstream unavailable (HTTP ${res.status}) — contract NOT verified: ${text.slice(0, 300)}`
      );
      return;
    }

    assert.equal(
      res.status,
      200,
      `/api/market expected HTTP 200, got ${res.status}: ${text.slice(0, 300)}`
    );
    assert.ok(body && typeof body === 'object', `/api/market did not return JSON: ${text.slice(0, 300)}`);
    assert.equal(body.ok, true, `/api/market expected { ok: true }, got: ${text.slice(0, 300)}`);
    assert.ok(Array.isArray(body.stocks), '/api/market expected a "stocks" array');
    assert.ok(body.stocks.length > 0, '/api/market returned an empty stocks array');

    // Required fields per stock. Accept the common aliases so a rename
    // in lib/ (symbol<->ticker, price<->ltp) does not cause a false red,
    // while a genuinely missing identifier/price still fails.
    const pick = (obj, keys) => keys.find((k) => obj[k] !== undefined && obj[k] !== null && obj[k] !== '');

    body.stocks.forEach((stock, i) => {
      assert.ok(stock && typeof stock === 'object', `stocks[${i}] is not an object`);

      const symbolKey = pick(stock, ['symbol', 'ticker']);
      assert.ok(symbolKey, `stocks[${i}] is missing a symbol/ticker: ${JSON.stringify(stock).slice(0, 200)}`);
      assert.equal(typeof stock[symbolKey], 'string', `stocks[${i}].${symbolKey} should be a string`);

      const nameKey = pick(stock, ['name', 'company', 'companyName']);
      assert.ok(nameKey, `stocks[${i}] (${stock[symbolKey]}) is missing a name/company`);

      const priceKey = pick(stock, ['price', 'ltp', 'currentPrice', 'lastPrice', 'close']);
      assert.ok(priceKey, `stocks[${i}] (${stock[symbolKey]}) is missing a price/ltp`);
      assert.equal(
        typeof stock[priceKey],
        'number',
        `stocks[${i}] (${stock[symbolKey]}).${priceKey} should be a number, got ${typeof stock[priceKey]}`
      );
      assert.ok(
        Number.isFinite(stock[priceKey]) && stock[priceKey] > 0,
        `stocks[${i}] (${stock[symbolKey]}).${priceKey} should be a positive finite number, got ${stock[priceKey]}`
      );

      // Change fields: at least one of absolute / percentage change.
      const changeKey = pick(stock, [
        'change',
        'changePercent',
        'percentChange',
        'changePct',
        'dayChange',
        'dayChangePercent',
      ]);
      assert.ok(changeKey, `stocks[${i}] (${stock[symbolKey]}) is missing a change/changePercent field`);
      assert.equal(
        typeof stock[changeKey],
        'number',
        `stocks[${i}] (${stock[symbolKey]}).${changeKey} should be a number`
      );
    });
  }
);
