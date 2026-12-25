'use strict';
/* TradeBoard India — educational screening tool. Delayed data. Not investment advice. */
const BRAND = 'TradeBoard India';
const START_CASH = 1000000;
const $ = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => [...(r || document).querySelectorAll(s)];
const icon = (n, cls) => '<svg class="ic ' + (cls || '') + '" aria-hidden="true" focusable="false"><use href="#i-' + n + '"/></svg>';
const secIc = (n, tone) => '<span class="sec-ic ' + (tone || '') + '">' + icon(n) + '</span>';
const pageIc = n => '<span class="page-ic">' + icon(n) + '</span>';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = v => (v == null || isNaN(+v)) ? null : +v;
const inr = v => v == null || isNaN(v) ? '—' : '₹' + Number(v).toLocaleString('en-IN', { maximumFractionDigits: 2, minimumFractionDigits: Math.abs(v) < 1000 ? 2 : 0 });
const inr0 = v => v == null || isNaN(v) ? '—' : (v < 0 ? '−₹' : '₹') + Math.abs(Math.round(v)).toLocaleString('en-IN');
const pct = (v, d) => v == null || isNaN(v) ? '—' : (v > 0 ? '+' : '') + Number(v).toFixed(d == null ? 2 : d) + '%';
const cls = v => v > 0 ? 'pos' : v < 0 ? 'neg' : 'muted';
const pillCls = v => v > 0 ? 'up' : v < 0 ? 'down' : 'flat';
function volFmt(v) {
  if (v == null || isNaN(v)) return '—';
  const a = Math.abs(v);
  if (a >= 1e7) return (v / 1e7).toFixed(2) + ' Cr';
  if (a >= 1e5) return (v / 1e5).toFixed(2) + ' L';
  if (a >= 1e3) return (v / 1e3).toFixed(1) + 'K';
  return String(Math.round(v));
}
const fmtDate = iso => { if (!iso) return '—'; const d = new Date(iso); return isNaN(d) ? esc(iso) : d.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }); };
const cleanSym = s => String(s || '').replace(/\.(NS|BO)$/i, '');
const store = {
  get(k, fb) { try { const v = localStorage.getItem('tb_' + k); return v == null ? fb : JSON.parse(v); } catch (e) { return fb; } },
  set(k, v) { try { localStorage.setItem('tb_' + k, JSON.stringify(v)); } catch (e) {} }
};
const state = {
  tf: store.get('tf', 'day'), market: null, marketErr: null, loading: false,
  detail: null, detailRange: '6mo', expanded: new Set(),
  watchlist: [], alerts: [], paper: null, lossLimit: store.get('lossLimit', 5000),
  /* Real account (Supabase via /api/auth + /api/user). When user is set, the
     server/database is the source of truth for watchlist/alerts/paper and
     guest localStorage data is left untouched until logout restores it. */
  user: null, serverPaper: null, serverLoaded: false, firedAlerts: new Set(),
  screen: { q: '', sector: '', trend: '', rsiMin: '', rsiMax: '', minVol: '', near52: false, sort: 'strengthScore', dir: -1 }
};
function loadGuestState() {
  state.watchlist = store.get('watchlist', []);
  state.alerts = store.get('alerts', []);
  state.paper = store.get('paper', null);
  if (!state.paper || typeof state.paper.cash !== 'number') state.paper = { cash: START_CASH, positions: {}, trades: [], realised: 0 };
  state.serverPaper = null; state.serverLoaded = false; state.firedAlerts = new Set();
}
loadGuestState();
/* Guest persistence only — never overwrite guest data with account data. */
const savePaper = () => { if (!state.user) store.set('paper', state.paper); };
const saveWatch = () => { if (!state.user) { store.set('watchlist', state.watchlist); store.set('alerts', state.alerts); } };

function toast(msg) {
  const t = document.createElement('div'); t.className = 'toast'; t.innerHTML = msg;
  $('#toasts').appendChild(t); setTimeout(() => t.remove(), 6500);
}
function notify(title, body) {
  toast('<strong>' + esc(title) + '</strong><br>' + esc(body));
  if ('Notification' in window && Notification.permission === 'granted') { try { new Notification(title, { body }); } catch (e) {} }
}
function openModal(html) {
  $('#modalRoot').innerHTML = '<div class="modal-bg" id="modalBg"><div class="modal" role="dialog" aria-modal="true">' + html + '</div></div>';
  $('#modalBg').addEventListener('click', e => { if (e.target.id === 'modalBg') closeModal(); });
  const f = $('.modal input,.modal select,.modal button'); if (f) f.focus();
}
function closeModal() { $('#modalRoot').innerHTML = ''; }
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });

async function api(path) {
  const r = await fetch(path, { headers: { Accept: 'application/json' }, credentials: 'same-origin' });
  let data = null; try { data = await r.json(); } catch (e) {}
  if (!r.ok || !data || data.ok === false) {
    const err = new Error((data && (data.error || data.message)) || ('Request failed (' + r.status + ')'));
    err.status = r.status; throw err;
  }
  return data;
}
async function apiPost(path, body) {
  const r = await fetch(path, {
    method: 'POST', credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body || {})
  });
  let data = null; try { data = await r.json(); } catch (e) {}
  if (!r.ok || !data || data.ok === false) {
    const err = new Error((data && (data.error || data.message)) || ('Request failed (' + r.status + ')'));
    err.status = r.status; throw err;
  }
  return data;
}

/* ---------- Real accounts: auth + database-backed user data ----------
   Contract: POST/GET /api/auth, GET/POST /api/user (session cookie, httpOnly).
   Logged in  -> server response is re-rendered as-is (database = truth).
   Logged out -> guest mode in localStorage, clearly labelled. */
