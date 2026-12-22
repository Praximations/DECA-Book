// The live workspace's link to GitHub. Runs on the host computer, inside the one shared
// working copy.
//
//  • Saves: every change in the working copy is committed and pushed to the live branch
//    a few seconds after it happens, labelled with who made it.
//  • Claude sessions and local clones can't write into this folder, so they push to their
//    own branch (claude/…, live/…). This engine merges each push into the live branch:
//    merge or refuse, never overwrite. A push is refused when
//      - it edits the same lines as a newer change            (conflict)
//      - it touches a page another session has claimed        (claimed)
//      - it changes anything outside the book's content       (held for the host to approve)
//  • A small `live-status` branch tells sessions what happened to their push, who holds
//    which page, and whether the workspace is online.
import fs from 'node:fs';
import path from 'node:path';
import { makeGit, mutex, globToRe, shortList, shortName, STATUS_BRANCH, IDENT } from './git.mjs';

const HEARTBEAT_MS = 90_000;
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'someone';

export class LiveSync {
  constructor({ root, config, stateDir, emit = () => {}, log = console.log, people = () => [] }) {
    this.root = root;
    this.cfg = config;
    this.git = makeGit(root);
    this.lock = mutex();
    this.emit = emit;
    this.log = log;
    this.people = people;
    this.stateFile = path.join(stateDir, 'state.json');
    this.state = { processed: {}, claims: [], seenOps: [], approved: [] };
    try { Object.assign(this.state, JSON.parse(fs.readFileSync(this.stateFile, 'utf8'))); } catch {}
    this.inbox = config.inbox.map(globToRe);
    this.auto = config.autoMerge.map(globToRe);
    this.pending = [];        // who did what since the last commit
    this.activity = [];       // recent events, newest last
    this.github = { ok: true, msg: 'connected' };
    this.link = null;
    this.dirtyAt = 0;
    this.lastCycle = 0;
    this.lastPublish = 0;
    this.lastStatus = '';
    this.lastUrgent = '';
    this.running = false;
    this.online = true;
  }

  save() { fs.mkdirSync(path.dirname(this.stateFile), { recursive: true }); fs.writeFileSync(this.stateFile, JSON.stringify(this.state, null, 1)); }
  act(kind, who, text, extra = {}) {
    const item = { at: new Date().toISOString(), kind, who, text, ...extra };
    this.activity.push(item);
    if (this.activity.length > 60) this.activity.shift();
    this.emit('activity', item);
    return item;
  }
  setGithub(ok, msg) {
    if (this.github.ok !== ok || this.github.msg !== msg) { this.github = { ok, msg }; this.emit('github', this.github); }
  }

  /* ---------- claims ---------- */
  activeClaims() {
    const now = Date.now();
    const live = this.state.claims.filter((c) => c.until > now);
    if (live.length !== this.state.claims.length) {
      const gone = this.state.claims.filter((c) => c.until <= now).map((c) => c.path);
      this.state.claims = live;
      for (const p of Object.values(this.state.processed)) if (p.state === 'rejected' && p.kind === 'claimed' && p.files?.some((f) => gone.includes(f))) p.state = 'retry';
      this.save();
    }
    return live;
  }
  claimOf(file) { return this.activeClaims().find((c) => c.path === file); }
  claim(file, holder, name) {
    const cur = this.claimOf(file);
    if (cur && cur.holder !== holder) return { ok: false, by: cur.name, until: cur.until };
    const until = Date.now() + this.cfg.claimMinutes * 60_000;
    if (cur) Object.assign(cur, { until, name });
    else { this.state.claims.push({ path: file, holder, name, until }); this.onClaim?.(file, name); }
    return { ok: true };
  }
  release(file, holder) {
    const had = this.state.claims.find((c) => c.path === file && c.holder === holder);
    if (had) this.onRelease?.(file, had.name);
    this.state.claims = this.state.claims.filter((c) => !(c.path === file && c.holder === holder));
    // Anything that was refused only because of this claim gets another go
    for (const p of Object.values(this.state.processed)) if (p.state === 'rejected' && p.kind === 'claimed' && p.files?.includes(file)) p.state = 'retry';
  }

  /* ---------- startup ---------- */
  async has(ref) { return (await this.git(['rev-parse', '--verify', '-q', ref], { allowFail: true })).code === 0; }
  async isAncestor(a, b) { return (await this.git(['merge-base', '--is-ancestor', a, b], { allowFail: true })).code === 0; }

