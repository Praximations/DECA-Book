// A pretend live workspace for the tests: just enough of the real server's contract.
// Run it by hand with:  node test/stub-server.mjs 4999
import http from 'node:http';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { pathToFileURL } from 'node:url';

const PAGES = ['p01-executive-summary', 'p04-introduction', 'p07-findings', 'p12-proposed-plan', 'p20-budget-bibliography'];

const shell = (title, body, script) => `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title><style>
  body { margin: 0; background: #1b1b1f; color: #e8e6e3; font: 13px/1.5 system-ui, sans-serif; }
  h1 { font-size: 15px; margin: 0; padding: 12px 14px; background: #26262c; border-bottom: 1px solid #3a3a42; color: #e2b877; }
  h2 { font-size: 11px; letter-spacing: .08em; text-transform: uppercase; color: #9a968f; margin: 14px 14px 4px; }
  .row { display: flex; gap: 8px; align-items: center; padding: 6px 14px; border-bottom: 1px solid #2a2a30; cursor: pointer; }
  .dot { width: 9px; height: 9px; border-radius: 50%; background: #5fbf7a; flex: none; } .dot.b { background: #6aa5e8; } .dot.g { background: #e2b877; }
  .tag { margin-left: auto; font-size: 11px; color: #9a968f; }
  .sheet { background: #fcf9f3; color: #2a2a2a; margin: 24px auto; padding: 40px; width: 60%; min-height: 420px; box-shadow: 0 2px 18px #0008; }
  .cols { display: flex; height: calc(100vh - 44px); } .thumbs { width: 190px; border-right: 1px solid #3a3a42; overflow: auto; } .stage { flex: 1; overflow: auto; }
  .row.on { background: #3a3222; }
</style></head><body>${body}<script>${script}</script></body></html>`;

const teamPage = () => shell('Team', `<h1>Team (stub workspace)</h1>
  <h2>Page tracker</h2>${PAGES.map((p, i) => `<div class="row" data-file="${p}.html"><span class="dot ${['', 'b', 'g'][i % 3]}"></span>${p.replace(/-/g, ' ')}<span class="tag">${['done', 'Maya', 'draft'][i % 3]}</span></div>`).join('')}
  <h2>Online now</h2><div class="row"><span class="dot"></span>Maya<span class="tag">p07</span></div><div class="row"><span class="dot b"></span>Leo<span class="tag">p12</span></div>
  <h2>Claude sessions</h2><div class="row"><span class="dot g"></span>Maya's Claude<span class="tag">p04</span></div>
  <h2>Team chat</h2><div class="row">Leo: can someone check the chart on p07?</div><div class="row">Maya: on it</div>`,
`const tell = (m) => window.parent.postMessage(m, '*');
  document.querySelectorAll('[data-file]').forEach((el) => el.addEventListener('click', () => tell({ type: 'deca-open-page', file: el.dataset.file })));
  tell({ type: 'deca-unread', count: 3 });
  (async function poll() { for (;;) { try { const r = await fetch('/api/events?who=team'); if (!r.ok) return; (await r.json()).events.forEach(tell); } catch { await new Promise((r) => setTimeout(r, 500)); } } })();`);

const bookPage = () => shell('Book editor', `<h1>DECA Book editor (stub workspace)</h1><div class="cols">
  <div class="thumbs">${PAGES.map((p) => `<div class="row" data-file="${p}.html">${p.replace(/-/g, ' ')}</div>`).join('')}</div>
  <div class="stage"><div class="sheet"><h3 id="title" style="font:28px Georgia,serif;margin:0 0 12px">I. Executive Summary</h3><p>Customer loyalty and repeat engagement.</p><p id="where">No page chosen yet.</p></div></div></div>`,
`window.addEventListener('message', (e) => {
    if (!e.data || e.data.type !== 'deca-goto') return;
    document.querySelectorAll('.row').forEach((el) => el.classList.toggle('on', el.dataset.file === e.data.file));
    document.getElementById('where').textContent = 'Showing ' + e.data.file;
    fetch('/api/note', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ goto: e.data.file }) });
  });
  (async function poll() { for (;;) { try { const r = await fetch('/api/events?who=book'); if (!r.ok) return; await r.json(); } catch { await new Promise((r) => setTimeout(r, 500)); } } })();`);

