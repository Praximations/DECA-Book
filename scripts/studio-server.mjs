// The Studio server. It runs two ways:
//   npm run studio   this computer only, no sign-in            (scripts/studio.mjs)
//   npm run live     the shared live workspace for the team    (scripts/live.mjs)
//
// Both: live preview that rebuilds on every change, click-to-edit text written back into
// src/pages, photo swap, brand kit (tokens.css), book details (book.config.json), exports.
// Live adds: team sign-in, who-is-where, one editor per element at a time, a check that
// the text you replace is still the text you saw, page history with restore, and the link
// to GitHub (scripts/live/sync.mjs).
//
// Updates reach browsers by long-polling (/api/events), not a streaming connection,
// because free tunnels such as Cloudflare Quick Tunnels do not pass streams through.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import * as parse5 from 'parse5';
import { build, fillPage, pageFiles, SRC } from './build.mjs';
import { ROOT, DIST, config, mb } from './lib.mjs';
import { shortName } from './live/git.mjs';

const STUDIO = path.join(ROOT, 'studio');
const PAGES = path.join(SRC, 'pages');
const TOKENS = path.join(SRC, 'styles/tokens.css');
const CONFIG = path.join(ROOT, 'book.config.json');
const RAW_IMAGES = path.join(SRC, 'assets/images/raw');
const OPT = path.join(SRC, 'assets/images/optimized');
const TASKS = { pdf: 'PDF', canva: 'PowerPoint + Canva kit', condense: 'Condensed PDF', check: 'Penalty check', all: 'Everything' };
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.pdf': 'application/pdf', '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation', '.zip': 'application/zip' };

class HttpError extends Error { constructor(status, message, extra = {}) { super(message); this.status = status; this.extra = extra; } }

/* ---------- source mapping: an element in the built page -> its place in the page file ---------- */
/** Position in the built page -> position in the source file (null if inside a {{placeholder}}). */
function toSrc(map, off) {
  let delta = 0;
  for (const r of map) {
    if (off <= r.outStart) return off + delta;
    if (off < r.outEnd) return null;
    delta = r.srcEnd - r.outEnd;
  }
  return off + delta;
}
const lineOf = (text, off) => text.slice(0, off).split('\n').length;
const norm = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const textOf = (n) => (n.nodeName === '#text' ? n.value : (n.childNodes || []).map(textOf).join(''));
const INLINE = new Set(['br', 'b', 'strong', 'i', 'em', 'u', 'span', 'sup', 'sub', 'small', 'mark', 'a', 'code']);
const DROP = new Set(['script', 'style', 'iframe', 'object', 'embed', 'link', 'meta', 'base', 'form', 'input', 'button', 'svg', 'math', 'img', 'video', 'audio', 'template']);
const allInline = (n) => (n.childNodes || []).every((c) => !c.tagName || (INLINE.has(c.tagName) && allInline(c)));

/** Finds the element at `idxPath` (child-element indices from the page section) in a page file. */
function locate(file, idxPath) {
  if (!pageFiles().includes(file)) throw new HttpError(400, `unknown page ${file}`);
  if (!Array.isArray(idxPath) || idxPath.some((i) => !Number.isInteger(i) || i < 0)) throw new HttpError(400, 'bad element path');
  const src = fs.readFileSync(path.join(PAGES, file), 'utf8');
  const { html, map } = fillPage(src, config());
  const frag = parse5.parseFragment(html, { sourceCodeLocationInfo: true });
  let node = frag.childNodes.find((n) => n.tagName);
  for (const i of idxPath) {
    node = node.childNodes.filter((n) => n.tagName)[i];
    if (!node) throw new HttpError(409, 'That element is not in the page file any more (the page changed, or it is filled in automatically). Click it again.');
  }
  const loc = node.sourceCodeLocation;
  const start = toSrc(map, loc.startOffset);
  return { src, map, node, loc, start, line: start === null ? null : lineOf(src, start) };
}

