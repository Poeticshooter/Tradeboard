'use strict';

/**
 * TradeBoard India — zero-dependency local dev server.
 *
 * Serves the static site from public/ and routes /api/<name> to the
 * matching Vercel-style serverless handler in api/<name>.js, so local
 * behaviour mirrors production on Vercel as closely as possible.
 *
 * Usage:  npm start            (PORT env var, default 3000)
 *         PORT=8080 npm start
 *
 * Handlers may use either style:
 *   res.status(200).json({ ok: true })        // Vercel helpers
 *   res.writeHead(200, {...}); res.end(json)  // raw Node
 * CommonJS (module.exports = handler) and ESM (export default handler)
 * handlers are both supported.
 */

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ROOT = path.join(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const API_DIR = path.join(ROOT, 'api');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
};

/** Cache of loaded API handlers, keyed by absolute file path. */
const handlerCache = new Map();

/**
 * Load an api/*.js handler, supporting CommonJS and ESM default exports.
 * Returns the handler function.
 */
async function loadHandler(filePath) {
  if (handlerCache.has(filePath)) return handlerCache.get(filePath);

  let mod;
  try {
    // Fresh require each cold load; delete cache so edits are picked up
    // on server restart without stale modules.
    delete require.cache[require.resolve(filePath)];
    mod = require(filePath);
  } catch (err) {
    // ESM handler (export default ...) in a CommonJS package, or a
    // handler that itself imports ESM — fall back to dynamic import.
    if (
      err &&
      (err.code === 'ERR_REQUIRE_ESM' ||
        /Cannot use import statement|Unexpected token 'export'/.test(
          String(err.message)
        ))
    ) {
      mod = await import(pathToFileURL(filePath).href);
    } else {
      throw err;
    }
  }

  const handler =
    typeof mod === 'function'
      ? mod
      : mod && typeof mod.default === 'function'
        ? mod.default
        : mod && typeof mod.handler === 'function'
          ? mod.handler
          : null;

  if (!handler) {
    throw new Error(
      `${path.relative(ROOT, filePath)} does not export a handler function ` +
        '(expected module.exports = handler or export default handler)'
    );
  }

  handlerCache.set(filePath, handler);
  return handler;
}

/**
 * Add Vercel-style helpers (res.status / res.json / res.send) to the raw
 * Node response, without breaking handlers that use res.end() directly.
 */
function decorateResponse(res) {
  if (typeof res.status !== 'function') {
    res.status = function status(code) {
      res.statusCode = code;
      return res;
    };
  }
  if (typeof res.json !== 'function') {
    res.json = function json(body) {
      if (!res.headersSent) {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
      }
      res.end(JSON.stringify(body));
      return res;
    };
  }
  if (typeof res.send !== 'function') {
    res.send = function send(body) {
      if (body !== null && typeof body === 'object') return res.json(body);
      if (!res.headersSent && !res.getHeader('Content-Type')) {
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      }
      res.end(body == null ? '' : String(body));
      return res;
    };
  }
  return res;
}

function sendJson(res, statusCode, body) {
  decorateResponse(res);
  if (!res.headersSent) {
    res.setHeader('Cache-Control', 'no-store');
  }
  res.status(statusCode).json(body);
}

/** Read and JSON-parse a request body (for POST handlers), if present. */
function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw) return resolve(undefined);
      const type = String(req.headers['content-type'] || '');
      if (type.includes('application/json')) {
        try {
          return resolve(JSON.parse(raw));
        } catch {
          return resolve(raw); // let the handler decide how to handle it
        }
      }
      resolve(raw);
    });
    req.on('error', reject);
  });
}