const GUEST_LABEL = 'Guest mode — data saved only in this browser. Login to save in database.';
const SAVED_LABEL = 'Saved to your account (database)';
function accountBannerHtml() {
  if (state.user && state.serverLoaded)
    return '<div class="account-banner saved">' + icon('check') + '<span><b>' + SAVED_LABEL + '</b> · ' + esc(state.user.email) + '</span></div>';
  if (state.user)
    return '<div class="account-banner guest"><span>Logged in as <b>' + esc(state.user.email) + '</b> — your saved data could not be loaded yet.</span>' +
      '<button class="btn ghost sm" data-retry-user>Retry loading</button></div>';
  return '<div class="account-banner guest"><span><b>' + GUEST_LABEL + '</b></span>' +
    '<button class="btn sm" data-open-auth>Login / Sign up</button></div>';
}
function guestPromptSuffix() {
  return '<br><span class="muted">Guest mode — saved only in this browser.</span> ' +
    '<button class="link-btn" data-open-auth>Login to save in database</button>';
}
function renderAuth() {
  const el = $('#authArea'); if (!el) return;
  el.innerHTML = state.user
    ? '<span class="user-chip" title="' + esc(state.user.email) + '">' + esc(state.user.email) + '</span>' +
      '<button class="btn ghost sm auth-btn" data-logout>Logout</button>'
    : '<button class="btn sm auth-btn" data-open-auth>Login / Sign up</button>';
}
function applyServerPaper(p) {
  state.serverPaper = p;
  const positions = {};
  (p.positions || []).forEach(pos => {
    if ((!pos.instrument || pos.instrument === 'equity') && pos.qty)
      positions[pos.symbol] = { qty: pos.qty, avg: pos.avgPrice };
  });
  state.paper = {
    cash: typeof p.cash === 'number' ? p.cash : START_CASH,
    positions, fnoPositions: [], /* F&O rows render from serverPaper.positions */
    realised: p.realisedPnl || 0, fnoRealised: 0,
    trades: (p.trades || []).map(t => ({
      id: t.id, t: t.created_at || t.t, kind: t.instrument || 'equity', side: t.side,
      symbol: t.symbol, qty: t.qty, price: t.price, note: t.note || '',
      label: t.meta && t.meta.label, lots: t.meta && t.meta.lots,
      pnl: t.meta && typeof t.meta.pnl === 'number' ? t.meta.pnl : undefined
    }))
  };
}
function applyServerUser(d) {
  if (!d) return;
  if (Array.isArray(d.watchlist))
    state.watchlist = d.watchlist.map(w => typeof w === 'string' ? w : w && w.symbol).filter(Boolean);
  if (Array.isArray(d.alerts))
    state.alerts = d.alerts.map(a => ({
      id: a.id, symbol: a.symbol, type: a.kind === 'pct' ? 'move' : (a.kind || 'above'),
      value: a.threshold, active: a.active, triggered: a.active === false
    }));
  if (d.paper) applyServerPaper(d.paper);
  if (Array.isArray(d.watchlist) && Array.isArray(d.alerts) && d.paper) state.serverLoaded = true;
}
async function loadUserData() {
  try {
    applyServerUser(await api('/api/user'));
    return true;
  } catch (e) {
    if (e.status === 401) { sessionExpired(); return false; }
    toast('Could not load your saved data: ' + esc(e.message));
    return false;
  }
}
/* Re-render from the mutation response; refetch only if it carries no state. */
async function syncFromResponse(resp) {
  if (resp && (resp.watchlist || resp.alerts || resp.paper)) applyServerUser(resp);
  else await loadUserData();
}
async function userPost(body) {
  try { return await apiPost('/api/user', body); }
  catch (e) { if (e.status === 401) sessionExpired(); throw e; }
}
function sessionExpired() {
  state.user = null; loadGuestState(); renderAuth(); render();
  toast('Your session expired — you are back in guest mode (this browser only). ' +
    '<button class="link-btn" data-open-auth>Login again</button>');
}
async function afterAuth(user, verb) {
  state.user = user; renderAuth();
  await loadUserData();
  closeModal(); render();
  toast(verb + ' as <b>' + esc(user.email) + '</b> · ' + SAVED_LABEL + '.');
}
function authModal(mode) {
  mode = mode === 'signup' ? 'signup' : 'login';
  openModal('<div class="spread"><h3>' + (mode === 'signup' ? 'Create your account' : 'Welcome back') + '</h3>' +
    '<button class="icon-btn" onclick="closeModal()" aria-label="Close">' + icon('x') + '</button></div>' +
    '<p class="muted">Your watchlist, alerts and paper portfolio are <strong>saved to your account in the database</strong> — ' +
    'available on any device. Paper trading uses virtual money; no real orders are placed.</p>' +
    '<form id="authForm" class="stack" novalidate>' +
    '<label class="f">Email<input id="authEmail" type="email" autocomplete="email" required placeholder="you@example.com"></label>' +
    '<label class="f">Password<input id="authPass" type="password" autocomplete="' + (mode === 'signup' ? 'new-password' : 'current-password') +
    '" required placeholder="' + (mode === 'signup' ? 'At least 6 characters' : 'Your password') + '"></label>' +
    '<div class="auth-error" id="authErr" role="alert" hidden></div>' +
    '<button class="btn" id="authGo" type="submit">' + (mode === 'signup' ? 'Sign up' : 'Login') + '</button></form>' +
    '<p class="muted" style="text-align:center;margin:14px 0 0">' + (mode === 'signup' ? 'Already have an account?' : 'New to ' + BRAND + '?') +
    ' <button class="link-btn" id="authToggle" type="button">' + (mode === 'signup' ? 'Login' : 'Sign up') + '</button></p>' +
    '<p class="muted" style="font-size:12.5px;text-align:center">' + GUEST_LABEL + '</p>');
  $('#authToggle').onclick = () => authModal(mode === 'signup' ? 'login' : 'signup');
  $('#authForm').onsubmit = async e => {
    e.preventDefault();
    const email = $('#authEmail').value.trim(), password = $('#authPass').value;
    const errBox = $('#authErr'), go = $('#authGo');
    const showErr = msg => { errBox.textContent = msg; errBox.hidden = false; };
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { showErr('Enter a valid email address.'); return; }
    if (!password) { showErr('Enter your password.'); return; }
    if (mode === 'signup' && password.length < 6) { showErr('Password must be at least 6 characters.'); return; }
    errBox.hidden = true; go.disabled = true;
    go.textContent = mode === 'signup' ? 'Creating account…' : 'Logging in…';
    try {
      const d = await apiPost('/api/auth', { action: mode, email, password });
      if (d.user) { await afterAuth(d.user, mode === 'signup' ? 'Account created — logged in' : 'Logged in'); return; }
      /* e.g. email confirmation required before a session is issued */
      authModal('login');
      const eb = $('#authErr');
      if (eb) { eb.textContent = 'Account created. Please confirm your email if asked, then login.'; eb.hidden = false; }
      const em = $('#authEmail'); if (em) em.value = email;
    } catch (err) {
      showErr(err.message || 'Something went wrong. Please try again.');
      go.disabled = false; go.textContent = mode === 'signup' ? 'Sign up' : 'Login';
    }
  };
}
async function logout() {
  let ok = true;
  try { await apiPost('/api/auth', { action: 'logout' }); } catch (e) { ok = false; }
  state.user = null; loadGuestState(); renderAuth(); render();
  toast(ok ? 'Logged out. <b>' + GUEST_LABEL + '</b>'
    : 'Logged out on this device, but the server sign-out failed — reloading may restore your session.');
}
async function restoreSession() {
  try {
    const d = await api('/api/auth');
    if (d && d.user) { state.user = d.user; renderAuth(); await loadUserData(); render(); }
  } catch (e) { /* no session / auth service unavailable -> guest mode */ }
  renderAuth();
}
document.addEventListener('click', e => {
  if (!e.target.closest) return;
  if (e.target.closest('[data-open-auth]')) { authModal('login'); return; }
  if (e.target.closest('[data-logout]')) { logout(); return; }
  if (e.target.closest('[data-retry-user]')) loadUserData().then(() => render());
});
async function loadMarket(force) {
  if (state.loading) return;
  state.loading = true;
  try {
    state.market = await api('/api/market?tf=' + encodeURIComponent(state.tf));
    state.marketErr = null;
    renderTicker(); checkAlerts();
  } catch (e) {
    state.marketErr = e.message || 'Could not load market data.';
    if (!state.market) renderTicker();
  } finally { state.loading = false; }
}
function stockMap() {
  const m = new Map();
  if (state.market) (state.market.stocks || []).forEach(s => m.set(s.symbol, s));
  return m;
}
function renderTicker() {
  const el = $('#ticker');
  if (!state.market || !(state.market.indices || []).length) { el.innerHTML = '<span class="muted">Indices unavailable</span>'; return; }
  el.innerHTML = state.market.indices.map(i =>
    '<span class="tick">' + esc(i.name || i.symbol) + ' <b>' + Number(i.price).toLocaleString('en-IN', { maximumFractionDigits: 2 }) + '</b> <span class="' + cls(i.changePct) + '">' + pct(i.changePct) + '</span></span>').join('');
}
function skeletons(n) {
  return '<div class="grid grid2">' + Array.from({ length: n || 4 }, () =>
    '<div class="card"><div class="skel" style="width:45%"></div><div class="skel" style="margin-top:12px"></div><div class="skel" style="margin-top:9px;width:75%"></div><div class="skel" style="margin-top:9px;width:60%"></div></div>').join('') + '</div>';
}
function errorBox(msg, retryFn) {
  return '<div class="error-box" role="alert"><span class="big-ic">' + icon('alert', 'xl') + '</span><h3 class="sec">Market data could not be loaded</h3>' +
    '<p class="muted">' + esc(msg) + '<br>We never show fake prices — please retry. If this persists, the data service may be down.</p>' +
    '<button class="btn" data-retry="' + retryFn + '">Retry</button></div>';
}
function sparkSvg(spark, up) {
  if (!Array.isArray(spark) || spark.length < 2) return '';
  const w = 72, h = 24, min = Math.min(...spark), max = Math.max(...spark), rg = (max - min) || 1;
  const pts = spark.map((v, i) => (i / (spark.length - 1) * w).toFixed(1) + ',' + (h - 2 - (v - min) / rg * (h - 4)).toFixed(1)).join(' ');
  return '<svg class="spark" width="' + w + '" height="' + h + '" aria-hidden="true"><polyline points="' + pts + '" fill="none" stroke="' + (up ? 'var(--green)' : 'var(--red)') + '" stroke-width="1.8"/></svg>';
}
function scoreOf(s) { return state.tf === 'swing' ? num(s.swingScore) : num(s.intradayScore); }
function stockRow(s, rank, bear) {
  const score = scoreOf(s), key = s.symbol + (bear ? ':b' : ':u'), open = state.expanded.has(key);
  return '<div class="stock-row">' +
    '<span class="rank' + (rank <= 3 ? ' top' : '') + '">' + rank + '</span>' +
    '<div style="min-width:0"><a class="sym" href="#/stock/' + encodeURIComponent(s.symbol) + '">' + esc(cleanSym(s.symbol)) + '</a> ' +
    '<span class="pill ' + pillCls(s.changePct) + '">' + pct(s.changePct) + '</span>' +
    '<div class="sub">' + esc(s.name || '') + (s.sector ? ' · ' + esc(s.sector) : '') + '</div>' +
    '<div class="meta-line"><span>Vol ×' + (s.volRatio == null ? '—' : Number(s.volRatio).toFixed(2)) + '</span><span>RSI ' + (s.rsi == null ? '—' : Math.round(s.rsi)) + '</span>' +
    '<span>' + esc(s.trend || '') + '</span><button class="link-btn" data-why="' + esc(key) + '" aria-expanded="' + open + '">Why? ' + (open ? '▴' : '▾') + '</button></div></div>' +
    '<div class="right"><div class="price">' + inr(s.price) + '</div>' + sparkSvg(s.spark, s.changePct >= 0) +
    '<div class="row" style="gap:7px;justify-content:flex-end;margin-top:3px"><span class="scorebar' + (bear ? ' bear' : '') + '"><i style="width:' + Math.max(0, Math.min(100, score || 0)) + '%"></i></span>' +
    '<b class="mono" title="' + (state.tf === 'swing' ? 'Swing' : 'Intraday') + ' score">' + (score == null ? '—' : Math.round(score)) + '</b></div></div>' +
    (open ? '<div class="why"><strong>Why it screens ' + (bear ? 'bearish' : 'bullish') + ':</strong>' +
      ((s.reasons && s.reasons.length) ? '<ul>' + s.reasons.map(r => '<li>' + esc(r) + '</li>').join('') + '</ul>' : '<p class="muted">No detailed reasons supplied.</p>') +
      '<p class="muted" style="margin:6px 0 0">Screening signal only — not a recommendation. <a href="#/stock/' + encodeURIComponent(s.symbol) + '">Open chart →</a></p></div>' : '') +
    '</div>';
}
function boardList(title, icon, list, bear) {
  return '<section class="card" aria-label="' + esc(title) + '"><div class="spread"><h3 class="sec">' + secIc(bear ? 'down' : 'up', bear ? 'r' : 'g') + esc(title) + '</h3>' +
    '<span class="badge">' + (state.tf === 'swing' ? 'SWING' : 'DAY') + ' · TOP ' + (list || []).length + '</span></div>' +
    '<p class="muted" style="margin:2px 0 6px;font-size:13px">Ranked by ' + (state.tf === 'swing' ? 'swing' : 'intraday') + ' score. Tap a symbol for its chart.</p>' +
    ((list && list.length) ? '<div class="stock-list">' + list.map((s, i) => stockRow(s, i + 1, bear)).join('') + '</div>'
      : '<div class="empty">No stocks meet the criteria right now.</div>') + '</section>';
}
function heroHtml() {
  if (store.get('heroDismissed', false)) return '';
  /* Illustration only: generic candles/zones, no symbols, prices or OI. */
  const candles = [[36,196,150,168,188,1],[68,178,128,146,170,1],[100,186,140,150,180,0],[132,168,116,132,160,1],
    [164,150,104,120,144,1],[196,160,118,126,154,0],[228,142,96,110,136,1],[260,124,82,96,118,1],
    [292,134,94,102,128,0],[324,114,70,84,108,1],[356,98,58,70,92,1],[388,108,72,80,102,0],
    [420,88,48,60,82,1],[452,72,36,46,66,1]];
  const chart = '<svg class="term-chart" viewBox="0 0 520 300" role="img" aria-label="Illustration of a candlestick chart with demand and supply order-block zones">' +
    '<defs><linearGradient id="tz" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#12233c"/><stop offset="1" stop-color="#0c1729"/></linearGradient></defs>' +
    '<rect width="520" height="300" rx="12" fill="url(#tz)"/>' +
    [60,120,180,240].map(y => '<line x1="14" y1="' + y + '" x2="506" y2="' + y + '" stroke="#1e3557" stroke-width="1"/>').join('') +
    '<rect x="96" y="150" width="410" height="52" rx="7" fill="rgba(34,197,94,.16)" stroke="rgba(34,197,94,.75)" stroke-dasharray="7 6"/>' +
    '<rect x="300" y="34" width="206" height="42" rx="7" fill="rgba(240,82,79,.14)" stroke="rgba(240,82,79,.7)" stroke-dasharray="7 6"/>' +
    '<text x="106" y="170" fill="#4ade80" font-size="13" font-weight="700">Demand zone</text>' +
    '<text x="402" y="59" fill="#fb8a87" font-size="13" font-weight="700">Supply zone</text>' +
    candles.map(c => { const col = c[5] ? '#22c55e' : '#f0524f';
      return '<line x1="' + c[0] + '" y1="' + c[2] + '" x2="' + c[0] + '" y2="' + c[1] + '" stroke="' + col + '" stroke-width="2.4"/>' +
        '<rect x="' + (c[0] - 9) + '" y="' + c[3] + '" width="18" height="' + (c[4] - c[3]) + '" rx="3" fill="' + col + '"/>' +
        '<rect x="' + (c[0] - 8) + '" y="' + (292 - (c[1] - c[2]) / 2.4) + '" width="16" height="' + ((c[1] - c[2]) / 2.4) + '" rx="2" fill="' + col + '" opacity=".45"/>'; }).join('') +
    '<polyline points="36,182 100,168 164,140 228,124 292,112 356,86 420,68 470,52" fill="none" stroke="#f5c542" stroke-width="3" stroke-linecap="round"/>' +
    '<text x="452" y="42" fill="#ffd97a" font-size="12.5" font-weight="700">EMA</text></svg>';
  const bars = (cls, ws) => '<div class="mini-bars">' + ws.map(w =>
    '<span class="mini-bar ' + cls + '"><i style="width:' + w + '%"></i></span>').join('') + '</div>';
  const gauge = '<svg class="pcr-gauge" viewBox="0 0 120 72" role="img" aria-label="PCR gauge illustration; live PCR needs a licensed option-chain feed">' +
    '<path d="M14 64a50 50 0 0 1 92 0" fill="none" stroke="#33507a" stroke-width="10" stroke-linecap="round"/>' +
    '<path d="M14 64a50 50 0 0 1 34-46" fill="none" stroke="#f0524f" stroke-width="10" stroke-linecap="round"/>' +
    '<path d="M82 24a50 50 0 0 1 24 40" fill="none" stroke="#22c55e" stroke-width="10" stroke-linecap="round"/>' +
    '<line x1="60" y1="64" x2="60" y2="30" stroke="#ffd97a" stroke-width="3.5" stroke-linecap="round"/><circle cx="60" cy="64" r="5" fill="#ffd97a"/>' +
    '<text x="60" y="56" text-anchor="middle" fill="#e8eef5" font-size="15" font-weight="800">—</text></svg>';
  const vb = (tone, ic, label) => '<span class="vbadge"><span class="vb-ic ' + tone + '">' + icon(ic) + '</span>' + label + '</span>';
  const feat = (href, tone, ic, title, sub) => '<a class="hfeat" href="' + href + '"><span class="hf-ic ' + tone + '">' + icon(ic) +
    '</span><span><b>' + title + '</b><small>' + sub + '</small></span></a>';
  return '<section class="hero"><button class="icon-btn close-x" id="heroClose" aria-label="Dismiss introduction">' + icon('x') + '</button>' +
    '<div class="hero-grid"><div>' +
    '<span class="badge warn">' + icon('alert', 'sm') + 'F&amp;O IS HIGH-RISK · EDUCATIONAL · NOT ADVICE</span>' +
    '<h2>F&amp;O first. Setups <span>at a glance.</span></h2>' +
    '<p class="lede">Boards, order-block charts, payoff builder and paper trading for Indian markets — learn before risking a rupee.</p>' +
    '<div class="hero-badges">' + vb('vb-a', 'board', '104 stocks') + vb('vb-g', 'fno', 'F&amp;O desk') +
    vb('vb-b', 'paper', 'Paper ₹10L virtual') + vb('vb-v', 'clock', 'Delayed data') + '</div>' +
    '<div class="hero-cta"><a class="btn" href="#/fno">Open F&amp;O desk</a>' +
    (state.user ? '<span class="muted" style="font-size:13.5px">' + icon('check', 'sm') + SAVED_LABEL + ' · ' + esc(state.user.email) + '</span>'
      : '<button class="btn ghost" data-open-auth>Login / Sign up</button>') + '</div>' +
    '<p class="hero-note">' + icon('risk') + '<span><b>Honest data:</b> delayed spot only. Live OI/option chain needs a licensed feed — never faked here.</span></p>' +
    '</div><div class="term-scene"><div class="terminal">' +
    '<div class="term-head"><span class="term-dot" style="background:#f0524f"></span><span class="term-dot" style="background:#f5c542"></span>' +
    '<span class="term-dot" style="background:#22c55e"></span><span class="term-title">TradeBoard Terminal</span><span class="term-illus">ILLUSTRATION</span></div>' +
    chart +
    '<div class="term-foot"><span class="term-chip">' + icon('layers') + 'Order blocks</span>' +
    '<span class="term-chip">' + icon('payoff') + 'Payoff builder</span>' +
    '<span class="term-chip">' + icon('clock') + 'Delayed spot</span></div>' +
    '<div class="float-card fc-bull"><h4>' + icon('up') + 'Bullish board</h4>' + bars('g', [92, 78, 64]) +
    '<div class="fc-sub">Top-20 ranked · “Why?” on each</div></div>' +
    '<div class="float-card fc-bear"><h4>' + icon('down') + 'Bearish board</h4>' + bars('r', [88, 70, 55]) +
    '<div class="fc-sub">Day &amp; swing scores</div></div>' +
    '<div class="float-card fc-pcr"><h4>' + icon('gauge') + 'PCR</h4>' + gauge +
    '<div class="fc-sub">Needs licensed OI feed</div></div>' +
    '</div></div></div>' +
    '<div class="hero-feats">' +
    feat('#/fno', 'vb-g', 'fno', 'F&amp;O desk', 'Spot, expiries, levels, Greeks &amp; payoff.') +
    feat('#/board', 'vb-a', 'board', 'Bullish / Bearish boards', 'Top-20 day &amp; swing setups, ranked.') +
    feat('#/screener', 'vb-b', 'screener', 'Screener + X-Ray', 'Filter 104 stocks; see strength vs move.') +
    feat('#/paper', 'vb-v', 'paper', 'Paper trading', 'Equity + F&amp;O with virtual ₹10,00,000.') +
    '</div>' +
    '<div class="hero-strip"><span><b>Free ₹0</b> today · Pro coming soon, nothing charged.</span>' +
    '<span>' + (state.user ? icon('check', 'sm') + SAVED_LABEL + '.'
      : icon('data', 'sm') + 'Account = saved in database · guest = this browser only.') + '</span></div>' +
    '</section>';
}
function viewBoard() {
  const m = state.market;
  if (!m && state.marketErr) return heroHtml() + errorBox(state.marketErr, 'market');
  if (!m) return heroHtml() + '<p class="muted">Loading market…</p>' + skeletons(4);
  const b = m.breadth || {}, total = (b.adv || 0) + (b.dec || 0) + (b.unch || 0) || 1;
  const sectors = [...(m.sectors || [])].sort((a, c) => c.changePct - a.changePct);
  const maxSec = Math.max(0.1, ...sectors.map(s => Math.abs(s.changePct || 0)));
  const stocks = m.stocks || [];
  const bullN = stocks.filter(s => (s.changePct || 0) > 0).length, bearN = stocks.filter(s => (s.changePct || 0) < 0).length;
  const lead = sectors[0], lag = sectors[sectors.length - 1];
  const mini = (title, list) => '<section class="card"><h3 class="sec">' + title + '</h3><div class="stock-list">' +
    ((list && list.length) ? list.slice(0, 5).map((s, i) => stockRow(s, i + 1, (s.changePct || 0) < 0)).join('') : '<div class="empty">No data</div>') + '</div></section>';
  return heroHtml() +
    '<div class="spread"><div><h2 class="page">' + pageIc('board') + 'Market Board</h2>' +
    '<p class="muted" style="margin:0">As of ' + fmtDate(m.asOf) + ' · <span class="badge ' + (m.marketOpen ? 'open' : 'closed') + '">' + (m.marketOpen ? '● MARKET OPEN' : '○ MARKET CLOSED') + '</span> ' +
    '<span class="badge warn">DELAYED DATA</span></p>' + (m.note ? '<p class="muted" style="margin:3px 0 0;font-size:13px">' + esc(m.note) + '</p>' : '') + '</div>' +
    '<div class="row"><div class="seg" role="group" aria-label="Timeframe">' +
    '<button data-tf="day" class="' + (state.tf === 'day' ? 'on' : '') + '">Day</button>' +
    '<button data-tf="swing" class="' + (state.tf === 'swing' ? 'on' : '') + '">Swing</button></div>' +
    '<button class="btn ghost sm" id="howScores">How scores work</button></div></div>' +
    (state.marketErr ? '<div class="warn-line" role="alert">Refresh failed (' + esc(state.marketErr) + ') — showing last loaded data from ' + fmtDate(m.asOf) + '.</div>' : '') +
    '<div class="indices">' + (m.indices || []).map(i =>
      '<div class="index-card"><div class="nm">' + esc(i.name || i.symbol) + '</div><div class="pr">' + Number(i.price).toLocaleString('en-IN', { maximumFractionDigits: 2 }) + '</div>' +
      '<span class="pct ' + cls(i.changePct) + '">' + pct(i.changePct) + '</span></div>').join('') + '</div>' +
    '<section class="card" style="margin-bottom:14px"><div class="spread"><h3 class="sec">' + secIc('scale', 'a') + 'Market breadth</h3>' +
    '<span class="mono" style="font-size:13px"><span class="pos">▲ ' + (b.adv || 0) + ' advancing</span> · <span class="muted">■ ' + (b.unch || 0) + ' unchanged</span> · <span class="neg">▼ ' + (b.dec || 0) + ' declining</span></span></div>' +
    '<div class="breadth" role="img" aria-label="' + (b.adv || 0) + ' advancing, ' + (b.dec || 0) + ' declining">' +
    '<i style="width:' + (b.adv || 0) / total * 100 + '%;background:var(--green)"></i><i style="width:' + (b.unch || 0) / total * 100 + '%;background:var(--muted)"></i>' +
    '<i style="width:' + (b.dec || 0) / total * 100 + '%;background:var(--red)"></i></div></section>' +
    '<div class="grid grid2 board-grid" style="align-items:start">' +
    boardList('Strongest Bullish', '', m.bullish, false) + boardList('Strongest Bearish', '', m.bearish, true) +
    '<section class="card"><h3 class="sec">' + secIc('sector', '') + 'Sector flow</h3><p class="muted" style="margin:2px 0 8px;font-size:13px">Average % change by sector</p>' +
    (sectors.length ? sectors.map(s => {
      const w = Math.abs(s.changePct || 0) / maxSec * 50;
      return '<div class="sector-row"><span>' + esc(s.name) + ' <small class="muted">(' + (s.count || 0) + ')</small></span>' +
        '<span class="divbar"><i style="' + (s.changePct >= 0 ? 'left:50%;background:var(--green)' : 'right:50%;background:var(--red)') + ';width:' + w + '%"></i></span>' +
        '<b class="mono ' + cls(s.changePct) + '" style="text-align:right">' + pct(s.changePct, 1) + '</b></div>';
    }).join('') : '<div class="empty">No sector data</div>') + '</section></div>' +
    '<section class="card" style="margin-top:14px"><div class="spread"><div><h3 class="sec">' + secIc('xray', 'v') + 'Market X-Ray</h3>' +
    '<p class="muted" style="margin:2px 0;font-size:13px">Each dot is a stock: x = % change today, y = strength score. Top-right = strong and rising.</p></div>' +
    '<span class="mono" style="font-size:13px"><span class="pos">▲ ' + bullN + ' up</span> · <span class="neg">▼ ' + bearN + ' down</span></span></div>' +
    '<canvas class="chart" id="xray" height="300" aria-label="Scatter plot of stocks by percent change versus strength score"></canvas>' +
    '<div class="legend"><span><span class="dot" style="background:var(--green)"></span>Rising</span><span><span class="dot" style="background:var(--red)"></span>Falling</span>' +
    (lead ? '<span>Leading sector: <b class="pos">' + esc(lead.name) + ' ' + pct(lead.changePct, 1) + '</b></span>' : '') +
    (lag && lag !== lead ? '<span>Lagging sector: <b class="neg">' + esc(lag.name) + ' ' + pct(lag.changePct, 1) + '</b></span>' : '') + '</div></section>' +
    '<div class="grid grid3" style="margin-top:14px">' + mini(secIc('up', 'g') + 'Top gainers', m.gainers) + mini(secIc('down', 'r') + 'Top losers', m.losers) + mini(secIc('bolt', 'a') + 'Most active', m.active) + '</div>' +
    '<div class="grid grid2" style="margin-top:14px">' + mini(secIc('target', 'g') + 'Near 52-week high', m.high52) + mini(secIc('target', 'r') + 'Near 52-week low', m.low52) + '</div>';
}
function drawXray() {
  const cv = $('#xray'); if (!cv || !state.market) return;
  const stocks = (state.market.stocks || []).filter(s => s.changePct != null && s.strengthScore != null);
  const dpr = window.devicePixelRatio || 1, W = cv.clientWidth, H = 300;
  cv.width = W * dpr; cv.height = H * dpr; cv.style.height = H + 'px';
  const x = cv.getContext('2d'); x.scale(dpr, dpr);
  const dark = document.documentElement.dataset.theme !== 'light';
  const pad = { l: 38, r: 14, t: 14, b: 30 };
  const xs = stocks.map(s => s.changePct), xMax = Math.max(2, ...xs.map(Math.abs));
  const X = v => pad.l + (v + xMax) / (2 * xMax) * (W - pad.l - pad.r);
  const Y = v => pad.t + (100 - v) / 100 * (H - pad.t - pad.b);
  x.strokeStyle = dark ? '#223146' : '#d3dee9'; x.fillStyle = dark ? '#94a7bb' : '#5b6f84'; x.font = '11px system-ui';
  [0, 25, 50, 75, 100].forEach(v => { x.beginPath(); x.moveTo(pad.l, Y(v)); x.lineTo(W - pad.r, Y(v)); x.stroke(); x.fillText(v, 12, Y(v) + 4); });
  x.strokeStyle = dark ? '#4a6076' : '#9db2c6'; x.beginPath(); x.moveTo(X(0), pad.t); x.lineTo(X(0), H - pad.b); x.stroke();
  x.fillText('−' + xMax.toFixed(0) + '%', pad.l, H - 10); x.fillText('0%', X(0) - 8, H - 10); x.fillText('+' + xMax.toFixed(0) + '%', W - pad.r - 30, H - 10);
  stocks.forEach(s => {
    x.beginPath(); x.arc(X(s.changePct), Y(Math.max(0, Math.min(100, s.strengthScore))), 3.4, 0, 7);
    x.fillStyle = s.changePct >= 0 ? 'rgba(34,197,94,.75)' : 'rgba(240,82,79,.75)'; x.fill();
  });
  const top = [...stocks].sort((a, b) => (b.strengthScore || 0) - (a.strengthScore || 0)).slice(0, 3);
  x.fillStyle = dark ? '#e8eef5' : '#14202e'; x.font = 'bold 11px system-ui';
  top.forEach(s => x.fillText(cleanSym(s.symbol), X(s.changePct) + 6, Y(s.strengthScore) - 5));
}