/** Refuses an edit when the element is no longer what the person was looking at. */
function guardElement(node, guard) {
  if (!guard) return;
  const cls = norm(node.attrs.find((a) => a.name === 'class')?.value);
  if ((guard.tag && node.tagName !== String(guard.tag).toLowerCase()) || (guard.cls !== undefined && cls !== norm(guard.cls))) {
    throw new HttpError(409, 'This page changed while you were working on it. Click the element again and retry.');
  }
  if (guard.baseText !== undefined && norm(textOf(node)) !== norm(guard.baseText)) {
    throw new HttpError(409, 'Someone else changed this text while you were editing. Yours was NOT saved, so nothing was overwritten: copy your text, press Esc, and edit the new version.', { current: norm(textOf(node)) });
  }
}

/** Keeps only simple inline formatting from text typed in the browser. */
function sanitizeInline(html) {
  const frag = parse5.parseFragment(String(html).slice(0, 20000));
  const clean = (parent) => {
    const out = [];
    for (const n of parent.childNodes || []) {
      if (n.nodeName === '#text') { out.push(n); continue; }
      if (!n.tagName || DROP.has(n.tagName)) continue;
      clean(n);
      if (INLINE.has(n.tagName)) {
        n.attrs = n.attrs.filter((a) => (a.name === 'class' && /^[\w\- ]*$/.test(a.value)) || (n.tagName === 'a' && a.name === 'href' && /^(https?:|mailto:)/i.test(a.value)));
        out.push(n);
      } else out.push(...n.childNodes);
    }
    parent.childNodes = out;
    out.forEach((c) => { c.parentNode = parent; });
  };
  clean(frag);
  return parse5.serialize(frag);
}

/** Where an element's text sits in its page file. Throws a plain-language reason if it cannot be edited in place. */
function editableText(file, idxPath, guard) {
  const { src, map, node, loc } = locate(file, idxPath);
  if (!loc.endTag) throw new HttpError(400, 'This element has no text to edit.');
  guardElement(node, guard);
  if (!allInline(node)) throw new HttpError(400, 'This block holds other blocks or pictures. Click the exact line of text you want to change.');
  const a = loc.startTag.endOffset, b = loc.endTag.startOffset;
  const tok = map.find((r) => r.outStart >= a && r.outEnd <= b);
  if (tok) throw new HttpError(400, `This text is filled in from the book details (${tok.token}). Change it in the Details tab.`);
  const sa = toSrc(map, a), sb = toSrc(map, b);
  if (sa === null || sb === null) throw new HttpError(400, 'This text is filled in from the book details. Change it in the Details tab.');
  return { src, sa, sb };
}
function editInner(file, idxPath, innerHTML, guard) {
  const { src, sa, sb } = editableText(file, idxPath, guard);
  fs.writeFileSync(path.join(PAGES, file), src.slice(0, sa) + sanitizeInline(innerHTML) + src.slice(sb));
}

