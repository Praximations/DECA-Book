// npm run test:live
// End-to-end test of the live workspace with pretend people and pretend Claude sessions.
// "GitHub" is a throwaway bare repository in a temp folder, so nothing real is touched.
// Runs the same on Windows, macOS and Linux.
import fs from 'node:fs';
import http from 'node:http';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { ROOT } from './lib.mjs';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'deca-live-'));
const ORIGIN = path.join(TMP, 'origin.git');
const HOST = path.join(TMP, 'host');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0;
const results = [];
const ok = (name) => { passed++; results.push('  ✓ ' + name); console.log('  ✓ ' + name); };
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };
const sh = (cwd, cmd, args, opts = {}) => {
  const r = spawnSync(cmd, args, { cwd, encoding: 'utf8', env: { ...process.env, GIT_TERMINAL_PROMPT: '0', ...opts.env }, windowsHide: true });
  if (r.status !== 0 && !opts.allowFail) throw new Error(`${cmd} ${args.join(' ')} failed in ${path.basename(cwd)}:\n${r.stdout}${r.stderr}`);
  return r;
};
const git = (cwd, ...args) => sh(cwd, 'git', args).stdout.trim();
const until = async (fn, what, ms = 30000) => {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) { try { last = await fn(); if (last) return last; } catch (e) { last = e; } await sleep(400); }
  throw new Error(`timed out waiting for: ${what}${last instanceof Error ? ' (' + last.message + ')' : ''}`);
};
const read = (dir, file) => fs.readFileSync(path.join(dir, file), 'utf8');
const P01 = 'src/pages/p01-executive-summary.html';
const P03 = 'src/pages/p03-introduction.html';
const P07 = 'src/pages/p07-findings.html';
const P08 = 'src/pages/p08-findings-2.html';
const F01 = 'p01-executive-summary.html', F03 = 'p03-introduction.html', F08 = 'p08-findings-2.html';
const revOf = (dir, file) => crypto.createHash('sha1').update(read(dir, file)).digest('hex').slice(0, 12);

/* ---------- the book the test edits ----------
   A small book of its own, so the checks below do not break when the team rewrites the real pages.
   The file names are the real ones (the tracker and the page numbering follow them). */
const head = (num, sec, title) => `  <header class="section-head">\n    <span class="eyebrow">Section ${num}</span>\n    <h1 data-section="${num}">${title}</h1>\n    <div class="rule"></div>\n  </header>\n`;
const more = (sec, sub) => `  <header class="running-head">\n    <span class="rh-section">${sec}</span>\n    <span class="rh-sub">${sub}</span>\n  </header>\n`;
const page = (inner) => `<section class="page body">\n${inner}</section>\n`;
const sub = (letter, title) => `<h2><span class="letter">${letter}.</span> ${title}</h2>`;
const TEST_PAGES = {
  '00-title.html': '<section class="page front-page cover">\n  <span class="cv-date">{{date}}</span>\n  <h1 class="cv-name">BLIS FARMS</h1>\n</section>\n',
  '01-contents.html': '<section class="page front-page front contents-page">\n  <div class="toc-body">\n    <h1 class="toc-title">Table of Contents</h1>\n    <div class="toc" data-toc-target></div>\n  </div>\n</section>\n',
  'p01-executive-summary.html': page(head('I', 'I', 'Executive Summary')),
  'p02-executive-summary-2.html': page(more('I. Executive Summary', 'Continued') + '  <p>[Text]</p>\n'),
  'p03-introduction.html': page(head('II', 'II', 'Introduction') + `  <div class="spread">\n    <div>${sub('A', 'Description of the Business and Its Purpose')}</div>\n    <div>${sub('B', 'Primary Products and Services')}</div>\n    <div>${sub('C', 'Target Market: Demographics and Psychographics')}</div>\n  </div>\n`),
  'p04-research-methods.html': page(head('III', 'III', 'Research Methods Used in the Study') + `  ${sub('A', 'Research Methodologies Selected and Rationale')}\n`),
  'p05-research-methods-2.html': page(more('III. Research Methods Used in the Study', 'Continued') + '  <p>[Text]</p>\n'),
  'p06-research-process.html': page(more('III. Research Methods Used in the Study', 'Continued') + `  ${sub('B', 'Process Used to Conduct the Research')}\n`),
  'p07-findings.html': page(head('IV', 'IV', 'Findings and Conclusions of the Study') + `  ${sub('A', 'Findings of the Research Study')}\n`),
  'p08-findings-2.html': page(more('IV. Findings and Conclusions of the Study', 'Continued') + '  <p>[Text]</p>\n'),
  'p09-conclusions.html': page(more('IV. Findings and Conclusions of the Study', 'Continued') + `  ${sub('B', 'Conclusions Based on the Findings')}\n`),
};

/* ---------- a pretend GitHub, seeded with the project as it is right now ----------
   Like the real one: "main" already exists and holds the book from before the live workspace;
   the session branch (GitHub's default branch) has everything. */