async function handleApi(req, res, pathname, searchParams) {
  // /api/market -> api/market.js ; reject anything that could traverse.
  const name = pathname.slice('/api/'.length).replace(/\/+$/, '');
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(name)) {
    return sendJson(res, 404, { ok: false, error: 'Unknown API route' });
  }

  const filePath = path.join(API_DIR, `${name}.js`);
  if (!fs.existsSync(filePath)) {
    return sendJson(res, 404, {
      ok: false,
      error: `API handler not found: api/${name}.js`,
    });
  }

  // Vercel-style req.query (plain object; repeated keys become arrays).
  const query = {};
  for (const [key, value] of searchParams) {
    if (key in query) {
      query[key] = Array.isArray(query[key])
        ? [...query[key], value]
        : [query[key], value];
    } else {
      query[key] = value;
    }
  }
  req.query = query;

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    try {
      req.body = await readBody(req);
    } catch {
      return sendJson(res, 400, { ok: false, error: 'Could not read request body' });
    }
  }

  decorateResponse(res);
  if (!res.headersSent) res.setHeader('Cache-Control', 'no-store');

  try {
    const handler = await loadHandler(filePath);
    await handler(req, res);
    if (!res.writableEnded) {
      // Handler returned without responding — don't hang the client.
      sendJson(res, 500, {
        ok: false,
        error: `api/${name}.js returned without sending a response`,
      });
    }
  } catch (err) {
    console.error(`[dev-server] api/${name}.js error:`, err);
    if (!res.headersSent && !res.writableEnded) {
      sendJson(res, 500, {
        ok: false,
        error: 'Internal server error',
        detail: process.env.NODE_ENV === 'production' ? undefined : String(err && err.message),
      });
    } else if (!res.writableEnded) {
      res.end();
    }
  }
}

function serveStatic(req, res, pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Bad request');
  }

  // Resolve inside public/ and refuse path traversal outside it.
  let filePath = path.normalize(path.join(PUBLIC_DIR, decoded));
  if (filePath !== PUBLIC_DIR && !filePath.startsWith(PUBLIC_DIR + path.sep)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Forbidden');
  }

  const candidates = [];
  if (decoded === '/' || decoded === '') {
    candidates.push(path.join(PUBLIC_DIR, 'index.html'));
  } else {
    candidates.push(filePath);
    // cleanUrls parity with Vercel: /about -> public/about.html
    if (!path.extname(filePath)) candidates.push(`${filePath}.html`);
    candidates.push(path.join(filePath, 'index.html'));
  }

  const found = candidates.find((candidate) => {
    try {
      return fs.statSync(candidate).isFile();
    } catch {
      return false;
    }
  });

  if (!found) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Not found');
  }

  const ext = path.extname(found).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const isHtml = ext === '.html';

  fs.readFile(found, (err, data) => {
    if (err) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Internal server error');
    }
    res.writeHead(200, {
      'Content-Type': contentType,
      'Content-Length': data.length,
      // Mirror vercel.json: short cache for assets, revalidate HTML.
      'Cache-Control': isHtml
        ? 'public, max-age=0, must-revalidate'
        : 'public, max-age=3600, stale-while-revalidate=86400',
    });
    res.end(req.method === 'HEAD' ? undefined : data);
  });
}

function createServer() {
  return http.createServer((req, res) => {
    let url;
    try {
      url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    } catch {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Bad request');
    }

    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      handleApi(req, res, url.pathname, url.searchParams).catch((err) => {
        console.error('[dev-server] unhandled API error:', err);
        if (!res.writableEnded) {
          sendJson(res, 500, { ok: false, error: 'Internal server error' });
        }
      });
      return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Method not allowed');
    }

    serveStatic(req, res, url.pathname);
  });
}

/**
 * Start listening. Returns the http.Server.
 * Port 0 picks an ephemeral port (used by tests).
 */
function startServer(port = Number(process.env.PORT) || 3000, host) {
  const server = createServer();
  server.listen(port, host, () => {
    const address = server.address();
    const actualPort = address && typeof address === 'object' ? address.port : port;
    console.log(`TradeBoard India dev server running at http://localhost:${actualPort}`);
    console.log('  Static: public/   API: /api/market  /api/stock  /api/health');
  });
  return server;
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  const server = startServer(port);
  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(
        `Port ${port} is already in use. Try: PORT=${port + 1} npm start`
      );
    } else {
      console.error('[dev-server] failed to start:', err);
    }
    process.exit(1);
  });
}

module.exports = { createServer, startServer };