const ATTR_OK = {
  class: (v) => /^[\w\- ]{0,200}$/.test(v),
  style: (v) => v.length <= 400 && !/[<>{}]|url\s*\(|expression|@import/i.test(v),
  src: (v) => /^assets\/images\/[\w.\-]+$/.test(v),
  alt: (v) => v.length <= 200 && !/[<>]/.test(v),
};
function editAttr(file, idxPath, name, value, guard) {
  if (!ATTR_OK[name]) throw new HttpError(400, 'only class, style, src and alt can be changed here');
  if (value !== null && !ATTR_OK[name](String(value))) throw new HttpError(400, `that ${name} value is not allowed`);
  const { src, map, node, loc } = locate(file, idxPath);
  guardElement(node, guard);
  const ts = toSrc(map, loc.startTag.startOffset), te = toSrc(map, loc.startTag.endOffset);
  if (ts === null || te === null) throw new HttpError(400, 'this element sits inside a placeholder');
  let tag = src.slice(ts, te);
  const attr = loc.attrs && loc.attrs[name];
  const esc = String(value ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;');
  if (attr) {
    const sa = toSrc(map, attr.startOffset), sb = toSrc(map, attr.endOffset);
    if (sa === null || sb === null) throw new HttpError(400, 'this attribute is filled in from the book details');
    tag = tag.slice(0, sa - ts) + (value === null ? '' : `${name}="${esc}"`) + tag.slice(sb - ts);
  } else if (value !== null) {
    const close = tag.endsWith('/>') ? tag.length - 2 : tag.length - 1;
    tag = tag.slice(0, close).replace(/\s+$/, '') + ` ${name}="${esc}"` + tag.slice(close);
  } else return;
  tag = tag.replace(/[ \t]+(\/?>)$/, '$1');
  fs.writeFileSync(path.join(PAGES, file), src.slice(0, ts) + tag + src.slice(te));
}

/* ---------- tokens, book details, images, exports ---------- */
function readTokens() {
  const css = fs.readFileSync(TOKENS, 'utf8');
  return [...css.matchAll(/^\s*(--[\w-]+)\s*:\s*([^;]+);[ \t]*(?:\/\*\s*(.*?)\s*\*\/)?/gm)].map((m) => ({ name: m[1], value: m[2].trim(), note: (m[3] || '').trim() }));
}
function writeToken(name, value) {
  value = String(value).trim();
  if (!/^--[\w-]+$/.test(name) || !value || value.length > 200 || /[;{}<>]|url\s*\(|@import/i.test(value)) throw new HttpError(400, 'that value is not allowed');
  const css = fs.readFileSync(TOKENS, 'utf8');
  const re = new RegExp(`(^\\s*${name}\\s*:\\s*)([^;]+)(;)`, 'm');
  if (!re.test(css)) throw new HttpError(400, `token ${name} not found`);
  fs.writeFileSync(TOKENS, css.replace(re, (m, a, b, c) => a + value + c));
}
function writeConfig(key, value) {
  const cfg = JSON.parse(fs.readFileSync(CONFIG, 'utf8'));
  const cur = cfg[key];
  const editable = typeof cur === 'string' || (Array.isArray(cur) && cur.every((x) => typeof x === 'string'));
  if (!Object.hasOwn(cfg, key) || !editable) throw new HttpError(400, `"${key}" cannot be changed here`);
  value = String(value).slice(0, 2000).replace(/<(?!br\s*\/?>)[^>]*>/gi, '');
  cfg[key] = Array.isArray(cur) ? value.split('\n').map((s) => s.trim()).filter(Boolean) : value;
  fs.writeFileSync(CONFIG, JSON.stringify(cfg, null, 2) + '\n');
}
const images = () => fs.readdirSync(RAW_IMAGES).filter((f) => !f.startsWith('.')).sort().map((f) => {
  const base = f.replace(/\.[^.]+$/, '');
  const built = /\.svg$/i.test(f) ? f : fs.existsSync(path.join(OPT, base + '.png')) ? base + '.png' : base + '.jpg';
  return { raw: f, built: 'assets/images/' + built };
});
function outputs() {
  const name = config().outputName || 'DECA-Book';
  return [`${name}.pdf`, `${name}-compact.pdf`, `${name}.pptx`, `${name}-Canva-Kit.zip`]
    .filter((f) => fs.existsSync(path.join(DIST, f)))
    .map((f) => ({ file: f, size: mb(fs.statSync(path.join(DIST, f)).size), when: fs.statSync(path.join(DIST, f)).mtime }));
}

/* ---------- page tracker: who owns each page and how far along it is (docs/page-tracker.json) ---------- */
const TRACKER = path.join(ROOT, 'docs', 'page-tracker.json');
const STATUSES = ['todo', 'doing', 'review', 'done'];
function readTracker() {
  let saved = {};
  try { saved = JSON.parse(fs.readFileSync(TRACKER, 'utf8')); } catch {}
  return Object.fromEntries(pageFiles().map((f) => [f, {
    owner: String(saved[f]?.owner || '').replace(/[<>"\\]/g, '').slice(0, 30),
    status: STATUSES.includes(saved[f]?.status) ? saved[f].status : 'todo',
  }]));
}
/** One page per line, so two people changing different pages never collide in git. */
function writeTracker(t) {
  fs.writeFileSync(TRACKER, '{\n' + Object.entries(t).map(([f, v]) => `  ${JSON.stringify(f)}: ${JSON.stringify(v)}`).join(',\n') + '\n}\n');
}
function setTracker(file, patch) {
  const t = readTracker();
  if (!t[file]) throw new HttpError(400, 'unknown page');
  if (patch.status !== undefined) { if (!STATUSES.includes(patch.status)) throw new HttpError(400, 'unknown status'); t[file].status = patch.status; }
  if (patch.owner !== undefined) t[file].owner = String(patch.owner).replace(/[<>"\\\x00-\x1f]/g, '').trim().slice(0, 30);
  writeTracker(t);
  return t;
}

/** base + a URL path, or null if the path tries to leave base. */
function safeJoin(base, rel) {
  const clean = path.posix.normalize('/' + String(rel).replace(/\\/g, '/'));
  const full = path.resolve(base, '.' + clean);
  return full === base || full.startsWith(base + path.sep) ? full : null;
}

export async function startStudio({ port = 4321, host = '127.0.0.1', live = null, log = console.log } = {}) {
  const boot = crypto.randomUUID();

  /* ---------- events (long-poll) ---------- */
  let seq = 0;
  const backlog = [];
  const waiters = new Set();
  const emit = (type, data = {}) => {
    backlog.push({ id: ++seq, type, data });
    if (backlog.length > 400) backlog.shift();
    for (const w of [...waiters]) w();
  };

  /* ---------- people ---------- */
  const people = new Map(); // tab id -> { cid, name, page, editing: { file, path } | null, seen }
  const peopleList = () => [...people.values()].map(({ cid, name, page, editing }) => ({ cid, name, page, editing }));
  const touch = (cid, name, page) => {
    if (!cid || typeof cid !== 'string' || cid.length > 64) return null;
    let p = people.get(cid);
    const fresh = !p;
    if (!p) { p = { cid, name, page: null, editing: null, seen: 0 }; people.set(cid, p); }
    const moved = page !== undefined && page !== p.page;
    if (page !== undefined) p.page = page || null;
    p.name = name; p.seen = Date.now();
    if (fresh || moved) emit('presence', { people: peopleList() });
    return p;
  };
  const sameEl = (a, b) => a && b && a.file === b.file && a.path.join('.') === b.path.join('.');
  const lockedBy = (el, cid) => [...people.values()].find((p) => p.cid !== cid && sameEl(p.editing, el));
  const sweep = setInterval(() => {
    let gone = false;
    for (const [cid, p] of people) if (Date.now() - p.seen > 45000) { people.delete(cid); gone = true; }
    if (gone) emit('presence', { people: peopleList() });
  }, 10000);

  /* ---------- team chat (live only). Kept on the host computer, never sent to GitHub ---------- */
  const chatFile = path.join(ROOT, '.live', 'chat.jsonl');
  let chat = [];
  if (live) try { chat = fs.readFileSync(chatFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).slice(-500); } catch {}
  const lastSaid = new Map();
  function say(user, text) {
    text = String(text || '').replace(/[\x00-\x08\x0b-\x1f]/g, '').trim().slice(0, 600);
    if (!text) throw new HttpError(400, 'Type a message first.');
    if (Date.now() - (lastSaid.get(user.name) || 0) < 700) throw new HttpError(429, 'Slow down a little.');
    lastSaid.set(user.name, Date.now());
    const msg = { id: crypto.randomUUID(), at: new Date().toISOString(), who: user.name, text };
    chat.push(msg); if (chat.length > 500) chat.shift();
    fs.mkdirSync(path.dirname(chatFile), { recursive: true });
    fs.appendFileSync(chatFile, JSON.stringify(msg) + '\n');
    emit('chat', { msg });
    return msg;
  }

  /* ---------- rebuild on change ---------- */
  let timer = null, building = false, again = false;
  async function rebuild() {
    if (building) { again = true; return; }
    building = true;
    try { await build({ quiet: true }); emit('reload', {}); }
    catch (e) { emit('log', { text: '✗ build failed: ' + e.message }); }
    building = false;
    if (again) { again = false; rebuild(); }
  }
  const schedule = () => { clearTimeout(timer); timer = setTimeout(rebuild, 150); live?.sync.kick(); };
  const watchers = [
    fs.watch(SRC, { recursive: true }, (ev, name) => { if (name && !/assets[\\/]images[\\/]optimized/.test(name)) schedule(); }),
    fs.watch(ROOT, (ev, name) => { if (name === 'book.config.json') schedule(); }),
    // the tracker also changes when a Claude session's work is merged in
    fs.watch(path.join(ROOT, 'docs'), (ev, name) => { if (name === 'page-tracker.json') { clearTimeout(trackerTimer); trackerTimer = setTimeout(() => emit('tracker', { tracker: readTracker() }), 200); live?.sync.kick(); } }),
  ];
  let trackerTimer = null;
  /** A session claimed or released a page: move the tracker along for it. */
  function autoTracker(event, file, name) {
    const page = file.replace(/^src\/pages\//, '');
    const t = readTracker();
    if (!t[page]) return;
    if (event === 'claim') { if (t[page].status === 'todo') t[page].status = 'doing'; if (!t[page].owner) t[page].owner = name; }
    else if (event === 'release' && t[page].status === 'doing' && t[page].owner === name) t[page].status = 'review';
    writeTracker(t);
  }

  /* ---------- exports ---------- */
  let running = null;
  function run(task) {
    if (!TASKS[task]) throw new HttpError(400, 'unknown task');
    if (running) throw new HttpError(409, `${TASKS[running]} is still running`);
    running = task;
    emit('log', { text: `▶ ${TASKS[task]}…`, start: true });
    const child = spawn('npm', ['run', task, '--silent'], { cwd: ROOT, env: process.env, shell: true, windowsHide: true });
    const relay = (chunk) => chunk.toString().split('\n').filter((l) => l.trim()).forEach((text) => emit('log', { text }));
    child.stdout.on('data', relay); child.stderr.on('data', relay);
    child.on('error', (e) => { running = null; emit('done', { task, code: 1, outputs: outputs() }); emit('log', { text: '✗ ' + e.message }); });
    child.on('close', (code) => { running = null; emit('done', { task, code, outputs: outputs() }); });
  }

  function state(user) {
    const cfg = config();
    const editable = Object.fromEntries(Object.entries(cfg).filter(([, v]) => typeof v === 'string' || (Array.isArray(v) && v.every((x) => typeof x === 'string'))));
    return {
      root: ROOT, boot, pages: pageFiles(), config: editable, tokens: readTokens(), images: images(), outputs: outputs(), tasks: TASKS,
      limit: cfg.limits.pdfMegabytes, people: peopleList(), tracker: readTracker(), statuses: STATUSES,
      live: live ? { me: user.name, branch: live.sync.cfg.branch, link: live.sync.link } : null,
    };
  }

  /* ---------- http ---------- */
  const json = (res, code, data) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' }); res.end(JSON.stringify(data)); };
  const readBody = (req) => new Promise((ok, no) => {
    let s = '';
    req.on('data', (c) => { s += c; if (s.length > 1_000_000) { no(new HttpError(413, 'too large')); req.destroy(); } });
    req.on('end', () => { try { ok(s ? JSON.parse(s) : {}); } catch { no(new HttpError(400, 'bad request')); } });
  });
  function serve(res, file, { cache = 'no-store' } = {}) {
    if (!file || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': cache, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
    fs.createReadStream(file).pipe(res);
  }
  /** Runs a change to the files. In live mode: one at a time, then noted for the next save to GitHub. */
  async function change(user, what, fn) {
    if (!live) return fn();
    await live.sync.lock(async () => fn());
    live.sync.note(user.name, what);
    live.sync.act('save', user.name, what);
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    let p = url.pathname, pathToken = null;
    // /_s/<sign-in token>/… : the same app without cookies, for panels embedded in VS Code
    const embedded = p.match(/^\/_s\/([\w.\-]+)(\/.*)?$/);
    if (embedded) {
      if (!embedded[2]) { res.writeHead(302, { Location: p + '/' + url.search }); return res.end(); }
      pathToken = embedded[1]; p = embedded[2];
    }
    try {
      /* sign-in (live only) */
      let user = { name: 'You' };
      if (live && pathToken) {
        user = live.auth.user(req, pathToken);
        if (!user) {
          if (p.startsWith('/api/')) return json(res, 401, { error: 'This panel is signed out. Connect again.', login: true });
          res.writeHead(401, { 'Content-Type': 'text/html; charset=utf-8' });
          return res.end('<body style="font:14px system-ui;background:#1b1b1f;color:#ececf1;padding:24px">This panel is signed out.<br><br>In VS Code, run <b>DECA Live: Connect</b> again with the current link and passcode.</body>');
        }
      } else if (live) {
        if (p === '/login') return serve(res, path.join(STUDIO, 'login.html'));
        if (p === '/api/login' && req.method === 'POST') {
          const r = live.auth.login(req, await readBody(req));
          if (r.error) return json(res, r.wait ? 429 : 401, { error: r.error });
          res.setHeader('Set-Cookie', r.cookie);
          return json(res, 200, { ok: true, name: r.name, token: r.token });
        }
        user = live.auth.user(req);
        if (!user) {
          if (p.startsWith('/api/')) return json(res, 401, { error: 'Sign in again.', login: true });
          res.writeHead(302, { Location: '/login' });
          return res.end();
        }
        if (p === '/api/logout' && req.method === 'POST') { res.setHeader('Set-Cookie', live.auth.logout()); return json(res, 200, { ok: true }); }
      }

      if (p === '/') return serve(res, path.join(STUDIO, 'index.html'));

      if (p === '/api/events') {
        const q = url.searchParams, since = +q.get('since') || 0;
        touch(q.get('cid'), user.name, q.has('page') ? q.get('page') : undefined);
        if (q.get('boot') !== boot || since > seq || (backlog.length && since < backlog[0].id - 1)) return json(res, 200, { boot, reset: true, last: seq });
        const fresh = () => backlog.filter((e) => e.id > since);
        let evs = fresh();
        if (!evs.length) {
          await new Promise((resolve) => {
            const done = () => { clearTimeout(t); waiters.delete(done); resolve(); };
            const t = setTimeout(done, 25000);
            waiters.add(done);
            req.on('close', done);
          });
          evs = fresh();
        }
        return json(res, 200, { boot, events: evs, last: evs.length ? evs[evs.length - 1].id : since });
      }
      if (p === '/api/state') return json(res, 200, state(user));
      if (p === '/api/team') return json(res, 200, live ? { ...live.sync.team(), people: peopleList() } : { people: peopleList() });
      if (p === '/api/chat' && req.method === 'GET') { if (!live) throw new HttpError(400, 'chat is part of the live workspace'); return json(res, 200, { messages: chat.slice(-200) }); }
      if (p === '/api/history') {
        if (!live) throw new HttpError(400, 'history is part of the live workspace');
        const file = url.searchParams.get('file');
        if (!pageFiles().includes(file)) throw new HttpError(400, 'unknown page');
        return json(res, 200, { versions: await live.sync.history(`src/pages/${file}`) });
      }

      if (p.startsWith('/api/')) {
        if (req.method !== 'POST' || !/application\/json/.test(req.headers['content-type'] || '')) throw new HttpError(405, 'use POST with JSON');
        const b = await readBody(req);
        const me = touch(b.cid, user.name);
        const guard = { tag: b.tag, cls: b.cls, baseText: b.baseText };
        const page = b.file ? shortName('src/pages/' + b.file) : '';
        switch (p) {
          case '/api/presence': touch(b.cid, user.name, b.page ?? null); return json(res, 200, { ok: true });
          case '/api/chat': if (!live) throw new HttpError(400, 'chat is part of the live workspace'); return json(res, 200, { ok: true, msg: say(user, b.text) });
          case '/api/tracker': {
            if (!pageFiles().includes(b.file)) throw new HttpError(400, 'unknown page');
            const patch = {}; if (b.status !== undefined) patch.status = b.status; if (b.owner !== undefined) patch.owner = b.owner;
            const label = patch.status ? `marked ${page} as ${{ todo: 'not started', doing: 'in progress', review: 'ready for review', done: 'done' }[patch.status] || patch.status}` : patch.owner ? `put ${patch.owner} on ${page}` : `cleared the owner of ${page}`;
            let t; await change(user, label, () => { t = setTracker(b.file, patch); });
            emit('tracker', { tracker: t });
            return json(res, 200, { ok: true, tracker: t });
          }
          case '/api/lock': {
            const el = { file: b.file, path: b.path };
            editableText(b.file, b.path, { tag: b.tag, cls: b.cls }); // say why up front, before anyone starts typing
            const other = lockedBy(el, b.cid);
            if (other) throw new HttpError(423, `${other.name} is editing this right now.`);
            if (me) { me.editing = el; emit('presence', { people: peopleList() }); }
            return json(res, 200, { ok: true });
          }
          case '/api/unlock': if (me?.editing) { me.editing = null; emit('presence', { people: peopleList() }); } return json(res, 200, { ok: true });
          case '/api/edit': {
            const other = lockedBy({ file: b.file, path: b.path }, b.cid);
            if (other) throw new HttpError(423, `${other.name} is editing this right now.`);
            await change(user, `edited text on ${page}`, () => editInner(b.file, b.path, b.innerHTML, guard));
            if (me?.editing) { me.editing = null; emit('presence', { people: peopleList() }); }
            return json(res, 200, { ok: true });
          }
          case '/api/attr':
            await change(user, b.name === 'src' ? `replaced a photo on ${page}` : `restyled an element on ${page}`, () => editAttr(b.file, b.path, b.name, b.value, { tag: b.tag, cls: b.cls }));
            return json(res, 200, { ok: true });
          case '/api/token': await change(user, `changed ${String(b.name).replace(/^--/, '')} in the brand kit`, () => writeToken(b.name, b.value)); return json(res, 200, { ok: true });
          case '/api/config': await change(user, `changed "${b.key}" in the book details`, () => writeConfig(b.key, b.value)); return json(res, 200, { ok: true });
          case '/api/locate': { const l = locate(b.file, b.path); return json(res, 200, { line: l.line, file: path.join(PAGES, b.file).replace(/\\/g, '/') }); }
          case '/api/run': run(b.task); return json(res, 200, { ok: true });
          case '/api/restore': {
            if (!live) throw new HttpError(400, 'history is part of the live workspace');
            if (!pageFiles().includes(b.file)) throw new HttpError(400, 'unknown page');
            const done = await live.sync.restore(`src/pages/${b.file}`, String(b.sha), user.name);
            return json(res, 200, { ok: true, changed: done });
          }
          case '/api/approve': {
            if (!live) throw new HttpError(400, 'not in live mode');
            if (!live.auth.hostKeyOk(b.hostKey)) throw new HttpError(403, 'That host key is not right. It is shown in the window where the workspace was started.');
            live.sync.approve(String(b.branch));
            return json(res, 200, { ok: true });
          }
          default: throw new HttpError(404, 'unknown api');
        }
      }
      if (p.startsWith('/studio/')) return serve(res, safeJoin(STUDIO, p.slice(8)));
      if (p.startsWith('/raw-images/')) return serve(res, path.join(RAW_IMAGES, path.basename(decodeURIComponent(p))), { cache: 'max-age=300' });
      return serve(res, safeJoin(DIST, decodeURIComponent(p)));
    } catch (e) {
      if (res.headersSent) return res.end();
      const status = e.status || (e instanceof URIError ? 400 : 500);
      if (status === 500) log('  server problem: ' + e.message);
      return json(res, status, { error: e.message, ...(e.extra || {}) });
    }
  });

  await build({ quiet: true });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, host, resolve); });
  return {
    server, emit, peopleList, autoTracker, port: server.address().port,
    close: () => { clearInterval(sweep); watchers.forEach((w) => w.close()); for (const w of [...waiters]) w(); return new Promise((r) => server.close(r)); },
  };
}