function scoresModal() {
  openModal('<div class="spread"><h3>How scores work</h3><button class="icon-btn" onclick="closeModal()" aria-label="Close">' + icon('x') + '</button></div>' +
    '<p class="muted">Every score is 0–100 and built only from the delayed price/volume data shown on this page. Higher = more of that quality right now. They are screening aids, <strong>not predictions or recommendations</strong>.</p>' +
    [['Momentum', 'Recent % change, gap vs previous close, and distance travelled toward the 52-week high.'],
     ['Intraday (Day)', 'Today’s % change, gap, volume ratio vs its average, RSI position and price vs EMA20. Favours stocks moving now with participation.'],
     ['Swing', 'Trend alignment (price vs EMA20/50/200), multi-day momentum, RSI in a healthy zone and proximity to 52-week highs. Favours orderly uptrends (or downtrends, on the bearish board).'],
     ['Strength', 'Blended trend + momentum quality: EMA alignment, RSI, and how close price holds to its 52-week high.'],
     ['Liquidity', 'Traded volume and volume ratio. Higher = easier to enter/exit without moving the price much. Low-liquidity stocks are riskier to trade.'],
     ['RSI', 'Relative Strength Index (0–100). Above ~70 is often called overbought, below ~30 oversold — context matters; strong trends can stay extreme.'],
     ['Volume ratio', 'Today’s volume divided by its recent average. ×2 means twice the usual participation.']]
      .map(r => '<p style="margin:10px 0"><strong>' + r[0] + '.</strong> <span class="muted">' + r[1] + '</span></p>').join('') +
    '<div class="warn-line">A high score can still fall sharply. Always check the chart, news, liquidity and your risk per trade.</div>');
}
function viewScreener() {
  const m = state.market;
  if (!m && state.marketErr) return errorBox(state.marketErr, 'market');
  if (!m) return '<h2 class="page">' + pageIc('screener') + 'Screener</h2>' + skeletons(3);
  const f = state.screen;
  const sectors = [...new Set((m.stocks || []).map(s => s.sector).filter(Boolean))].sort();
  const trends = [...new Set((m.stocks || []).map(s => s.trend).filter(Boolean))].sort();
  let rows = (m.stocks || []).filter(s => {
    if (f.q && !(s.symbol + ' ' + (s.name || '')).toLowerCase().includes(f.q.toLowerCase())) return false;
    if (f.sector && s.sector !== f.sector) return false;
    if (f.trend && s.trend !== f.trend) return false;
    if (f.rsiMin !== '' && (s.rsi == null || s.rsi < +f.rsiMin)) return false;
    if (f.rsiMax !== '' && (s.rsi == null || s.rsi > +f.rsiMax)) return false;
    if (f.minVol !== '' && (s.volRatio == null || s.volRatio < +f.minVol)) return false;
    if (f.near52 && !(s.dist52wHighPct != null && Math.abs(s.dist52wHighPct) <= 5)) return false;
    return true;
  });
  rows.sort((a, b) => {
    const av = a[f.sort], bv = b[f.sort];
    if (typeof av === 'string') return f.dir * av.localeCompare(bv || '');
    return f.dir * ((av ?? -Infinity) - (bv ?? -Infinity));
  });
  const th = (key, label) => '<th><button data-sort="' + key + '" aria-label="Sort by ' + label + '">' + label + (f.sort === key ? (f.dir < 0 ? ' ↓' : ' ↑') : '') + '</button></th>';
  return '<div class="spread"><div><h2 class="page">' + pageIc('screener') + 'Screener</h2><p class="muted" style="margin:0">' + rows.length + ' of ' + (m.stocks || []).length + ' stocks · delayed data as of ' + fmtDate(m.asOf) + '</p></div>' +
    '<button class="btn ghost sm" id="howScores">How scores work</button></div>' +
    '<section class="card" style="margin:14px 0"><div class="filters">' +
    '<label class="f">Search<input id="fQ" type="search" placeholder="Symbol or name…" value="' + esc(f.q) + '"></label>' +
    '<label class="f">Sector<select id="fSector"><option value="">All sectors</option>' + sectors.map(s => '<option' + (f.sector === s ? ' selected' : '') + '>' + esc(s) + '</option>').join('') + '</select></label>' +
    '<label class="f">Trend<select id="fTrend"><option value="">Any trend</option>' + trends.map(s => '<option' + (f.trend === s ? ' selected' : '') + '>' + esc(s) + '</option>').join('') + '</select></label>' +
    '<label class="f">RSI min<input id="fRsiMin" type="number" min="0" max="100" placeholder="0" value="' + esc(f.rsiMin) + '"></label>' +
    '<label class="f">RSI max<input id="fRsiMax" type="number" min="0" max="100" placeholder="100" value="' + esc(f.rsiMax) + '"></label>' +
    '<label class="f">Min volume ratio<input id="fMinVol" type="number" step="0.1" min="0" placeholder="e.g. 1.5" value="' + esc(f.minVol) + '"></label>' +
    '<label class="f">Sort by score<select id="fSort">' +
    [['strengthScore', 'Strength'], ['momentumScore', 'Momentum'], ['intradayScore', 'Intraday'], ['swingScore', 'Swing'], ['liquidityScore', 'Liquidity'], ['changePct', '% change'], ['volume', 'Volume']]
      .map(o => '<option value="' + o[0] + '"' + (f.sort === o[0] ? ' selected' : '') + '>' + o[1] + '</option>').join('') + '</select></label>' +
    '<label class="check"><input type="checkbox" id="fNear52"' + (f.near52 ? ' checked' : '') + '> Near 52W high (≤5%)</label>' +
    '</div></section>' +
    '<section class="card" style="padding:4px 10px"><div class="tbl-wrap"><table class="tbl"><thead><tr>' +
    th('symbol', 'Symbol') + th('price', 'Price') + th('changePct', '% Chg') + th('volRatio', 'Vol ×') + th('rsi', 'RSI') + th('trend', 'Trend') +
    th('strengthScore', 'Strength') + th('momentumScore', 'Mom.') + th('intradayScore', 'Day') + th('swingScore', 'Swing') + '<th>Chart</th><th></th></tr></thead><tbody>' +
    (rows.length ? rows.map(s => '<tr><td><a class="sym" href="#/stock/' + encodeURIComponent(s.symbol) + '">' + esc(cleanSym(s.symbol)) + '</a><div class="sub">' + esc(s.sector || s.name || '') + '</div></td>' +
      '<td class="mono">' + inr(s.price) + '</td><td><span class="pill ' + pillCls(s.changePct) + '">' + pct(s.changePct) + '</span></td>' +
      '<td class="mono">' + (s.volRatio == null ? '—' : '×' + Number(s.volRatio).toFixed(2)) + '</td><td class="mono">' + (s.rsi == null ? '—' : Math.round(s.rsi)) + '</td>' +
      '<td>' + esc(s.trend || '—') + '</td>' +
      [s.strengthScore, s.momentumScore, s.intradayScore, s.swingScore].map(v => '<td class="mono"><b>' + (v == null ? '—' : Math.round(v)) + '</b></td>').join('') +
      '<td>' + sparkSvg(s.spark, s.changePct >= 0) + '</td>' +
      '<td><button class="link-btn" data-watch="' + esc(s.symbol) + '" aria-label="Add ' + esc(cleanSym(s.symbol)) + ' to watchlist">' + icon('watch', 'sm') + '</button></td></tr>').join('')
      : '<tr><td colspan="12"><div class="empty"><span class="big">' + icon('search') + '</span>No stocks match these filters. Loosen a filter and try again.</div></td></tr>') +
    '</tbody></table></div></section>';
}
function emaSeries(closes, period) {
  const k = 2 / (period + 1), out = []; let prev = null;
  closes.forEach((c, i) => { prev = prev == null ? c : c * k + prev * (1 - k); out.push(i >= period - 1 ? prev : null); });
  return out;
}
function drawChart(d) {
  const cv = $('#priceChart'); if (!cv || !d || !(d.candles || []).length) return;
  const candles = d.candles, dpr = window.devicePixelRatio || 1, W = cv.clientWidth, H = 420;
  cv.width = W * dpr; cv.height = H * dpr; cv.style.height = H + 'px';
  const x = cv.getContext('2d'); x.scale(dpr, dpr);
  const dark = document.documentElement.dataset.theme !== 'light';
  const grid = dark ? '#223146' : '#d3dee9', txt = dark ? '#94a7bb' : '#5b6f84';
  const padR = 64, volH = 56, padT = 12, padB = 22, priceH = H - volH - padT - padB;
  let lo = Math.min(...candles.map(c => c.l)), hi = Math.max(...candles.map(c => c.h));
  (d.orderBlocks || []).forEach(o => { lo = Math.min(lo, o.bottom); hi = Math.max(hi, o.top); });
  const padV = (hi - lo) * 0.06 || 1; lo -= padV; hi += padV;
  const Y = v => padT + (hi - v) / (hi - lo) * priceH;
  const step = (W - padR - 8) / candles.length, bw = Math.max(1.5, step * 0.62);
  const X = i => 4 + i * step + step / 2;
  x.font = '11px ui-monospace,monospace';
  for (let i = 0; i <= 5; i++) {
    const v = lo + (hi - lo) * i / 5, y = Y(v);
    x.strokeStyle = grid; x.beginPath(); x.moveTo(0, y); x.lineTo(W - padR, y); x.stroke();
    x.fillStyle = txt; x.fillText(Number(v).toLocaleString('en-IN', { maximumFractionDigits: 0 }), W - padR + 7, y + 4);
  }
  /* order-block zones extending right */
  (d.orderBlocks || []).forEach(o => {
    const idx = candles.findIndex(c => c.t >= o.t);
    const x0 = idx >= 0 ? X(idx) : 4, y1 = Y(o.top), y2 = Y(o.bottom);
    x.fillStyle = o.type === 'demand' ? 'rgba(34,197,94,.16)' : 'rgba(240,82,79,.16)';
    if (o.mitigated) x.globalAlpha = 0.45;
    x.fillRect(x0, y1, W - padR - x0, Math.max(2, y2 - y1));
    x.strokeStyle = o.type === 'demand' ? 'rgba(34,197,94,.65)' : 'rgba(240,82,79,.65)';
    x.strokeRect(x0, y1, W - padR - x0, Math.max(2, y2 - y1)); x.globalAlpha = 1;
    x.fillStyle = o.type === 'demand' ? '#22c55e' : '#f0524f';
    x.fillText((o.type === 'demand' ? 'Demand' : 'Supply') + (o.mitigated ? ' (mitigated)' : ''), Math.min(x0 + 5, W - padR - 105), y1 + 13);
  });
  /* pivot + liquidity dashed levels */
  const levels = [];
  if (d.pivots) [['P', d.pivots.p], ['R1', d.pivots.r1], ['R2', d.pivots.r2], ['S1', d.pivots.s1], ['S2', d.pivots.s2]]
    .forEach(l => { if (l[1] != null) levels.push({ price: l[1], label: l[0], color: '#f5c542' }); });
  (d.liquidity || []).forEach(l => { if (l.price != null) levels.push({ price: l.price, label: l.label || l.type || 'Liquidity', color: '#4da3ff' }); });
  levels.forEach(l => {
    if (l.price < lo || l.price > hi) return;
    const y = Y(l.price); x.strokeStyle = l.color; x.setLineDash([5, 5]);
    x.beginPath(); x.moveTo(0, y); x.lineTo(W - padR, y); x.stroke(); x.setLineDash([]);
    x.fillStyle = l.color; x.fillText(l.label, 6, y - 4);
  });
  /* volume */
  const vmax = Math.max(...candles.map(c => c.v || 0)) || 1, vy = padT + priceH + 8;
  candles.forEach((c, i) => {
    x.fillStyle = c.c >= c.o ? 'rgba(34,197,94,.5)' : 'rgba(240,82,79,.5)';
    const h = (c.v || 0) / vmax * volH; x.fillRect(X(i) - bw / 2, vy + volH - h, bw, h);
  });
  /* candles */
  candles.forEach((c, i) => {
    const up = c.c >= c.o, col = up ? '#22c55e' : '#f0524f';
    x.strokeStyle = col; x.beginPath(); x.moveTo(X(i), Y(c.h)); x.lineTo(X(i), Y(c.l)); x.stroke();
    x.fillStyle = col; const y1 = Y(Math.max(c.o, c.c)), y2 = Y(Math.min(c.o, c.c));
    x.fillRect(X(i) - bw / 2, y1, bw, Math.max(1.4, y2 - y1));
  });
  /* EMA lines computed from closes */
  const closes = candles.map(c => c.c);
  [[20, '#f5c542'], [50, '#4da3ff'], [200, '#c084fc']].forEach(cfg => {
    const s = emaSeries(closes, cfg[0]); x.strokeStyle = cfg[1]; x.lineWidth = 1.5; x.beginPath(); let started = false;
    s.forEach((v, i) => { if (v == null) return; if (!started) { x.moveTo(X(i), Y(v)); started = true; } else x.lineTo(X(i), Y(v)); });
    x.stroke(); x.lineWidth = 1;
  });
  x.fillStyle = txt;
  const first = candles[0], last = candles[candles.length - 1];
  const dstr = t => { const dd = new Date(t); return isNaN(dd) ? '' : dd.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: '2-digit' }); };
  x.fillText(dstr(first.t), 4, H - 6);
  const lt = dstr(last.t); x.fillText(lt, W - padR - x.measureText(lt).width, H - 6);
}
function scoreLines(scores) {
  if (!scores) return '<p class="muted">Scores unavailable.</p>';
  return [['Momentum', scores.momentum], ['Swing', scores.swing], ['Intraday', scores.intraday], ['Strength', scores.strength], ['Liquidity', scores.liquidity]]
    .map(r => '<div class="score-line"><span>' + r[0] + '</span><span class="scorebar"><i style="width:' + Math.max(0, Math.min(100, r[1] || 0)) + '%"></i></span><b class="mono">' + (r[1] == null ? '—' : Math.round(r[1])) + '</b></div>').join('');
}
function viewStock(symbol) {
  const d = state.detail;
  if (state.detailErr && (!d || d.symbol !== symbol)) return '<p><a href="#/board">← Board</a></p>' + errorBox(state.detailErr, 'stock:' + symbol);
  if (!d || d.symbol !== symbol) return '<p><a href="#/board">← Board</a></p><h2 class="page">' + esc(cleanSym(symbol)) + '</h2><p class="muted">Loading chart…</p>' + skeletons(2);
  const st = d.stats || {}, ind = d.indicators || {}, macd = ind.macd || {};
  const watched = state.watchlist.includes(d.symbol);
  const stat = (lb, vl) => '<div class="stat"><div class="lb">' + lb + '</div><div class="vl">' + vl + '</div></div>';
  return '<p style="margin:0 0 6px"><a href="#/board">← Board</a> · <a href="#/screener">Screener</a></p>' +
    '<div class="spread"><div><h2 class="page">' + esc(cleanSym(d.symbol)) + ' <span class="pill ' + pillCls(d.changePct) + '">' + pct(d.changePct) + '</span></h2>' +
    '<p class="muted" style="margin:0">' + esc(d.name || '') + (d.sector ? ' · ' + esc(d.sector) : '') + ' · delayed as of ' + fmtDate(d.asOf) + '</p></div>' +
    '<div class="right"><div style="font-size:30px;font-weight:850" class="mono">' + inr(d.price) + '</div><span class="badge warn">DELAYED</span></div></div>' +
    '<div class="row" style="margin:14px 0"><button class="btn ghost sm" data-watch="' + esc(d.symbol) + '">' + (watched ? icon('star-fill', 'sm') + 'In watchlist' : icon('watch', 'sm') + 'Add to watchlist') + '</button>' +
    '<button class="btn green sm" data-trade="buy:' + esc(d.symbol) + '">Paper buy</button>' +
    '<button class="btn red sm" data-trade="sell:' + esc(d.symbol) + '">Paper sell</button>' +
    '<button class="btn ghost sm" data-alert="' + esc(d.symbol) + '">' + icon('bell', 'sm') + 'Set alert</button>' +
    '<span style="flex:1"></span><div class="seg range-seg" role="group" aria-label="Chart range">' +
    [['1mo', '1M'], ['3mo', '3M'], ['6mo', '6M'], ['1y', '1Y']].map(r =>
      '<button data-range="' + r[0] + '" class="' + (state.detailRange === r[0] ? 'on' : '') + '">' + r[1] + '</button>').join('') + '</div></div>' +
    '<canvas class="chart" id="priceChart" height="420" aria-label="Candlestick chart for ' + esc(cleanSym(d.symbol)) + ' with EMA lines, order block zones and pivot levels"></canvas>' +
    '<div class="legend"><span><span class="dot" style="background:#f5c542"></span>EMA20</span><span><span class="dot" style="background:#4da3ff"></span>EMA50</span>' +
    '<span><span class="dot" style="background:#c084fc"></span>EMA200</span><span><span class="dot" style="background:rgba(34,197,94,.6)"></span>Demand order block</span>' +
    '<span><span class="dot" style="background:rgba(240,82,79,.6)"></span>Supply order block</span><span>┄ Pivots (amber) · Liquidity (blue)</span></div>' +
    '<div class="grid grid2" style="margin-top:14px;align-items:start">' +
    '<section class="card"><h3 class="sec">' + secIc('data', '') + 'Stats</h3><div class="stat-grid" style="margin-top:10px">' +
    stat('Day high', inr(st.dayHigh)) + stat('Day low', inr(st.dayLow)) + stat('Prev close', inr(st.prevClose)) +
    stat('Volume', volFmt(st.volume)) + stat('52W high', inr(st.week52High)) + stat('52W low', inr(st.week52Low)) + '</div>' +
    '<h3 class="sec" style="margin-top:18px">' + secIc('gauge', 'v') + 'Indicators</h3><div class="stat-grid" style="margin-top:10px">' +
    stat('RSI', ind.rsi == null ? '—' : Number(ind.rsi).toFixed(1)) +
    stat('MACD', macd.macd == null ? '—' : Number(macd.macd).toFixed(2)) +
    stat('MACD signal', macd.signal == null ? '—' : Number(macd.signal).toFixed(2)) +
    stat('MACD hist', macd.hist == null ? '—' : Number(macd.hist).toFixed(2)) +
    stat('EMA20', inr(ind.ema20)) + stat('EMA50', inr(ind.ema50)) + stat('EMA200', inr(ind.ema200)) +
    stat('ATR', ind.atr == null ? '—' : Number(ind.atr).toFixed(2)) + '</div>' +
    (d.pivots ? '<h3 class="sec" style="margin-top:18px">Pivot levels</h3><div class="stat-grid" style="margin-top:10px">' +
      stat('R2', inr(d.pivots.r2)) + stat('R1', inr(d.pivots.r1)) + stat('Pivot', inr(d.pivots.p)) + stat('S1', inr(d.pivots.s1)) + stat('S2', inr(d.pivots.s2)) + '</div>' : '') +
    '</section>' +
    '<section class="card"><div class="spread"><h3 class="sec">' + secIc('xray', 'a') + 'Score breakdown</h3><button class="link-btn" id="howScores">How scores work</button></div>' + scoreLines(d.scores) +
    '<h3 class="sec" style="margin-top:16px">Why it screens this way</h3>' +
    ((d.reasons && d.reasons.length) ? '<ul style="margin:6px 0;padding-left:19px">' + d.reasons.map(r => '<li>' + esc(r) + '</li>').join('') + '</ul>' : '<p class="muted">No reasons supplied.</p>') +
    '<h3 class="sec" style="margin-top:16px">' + secIc('layers', 'g') + 'Order blocks</h3>' +
    ((d.orderBlocks && d.orderBlocks.length) ? d.orderBlocks.map(o =>
      '<div class="sector-row"><span><span class="pill ' + (o.type === 'demand' ? 'up' : 'down') + '">' + esc(o.type) + '</span> ' + inr(o.bottom) + ' – ' + inr(o.top) + '</span>' +
      '<span class="muted">' + fmtDate(o.t) + '</span><b class="mono" style="text-align:right">' + (o.mitigated ? 'mitigated' : 'fresh') + (o.strength != null ? ' · ' + Math.round(o.strength) : '') + '</b></div>').join('')
      : '<p class="muted">No order blocks detected in this range.</p>') +
    '<h3 class="sec" style="margin-top:16px">' + secIc('bolt', 'a') + 'Liquidity levels</h3>' +
    ((d.liquidity && d.liquidity.length) ? d.liquidity.map(l =>
      '<div class="sector-row"><span>' + esc(l.label || l.type || 'Level') + '</span><span></span><b class="mono" style="text-align:right">' + inr(l.price) + '</b></div>').join('')
      : '<p class="muted">No liquidity levels supplied.</p>') +
    '<div class="warn-line">Zones and levels are educational references from delayed data — price may not react there. Not a recommendation to buy or sell.</div>' +
    '</section></div>';
}
async function loadStock(symbol) {
  state.detailErr = null;
  try {
    state.detail = await api('/api/stock?symbol=' + encodeURIComponent(symbol) + '&range=' + encodeURIComponent(state.detailRange));
  } catch (e) { state.detailErr = e.message; }
  render();
}

