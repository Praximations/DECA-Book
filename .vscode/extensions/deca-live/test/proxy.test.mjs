// Plain Node tests for the helper server (proxy.js) and the connect logic (connect.js).
// Run:  node test/proxy.test.mjs      (no VS Code and no packages needed; exits 1 if anything fails)
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { startStub } from './stub-server.mjs';

const require = createRequire(import.meta.url);
const { createProxy } = require('../proxy.js');
const { connect, readHost, cleanLink, discoverLink, login } = require('../connect.js');

const tests = [];
const test = (name, run) => tests.push({ name, run });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'deca-live-test-'));

/** One request straight to a port on this computer. */
function call(port, { method = 'GET', path: p = '/', headers = {}, body, host } = {}) {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const req = http.request({ host: '127.0.0.1', port, method, path: p, headers: { host: host || `127.0.0.1:${port}`, ...headers } }, (res) => {
      const parts = [];
      res.on('data', (c) => parts.push(c));
      res.on('end', () => {
        const buffer = Buffer.concat(parts);
        let json = null;
        try { json = JSON.parse(buffer.toString()); } catch {}
        resolve({ status: res.statusCode, headers: res.headers, buffer, text: buffer.toString(), json, ms: Date.now() - started });
      });
    });
    req.on('error', reject);
    req.end(body);
  });
}

/* ---------- set-up: a pretend workspace, a signed-in cookie, and the proxy in front of it ---------- */
const stub = await startStub();
const signedIn = await login(stub.url, 'Maya', stub.passcode);
assert.equal(signedIn.ok, true, 'the stub accepts the passcode');
let target = { base: stub.url, cookie: signedIn.cookie };
const signals = [];
const proxy = createProxy({ getTarget: () => target, onSignedOut: (t) => signals.push(t) });
const port = await proxy.start();
const seen = (p) => stub.log.filter((e) => e.path.startsWith(p));

test('proxy: adds the sign-in cookie and sends the workspace its own Host', async () => {
  const r = await call(port, { path: '/api/echo' });
  assert.equal(r.status, 200);
  assert.equal(r.json.headers.cookie, `deca_live=${signedIn.cookie}`);
  assert.equal(r.json.headers.host, `127.0.0.1:${stub.port}`);
});

test('proxy: drops any cookie the page sends', async () => {
  const r = await call(port, { path: '/api/echo', headers: { cookie: 'deca_live=someone-else; other=1' } });
  assert.equal(r.json.headers.cookie, `deca_live=${signedIn.cookie}`);
});

test('proxy: does not pass Set-Cookie back, and lets the page show in a frame', async () => {
  const r = await call(port, { path: '/team' });
  assert.equal(r.status, 200);
  assert.match(r.text, /Team \(stub workspace\)/);
  assert.equal(r.headers['set-cookie'], undefined);
  assert.equal(r.headers['x-frame-options'], undefined);
  assert.equal(r.headers['content-security-policy'], "default-src 'self' 'unsafe-inline'");
  const echo = await call(port, { path: '/api/echo' });
  assert.equal(echo.headers['set-cookie'], undefined);
  assert.equal(echo.headers['access-control-allow-origin'], undefined);
});

test('proxy: a 5 MB photo upload arrives intact', async () => {
  const photo = crypto.randomBytes(5 * 1024 * 1024);
  const r = await call(port, { method: 'POST', path: '/api/upload?name=x.jpg', headers: { 'content-type': 'image/jpeg', 'content-length': photo.length, origin: proxy.origin }, body: photo });
  assert.equal(r.status, 200);
  assert.equal(r.json.bytes, photo.length);
  assert.equal(r.json.name, 'x.jpg');
  assert.equal(r.json.sha256, crypto.createHash('sha256').update(photo).digest('hex'));
});

test('proxy: an 8 MB download streams through intact', async () => {
  const r = await call(port, { path: '/big?mb=8' });
  assert.equal(r.buffer.length, 8 * 1024 * 1024);
  assert.ok(r.buffer.every((b) => b === 7));
});

test('proxy: a 2 second long-poll works, and other requests are answered while it waits', async () => {
  const poll = call(port, { path: '/api/events?who=t1' });
  await sleep(200);
  const quick = await call(port, { path: '/api/state' });
  assert.equal(quick.status, 200);
  assert.ok(quick.ms < 1000, `state took ${quick.ms} ms`);
  const r = await poll;
  assert.equal(r.status, 200);
  assert.deepEqual(r.json, { events: [] });
  assert.ok(r.ms >= 1900 && r.ms < 4000, `long-poll took ${r.ms} ms`);
});

