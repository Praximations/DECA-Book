// The shared live workspace, hosted on this computer.     npm run live
// (on Windows: double-click "Start Live Workspace.cmd")
//
// While this is running, teammates open the link it prints, sign in with the team passcode,
// and edit the same book you see. Every change is saved to GitHub within seconds. Claude
// sessions send their work with `npm run sync` and it is merged in automatically.
// Close this window (or press Ctrl+C) and the workspace is offline; nothing is lost.
//
// Options:  --port 4321   --passcode my-code   --no-tunnel   --check (only test the setup)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { ROOT } from './lib.mjs';
import { LiveSync } from './live/sync.mjs';
import { loadSecrets, makeAuth } from './live/auth.mjs';
import { startStudio } from './studio-server.mjs';

const arg = (name, fallback) => { const i = process.argv.indexOf(name); return i > -1 ? process.argv[i + 1] : fallback; };
const has = (name) => process.argv.includes(name);
const say = (s = '') => console.log(s);
const fail = (msg) => { console.error('\n  ' + msg.replace(/\n/g, '\n  ') + '\n'); process.exit(1); };

const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'live.config.json'), 'utf8'));
if (process.env.LIVE_TEST) Object.assign(cfg, { commitDelaySeconds: 1, fetchSeconds: 2, idleFetchSeconds: 2 }); // the automated test runs fast
const port = +arg('--port', process.env.PORT || cfg.port);
const stateDir = path.join(ROOT, '.live');
const lockFile = path.join(stateDir, 'host.lock');

say('\n  DECA Book: live workspace\n  -------------------------');

/* ---------- checks ---------- */
if (+process.versions.node.split('.')[0] < 20) fail('This needs Node.js 20 or newer. Get the LTS version from https://nodejs.org and start again.');
if (spawnSync('git', ['--version']).status !== 0) fail('Git is not installed. Get it from https://git-scm.com/downloads and start again.');
const g = (args, opts = {}) => spawnSync('git', args, { cwd: ROOT, encoding: 'utf8', ...opts });
if (g(['rev-parse', '--is-inside-work-tree']).status !== 0) fail('This folder is not a copy of the GitHub project. Download it with "git clone", not as a zip file.');
if (g(['remote', 'get-url', 'origin']).status !== 0) fail('This copy has no link to GitHub ("origin"). Clone the project from GitHub and start from that folder.');

if (has('--check')) { say('  Check passed: Node, Git and the project folder are ready.\n'); process.exit(0); }

say('  Checking GitHub… (a sign-in window may open the first time)');
const fetched = g(['fetch', 'origin', '--prune', '+refs/heads/*:refs/remotes/origin/*'], { stdio: ['inherit', 'ignore', 'inherit'] }).status === 0;
if (!fetched) say('  ! Could not reach GitHub. Starting anyway: changes are kept on this computer and upload when GitHub is reachable.');
else if (g(['push', '--dry-run', 'origin', `HEAD:refs/heads/${cfg.branch}`], { stdio: ['inherit', 'ignore', 'ignore'] }).status !== 0 && g(['rev-parse', '--verify', '-q', `refs/remotes/origin/${cfg.branch}`]).status !== 0) {
  say('  ! GitHub did not accept a test upload. Make sure you are signed in to the GitHub account that owns the project.');
}

/* ---------- the pieces ---------- */
let studio = null;
const sync = new LiveSync({
  root: ROOT, config: cfg, stateDir,
  log: say,
  emit: (type, data) => studio?.emit(type, data),
  people: () => studio?.peopleList() || [],
});
try { await sync.prepare(); } catch (e) { fail(e.message); }

const secrets = loadSecrets(stateDir, { passcode: arg('--passcode') });
const auth = makeAuth(secrets);
fs.writeFileSync(lockFile, JSON.stringify({ pid: process.pid, port }));

