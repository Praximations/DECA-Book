'use strict';
// The tests that run INSIDE a real VS Code (started by run-vscode.mjs with --extensionTestsPath).
// They drive the add-on through its commands and check what the pretend workspace (stub-server.mjs) saw.
const vscode = require('vscode');
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { execFileSync } = require('child_process');
const { request } = require('../connect');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const workspace = () => vscode.workspace.workspaceFolders[0].uri.fsPath;
const lockFile = () => path.join(workspace(), '.live', 'host.lock');
// The stub moves to a new port when it "restarts", so always read where it is from the host note.
const stubUrl = () => { try { return `http://127.0.0.1:${JSON.parse(fs.readFileSync(lockFile(), 'utf8')).port}`; } catch { return process.env.DECA_STUB_URL; } };
const seen = async () => (await request(stubUrl() + '/__test/log')).json || { log: [], notes: [], logins: 0 };
const control = (p, body) => request(stubUrl() + p, { method: 'POST', body: body ? JSON.stringify(body) : undefined });
const tellTeamPage = (message) => control('/__test/push', { who: 'team', message });

async function until(check, what, ms = 20000) {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) {
    try { last = await check(); if (last) return last; } catch (error) { last = error; }
    await sleep(150);
  }
  throw new Error(`Timed out waiting for: ${what}` + (last instanceof Error ? ` (${last.message})` : ''));
}

