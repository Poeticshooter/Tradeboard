# TradeBoard India

A lightweight dashboard for browsing Indian (NSE) stocks — prices, day
change, and simple educational scores that help you learn how to read a
stock, all in one page. Plain Node.js (>= 20), **zero runtime
dependencies**, deployed as static files plus Vercel serverless functions.

> **Disclaimer:** TradeBoard India is an **educational tool only**. Market
> data is **delayed** (see below) and may be incomplete or inaccurate.
> Nothing here is financial advice, a recommendation, or a solicitation to
> buy or sell any security. Scores are simplified teaching aids, not
> predictions. Do your own research and consult a SEBI-registered adviser
> before investing.

## Run locally

No install step — there are no dependencies to download.

```bash
npm start          # http://localhost:3000
PORT=8080 npm start
```

`scripts/dev-server.js` is a zero-dependency Node server that mirrors
production: it serves `public/` as static files (with clean URLs, e.g.
`/about` → `public/about.html`) and routes `/api/<name>` to the matching
handler in `api/<name>.js`, providing Vercel-style `req.query` and
`res.status(...).json(...)` helpers.

Other scripts:

```bash
npm test           # smoke tests (node --test "tests/*.test.js")
npm run check      # syntax-check every JS file in api/, lib/, public/, scripts/, tests/
```

The smoke tests boot the dev server on an ephemeral port and verify
`/api/health`, the home page (including the disclaimer), and the
`/api/market` response shape. The market test uses live upstream data; if
the network is unreachable it is skipped with an explicit message rather
than silently passing.

## Deploy to Vercel

1. Push this folder to a Git repository (GitHub/GitLab/Bitbucket), **or**
   deploy directly with the Vercel CLI: `npx vercel`.
2. In the Vercel dashboard, **Add New → Project** and import the repo.
   - Framework preset: **Other** (no build step).
   - Root directory: this folder (if it is a subfolder of a larger repo,
     set it as the Root Directory).
   - Build command: none. Output directory: none (Vercel serves
     `public/` and turns `api/*.js` into serverless functions
     automatically).
3. Deploy. `vercel.json` already configures clean URLs, short caching for
   static assets, and `no-store` for `/api/*` so prices are never served
   stale from a CDN cache.
4. (Optional) Add a custom domain under **Project → Settings → Domains**.

Every push to the production branch then redeploys automatically.

## Environment variables

**None are required** — the app runs as-is locally and on Vercel.

Optional / future variables (not needed today; listed so the names are
reserved and documented):

| Variable       | Purpose                                                        |
| -------------- | -------------------------------------------------------------- |
| `PORT`         | Local dev-server port (default `3000`). Ignored on Vercel.     |
| `DATA_API_KEY` | Future: key for a licensed real-time data provider, if the free delayed source is replaced. |
| `DATA_API_URL` | Future: base URL override for that provider.                   |

If you add real secrets later, set them in Vercel under
**Project → Settings → Environment Variables** and locally in a `.env`
file (already git-ignored) — never commit them.

## Architecture

```
public/            Static front end (HTML/CSS/JS), served as-is
  index.html       Dashboard page
api/               Vercel serverless functions (one file = one route)
  health.js        GET /api/health  -> { ok: true, ... }
  market.js        GET /api/market  -> { ok: true, stocks: [...] }
  stock.js         GET /api/stock?symbol=RELIANCE -> single-stock detail
lib/               Shared server-side logic (data fetching, scoring)
scripts/
  dev-server.js    Zero-dependency local server (static + /api routing)
tests/
  smoke.test.js    node:test smoke tests against the dev server
vercel.json        Clean URLs + cache headers
package.json       Scripts only — no dependencies
```

Request flow: the browser loads the static page from `public/`, then
calls `/api/market` (and `/api/stock` for detail). Each function fetches
delayed quotes server-side via `lib/`, computes the educational scores,
and returns JSON with `Cache-Control: no-store`. Keeping the upstream
call server-side avoids browser CORS problems and keeps any future API
key off the client.

## Data source & delay

Quotes come from **Yahoo Finance's public chart/quote endpoints**
(NSE symbols such as `RELIANCE.NS`), fetched server-side. This is an
unofficial, best-effort source:

- Data is **delayed** (typically ~15 minutes for NSE, sometimes more) —
  never use it for live trading decisions.
- Availability and rate limits are not guaranteed; `/api/market` may
  occasionally return an upstream error, which the UI should surface
  honestly rather than showing stale numbers as if they were live.
- For production-grade or real-time data, swap the fetcher in `lib/` for
  a licensed provider (e.g. a broker API or exchange-licensed vendor)
  using `DATA_API_KEY` above.

## Scoring overview

Each stock gets simple, transparent scores (implemented in `lib/`) meant
to teach concepts, not to pick winners. In outline:

- **Trend / momentum** — where the price sits versus its recent moving
  averages and its recent range (e.g. distance from 52-week high/low).
- **Volatility / risk** — how much the price typically swings; bigger
  swings mean a higher-risk holding.
- **Liquidity** — traded volume relative to the stock's own norm; thinly
  traded stocks are harder to enter and exit.
- **Overall** — a plain-language blend of the above, shown with the
  inputs so you can see *why* a stock scored the way it did.

Scores use delayed data, ignore fundamentals (earnings, debt, valuation),
and say nothing about whether a stock suits your goals. Treat them as a
starting point for learning, never as a buy/sell signal.

## Roadmap pointers

- Watchlist (localStorage first, accounts later) and per-stock detail
  charts with moving-average overlays.
- Index cards (NIFTY 50, SENSEX, BANK NIFTY) and sector heatmap.
- Screener filters (price, change %, volume, score) and sorting.
- Fundamentals via a licensed data provider (`DATA_API_KEY`), replacing
  the unofficial delayed feed.
- Alerts on price/score thresholds; PWA/offline shell.
- Broader tests: unit tests for `lib/` scoring, mocked-upstream API
  tests so CI does not depend on live Yahoo availability.

## License

Private / unlicensed for now (`"private": true` in `package.json`).
Market data remains the property of its respective providers/exchanges.
