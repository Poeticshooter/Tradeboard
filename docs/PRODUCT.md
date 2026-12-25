# TradeBoard India — Product Document

> Placeholder brand. Educational stock-screening dashboard for Indian
> markets. Delayed public data. **Not investment advice.** No brokerage,
> no real orders. Companion strategy doc: `stock-master-prompt.md`.

## 1. Target user

- **Primary:** Indian retail traders/investors, ~25–40, trading
  part-time alongside a job; swing + occasional intraday; currently
  juggling charts, screeners, and (regrettably) tip channels.
- **Job to be done:** "In 60 seconds before/after market open, show me
  what's moving, where key zones are, and whether my watchlist is
  strong or weak — and help me practise without risking money."
- **Not for:** anyone wanting buy/sell calls, targets, guaranteed
  returns, or one-click live trading. The product must actively
  disappoint that expectation — clearly, kindly, on every screen.
- **Design constraints:** mobile-first, English UI, fast on 4G,
  usable in a 5-minute break; every number explainable in plain English.

## 2. Features (as built)

| Area | What it does |
|---|---|
| Bullish / Bearish boards | Ranked lists of stocks screening strong/weak today, with score + reason chips |
| Order-block zones | Bullish/bearish order-block price zones per stock (see §4) |
| Liquidity levels | Nearby price levels where stops/liquidity likely cluster (see §4) |
| Sector flow | Which sectors money is rotating into/out of today vs recent days |
| Market X-Ray | One-screen market health: breadth, advancers/decliners, sector heat, index trend |
| Screener | Filterable universe with transparent scores (§3); every score expandable to its inputs |
| Watchlist & alerts | User lists; alerts on price/score/zone events (worded descriptively, never as calls) |
| Paper trading | Virtual portfolio, virtual money, journal of paper trades |
| Risk calculators | Position size, risk-per-trade, reward:risk, drawdown recovery |
| Learn | Short lessons: order blocks, liquidity, RSI, EMAs, risk management, common traps |

Explicitly **not** built: real order placement, broker login for
trading, personalised recommendations, price targets, return promises.

## 3. Scoring formulas — plain English

All scores are **descriptive screening scores (0–100)**, computed the
same way for every stock from public price/volume data. They rank
"how much a stock matches a pattern", **not** "how likely it is to go
up". Weights below are the published logic; the UI shows each stock's
component values so users can audit any score.

**Inputs used (generic criteria):** trend vs EMAs (e.g. price vs
20/50/200-day EMA, EMA alignment/slope), RSI zones (oversold ~<30,
neutral 40–60, strong 60–70, extended >75), volume ratio (today's
volume ÷ 20-day average), gap (open vs previous close), proximity to
52-week high/low, recent return vs index (relative strength), and
average traded value (turnover).

- **Momentum score** — "Is it moving, and is the move supported?"
  Rewards: price above rising 20/50 EMAs, RSI in the strong-but-not-
  extended zone, volume ratio >1, positive relative strength.
  Penalises: RSI >80 (exhaustion risk), volume drying up on up-days.
- **Swing score** — "Does it fit a multi-day setup?"
  Rewards: uptrend structure (higher highs/lows, price above 50 EMA),
  pullback toward support/EMA with RSI cooling to ~40–55, proximity
  to (but not chasing) 52-week high, healthy turnover. Penalises:
  broken trend, illiquidity, parabolic gaps.
- **Intraday score** — "Is today active enough to study intraday?"
  Rewards: gap + follow-through, high volume ratio early in the day,
  price holding above intraday VWAP-style average, range expansion.
  Penalises: flat open, thin volume. *Caveat shown in UI: computed on
  delayed data — for learning/screening, not live execution.*
- **Strength score** — "How strong is the overall trend?"
  Blends EMA alignment (20 > 50 > 200), distance above 200 EMA,
  52-week-high proximity, and relative strength vs NIFTY over
  1/3/6 months. Slow-moving by design.
- **Liquidity score** — "Can you get in/out without moving the price?"
  **Proxy only:** average daily turnover, volume consistency, and
  spread behaviour where available. ⚠️ **Open interest (OI) is not
  available from free data sources**, so this score contains **no F&O
  OI, option-chain, or delivery-% data** and is labelled as a
  volume/turnover proxy until a licensed feed is added.

Worked example (illustrative): a stock above all EMAs, RSI 64,
volume ratio 1.8×, 4% below its 52-week high scores high on Momentum
and Strength; the same stock with RSI 84 and volume ratio 0.6× loses
Momentum points for extension. Neither reading says "buy".

## 4. Zones — definitions

- **Bullish order block:** the last down-candle (or candle cluster)
  before a strong impulsive up-move that breaks recent structure.
  Treated as a *zone where buyers previously stepped in* — price
  returning there is "interesting to watch", not a promise it holds.
- **Bearish order block:** mirror image — last up-candle before a
  strong impulsive down-move; a zone where sellers previously dominated.
- Zone validity decays: zones are marked fresh / tested / mitigated
  (price traded through) and aged out; the UI shows age and test count.
- **Liquidity levels:** prior swing highs/lows, equal highs/lows, and
  round numbers where stop-losses and breakout orders tend to cluster.
  Shown as "liquidity above/below" — areas price is often drawn to
  before reversing or accelerating. Descriptive, not predictive.
- All zones are algorithmically detected from delayed OHLCV; different
  parameters give different zones, and the Learn section says so.

## 5. Data source & delay disclosure