test('proxy: news reaches a waiting long-poll straight away', async () => {
  const poll = call(port, { path: '/api/events?who=t2&wait=20000' });
  await sleep(300);
  stub.push({ who: 't2', message: { type: 'deca-unread', count: 4 } });
  const r = await poll;
  assert.deepEqual(r.json.events, [{ type: 'deca-unread', count: 4 }]);
  assert.ok(r.ms < 2000, `took ${r.ms} ms`);
});

test('proxy: when the page closes a long-poll, the workspace stops waiting too', async () => {
  const before = stub.aborted;
  const req = http.request({ host: '127.0.0.1', port, path: '/api/events?who=t3&wait=20000', headers: { host: `127.0.0.1:${port}` } });
  req.on('error', () => {});
  req.end();
  await sleep(400);
  req.destroy();
  await sleep(400);
  assert.equal(stub.aborted, before + 1);
});

test('proxy: refuses a request with the wrong Host (DNS rebinding)', async () => {
  const before = stub.log.length;
  for (const host of ['evil.example.com', `evil.example.com:${port}`, '127.0.0.1:1', `127.0.0.1.evil.example.com:${port}`]) {
    const r = await call(port, { path: '/api/state', host });
    assert.equal(r.status, 403, `Host "${host}"`);
  }
  assert.equal((await call(port, { path: '/api/state', host: `localhost:${port}` })).status, 200);
  assert.equal(stub.log.length, before + 1, 'the workspace only saw the allowed one');
});

test('proxy: refuses a POST from another website, allows its own pages', async () => {
  const before = seen('/api/echo').length;
  for (const origin of ['https://evil.example.com', 'null', `http://127.0.0.1:${port + 1}`, `https://127.0.0.1:${port}`]) {
    const r = await call(port, { method: 'POST', path: '/api/echo', headers: { origin, 'content-type': 'application/json' }, body: '{}' });
    assert.equal(r.status, 403, `Origin "${origin}"`);
    assert.match(r.json.error, /Only the DECA Live pages/);
  }
  assert.equal(seen('/api/echo').length, before, 'none of them reached the workspace');
  const own = await call(port, { method: 'POST', path: '/api/echo', headers: { origin: proxy.origin, 'content-type': 'application/json' }, body: '{}' });
  assert.equal(own.status, 200);
  assert.equal(own.json.headers.origin, stub.url, 'the workspace sees its own address as the origin');
  const none = await call(port, { method: 'POST', path: '/api/echo', body: '{}' });
  assert.equal(none.status, 200, 'a POST with no Origin (not from a web page) is allowed');
});

test('proxy: tells the add-on when the workspace says "sign in again"', async () => {
  const real = target;
  target = { base: stub.url, cookie: 'expired-cookie' };
  signals.length = 0;

  const api = await call(port, { path: '/api/state' });
  assert.equal(api.status, 401);
  assert.equal(api.json.login, true);
  assert.equal(signals.length, 1);
  assert.equal(signals[0].cookie, 'expired-cookie', 'the signal says which sign-in was refused');

  const zipped = await call(port, { path: '/api/gz401', headers: { 'accept-encoding': 'gzip' } });
  assert.equal(zipped.status, 401);
  assert.equal(signals.length, 2, 'also when the answer is compressed');

  const page = await call(port, { path: '/team' });
  assert.equal(page.status, 401, 'no redirect to a sign-in page that cannot work in the frame');
  assert.equal(page.headers.location, undefined);
  assert.match(page.text, /Signing you in again/);
  assert.equal(signals.length, 3);

  const other = await call(port, { path: '/api/plain401' });
  assert.equal(other.status, 401);
  assert.equal(signals.length, 3, 'a 401 without "login": true is not a sign-out');
  target = real;
});