export function startStub({ passcode = 'olive-lemon-123', port = 0, pollMs = 2000 } = {}) {
  const sessions = new Map(); // cookie value -> name
  const stub = { passcode, log: [], notes: [], logins: 0, wrongTries: 0, aborted: 0, waiters: [], queued: [] };

  const send = (res, status, body, headers = {}) => {
    const text = typeof body === 'string' ? body : JSON.stringify(body);
    res.writeHead(status, { 'content-type': typeof body === 'string' ? 'text/html; charset=utf-8' : 'application/json', ...headers });
    res.end(text);
  };
  const readBody = (req) => new Promise((resolve) => { const parts = []; req.on('data', (c) => parts.push(c)); req.on('end', () => resolve(Buffer.concat(parts))); });

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://stub');
    const p = url.pathname;
    const value = (/(?:^|;\s*)deca_live=([^;]+)/.exec(req.headers.cookie || '') || [])[1];
    const me = sessions.get(value);

    // Test controls (no sign-in needed)
    if (p === '/__test/log') return send(res, 200, { log: stub.log, notes: stub.notes, logins: stub.logins, aborted: stub.aborted });
    if (p === '/__test/push') { stub.push(JSON.parse(await readBody(req))); return send(res, 200, { ok: true }); }
    if (p === '/__test/restart') { send(res, 200, { ok: true }); setTimeout(() => stub.restart(Number(url.searchParams.get('down')) || 3000), 100); return; }
    if (p === '/__test/expire') { sessions.clear(); stub.waiters.splice(0).forEach((w) => w.finish()); return send(res, 200, { ok: true }); }

    stub.log.push({ method: req.method, path: req.url, cookie: me ? 'ok' : value ? 'bad' : 'none', rawCookie: req.headers.cookie || '', host: req.headers.host, origin: req.headers.origin || '', browser: /Mozilla/.test(req.headers['user-agent'] || '') });

    if (p === '/api/login' && req.method === 'POST') {
      let body = {};
      try { body = JSON.parse(await readBody(req)); } catch {}
      if (stub.wrongTries >= 5) return send(res, 429, { error: 'Too many wrong tries. Wait a minute and try again.' });
      if (String(body.passcode || '').trim().toLowerCase() !== passcode) { stub.wrongTries++; return send(res, 401, { error: 'That passcode is not right.' }); }
      const cookie = 'tok.' + crypto.randomBytes(12).toString('hex');
      sessions.set(cookie, String(body.name || 'Someone'));
      stub.logins++;
      return send(res, 200, { ok: true, name: body.name }, { 'set-cookie': `deca_live=${cookie}; Path=/; Max-Age=2592000; HttpOnly; SameSite=Lax` });
    }
    if (p === '/login') return send(res, 200, shell('Sign in', '<h1>Sign in</h1>', ''));
    if (p === '/api/plain401') return send(res, 401, { error: 'A different kind of no.' });
    if (!me) {
      if (p === '/api/gz401') { res.writeHead(401, { 'content-type': 'application/json', 'content-encoding': 'gzip' }); return res.end(zlib.gzipSync('{"error":"Sign in again.","login":true}')); }
      return p.startsWith('/api/') ? send(res, 401, { error: 'Sign in again.', login: true }) : (res.writeHead(302, { location: '/login' }), res.end());
    }

    if (p === '/api/state') return send(res, 200, { live: { me, branch: 'main', link: null } });
    if (p === '/api/echo') { await readBody(req); return send(res, 200, { method: req.method, headers: req.headers }, { 'set-cookie': 'sneaky=1; Path=/', 'access-control-allow-origin': '*' }); }
    if (p === '/api/note') { stub.notes.push(JSON.parse(await readBody(req))); return send(res, 200, { ok: true }); }
    if (p === '/api/upload' && req.method === 'POST') {
      const body = await readBody(req);
      return send(res, 200, { ok: true, name: url.searchParams.get('name'), bytes: body.length, sha256: crypto.createHash('sha256').update(body).digest('hex') });
    }
    if (p === '/api/events') { // a long-poll: answers when there is news, or after pollMs
      const who = url.searchParams.get('who') || 'team';
      const waiting = stub.queued.filter((e) => e.who === who);
      if (waiting.length) { stub.queued = stub.queued.filter((e) => e.who !== who); return send(res, 200, { events: waiting.map((e) => e.message) }); }
      const waiter = { who, events: [], finish: () => { clearTimeout(timer); stub.waiters = stub.waiters.filter((w) => w !== waiter); if (!res.writableEnded) send(res, sessions.has(value) ? 200 : 401, sessions.has(value) ? { events: waiter.events } : { error: 'Sign in again.', login: true }); } };
      const timer = setTimeout(waiter.finish, Number(url.searchParams.get('wait')) || pollMs);
      res.on('close', () => { if (!res.writableEnded) { stub.aborted++; clearTimeout(timer); stub.waiters = stub.waiters.filter((w) => w !== waiter); } });
      stub.waiters.push(waiter);
      return;
    }
    if (p === '/big') { // a streamed download
      res.writeHead(200, { 'content-type': 'application/octet-stream' });
      const chunk = Buffer.alloc(1024 * 1024, 7);
      for (let i = 0; i < (Number(url.searchParams.get('mb')) || 1); i++) if (!res.write(chunk)) await new Promise((r) => res.once('drain', r));
      return res.end();
    }
    const framing = { 'x-frame-options': 'DENY', 'content-security-policy': "default-src 'self' 'unsafe-inline'; frame-ancestors 'none'", 'set-cookie': 'sneaky=1; Path=/' };
    if (p === '/team') return send(res, 200, teamPage(), framing);
    if (p === '/') return send(res, 200, bookPage(), framing);
    return send(res, 404, { error: 'Not here.' });
  });

  /** Hands a message to the page that is waiting in a long-poll (or keeps it for its next one). */
  stub.push = ({ who = 'team', message }) => {
    const waiter = stub.waiters.find((w) => w.who === who);
    if (waiter) { waiter.events.push(message); waiter.finish(); } else stub.queued.push({ who, message });
  };
  stub.expireAll = () => sessions.clear();
  stub.close = () => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); });
  const listen = (wanted) => new Promise((resolve) => server.listen(wanted, '127.0.0.1', () => {
    stub.port = server.address().port;
    stub.url = `http://127.0.0.1:${stub.port}`;
    resolve(stub);
  }));
  /** Like the host stopping and starting again: gone for a while, then back on a NEW address, same sign-ins. */
  stub.restart = async (downMs) => {
    await stub.close();
    await new Promise((resolve) => setTimeout(resolve, downMs));
    await listen(0);
    if (stub.onRestart) stub.onRestart(stub);
  };
  return listen(port);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const stub = await startStub({ port: Number(process.argv[2]) || 4999 });
  console.log(`Pretend workspace on ${stub.url} (passcode: ${stub.passcode})`);
}