try {
  studio = await startStudio({ port, host: '0.0.0.0', live: { sync, auth }, log: say });
} catch (e) {
  fs.rmSync(lockFile, { force: true });
  fail(e.code === 'EADDRINUSE' ? `Port ${port} is already in use. Is the workspace already running in another window?` : String(e.stack || e));
}
fs.writeFileSync(lockFile, JSON.stringify({ pid: process.pid, port: studio.port })); // the port it really got (the VS Code add-on reads this)
// When a Claude session claims or releases a page, the page tracker moves along with it.
// The tracker file is written once the session's work has been merged, so the two never collide.
const trackerQueue = [];
sync.onClaim = (file, name) => trackerQueue.push(['claim', file, name]);
sync.onRelease = (file, name) => trackerQueue.push(['release', file, name]);
sync.onIntegrated = () => {
  for (const [event, file, name] of trackerQueue.splice(0)) {
    const what = studio.autoTracker(event, file, name);
    if (what) sync.note(name, what);
  }
};
sync.start();

/* ---------- addresses ---------- */
const lan = Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => `http://${i.address}:${studio.port}`);
say(`\n  The workspace is running.\n`);
say(`    You, on this computer:   http://localhost:${studio.port}`);
if (lan.length) say(`    People on the same Wi-Fi: ${lan.join('   ')}`);
say(`\n    Team passcode:  ${secrets.passcode}`);
say(`    Host key:       ${secrets.hostKey}   (only for you: approves changes outside the book's pages)`);
if (process.env.LIVE_TEST) say('LIVE_READY ' + JSON.stringify({ port: studio.port, passcode: secrets.passcode, hostKey: secrets.hostKey }));

/* ---------- public link (Cloudflare quick tunnel) ---------- */
let tunnel = null, stopping = false, tries = 0;
function findCloudflared() {
  const win = process.platform === 'win32';
  const list = [process.env.CLOUDFLARED, 'cloudflared'];
  if (win) list.push(
    path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'WinGet', 'Links', 'cloudflared.exe'),
    path.join(process.env['ProgramFiles(x86)'] || '', 'cloudflared', 'cloudflared.exe'),
    path.join(process.env.ProgramFiles || '', 'cloudflared', 'cloudflared.exe'));
  return list.filter(Boolean).find((c) => { try { return spawnSync(c, ['--version'], { windowsHide: true }).status === 0; } catch { return false; } });
}
function startTunnel(bin) {
  tunnel = spawn(bin, ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${studio.port}`], { windowsHide: true });
  const seen = (chunk) => {
    const m = String(chunk).match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
    if (m && sync.link !== m[0]) {
      sync.link = m[0]; tries = 0;
      studio.emit('team', {});
      say(`\n    LINK FOR YOUR TEAM:  ${m[0]}\n    (send them this link and the passcode; the link changes each time you start)\n`);
    }
  };
  tunnel.stdout.on('data', seen); tunnel.stderr.on('data', seen);
  tunnel.on('error', () => {});
  tunnel.on('close', () => {
    sync.link = null;
    if (stopping) return;
    if (++tries > 5) return say('  ! The public link keeps dropping. People on the same Wi-Fi can still use the address above.');
    say('  ! The public link dropped. Reconnecting…');
    setTimeout(() => !stopping && startTunnel(bin), 5000);
  });
}
if (has('--no-tunnel')) say('\n    (no public link: started with --no-tunnel)\n');
else {
  const bin = findCloudflared();
  if (bin) { say('\n    Getting a public link for your team…'); startTunnel(bin); }
  else {
    say('\n    No public link yet. To let teammates join from anywhere, install the free tunnel tool once:');
    say(process.platform === 'win32' ? '        winget install --id Cloudflare.cloudflared' : '        https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/');
    say('    then start the workspace again. Until then, only people on the same Wi-Fi can join.\n');
  }
}
say('  Leave this window open. Press Ctrl+C to stop the workspace.\n');

/* ---------- stop cleanly ---------- */
async function stop() {
  if (stopping) return;
  stopping = true;
  say('\n  Stopping: saving the last changes to GitHub…');
  try { tunnel?.kill(); } catch {}
  const guard = setTimeout(() => process.exit(0), 20000);
  try { await sync.stop(); await studio.close(); } catch {}
  clearTimeout(guard);
  fs.rmSync(lockFile, { force: true });
  say('  Stopped. Everything is saved.\n');
  process.exit(0);
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
process.on('SIGHUP', stop);