/* ---------- Watchlist & alerts ---------- */
async function toggleWatch(symbol) {
  const i = state.watchlist.indexOf(symbol);
  if (state.user) {
    try {
      await syncFromResponse(await userPost({ action: i >= 0 ? 'watch_remove' : 'watch_add', symbol }));
      toast((i >= 0 ? 'Removed <b>' : icon('star-fill', 'sm') + 'Added <b>') + esc(cleanSym(symbol)) + '</b> ' +
        (i >= 0 ? 'from' : 'to') + ' watchlist <span class="muted">(' + SAVED_LABEL.toLowerCase() + ')</span>');
    } catch (e) { if (state.user) toast('Could not update watchlist: ' + esc(e.message)); }
    render(); return;
  }
  if (i >= 0) { state.watchlist.splice(i, 1); toast('Removed <b>' + esc(cleanSym(symbol)) + '</b> from watchlist'); }
  else { state.watchlist.push(symbol); toast(icon('star-fill', 'sm') + 'Added <b>' + esc(cleanSym(symbol)) + '</b> to watchlist' + guestPromptSuffix()); }
  saveWatch(); render();
}
function checkAlerts() {
  const map = stockMap(); let changed = false;
  state.alerts.forEach(a => {
    if (a.triggered) return;
    /* Server alerts have no "triggered" write endpoint: remember fired ids
       for this session only, the database row itself is untouched. */
    if (state.user && state.firedAlerts.has(String(a.id))) return;
    const s = map.get(a.symbol); if (!s || s.price == null) return;
    let hit = false, desc = '';
    if (a.type === 'above' && s.price >= a.value) { hit = true; desc = 'crossed above ' + inr(a.value); }
    if (a.type === 'below' && s.price <= a.value) { hit = true; desc = 'fell below ' + inr(a.value); }
    if (a.type === 'move' && s.changePct != null && Math.abs(s.changePct) >= Math.abs(a.value)) { hit = true; desc = 'moved ' + pct(s.changePct) + ' today'; }
    if (hit) {
      if (state.user) state.firedAlerts.add(String(a.id));
      else { a.triggered = true; a.triggeredAt = new Date().toISOString(); changed = true; }
      notify(cleanSym(a.symbol) + ' alert (delayed data)', cleanSym(a.symbol) + ' ' + desc + ' · delayed price ' + inr(s.price));
    }
  });
  if (changed && !state.user) saveWatch();
}
function alertModal(symbol) {
  const s = stockMap().get(symbol) || (state.detail && state.detail.symbol === symbol ? state.detail : null);
  openModal('<div class="spread"><h3>Set alert — ' + esc(cleanSym(symbol)) + '</h3><button class="icon-btn" onclick="closeModal()" aria-label="Close">' + icon('x') + '</button></div>' +
    '<p class="muted">Alerts are checked on each data refresh against <strong>delayed</strong> prices — they can fire late. Current delayed price: <b>' + inr(s && s.price) + '</b></p>' +
    (state.user ? '<p class="muted">' + icon('check', 'sm') + SAVED_LABEL + '.</p>'
      : '<p class="muted"><b>' + GUEST_LABEL + '</b> <button class="link-btn" data-open-auth>Login / Sign up</button></p>') +
    '<div class="stack"><label class="f">Condition<select id="alType"><option value="above">Price rises above</option><option value="below">Price falls below</option><option value="move">% move today reaches (±)</option></select></label>' +
    '<label class="f">Value (₹ or %)<input id="alValue" type="number" step="any" value="' + (s && s.price ? Math.round(s.price) : '') + '"></label>' +
    '<button class="btn" id="alSave">Save alert</button>' +
    ('Notification' in window && Notification.permission === 'default' ? '<button class="btn ghost" id="alNotif">Enable browser notifications</button>' : '') + '</div>');
  $('#alSave').onclick = async () => {
    const v = parseFloat($('#alValue').value), type = $('#alType').value;
    if (isNaN(v)) { toast('Enter a valid value'); return; }
    if (state.user) {
      const btn = $('#alSave'); btn.disabled = true; btn.textContent = 'Saving…';
      try {
        let resp = await userPost({ action: 'alert_add', symbol, kind: type === 'move' ? 'pct' : type, threshold: v });
        if (!state.watchlist.includes(symbol)) resp = await userPost({ action: 'watch_add', symbol });
        await syncFromResponse(resp);
        closeModal();
        toast(icon('bell', 'sm') + 'Alert saved for <b>' + esc(cleanSym(symbol)) + '</b> (delayed-data based, ' + SAVED_LABEL.toLowerCase() + ')');
        render();
      } catch (e) {
        if (state.user) { toast('Could not save alert: ' + esc(e.message)); btn.disabled = false; btn.textContent = 'Save alert'; }
      }
      return;
    }
    state.alerts.push({ id: Date.now(), symbol, type, value: v, triggered: false });
    if (!state.watchlist.includes(symbol)) state.watchlist.push(symbol);
    saveWatch(); closeModal();
    toast(icon('bell', 'sm') + 'Alert saved for <b>' + esc(cleanSym(symbol)) + '</b> (delayed-data based)' + guestPromptSuffix());
    render();
  };
  const nb = $('#alNotif'); if (nb) nb.onclick = () => Notification.requestPermission().then(() => closeModal());
}
function viewWatchlist() {
  const m = state.market, map = stockMap();
  const rows = state.watchlist.map(sym => map.get(sym) || { symbol: sym });
  return '<h2 class="page">' + pageIc('watch') + 'Watchlist &amp; Alerts</h2>' + accountBannerHtml() +
    '<p class="muted">Alerts check delayed prices on every refresh (auto every 60s in market hours) — they may fire late.</p>' +
    (state.marketErr && !m ? errorBox(state.marketErr, 'market') : '') +
    (rows.length ? '<section class="card" style="padding:6px 14px"><div class="stock-list">' + rows.map((s, i) =>
      s.price != null ? '<div class="stock-row">' + '<span class="rank">' + (i + 1) + '</span><div><a class="sym" href="#/stock/' + encodeURIComponent(s.symbol) + '">' + esc(cleanSym(s.symbol)) + '</a> ' +
        '<span class="pill ' + pillCls(s.changePct) + '">' + pct(s.changePct) + '</span><div class="sub">' + esc(s.name || s.sector || '') + '</div>' +
        '<div class="meta-line"><span>RSI ' + (s.rsi == null ? '—' : Math.round(s.rsi)) + '</span><span>Vol ×' + (s.volRatio == null ? '—' : Number(s.volRatio).toFixed(2)) + '</span>' +
        '<button class="link-btn" data-alert="' + esc(s.symbol) + '">' + icon('bell', 'sm') + 'Alert</button><button class="link-btn" data-watch="' + esc(s.symbol) + '">Remove</button></div></div>' +
        '<div class="right"><div class="price">' + inr(s.price) + '</div>' + sparkSvg(s.spark, s.changePct >= 0) + '</div></div>'
        : '<div class="stock-row"><span class="rank">' + (i + 1) + '</span><div><span class="sym">' + esc(cleanSym(s.symbol)) + '</span><div class="sub">Not in current market data</div></div>' +
          '<button class="link-btn" data-watch="' + esc(s.symbol) + '">Remove</button></div>').join('') + '</div></section>'
      : '<section class="card empty"><span class="big">' + icon('watch') + '</span>Your watchlist is empty.<br>Tap the star in the <a href="#/screener">Screener</a> or “Add to watchlist” on any stock.</section>') +
    '<section class="card" style="margin-top:14px"><h3 class="sec">' + secIc('bell', 'a') + 'Alerts (delayed-data based)</h3>' +
    (state.alerts.length ? state.alerts.map(a =>
      '<div class="sector-row"><span><a class="sym" href="#/stock/' + encodeURIComponent(a.symbol) + '">' + esc(cleanSym(a.symbol)) + '</a> ' +
      (a.type === 'move' ? 'moves ±' + a.value + '%' : a.type + ' ' + inr(a.value)) +
      (a.triggered ? ' <span class="badge warn">' + (state.user ? 'INACTIVE' : 'TRIGGERED ' + fmtDate(a.triggeredAt)) + '</span>' : ' <span class="badge open">ACTIVE</span>') + '</span>' +
      '<span></span><span class="right">' + (a.triggered && !state.user ? '<button class="link-btn" data-rearm="' + a.id + '">Re-arm</button>' : '') +
      '<button class="link-btn" data-delalert="' + a.id + '">Delete</button></span></div>').join('')
      : '<p class="muted">No alerts yet. Open a stock and tap “Set alert”.</p>') + '</section>';
}
/* ---------- Paper trading (equity + F&O) ---------- */
function priceOf(symbol) {
  const s = stockMap().get(symbol);
  if (s && s.price != null) return s.price;
  if (state.detail && state.detail.symbol === symbol) return state.detail.price;
  if (state.fno && state.fno.symbol === symbol && state.fno.spot) return state.fno.spot.price;
  return null;
}
function tradeModal(side, symbol) {
  const price = priceOf(symbol);
  const pos = state.paper.positions[symbol];
  openModal('<div class="spread"><h3>Paper ' + side + ' — ' + esc(cleanSym(symbol)) + '</h3><button class="icon-btn" onclick="closeModal()" aria-label="Close">' + icon('x') + '</button></div>' +
    '<p class="muted">Paper trading — virtual money, no real orders placed. Fills at the latest <strong>delayed</strong> price: <b>' + inr(price) + '</b>' +
    (pos ? '<br>You hold ' + pos.qty + ' @ avg ' + inr(pos.avg) : '') + '<br>Cash available: <b>' + inr0(state.paper.cash) + '</b></p>' +
    (state.user ? '<p class="muted">' + icon('check', 'sm') + SAVED_LABEL + ' — the server validates cash/positions.</p>'
      : '<p class="muted"><b>' + GUEST_LABEL + '</b> <button class="link-btn" data-open-auth>Login / Sign up</button></p>') +
    '<div class="stack"><label class="f">Quantity<input id="trQty" type="number" min="1" step="1" value="10"></label>' +
    '<label class="f">Journal note (why this trade?)<input id="trNote" type="text" placeholder="e.g. Breakout + volume, stop below EMA20"></label>' +
    '<div class="mono muted" id="trValue"></div>' +
    '<button class="btn ' + (side === 'buy' ? 'green' : 'red') + '" id="trGo">Confirm paper ' + side + '</button></div>');
  const upd = () => { const q = +$('#trQty').value || 0; $('#trValue').textContent = price ? 'Value ≈ ' + inr0(q * price) : 'No price available'; };
  $('#trQty').oninput = upd; upd();
  $('#trGo').onclick = async () => {
    const qty = Math.floor(+$('#trQty').value), note = $('#trNote').value.trim();
    if (!price) { toast('No delayed price available for this symbol right now.'); return; }
    if (!qty || qty <= 0) { toast('Enter a quantity above 0'); return; }
    if (state.user) {
      const btn = $('#trGo'); btn.disabled = true; btn.textContent = 'Saving to your account…';
      try {
        const resp = await userPost({ action: 'paper_trade', symbol, instrument: 'equity', side, qty, price, note, meta: {} });
        await syncFromResponse(resp);
        closeModal();
        toast('Paper ' + side + ' done: <b>' + qty + ' × ' + esc(cleanSym(symbol)) + '</b> @ ' + inr(price) +
          ' (delayed, ' + SAVED_LABEL.toLowerCase() + ')');
        render();
      } catch (e) {
        if (state.user) {
          toast('Paper trade rejected: ' + esc(e.message));
          btn.disabled = false; btn.textContent = 'Confirm paper ' + side;
        }
      }
      return;
    }
    const p = state.paper, cost = qty * price; let tradePnl;
    if (side === 'buy') {
      if (cost > p.cash) { toast('Not enough paper cash (' + inr0(p.cash) + ' available)'); return; }
      p.cash -= cost;
      const cur = p.positions[symbol] || { qty: 0, avg: 0 };
      cur.avg = (cur.avg * cur.qty + cost) / (cur.qty + qty); cur.qty += qty; p.positions[symbol] = cur;
    } else {
      const cur = p.positions[symbol];
      if (!cur || cur.qty < qty) { toast('You hold ' + (cur ? cur.qty : 0) + ' — cannot paper-sell ' + qty + ' (no shorting in equity paper)'); return; }
      tradePnl = (price - cur.avg) * qty; p.cash += cost; p.realised += tradePnl; cur.qty -= qty;
      if (cur.qty === 0) delete p.positions[symbol];
    }
    p.trades.unshift({ id: Date.now(), t: new Date().toISOString(), kind: 'equity', side, symbol, qty, price, note, pnl: tradePnl });
    savePaper(); closeModal();
    toast('Paper ' + side + ' done: <b>' + qty + ' × ' + esc(cleanSym(symbol)) + '</b> @ ' + inr(price) + ' (delayed)' + guestPromptSuffix());
    render();
  };
}
function paperSummary() {
  /* Logged in: equity / realised / unrealised come from the server response. */
  if (state.user && state.serverPaper) {
    const sp = state.serverPaper;
    let invested = 0, current = 0;
    (sp.positions || []).forEach(pos => {
      invested += (pos.avgPrice || 0) * (pos.qty || 0);
      current += (pos.ltp != null ? pos.ltp : pos.avgPrice || 0) * (pos.qty || 0);
    });
    const unreal = sp.unrealisedPnl || 0, realised = sp.realisedPnl || 0;
    return {
      invested, current, unreal, fnoMtm: 0, realised,
      equity: sp.equity != null ? sp.equity : (sp.cash || 0) + current,
      totalPnl: realised + unreal
    };
  }
  const p = state.paper; let invested = 0, current = 0, unreal = 0;
  Object.entries(p.positions).forEach(([sym, pos]) => {
    const pr = priceOf(sym); invested += pos.avg * pos.qty;
    if (pr != null) { current += pr * pos.qty; unreal += (pr - pos.avg) * pos.qty; } else current += pos.avg * pos.qty;
  });
  /* F&O MTM (estimates / spot proxy) */
  let fnoMtm = 0, fnoValue = 0;
  (p.fnoPositions || []).forEach(pos => { fnoMtm += fnoPnl(pos); fnoValue += fnoContribution(pos); });
  return { invested, current, unreal, fnoMtm, realised: p.realised + (p.fnoRealised || 0), equity: p.cash + current + fnoValue, totalPnl: p.realised + unreal + fnoMtm + (p.fnoRealised || 0) };
}
function todayPaperPnl() {
  const today = new Date().toDateString(); let sum = 0;
  /* realised today from journal (sell/close trades carry pnl when recorded) + open unrealised */
  state.paper.trades.forEach(t => { const d = new Date(t.t); if (!isNaN(d) && d.toDateString() === today && typeof t.pnl === 'number') sum += t.pnl; });
  const s = paperSummary(); return sum + s.unreal + s.fnoMtm;
}
function viewPaper() {
  const p = state.paper, s = paperSummary();
  const kpi = (lb, vl, sub) => '<div class="kpi"><div class="lb">' + lb + '</div><div class="vl">' + vl + '</div><div class="muted" style="font-size:12px">' + (sub || '') + '</div></div>';
  /* Logged in: equity rows (qty/avg/LTP/P&L) come straight from the server. */
  const serverEq = state.user && state.serverPaper
    ? (state.serverPaper.positions || []).filter(pos => !pos.instrument || pos.instrument === 'equity') : null;
  const equityHtml = serverEq
    ? (serverEq.length ? '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Symbol</th><th>Qty</th><th>Avg price</th><th>LTP (delayed)</th><th>P&L</th><th></th></tr></thead><tbody>' +
      serverEq.map(pos => '<tr><td><a class="sym" href="#/stock/' + encodeURIComponent(pos.symbol) + '">' + esc(cleanSym(pos.symbol)) + '</a></td>' +
        '<td class="mono">' + pos.qty + '</td><td class="mono">' + inr(pos.avgPrice) + '</td><td class="mono">' + inr(pos.ltp) + '</td>' +
        '<td class="mono ' + cls(pos.pnl) + '"><b>' + inr0(pos.pnl) + '</b></td>' +
        '<td>' + (pos.qty > 0 ? '<button class="btn red sm" data-trade="sell:' + esc(pos.symbol) + '">Sell</button>'
          : pos.qty < 0 ? '<button class="btn green sm" data-trade="buy:' + esc(pos.symbol) + '">Buy to cover</button>' : '') + '</td></tr>').join('') +
      '</tbody></table></div>'
      : '<div class="empty"><span class="big">' + icon('paper') + '</span>No equity positions. Open a stock and tap “Paper buy”.</div>')
    : (Object.entries(p.positions).length ? '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Symbol</th><th>Qty</th><th>Avg</th><th>Delayed price</th><th>P&L</th><th></th></tr></thead><tbody>' +
      Object.entries(p.positions).map(([sym, pos]) => { const pr = priceOf(sym), pnl = pr == null ? null : (pr - pos.avg) * pos.qty;
        return '<tr><td><a class="sym" href="#/stock/' + encodeURIComponent(sym) + '">' + esc(cleanSym(sym)) + '</a></td><td class="mono">' + pos.qty + '</td>' +
        '<td class="mono">' + inr(pos.avg) + '</td><td class="mono">' + inr(pr) + '</td>' +
        '<td class="mono ' + cls(pnl) + '"><b>' + inr0(pnl) + '</b></td>' +
        '<td><button class="btn red sm" data-trade="sell:' + esc(sym) + '">Sell</button></td></tr>'; }).join('') + '</tbody></table></div>'
      : '<div class="empty"><span class="big">' + icon('paper') + '</span>No equity positions. Open a stock and tap “Paper buy”.</div>');
  return '<h2 class="page">' + pageIc('paper') + 'Paper Trading</h2>' + accountBannerHtml() +
    '<div class="warn-line" style="margin:8px 0 14px"><strong>Paper trading — virtual money, no real orders placed.</strong> Fills use delayed prices. Futures use spot as a labelled proxy; options are Black-Scholes estimates. Margin estimates not shown — check broker; paper only.</div>' +
    '<div class="kpis">' + kpi('Portfolio value (equity)', inr0(s.equity), 'started ' + inr0(START_CASH)) + kpi('Cash', inr0(p.cash)) +
    kpi('Unrealised P&L', '<span class="' + cls(s.unreal + s.fnoMtm) + '">' + inr0(s.unreal + s.fnoMtm) + '</span>', state.user ? 'from server positions' : 'equity + F&O MTM') +
    kpi('Realised P&L', '<span class="' + cls(s.realised) + '">' + inr0(s.realised) + '</span>') +
    kpi('Total P&L', '<span class="' + cls(s.totalPnl) + '">' + inr0(s.totalPnl) + '</span>', pct(s.totalPnl / START_CASH * 100)) + '</div>' +
    '<div class="row" style="margin-bottom:14px"><a class="btn sm" href="#/fno">Trade F&O (paper)</a><a class="btn ghost sm" href="#/screener">Find equity setups</a>' +
    '<span style="flex:1"></span><button class="btn ghost sm" id="paperReset">Reset to ₹10,00,000</button></div>' +
    '<section class="card"><h3 class="sec">' + secIc('chart', 'g') + 'Equity positions</h3>' + equityHtml + '</section>' +
    '<section class="card" style="margin-top:14px"><h3 class="sec">' + secIc('fno', 'a') + 'F&O positions <span class="badge warn">ESTIMATES / SPOT PROXY</span></h3>' + fnoPositionsHtml() + '</section>' +
    '<section class="card" style="margin-top:14px"><h3 class="sec">' + secIc('journal', 'v') + 'Trade journal</h3>' +
    (p.trades.length ? p.trades.map(t =>
      '<div class="sector-row" style="grid-template-columns:1fr auto"><span><span class="pill ' + (t.side === 'buy' || t.side === 'long' ? 'up' : 'down') + '">' + esc(String(t.side || '').toUpperCase()) + '</span> ' +
      '<b>' + esc(t.label || cleanSym(t.symbol)) + '</b> <span class="muted">' + esc(t.kind || 'equity') + ' · ' + (t.lots ? t.lots + ' lot(s)' : (t.qty || '')) + ' @ ' + inr(t.price) + ' · ' + fmtDate(t.t) + '</span>' +
      (t.note ? '<div class="muted" style="font-size:13px">“' + esc(t.note) + '”</div>' : '') + '</span>' +
      '<b class="mono ' + cls(t.pnl) + '">' + (typeof t.pnl === 'number' ? inr0(t.pnl) : '') + '</b></div>').join('')
      : '<p class="muted">No paper trades yet. Your journal — with the reason for each trade — will appear here.</p>') + '</section>';
}