function seed() {
  const seedDir = path.join(TMP, 'seed');
  const skip = new Set(['node_modules', 'dist', '.git', '.live']);
  fs.cpSync(ROOT, seedDir, { recursive: true, filter: (src) => !skip.has(path.basename(src)) && !/optimized-compact/.test(src) });
  fs.rmSync(path.join(seedDir, 'src/pages'), { recursive: true });
  fs.mkdirSync(path.join(seedDir, 'src/pages'));
  for (const [name, html] of Object.entries(TEST_PAGES)) fs.writeFileSync(path.join(seedDir, 'src/pages', name), html);
  fs.writeFileSync(path.join(seedDir, 'docs/page-tracker.json'), '{}\n');
  const cfgFile = path.join(seedDir, 'book.config.json'), cfg = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
  fs.writeFileSync(cfgFile, JSON.stringify({ ...cfg, date: 'April 8, 2027' }, null, 2) + '\n');
  sh(TMP, 'git', ['init', '-q', '--bare', ORIGIN]);
  sh(seedDir, 'git', ['init', '-q', '-b', 'main']);
  for (const [k, v] of [['user.name', 'Seed'], ['user.email', 'seed@example.com'], ['core.autocrlf', 'false']]) git(seedDir, 'config', k, v);
  const liveCode = read(seedDir, 'scripts/live.mjs');
  fs.rmSync(path.join(seedDir, 'scripts/live.mjs'));
  git(seedDir, 'add', '-A');
  git(seedDir, 'commit', '-q', '-m', 'The book before the live workspace');
  git(seedDir, 'push', '-q', ORIGIN, 'main');
  git(seedDir, 'checkout', '-q', '-b', 'claude/seed');
  fs.writeFileSync(path.join(seedDir, 'scripts/live.mjs'), liveCode);
  git(seedDir, 'add', '-A');
  git(seedDir, 'commit', '-q', '-m', 'Add the live workspace');
  git(seedDir, 'push', '-q', ORIGIN, 'claude/seed');
  sh(ORIGIN, 'git', ['symbolic-ref', 'HEAD', 'refs/heads/claude/seed']);
}
function clone(name, branch) {
  const dir = path.join(TMP, name);
  sh(TMP, 'git', ['clone', '-q', ORIGIN, dir]);
  for (const [k, v] of [['user.name', name], ['user.email', `${name}@example.com`], ['core.autocrlf', 'false']]) git(dir, 'config', k, v);
  if (branch) git(dir, 'checkout', '-q', '-b', branch);
  return dir;
}
const sync = (dir, args = [], env = {}) => {
  const r = sh(dir, process.execPath, ['scripts/live-sync.mjs', ...args], { allowFail: true, env: { LIVE_WAIT_MS: '40000', ...env } });
  return { code: r.status, out: r.stdout + r.stderr };
};
const onMain = (sha) => sh(ORIGIN, 'git', ['merge-base', '--is-ancestor', sha, 'refs/heads/main'], { allowFail: true }).status === 0;
const status = () => JSON.parse(sh(ORIGIN, 'git', ['show', 'refs/heads/live-status:status.json']).stdout);

/* ---------- the host ---------- */
let host = null, info = null, hostLog = '';
async function startHost() {
  info = null;
  host = spawn(process.execPath, ['scripts/live.mjs', '--port', '0', '--no-tunnel', '--passcode', 'olive-test-123'], { cwd: HOST, env: { ...process.env, LIVE_TEST: '1' }, windowsHide: true });
  let run = '';
  const take = (c) => { hostLog += c; run += c; const m = run.match(/LIVE_READY (\{.*\})/); if (m && !info) info = JSON.parse(m[1]); };
  host.stdout.on('data', take); host.stderr.on('data', take);
  await until(() => info, 'the workspace to start', 60000);
}
async function stopHost() {
  if (!host) return;
  const done = new Promise((r) => host.once('close', r));
  host.kill('SIGINT');
  await Promise.race([done, sleep(25000)]);
  host = null;
}
const base = () => `http://127.0.0.1:${info.port}`;

/* ---------- a pretend person in a browser ----------
   Each request uses its own connection: the test blocks for seconds at a time while a pretend session
   runs, and a connection kept open across that would have been closed by the server in the meantime. */
const web = (url, { method = 'GET', headers = {}, body } = {}) => new Promise((resolve, reject) => {
  const req = http.request(base() + url, { method, headers, agent: false }, (res) => {
    let text = '';
    res.setEncoding('utf8');
    res.on('data', (c) => (text += c));
    res.on('end', () => { let json = {}; try { json = JSON.parse(text); } catch {} resolve({ status: res.statusCode, headers: res.headers, body: json, text }); });
  });
  req.on('error', reject);
  req.end(body);
});

class Person {
  constructor(name) { this.name = name; this.cid = `${name}-${Math.random().toString(36).slice(2)}`; this.cookie = ''; this.events = []; this.alive = true; }
  async login(passcode = 'olive-test-123') {
    const r = await web('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: this.name, passcode }) });
    if (r.status === 200) this.cookie = r.headers['set-cookie'][0].split(';')[0];
    return r.status;
  }
  async post(url, body = {}) {
    return web(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: this.cookie }, body: JSON.stringify({ cid: this.cid, ...body }) });
  }
  get(url, headers = {}) { return web(url, { headers: { Cookie: this.cookie, ...headers } }); }
  /** What a browser does after the canvas has redrawn: remember which version of each page it shows. */
  async look() { this.revs = (await this.get('/api/state')).body.revs; return this.revs; }
  /** A change aimed at a position on a page, sent with the version of the page this person is looking at. */
  at(file, body = {}) { return { file, rev: this.revs?.[file], ...body }; }
  listen() {
    (async () => {
      let since = 0, boot = '';
      while (this.alive) {
        try {
          const j = (await web(`/api/events?since=${since}&boot=${boot}&cid=${this.cid}&page=p01-executive-summary.html`, { headers: { Cookie: this.cookie } })).body;
          if (j.reset) { boot = j.boot; since = j.last; continue; }
          since = j.last;
          this.events.push(...(j.events || []));
        } catch { await sleep(500); }
      }
    })();
  }
  saw(type, pred = () => true) { return this.events.some((e) => e.type === type && pred(e.data)); }
}