  /** Puts the working copy on the live branch, creating that branch on GitHub the first time. */
  async prepare() {
    const b = this.cfg.branch;
    const cur = (await this.git(['rev-parse', '--abbrev-ref', 'HEAD'])).stdout.trim();
    const dirty = (await this.git(['status', '--porcelain'])).stdout.trim() !== '';
    const remote = await this.has(`refs/remotes/origin/${b}`);
    if (cur !== b) {
      // The first start ever: the live book on GitHub has no live workspace yet, and this folder's branch has it.
      // That branch becomes the live book (GitHub's copy is only moved forward, never rewritten).
      const firstStart = remote && !(await this.has(`origin/${b}:scripts/live.mjs`));
      const ahead = remote && (await this.isAncestor(`origin/${b}`, 'HEAD'));
      if (firstStart && !ahead && !(await this.isAncestor('HEAD', `origin/${b}`))) {
        throw new Error(`This folder (branch "${cur}") and the live book on GitHub ("${b}") have both changed and need merging first. Ask a Claude session to merge "${b}" into "${cur}", then start again.`);
      }
      const adopt = firstStart && ahead;
      if (adopt) this.log(`  First start: the live book on GitHub ("${b}") is brought up to date with this folder's version.`);
      // Unsaved changes in the folder come along to the live branch (they are saved on the first cycle)
      const target = remote && !adopt ? ['checkout', '-B', b, `origin/${b}`] : ['checkout', '-B', b];
      if ((await this.git(target, { allowFail: true })).code !== 0) {
        if (!dirty) throw new Error(`Could not switch this folder to the live branch "${b}".`);
        await this.git(['stash', '--include-untracked'], { env: IDENT });
        await this.git(target);
        if ((await this.git(['stash', 'pop'], { allowFail: true })).code !== 0) {
          throw new Error(`This folder has unsaved changes from the branch "${cur}" that clash with the live book. They are kept safe in "git stash"; sort them out, then start again.`);
        }
      }
    } else if (remote && !dirty) {
      await this.git(['merge', '--ff-only', `origin/${b}`], { allowFail: true });
    }
    if (!remote) {
      await this.git(['push', '-u', 'origin', `${b}:refs/heads/${b}`], { timeout: 180000 });
      this.log(`  Created the live branch "${b}" on GitHub.`);
    }
    await this.git(['branch', `--set-upstream-to=origin/${b}`, b], { allowFail: true });
    return { created: !remote };
  }

  /* ---------- the loop ---------- */
  note(who, what) { this.pending.push({ who, what }); this.kick(); }
  kick() { this.dirtyAt = Date.now(); }
  start() {
    this.timer = setInterval(() => {
      const now = Date.now();
      const saveDue = this.dirtyAt && now - this.dirtyAt >= this.cfg.commitDelaySeconds * 1000;
      const every = this.people().length ? this.cfg.fetchSeconds : Math.max(this.cfg.fetchSeconds, this.cfg.idleFetchSeconds || 30);
      const fetchDue = now - this.lastCycle >= every * 1000;
      if (saveDue || fetchDue) this.cycle();
    }, 500);
  }
  async stop() {
    clearInterval(this.timer);
    while (this.running) await new Promise((r) => setTimeout(r, 100));
    this.online = false;
    await this.cycle({ final: true });
  }

  async cycle({ final = false } = {}) {
    if (this.running) return;
    this.running = true;
    this.dirtyAt = 0;
    try {
      await this.lock(() => this.commitLocal());
      const fetched = await this.fetch();
      if (fetched && !final) await this.lock(() => this.integrate());
      await this.pushIfAhead();
      await this.publishStatus(final);
    } catch (e) {
      this.log('  sync problem: ' + e.message);
    } finally {
      this.running = false;
      this.lastCycle = Date.now();
    }
  }

