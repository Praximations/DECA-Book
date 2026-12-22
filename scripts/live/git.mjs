// Small git helpers shared by the live workspace (host side) and `npm run sync` (session side).
// Only Node built-ins, so `npm run sync` works before `npm install`.
import { execFile } from 'node:child_process';

/** Returns git(args, opts) for one working copy. Never prompts in the terminal. */
export function makeGit(cwd) {
  return (args, { input, allowFail = false, env, timeout = 120000 } = {}) => new Promise((resolve, reject) => {
    const child = execFile('git', args, {
      cwd, timeout, maxBuffer: 64 * 1024 * 1024, windowsHide: true,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', ...env },
    }, (err, stdout, stderr) => {
      const res = { code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, stdout: String(stdout), stderr: String(stderr) };
      if (err && !allowFail) {
        const e = new Error(`git ${args[0]} failed: ${(res.stderr || err.message).trim().split('\n').slice(-3).join(' ')}`);
        e.res = res;
        reject(e);
      } else resolve(res);
    });
    if (input !== undefined) child.stdin.end(input);
  });
}

/** Runs async jobs one at a time, in order. */
export function mutex() {
  let tail = Promise.resolve();
  return (fn) => {
    const run = tail.then(() => fn());
    tail = run.catch(() => {});
    return run;
  };
}

/** 'claude/*' -> RegExp. '*' matches anything, slashes included. */
export const globToRe = (glob) => new RegExp('^' + glob.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$');

/** src/pages/p07-findings.html -> p07-findings */
export const shortName = (file) => file.replace(/^src\/pages\//, '').replace(/\.html$/, '').replace(/^.*\//, '');
export const shortList = (files, max = 4) => {
  const names = [...new Set(files.map(shortName))];
  return names.slice(0, max).join(', ') + (names.length > max ? ` and ${names.length - max} more` : '');
};

export const STATUS_BRANCH = 'live-status';
export const IDENT = {
  GIT_AUTHOR_NAME: 'DECA Live Workspace', GIT_AUTHOR_EMAIL: 'live-workspace@users.noreply.github.com',
  GIT_COMMITTER_NAME: 'DECA Live Workspace', GIT_COMMITTER_EMAIL: 'live-workspace@users.noreply.github.com',
};