async function main() {
  console.log(`\nLive workspace test (${process.platform}, node ${process.version})\n  temp folder: ${TMP}\n`);
  seed();
  clone('host');
  fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(HOST, 'node_modules'), 'junction');
  const A = clone('session-a', 'claude/a');
  const B = clone('session-b', 'claude/b');
  await startHost();

  /* 1. first start */
  await until(() => git(ORIGIN, 'rev-parse', 'refs/heads/main') === git(HOST, 'rev-parse', 'HEAD'), 'the live branch on GitHub to catch up with the host');
  assert(git(HOST, 'rev-parse', '--abbrev-ref', 'HEAD') === 'main', 'host is not on main');
  assert(sh(ORIGIN, 'git', ['cat-file', '-e', 'refs/heads/main:scripts/live.mjs'], { allowFail: true }).status === 0, 'the live branch does not have the live workspace');
  ok('first start moves the live branch "main" on GitHub up to this version and works on it');

  /* 2. sign-in and the locked door */
  const stranger = new Person('Stranger');
  assert((await stranger.get('/')).status === 302, 'a page was served without signing in');
  assert((await stranger.get('/api/state')).status === 401, 'the api answered without signing in');
  assert((await stranger.get('/book.html')).status === 302, 'the book was served without signing in');
  assert((await stranger.get('/team')).status === 302, 'the team panel was served without signing in');
  assert((await stranger.get('/present')).status === 302 && (await stranger.get('/present/stage.js')).status === 302, 'the presentation was served without signing in');
  assert((await stranger.login('wrong')) === 401, 'a wrong passcode was accepted');
  const maya = new Person('Maya'), leo = new Person('Leo');
  assert((await maya.login()) === 200 && (await leo.login()) === 200, 'sign-in failed');
  for (const sneaky of ['/..%2f..%2fpackage.json', '/%2e%2e/%2e%2e/package.json', '/studio/..%2f..%2fpackage.json', '/..%5c..%5cpackage.json', '/present/..%2fpackage.json', '/present/..%5cpackage.json']) {
    assert((await maya.get(sneaky)).status === 404, `path escape was served: ${sneaky}`);
  }
  for (const page of ['/', '/team', '/studio/studio.js', '/studio/live.js', '/book.html', '/present', '/present/stage.js', '/present/stage.css']) assert((await maya.get(page)).status === 200, `${page} is not served to a signed-in person`);
  const show = (await web('/present', { headers: { Cookie: maya.cookie } }));
  assert(/present\/stage\.js/.test(show.text) && /class="page/.test(show.text), 'the presentation is not the book with the stage added');
  assert((await maya.get('/api/state')).body.root && (await maya.get('/api/state', { 'X-Forwarded-For': '203.0.113.9' })).body.root === null, 'the host folder\'s location is shown to people who are not on the host computer');
  ok('nothing is served without the passcode, and files outside the book cannot be fetched');
  maya.listen(); leo.listen();
  await until(async () => (await leo.get('/api/team')).body.people?.length === 2, 'both people to show as online');
  ok('two people online see each other');

  /* 3. an edit reaches everyone and GitHub */
  const el = { file: F01, path: [0, 0] }, was = { tag: 'span', baseText: 'Section I' };
  let r = await maya.post('/api/lock', { file: '00-title.html', path: [0] }); // the date on the title page: {{date}}
  assert(r.status === 400 && /book details/i.test(r.body.error), 'text that comes from the book details could be opened for editing: ' + JSON.stringify(r.body));
  r = await maya.post('/api/lock', el);
  assert(r.status === 200, 'lock refused: ' + JSON.stringify(r.body));
  r = await leo.post('/api/lock', el);
  assert(r.status === 423 && /Maya/.test(r.body.error), 'a second person could lock the same text');
  r = await leo.post('/api/edit', { ...el, innerHTML: 'Leo was here', guard: was });
  assert(r.status === 423, 'a second person could save over someone who is editing');
  r = await leo.post('/api/remove', { file: F01, path: [0] });
  assert(r.status === 423 && read(HOST, P01).includes('Section I'), 'the heading someone is typing in could be deleted');
  r = await maya.post('/api/edit', { ...el, innerHTML: 'Part One', guard: was });
  assert(r.status === 200, 'save failed: ' + JSON.stringify(r.body));
  assert(read(HOST, P01).includes('<span class="eyebrow">Part One</span>'), 'the page file was not changed');
  await until(() => leo.saw('reload') && leo.saw('activity', (d) => d.who === 'Maya'), 'Leo to be told about Maya\'s edit');
  ok('one editor per piece of text; a save shows up for the other person');
  await until(() => /Maya/.test(sh(ORIGIN, 'git', ['log', '-1', '--format=%an %s', 'refs/heads/main', '--', P01]).stdout), 'the edit to reach GitHub under Maya\'s name');
  ok('the edit is saved to GitHub within seconds, under the editor\'s name');

  /* 4. text that changed while you were typing */
  r = await leo.post('/api/edit', { ...el, innerHTML: 'Leo overwrites', guard: was });
  assert(r.status === 409 && read(HOST, P01).includes('Part One'), 'a stale save overwrote newer text');
  // ...but if a teammate only added something above it, the save still lands in the right place
  const h2 = { file: F03, path: [1, 0, 0] }, h2was = { tag: 'h2', baseText: 'A. Description of the Business and Its Purpose' };
  assert((await leo.post('/api/lock', h2)).status === 200, 'could not open the heading');
  r = await maya.post('/api/insert', { file: F03, path: [1, 0], where: 'before', html: '<p>Added above by Maya</p>' });
  assert(r.status === 200, 'insert failed: ' + JSON.stringify(r.body));
  r = await leo.post('/api/edit', { ...h2, innerHTML: '<span class="letter">A.</span> About Blis Farms', guard: h2was });
  assert(r.status === 200, 'the save was refused although only something above it changed: ' + JSON.stringify(r.body));
  const p03 = read(HOST, P03);
  assert(p03.includes('<p>Added above by Maya</p>') && p03.includes('<h2><span class="letter">A.</span> About Blis Farms</h2>') && p03.includes('B.</span> Primary Products'), 'the save landed in the wrong place:\n' + p03);
  ok('a save based on old text is refused; a save whose text only moved still lands on the right text');

  /* 5. nothing that runs code, and nothing from other websites, gets into a page */
  for (const html of ['Hi <script>alert(1)</script>', 'Hi <b onclick="x()">there</b>', 'Hi <img src="https://evil.example/x.png">', '<iframe src="/"></iframe>', '<a href="javascript:alert(1)">x</a>']) {
    r = await leo.post('/api/edit', { ...el, innerHTML: html });
    assert(r.status === 400, 'unsafe text was accepted: ' + html);
    r = await leo.post('/api/insert', { file: F03, path: [1], where: 'append', html });
    assert(r.status === 400, 'an unsafe element was accepted: ' + html);
  }
  r = await leo.post('/api/edit', { ...el, innerHTML: 'Safe <b>bold</b>' });
  assert(r.status === 200 && read(HOST, P01).includes('Safe <b>bold</b>'), 'plain formatting was refused: ' + JSON.stringify(r.body));
  assert(!/script|onclick|evil|iframe/.test(read(HOST, P01) + read(HOST, P03)), 'unsafe markup was written into a page');
  assert((await leo.post('/api/attr', { ...el, name: 'onclick', value: 'x()' })).status === 400, 'an event attribute was accepted');
  assert((await leo.post('/api/attr', { ...el, name: 'src', value: 'https://evil.example/x.png' })).status === 400, 'an outside image address was accepted');
  assert((await leo.post('/api/attr', { ...el, name: 'style', value: 'background: url(https://evil.example/x.png)' })).status === 400, 'an outside image in a style was accepted');
  assert((await leo.post('/api/token', { name: '--color-gold', value: 'red; } body { display:none' })).status === 400, 'a broken token value was accepted');
  assert((await web('/api/remove', { method: 'POST', headers: { Cookie: leo.cookie, 'Content-Type': 'text/plain' }, body: JSON.stringify({ file: F01, path: [0] }) })).status === 415, 'a request another website could send was accepted');
  assert((await web('/api/remove', { method: 'POST', headers: { Cookie: leo.cookie, 'Content-Type': 'application/json', Origin: 'https://evil.example' }, body: JSON.stringify({ file: F01, path: [0] }) })).status === 403, 'a request from another website was accepted');
  assert((await web('/api/upload?name=x.png', { method: 'POST', headers: { Cookie: leo.cookie, Origin: 'https://evil.example' }, body: 'x' })).status === 403, 'an upload from another website was accepted');
  ok('scripts, event code, outside pictures and requests from other websites are refused');

  /* 5b. two people changing the layout of the same page */
  const built = (who, file) => until(async () => (await who.look())[file] === revOf(HOST, 'src/pages/' + file), 'the page to be rebuilt');
  await built(maya, F03); await built(leo, F03);
  r = await maya.post('/api/insert', maya.at(F03, { path: [1], where: 'before', html: '<p class="note">Maya\'s note</p>' }));
  assert(r.status === 200, 'insert failed: ' + JSON.stringify(r.body));
  r = await leo.post('/api/remove', leo.at(F03, { path: [1] }));            // Leo still sees the page without the note: [1] is not what he thinks it is
  assert(r.status === 409 && r.body.stale && read(HOST, P03).includes("Maya's note"), 'a change aimed at an out-of-date page was applied: ' + JSON.stringify(r.body));
  r = await maya.post('/api/attr', maya.at(F03, { path: [1], name: 'class', value: 'note tc-gold' }));   // her own change is the only one since: fine
  assert(r.status === 200 && read(HOST, P03).includes('class="note tc-gold"'), 'a person\'s own follow-up change was refused: ' + JSON.stringify(r.body));
  await built(leo, F03);
  r = await leo.post('/api/duplicate', leo.at(F03, { path: [1] }));
  assert(r.status === 200 && read(HOST, P03).split("Maya's note").length === 3, 'after refreshing, the change was still refused: ' + JSON.stringify(r.body));
  ok('a change aimed at a page someone else just changed is refused until the screen has refreshed');

  /* 5c. undo is per person */
  r = await maya.post('/api/undo');
  assert(r.status === 409 && /changed by someone else/.test(r.body.error) && read(HOST, P03).includes('tc-gold'), 'undo took back a change after someone else built on it: ' + JSON.stringify(r.body));
  r = await leo.post('/api/undo');
  assert(r.status === 200 && read(HOST, P03).split("Maya's note").length === 2, 'Leo\'s undo did not take back Leo\'s own change: ' + JSON.stringify(r.body));
  r = await maya.post('/api/undo');
  assert(r.status === 200 && read(HOST, P03).includes('class="note"'), 'Maya\'s undo failed: ' + JSON.stringify(r.body));
  ok('undo only takes back your own change, and never one a teammate has built on');

  /* 5d. page tracker */
  r = await leo.post('/api/tracker', { file: F03, status: 'doing', owner: 'Leo' });
  assert(r.status === 200 && r.body.tracker[F03].status === 'doing' && r.body.tracker[F03].owner === 'Leo', 'tracker change failed: ' + JSON.stringify(r.body));
  assert((await leo.post('/api/tracker', { file: F03, status: 'finished!' })).status === 400, 'an unknown status was accepted');
  await until(() => maya.saw('tracker', (d) => d.tracker[F03].owner === 'Leo'), 'Maya to see the tracker change');
  await until(() => sh(ORIGIN, 'git', ['show', 'refs/heads/main:docs/page-tracker.json']).stdout.includes('"introduction": {"owner":"Leo","status":"doing"}'), 'the tracker to reach GitHub');
  ok('the page tracker updates for everyone and is saved to GitHub');

  /* 5e. team chat */
  r = await maya.post('/api/chat', { text: 'Starting on the introduction <b>now</b>' });
  assert(r.status === 200 && (await maya.post('/api/chat', { text: '   ' })).status === 400, 'chat send failed');
  await until(() => leo.saw('chat', (d) => d.msg.who === 'Maya'), 'Leo to get the chat message');
  assert((await leo.get('/api/chat')).body.messages.at(-1).text === 'Starting on the introduction <b>now</b>', 'the message is not in the chat history');
  assert(fs.existsSync(path.join(HOST, '.live/chat.jsonl')) && !/chat/.test(git(HOST, 'status', '--porcelain')), 'chat is not kept (only) on the host computer');
  ok('chat reaches the team and stays on the host computer');

  /* 5f. comments (a like, a prompt for an AI, a plan) and the photo library's marks */
  assert((await stranger.post('/api/comment', { op: 'add', kind: 'plan', text: 'x', file: F03, path: [] })).status === 401, 'a comment was accepted without signing in');
  r = await maya.post('/api/comment', { op: 'add', kind: 'prompt', text: 'Make this shorter', file: F03, path: [0, 0], tag: 'span', quote: 'Section II', by: 'Somebody Else' });
  assert(r.status === 200 && r.body.comment.by === 'Maya' && r.body.comment.page === 'introduction' && !r.body.comment.done, 'the comment was not saved under the name of the person who left it: ' + JSON.stringify(r.body));
  const note = r.body.comment.id;
  assert((await maya.post('/api/comment', { op: 'add', kind: 'prompt', text: '   ', file: F03, path: [] })).status === 400, 'a prompt with no text was accepted');
  assert((await maya.post('/api/comment', { op: 'add', kind: 'shout', text: 'x', file: F03, path: [] })).status === 400, 'an unknown kind of comment was accepted');
  assert((await maya.post('/api/comment', { op: 'add', kind: 'plan', text: 'x', file: '../package.json', path: [] })).status === 400, 'a comment on a file that is not a page was accepted');
  assert((await maya.post('/api/comment', { op: 'update', id: '../../package', done: true })).status === 400, 'a comment id that is a path was accepted');
  assert((await maya.post('/api/comment', { op: 'add', kind: 'like', file: F03, path: [] })).status === 200, 'a like needs no text, but was refused');
  await until(() => leo.saw('comments', (d) => d.comments.some((c) => c.id === note)), 'Leo to see the comment');
  await until(() => sh(ORIGIN, 'git', ['cat-file', '-e', `refs/heads/main:docs/comments/${note}.json`], { allowFail: true }).status === 0, 'the comment to reach GitHub');
  r = await leo.post('/api/comment', { op: 'update', id: note, done: true, reply: 'Shortened to two sentences' });
  const ticked = r.body.comments?.find((c) => c.id === note);
  assert(r.status === 200 && ticked.done && ticked.doneBy === 'Leo' && ticked.reply === 'Shortened to two sentences' && ticked.by === 'Maya', 'ticking a comment off failed: ' + JSON.stringify(r.body));
  await until(() => maya.saw('comments', (d) => d.comments.some((c) => c.id === note && c.done)), 'Maya to see the comment ticked off');
  assert((await maya.get('/api/state')).body.comments.length === 2, 'the comments are not part of what the editor loads');
  r = await maya.post('/api/comment', { op: 'remove', id: note });
  assert(r.status === 200 && !r.body.comments.some((c) => c.id === note) && !fs.existsSync(path.join(HOST, 'docs/comments', note + '.json')), 'removing a comment left its file behind');
  ok('comments are saved one file each under the name of who left them, reach everyone and GitHub, and can be ticked off');

  const photo = (await maya.get('/api/state')).body.images.find((i) => !i.placeholder).raw;
  assert((await stranger.post('/api/photos', { op: 'addFolder', name: 'Nope' })).status === 401, 'the photo library could be changed without signing in');
  r = await maya.post('/api/photos', { op: 'set', raw: photo, folder: 'Market', maybe: true });
  assert(r.status === 200 && r.body.folders.includes('Market') && r.body.images.find((i) => i.raw === photo).maybe === true && r.body.images.find((i) => i.raw === photo).folder === 'Market', 'marking a photo failed: ' + JSON.stringify(r.body).slice(0, 300));
  assert((await maya.post('/api/photos', { op: 'set', raw: '../../package.json', maybe: true })).status === 400, 'a mark on a file that is not a photo was accepted');
  assert((await maya.post('/api/photos', { op: 'addFolder', name: 'market' })).status === 400, 'a second folder with the same name was accepted');
  await until(() => leo.saw('photos', (d) => d.folders.includes('Market') && d.images.some((i) => i.raw === photo && i.maybe)), 'Leo to see the photo marked');
  await until(() => sh(ORIGIN, 'git', ['show', 'refs/heads/main:docs/photos.json'], { allowFail: true }).stdout.includes(`"${photo}"`), 'the photo marks to reach GitHub');
  r = await leo.post('/api/photos', { op: 'renameFolder', from: 'Market', to: 'Farmers market' });
  assert(r.status === 200 && r.body.images.find((i) => i.raw === photo).folder === 'Farmers market', 'renaming a folder did not take its photos along');
  r = await leo.post('/api/photos', { op: 'removeFolder', name: 'Farmers market' });
  assert(r.status === 200 && !r.body.folders.length && r.body.images.find((i) => i.raw === photo).maybe === true && !r.body.images.find((i) => i.raw === photo).folder, 'removing a folder should keep its photos and their star');
  ok('photos can be starred and put in folders; the marks reach everyone and GitHub');

  /* 6. a Claude session sends work */
  const line = '<h2><span class="letter">A.</span> Findings of the Research Study</h2>';
  assert(read(A, P07).includes(line), 'test fixture changed: p07 heading not found');
  fs.writeFileSync(path.join(A, P07), read(A, P07).replace(line, line.replace('Study', 'Study (from session A)')));
  let s = sync(A, ['Reword the findings heading']);
  assert(s.code === 0 && /your changes are in the shared book/.test(s.out), 'session A sync failed:\n' + s.out);
  assert(read(HOST, P07).includes('from session A'), 'session A\'s change is not in the workspace');
  await until(() => leo.saw('activity', (d) => d.kind === 'merge'), 'people to be told about the merge');
  ok('a Claude session\'s work is merged into the live book and announced');

  /* 7. a second session that edits the same lines from an old copy */
  fs.writeFileSync(path.join(B, P07), read(B, P07).replace(line, line.replace('Study', 'Study (from session B)')));
  git(B, 'commit', '-qam', 'Different heading');
  git(B, 'push', '-q', 'origin', 'claude/b');
  const shaB = git(B, 'rev-parse', 'HEAD');
  await until(() => status().branches['claude/b']?.sha === shaB && status().branches['claude/b'].state === 'rejected', 'the conflicting push to be refused');
  assert(!onMain(shaB) && read(HOST, P07).includes('from session A') && !read(HOST, P07).includes('from session B'), 'a conflicting push changed the live book');
  ok('a push that edits the same lines as newer work is refused; nothing is overwritten');
  s = sync(B, ['pull']);
  assert(s.code === 3 && /same lines/.test(s.out), 'the session was not told about the conflict:\n' + s.out);
  fs.writeFileSync(path.join(B, P07), read(HOST, P07).replace('from session A', 'from sessions A and B'));
  git(B, 'add', '-A'); git(B, 'commit', '-q', '--no-edit');
  s = sync(B);
  assert(s.code === 0 && read(HOST, P07).includes('from sessions A and B'), 'the redone change did not merge:\n' + s.out);
  ok('after pulling and redoing the change on top, it merges');

  /* 8. page claims */
  s = sync(A, ['claim', 'p08']);
  assert(s.code === 0, 'claim failed:\n' + s.out);
  assert(status().claims.some((c) => c.path === P08 && c.holder === 'claude/a'), 'the claim is not listed');
  fs.appendFileSync(path.join(B, P08), '<!-- session B was here -->\n');
  s = sync(B, ['Touch a claimed page']);
  assert(s.code === 2 && /being worked on by/.test(s.out) && !read(HOST, P08).includes('session B was here'), 'a change to a claimed page got in:\n' + s.out);
  s = sync(B, ['claim', 'p08']);
  assert(s.code === 2 && /being worked on by/.test(s.out) && !status().claims.some((c) => c.path === P08 && c.holder === 'claude/b'), 'a second session could claim the same page:\n' + s.out);
  r = await maya.post('/api/page', { op: 'add', file: F03 });
  assert(r.status === 409 && /Claude session/.test(r.body.error), 'pages could be renumbered while a session is working on one: ' + JSON.stringify(r.body));
  await until(() => { const t = JSON.parse(read(HOST, 'docs/page-tracker.json'))['findings-2']; return t.status === 'doing' && t.owner; }, 'the tracker to show the session on its page');
  ok('a claimed page refuses other sessions\' changes and second claims, and shows on the tracker');
  s = sync(A, ['release', 'p08']);
  assert(s.code === 0, 'release failed:\n' + s.out);
  await until(() => read(HOST, P08).includes('session B was here'), 'the waiting change to merge after the release');
  await until(() => JSON.parse(read(HOST, 'docs/page-tracker.json'))['findings-2'].status === 'review', 'the tracker to mark the released page ready for review');
  ok('once the page is released, the waiting change merges by itself');

  /* 9. changes outside the book's content wait for the host */
  fs.appendFileSync(path.join(A, 'scripts/build.mjs'), '\n// harmless test comment\n');
  s = sync(A, ['Tweak the build script']);
  assert(s.code === 2 && /Waiting for the host/.test(s.out) && !read(HOST, 'scripts/build.mjs').includes('harmless test comment'), 'a code change was merged without approval:\n' + s.out);
  assert((await leo.post('/api/approve', { branch: 'claude/a', hostKey: '000-000' })).status === 403, 'a wrong host key was accepted');
  assert((await leo.post('/api/approve', { branch: 'claude/a', hostKey: info.hostKey })).status === 200, 'approval failed');
  await until(() => read(HOST, 'scripts/build.mjs').includes('harmless test comment'), 'the approved change to merge');
  ok('changes to code are held until the host approves them with the host key');

  /* 10. history and restore */
  const versions = (await maya.get('/api/history?file=p01-executive-summary.html')).body.versions;
  assert(versions.length >= 3, 'history is missing versions: ' + JSON.stringify(versions));
  assert(versions[versions.length - 1] && read(HOST, P01).includes('Safe <b>bold</b>'), 'test fixture changed');
  r = await maya.post('/api/restore', { file: 'p01-executive-summary.html', sha: versions[versions.length - 1].sha });
  assert(r.status === 200 && read(HOST, P01).includes('<span class="eyebrow">Section I</span>'), 'restore did not bring the old version back');
  await until(() => /restored/.test(sh(ORIGIN, 'git', ['log', '-1', '--format=%s', 'refs/heads/main', '--', P01]).stdout), 'the restore to reach GitHub');
  ok('any page can be put back to an earlier version, and that is saved too');

  /* 11. the host edits files directly (VS Code, or a Claude running on the laptop) */
  fs.appendFileSync(path.join(HOST, 'docs/page-plan.md'), '\nA note typed on the host.\n');
  await until(() => sh(ORIGIN, 'git', ['show', 'refs/heads/main:docs/page-plan.md']).stdout.includes('A note typed on the host'), 'the host\'s own edit to reach GitHub');
  ok('files changed directly on the host are saved to GitHub as well');

  /* 12. offline, then back */
  maya.alive = leo.alive = false;
  await stopHost();
  fs.appendFileSync(path.join(A, P08), '<!-- written while the workspace was off -->\n');
  s = sync(A, ['Work while offline'], { LIVE_WAIT_MS: '7000' });
  assert(s.code === 0 && /offline right now|has not answered yet/.test(s.out), 'sync did not cope with the workspace being off:\n' + s.out);
  const shaOff = git(A, 'rev-parse', 'HEAD');
  assert(!onMain(shaOff), 'something merged while the workspace was off');
  await startHost();
  await until(() => onMain(shaOff), 'the waiting work to merge after the restart', 40000);
  assert(read(HOST, P08).includes('written while the workspace was off'), 'the waiting work is not in the workspace');
  ok('work sent while the workspace is off waits on GitHub and merges when it is back');

  /* 13. pages can be added and reordered; the tracker follows */
  r = await maya.post('/api/page', { op: 'add', file: F03 });
  assert(r.status === 200 && r.body.file === 'p04-new-page.html' && fs.existsSync(path.join(HOST, 'src/pages/p05-research-methods.html')), 'adding a page did not renumber the pages: ' + JSON.stringify(r.body));
  let tracker = (await maya.get('/api/state')).body.tracker;
  assert(tracker[F03].owner === 'Leo' && tracker['p09-findings-2.html'].status === 'review' && tracker['p04-new-page.html'].status === 'todo', 'the tracker did not follow the pages: ' + JSON.stringify(tracker));
  r = await maya.post('/api/undo');
  assert(r.status === 200 && fs.existsSync(path.join(HOST, P08)) && !fs.existsSync(path.join(HOST, 'src/pages/p04-new-page.html')), 'undo did not put the pages back: ' + JSON.stringify(r.body));
  ok('a page can be added and taken back; tracker rows follow their page');

  /* 14. tabs: the presentation and what else the team makes beside the book (src/tabs/) */
  const T = 'src/tabs/test-hand-out', T1 = 'test-hand-out/01-page.html';
  leo.alive = true; leo.events = []; leo.listen();   // Leo's editor is open again after the restart
  assert((await stranger.post('/api/tab', { op: 'add', name: 'Nope', shape: 'sheet' })).status === 401, 'a tab could be added without signing in');
  assert((await maya.post('/api/tab', { op: 'add', name: 'Nope', shape: 'banner' })).status === 400, 'a tab with an unknown shape was accepted');
  r = await maya.post('/api/tab', { op: 'add', name: 'Test hand-out', shape: 'sheet' });
  assert(r.status === 200 && r.body.id === 'test-hand-out' && r.body.file === T1 && fs.existsSync(path.join(HOST, T, 'tab.json')) && fs.existsSync(path.join(HOST, 'dist/tab-test-hand-out.html')),
    'adding a tab failed: ' + JSON.stringify(r.body));
  let tabs = (await leo.get('/api/state')).body.tabs;
  assert(tabs.some((t) => t.id === 'test-hand-out' && t.name === 'Test hand-out' && t.files.join() === T1), 'Leo\'s editor does not list the new tab: ' + JSON.stringify(tabs.map((t) => t.id)));
  await until(() => leo.saw('reload', (d) => d.tabs?.some((t) => t.id === 'test-hand-out')), 'Leo to be told about the new tab');
  await until(() => sh(ORIGIN, 'git', ['show', `refs/heads/main:${T}/tab.json`], { allowFail: true }).stdout.includes('Test hand-out'), 'the tab to reach GitHub');
  // its pages are edited like the book's: add one, type in one, and a stale order is refused
  r = await leo.post('/api/page', { op: 'add', tab: 'test-hand-out', file: T1, pages: [T1] });
  assert(r.status === 200 && r.body.file === 'test-hand-out/02-page-2.html', 'adding a page to a tab failed: ' + JSON.stringify(r.body));
  r = await maya.post('/api/page', { op: 'add', tab: 'test-hand-out', file: T1, pages: [T1] });
  assert(r.status === 409 && r.body.stale, 'a page was added to a tab from an order that was out of date: ' + JSON.stringify(r.body));
  await until(async () => (await maya.look())[T1], 'the tab to be rebuilt');
  r = await maya.post('/api/edit', { ...maya.at(T1, { path: [0] }), innerHTML: 'For the judge', guard: { tag: 'h2', baseText: 'Title' } });
  assert(r.status === 200 && read(HOST, `${T}/01-page.html`).includes('<h2>For the judge</h2>'), 'typing in a tab\'s page failed: ' + JSON.stringify(r.body));
  assert((await web('/present?tab=test-hand-out', { headers: { Cookie: maya.cookie } })).status === 200 && (await web('/present?tab=nope', { headers: { Cookie: maya.cookie } })).status === 404, 'the show of a tab is not served');
  // a Claude session changes a slide: tabs are content, so it merges without the host's approval
  await until(() => sh(ORIGIN, 'git', ['show', `refs/heads/main:${T}/01-page.html`], { allowFail: true }).stdout.includes('For the judge'), 'the edit in the tab to reach GitHub');
  s = sync(A, ['pull']);
  assert(s.code === 0 && read(A, `${T}/01-page.html`).includes('For the judge'), 'session A did not get the tab:\n' + s.out);
  fs.writeFileSync(path.join(A, T, '01-page.html'), read(A, `${T}/01-page.html`).replace('For the judge', 'For the judge (from session A)'));
  s = sync(A, ['Reword the hand-out']);
  assert(s.code === 0 && /your changes are in the shared book/.test(s.out) && read(HOST, `${T}/01-page.html`).includes('from session A'), 'a session\'s change to a tab did not merge:\n' + s.out);
  // deleting a tab takes its files away; undo puts them back
  r = await leo.post('/api/tab', { op: 'remove', id: 'test-hand-out' });
  assert(r.status === 200 && !fs.existsSync(path.join(HOST, T)), 'deleting a tab left its files: ' + JSON.stringify(r.body));
  r = await leo.post('/api/undo');
  assert(r.status === 200 && read(HOST, `${T}/01-page.html`).includes('from session A') && fs.existsSync(path.join(HOST, T, '02-page-2.html')) && fs.existsSync(path.join(HOST, T, 'tab.json')), 'undo did not bring the tab back: ' + JSON.stringify(r.body));
  r = await leo.post('/api/tab', { op: 'rename', id: 'test-hand-out', name: 'Leave-behind' });
  assert(r.status === 200 && JSON.parse(read(HOST, `${T}/tab.json`)).name === 'Leave-behind', 'renaming a tab failed: ' + JSON.stringify(r.body));
  await until(() => sh(ORIGIN, 'git', ['show', `refs/heads/main:${T}/tab.json`], { allowFail: true }).stdout.includes('Leave-behind'), 'the renamed tab to reach GitHub');
  ok('a tab can be added, edited by two people and a Claude session, deleted and brought back; it is saved to GitHub with the book');
  leo.alive = false;

  s = sync(A, ['status']);
  assert(s.code === 0 && /Live workspace: ONLINE/.test(s.out), 'status did not report online:\n' + s.out);
  ok('"npm run sync -- status" shows the workspace is online');
}

let failed = null;
try { await main(); } catch (e) { failed = e; }
await stopHost();
if (failed) {
  console.error(`\n✗ FAILED after ${passed} passed: ${failed.message}\n`);
  console.error('--- workspace log (last lines) ---\n' + hostLog.split('\n').slice(-25).join('\n'));
  process.exitCode = 1;
} else {
  console.log(`\n✓ All ${passed} checks passed.\n`);
  try { fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 5 }); } catch {}
}
process.exit(process.exitCode || 0);
