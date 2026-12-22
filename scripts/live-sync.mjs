// `npm run sync`: how a Claude session (or anyone with their own copy of the repo) works in
// the shared live book. The live workspace merges what you send within seconds.
//
//   npm run sync -- pull              get everyone's latest changes (do this before editing)
//   npm run sync -- "what changed"    save your changes and send them to the live book
//   npm run sync -- claim p07 p08     tell everyone you are working on those pages
//   npm run sync -- release p07       give a page back
//   npm run sync -- status            who is online, who holds which page, what happened to your last send
//   npm run sync -- name "Maya's Claude"   the name others see for this copy (saved for next time)
//
// Your changes are merged, never pasted over someone else's. If the live book refuses a
// send, it says why and nothing is lost: your work stays on your branch.
// Only needs git and Node: no `npm install` required.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeGit, shortList, shortName, STATUS_BRANCH, IDENT } from './live/git.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'live.config.json'), 'utf8'));
const git = makeGit(ROOT);
const out = (s = '') => console.log(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); if (i === -1) return false; args.splice(i, 1); return true; };
const noWait = flag('--no-wait');
const WAIT_MS = +(process.env.LIVE_WAIT_MS || 60000);
const cmd = ['pull', 'claim', 'release', 'status', 'name'].includes(args[0]) ? args.shift() : 'send';

const text = async (a, o) => (await git(a, { allowFail: true, ...o })).stdout.trim();
const ok = async (a, o) => (await git(a, { allowFail: true, ...o })).code === 0;
const has = (ref) => ok(['rev-parse', '--verify', '-q', ref]);
const LIVE = `origin/${cfg.branch}`;

async function identityEnv() {
  // A copy with no git identity still needs one to commit
  return (await text(['config', 'user.name'])) ? {} : { ...IDENT, GIT_AUTHOR_NAME: os.userInfo().username, GIT_COMMITTER_NAME: os.userInfo().username };
}
async function myName(branch) { return (await text(['config', 'live.name'])) || process.env.LIVE_NAME || branch; }

/** The live branch itself belongs to the workspace: work on a branch of your own. */
async function ownBranch() {
  let branch = await text(['rev-parse', '--abbrev-ref', 'HEAD']);
  if (branch === 'HEAD') throw new Error('this copy is not on a branch (detached HEAD). Run: git checkout -b live/my-work');
  if (branch === cfg.branch) {
    if (fs.existsSync(path.join(ROOT, '.live', 'host.lock'))) {
      out('This folder is the live workspace itself: changes here are picked up automatically. Nothing to sync.');
      process.exit(0);
    }
    branch = `live/${os.userInfo().username.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'me'}`;
    await git(['checkout', '-B', branch]);
    out(`Working on your own branch "${branch}" (the live branch is filled in by the workspace).`);
  }
  return branch;
}