/* ---------- F&O: Black-Scholes (client-side estimate) ---------- */
const LOT_SIZES = { NIFTY: 25, BANKNIFTY: 15, FINNIFTY: 25, MIDCPNIFTY: 50 };
const FNO_INDICES = ['NIFTY', 'BANKNIFTY', 'FINNIFTY', 'MIDCPNIFTY'];
function normCdf(x) {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989423 * Math.exp(-x * x / 2);
  let p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return x > 0 ? 1 - p : p;
}
function bsPrice(spot, strike, days, ivPct, type) {
  const T = Math.max(days, 0) / 365, sig = Math.max(ivPct, 0.1) / 100, r = 0.065;
  if (T <= 0) return { price: Math.max(0, type === 'CE' ? spot - strike : strike - spot), delta: type === 'CE' ? (spot > strike ? 1 : 0) : (spot < strike ? -1 : 0), gamma: 0, theta: 0, vega: 0 };
  const d1 = (Math.log(spot / strike) + (r + sig * sig / 2) * T) / (sig * Math.sqrt(T));
  const d2 = d1 - sig * Math.sqrt(T);
  const pdf = Math.exp(-d1 * d1 / 2) / Math.sqrt(2 * Math.PI);
  const disc = Math.exp(-r * T);
  const price = type === 'CE' ? spot * normCdf(d1) - strike * disc * normCdf(d2)
    : strike * disc * normCdf(-d2) - spot * normCdf(-d1);
  const delta = type === 'CE' ? normCdf(d1) : normCdf(d1) - 1;
  const gamma = pdf / (spot * sig * Math.sqrt(T));
  const thetaYr = -(spot * pdf * sig) / (2 * Math.sqrt(T)) - (type === 'CE' ? 1 : -1) * r * strike * disc * normCdf(type === 'CE' ? d2 : -d2);
  const vega = spot * pdf * Math.sqrt(T) / 100; /* per 1% IV */
  return { price: Math.max(0, price), delta, gamma, theta: thetaYr / 365, vega };
}
async function bsEstimate(spot, strike, days, iv, type) {
  try {
    const d = await api('/api/fno?calc=bs&spot=' + spot + '&strike=' + strike + '&days=' + days + '&iv=' + iv + '&type=' + type);
    if (d && d.price != null) return d;
  } catch (e) { /* fall back to local Black-Scholes */ }
  return Object.assign(bsPrice(spot, strike, days, iv, type), { estimate: true, local: true });
}
function computedExpiries() {
  const out = [], d = new Date(); d.setHours(0, 0, 0, 0);
  const add = dt => { const s = dt.toISOString().slice(0, 10); if (!out.includes(s)) out.push(s); };
  let cur = new Date(d);
  while (out.length < 4) { cur.setDate(cur.getDate() + 1); if (cur.getDay() === 4) add(new Date(cur)); } /* Thursdays */
  for (let m = 0; m < 3; m++) {
    const last = new Date(d.getFullYear(), d.getMonth() + m + 1, 0);
    while (last.getDay() !== 4) last.setDate(last.getDate() - 1);
    if (last > d) add(last);
  }
  return out.sort();
}
const expLabel = iso => { const d = new Date(iso + 'T00:00:00'); return isNaN(d) ? iso : d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }); };
const daysTo = iso => Math.max(0, Math.ceil((new Date(iso + 'T15:30:00') - Date.now()) / 86400000));
function spotOfFno(symbol) {
  if (state.fno && state.fno.symbol === symbol && state.fno.spot) return state.fno.spot.price;
  const map = stockMap();
  const s = map.get(symbol) || map.get(symbol + '.NS');
  if (s) return s.price;
  if (state.market) {
    const idx = (state.market.indices || []).find(i => (i.name || '').toUpperCase().replace(/\s/g, '').includes(symbol) || (i.symbol || '').toUpperCase().includes(symbol));
    if (idx) return idx.price;
  }
  return null;
}
function fnoOptionValue(pos) {
  const spot = spotOfFno(pos.symbol); if (spot == null) return pos.premium;
  return bsPrice(spot, pos.strike, daysTo(pos.expiry), pos.iv || 14, pos.optType).price;
}
function fnoPnl(pos) {
  const qty = pos.lots * pos.lotSize;
  if (pos.kind === 'future') {
    const spot = spotOfFno(pos.symbol); if (spot == null) return 0;
    return (pos.side === 'long' ? 1 : -1) * (spot - pos.entrySpot) * qty;
  }
  const now = fnoOptionValue(pos);
  return (pos.side === 'buy' ? 1 : -1) * (now - pos.premium) * qty;
}
function fnoContribution(pos) {
  const qty = pos.lots * pos.lotSize;
  if (pos.kind === 'future') return fnoPnl(pos);
  const now = fnoOptionValue(pos);
  return (pos.side === 'buy' ? 1 : -1) * now * qty;
}
function serverFnoPositions() {
  return state.user && state.serverPaper
    ? (state.serverPaper.positions || []).filter(pos => pos.instrument === 'futures' || pos.instrument === 'option')
    : null;
}
function fnoPositionsHtml() {
  const serverList = serverFnoPositions();
  if (serverList) {
    if (!serverList.length) return '<div class="empty"><span class="big">' + icon('fno') + '</span>No F&O paper positions. Open the <a href="#/fno">F&amp;O tab</a> to paper-trade futures or options.</div>';
    return '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Contract</th><th>Qty</th><th>Avg price</th><th>LTP (delayed/est.)</th><th>P&L</th><th></th></tr></thead><tbody>' +
      serverList.map((pos, i) => {
        const labelTrade = state.paper.trades.find(t => t.symbol === pos.symbol && t.kind === pos.instrument && t.label);
        const label = labelTrade ? labelTrade.label : cleanSym(pos.symbol) + ' ' + String(pos.instrument).toUpperCase();
        return '<tr><td><b>' + esc(label) + '</b></td><td class="mono">' + pos.qty + '</td>' +
          '<td class="mono">' + inr(pos.avgPrice) + '</td><td class="mono">' + inr(pos.ltp) + '</td>' +
          '<td class="mono ' + cls(pos.pnl) + '"><b>' + inr0(pos.pnl) + '</b></td>' +
          '<td><button class="btn ghost sm" data-closefno-server="' + i + '">Close</button></td></tr>';
      }).join('') + '</tbody></table></div>' +
      '<p class="muted" style="font-size:13px">Positions, LTP and P&L from your account (database). Futures use spot as a proxy (no live futures feed); options are Black-Scholes estimates — real premiums will differ. Margin estimates not shown — check broker; paper only.</p>';
  }
  const list = state.paper.fnoPositions || [];
  if (!list.length) return '<div class="empty"><span class="big">' + icon('fno') + '</span>No F&O paper positions. Open the <a href="#/fno">F&amp;O tab</a> to paper-trade futures or options.</div>';
  return '<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Contract</th><th>Lots × size</th><th>Entry</th><th>Now (est./proxy)</th><th>MTM P&L</th><th></th></tr></thead><tbody>' +
    list.map(pos => {
      const pnl = fnoPnl(pos);
      const label = pos.kind === 'future' ? cleanSym(pos.symbol) + ' FUT ' + pos.side.toUpperCase() + ' (spot proxy)'
        : cleanSym(pos.symbol) + ' ' + pos.strike + ' ' + pos.optType + ' ' + pos.side.toUpperCase() + ' · exp ' + expLabel(pos.expiry);
      const now = pos.kind === 'future' ? spotOfFno(pos.symbol) : fnoOptionValue(pos);
      return '<tr><td><b>' + esc(label) + '</b>' + (pos.note ? '<div class="sub">“' + esc(pos.note) + '”</div>' : '') + '</td>' +
        '<td class="mono">' + pos.lots + ' × ' + pos.lotSize + '</td><td class="mono">' + inr(pos.kind === 'future' ? pos.entrySpot : pos.premium) + '</td>' +
        '<td class="mono">' + inr(now) + '</td><td class="mono ' + cls(pnl) + '"><b>' + inr0(pnl) + '</b></td>' +
        '<td><button class="btn ghost sm" data-closefno="' + pos.id + '">Close</button></td></tr>';
    }).join('') + '</tbody></table></div>' +
    '<p class="muted" style="font-size:13px">Futures MTM uses spot as a proxy (no live futures feed). Options MTM is a Black-Scholes re-price estimate with time decay — real premiums will differ. Margin estimates not shown — check broker; paper only.</p>';
}
function closeFno(id) {
  const p = state.paper, i = (p.fnoPositions || []).findIndex(x => x.id === id);
  if (i < 0) return;
  const pos = p.fnoPositions[i], pnl = fnoPnl(pos);
  p.cash += fnoContribution(pos);
  p.fnoRealised = (p.fnoRealised || 0) + pnl;
  p.fnoPositions.splice(i, 1);
  p.trades.unshift({ id: Date.now(), t: new Date().toISOString(), kind: pos.kind, side: 'close', symbol: pos.symbol, lots: pos.lots, price: pos.kind === 'future' ? spotOfFno(pos.symbol) : fnoOptionValue(pos), pnl, note: pos.note || '', label: (pos.kind === 'future' ? cleanSym(pos.symbol) + ' FUT' : cleanSym(pos.symbol) + ' ' + pos.strike + ' ' + pos.optType) + ' closed' });
  savePaper(); toast('F&O paper position closed · P&L <b class="' + cls(pnl) + '">' + inr0(pnl) + '</b> (estimate/proxy)' + guestPromptSuffix()); render();
}
async function closeServerFno(idx) {
  const pos = (serverFnoPositions() || [])[idx];
  if (!pos || !pos.qty) return;
  const price = pos.ltp != null ? pos.ltp : spotOfFno(pos.symbol);
  if (!price) { toast('No price available to close this position right now.'); return; }
  try {
    const resp = await userPost({
      action: 'paper_trade', symbol: pos.symbol, instrument: pos.instrument,
      side: pos.qty > 0 ? 'sell' : 'buy', qty: Math.abs(pos.qty), price,
      note: 'Close F&O paper position', meta: { close: true }
    });
    await syncFromResponse(resp);
    toast('F&O paper position closed · <b>' + esc(cleanSym(pos.symbol)) + '</b> @ ' + inr(price) +
      ' <span class="muted">(' + SAVED_LABEL.toLowerCase() + ')</span>');
  } catch (e) { if (state.user) toast('Could not close position: ' + esc(e.message)); }
  render();
}
async function loadFno(symbol) {
  state.fnoErr = null;
  try { state.fno = await api('/api/fno?symbol=' + encodeURIComponent(symbol)); }
  catch (e) { state.fno = null; state.fnoErr = e.message; }
  render();
}
function buildupCard() {
  const cell = (a, b, t, c) => '<div class="feat"><b class="' + c + '">' + t + '</b><small>Price ' + a + ' · OI ' + b + '</small></div>';
  return '<section class="card"><h3 class="sec">' + secIc('layers', 'v') + 'Buildup classification (concept)</h3>' +
    '<p class="muted" style="font-size:13.5px;margin:4px 0 10px">How traders read futures price + open interest together. <strong>Live OI needs a licensed feed — not shown here, never faked.</strong></p>' +
    '<div class="feat-grid" style="margin:0">' +
    cell('↑', '↑', 'Long Buildup', 'pos') + cell('↓', '↑', 'Short Buildup', 'neg') +
    cell('↑', '↓', 'Short Covering', 'pos') + cell('↓', '↓', 'Long Unwinding', 'neg') + '</div>' +
    '<p class="muted" style="font-size:13px">Buildup alone is not a signal — confirm with price structure, volume and your risk plan.</p></section>';
}
function chainSkeleton(spot, symbol) {
  const step = symbol === 'BANKNIFTY' ? 100 : symbol === 'NIFTY' || symbol === 'FINNIFTY' ? 50 : Math.max(10, Math.round((spot || 1000) * 0.01 / 10) * 10);
  const atm = spot ? Math.round(spot / step) * step : 0;
  const strikes = Array.from({ length: 11 }, (_, i) => atm + (i - 5) * step);
  const dash = '<td class="mono muted">—</td>';
  return '<div class="tbl-wrap"><table class="tbl" aria-label="Option chain (live data unavailable)"><thead><tr>' +
    '<th>CE LTP</th><th>CE OI</th><th>CE ΔOI</th><th>CE IV</th><th>Strike</th><th>PE IV</th><th>PE ΔOI</th><th>PE OI</th><th>PE LTP</th></tr></thead><tbody>' +
    strikes.map(k => '<tr' + (k === atm ? ' style="background:var(--card2)"' : '') + '>' + dash + dash + dash + dash +
      '<td class="mono"><b>' + (atm ? k.toLocaleString('en-IN') : '—') + '</b>' + (k === atm ? ' <span class="badge warn">ATM</span>' : '') + '</td>' + dash + dash + dash + dash + '</tr>').join('') +
    '</tbody></table></div>';
}
function viewFno() {
  const symbol = state.fnoSymbol || 'NIFTY';
  const f = state.fno && state.fno.symbol === symbol ? state.fno : null;
  const spot = f && f.spot ? f.spot.price : spotOfFno(symbol);
  const chg = f && f.spot ? f.spot.changePct : null;
  const lot = (f && f.lotSize) || LOT_SIZES[symbol] || null;
  const expiries = (f && f.expiries && f.expiries.length) ? f.expiries : computedExpiries();
  if (!state.fnoExpiry || !expiries.includes(state.fnoExpiry)) state.fnoExpiry = expiries[0];
  const ds = f && f.dataStatus;
  const stocks = state.market ? (state.market.stocks || []) : [];
  const boards = state.market && state.market.fnoBoards;
  const boardMini = (title, list) => '<section class="card"><h3 class="sec">' + title + '</h3>' +
    ((list && list.length) ? '<div class="stock-list">' + list.slice(0, 10).map((s, i) => stockRow(s, i + 1, (s.changePct || 0) < 0)).join('') + '</div>'
      : '<div class="empty">No setups supplied yet — load the Board first or retry.</div>') + '</section>';
  const calc = state.calc || (state.calc = { strategy: 'longCall', spot: '', k1: '', k2: '', prem1: '', prem2: '', days: 7, iv: 14, lot: lot || 25 });
  if (!calc.spot && spot) { calc.spot = Math.round(spot); calc.k1 = Math.round(spot / 50) * 50; calc.k2 = calc.k1 + 200; calc.lot = lot || calc.lot; }
  return '<div class="warn-line" style="margin-bottom:14px;border-color:var(--red)"><strong>F&amp;O is high-risk.</strong> Educational tool, delayed data, not investment advice. Most retail F&amp;O traders lose money — paper-trade and learn first.</div>' +
    '<div class="spread"><div><h2 class="page">' + pageIc('fno') + 'F&amp;O — Futures &amp; Options</h2>' +
    '<p class="muted" style="margin:0">Spot, levels, setups, payoff builder and paper F&amp;O. Live OI / option chain need a licensed feed (see status below).</p></div></div>' +
    '<div class="row" style="margin:14px 0" role="group" aria-label="Select underlying">' +
    FNO_INDICES.map(s => '<button class="btn ' + (symbol === s ? '' : 'ghost') + ' sm" data-fnosym="' + s + '">' + s + '</button>').join('') +
    '<span class="row" style="gap:6px"><input id="fnoSearch" list="fnoStocks" placeholder="Search stock…" aria-label="Search stock for F&O" style="background:var(--card);border:1px solid var(--line);border-radius:10px;padding:8px 11px">' +
    '<datalist id="fnoStocks">' + stocks.map(s => '<option value="' + esc(cleanSym(s.symbol)) + '">' + esc(s.name || '') + '</option>').join('') + '</datalist>' +
    '<button class="btn ghost sm" id="fnoGo">Go</button></span></div>' +
    (state.fnoErr ? '<div class="warn-line" role="alert">F&amp;O data service: ' + esc(state.fnoErr) + ' — showing spot/levels only where available; nothing is fabricated. <button class="link-btn" data-retry="fno">Retry</button></div>' : '') +
    '<div class="kpis">' +
    '<div class="kpi"><div class="lb">' + esc(symbol) + ' spot (delayed)</div><div class="vl">' + inr(spot) + '</div><div class="' + cls(chg) + '" style="font-size:13px">' + pct(chg) + (f && f.spot && f.spot.asOf ? ' · ' + fmtDate(f.spot.asOf) : '') + '</div></div>' +
    '<div class="kpi"><div class="lb">Lot size</div><div class="vl">' + (lot || '—') + '</div><div class="muted" style="font-size:12px">' + (f && f.lotSize ? 'from data service' : 'bundled reference — verify with exchange/broker') + '</div></div>' +
    '<div class="kpi"><div class="lb">Expiry</div><div style="margin-top:6px"><select id="fnoExpiry" aria-label="Expiry" style="background:var(--bg2);border:1px solid var(--line);border-radius:9px;padding:7px">' +
    expiries.map(e => '<option value="' + e + '"' + (state.fnoExpiry === e ? ' selected' : '') + '>' + expLabel(e) + ' (' + daysTo(e) + 'd)</option>').join('') + '</select></div>' +
    '<div class="muted" style="font-size:12px">Weekly Thu + monthly; verify exchange calendar</div></div>' +
    (f && f.scores ? '<div class="kpi"><div class="lb">Strength score</div><div class="vl">' + Math.round(f.scores.strength ?? f.scores.momentum ?? 0) + '</div><div class="muted" style="font-size:12px">spot-based screening score</div></div>' : '') +
    '</div>' +
    '<section class="card" style="border-color:var(--amber)"><h3 class="sec">' + secIc('data', 'a') + 'Data status — honest by design</h3>' +
    '<p style="margin:6px 0">' + esc(ds && ds.message ? ds.message : 'Live futures OI and option-chain data are not available from free public sources (exchange feeds are licensed). We show delayed spot, levels and setups, and clearly label estimates — we never invent OI, premiums or IV.') + '</p>' +
    '<div class="row">' + ['futures', 'options', 'oi'].map(k => '<span class="badge ' + (ds && /live|available/i.test(String(ds[k])) && !/unavailable|not/i.test(String(ds[k])) ? 'open' : 'warn') + '">' + k.toUpperCase() + ': ' + esc(ds && ds[k] ? ds[k] : 'needs licensed feed') + '</span>').join('') +
    '<span class="badge open">SPOT: delayed</span></div></section>' +
    '<div class="grid grid2" style="margin-top:14px;align-items:start">' +
    '<section class="card"><h3 class="sec">' + secIc('chart', '') + 'Futures panel</h3><div class="stat-grid" style="margin-top:10px">' +
    '<div class="stat"><div class="lb">Spot (delayed)</div><div class="vl">' + inr(spot) + '</div></div>' +
    '<div class="stat"><div class="lb">Futures LTP</div><div class="vl">—</div></div>' +
    '<div class="stat"><div class="lb">Premium / discount</div><div class="vl">—</div></div>' +
    '<div class="stat"><div class="lb">Open interest</div><div class="vl">—</div></div></div>' +
    '<p class="muted" style="font-size:13.5px">Futures price, basis (premium/discount to spot) and OI <strong>need a licensed feed</strong>. Paper futures below fill at spot, labelled as a proxy.</p>' +
    (f && f.levels ? '<h3 class="sec" style="margin-top:14px">Spot levels</h3>' + levelsHtml(f.levels) : '<p class="muted">Pivot / order-block / liquidity levels will appear here when the data service supplies them.</p>') +
    '</section>' + buildupCard() + '</div>' +
    '<section class="card" style="margin-top:14px"><h3 class="sec">' + secIc('gauge', 'a') + 'Options chain — ' + esc(symbol) + ' · ' + expLabel(state.fnoExpiry) + '</h3>' +
    '<p class="muted" style="font-size:13.5px">Strikes around spot are shown for structure only. LTP, OI, change in OI and IV are <strong>—</strong> because a live option chain needs a licensed feed. Use the payoff builder below with your broker premium or a Black-Scholes estimate.</p>' +
    chainSkeleton(spot, symbol) +
    '<div class="feat-grid">' +
    [['PCR (Put-Call Ratio)', 'gauge', 'Put OI ÷ Call OI. >1 often read as put writing / support bias, <1 as call writing / resistance bias — context and trend matter more than the number alone.'],
     ['Max pain', 'target', 'Strike where option buyers lose the most at expiry. Sometimes price gravitates near it on expiry day; it is not a magnet guarantee.'],
     ['OI support / resistance', 'layers', 'Strikes with the highest put OI can act as support, highest call OI as resistance — until writers unwind and levels flip.']]
      .map(c => '<div class="feat"><b>' + icon(c[1], 'sm') + c[0] + '</b><small>' + c[2] + '</small></div>').join('') + '</div></section>' +
    '<div class="spread" style="margin-top:18px"><h3 class="sec" style="font-size:19px">F&amp;O setups (spot-based proxy)</h3>' +
    '<span class="badge warn">' + esc(state.market && state.market.proxyNote ? state.market.proxyNote : 'Proxy: ranked from delayed spot momentum/volume — no live OI') + '</span></div>' +
    '<div class="grid grid2" style="margin-top:10px;align-items:start">' +
    boardMini(secIc('bolt', 'a') + 'Intraday setups', boards && boards.intraday) + boardMini(secIc('chart', 'g') + 'Swing setups', boards && boards.swing) + '</div>' +
    payoffHtml(calc, symbol) +
    fnoPaperHtml(symbol, spot, lot, expiries);
}
function levelsHtml(levels) {
  let h = '';
  if (levels.pivots) { const p = levels.pivots; h += '<div class="stat-grid">' +
    [['R2', p.r2], ['R1', p.r1], ['Pivot', p.p], ['S1', p.s1], ['S2', p.s2]].map(r =>
      '<div class="stat"><div class="lb">' + r[0] + '</div><div class="vl">' + inr(r[1]) + '</div></div>').join('') + '</div>'; }
  if (levels.orderBlocks && levels.orderBlocks.length) h += levels.orderBlocks.map(o =>
    '<div class="sector-row"><span><span class="pill ' + (o.type === 'demand' ? 'up' : 'down') + '">' + esc(o.type) + '</span> ' + inr(o.bottom) + ' – ' + inr(o.top) + '</span><span></span><b class="mono" style="text-align:right">' + (o.mitigated ? 'mitigated' : 'fresh') + '</b></div>').join('');
  if (levels.liquidity && levels.liquidity.length) h += levels.liquidity.map(l =>
    '<div class="sector-row"><span>' + esc(l.label || l.type || 'Level') + '</span><span></span><b class="mono" style="text-align:right">' + inr(l.price) + '</b></div>').join('');
  return h || '<p class="muted">No levels supplied.</p>';
}