test('proxy: a friendly answer when the workspace is down or not connected, and no sign-out signal', async () => {
  const real = target;
  signals.length = 0;
  target = { base: 'http://127.0.0.1:1', cookie: 'x' }; // nothing listens there
  const page = await call(port, { path: '/team' });
  assert.equal(page.status, 502);
  assert.match(page.headers['content-type'], /text\/html/);
  assert.match(page.text, /Can't reach the workspace right now/);
  const api = await call(port, { path: '/api/state' });
  assert.equal(api.status, 502);
  assert.match(api.json.error, /Can't reach the workspace/);
  target = { base: 'https://127.0.0.1:1', cookie: 'x' }; // same for an https link
  assert.equal((await call(port, { path: '/api/state' })).status, 502);
  target = null;
  assert.equal((await call(port, { path: '/api/state' })).status, 503);
  assert.equal(signals.length, 0);
  target = real;
  assert.equal((await call(port, { path: '/api/state' })).status, 200, 'and it still works afterwards');
});

test('proxy: starts on the port from last time when it is free, another one when it is taken', async () => {
  const second = createProxy({ getTarget: () => target });
  const other = await second.start(port); // taken by the first proxy
  assert.notEqual(other, port);
  second.stop();
  await sleep(100);
  const third = createProxy({ getTarget: () => target });
  assert.equal(await third.start(other), other);
  third.stop();
});

/* ---------- connect.js ---------- */
const GIT = ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', '-c', 'init.defaultBranch=main', '-c', 'protocol.file.allow=always'];
const sh = (cwd, ...args) => execFileSync('git', [...GIT, ...args], { cwd, stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim();

/** A fake GitHub ("origin"), the host's clone that publishes status.json, and a teammate's clone. */
const origin = path.join(tmp, 'origin.git');
const hostClone = path.join(tmp, 'host');
const mate = path.join(tmp, 'mate');
fs.mkdirSync(origin);
sh(origin, 'init', '--bare', '--quiet');
sh(tmp, 'clone', '--quiet', origin, hostClone);
fs.writeFileSync(path.join(hostClone, 'live.config.json'), '{"port":4321}');
sh(hostClone, 'add', '.');
sh(hostClone, 'commit', '--quiet', '-m', 'start');
sh(hostClone, 'push', '--quiet', 'origin', 'HEAD:main');
sh(tmp, 'clone', '--quiet', '--branch', 'main', origin, mate);
sh(mate, 'config', 'user.name', 'Maya Lopez');
const publish = (status) => {
  try { sh(hostClone, 'checkout', '--quiet', 'live-status'); } catch { sh(hostClone, 'checkout', '--quiet', '--orphan', 'live-status'); sh(hostClone, 'rm', '-rf', '--quiet', '.'); }
  fs.writeFileSync(path.join(hostClone, 'status.json'), JSON.stringify(status));
  sh(hostClone, 'add', 'status.json');
  sh(hostClone, 'commit', '--quiet', '--allow-empty', '-m', 'status');
  sh(hostClone, 'push', '--quiet', 'origin', 'live-status');
};

/** Pretend VS Code storage plus a person who answers questions. Records what was asked. */
function person({ folder, quiet = false, saved = {}, secrets = {}, answers = {} } = {}) {
  const asked = [];
  const io = {
    folder, quiet, asked, saved, secrets,
    get: (k) => saved[k],
    set: (k, v) => { saved[k] = v; },
    secret: async (k) => secrets[k],
    setSecret: async (k, v) => { if (v === undefined) delete secrets[k]; else secrets[k] = v; },
    askName: async (suggestion) => { asked.push(['name', suggestion]); return answers.name; },
    askPasscode: async (message) => { asked.push(['passcode', message]); return (answers.passcodes || []).shift(); },
    askLink: async () => { asked.push(['link']); return answers.link; },
  };
  return io;
}
const hostFolder = (lock, extra = {}) => {
  const dir = fs.mkdtempSync(path.join(tmp, 'hostfolder-'));
  fs.mkdirSync(path.join(dir, '.live'));
  if (lock !== null) fs.writeFileSync(path.join(dir, '.live', 'host.lock'), lock);
  fs.writeFileSync(path.join(dir, '.live', 'secret.json'), JSON.stringify({ passcode: stub.passcode, cookieSecret: 'abc' }));
  if (extra.config) fs.writeFileSync(path.join(dir, 'live.config.json'), JSON.stringify(extra.config));
  return dir;
};

test('connect: reads the host note in all its forms', () => {
  assert.deepEqual(readHost(hostFolder('{"pid":1234,"port":5555}')), { base: 'http://127.0.0.1:5555', passcode: stub.passcode });
  assert.deepEqual(readHost(hostFolder('1234', { config: { port: 4777 } })), { base: 'http://127.0.0.1:4777', passcode: stub.passcode }, 'older note: the port comes from live.config.json');
  assert.deepEqual(readHost(hostFolder('1234')), { base: 'http://127.0.0.1:4321', passcode: stub.passcode }, 'no port anywhere: 4321');
  assert.equal(readHost(hostFolder(null)), null, 'no note: not the host');
  assert.equal(readHost(path.join(tmp, 'missing')), null);
});

test('connect: tidies a pasted link', () => {
  assert.equal(cleanLink('  https://abc-def.trycloudflare.com/team?x=1 '), 'https://abc-def.trycloudflare.com');
  assert.equal(cleanLink('abc-def.trycloudflare.com'), 'https://abc-def.trycloudflare.com');
  assert.equal(cleanLink('http://127.0.0.1:4321/'), 'http://127.0.0.1:4321');
  assert.equal(cleanLink(''), null);
  assert.equal(cleanLink(undefined), null);
  assert.equal(cleanLink('not a link'), null);
});

test('connect: on the host it signs in with the passcode from the folder and asks only for a name', async () => {
  const before = stub.logins;
  const io = person({ folder: hostFolder(JSON.stringify({ pid: 1, port: stub.port })), answers: { name: 'Host Hana' } });
  const r = await connect(io);
  assert.equal(r.ok, true);
  assert.deepEqual([r.base, r.name, r.host], [stub.url, 'Host Hana', true]);
  assert.deepEqual(io.asked.map((a) => a[0]), ['name'], 'one question: the name');
  assert.equal(stub.logins, before + 1);
  assert.equal(io.secrets.passcode, undefined, "the host's passcode is not copied anywhere");
  assert.equal(io.saved.link, undefined);

  const again = person({ folder: io.folder, quiet: true, saved: io.saved, secrets: io.secrets });
  assert.equal((await connect(again)).ok, true, 'next time: quietly, with the saved sign-in');
  assert.equal(stub.logins, before + 1, 'no second sign-in needed');
  assert.deepEqual(again.asked, []);
});

test('connect: a stale host note (nothing answering) is not treated as the host', async () => {
  const io = person({ folder: hostFolder('{"pid":1,"port":1}'), quiet: true, saved: { name: 'Hana' } });
  const r = await connect(io);
  assert.equal(r.ok, false);
  assert.deepEqual(io.asked, []);
});

test('connect: quiet with nothing saved stops without asking and without using the network', async () => {
  const before = stub.log.length;
  const io = person({ folder: mate, quiet: true });
  const r = await connect(io);
  assert.deepEqual(r, { ok: false, message: 'Press Connect to join your team.' });
  assert.deepEqual(io.asked, []);
  assert.equal(stub.log.length, before);
});

let mateSaved, mateSecrets;
test('connect: a teammate finds the link on the live-status branch, then gives a name and the passcode', async () => {
  publish({ online: true, link: stub.url + '/', branch: 'main' });
  const io = person({ folder: mate, answers: { name: 'Maya', passcodes: [stub.passcode] } });
  const r = await connect(io);
  assert.equal(r.ok, true);
  assert.deepEqual([r.base, r.name, r.host], [stub.url, 'Maya', false]);
  assert.deepEqual(io.asked, [['name', 'Maya Lopez'], ['passcode', '']], 'the name suggestion comes from git; no link question');
  assert.deepEqual(io.saved, { name: 'Maya', link: stub.url });
  assert.deepEqual(Object.keys(io.secrets).sort(), ['cookie', 'passcode']);
  mateSaved = io.saved; mateSecrets = io.secrets;
});

test('connect: next time the saved sign-in is used, with no questions and no new sign-in', async () => {
  const before = stub.logins;
  const io = person({ folder: mate, quiet: true, saved: { ...mateSaved }, secrets: { ...mateSecrets } });
  const r = await connect(io);
  assert.equal(r.ok, true);
  assert.equal(r.cookie, mateSecrets.cookie);
  assert.equal(stub.logins, before);
  assert.deepEqual(io.asked, []);
});

test('connect: when the link changed (host restarted) the new one is found and the saved sign-in still works', async () => {
  const before = stub.logins;
  const io = person({ folder: mate, quiet: true, saved: { ...mateSaved, link: 'http://127.0.0.1:1' }, secrets: { ...mateSecrets } });
  const r = await connect(io);
  assert.equal(r.ok, true);
  assert.equal(r.base, stub.url);
  assert.equal(io.saved.link, stub.url, 'the new link is remembered');
  assert.equal(stub.logins, before);
});

test('connect: an expired sign-in is replaced quietly with the saved passcode', async () => {
  const before = stub.logins;
  const io = person({ folder: mate, quiet: true, saved: { ...mateSaved }, secrets: { ...mateSecrets, cookie: 'old-and-expired' } });
  const r = await connect(io);
  assert.equal(r.ok, true);
  assert.equal(stub.logins, before + 1);
  assert.notEqual(io.secrets.cookie, 'old-and-expired');
  assert.deepEqual(io.asked, []);
});

test('connect: a wrong saved passcode is forgotten and asked for again', async () => {
  const io = person({ folder: mate, saved: { name: 'Maya' }, secrets: { passcode: 'old-wrong-one' }, answers: { passcodes: ['also-wrong', stub.passcode] } });
  const r = await connect(io);
  assert.equal(r.ok, true);
  assert.deepEqual(io.asked, [['passcode', 'That passcode is not right. Try again.'], ['passcode', 'That passcode is not right. Try again.']]);
  assert.equal(io.secrets.passcode, stub.passcode);

  const quiet = person({ folder: mate, quiet: true, saved: { name: 'Maya' }, secrets: { passcode: 'old-wrong-one' } });
  const q = await connect(quiet);
  assert.deepEqual(q, { ok: false, message: 'Press Connect and type the team passcode.' }, 'quiet: says what to do instead of asking');
  assert.equal(quiet.secrets.passcode, undefined, 'and the wrong passcode is forgotten');
  assert.deepEqual(quiet.asked, []);
});

test('connect: with no link published it asks for the link the host sent (and never when quiet)', async () => {
  publish({ online: false, link: stub.url, branch: 'main' });
  assert.equal(await discoverLink(mate), null, 'offline status: no link');
  publish({ online: true, link: null, branch: 'main' });
  assert.equal(await discoverLink(mate), null, 'no tunnel: no link');

  const io = person({ folder: mate, saved: { name: 'Maya' }, secrets: { passcode: stub.passcode }, answers: { link: stub.url + '/team' } });
  const r = await connect(io);
  assert.equal(r.ok, true);
  assert.deepEqual(io.asked, [['link']]);
  assert.equal(io.saved.link, stub.url);

  const quiet = person({ folder: mate, quiet: true, saved: { name: 'Maya' }, secrets: { passcode: stub.passcode } });
  const q = await connect(quiet);
  assert.equal(q.ok, false);
  assert.match(q.message, /offline right now/);
  assert.deepEqual(quiet.asked, []);

  const cancelled = person({ folder: mate, saved: { name: 'Maya' }, secrets: { passcode: stub.passcode } });
  assert.deepEqual(await connect(cancelled), { ok: false, message: '' }, 'pressing Escape on the link question is not an error');
});

test('connect: looking for the link never throws (no git folder, missing folder, no branch)', async () => {
  assert.equal(await discoverLink(fs.mkdtempSync(path.join(tmp, 'plain-'))), null);
  assert.equal(await discoverLink(path.join(tmp, 'does-not-exist')), null);
  assert.equal(await discoverLink(''), null);
  const bare = path.join(tmp, 'empty.git');
  fs.mkdirSync(bare);
  sh(bare, 'init', '--bare', '--quiet');
  const clone = path.join(tmp, 'empty-clone');
  sh(tmp, 'clone', '--quiet', bare, clone);
  assert.equal(await discoverLink(clone), null);
});

test('connect: "too many tries" is passed on and the passcode is kept', async () => {
  const strict = await startStub();
  strict.wrongTries = 5;
  const io = person({ folder: '', saved: { name: 'Maya' }, secrets: { passcode: strict.passcode }, answers: { link: strict.url } });
  const r = await connect(io);
  assert.equal(r.ok, false);
  assert.match(r.message, /Too many wrong tries/);
  assert.equal(io.secrets.passcode, strict.passcode);
  await strict.close();
});

test('connect: an unreachable link gives a plain message', async () => {
  const io = person({ folder: '', saved: { name: 'Maya' }, secrets: { passcode: 'x' }, answers: { link: 'http://127.0.0.1:1' } });
  assert.deepEqual(await connect(io), { ok: false, message: "Can't reach the workspace right now." });
});

/* ---------- run ---------- */
let failed = 0;
for (const t of tests) {
  try { await t.run(); console.log(`ok    ${t.name}`); } catch (error) { failed++; console.log(`FAIL  ${t.name}\n      ${String(error.stack || error).replace(/\n/g, '\n      ')}`); }
}
proxy.stop();
await stub.close();
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n${tests.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
