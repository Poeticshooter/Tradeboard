'use strict';
const db = require('../lib/db');
const auth = require('../lib/auth');

module.exports = async (req, res) => {
  try {
    if (!db.configured()) return auth.json(res, 503, { ok: false, error: 'Database not configured on server' });
    if (req.method === 'GET') {
      const user = await auth.currentUser(req);
      return auth.json(res, 200, { ok: true, user });
    }
    if (req.method !== 'POST') return auth.json(res, 405, { ok: false, error: 'Method not allowed' });
    const body = await auth.readBody(req);
    const action = body.action;

    if (action === 'logout') {
      await auth.destroySession(req, res);
      return auth.json(res, 200, { ok: true });
    }
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return auth.json(res, 400, { ok: false, error: 'Enter a valid email' });
    if (password.length < 8) return auth.json(res, 400, { ok: false, error: 'Password must be at least 8 characters' });

    if (action === 'signup') {
      const existing = await db.select('stock_users', 'email=eq.' + encodeURIComponent(email) + '&select=id');
      if (existing.length) return auth.json(res, 409, { ok: false, error: 'Account already exists. Please login.' });
      const salt = auth.newSalt();
      const rows = await db.insert('stock_users', { email, salt, pass_hash: auth.hashPassword(password, salt) });
      const user = rows[0];
      await db.insert('stock_paper_account', { user_id: user.id, cash: 1000000 });
      await auth.createSession(res, user.id, req);
      return auth.json(res, 201, { ok: true, user: { id: user.id, email: user.email } });
    }
    if (action === 'login') {
      const rows = await db.select('stock_users', 'email=eq.' + encodeURIComponent(email) + '&select=id,email,salt,pass_hash');
      const user = rows[0];
      if (!user || auth.hashPassword(password, user.salt) !== user.pass_hash) {
        return auth.json(res, 401, { ok: false, error: 'Invalid email or password' });
      }
      await auth.createSession(res, user.id, req);
      return auth.json(res, 200, { ok: true, user: { id: user.id, email: user.email } });
    }
    return auth.json(res, 400, { ok: false, error: 'Unknown action' });
  } catch (e) {
    return auth.json(res, 500, { ok: false, error: e.message });
  }
};