const STRATEGIES = {
  longCall: { name: 'Long Call', legs: c => [{ type: 'CE', k: c.k1, prem: c.prem1, dir: 1 }] },
  longPut: { name: 'Long Put', legs: c => [{ type: 'PE', k: c.k1, prem: c.prem1, dir: 1 }] },
  bullCall: { name: 'Bull Call Spread', legs: c => [{ type: 'CE', k: c.k1, prem: c.prem1, dir: 1 }, { type: 'CE', k: c.k2, prem: c.prem2, dir: -1 }] },
  bearPut: { name: 'Bear Put Spread', legs: c => [{ type: 'PE', k: c.k2, prem: c.prem1, dir: 1 }, { type: 'PE', k: c.k1, prem: c.prem2, dir: -1 }] },
  straddle: { name: 'Long Straddle', legs: c => [{ type: 'CE', k: c.k1, prem: c.prem1, dir: 1 }, { type: 'PE', k: c.k1, prem: c.prem2, dir: 1 }] },
  strangle: { name: 'Long Strangle', legs: c => [{ type: 'CE', k: c.k2, prem: c.prem1, dir: 1 }, { type: 'PE', k: c.k1, prem: c.prem2, dir: 1 }] }
};
function payoffAt(legs, S) {
  return legs.reduce((sum, l) => sum + l.dir * (Math.max(0, l.type === 'CE' ? S - l.k : l.k - S) - l.prem), 0);
}
function payoffHtml(c, symbol) {
  const inp = (id, lb, val, step) => '<label class="f">' + lb + '<input id="' + id + '" type="number" step="' + (step || 'any') + '" value="' + esc(val) + '"></label>';
  return '<section class="card" style="margin-top:14px"><div class="spread"><h3 class="sec">' + secIc('payoff', 'g') + 'Options calculator &amp; payoff builder</h3>' +
    '<span class="badge warn">BLACK-SCHOLES ESTIMATE</span></div>' +
    '<p class="muted" style="font-size:13.5px">Enter premiums from your broker, or estimate them. Payoff is at expiry, before brokerage/taxes/slippage. Greeks are Black-Scholes estimates — real values differ.</p>' +
    '<div class="filters">' +
    '<label class="f">Strategy<select id="cStrategy">' + Object.entries(STRATEGIES).map(([k, v]) =>
      '<option value="' + k + '"' + (c.strategy === k ? ' selected' : '') + '>' + v.name + '</option>').join('') + '</select></label>' +
    inp('cSpot', 'Spot (₹)', c.spot) + inp('cK1', 'Strike 1 (lower/ATM)', c.k1) + inp('cK2', 'Strike 2 (upper)', c.k2) +
    inp('cPrem1', 'Premium 1 (₹)', c.prem1) + inp('cPrem2', 'Premium 2 (₹)', c.prem2) +
    inp('cDays', 'Days to expiry', c.days, '1') + inp('cIv', 'IV %', c.iv) + inp('cLot', 'Lot size', c.lot, '1') +
    '</div><div class="row" style="margin:12px 0"><button class="btn sm" id="cEstimate">Estimate premiums (Black-Scholes)</button>' +
    '<button class="btn ghost sm" id="cDraw">Draw payoff</button><span class="muted" style="font-size:13px" id="cMsg"></span></div>' +
    '<canvas class="chart" id="payoff" height="300" aria-label="Option strategy payoff diagram at expiry"></canvas>' +
    '<div id="payoffStats" style="margin-top:12px"></div></section>';
}
function readCalc() {
  const g = id => parseFloat(($('#' + id) || {}).value);
  state.calc = { strategy: $('#cStrategy').value, spot: g('cSpot'), k1: g('cK1'), k2: g('cK2'), prem1: g('cPrem1') || 0, prem2: g('cPrem2') || 0, days: g('cDays') || 0, iv: g('cIv') || 14, lot: g('cLot') || 1 };
  return state.calc;
}
function drawPayoff() {
  const cv = $('#payoff'); if (!cv) return;
  const c = readCalc(), legs = STRATEGIES[c.strategy].legs(c);
  const lo = c.spot * 0.82, hi = c.spot * 1.18, N = 240;
  const pts = Array.from({ length: N + 1 }, (_, i) => { const S = lo + (hi - lo) * i / N; return { S, y: payoffAt(legs, S) }; });
  let yMin = Math.min(...pts.map(p => p.y)), yMax = Math.max(...pts.map(p => p.y));
  const yPad = (yMax - yMin) * 0.15 || 10; yMin -= yPad; yMax += yPad;
  const dpr = window.devicePixelRatio || 1, W = cv.clientWidth, H = 300;
  cv.width = W * dpr; cv.height = H * dpr; cv.style.height = H + 'px';
  const x = cv.getContext('2d'); x.scale(dpr, dpr);
  const dark = document.documentElement.dataset.theme !== 'light';
  const pad = { l: 56, r: 14, t: 14, b: 30 };
  const X = S => pad.l + (S - lo) / (hi - lo) * (W - pad.l - pad.r);
  const Y = v => pad.t + (yMax - v) / (yMax - yMin) * (H - pad.t - pad.b);
  x.font = '11px ui-monospace,monospace'; x.strokeStyle = dark ? '#223146' : '#d3dee9'; x.fillStyle = dark ? '#94a7bb' : '#5b6f84';
  [yMin + yPad, 0, yMax - yPad].forEach(v => { x.beginPath(); x.moveTo(pad.l, Y(v)); x.lineTo(W - pad.r, Y(v)); x.stroke(); x.fillText(Math.round(v), 8, Y(v) + 4); });
  x.strokeStyle = dark ? '#4a6076' : '#9db2c6'; x.beginPath(); x.moveTo(X(c.spot), pad.t); x.lineTo(X(c.spot), H - pad.b); x.stroke();
  x.fillText('spot ' + Math.round(c.spot), X(c.spot) + 4, pad.t + 10);
  x.fillText(Math.round(lo), pad.l, H - 10); x.fillText(Math.round(hi), W - pad.r - 36, H - 10);
  /* profit/loss areas + line */
  pts.forEach((p, i) => {
    if (!i) return; const q = pts[i - 1];
    x.strokeStyle = p.y >= 0 ? '#22c55e' : '#f0524f'; x.lineWidth = 2.4;
    x.beginPath(); x.moveTo(X(q.S), Y(q.y)); x.lineTo(X(p.S), Y(p.y)); x.stroke();
  });
  x.lineWidth = 1;
  const bes = [];
  pts.forEach((p, i) => { if (i && Math.sign(p.y) !== Math.sign(pts[i - 1].y)) bes.push(Math.round(pts[i - 1].S + (p.S - pts[i - 1].S) * Math.abs(pts[i - 1].y) / (Math.abs(pts[i - 1].y) + Math.abs(p.y)))); });
  const slopeUp = payoffAt(legs, hi * 1.5) - payoffAt(legs, hi);
  const slopeDn = payoffAt(legs, lo) - payoffAt(legs, lo * 0.5);
  const maxP = Math.max(...pts.map(p => p.y)), maxL = Math.min(...pts.map(p => p.y));
  const netDebit = legs.reduce((s, l) => s + l.dir * l.prem, 0);
  const greeks = legs.reduce((g, l) => {
    const b = bsPrice(c.spot, l.k, c.days, c.iv, l.type);
    g.delta += l.dir * b.delta; g.gamma += l.dir * b.gamma; g.theta += l.dir * b.theta; g.vega += l.dir * b.vega; return g;
  }, { delta: 0, gamma: 0, theta: 0, vega: 0 });
  const stat = (lb, vl) => '<div class="stat"><div class="lb">' + lb + '</div><div class="vl" style="font-size:15px">' + vl + '</div></div>';
  $('#payoffStats').innerHTML = '<div class="stat-grid">' +
    stat('Net ' + (netDebit >= 0 ? 'debit' : 'credit') + ' / unit', inr(Math.abs(netDebit))) +
    stat('Per lot (' + c.lot + ')', inr0(Math.abs(netDebit) * c.lot)) +
    stat('Breakeven(s)', bes.length ? bes.map(b => b.toLocaleString('en-IN')).join(' · ') : '—') +
    stat('Max profit / lot', slopeUp > 0.01 ? 'Unlimited ↑' : '<span class="pos">' + inr0(maxP * c.lot) + '</span>') +
    stat('Max loss / lot', slopeDn > 0.01 ? 'Unlimited ↓' : '<span class="neg">' + inr0(Math.abs(maxL) * c.lot) + '</span>') +
    stat('Delta (est.)', greeks.delta.toFixed(3)) + stat('Gamma (est.)', greeks.gamma.toFixed(5)) +
    stat('Theta / day (est.)', inr(greeks.theta * c.lot) + ' /lot') + stat('Vega / 1% IV (est.)', inr(greeks.vega * c.lot) + ' /lot') +
    '</div><p class="muted" style="font-size:13px">Greeks: Black-Scholes estimate at IV ' + c.iv + '%, ' + c.days + ' days, r=6.5%. Expiry payoff excludes costs. Option buying max loss is the premium paid; selling options can lose far more than premium received.</p>';
}
function fnoPaperHtml(symbol, spot, lot, expiries) {
  return '<section class="card" style="margin-top:14px"><h3 class="sec">' + secIc('paper', 'v') + 'Paper F&amp;O — ' + esc(symbol) + '</h3>' + accountBannerHtml() +
    '<p class="muted" style="font-size:13.5px">Virtual money, no real orders. Futures fill at spot (labelled proxy). Options use your premium or a Black-Scholes estimate; MTM re-prices with time decay. Margin estimates not shown — check broker; paper only.</p>' +
    '<div class="grid grid2" style="align-items:start">' +
    '<div><h4 style="margin:6px 0">Futures (spot proxy)</h4><div class="filters">' +
    '<label class="f">Side<select id="pfSide"><option value="long">Long</option><option value="short">Short</option></select></label>' +
    '<label class="f">Lots<input id="pfLots" type="number" min="1" step="1" value="1"></label>' +
    '<label class="f">Lot size<input id="pfLot" type="number" min="1" step="1" value="' + (lot || 25) + '"></label></div>' +
    '<label class="f" style="margin-top:10px">Journal note<input id="pfNote" type="text" placeholder="Setup, invalidation, target…"></label>' +
    '<button class="btn sm" id="pfGo" style="margin-top:12px" ' + (spot ? '' : 'disabled') + '>Paper ' + esc(symbol) + ' future @ spot ' + inr(spot) + '</button></div>' +
    '<div><h4 style="margin:6px 0">Options (estimate)</h4><div class="filters">' +
    '<label class="f">Side<select id="poSide"><option value="buy">Buy</option><option value="sell">Sell</option></select></label>' +
    '<label class="f">Type<select id="poType"><option>CE</option><option>PE</option></select></label>' +
    '<label class="f">Strike<input id="poStrike" type="number" step="any" value="' + (spot ? Math.round(spot / 50) * 50 : '') + '"></label>' +
    '<label class="f">Expiry<select id="poExpiry">' + expiries.map(e => '<option value="' + e + '"' + (state.fnoExpiry === e ? ' selected' : '') + '>' + expLabel(e) + '</option>').join('') + '</select></label>' +
    '<label class="f">Premium ₹ (yours or estimate)<input id="poPrem" type="number" step="any" placeholder="e.g. 120"></label>' +
    '<label class="f">IV %<input id="poIv" type="number" step="any" value="14"></label>' +
    '<label class="f">Lots<input id="poLots" type="number" min="1" step="1" value="1"></label>' +
    '<label class="f">Lot size<input id="poLot" type="number" min="1" step="1" value="' + (lot || 25) + '"></label></div>' +
    '<label class="f" style="margin-top:10px">Journal note<input id="poNote" type="text" placeholder="Why this strike/expiry?"></label>' +
    '<div class="row" style="margin-top:12px"><button class="btn ghost sm" id="poEstimate">BS-estimate premium</button>' +
    '<button class="btn sm" id="poGo">Paper option</button></div>' +
    '<p class="muted" style="font-size:12.5px" id="poMsg">Selling options: max loss can be many times the premium. Paper only.</p></div></div>' +
    '<h4 style="margin:18px 0 8px">Open F&amp;O paper positions</h4>' + fnoPositionsHtml() + '</section>';
}
function bindFno(symbol) {
  $$('[data-fnosym]').forEach(b => b.onclick = () => { state.fnoSymbol = b.dataset.fnosym; state.fno = null; state.calc = null; render(); loadFno(state.fnoSymbol); });
  const go = $('#fnoGo');
  if (go) go.onclick = () => {
    const v = $('#fnoSearch').value.trim().toUpperCase(); if (!v) return;
    state.fnoSymbol = v; state.fno = null; state.calc = null; render(); loadFno(v);
  };
  const ex = $('#fnoExpiry'); if (ex) ex.onchange = () => { state.fnoExpiry = ex.value; render(); };
  const draw = $('#cDraw'); if (draw) { draw.onclick = drawPayoff; drawPayoff(); }
  const est = $('#cEstimate');
  if (est) est.onclick = async () => {
    const c = readCalc(); $('#cMsg').textContent = 'Estimating…';
    const legsDef = { longCall: [['CE', c.k1, 'cPrem1']], longPut: [['PE', c.k1, 'cPrem1']],
      bullCall: [['CE', c.k1, 'cPrem1'], ['CE', c.k2, 'cPrem2']], bearPut: [['PE', c.k2, 'cPrem1'], ['PE', c.k1, 'cPrem2']],
      straddle: [['CE', c.k1, 'cPrem1'], ['PE', c.k1, 'cPrem2']], strangle: [['CE', c.k2, 'cPrem1'], ['PE', c.k1, 'cPrem2']] }[c.strategy];
    for (const [type, k, id] of legsDef) {
      const r = await bsEstimate(c.spot, k, c.days, c.iv, type);
      $('#' + id).value = r.price.toFixed(2);
    }
    $('#cMsg').textContent = 'Premiums are Black-Scholes estimates — replace with broker quotes for realism.';
    drawPayoff();
  };
  const pf = $('#pfGo');
  if (pf) pf.onclick = async () => {
    const spot = spotOfFno(symbol); if (!spot) { toast('No spot price available'); return; }
    const lots = Math.max(1, Math.floor(+$('#pfLots').value || 1)), lotSize = Math.max(1, Math.floor(+$('#pfLot').value || 1));
    const side = $('#pfSide').value, note = $('#pfNote').value.trim();
    const label = symbol + ' FUT ' + side.toUpperCase() + ' (spot proxy)';
    if (state.user) {
      pf.disabled = true;
      try {
        const resp = await userPost({
          action: 'paper_trade', symbol, instrument: 'futures',
          side: side === 'long' ? 'buy' : 'sell', qty: lots * lotSize, price: spot, note,
          meta: { lots, lotSize, side, label, expiry: state.fnoExpiry, proxy: 'spot' }
        });
        await syncFromResponse(resp);
        toast('Paper future opened: <b>' + lots + ' lot(s) ' + esc(symbol) + ' ' + side + '</b> @ spot proxy ' + inr(spot) +
          ' <span class="muted">(' + SAVED_LABEL.toLowerCase() + ')</span>');
      } catch (e) { if (state.user) toast('Paper future rejected: ' + esc(e.message)); }
      render(); return;
    }
    state.paper.fnoPositions = state.paper.fnoPositions || [];
    state.paper.fnoPositions.push({ id: Date.now(), kind: 'future', symbol, side, lots, lotSize, entrySpot: spot, note });
    state.paper.trades.unshift({ id: Date.now() + 1, t: new Date().toISOString(), kind: 'future', side, symbol, lots, price: spot, note, label });
    savePaper(); toast('Paper future opened: <b>' + lots + ' lot(s) ' + esc(symbol) + ' ' + side + '</b> @ spot proxy ' + inr(spot) + guestPromptSuffix()); render();
  };
  const poEst = $('#poEstimate');
  if (poEst) poEst.onclick = async () => {
    const spot = spotOfFno(symbol); if (!spot) { toast('No spot price available'); return; }
    const r = await bsEstimate(spot, +$('#poStrike').value, daysTo($('#poExpiry').value), +$('#poIv').value || 14, $('#poType').value);
    $('#poPrem').value = r.price.toFixed(2);
    $('#poMsg').textContent = 'Black-Scholes estimate: ₹' + r.price.toFixed(2) + ' · Δ ' + Number(r.delta).toFixed(3) + ' · θ/day ' + Number(r.theta).toFixed(2) + ' — not a live quote.';
  };
  const po = $('#poGo');
  if (po) po.onclick = async () => {
    const prem = parseFloat($('#poPrem').value);
    if (isNaN(prem) || prem < 0) { toast('Enter a premium (yours or BS-estimate)'); return; }
    const lots = Math.max(1, Math.floor(+$('#poLots').value || 1)), lotSize = Math.max(1, Math.floor(+$('#poLot').value || 1));
    const side = $('#poSide').value, cost = prem * lots * lotSize;
    if (state.user) {
      const optType = $('#poType').value, strike = +$('#poStrike').value, expiry = $('#poExpiry').value;
      const label = symbol + ' ' + strike + ' ' + optType + ' ' + side.toUpperCase() + ' exp ' + expiry;
      po.disabled = true;
      try {
        const resp = await userPost({
          action: 'paper_trade', symbol, instrument: 'option', side,
          qty: lots * lotSize, price: prem, note: $('#poNote').value.trim(),
          meta: { lots, lotSize, optType, strike, expiry, iv: +$('#poIv').value || 14, label }
        });
        await syncFromResponse(resp);
        toast('Paper option opened: <b>' + esc(label) + '</b> @ ' + inr(prem) +
          ' (estimate/your premium, ' + SAVED_LABEL.toLowerCase() + ')');
      } catch (e) { if (state.user) toast('Paper option rejected: ' + esc(e.message)); }
      render(); return;
    }
    if (side === 'buy' && cost > state.paper.cash) { toast('Premium ' + inr0(cost) + ' exceeds paper cash ' + inr0(state.paper.cash)); return; }
    state.paper.cash += side === 'buy' ? -cost : cost;
    const pos = { id: Date.now(), kind: 'option', symbol, side, optType: $('#poType').value, strike: +$('#poStrike').value, expiry: $('#poExpiry').value, premium: prem, iv: +$('#poIv').value || 14, lots, lotSize, note: $('#poNote').value.trim() };
    state.paper.fnoPositions = state.paper.fnoPositions || [];
    state.paper.fnoPositions.push(pos);
    state.paper.trades.unshift({ id: Date.now() + 1, t: new Date().toISOString(), kind: 'option', side, symbol, lots, price: prem, note: pos.note, label: symbol + ' ' + pos.strike + ' ' + pos.optType + ' ' + side.toUpperCase() + ' exp ' + pos.expiry });
    savePaper(); toast('Paper option opened: <b>' + esc(pos.label || symbol + ' ' + pos.strike + ' ' + pos.optType) + '</b> @ ' + inr(prem) + ' (estimate/your premium)' + guestPromptSuffix()); render();
  };
}

