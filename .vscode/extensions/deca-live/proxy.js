'use strict';
// A tiny helper server that only this computer can reach.
//
// The DECA Live pages are shown inside VS Code in an <iframe>, and an iframe is not allowed to
// carry your sign-in to another website. So the iframe talks to this helper on 127.0.0.1, and the
// helper passes every request on to the real workspace with your sign-in cookie added.
// Nothing in this file needs VS Code, so it can be tested with plain Node.
const http = require('http');
const https = require('https');
const zlib = require('zlib');

const PER_CONNECTION = ['connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'proxy-connection', 'te', 'trailer', 'transfer-encoding', 'upgrade'];
// Never passed on to the workspace: the page's own cookies and its local address.
const DROP_FROM_REQUEST = new Set([...PER_CONNECTION, 'cookie', 'host', 'referer']);
// Never passed back to the page: cookies, and headers that would stop the page showing in a frame.
const DROP_FROM_RESPONSE = new Set([...PER_CONNECTION, 'set-cookie', 'x-frame-options', 'access-control-allow-origin', 'access-control-allow-credentials']);

/** A short, friendly answer when something goes wrong: JSON for /api calls, a small page otherwise. */
function sorry(req, res, status, message) {
  if (res.headersSent) return res.destroy();
  const json = String(req.url).startsWith('/api/') || /json/.test(req.headers.accept || '');
  const body = json
    ? JSON.stringify({ error: message })
    : `<!doctype html><meta charset="utf-8"><meta name="color-scheme" content="light dark"><body style="font:14px system-ui,sans-serif;padding:24px;opacity:.8"><p>${message}</p></body>`;
  res.writeHead(status, { 'content-type': (json ? 'application/json' : 'text/html') + '; charset=utf-8', 'cache-control': 'no-store' });
  res.end(body);
}

/** Reads a small compressed answer so we can look inside it. */
function unpack(buffer, encoding) {
  try {
    if (encoding === 'gzip') return zlib.gunzipSync(buffer);
    if (encoding === 'br') return zlib.brotliDecompressSync(buffer);
    if (encoding === 'deflate') return zlib.inflateSync(buffer);
  } catch { /* not readable: treat it as plain text */ }
  return buffer;
}

/**
 * getTarget() returns { base: 'https://…', cookie: '…' } for the workspace, or null when not connected.
 * onSignedOut(target) is called when the workspace says that sign-in is no longer good.
 */
function createProxy({ getTarget, onSignedOut = () => {} }) {
  const agents = { 'http:': new http.Agent({ keepAlive: true }), 'https:': new https.Agent({ keepAlive: true }) };
  let port = 0;

  const server = http.createServer((req, res) => {
    // Only pages that came from this helper may use it (stops other websites reaching your workspace).
    const mine = [`127.0.0.1:${port}`, `localhost:${port}`];
    if (!mine.includes(req.headers.host)) return sorry(req, res, 403, 'This address is not allowed.');
    const origin = req.headers.origin;
    if (!['GET', 'HEAD'].includes(req.method) && origin && !mine.includes(origin.replace(/^http:\/\//, ''))) {
      return sorry(req, res, 403, 'Only the DECA Live pages can do this.');
    }
    const target = getTarget();
    if (!target) return sorry(req, res, 503, 'Not connected to the workspace yet.');
    if (!String(req.url).startsWith('/')) return sorry(req, res, 400, 'That address does not look right.');

    const base = new URL(target.base);
    const headers = {};
    for (const [name, value] of Object.entries(req.headers)) if (!DROP_FROM_REQUEST.has(name)) headers[name] = value;
    headers.host = base.host;
    headers.cookie = `deca_live=${target.cookie}`;
    if (headers.origin) headers.origin = base.origin; // the workspace should see its own address

    const lib = base.protocol === 'https:' ? https : http;
    const up = lib.request({ protocol: base.protocol, hostname: base.hostname, port: base.port || undefined, method: req.method, path: req.url, headers, agent: agents[base.protocol] }, (answer) => {
      const out = {};
      for (const [name, value] of Object.entries(answer.headers)) if (!DROP_FROM_RESPONSE.has(name)) out[name] = value;
      for (const name of ['content-security-policy', 'content-security-policy-report-only']) {
        if (!out[name]) continue; // keep the page's own rules, minus the one that forbids frames
        const kept = [].concat(out[name]).join(';').split(';').filter((rule) => rule.trim() && !/^\s*frame-ancestors\b/i.test(rule));
        if (kept.length) out[name] = kept.join(';'); else delete out[name];
      }
      answer.on('error', () => res.destroy());

      // "Go to the sign-in page" means the sign-in has ended. Tell the add-on instead of showing a broken page.
      const redirect = answer.statusCode >= 300 && answer.statusCode < 400;
      if (redirect && /^(https?:\/\/[^/]+)?\/login([?#]|$)/.test(out.location || '')) {
        answer.resume();
        onSignedOut(target);
        return sorry(req, res, 401, 'Signing you in again…');
      }
      // A "401" answer is small: read it to see whether it means "sign in again", then pass it on.
      if (answer.statusCode === 401) {
        const parts = [];
        answer.on('data', (chunk) => parts.push(chunk));
        answer.on('end', () => {
          const body = Buffer.concat(parts);
          if (/"login"\s*:\s*true/.test(unpack(body, out['content-encoding']).toString())) onSignedOut(target);
          res.writeHead(401, out);
          res.end(body);
        });
        return;
      }
      res.writeHead(answer.statusCode, out);
      answer.pipe(res); // streamed, so long waits and big downloads work
    });
    up.on('error', () => sorry(req, res, 502, "Can't reach the workspace right now. The host may have stopped it, or your internet dropped."));
    res.on('close', () => { if (!res.writableFinished) up.destroy(); }); // the page went away: stop asking
    req.pipe(up); // streamed, so photo uploads are not held in memory
  });
  server.requestTimeout = 0; // big uploads on slow internet may take minutes

  const listen = (wanted) => new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(wanted, '127.0.0.1', () => { server.off('error', reject); resolve(); });
  });

  return {
    /** Starts on the port used last time if it is free (pages keep their saved settings), else any free port. */
    async start(preferred = 0) {
      try { await listen(preferred); } catch { await listen(0); }
      port = server.address().port;
      return port;
    },
    stop() {
      server.close();
      if (server.closeAllConnections) server.closeAllConnections();
      Object.values(agents).forEach((agent) => agent.destroy());
    },
    get port() { return port; },
    get origin() { return `http://127.0.0.1:${port}`; },
  };
}

module.exports = { createProxy };