  /** Commits whatever changed in the folder (Studio edits, the host's own edits). */
  async commitLocal() {
    const out = (await this.git(['status', '--porcelain', '-z'])).stdout;
    if (!out) { this.pending = []; return false; }
    const files = [];
    const parts = out.split('\0').filter(Boolean);
    for (let i = 0; i < parts.length; i++) { files.push(parts[i].slice(3)); if (/^[RC]/.test(parts[i])) i++; } // a rename lists its old name next
    await this.git(['add', '-A']);
    const notes = this.pending; this.pending = [];
    const who = [...new Set(notes.map((n) => n.who))];
    const what = [...new Set(notes.map((n) => n.what))];
    const author = who.length === 1 ? who[0] : who.length ? 'Several people' : 'Host';
    const message = what.length
      ? `Live: ${what.slice(0, 4).join('; ')}${what.length > 4 ? `; and ${what.length - 4} more` : ''}${who.length > 1 ? `\n\nBy: ${who.join(', ')}` : ''}`
      : `Live: edited ${shortList(files)} on the host computer`;
    const r = await this.git(['commit', '-q', '-m', message, '--author', `${author} <${slug(author)}@users.noreply.github.com>`], { env: IDENT, allowFail: true });
    if (r.code !== 0) { if (!/nothing to commit/.test(r.stdout + r.stderr)) this.log('  commit problem: ' + r.stderr.trim()); return false; }
    if (!notes.length) this.act('save', 'Host', `edited ${shortList(files)} on the host computer`, { files });
    return true;
  }

  async fetch() {
    const r = await this.git(['fetch', 'origin', '--prune', '+refs/heads/*:refs/remotes/origin/*'], { allowFail: true, timeout: 60000 });
    if (r.code !== 0) { this.setGithub(false, 'GitHub is unreachable: changes are kept here and will upload when it is back'); return false; }
    return true;
  }

