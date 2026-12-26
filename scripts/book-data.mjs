// What the team and the AI sessions note about the book. It is kept in docs/, so it travels with the
// book on GitHub and every editor, Claude session and Codex run reads the same thing:
//
//   docs/comments/<id>.json   one comment per file, so two people never collide: a like, a prompt for an AI
//                             or a plan, tied to one element of a page (or to the whole page)
//   docs/photos.json          the photo library: its folders, and which photos are marked "might use"
//
// The editor's server (studio-server.mjs) and the command line (`npm run book`) both go through this file.
// It needs nothing installed: only Node.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { ROOT } from './lib.mjs';
import { allTabFiles, pagePath, isTabFile } from './tabs.mjs';

export const COMMENTS = path.join(ROOT, 'docs', 'comments');
export const PHOTOS = path.join(ROOT, 'docs', 'photos.json');
const PAGES = path.join(ROOT, 'src', 'pages');
const STYLES = path.join(ROOT, 'src', 'styles');

/** like: keep this as it is · prompt: an instruction for an AI · plan: a note or to-do for the team */
export const KINDS = ['like', 'prompt', 'plan'];
export const KIND_WORDS = { like: 'like', prompt: 'prompt', plan: 'plan' };

const clean = (s, max) => String(s ?? '').replace(/[\x00-\x08\x0b-\x1f]/g, '').trim().slice(0, max);
const flat = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const cleanName = (s) => String(s ?? '').replace(/[<>"\\\x00-\x1f]/g, '').trim().slice(0, 30);
const fail = (message) => Object.assign(new Error(message), { status: 400 });

/** A page's name without its number (p07-findings.html → findings): it stays the same when pages are reordered. */
export const pageKey = (file) => {
  const f = String(file || '');
  if (isTabFile(f)) { const [tab, name] = f.split('/'); return `${tab}/${name.replace(/^\d+-?/, '').replace(/\.html$/, '') || name}`; }   // a page in a tab (tabs.mjs)
  return f.replace(/^p?\d+-?/, '').replace(/\.html$/, '') || f;
};
const pageFiles = () => [...(fs.existsSync(PAGES) ? fs.readdirSync(PAGES).filter((f) => f.endsWith('.html')).sort() : []), ...allTabFiles()];
/** The file a comment's page is in now (pages are renumbered when they move). */
export const fileOf = (c, files = pageFiles()) => files.find((f) => pageKey(f) === c.page) || (files.includes(c.file) ? c.file : null);

/* =====================================================================
   Comments
   ===================================================================== */
const ID = /^c-[a-z0-9]{4,12}-[a-z0-9]{3,6}$/;
const newId = () => `c-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex').slice(0, 3)}`;
const commentPath = (id) => { if (!ID.test(String(id))) throw fail('unknown comment'); return path.join(COMMENTS, id + '.json'); };

function tidy(c) {
  const p = Array.isArray(c.path) && c.path.length <= 40 && c.path.every((i) => Number.isInteger(i) && i >= 0) ? c.path : [];
  return {
    id: String(c.id),
    kind: KINDS.includes(c.kind) ? c.kind : 'plan',
    text: clean(c.text, 1000),
    by: cleanName(c.by),
    at: typeof c.at === 'string' ? c.at : new Date().toISOString(),
    page: clean(c.page, 80) || pageKey(c.file),
    file: clean(c.file, 120),
    path: p,                                                         // child-element positions from the page's <section>; [] = the whole page
    tag: /^[a-z][a-z0-9]{0,11}$/.test(c.tag || '') ? c.tag : '',     // what the element was, so it is found again after the page changes
    quote: flat(c.quote).slice(0, 160),
    done: !!c.done,
    doneBy: c.done ? cleanName(c.doneBy) : '',
    doneAt: c.done && typeof c.doneAt === 'string' ? c.doneAt : '',
    reply: clean(c.reply, 600),
  };
}
/** Every comment, oldest first. `file` is where its page is now (null if that page was deleted). */
export function readComments() {
  if (!fs.existsSync(COMMENTS)) return [];
  const files = pageFiles(), out = [];
  for (const f of fs.readdirSync(COMMENTS)) {
    if (!f.endsWith('.json') || !ID.test(f.slice(0, -5))) continue;
    try {
      const c = tidy({ ...JSON.parse(fs.readFileSync(path.join(COMMENTS, f), 'utf8')), id: f.slice(0, -5) });
      out.push({ ...c, file: fileOf(c, files) });
    } catch { /* a half-written or hand-broken file: leave it alone */ }
  }
  return out.sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
}
function save(c) {
  fs.mkdirSync(COMMENTS, { recursive: true });
  fs.writeFileSync(commentPath(c.id), JSON.stringify(tidy(c), null, 2) + '\n');
  return tidy(c);
}
function load(id) {
  const f = commentPath(id);
  if (!fs.existsSync(f)) throw fail('That comment is gone: someone removed it.');
  return tidy({ ...JSON.parse(fs.readFileSync(f, 'utf8')), id });
}
/** { kind, text, by, file, path, tag, quote } → the saved comment. A like needs no text. */
export function addComment(c) {
  if (!KINDS.includes(c.kind)) throw fail('a comment is a like, a prompt or a plan');
  if (!pageFiles().includes(c.file)) throw fail('unknown page');
  if (c.kind !== 'like' && !clean(c.text, 1000)) throw fail(c.kind === 'prompt' ? 'Type what the AI should do.' : 'Type the note first.');
  return save({ ...c, id: newId(), at: new Date().toISOString(), page: pageKey(c.file), done: false });
}
/** Change the text, tick it off ({ done, doneBy, reply }) or untick it. */
export function updateComment(id, patch) {
  const c = load(id);
  if (patch.text !== undefined) { c.text = clean(patch.text, 1000); if (c.kind !== 'like' && !c.text) throw fail('A comment needs some text.'); }
  if (patch.kind !== undefined) { if (!KINDS.includes(patch.kind)) throw fail('a comment is a like, a prompt or a plan'); c.kind = patch.kind; }
  if (patch.reply !== undefined) c.reply = clean(patch.reply, 600);
  if (patch.done !== undefined) {
    c.done = !!patch.done;
    c.doneBy = c.done ? cleanName(patch.doneBy) : '';
    c.doneAt = c.done ? new Date().toISOString() : '';
  }
  // the element moved or its words changed: remember where it is now
  if (patch.path !== undefined) c.path = patch.path;
  if (patch.quote !== undefined) c.quote = patch.quote;
  if (patch.tag !== undefined) c.tag = patch.tag;
  return save(c);
}
export function removeComment(id) {
  const f = commentPath(id);
  fs.rmSync(f, { force: true });
}

/* =====================================================================
   Photo library
   ===================================================================== */
const cleanFolder = (s) => String(s ?? '').replace(/[<>"\\/\x00-\x1f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 24);
const isPhotoName = (s) => typeof s === 'string' && /^[\w][\w .()-]{0,120}\.(jpe?g|png|webp|heic|tiff?|svg)$/i.test(s);

/** { folders: [names], photos: { "file.jpg": { folder, maybe, ai, note } } }: only what was set is stored. */
export function readPhotoMeta() {
  let j = {};
  try { j = JSON.parse(fs.readFileSync(PHOTOS, 'utf8')); } catch {}
  const folders = [...new Set((Array.isArray(j.folders) ? j.folders : []).map(cleanFolder).filter(Boolean))];
  const photos = {};
  for (const [name, v] of Object.entries(j.photos && typeof j.photos === 'object' ? j.photos : {})) {
    if (!isPhotoName(name) || !v || typeof v !== 'object') continue;
    const row = {};
    const folder = cleanFolder(v.folder);
    if (folder && folders.includes(folder)) row.folder = folder;
    if (v.maybe) row.maybe = true;
    if (v.ai) row.ai = true;
    if (clean(v.note, 400)) row.note = clean(v.note, 400);
    if (Object.keys(row).length) photos[name] = row;
  }
  return { folders, photos };
}
/** One photo per line, in name order, so git merges two people's marks on different photos. */
export function writePhotoMeta(meta) {
  const names = Object.keys(meta.photos).filter((n) => Object.keys(meta.photos[n]).length).sort();
  const rows = names.map((n) => `    ${JSON.stringify(n)}: ${JSON.stringify(meta.photos[n])}`);
  const text = `{\n  "folders": ${JSON.stringify(meta.folders)},\n  "photos": {${rows.length ? '\n' + rows.join(',\n') + '\n  ' : ''}}\n}\n`;
  let old = null;
  try { old = fs.readFileSync(PHOTOS, 'utf8'); } catch {}
  if (old !== text) { fs.mkdirSync(path.dirname(PHOTOS), { recursive: true }); fs.writeFileSync(PHOTOS, text); }
  return readPhotoMeta();
}
/** Marks on one photo: { folder (a name, or '' for none), maybe, ai, note }. A folder that does not exist yet is made. */
export function setPhoto(raw, patch) {
  if (!isPhotoName(raw)) throw fail('unknown photo');
  const meta = readPhotoMeta(), row = { ...(meta.photos[raw] || {}) };
  if (patch.folder !== undefined) {
    const f = cleanFolder(patch.folder);
    if (f) { row.folder = f; if (!meta.folders.includes(f)) meta.folders.push(f); } else delete row.folder;
  }
  if (patch.maybe !== undefined) { if (patch.maybe) row.maybe = true; else delete row.maybe; }
  if (patch.ai !== undefined) { if (patch.ai) row.ai = true; else delete row.ai; }
  if (patch.note !== undefined) { const n = clean(patch.note, 400); if (n) row.note = n; else delete row.note; }
  meta.photos[raw] = row;
  return writePhotoMeta(meta);
}
export function addFolder(name) {
  const f = cleanFolder(name);
  if (!f) throw fail('Give the folder a name.');
  const meta = readPhotoMeta();
  if (meta.folders.some((x) => x.toLowerCase() === f.toLowerCase())) throw fail(`There is already a folder called ${f}.`);
  if (meta.folders.length >= 40) throw fail('That is a lot of folders: remove one first.');
  meta.folders.push(f);
  return writePhotoMeta(meta);
}
export function renameFolder(from, to) {
  const meta = readPhotoMeta(), t = cleanFolder(to);
  if (!meta.folders.includes(from)) throw fail('unknown folder');
  if (!t) throw fail('Give the folder a name.');
  if (t !== from && meta.folders.some((x) => x.toLowerCase() === t.toLowerCase())) throw fail(`There is already a folder called ${t}.`);
  meta.folders = meta.folders.map((f) => (f === from ? t : f));
  for (const row of Object.values(meta.photos)) if (row.folder === from) row.folder = t;
  return writePhotoMeta(meta);
}
/** Removes the folder; its photos stay in the library, in no folder. */
export function removeFolder(name) {
  const meta = readPhotoMeta();
  meta.folders = meta.folders.filter((f) => f !== name);
  for (const row of Object.values(meta.photos)) if (row.folder === name) delete row.folder;
  return writePhotoMeta(meta);
}

/** Which pages use each built image (assets/images/name.jpg → [page files]). The cover's stylesheet counts as the title page. */
export function photoUse() {
  const use = new Map();
  const note = (text, where) => {
    for (const m of text.matchAll(/assets\/images\/([\w .()-]+?\.(?:jpe?g|png|svg|webp))/gi)) {
      const k = 'assets/images/' + m[1];
      if (!use.has(k)) use.set(k, []);
      if (!use.get(k).includes(where)) use.get(k).push(where);
    }
  };
  for (const f of pageFiles()) note(fs.readFileSync(pagePath(f), 'utf8'), f);
  if (fs.existsSync(STYLES)) for (const f of fs.readdirSync(STYLES).filter((x) => x.endsWith('.css'))) note(fs.readFileSync(path.join(STYLES, f), 'utf8'), 'styles/' + f);
  return use;
}
export const isPlaceholder = (name) => /photo-placeholder/i.test(String(name));
