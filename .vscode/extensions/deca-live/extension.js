'use strict';
// DECA Live: shows your team's live workspace inside VS Code.
// The pages themselves come from the workspace (the same ones you see in a browser). This file only
// puts them in a side panel and an editor tab, keeps you signed in, and adds a few commands.
const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { createProxy } = require('./proxy');
const { connect, request, hostRunning } = require('./connect');

const CHECK_MS = Number(process.env.DECA_LIVE_CHECK_MS) || 30000; // how often to check the workspace is still there
const OPEN_FOLDER = 'Open your DECA-Book folder first (File > Open Folder).';

let context;            // VS Code's storage for this add-on
let proxy = null;       // the local helper server (see proxy.js)
let session = null;     // { base, cookie, name, host } while connected
let status = 'off';     // 'off', 'connecting' or 'on'
let note = '';          // the message on the "not connected" screen
let teamView = null;    // the side panel
let bookPanel = null;   // the editor tab
let statusItem = null;  // the item in the status bar
let busy = null;        // a connect that is still running
let keepTrying = false; // reconnect by itself when the workspace comes back
let misses = 0;         // failed checks in a row
let lastRetry = 0;      // when we last had to sign in again

// What is remembered between sessions. The passcode and the sign-in go in the computer's own password store.
const saved = {
  get: (key) => context.globalState.get(key),
  set: (key, value) => context.globalState.update(key, value),
  secret: async (key) => { try { return await context.secrets.get(key); } catch { return undefined; } },
  setSecret: async (key, value) => {
    try { await (value === undefined ? context.secrets.delete(key) : context.secrets.store(key, value)); } catch { /* not saved: it still works until VS Code closes */ }
  },
};

/** The DECA-Book folder that is open (the one with live.config.json in it). */
function folder() {
  const open = (vscode.workspace.workspaceFolders || []).filter((f) => f.uri.scheme === 'file').map((f) => f.uri.fsPath);
  return open.find((f) => fs.existsSync(path.join(f, 'live.config.json'))) || open[0] || '';
}