/* ---------- Tools ---------- */
function viewTools() {
  const t = state.tools || (state.tools = { capital: 200000, riskPct: 1, entry: '', stop: '', target: '', slPoints: 40, lotSize: 25, premium: 120, lots: 1 });
  const inp = (id, lb, val, step) => '<label class="f">' + lb + '<input id="' + id + '" type="number" step="' + (step || 'any') + '" value="' + esc(val) + '"></label>';
  const today = todayPaperPnl(), limit = state.lossLimit || 0;
  const usedPct = limit > 0 ? Math.max(0, Math.min(100, -Math.min(today, 0) / limit * 100)) : 0;
  return '<h2 class="page">' + pageIc('risk') + 'Risk Tools</h2><p class="muted">Size positions by risk first, profit second. Educational calculators — not advice.</p>' +
    '<div class="grid grid2" style="align-items:start;margin-top:14px">' +
    '<section class="card"><h3 class="sec">' + secIc('target', 'a') + 'Position-size calculator (equity)</h3><div class="filters" style="margin-top:12px">' +
    inp('tCapital', 'Capital (₹)', t.capital) + inp('tRisk', 'Risk per trade %', t.riskPct) +
    inp('tEntry', 'Entry price (₹)', t.entry) + inp('tStop', 'Stop-loss (₹)', t.stop) + inp('tTarget', 'Target (₹, optional)', t.target) +
    '</div><div id="tSizeOut" style="margin-top:14px"></div></section>' +
    '<section class="card"><h3 class="sec">' + secIc('scale', '') + 'Risk : reward</h3><div id="tRrOut" style="margin-top:8px"></div>' +
    '<div class="warn-line">Many traders look for at least 1 : 1.5–2 reward vs risk, so even a ~40% win rate can survive. Your stop should sit where the setup is proven wrong — not where the loss feels comfortable.</div></section>' +
    '<section class="card"><h3 class="sec">' + secIc('fno', 'g') + 'Futures position sizing (lot-aware)</h3><div class="filters" style="margin-top:12px">' +
    inp('tSlPts', 'Stop-loss distance (points)', t.slPoints) + inp('tLot', 'Lot size', t.lotSize, '1') +
    '</div><div id="tFutOut" style="margin-top:14px"></div>' +
    '<p class="muted" style="font-size:13px">Uses capital &amp; risk % from the equity calculator. Margin estimates not shown — check broker; paper only.</p></section>' +
    '<section class="card"><h3 class="sec">' + secIc('gauge', 'v') + 'Options risk (buying)</h3><div class="filters" style="margin-top:12px">' +
    inp('tPrem', 'Premium (₹)', t.premium) + inp('tLots', 'Lots', t.lots, '1') +
    '</div><div id="tOptOut" style="margin-top:14px"></div>' +
    '<p class="muted" style="font-size:13px">For option <strong>buyers</strong>, max loss = premium × lot size × lots. For sellers, loss can be many times the premium — this calculator does not cover selling risk.</p></section>' +
    '<section class="card"><h3 class="sec">' + secIc('alert', 'r') + 'Daily loss-limit tracker</h3>' +
    '<label class="f" style="max-width:240px;margin-top:10px">Daily loss limit (₹)<input id="tLimit" type="number" min="0" step="any" value="' + esc(limit) + '"></label>' +
    '<p style="margin:14px 0 8px">Today’s paper P&amp;L (realised today + open MTM): <b class="mono ' + cls(today) + '">' + inr0(today) + '</b></p>' +
    '<div class="progress" role="progressbar" aria-valuenow="' + Math.round(usedPct) + '" aria-valuemin="0" aria-valuemax="100" aria-label="Daily loss limit used"><i class="' + (usedPct >= 100 ? 'over' : '') + '" style="width:' + usedPct + '%"></i></div>' +
    '<p class="muted" style="font-size:13.5px">' + (limit <= 0 ? 'Set a limit to track against it.' : today >= 0 ? 'In profit today — limit untouched. Protect it; overtrading gives it back.' :
      usedPct >= 100 ? 'Limit hit. The disciplined move is to stop for the day and review the journal.' :
      inr0(limit + today) + ' of loss room left today (' + Math.round(usedPct) + '% used).') + '</p></section>' +
    '</div>';
}
function bindTools() {
  const g = id => parseFloat(($('#' + id) || {}).value);
  function calc() {
    state.tools = { capital: g('tCapital'), riskPct: g('tRisk'), entry: g('tEntry'), stop: g('tStop'), target: g('tTarget'), slPoints: g('tSlPts'), lotSize: g('tLot'), premium: g('tPrem'), lots: g('tLots') };
    const t = state.tools, riskAmt = (t.capital || 0) * (t.riskPct || 0) / 100;
    const perShare = Math.abs((t.entry || 0) - (t.stop || 0));
    const qty = perShare > 0 ? Math.floor(riskAmt / perShare) : 0;
    $('#tSizeOut').innerHTML = '<div class="stat-grid">' +
      '<div class="stat"><div class="lb">Risk amount</div><div class="vl">' + inr0(riskAmt) + '</div></div>' +
      '<div class="stat"><div class="lb">Risk / share</div><div class="vl">' + (perShare ? inr(perShare) : '—') + '</div></div>' +
      '<div class="stat"><div class="lb">Quantity</div><div class="vl">' + (qty || '—') + '</div></div>' +
      '<div class="stat"><div class="lb">Position value</div><div class="vl">' + (qty && t.entry ? inr0(qty * t.entry) : '—') + '</div></div></div>' +
      (qty && t.entry && qty * t.entry > t.capital ? '<p class="neg" style="font-size:13.5px">' + icon('alert', 'sm') + 'Position value exceeds capital — quantity capped by cash would be ' + Math.floor(t.capital / t.entry) + '.</p>' : '') +
      (!perShare ? '<p class="muted" style="font-size:13.5px">Enter entry and stop-loss to get quantity.</p>' : '');
    const reward = Math.abs((t.target || 0) - (t.entry || 0));
    $('#tRrOut').innerHTML = perShare && t.target
      ? '<p style="font-size:26px;font-weight:850;margin:4px 0" class="mono">1 : ' + (reward / perShare).toFixed(2) + '</p>' +
        '<p class="muted">Risk ' + inr(perShare) + '/share to make ' + inr(reward) + '/share. Breakeven win rate ≈ ' + Math.round(100 / (1 + reward / perShare)) + '% (before costs).</p>'
      : '<p class="muted">Enter entry, stop and target in the position-size calculator.</p>';
    const riskPerLot = (t.slPoints || 0) * (t.lotSize || 0);
    const lots = riskPerLot > 0 ? Math.floor(riskAmt / riskPerLot) : 0;
    $('#tFutOut').innerHTML = '<div class="stat-grid">' +
      '<div class="stat"><div class="lb">Risk / lot</div><div class="vl">' + (riskPerLot ? inr0(riskPerLot) : '—') + '</div></div>' +
      '<div class="stat"><div class="lb">Lots within risk</div><div class="vl">' + lots + '</div></div>' +
      '<div class="stat"><div class="lb">Actual risk</div><div class="vl">' + inr0(lots * riskPerLot) + '</div></div></div>' +
      (riskPerLot && lots === 0 ? '<p class="neg" style="font-size:13.5px">' + icon('alert', 'sm') + 'Even 1 lot risks ' + inr0(riskPerLot) + ', above your ' + inr0(riskAmt) + ' risk budget. Reduce risk % is not the fix — skip or use a smaller instrument.</p>' : '');
    const maxLoss = (t.premium || 0) * (t.lotSize || 0) * (t.lots || 0);
    $('#tOptOut').innerHTML = '<div class="stat-grid">' +
      '<div class="stat"><div class="lb">Max loss (buyer)</div><div class="vl neg">' + inr0(maxLoss) + '</div></div>' +
      '<div class="stat"><div class="lb">% of capital</div><div class="vl">' + (t.capital ? (maxLoss / t.capital * 100).toFixed(2) + '%' : '—') + '</div></div>' +
      '<div class="stat"><div class="lb">Risk budget</div><div class="vl">' + inr0(riskAmt) + '</div></div></div>' +
      (maxLoss > riskAmt ? '<p class="neg" style="font-size:13.5px">' + icon('alert', 'sm') + 'This exceeds your per-trade risk budget of ' + inr0(riskAmt) + '.</p>' : '<p class="pos" style="font-size:13.5px">Within your per-trade risk budget.</p>');
  }
  ['tCapital', 'tRisk', 'tEntry', 'tStop', 'tTarget', 'tSlPts', 'tLot', 'tPrem', 'tLots'].forEach(id => { const el = $('#' + id); if (el) el.oninput = calc; });
  calc();
  const lim = $('#tLimit');
  if (lim) lim.onchange = () => { state.lossLimit = Math.max(0, parseFloat(lim.value) || 0); store.set('lossLimit', state.lossLimit); render(); };
}
/* ---------- Learn ---------- */
function viewLearn() {
  const card = (tone, ic, tag, title, body) => '<section class="card learn-card"><span class="learn-ic ' + tone + '">' + icon(ic) +
    '</span><span class="tag">' + tag + '</span><h3 class="sec" style="margin-top:5px">' + title + '</h3>' + body + '</section>';
  return '<h2 class="page">' + pageIc('learn') + 'Learn</h2><p class="muted">Short, practical explainers — educational only, never a recommendation. <strong>F&amp;O is high-risk; most retail F&amp;O traders lose money.</strong></p>' +
    '<div class="grid grid2" style="align-items:start;margin-top:14px">' +
    card('vb-g', 'fno', 'F&O Basics', 'Futures vs options', '<p>A <strong>future</strong> is an obligation to buy/sell at a set price on expiry — P&amp;L moves point-for-point, in lots, with margin blocked. An <strong>option</strong> is a right, not an obligation: buyers pay premium for capped loss; sellers collect premium but carry large, sometimes unlimited, risk.</p><p>Verify current expiry, lot size and margin with your broker.</p>') +
    card('vb-a', 'gauge', 'F&O Data', 'Open interest, PCR & max pain', '<p><strong>OI</strong> = open contracts. Price↑+OI↑ long buildup · price↓+OI↑ short buildup · price↑+OI↓ short covering · price↓+OI↓ long unwinding.</p><p><strong>PCR</strong> = put OI ÷ call OI. <strong>Max pain</strong> = strike where buyers lose most at expiry. Live OI needs a licensed feed — concepts here, no faked numbers.</p>') +
    card('vb-v', 'payoff', 'Options', 'Greeks in plain English', '<p><strong>Delta</strong>: premium move per ₹1 spot move. <strong>Theta</strong>: daily decay — time hurts buyers. <strong>Vega</strong>: IV sensitivity; high IV = paying up. <strong>Gamma</strong>: how fast delta changes, peak near expiry/ATM. The payoff builder shows Black-Scholes estimates.</p>') +
    card('vb-b', 'clock', 'Timeframes', 'Day vs swing trading', '<p><strong>Day</strong>: in and out the same session — needs liquidity and fast decisions; costs bite. <strong>Swing</strong>: days to weeks riding a trend on daily charts. Calmer to learn first, but overnight gaps are real.</p>') +
    card('vb-g', 'layers', 'Price Action', 'Order blocks explained', '<p>The last opposing candle before a strong move: last down-candle before a rally = <span class="pos"><b>demand</b></span> zone; last up-candle before a fall = <span class="neg"><b>supply</b></span> zone. “Mitigated” once price trades through. Zones fail often — plan risk around them, never trust them blindly.</p>') +
    card('vb-a', 'bolt', 'Price Action', 'Liquidity zones', '<p>Stops and breakout orders cluster beyond obvious highs/lows. Price often sweeps just past a level, triggers them, then reverses — the classic fake breakout. Avoid parking stops in the most obvious spot.</p>') +
    card('vb-b', 'chart', 'Indicators', 'RSI & MACD basics', '<p><strong>RSI</strong> (0–100): above ~70 overbought, below ~30 oversold — strong trends stay extreme. <strong>MACD</strong> compares two EMAs; the histogram shows momentum expanding or fading. Indicators lag — confirm a plan, don’t replace it.</p>') +
    card('vb-v', 'risk', 'Risk', 'Risk management: the 1% rule', '<p>Risk ~1% of capital per trade: quantity = (capital × 1%) ÷ (entry − stop). On ₹2,00,000 that’s ₹2,000 — 10 losses cost ~10%, survivable. Set a daily loss limit, journal every trade, never average a losing F&amp;O position.</p>') +
    '</div>' +
    '<section class="card" style="margin-top:14px"><h3 class="sec">' + secIc('journal') + 'Glossary</h3><div class="tbl-wrap"><table class="tbl"><tbody>' +
    [['ATM / ITM / OTM', 'At / in / out of the money — strike vs spot relationship.'],
     ['Basis / premium', 'Futures price minus spot. Positive = premium, negative = discount.'],
     ['Breakeven', 'Spot at expiry where a strategy P&L = 0 (before costs).'],
     ['EMA', 'Exponential moving average — trend reference weighted to recent prices.'],
     ['IV', 'Implied volatility — the move the option premium is pricing in.'],
     ['Lot size', 'Minimum contract quantity for F&O; P&L = points × lot size × lots.'],
     ['MTM', 'Mark-to-market — current unrealised profit/loss.'],
     ['OI', 'Open interest — total open contracts at a strike/instrument.'],
     ['Pivot levels', 'R1/R2 resistance and S1/S2 support computed from prior day high/low/close.'],
     ['Slippage', 'Difference between expected and actual fill price.'],
     ['Theta decay', 'Daily loss of option time value as expiry approaches.'],
     ['Volume ratio', 'Today’s volume vs its recent average (×2 = twice usual).']]
      .map(r => '<tr><td><b>' + r[0] + '</b></td><td class="muted">' + r[1] + '</td></tr>').join('') +
    '</tbody></table></div><div class="warn-line">Trading and F&amp;O involve substantial risk of loss. Learn and paper-trade first, and consider a SEBI-registered investment adviser for personal advice.</div></section>';
}
/* ---------- Router & wiring ---------- */
function route() {
  const h = (location.hash || '#/fno').replace(/^#\//, '');
  const [name, arg] = h.split('/');
  return { name: name || 'fno', arg: arg ? decodeURIComponent(arg) : null };
}
function render() {
  const { name, arg } = route();
  const app = $('#app');
  $$('[data-route]').forEach(a => a.classList.toggle('active', a.dataset.route === name || (name === 'stock' && a.dataset.route === 'board')));
  if (name === 'fno') { app.innerHTML = heroHtml() + viewFno(); bindFno(state.fnoSymbol || 'NIFTY'); }
  else if (name === 'board') { app.innerHTML = viewBoard(); drawXray(); }
  else if (name === 'screener') { app.innerHTML = viewScreener(); bindScreener(); }
  else if (name === 'stock' && arg) { app.innerHTML = viewStock(arg); drawChart(state.detail); }
  else if (name === 'watchlist') app.innerHTML = viewWatchlist();
  else if (name === 'paper') app.innerHTML = viewPaper();
  else if (name === 'tools') { app.innerHTML = viewTools(); bindTools(); }
  else if (name === 'learn') app.innerHTML = viewLearn();
  else { app.innerHTML = heroHtml() + viewFno(); bindFno(state.fnoSymbol || 'NIFTY'); }
  bindCommon();
}
function bindScreener() {
  const f = state.screen;
  const bind = (id, key, parse) => { const el = $(id); if (el) el.oninput = el.onchange = () => { f[key] = parse ? parse(el) : el.value; const pos = el.selectionStart; render(); const n = $(id); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch (e) {} } }; };
  bind('#fQ', 'q'); bind('#fSector', 'sector'); bind('#fTrend', 'trend');
  bind('#fRsiMin', 'rsiMin'); bind('#fRsiMax', 'rsiMax'); bind('#fMinVol', 'minVol');
  bind('#fSort', 'sort'); bind('#fNear52', 'near52', el => el.checked);
  $$('[data-sort]').forEach(b => b.onclick = () => {
    if (f.sort === b.dataset.sort) f.dir *= -1; else { f.sort = b.dataset.sort; f.dir = -1; }
    render();
  });
}
function bindCommon() {
  const hc = $('#heroClose'); if (hc) hc.onclick = () => { store.set('heroDismissed', true); render(); };
  $$('[data-tf]').forEach(b => b.onclick = async () => {
    state.tf = b.dataset.tf; store.set('tf', state.tf); state.market = null; render();
    await loadMarket(true); render();
  });
  $$('[data-why]').forEach(b => b.onclick = () => {
    const k = b.dataset.why;
    state.expanded.has(k) ? state.expanded.delete(k) : state.expanded.add(k);
    render();
  });
  $$('[data-watch]').forEach(b => b.onclick = async () => { b.disabled = true; await toggleWatch(b.dataset.watch); });
  $$('[data-alert]').forEach(b => b.onclick = () => alertModal(b.dataset.alert));
  $$('[data-trade]').forEach(b => b.onclick = () => { const [side, sym] = b.dataset.trade.split(/:(.+)/); tradeModal(side, sym); });
  $$('[data-range]').forEach(b => b.onclick = () => { state.detailRange = b.dataset.range; const { arg } = route(); state.detail = null; render(); loadStock(arg); });
  $$('[data-retry]').forEach(b => b.onclick = async () => {
    const what = b.dataset.retry;
    if (what === 'market') { render(); await loadMarket(true); render(); }
    else if (what === 'fno') { await loadFno(state.fnoSymbol || 'NIFTY'); }
    else if (what.startsWith('stock:')) loadStock(what.slice(6));
  });
  $$('[data-delalert]').forEach(b => b.onclick = async () => {
    const alert = state.alerts.find(a => String(a.id) === b.dataset.delalert);
    if (state.user) {
      b.disabled = true;
      try {
        await syncFromResponse(await userPost({ action: 'alert_delete', id: alert ? alert.id : b.dataset.delalert }));
        toast('Alert deleted <span class="muted">(' + SAVED_LABEL.toLowerCase() + ')</span>');
      } catch (e) { if (state.user) toast('Could not delete alert: ' + esc(e.message)); }
      render(); return;
    }
    state.alerts = state.alerts.filter(a => a.id != b.dataset.delalert); saveWatch(); render();
  });
  $$('[data-rearm]').forEach(b => b.onclick = () => { const a = state.alerts.find(x => x.id == b.dataset.rearm); if (a) a.triggered = false; saveWatch(); render(); });
  $$('[data-closefno]').forEach(b => b.onclick = () => closeFno(+b.dataset.closefno));
  $$('[data-closefno-server]').forEach(b => b.onclick = async () => { b.disabled = true; await closeServerFno(+b.dataset.closefnoServer); });
  const hs = $('#howScores'); if (hs) hs.onclick = scoresModal;
  const pr = $('#paperReset');
  if (pr) pr.onclick = () => {
    openModal('<h3>Reset paper account?</h3><p class="muted">Cash returns to ₹10,00,000 and all positions/journal are cleared. This cannot be undone.' +
      (state.user ? ' This resets the portfolio <strong>saved to your account (database)</strong>.' : ' ' + GUEST_LABEL) + '</p>' +
      '<div class="row" style="margin-top:14px"><button class="btn red" id="prYes">Yes, reset</button><button class="btn ghost" onclick="closeModal()">Cancel</button></div>');
    $('#prYes').onclick = async () => {
      if (state.user) {
        const btn = $('#prYes'); btn.disabled = true; btn.textContent = 'Resetting…';
        try {
          await syncFromResponse(await userPost({ action: 'paper_reset' }));
          closeModal(); toast('Paper account reset to ₹10,00,000 <span class="muted">(' + SAVED_LABEL.toLowerCase() + ')</span>');
        } catch (e) {
          if (state.user) { toast('Could not reset paper account: ' + esc(e.message)); btn.disabled = false; btn.textContent = 'Yes, reset'; return; }
        }
        render(); return;
      }
      state.paper = { cash: START_CASH, positions: {}, trades: [], realised: 0, fnoPositions: [], fnoRealised: 0 };
      savePaper(); closeModal(); toast('Paper account reset to ₹10,00,000' + guestPromptSuffix()); render();
    };
  };
}
window.closeModal = closeModal;
window.addEventListener('hashchange', () => {
  const { name, arg } = route();
  window.scrollTo(0, 0);
  if (name === 'stock' && arg && (!state.detail || state.detail.symbol !== arg)) { render(); loadStock(arg); return; }
  if (name === 'fno' && !state.fno && !state.fnoErr) { render(); loadFno(state.fnoSymbol || 'NIFTY'); return; }
  render();
  /* Fresh server LTP/P&L when opening account-backed views. */
  if (state.user && (name === 'paper' || name === 'watchlist' || name === 'fno'))
    loadUserData().then(ok => { if (ok) render(); });
});
let resizeT;
window.addEventListener('resize', () => { clearTimeout(resizeT); resizeT = setTimeout(render, 250); });
function initTheme() {
  const t = store.get('theme', 'dark');
  document.documentElement.dataset.theme = t;
}
$('#themeBtn').onclick = () => {
  const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
  document.documentElement.dataset.theme = next; store.set('theme', next); render();
};
$('#refreshBtn').onclick = async () => {
  toast('Refreshing delayed data…');
  await loadMarket(true);
  if (state.user) await loadUserData();
  const { name, arg } = route();
  if (name === 'stock' && arg) await loadStock(arg);
  else if (name === 'fno') await loadFno(state.fnoSymbol || 'NIFTY');
  else render();
  toast(state.marketErr ? 'Refresh failed: ' + esc(state.marketErr) : 'Updated · as of ' + fmtDate(state.market && state.market.asOf));
};
initTheme();
document.title = BRAND + ' — F&O, Indian Stock Screener & Paper Trading';
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
(async function boot() {
  render(); renderAuth();
  restoreSession(); /* GET /api/auth -> restore login, then GET /api/user */
  await loadMarket(true);
  render();
  if (route().name === 'fno') loadFno(state.fnoSymbol || 'NIFTY');
  setInterval(async () => {
    if (state.market && state.market.marketOpen) {
      await loadMarket(true);
      if (state.user) await loadUserData();
      render();
    }
  }, 60000);
})();
