'use strict';
// Real database access: Supabase Postgres via PostgREST, service-role key
// from Vercel env (SUPABASE_URL, SUPABASE_SERVICE_KEY). Tables are
// namespaced stock_* with RLS enabled; only this server code (service role)
// can read/write them.
const URL_ = process.env.SUPABASE_URL;
const KEY = process.env.SUPABASE_SERVICE_KEY;

function configured() { return Boolean(URL_ && KEY); }

async function rest(method, path, body, prefer) {
  if (!configured()) throw new Error('Database not configured (SUPABASE_URL/SUPABASE_SERVICE_KEY missing)');
  const res = await fetch(URL_ + '/rest/v1/' + path, {
    method,
    headers: {
      apikey: KEY, Authorization: 'Bearer ' + KEY,
      'Content-Type': 'application/json',
      Prefer: prefer || 'return=representation',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) {
    const msg = (data && (data.message || data.hint)) || ('DB error ' + res.status);
    const e = new Error(msg); e.status = res.status; e.data = data; throw e;
  }
  return data;
}

const select = (table, query) => rest('GET', table + '?' + query);
const insert = (table, row) => rest('POST', table, row);
const upsert = (table, row, onConflict) =>
  rest('POST', table + (onConflict ? '?on_conflict=' + onConflict : ''), row,
    'return=representation,resolution=merge-duplicates');
const update = (table, query, patch) => rest('PATCH', table + '?' + query, patch);
const remove = (table, query) => rest('DELETE', table + '?' + query);

module.exports = { configured, rest, select, insert, upsert, update, remove };
