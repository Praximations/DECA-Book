'use strict';
// Finding the live workspace and signing in.
// Nothing in this file needs VS Code, so it can be tested with plain Node. It never throws:
// every function answers with "it worked" or "it didn't", and it never prints a passcode or cookie.
const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const { execFile } = require('child_process');

/** One small web request. Answers { status, headers, json }; status is 0 when nothing answered. */
function request(url, { method = 'GET', headers = {}, body, timeout = 8000 } = {}) {
  return new Promise((resolve) => {
    try {
      const lib = new URL(url).protocol === 'https:' ? https : http;
      const req = lib.request(url, { method, headers, timeout }, (res) => {
        const parts = [];
        res.on('data', (chunk) => parts.push(chunk));
        res.on('error', () => resolve({ status: 0 }));
        res.on('end', () => {
          let json = null;
          try { json = JSON.parse(Buffer.concat(parts).toString()); } catch { /* not JSON */ }
          resolve({ status: res.statusCode, headers: res.headers, json });
        });
      });
      req.on('timeout', () => req.destroy());
      req.on('error', () => resolve({ status: 0 }));
      req.end(body);
    } catch { resolve({ status: 0 }); }
  });
}

/** Runs git in the folder. Answers its output, or null if it failed or took longer than 20 seconds. */
function git(folder, args) {
  return new Promise((resolve) => {
    if (!folder) return resolve(null);
    // The two settings stop git from opening a sign-in window for this background check.
    const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' };
    execFile('git', args, { cwd: folder, timeout: 20000, windowsHide: true, env }, (error, stdout) => resolve(error ? null : String(stdout).trim()));
  });
}

/** Tidies a link someone typed or pasted: "xyz.trycloudflare.com/team " becomes "https://xyz.trycloudflare.com". */
function cleanLink(text) {
  const typed = String(text || '').trim();
  if (!typed) return null;
  try { return new URL(/^https?:\/\//i.test(typed) ? typed : 'https://' + typed).origin; } catch { return null; }
}

/** On the host's laptop the running workspace leaves a note in .live/host.lock. Answers { base, passcode } or null. */
function readHost(folder) {
  try {
    const note = fs.readFileSync(path.join(folder, '.live', 'host.lock'), 'utf8').trim();
    let port;
    try { port = JSON.parse(note).port; } catch { /* older versions wrote only a number */ }
    if (!port) try { port = JSON.parse(fs.readFileSync(path.join(folder, 'live.config.json'), 'utf8')).port; } catch { /* use the usual port */ }
    const { passcode } = JSON.parse(fs.readFileSync(path.join(folder, '.live', 'secret.json'), 'utf8'));
    return passcode ? { base: `http://127.0.0.1:${Number(port) || 4321}`, passcode: String(passcode) } : null;
  } catch { return null; }
}

/** The same, but only if the workspace is really answering on this computer right now. */
async function hostRunning(folder) {
  const host = folder ? readHost(folder) : null;
  return host && (await request(host.base + '/api/state', { timeout: 3000 })).status > 0 ? host : null;
}

/** The host publishes the current link on the "live-status" branch on GitHub. Answers the link or null. */
async function discoverLink(folder) {
  if ((await git(folder, ['fetch', '--quiet', 'origin', 'live-status'])) === null) return null;
  try {
    const status = JSON.parse(await git(folder, ['show', 'FETCH_HEAD:status.json']));
    return status.online !== false && status.link ? cleanLink(status.link) : null;
  } catch { return null; }
}

/** Signs in with a name and the team passcode. Answers { ok, cookie, name } or { ok: false, status, error }. */
async function login(base, name, passcode) {
  const answer = await request(base + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, passcode }) });
  const cookie = [].concat((answer.headers || {})['set-cookie'] || []).map((line) => (/^deca_live=([^;]+)/.exec(line) || [])[1]).find(Boolean);
  if (answer.status === 200 && cookie) return { ok: true, cookie, name: (answer.json && answer.json.name) || name };
  const error = (answer.json && answer.json.error) || (answer.status ? 'The workspace did not accept the sign-in.' : "Can't reach the workspace right now.");
  return { ok: false, status: answer.status, error };
}

/** Checks whether a saved sign-in still works there. Answers { name } or null. */
async function whoAmI(base, cookie) {
  const answer = await request(base + '/api/state', { headers: { cookie: `deca_live=${cookie}` } });
  return answer.status === 200 && answer.json ? { name: (answer.json.live && answer.json.live.me) || '' } : null;
}

/**
 * Works out where the workspace is and signs in.
 * `io` holds what is saved and how to ask the person:
 *   folder, quiet (true = never ask anything), get(key), set(key, value), secret(key), setSecret(key, value),
 *   askName(suggestion), askPasscode(message), askLink()
 * Answers { ok: true, base, cookie, name, host } or { ok: false, message }.
 */
async function connect(io) {
  const fail = (message) => ({ ok: false, message });
  const host = await hostRunning(io.folder);
  let cookie = await io.secret('cookie');
  // Nothing saved to sign in with and not allowed to ask: stop before using the internet.
  if (io.quiet && !cookie && !(io.get('name') && (host || await io.secret('passcode')))) return fail('Press Connect to join your team.');

  const done = async (base, name) => {
    await io.setSecret('cookie', cookie);
    await io.set('name', name);
    if (!host) await io.set('link', base);
    return { ok: true, base, cookie, name, host: !!host };
  };
  const savedSignIn = async (base) => {
    const me = cookie && base ? await whoAmI(base, cookie) : null;
    return me ? done(base, me.name || io.get('name') || 'Me') : null;
  };

  let base = host ? host.base : null;                       // (a) this computer is the host
  if (!base) {
    const saved = io.get('link');
    const back = await savedSignIn(saved);                  // (b) the link and sign-in from last time
    if (back) return back;
    base = await discoverLink(io.folder);                   // (c) the link the host published on GitHub
    if (!base) {                                            // (d) ask for the link the host sent
      if (io.quiet) return fail('The workspace is offline right now. It comes back when the host starts it.');
      base = cleanLink(await io.askLink());
      if (!base) return fail('');
    }
    if (base === saved) cookie = null;                      // the saved sign-in was already tried there
  }
  const back = await savedSignIn(base);
  if (back) return back;

  const name = io.get('name') || (io.quiet ? '' : await io.askName((await git(io.folder, ['config', 'user.name'])) || ''));
  if (!name) return fail(io.quiet ? 'Press Connect to join your team.' : '');
  let passcode = host ? host.passcode : await io.secret('passcode');
  for (let tries = 0; tries < 3; tries++) {
    if (!passcode) {
      if (io.quiet) return fail('Press Connect and type the team passcode.');
      passcode = await io.askPasscode(tries ? 'That passcode is not right. Try again.' : '');
      if (!passcode) return fail('');
    }
    const result = await login(base, name, passcode);
    if (result.ok) {
      if (!host) await io.setSecret('passcode', passcode);
      cookie = result.cookie;
      return done(base, result.name);
    }
    if (result.status !== 401 || host) return fail(result.error);
    await io.setSecret('passcode', undefined);              // wrong passcode: forget it and ask again
    passcode = '';
  }
  return fail('That passcode is not right.');
}

module.exports = { request, cleanLink, readHost, hostRunning, discoverLink, login, whoAmI, connect };