- **Source (v1):** Yahoo Finance public data, **delayed** (typically
  ~15 minutes for NSE; actual delay varies and is not guaranteed).
  No real-time feed, no F&O OI/option chain, no tick data.
- Every screen shows: source, "delayed" badge, and last-updated time
  (IST). Stale/failed fetches show a stale banner — never silently
  present old data as live. Market-closed/holiday states are explicit.
- Known limits: symbol coverage/corporate-action quirks, rate limits,
  possible feed interruption or terms changes. Architecture keeps a
  provider-abstraction layer so a licensed feed can replace it.
- **Upgrade path (indicative costs — verify before buying):**
  broker APIs for own-account use (Zerodha Kite Connect ₹500/mo per
  app; Upstox/Angel One APIs free; Dhan Data API ~₹499/mo) — these do
  **not** by themselves permit redistribution/public display to users;
  licensed vendor feeds (TrueData — Velocity desktop ~₹1,440–2,800/mo
  per segment, Market Data API quote-only; Global Datafeeds; NSE Data
  & Analytics) with exchange approval for public display.

## 6. Disclaimer (ship verbatim; lawyer to review)

> TradeBoard India is an educational and information tool only. Nothing
> on this platform is investment advice, a research report, a
> recommendation, or a solicitation to buy, sell, or hold any security.
> We are not a SEBI-registered investment adviser or research analyst.
> Scores, zones, and levels are descriptive calculations from delayed
> public data (source: Yahoo Finance) and do not predict future prices.
> Paper-trading results are hypothetical and do not represent real
> trading. Equity and derivatives trading carry substantial risk of
> loss; most retail F&O traders lose money. Do your own research or
> consult a SEBI-registered adviser before investing. Data may be
> delayed, incomplete, or inaccurate; we accept no liability for
> decisions made using this platform.

Short form on every screen: *"Educational only · Delayed data ·
Not investment advice · Markets carry risk."*

## 7. Roadmap

**Now (v1):** boards, zones, sector flow, X-Ray, screener + transparent
scores, watchlist/alerts (in-app/email), paper trading, calculators,
Learn. Free tier + Pro (below).

**Next:**
- Licensed **real-time data** (vendor quote + exchange display
  approval) once Pro revenue covers it; intraday score becomes honest.
- **F&O OI / option chain** from the licensed feed: OI change,
  PCR, max-pain-style levels — descriptive only, replacing the
  liquidity proxy with real inputs.
- **Alerts via push/WhatsApp:** price/zone/score events with
  descriptive wording ("X entered its bullish order-block zone"),
  user-set thresholds, quiet hours, opt-in only. WhatsApp via official
  Business API templates; cost per message in unit economics.
- Backtest-lite: "how did this screen behave historically?" with
  survivorship/look-ahead caveats front and centre.

**Later / only with legal review:**
- **Broker API, paper → live considerations:** connecting a user's own
  broker account (e.g. Kite Connect/Upstox OAuth) so *they* place
  orders is a different regulatory product: SEBI algo/API rules,
  static-IP requirements for API orders, broker terms, and the
  association rules all apply. Default position: **stay paper-only**;
  any live-order feature needs written legal advice, broker partnership
  terms, and possibly registration — it is not a roadmap commitment.
- Courses/community (education-only, moderated against tip-sharing),
  Hindi UI, B2B dashboard licensing.

## 8. Pricing options

Reference: a comparable order-block tool charges ~₹7,999/year.
We price below it until real-time data justifies parity.

| | Free | Pro (launch) | Pro+ (later, with live data) |
|---|---|---|---|
| Price | ₹0 | ₹299/mo · ₹2,499/yr | ₹599/mo · ₹4,999/yr (test) |
| Boards / X-Ray / sector flow | ✅ delayed | ✅ delayed→live | ✅ real-time |
| Screener + scores | Basic filters | Full filters, saved screens | + F&O OI screens |
| Watchlists / alerts | 1 list, in-app | Unlimited, push | + WhatsApp alerts |
| Paper trading / calculators | ✅ | ✅ + journal analytics | ✅ |
| Learn | ✅ | ✅ + advanced lessons | ✅ |

Payments via Razorpay/UPI; GST-inclusive pricing shown upfront;
7-day refund, no questions; cancel in two taps. No lifetime deals
(data costs recur monthly — lifetime pricing is a trap).

## 9. Risks

| Risk | Impact | Mitigation |
|---|---|---|
| SEBI treats scores/alerts/content as unregistered research/advice | Shutdown, penalties, disgorgement | Education-only design, no targets/calls/return claims, lawyer review pre-launch & pre-monetisation, RA-registration decision point |
| Free feed cut off / terms change / inaccuracy | Product blind or misleading | Provider abstraction, stale-data banners, licensed-feed budget trigger, EOD bhavcopy fallback |
| Data-licence cost > revenue | Negative unit economics | Stay delayed until ~500+ Pro users; written vendor quotes; annual-plan cash buffer |
| Users demand tips/live orders; churn when refused | Growth ceiling | Position on trust/learning from day 1; paper-trading + journal as retention loop |
| Scores misread as "buy signals" → user losses, complaints | Reputation, legal exposure | "Not a recommendation" labelling, formula transparency, risk lessons, no performance marketing |
| Competitor with live data + RA licence | Feature gap | Win on clarity, speed, price, community; don't copy branding/text |
| Founder bandwidth (day job) | Slow support, stale content | Automate ops, batch content, kill/pivot criteria in master prompt |

*Figures for third-party APIs/vendors are indicative from public pages
checked Dec 2026 — verify current pricing and redistribution terms
before buying. This document is not legal advice.*