exports.run = async function run() {
  const results = [];
  const step = async (name, body) => {
    try { await body(); results.push(`ok    ${name}`); } catch (error) { results.push(`FAIL  ${name}\n      ${String(error && error.stack || error).replace(/\n/g, '\n      ')}`); }
  };
  const COMMANDS = ['decaLive.connect', 'decaLive.refresh', 'decaLive.openBook', 'decaLive.signOut', 'decaLive.pull', 'decaLive.send', 'decaLive.startHost'];
  const extension = vscode.extensions.getExtension('deca-book.deca-live');
  let api;
  let passcode;
  const hit = (log, p, extra = {}) => log.filter((e) => e.path.split('?')[0] === p && e.cookie === 'ok' && Object.entries(extra).every(([k, v]) => e[k] === v));

  await step('the add-on is found and activates', async () => {
    assert.ok(extension, 'extension deca-book.deca-live is installed');
    api = await extension.activate();
    assert.equal(extension.isActive, true);
    passcode = JSON.parse(fs.readFileSync(path.join(workspace(), '.live', 'secret.json'), 'utf8')).passcode;
  });

  await step('all seven commands are registered', async () => {
    const all = await vscode.commands.getCommands(true);
    for (const id of COMMANDS) assert.ok(all.includes(id), `missing command ${id}`);
    const titles = extension.packageJSON.contributes.commands.map((c) => `${c.category}: ${c.title}`);
    for (const title of ['DECA Live: Connect', 'DECA Live: Open the Book Editor', 'DECA Live: Sign Out', "DECA Live: Get Everyone's Latest Changes", 'DECA Live: Send My Changes', 'DECA Live: Start the Workspace on This Computer (host)']) assert.ok(titles.includes(title), title);
  });

  await step('on startup it stays quiet: no questions, no sign-in, a "Press Connect" screen', async () => {
    await until(() => api.state().status === 'off', 'the quiet startup try to finish');
    assert.equal(api.state().note, 'Press Connect to join your team.');
    assert.equal((await seen()).logins, 0);
  });

  await step('Connect on the host signs in with the passcode from .live/secret.json', async () => {
    const ok = await vscode.commands.executeCommand('decaLive.connect', { name: 'Maya' });
    assert.equal(ok, true);
    const state = api.state();
    assert.deepEqual([state.status, state.name, state.host], ['on', 'Maya', true]);
    assert.match(state.proxy, /^http:\/\/127\.0\.0\.1:\d+$/);
    const { log, logins } = await seen();
    assert.equal(logins, 1);
    assert.ok(log.some((e) => e.method === 'POST' && e.path === '/api/login'), 'the stub saw the sign-in');
  });

  await step('the regular check goes through the proxy with the cookie', async () => {
    await until(async () => hit((await seen()).log, '/api/state', { browser: false }).length >= 2, 'two /api/state checks carrying the cookie');
  });

  await step('the Team view opens and its frame loads /team through the proxy', async () => {
    await vscode.commands.executeCommand('decaLive.team.focus');
    await until(async () => hit((await seen()).log, '/team', { browser: true }).length >= 1, 'GET /team from the frame, with the cookie');
    await until(async () => hit((await seen()).log, '/api/events', { browser: true }).some((e) => e.path.includes('who=team')), "the team page's own long-poll");
    const first = hit((await seen()).log, '/team')[0];
    assert.equal(first.host, new URL(stubUrl()).host, 'the workspace was sent its own Host');
    assert.equal(first.rawCookie.split(';').length, 1, 'only the sign-in cookie was sent');
  });

  await step('a "deca-unread" message from the page becomes the badge on the view', async () => {
    await until(() => api.state().unread === 3, 'badge 3');
  });

  await step('"Open the Book Editor" opens one tab whose frame loads / through the proxy', async () => {
    await vscode.commands.executeCommand('decaLive.openBook');
    await until(async () => hit((await seen()).log, '/', { browser: true }).length >= 1, 'GET / from the frame, with the cookie');
    await until(async () => hit((await seen()).log, '/api/events', { browser: true }).some((e) => e.path.includes('who=book')), "the editor page's own long-poll");
    await vscode.commands.executeCommand('decaLive.openBook');
    await sleep(500);
    const tabs = vscode.window.tabGroups.all.flatMap((group) => group.tabs).filter((tab) => tab.label === 'DECA Book');
    assert.equal(tabs.length, 1, 'still one tab after running the command twice');
    assert.equal(hit((await seen()).log, '/', { browser: true }).length, 1, 'and the page was not loaded again');
  });

  await step('"deca-open-page" from the Team page reaches the open editor as "deca-goto"', async () => {
    await tellTeamPage({ type: 'deca-open-page', file: 'p07-findings.html' });
    await until(async () => (await seen()).notes.some((n) => n.goto === 'p07-findings.html'), 'the editor page to report the goto');
  });

  if (process.env.DECA_SCREENSHOT) {
    await step('screenshot', async () => {
      await vscode.commands.executeCommand('notifications.clearAll');
      if (process.env.DECA_WINDOW) { // e.g. 1600x1000: under Xvfb there is no window manager, so size the window by hand
        const [width, height] = process.env.DECA_WINDOW.split('x');
        for (const id of execFileSync('xdotool', ['search', '--onlyvisible', '--class', 'code']).toString().split('\n').filter(Boolean)) {
          try { execFileSync('xdotool', ['windowmove', id, '0', '0', 'windowsize', id, width, height]); } catch { /* not a real window */ }
        }
      }
      await sleep(2500);
      execFileSync('import', ['-window', 'root', process.env.DECA_SCREENSHOT]);
      assert.ok(fs.statSync(process.env.DECA_SCREENSHOT).size > 10000);
    });
  }

  await step('"deca-open-page" with the editor closed opens it and delivers the goto after it loads', async () => {
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    await until(() => !api.state().bookOpen, 'the editor tab to close');
    await tellTeamPage({ type: 'deca-open-page', file: 'p12-proposed-plan.html' });
    await until(() => api.state().bookOpen, 'the editor tab to open again');
    await until(async () => (await seen()).notes.some((n) => n.goto === 'p12-proposed-plan.html'), 'the queued goto to arrive');
  });

  await step('"deca-open-source" opens the file at the line; a path outside the folder is ignored', async () => {
    await tellTeamPage({ type: 'deca-open-source', file: 'src/pages/p07-findings.html', line: 12 });
    const editor = await until(() => { const e = vscode.window.activeTextEditor; return e && e.document.fileName.endsWith('p07-findings.html') ? e : null; }, 'the page source to open');
    assert.equal(editor.selection.active.line, 11);
    await tellTeamPage({ type: 'deca-open-source', file: '../outside.txt', line: 1 });
    await tellTeamPage({ type: 'deca-open-source', file: 'src/pages/missing.html', line: 1 });
    await sleep(1200);
    assert.ok(vscode.window.activeTextEditor.document.fileName.endsWith('p07-findings.html'));
  });

  await step('"deca-unread" 0 clears the badge', async () => {
    await tellTeamPage({ type: 'deca-unread', count: 0 });
    await until(() => api.state().unread === 0, 'badge cleared');
  });

  await step('when the workspace says "sign in again", it signs in again by itself and reloads the panels', async () => {
    const before = await seen();
    await control('/__test/expire');
    await until(async () => (await seen()).logins === before.logins + 1, 'a second sign-in');
    await until(async () => hit((await seen()).log, '/team', { browser: true }).length > hit(before.log, '/team', { browser: true }).length, 'the Team frame to load again');
    assert.equal(api.state().status, 'on');
  });

  await step('when the host restarts on another port, it goes offline, finds it again and keeps the same sign-in', async () => {
    const before = await seen();
    const oldUrl = stubUrl();
    const proxyBefore = api.state().proxy;
    await control('/__test/restart?down=5000');
    await until(() => api.state().status === 'off', 'offline after two missed checks');
    assert.match(api.state().note, /offline/);
    await until(() => api.state().status === 'on', 'connected again', 30000);
    assert.notEqual(stubUrl(), oldUrl, 'the stub really moved');
    assert.equal(api.state().proxy, proxyBefore, 'the helper server kept its address');
    const after = await seen();
    assert.equal(after.logins, before.logins, 'no new sign-in was needed');
    await until(async () => hit((await seen()).log, '/team', { browser: true }).length > hit(before.log, '/team', { browser: true }).length, 'the Team frame to load from the new address');
  });

  let oldProxy;
  await step('Sign Out forgets the sign-in and stops the helper server', async () => {
    oldProxy = api.state().proxy;
    await vscode.commands.executeCommand('decaLive.signOut');
    assert.deepEqual([api.state().status, api.state().note, api.state().proxy], ['off', 'You are signed out.', null]);
    const refused = await new Promise((resolve) => http.get(oldProxy + '/api/state', () => resolve(false)).on('error', () => resolve(true)));
    assert.equal(refused, true, 'nothing answers on the old helper address');
    await sleep(2500); // longer than the check interval
    assert.equal(api.state().status, 'off', 'and it does not reconnect by itself');
  });

  await step('"Start the Workspace on This Computer" connects straight away when it is already running', async () => {
    const before = await seen();
    const terminals = vscode.window.terminals.length;
    await vscode.commands.executeCommand('decaLive.startHost');
    assert.deepEqual([api.state().status, api.state().host], ['on', true]);
    assert.equal((await seen()).logins, before.logins + 1, 'signed in again with the passcode from the folder');
    assert.equal(vscode.window.terminals.length, terminals, 'no second copy was started');
  });

  await step('on the host, the two sync commands do nothing (the files are already the live copy)', async () => {
    vscode.commands.executeCommand('decaLive.pull');
    await sleep(1500);
    assert.equal(fs.existsSync(path.join(workspace(), 'sync-ran.json')), false);
  });

  await step('a teammate connects with the link, a name and the passcode', async () => {
    const url = stubUrl();
    await vscode.commands.executeCommand('decaLive.signOut');
    fs.rmSync(lockFile()); // this folder is no longer "the host"
    process.env.DECA_STUB_URL = url;
    const ok = await vscode.commands.executeCommand('decaLive.connect', { link: url + '/team', passcode });
    assert.equal(ok, true);
    assert.deepEqual([api.state().status, api.state().host, api.state().name], ['on', false, 'Maya']);
  });

  const ran = async () => {
    try {
      const result = JSON.parse(fs.readFileSync(path.join(workspace(), 'sync-ran.json'), 'utf8'));
      await until(() => vscode.tasks.taskExecutions.length === 0, 'the task to end');
      return result;
    } catch { return null; }
  };
  await step('"Get Everyone\'s Latest Changes" runs node scripts/live-sync.mjs pull in the folder', async () => {
    await vscode.commands.executeCommand('decaLive.pull');
    const run = await until(ran, 'the sync script to run');
    assert.deepEqual(run.args, ['pull']);
    assert.equal(fs.realpathSync(run.cwd), fs.realpathSync(workspace()));
    fs.rmSync(path.join(workspace(), 'sync-ran.json'));
  });

  await step('"Send My Changes" hands the note over exactly, quotes and all', async () => {
    const note = 'Maya\'s "big" fix & 100% done; $HOME `x` (p07)';
    await vscode.commands.executeCommand('decaLive.send', note);
    assert.deepEqual((await until(ran, 'the sync script to run')).args, [note]);
    fs.rmSync(path.join(workspace(), 'sync-ran.json'));
    await vscode.commands.executeCommand('decaLive.send', 'pull');
    assert.deepEqual((await until(ran, 'the sync script to run')).args, ['Changes: pull'], 'a note that is a command word is not run as that command');
  });

  await step('a wrong passcode makes it ask again (closed here, like pressing Escape) and it stays offline', async () => {
    await vscode.commands.executeCommand('decaLive.signOut');
    let settled = false;
    const pending = vscode.commands.executeCommand('decaLive.connect', { link: stubUrl(), passcode: 'not-the-passcode' });
    pending.then(() => { settled = true; });
    await sleep(2500);
    assert.equal(settled, false, 'it is waiting for the passcode to be typed again');
    assert.equal(api.state().status, 'connecting');
    await vscode.commands.executeCommand('workbench.action.closeQuickOpen');
    assert.equal(await pending, false);
    assert.equal(api.state().status, 'off');
    assert.equal(JSON.stringify(api.state()).includes(passcode), false, 'the passcode is not in anything the add-on reports');
  });

  const failed = results.filter((line) => line.startsWith('FAIL')).length;
  const report = `${results.join('\n')}\n\n${results.length - failed} passed, ${failed} failed (VS Code ${vscode.version})\n`;
  console.log('\n' + report);
  if (process.env.DECA_TEST_REPORT) fs.writeFileSync(process.env.DECA_TEST_REPORT, report);
  if (failed) throw new Error(`${failed} in-VS-Code test(s) failed`);
};