async function fetchAll() {
  let r;
  for (let i = 0; i < 4; i++) {
    r = await git(['fetch', 'origin', `+refs/heads/${cfg.branch}:refs/remotes/origin/${cfg.branch}`], { allowFail: true });
    if (r.code === 0 || /couldn't find remote ref/.test(r.stderr)) break;
    await sleep(2000 * 2 ** i);
  }
  await git(['fetch', 'origin', `+refs/heads/${STATUS_BRANCH}:refs/remotes/origin/${STATUS_BRANCH}`], { allowFail: true });
  return has(`refs/remotes/${LIVE}`);
}
async function readStatus() {
  const r = await git(['show', `origin/${STATUS_BRANCH}:status.json`], { allowFail: true });
  if (r.code !== 0) return null;
  try { return JSON.parse(r.stdout); } catch { return null; }
}
const isOnline = (s) => !!s && s.online && Date.now() - Date.parse(s.updated) < 4 * 60_000;

async function unresolved() { return (await text(['diff', '--name-only', '--diff-filter=U'])).split('\n').filter(Boolean); }

/** Brings everyone's merged changes into this copy. Returns false on a conflict. */
async function pull({ quiet = false } = {}) {
  if (!(await fetchAll())) { if (!quiet) out(`The live branch "${cfg.branch}" does not exist yet: the workspace has not been started for the first time.`); return true; }
  if (await ok(['merge-base', '--is-ancestor', LIVE, 'HEAD'])) { if (!quiet) out('Already up to date with the live book.'); return true; }
  const before = await text(['rev-parse', 'HEAD']);
  const r = await git(['merge', '--no-edit', LIVE], { allowFail: true, env: await identityEnv() });
  if (r.code !== 0) {
    const files = await unresolved();
    if (!files.length) throw new Error('could not merge the live book: ' + (r.stderr || r.stdout).trim());
    out(`✗ Your changes and newer changes in the live book touch the same lines in:\n   ${files.join('\n   ')}`);
    out('  Open each file, keep what should stay between the <<<<<<< and >>>>>>> markers, delete the markers,');
    out('  then run:  git add -A && git commit --no-edit   and sync again. Nothing has been sent or lost.');
    return false;
  }
  const changed = (await text(['diff', '--name-only', before, 'HEAD'])).split('\n').filter(Boolean);
  if (!quiet) out(`✓ Got the latest from the live book${changed.length ? `: ${shortList(changed, 6)}` : ''}.`);
  return true;
}

async function push(branch) {
  let r;
  for (let i = 0; i < 4; i++) {
    r = await git(['push', '-u', 'origin', `HEAD:refs/heads/${branch}`], { allowFail: true });
    if (r.code === 0) return;
    if (/rejected|denied|403|401|protected/i.test(r.stderr)) break;
    await sleep(2000 * 2 ** i);
  }
  throw new Error('could not send to GitHub: ' + r.stderr.trim().split('\n').slice(-2).join(' '));
}

/** Waits for the workspace's verdict on what was just pushed. */
async function verdict(branch, { claims = false } = {}) {
  const head = await text(['rev-parse', 'HEAD']);
  const until = Date.now() + WAIT_MS;
  let status = null;
  while (Date.now() < until) {
    await fetchAll();
    status = await readStatus();
    const mine = status?.branches?.[branch];
    if (!claims && await ok(['merge-base', '--is-ancestor', head, LIVE])) {
      await git(['merge', '--ff-only', LIVE], { allowFail: true });
      out('✓ Live: your changes are in the shared book and on everyone\'s screen.');
      return 0;
    }
    if (mine && mine.sha === head) {
      if (mine.state === 'rejected' || mine.state === 'held') { out(`✗ ${mine.state === 'held' ? 'Waiting for the host' : 'Not merged'}: this ${mine.reason}`); return 2; }
      if (mine.state === 'noop' || mine.state === 'merged') {
        const refused = mine.claimsRefused || [];
        for (const c of refused) out(`✗ ${shortName(c.path)} is already being worked on by ${c.by} (until ${new Date(c.until).toLocaleTimeString()}).`);
        if (claims && !refused.length) out('✓ Done. The team can see it.');
        return refused.length ? 2 : 0;
      }
    }
    if (status && !isOnline(status)) break;
    await sleep(3000);
  }
  if (!isOnline(status)) out('• Sent to GitHub. The live workspace is offline right now, so it will merge this as soon as the host starts it again.');
  else out('• Sent to GitHub. The live workspace has not answered yet; run "npm run sync -- status" in a moment.');
  return 0;
}

function resolvePages(list) {
  const pages = fs.readdirSync(path.join(ROOT, 'src/pages'));
  return list.map((a) => {
    if (fs.existsSync(path.join(ROOT, a))) return a.replace(/\\/g, '/');
    const hit = pages.find((f) => f.startsWith(a.replace(/\.html$/, '') + '-') || f === a || f.replace(/\.html$/, '') === a);
    if (!hit) throw new Error(`no page matches "${a}". Use a page number like p07, or a file path.`);
    return `src/pages/${hit}`;
  });
}

async function main() {
  if (cmd === 'name') {
    if (!args[0]) return out(`Name others see: ${await myName(await text(['rev-parse', '--abbrev-ref', 'HEAD']))}`);
    await git(['config', 'live.name', args.join(' ')]);
    return out(`Others will see this copy as "${args.join(' ')}".`);
  }
  if (cmd === 'status') {
    await fetchAll();
    const s = await readStatus();
    if (!s) return out('The live workspace has not been started yet (no status on GitHub).');
    out(`Live workspace: ${isOnline(s) ? 'ONLINE' : 'offline'} (last seen ${new Date(s.updated).toLocaleString()})${s.link ? `\nLink: ${s.link}` : ''}`);
    out(`People online: ${s.people?.length ? s.people.map((p) => `${p.name}${p.page ? ` (${shortName('src/pages/' + p.page)})` : ''}`).join(', ') : 'nobody'}`);
    out(s.claims?.length ? 'Pages being worked on:\n' + s.claims.map((c) => `  ${shortName(c.path)}: ${c.name} until ${new Date(c.until).toLocaleTimeString()}`).join('\n') : 'No pages are claimed.');
    const branch = await text(['rev-parse', '--abbrev-ref', 'HEAD']);
    const mine = s.branches?.[branch];
    if (mine) out(`Your last send (${branch}): ${mine.state}${mine.reason ? ': ' + mine.reason : ''}`);
    return;
  }

  if ((await unresolved()).length) { out('✗ This copy has an unfinished merge. Fix the files with <<<<<<< markers, then run: git add -A && git commit --no-edit'); process.exit(3); }
  const branch = await ownBranch();
  const name = await myName(branch);
  const env = await identityEnv();

  if (cmd === 'pull') { process.exit((await pull()) ? 0 : 3); }

  if (cmd === 'claim' || cmd === 'release') {
    if (!args.length) throw new Error(`say which pages, for example: npm run sync -- ${cmd} p07 p08`);
    const paths = resolvePages(args);
    await pull({ quiet: true });
    const trailer = cmd === 'claim' ? 'Live-Claim' : 'Live-Release';
    await git(['commit', '--allow-empty', '-q', '-m', `${cmd === 'claim' ? 'Working on' : 'Finished with'} ${shortList(paths, 8)}\n\n${trailer}: ${paths.join(', ')}\nLive-Name: ${name}`], { env });
    await push(branch);
    out(`${cmd === 'claim' ? 'Claiming' : 'Releasing'} ${shortList(paths, 8)}…`);
    process.exit(noWait ? 0 : await verdict(branch, { claims: true }));
  }

  // send: save everything, merge the latest, push, wait for the workspace
  const dirty = (await text(['status', '--porcelain', '-z'])).split('\0').filter(Boolean).map((l) => l.slice(3));
  if (dirty.length) {
    await git(['add', '-A']);
    const message = args.join(' ').trim() || `Update ${shortList(dirty)}`;
    await git(['commit', '-q', '-m', `${message}\n\nLive-Name: ${name}`], { env });
  }
  if (!(await pull({ quiet: true }))) process.exit(3);
  const liveExists = await has(`refs/remotes/${LIVE}`);
  if (liveExists && await ok(['merge-base', '--is-ancestor', 'HEAD', LIVE])) return out('Nothing new to send: the live book already has everything in this copy.');
  await push(branch);
  if (!liveExists) return out(`• Sent to GitHub on "${branch}". The live workspace has never been started, so nothing is merged yet.`);
  process.exit(noWait ? 0 : await verdict(branch));
}

main().catch((e) => { console.error('✗ ' + e.message); process.exit(1); });