const escapeHtml = (text) => String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** What a panel shows: the workspace page in a frame when connected, otherwise a short message. */
function pageHtml(pathname) {
  const nonce = crypto.randomBytes(16).toString('hex');
  const origin = status === 'on' ? proxy.origin : '';
  let body = `<div class="box"><h3>DECA Live</h3><p>${escapeHtml(note || 'See who is working on the book, the page tracker and the team chat.')}</p><button id="connect">Connect</button></div>`;
  if (status === 'connecting') body = '<div class="box"><p>Connecting to your team…</p></div>';
  if (status === 'on') body = `<iframe id="frame" src="${origin}${pathname}" allow="clipboard-read; clipboard-write"></iframe>`;
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; frame-src ${origin || "'none'"}; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'">
<style>
  html, body, iframe { margin: 0; padding: 0; width: 100%; height: 100%; border: 0; overflow: hidden; }
  .box { padding: 16px; font-family: var(--vscode-font-family); font-size: var(--vscode-font-size); color: var(--vscode-foreground); }
  button { padding: 6px 14px; border: 0; border-radius: 2px; cursor: pointer; color: var(--vscode-button-foreground); background: var(--vscode-button-background); }
  button:hover { background: var(--vscode-button-hoverBackground); }
</style></head>
<body>${body}
<script nonce="${nonce}">
  // Passes messages between the workspace page (in the frame) and the add-on.
  const vscode = acquireVsCodeApi();
  const frame = document.getElementById('frame');
  const origin = ${JSON.stringify(origin)};
  const box = document.querySelector('.box');
  const waiting = []; // messages for the page that arrived before it finished loading
  let loaded = false;
  const toPage = (message) => frame.contentWindow.postMessage(message, origin);
  if (frame) frame.addEventListener('load', () => { loaded = true; waiting.splice(0).forEach(toPage); });
  window.addEventListener('message', (event) => {
    if (frame && event.source === frame.contentWindow) { if (event.origin === origin) vscode.postMessage(event.data); } // page to add-on
    else if (event.data && event.data.type === 'deca-live-connecting') { if (box) box.textContent = 'Connecting to your team…'; }
    else if (frame) { if (loaded) toPage(event.data); else waiting.push(event.data); }                                    // add-on to page
  });
  const button = document.getElementById('connect');
  if (button) button.addEventListener('click', () => vscode.postMessage({ type: 'connect' }));
</script></body></html>`;
}

/** The Team panel's address: its light look in a light VS Code theme, its dark look otherwise. */
function teamPath() {
  const kind = vscode.window.activeColorTheme.kind;
  return kind === vscode.ColorThemeKind.Light || kind === vscode.ColorThemeKind.HighContrastLight ? '/team?theme=light' : '/team';
}

/** Redraws both panels. A new page is loaded each time, so this also works as "refresh". */
function render() {
  if (teamView) { teamView.webview.html = pageHtml(teamPath()); if (status !== 'on') teamView.badge = undefined; }
  if (bookPanel) bookPanel.webview.html = pageHtml('/');
}

function setStatus(next, message = '') {
  const unchanged = next === status && message === note && next !== 'on';
  status = next;
  note = message;
  statusItem.text = next === 'on' ? `$(broadcast) DECA Live: ${session.name}` : next === 'connecting' ? '$(sync~spin) DECA Live: connecting…' : '$(debug-disconnect) DECA Live: offline';
  statusItem.tooltip = next === 'on' ? 'You are connected to your team. Click to open the Team panel.' : 'Click to connect to your team.';
  statusItem.command = next === 'on' ? 'decaLive.team.focus' : 'decaLive.connect';
  // "Connecting…" is shown by the page that is already there. Loading a new page at this moment would pull the
  // keyboard back into the panel, away from the box that asks for your name or passcode.
  if (next === 'connecting') [teamView, bookPanel].forEach((panel) => panel && panel.webview.postMessage({ type: 'deca-live-connecting' }));
  else if (!unchanged) render();
}

/**
 * Connects, or reconnects. quiet = never ask the person anything. background = don't show "Connecting…".
 * name, passcode and link can be handed in (the tests do this); otherwise the person is asked when needed.
 */
function connectNow({ quiet = false, background = false, name, passcode, link } = {}) {
  // One at a time. If the person asks while a quiet try is running, wait for it, then try properly.
  if (busy) return quiet ? busy : busy.then((ok) => ok || connectNow({ background, name, passcode, link }));
  const ask = (prompt, more) => vscode.window.showInputBox({ title: 'DECA Live', prompt, ignoreFocusOut: true, ...more });
  busy = (async () => {
    if (!background) setStatus('connecting');
    const result = await connect({
      ...saved,
      folder: folder(),
      quiet,
      askName: (suggestion) => name || ask('What name should your team see?', { value: suggestion }),
      askPasscode: (message) => (!message && passcode) || ask((message ? message + ' ' : '') + 'Type the team passcode. The host can tell you what it is.', { password: true }),
      askLink: () => link || ask('Paste the link the host sent you.', { placeHolder: 'https://something.trycloudflare.com' }),
    });
    if (result.ok) {
      session = result;
      keepTrying = true;
      misses = 0;
      if (!proxy) {
        proxy = createProxy({ getTarget: () => session, onSignedOut });
        await saved.set('port', await proxy.start(saved.get('port') || 0));
      }
      setStatus('on');
    } else {
      session = null;
      setStatus('off', result.message);
      if (!quiet && result.message) vscode.window.showWarningMessage('DECA Live: ' + result.message);
    }
    return result.ok;
  })().catch(() => { // something unexpected: say so instead of staying on "Connecting…"
    session = null;
    setStatus('off', 'Something went wrong while connecting. Press Connect to try again.');
    return false;
  }).finally(() => { busy = null; });
  return busy;
}

/** The workspace said the sign-in has ended (see proxy.js): sign in again quietly with what is saved. */
function onSignedOut(target) {
  if (busy || !session || target.cookie !== session.cookie) return;
  if (Date.now() - lastRetry < 15000) { // refused again straight after signing in again: stop, don't go round in circles
    session = null;
    return setStatus('off', 'The workspace asked you to sign in again. Press Connect.');
  }
  lastRetry = Date.now();
  saved.setSecret('cookie', undefined).then(() => connectNow({ quiet: true, background: true }));
}

/** Runs every 30 seconds. After two missed checks, look for the workspace again (its link changes when the host restarts). */
async function check() {
  if (busy) return;
  if (status !== 'on') { if (keepTrying) connectNow({ quiet: true, background: true }); return; }
  const answer = await request(proxy.origin + '/api/state', { timeout: 10000 });
  if (busy || status !== 'on') return;
  if (answer.status === 200) misses = 0;
  else if (answer.status !== 401 && ++misses >= 2) {
    misses = 0;
    session = null;
    setStatus('off', 'The workspace went offline. This will reconnect by itself when the host starts it again.');
    connectNow({ quiet: true, background: true });
  }
}

/** Opens the book editor tab (only ever one), and can jump to a page in it. */
function openBook(file) {
  if (bookPanel) bookPanel.reveal();
  else {
    bookPanel = vscode.window.createWebviewPanel('decaLive.book', 'DECA Book', vscode.ViewColumn.Active, { enableScripts: true, retainContextWhenHidden: true });
    bookPanel.webview.onDidReceiveMessage(onMessage);
    bookPanel.onDidDispose(() => { bookPanel = null; });
    bookPanel.webview.html = pageHtml('/');
    if (status === 'off') connectNow();
  }
  if (typeof file === 'string' && file) bookPanel.webview.postMessage({ type: 'deca-goto', file });
}

/** Opens a file from the book folder in a normal VS Code editor, at a line. */
async function openSource(message) {
  const root = folder();
  const file = path.resolve(root, String(message.file || ''));
  if (!root || !file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return;
  const line = Math.max(0, (Number(message.line) || 1) - 1);
  await vscode.window.showTextDocument(vscode.Uri.file(file), { selection: new vscode.Range(line, 0, line, 0) });
}

/** Messages from the workspace pages (and from the Connect button). */
function onMessage(message) {
  if (!message || typeof message.type !== 'string') return;
  if (message.type === 'connect') connectNow();
  if (message.type === 'deca-open-book') openBook();
  if (message.type === 'deca-open-page') openBook(String(message.file || ''));
  if (message.type === 'deca-open-source') openSource(message);
  if (message.type === 'deca-unread' && teamView) {
    const count = Math.max(0, Math.floor(Number(message.count)) || 0);
    teamView.badge = count ? { value: count, tooltip: count === 1 ? '1 new chat message' : `${count} new chat messages` } : undefined;
  }
}

/** Runs scripts/live-sync.mjs as a VS Code task. The words are handed over as they are, so quotes and spaces are safe. */
function runSync(label, words) {
  const root = folder();
  if (!root || !fs.existsSync(path.join(root, 'scripts', 'live-sync.mjs'))) return vscode.window.showWarningMessage(OPEN_FOLDER);
  if (fs.existsSync(path.join(root, '.live', 'host.lock'))) return vscode.window.showInformationMessage('This computer is the host, so its files are already the live copy. Nothing to do.');
  const run = new vscode.ProcessExecution('node', ['scripts/live-sync.mjs', ...words], { cwd: root });
  return vscode.tasks.executeTask(new vscode.Task({ type: 'process' }, vscode.workspace.getWorkspaceFolder(vscode.Uri.file(root)), label, 'DECA Live', run));
}

async function sendChanges(given) {
  const what = typeof given === 'string' ? given : await vscode.window.showInputBox({ title: 'DECA Live: Send My Changes', prompt: 'What did you change?', placeHolder: 'For example: rewrote the intro on page 3', ignoreFocusOut: true });
  if (!what || !what.trim()) return;
  // A note that is exactly one of the script's own command words would be read as that command.
  const words = /^(pull|claim|release|status|name|--no-wait)$/.test(what.trim()) ? 'Changes: ' + what.trim() : what.trim();
  return runSync('Send my changes', [words]);
}

/** For the host: starts the workspace in a terminal, waits until it answers, then connects. */
async function startHost() {
  const root = folder();
  if (!root || !fs.existsSync(path.join(root, 'scripts', 'live.mjs'))) return vscode.window.showWarningMessage(OPEN_FOLDER);
  if (!(await hostRunning(root)) && !busy) {
    const terminal = vscode.window.createTerminal({ name: 'DECA Live (host)', cwd: root });
    terminal.show();
    if (!fs.existsSync(path.join(root, 'node_modules', 'parse5'))) terminal.sendText('npm install --no-audit --no-fund'); // a fresh copy: the next line waits for this one
    terminal.sendText('node scripts/live.mjs');
    setStatus('connecting');
    busy = (async () => { // "busy" keeps the regular check out of the way while we wait
      for (let i = 0; i < 150 && !(await hostRunning(root)); i++) await new Promise((resolve) => setTimeout(resolve, 2000)); // the first start installs things: allow five minutes
      return false;
    })().finally(() => { busy = null; });
    await busy;
    if (!(await hostRunning(root))) return setStatus('off', 'The workspace did not start. Look at the terminal to see why, then press Connect.');
  }
  return connectNow();
}

async function signOut() {
  keepTrying = false;
  session = null;
  await saved.setSecret('cookie', undefined);
  await saved.setSecret('passcode', undefined);
  if (proxy) proxy.stop();
  proxy = null;
  setStatus('off', 'You are signed out.');
}

function activate(extensionContext) {
  context = extensionContext;
  statusItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  statusItem.show();
  setStatus('off');

  const commands = {
    'decaLive.connect': (given) => connectNow(given && typeof given === 'object' ? { name: given.name, passcode: given.passcode, link: given.link } : {}),
    'decaLive.refresh': () => connectNow(),
    'decaLive.openBook': () => openBook(),
    'decaLive.signOut': signOut,
    'decaLive.pull': () => runSync("Get everyone's latest changes", ['pull']),
    'decaLive.send': sendChanges,
    'decaLive.startHost': startHost,
  };
  for (const [id, run] of Object.entries(commands)) context.subscriptions.push(vscode.commands.registerCommand(id, run));

  const teamPanel = {
    resolveWebviewView(view) {
      teamView = view;
      view.webview.options = { enableScripts: true };
      view.webview.onDidReceiveMessage(onMessage);
      view.onDidDispose(() => { teamView = null; });
      render();
    },
  };
  // "retainContextWhenHidden" keeps the panel running when you look at another view, so the chat count stays right.
  context.subscriptions.push(statusItem, vscode.window.registerWebviewViewProvider('decaLive.team', teamPanel, { webviewOptions: { retainContextWhenHidden: true } }));

  const timer = setInterval(check, CHECK_MS);
  context.subscriptions.push({ dispose: () => { clearInterval(timer); if (proxy) proxy.stop(); } });
  context.subscriptions.push(vscode.window.onDidChangeActiveColorTheme(() => { if (teamView && status === 'on') teamView.webview.html = pageHtml(teamPath()); }));

  // In the DECA-Book folder, try to connect straight away, without asking anything.
  const root = folder();
  if (root && fs.existsSync(path.join(root, 'live.config.json'))) { keepTrying = true; connectNow({ quiet: true }); }

  // For the automated tests: what the add-on is showing. Never includes the passcode or the cookie.
  return { state: () => ({ status, note, name: session ? session.name : null, host: !!(session && session.host), proxy: proxy ? proxy.origin : null, unread: teamView && teamView.badge ? teamView.badge.value : 0, bookOpen: !!bookPanel }) };
}

module.exports = { activate, deactivate() {} };
