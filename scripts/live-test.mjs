// npm run test:live
// End-to-end test of the live workspace with pretend people and pretend Claude sessions.
// "GitHub" is a throwaway bare repository in a temp folder, so nothing real is touched.
// Runs the same on Windows, macOS and Linux.
import fs from 'node:fs';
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
const P07 = 'src/pages/p07-findings.html';
const P08 = 'src/pages/p08-findings-2.html';

/* ---------- a pretend GitHub, seeded with the project as it is right now ---------- */
function seed() {
  const seedDir = path.join(TMP, 'seed');
  const skip = new Set(['node_modules', 'dist', '.git', '.live']);
  fs.cpSync(ROOT, seedDir, { recursive: true, filter: (src) => !skip.has(path.basename(src)) && !/optimized-compact/.test(src) });
  sh(TMP, 'git', ['init', '-q', '--bare', ORIGIN]);
  sh(seedDir, 'git', ['init', '-q', '-b', 'claude/seed']);
  for (const [k, v] of [['user.name', 'Seed'], ['user.email', 'seed@example.com'], ['core.autocrlf', 'false']]) git(seedDir, 'config', k, v);
  git(seedDir, 'add', '-A');
  git(seedDir, 'commit', '-q', '-m', 'The book so far');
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
  const take = (c) => { hostLog += c; const m = String(hostLog).match(/LIVE_READY (\{.*\})/); if (m && !info) info = JSON.parse(m[1]); };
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

/* ---------- a pretend person in a browser ---------- */
class Person {
  constructor(name) { this.name = name; this.cid = `${name}-${Math.random().toString(36).slice(2)}`; this.cookie = ''; this.events = []; this.alive = true; }
  async login(passcode = 'olive-test-123') {
    const r = await fetch(base() + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: this.name, passcode }) });
    if (r.ok) this.cookie = r.headers.get('set-cookie').split(';')[0];
    return r.status;
  }
  async post(url, body = {}) {
    const r = await fetch(base() + url, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: this.cookie }, body: JSON.stringify({ cid: this.cid, ...body }) });
    return { status: r.status, body: await r.json().catch(() => ({})) };
  }
  async get(url) { const r = await fetch(base() + url, { headers: { Cookie: this.cookie }, redirect: 'manual' }); return { status: r.status, body: await r.json().catch(() => ({})) }; }
  listen() {
    (async () => {
      let since = 0, boot = '';
      while (this.alive) {
        try {
          const r = await fetch(`${base()}/api/events?since=${since}&boot=${boot}&cid=${this.cid}&page=p01-executive-summary.html`, { headers: { Cookie: this.cookie } });
          const j = await r.json();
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
  assert(git(ORIGIN, 'rev-parse', '--verify', 'refs/heads/main'), 'main was not created');
  assert(git(HOST, 'rev-parse', '--abbrev-ref', 'HEAD') === 'main', 'host is not on main');
  ok('first start creates the live branch "main" on GitHub and works on it');

  /* 2. sign-in and the locked door */
  const stranger = new Person('Stranger');
  assert((await stranger.get('/')).status === 302, 'a page was served without signing in');
  assert((await stranger.get('/api/state')).status === 401, 'the api answered without signing in');
  assert((await stranger.get('/book.html')).status === 302, 'the book was served without signing in');
  assert((await stranger.login('wrong')) === 401, 'a wrong passcode was accepted');
  const maya = new Person('Maya'), leo = new Person('Leo');
  assert((await maya.login()) === 200 && (await leo.login()) === 200, 'sign-in failed');
  for (const sneaky of ['/..%2f..%2fpackage.json', '/%2e%2e/%2e%2e/package.json', '/studio/..%2f..%2fpackage.json', '/..%5c..%5cpackage.json']) {
    assert((await maya.get(sneaky)).status === 404, `path escape was served: ${sneaky}`);
  }
  ok('nothing is served without the passcode, and files outside the book cannot be fetched');
  maya.listen(); leo.listen();
  await until(async () => (await leo.get('/api/team')).body.people?.length === 2, 'both people to show as online');
  ok('two people online see each other');

  /* 3. an edit reaches everyone and GitHub */
  const el = { file: 'p01-executive-summary.html', path: [0, 0], tag: 'span', cls: 'eyebrow' };
  let r = await maya.post('/api/lock', { file: '00-title.html', path: [21, 3], tag: 'p', cls: 'cv-sub' });
  assert(r.status === 400 && /book details/.test(r.body.error), 'text that comes from the book details could be opened for editing');
  r = await maya.post('/api/lock', el);
  assert(r.status === 200, 'lock refused: ' + JSON.stringify(r.body));
  r = await leo.post('/api/lock', el);
  assert(r.status === 423 && /Maya/.test(r.body.error), 'a second person could lock the same text');
  r = await leo.post('/api/edit', { ...el, innerHTML: 'Leo was here', baseText: 'Section I' });
  assert(r.status === 423, 'a second person could save over someone who is editing');
  r = await maya.post('/api/edit', { ...el, innerHTML: 'Part One', baseText: 'Section I' });
  assert(r.status === 200, 'save failed: ' + JSON.stringify(r.body));
  assert(read(HOST, P01).includes('<span class="eyebrow">Part One</span>'), 'the page file was not changed');
  await until(() => leo.saw('reload') && leo.saw('activity', (d) => d.who === 'Maya'), 'Leo to be told about Maya\'s edit');
  ok('one editor per piece of text; a save shows up for the other person');
  await until(() => /Maya/.test(sh(ORIGIN, 'git', ['log', '-1', '--format=%an %s', 'refs/heads/main', '--', P01]).stdout), 'the edit to reach GitHub under Maya\'s name');
  ok('the edit is saved to GitHub within seconds, under the editor\'s name');

  /* 4. stale copy */
  r = await leo.post('/api/edit', { ...el, innerHTML: 'Leo overwrites', baseText: 'Section I' });
  assert(r.status === 409 && read(HOST, P01).includes('Part One'), 'a stale save overwrote newer text');
  ok('a save based on old text is refused instead of overwriting the newer text');

  /* 5. only plain formatting gets in */
  r = await leo.post('/api/edit', { ...el, innerHTML: 'Safe <b onclick="x()">bold</b><script>alert(1)</script><img src=x onerror=alert(1)>', baseText: 'Part One' });
  assert(r.status === 200, 'edit failed: ' + JSON.stringify(r.body));
  const p01 = read(HOST, P01);
  assert(p01.includes('Safe <b>bold</b>') && !/script|onerror|onclick|<img/.test(p01), 'unsafe markup was written into the page');
  assert((await leo.post('/api/attr', { ...el, name: 'onclick', value: 'x()' })).status === 400, 'an event attribute was accepted');
  assert((await leo.post('/api/attr', { ...el, name: 'src', value: 'https://evil.example/x.png' })).status === 400, 'an outside image address was accepted');
  assert((await leo.post('/api/token', { name: '--color-gold', value: 'red; } body { display:none' })).status === 400, 'a broken token value was accepted');
  ok('typed text keeps bold/italic only: scripts, pictures and event code are stripped or refused');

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
  ok('a claimed page refuses other sessions\' changes and second claims');
  s = sync(A, ['release', 'p08']);
  assert(s.code === 0, 'release failed:\n' + s.out);
  await until(() => read(HOST, P08).includes('session B was here'), 'the waiting change to merge after the release');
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