  async integrate() {
    const b = this.cfg.branch;
    // Someone pushed straight to the live branch (another computer): bring it in.
    if (await this.has(`refs/remotes/origin/${b}`) && !(await this.isAncestor(`origin/${b}`, 'HEAD'))) {
      const r = await this.git(['merge', '--no-edit', `origin/${b}`], { env: IDENT, allowFail: true });
      if (r.code !== 0) {
        const files = (await this.git(['diff', '--name-only', '--diff-filter=U'])).stdout.trim().split('\n').filter(Boolean);
        await this.git(['merge', '--abort'], { allowFail: true });
        this.act('problem', 'GitHub', `a direct change to "${b}" on GitHub conflicts with this workspace in ${shortList(files)}; the host needs to sort it out with git`, { files });
      } else this.act('merge', 'GitHub', `picked up changes pushed straight to "${b}"`);
    }
    const refs = (await this.git(['for-each-ref', '--format=%(refname:short)%09%(objectname)', 'refs/remotes/origin'])).stdout.trim().split('\n').filter(Boolean);
    let changed = false;
    for (const line of refs) {
      const [ref, sha] = line.split('\t');
      const name = ref.replace(/^origin\//, '');
      if (name === b || name === STATUS_BRANCH || name === 'HEAD' || !this.inbox.some((re) => re.test(name))) continue;
      const prev = this.state.processed[name];
      if (prev && prev.sha === sha && prev.state !== 'retry') continue;
      try { changed = (await this.processBranch(name, sha, prev)) || changed; }
      catch (e) { await this.git(['merge', '--abort'], { allowFail: true }); this.log(`  could not process ${name}: ${e.message}`); }
    }
    // Forget branches that were deleted on GitHub
    const alive = new Set(refs.map((l) => l.split('\t')[0].replace(/^origin\//, '')));
    for (const name of Object.keys(this.state.processed)) if (!alive.has(name)) delete this.state.processed[name];
    try { this.onIntegrated?.(); } catch (e) { this.log('  tracker problem: ' + e.message); }
    this.save();
    return changed;
  }

  record(name, sha, state, extra = {}) {
    this.state.processed[name] = { sha, state, at: new Date().toISOString(), ...extra };
    this.emit('team', {});
  }

  /** One pushed branch: read its claim requests, then merge it, hold it or refuse it. */
  async processBranch(name, sha, prev) {
    let display = prev?.name || name;
    if (await this.isAncestor(sha, 'HEAD')) { this.record(name, sha, 'merged', { name: display, files: prev?.files || [] }); return false; }

    // Claim / release requests ride in commit messages, so sessions need nothing but git
    const log = (await this.git(['log', '--reverse', '--format=%H%x1f%B%x1e', `HEAD..${sha}`])).stdout;
    const commits = log.split('\x1e').map((s) => s.trim()).filter(Boolean).map((s) => { const [h, body] = s.split('\x1f'); return { sha: h, body: body || '' }; });
    const refused = [];
    for (const c of commits) {
      const nameLine = c.body.match(/^Live-Name:\s*(.+)$/m);
      if (nameLine) display = nameLine[1].trim().slice(0, 60);
      if (this.state.seenOps.includes(c.sha)) continue;
      this.state.seenOps.push(c.sha);
      const list = (re) => [...c.body.matchAll(re)].flatMap((m) => m[1].split(/[,\s]+/)).map((s) => s.trim()).filter(Boolean);
      for (const f of list(/^Live-Release:\s*(.+)$/gm)) { this.release(f, name); this.act('claim', display, `released ${shortName(f)}`); }
      for (const f of list(/^Live-Claim:\s*(.+)$/gm)) {
        const r = this.claim(f, name, display);
        if (r.ok) this.act('claim', display, `is working on ${shortName(f)}`);
        else refused.push({ path: f, by: r.by, until: new Date(r.until).toISOString() });
      }
    }
    if (this.state.seenOps.length > 800) this.state.seenOps = this.state.seenOps.slice(-500);

    const base = (await this.git(['merge-base', 'HEAD', sha])).stdout.trim();
    const files = (await this.git(['diff', '--name-only', base, sha])).stdout.trim().split('\n').filter(Boolean);
    const subject = (commits[commits.length - 1]?.body || '').split('\n')[0].slice(0, 90);
    const meta = { name: display, files, subject, claimsRefused: refused };
    if (!files.length) { this.record(name, sha, 'noop', meta); return false; }

    const refuse = (kind, reason, extra = {}) => {
      this.record(name, sha, kind === 'held' ? 'held' : 'rejected', { ...meta, kind, reason, subject, ...extra });
      this.act(kind === 'held' ? 'held' : 'refused', display, reason, { files });
      return false;
    };
    const taken = files.map((f) => this.claimOf(f)).filter((c) => c && c.holder !== name);
    if (taken.length) {
      return refuse('claimed', `${shortList(taken.map((c) => c.path))} is being worked on by ${[...new Set(taken.map((c) => c.name))].join(' and ')}. Nothing was changed. Wait for them to finish, or pick another page.`);
    }
    const outside = files.filter((f) => !this.auto.some((re) => re.test(f)));
    if (outside.length && !this.state.approved.includes(sha)) {
      return refuse('held', `changes ${shortList(outside)}, which is outside the book's content (${this.cfg.autoMerge.join(', ')}). It is waiting for the host to approve it in the Team tab.`, { outside });
    }
    const r = await this.git(['merge', '--no-edit', '-m', `Merge ${display}: ${subject || 'changes'}`, sha], { env: IDENT, allowFail: true });
    if (r.code !== 0) {
      const conflicted = (await this.git(['diff', '--name-only', '--diff-filter=U'])).stdout.trim().split('\n').filter(Boolean);
      await this.git(['merge', '--abort'], { allowFail: true });
      return refuse('conflict', `edits the same lines as a newer change in ${shortList(conflicted.length ? conflicted : files)}. Nothing was overwritten. Run "npm run sync -- pull", redo the change on top of the newer version, then sync again.`, { conflicted });
    }
    for (const f of files) if (this.claimOf(f)?.holder === name) this.claim(f, name, display); // keep the claim fresh
    this.record(name, sha, 'merged', meta);
    this.act('merge', display, `${subject || 'changed'} (${shortList(files)})`, { files });
    return true;
  }

  async pushIfAhead() {
    const b = this.cfg.branch;
    const remote = await this.has(`refs/remotes/origin/${b}`);
    const ahead = remote ? +(await this.git(['rev-list', '--count', `origin/${b}..HEAD`])).stdout.trim() : 1;
    if (!ahead) { if (this.github.ok === false && this.github.msg.startsWith('GitHub refused')) this.setGithub(true, 'connected'); return; }
    const r = await this.git(['push', 'origin', `HEAD:refs/heads/${b}`], { allowFail: true, timeout: 120000 });
    if (r.code === 0) { this.setGithub(true, 'connected'); await this.git(['update-ref', `refs/remotes/origin/${b}`, 'HEAD'], { allowFail: true }); }
    else if (/rejected|non-fast-forward|fetch first/.test(r.stderr)) this.kick(); // the next cycle merges what arrived first
    else this.setGithub(false, /Authentication|denied|403|401|could not read/i.test(r.stderr)
      ? 'GitHub refused the upload: sign in to GitHub on this computer (run "git push" once in this folder)'
      : 'GitHub is unreachable: changes are kept here and will upload when it is back');
  }

  /* ---------- what sessions and the Team tab read ---------- */
  status(final = false) {
    const iso = (ms) => new Date(ms).toISOString();
    return {
      v: 1, online: this.online && !final, link: this.link, branch: this.cfg.branch,
      people: this.people().map((p) => ({ name: p.name, page: p.page })),
      claims: this.activeClaims().map((c) => ({ path: c.path, holder: c.holder, name: c.name, until: iso(c.until) })),
      branches: this.state.processed,
      activity: this.activity.slice(-15),
    };
  }
  team() {
    const held = Object.entries(this.state.processed).filter(([, v]) => v.state === 'held' || v.state === 'rejected').map(([branch, v]) => ({ branch, ...v }));
    const claims = this.activeClaims();
    const week = Date.now() - 7 * 86400_000;
    const sessions = Object.entries(this.state.processed)
      .filter(([, v]) => Date.parse(v.at) > week)
      .map(([branch, v]) => ({ branch, name: v.name || branch, state: v.state, reason: v.reason, subject: v.subject, at: v.at, files: v.files || [], working: claims.filter((c) => c.holder === branch).map((c) => c.path) }))
      .sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, 12);
    return { ...this.status(), held, sessions, github: this.github, activity: this.activity.slice(-40) };
  }

  /** Writes status.json to the `live-status` branch without touching the working copy. */
  async publishStatus(final = false) {
    const body = this.status(final);
    const now = Date.now();
    // Verdicts, claims and the link go out at once; who-is-where and the activity list are batched
    const urgent = JSON.stringify([body.online, body.link, body.claims, body.branches]);
    const key = JSON.stringify(body);
    const age = now - this.lastPublish;
    if (!final && urgent === this.lastUrgent && (key === this.lastStatus ? age < HEARTBEAT_MS : age < 30_000)) return;
    const head = (await this.git(['rev-parse', 'HEAD'])).stdout.trim();
    const json = JSON.stringify({ ...body, head, updated: new Date(now).toISOString() }, null, 1) + '\n';
    try {
      const blob = (await this.git(['hash-object', '-w', '--stdin'], { input: json })).stdout.trim();
      const tree = (await this.git(['mktree'], { input: `100644 blob ${blob}\tstatus.json\n` })).stdout.trim();
      const commit = (await this.git(['commit-tree', tree, '-m', 'Live workspace status'], { env: IDENT })).stdout.trim();
      const r = await this.git(['push', '-f', 'origin', `${commit}:refs/heads/${STATUS_BRANCH}`], { allowFail: true, timeout: 60000 });
      if (r.code === 0) { this.lastStatus = key; this.lastUrgent = urgent; this.lastPublish = now; }
    } catch (e) { this.log('  status problem: ' + e.message); }
  }

  /* ---------- host and team actions ---------- */
  approve(branch) {
    const p = this.state.processed[branch];
    if (!p || p.state !== 'held') throw new Error('nothing is waiting for approval on that branch');
    this.state.approved.push(p.sha);
    if (this.state.approved.length > 200) this.state.approved.shift();
    p.state = 'retry';
    this.save();
    this.lastCycle = 0;
  }
  async history(file) {
    const out = (await this.git(['log', '-n', '25', '--format=%H%x1f%an%x1f%aI%x1f%s', '--', file])).stdout.trim();
    return out ? out.split('\n').map((l) => { const [sha, who, at, subject] = l.split('\x1f'); return { sha, who, at, subject }; }) : [];
  }
  async restore(file, sha, who) {
    if (!/^[0-9a-f]{7,40}$/.test(sha)) throw new Error('bad version id');
    return this.lock(async () => {
      await this.commitLocal();
      await this.git(['checkout', sha, '--', file]);
      this.pending.push({ who, what: `restored ${shortName(file)} to an earlier version` });
      const done = await this.commitLocal();
      this.act('restore', who, done ? `restored ${shortName(file)} to an earlier version` : `${shortName(file)} already matches that version`, { files: [file] });
      this.kick();
      return done;
    });
  }
}
