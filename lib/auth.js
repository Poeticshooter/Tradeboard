'use strict';
const crypto = require('crypto');
const db = require('./db');

const COOKIE = 'tb_session';
const TTL_MS = 30 * 24 * 3600 * 1000;

function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}
function newSalt() { return crypto.randomBytes(16).toString('hex'); }
function tokenHash(token) { return crypto.createHash('sha256').update(token).digest('hex'); }

function parseCookies(req) {
  const out = {};
  const raw = (req.headers && req.headers.cookie) || '';
  raw.split(';').forEach(p => {
    const i = p.indexOf('=');
    if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return out;
}

async function createSession(res, userId, req) {
  const token = crypto.randomBytes(32).toString('hex');
  await db.insert('stock_sessions', {
    token_hash: tokenHash(token), user_id: userId,
    expires_at: new Date(Date.now() + TTL_MS).toISOString(),
  });
  res.setHeader('Set-Cookie',
    COOKIE + '=' + token + '; Path=/; HttpOnly; ' + ((req && req.headers['x-forwarded-proto'] === 'https') ? 'Secure; ' : '') + 'SameSite=Lax; Max-Age=' + (TTL_MS / 1000));
}

async function currentUser(req) {
  const token = parseCookies(req)[COOKIE];
  if (!token) return null;
  const rows = await db.select('stock_sessions',
    'token_hash=eq.' + tokenHash(token) + '&select=user_id,expires_at');
  if (!rows.length || new Date(rows[0].expires_at) < new Date()) return null;
  const users = await db.select('stock_users', 'id=eq.' + rows[0].user_id + '&select=id,email');
  return users[0] || null;
}

async function destroySession(req, res) {
  const token = parseCookies(req)[COOKIE];
  if (token) await db.remove('stock_sessions', 'token_hash=eq.' + tokenHash(token));
  res.setHeader('Set-Cookie', COOKIE + '=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0');
}

function json(res, status, obj) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(obj));
}
async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') { try { return JSON.parse(req.body); } catch { return {}; } }
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString('utf8');
  try { return raw ? JSON.parse(raw) : {}; } catch { return {}; }
}

module.exports = { hashPassword, newSalt, createSession, currentUser, destroySession, json, readBody };
