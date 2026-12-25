// `npm run book -- <command>`: the book as an AI agent (Codex, Claude Code, any other) needs to see it.
//
//   map                     every page at a glance: section, status, words, headings, blanks, photos, charts, comments
//   page <page>             one page as a tree of elements: path, source line, classes, text
//   todo                    the prompts people left for an AI, then the team's plans, then what to leave alone
//   comment / done / reopen leave a like, a prompt or a plan on an element; tick one off; open it again
//   photos                  the photo library: size, folder, where each photo is used
//   briefs                  one brief for every picture the book still needs (shape, size, house style)
//   place                   put an image file into the library and, if asked, into a spot on a page
//   mark                    mark a photo in the library: made by an AI, might use, its folder
//   blocks                  the building blocks a page may use, with their HTML
//
// Add --json to a listing for machine output. Pages are named p07, 7, findings or p07-findings.html.
// It reads the same sources as the editor (src/pages/*.html, docs/comments/, docs/photos.json through
// book-data.mjs) and addresses elements the same way: the child-element positions from the page's <section>.
// Nothing here talks to the network, and only `comment`, `done`, `reopen`, `place` and `mark` write anything.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { ROOT, config } from './lib.mjs';
import { fillPage, pageFiles, SRC } from './build.mjs';
import * as notes from './book-data.mjs';
import { listTabs, pagePath, isTabFile, tabPageName } from './tabs.mjs';

const PAGES = path.join(SRC, 'pages');
const CHARTS = path.join(SRC, 'charts');
const RAW = path.join(SRC, 'assets', 'images', 'raw');
const OPT = path.join(SRC, 'assets', 'images', 'optimized');
const TRACKER = path.join(ROOT, 'docs', 'page-tracker.json');
const STYLE = path.join(ROOT, 'docs', 'image-style.md');
const RUN = 'npm run book --';

class Stop extends Error {}
const stop = (message) => { throw new Stop(message); };
const out = (s = '') => process.stdout.write(s + '\n');
// piped into `head` (or anything that stops reading early): end quietly
process.stdout.on('error', (e) => { if (e.code === 'EPIPE') process.exit(0); else throw e; });

/* =====================================================================
   Small helpers
   ===================================================================== */
const flat = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const short = (s, n = 90) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const pad = (s, n) => String(s).padEnd(n);
const rel = (file) => (file.includes('/') ? `src/tabs/${file}` : `src/pages/${file}`);   // a page of a tab is "<tab>/01-name.html" (tabs.mjs)
const pathText = (p) => (p.length ? p.join('.') : 'page');
const samePath = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day = (iso) => { const d = new Date(iso); return isNaN(d) ? '' : `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };

function parseArgs(argv) {
  const takesValue = new Set(['by', 'alt', 'folder', 'note']);   // the others are switches
  const flags = {}, rest = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { rest.push(a); continue; }
    const eq = a.indexOf('=');
    const k = eq === -1 ? a.slice(2) : a.slice(2, eq);
    if (eq !== -1) flags[k] = a.slice(eq + 1);
    else if (takesValue.has(k)) flags[k] = argv[++i] ?? '';
    else flags[k] = true;
  }
  return { flags, rest };
}

/** Who a comment is from: the name `npm run sync` uses for this session, so the tracker and the comments agree. */
function myName(flags) {
  if (typeof flags.by === 'string' && flags.by.trim()) return flags.by.trim();
  const git = (args) => { try { return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }).trim(); } catch { return ''; } };
  return git(['config', 'live.name']) || process.env.LIVE_NAME || git(['rev-parse', '--abbrev-ref', 'HEAD']).replace(/^HEAD$/, '') || 'AI';
}

/* =====================================================================
   Reading a page the way the editor does
   ===================================================================== */
let parse5 = null;
async function needParser() {
  if (parse5) return;
  try { parse5 = await import('parse5'); }
  catch { stop('The tools are not installed yet. Run `npm install` once in the project folder, then try again.'); }
}
let cfgCache = null;
const cfg = () => (cfgCache ||= config());

/** Position in the filled page -> position in the source file (null inside a {{placeholder}}): as in studio-server.mjs. */
function toSrc(map, off) {
  let delta = 0;
  for (const r of map) {
    if (off <= r.outStart) return off + delta;
    if (off < r.outEnd) return null;
    delta = r.srcEnd - r.outEnd;
  }
  return off + delta;
}
/** The same, but something that comes out of a {{placeholder}} (an icon) is where its placeholder is written. */
function srcNear(map, off) {
  const s = toSrc(map, off);
  if (s !== null) return s;
  const r = map.find((m) => off >= m.outStart && off < m.outEnd);
  return r ? r.srcStart : null;
}
const lineOf = (text, off) => text.slice(0, off).split('\n').length;
const indentAt = (src, off) => src.slice(src.lastIndexOf('\n', off - 1) + 1).match(/^[ \t]*/)[0];
const dedent = (text, ind) => text.split('\n').map((l, i) => (i && l.startsWith(ind) ? l.slice(ind.length) : l)).join('\n');
const elementsOf = (node) => (node.childNodes || []).filter((n) => n.tagName);
const attr = (node, name) => node.attrs?.find((a) => a.name === name)?.value ?? null;
const classesOf = (node) => (attr(node, 'class') || '').split(/\s+/).filter(Boolean);
/** The element's words, as the browser's textContent gives them. */
const textOf = (node) => (node.tagName === 'svg' ? '' : (node.childNodes || []).map((c) => (c.nodeName === '#text' ? c.value : c.tagName ? textOf(c) : '')).join(''));
/** The same for reading: a line break inside a text becomes a space. */
const readText = (node) => (node.tagName === 'svg' ? '' : (node.childNodes || []).map((c) => (c.nodeName === '#text' ? c.value : c.tagName === 'br' ? ' ' : c.tagName ? readText(c) : '')).join(''));
/** The same, with a gap between elements, for counting words. */
const spacedText = (node) => (node.tagName === 'svg' ? '' : (node.childNodes || []).map((c) => (c.nodeName === '#text' ? c.value : c.tagName ? ' ' + spacedText(c) + ' ' : '')).join(''));
const INLINE = new Set(['span', 'b', 'strong', 'em', 'i', 'a', 'br', 'sup', 'sub', 'small', 'u', 'mark', 'code', 's', 'abbr', 'cite', 'q']);
const hasOwnText = (node) => (node.childNodes || []).some((c) => c.nodeName === '#text' && c.value.trim());

function readPage(file) {
  const src = fs.readFileSync(pagePath(file), 'utf8');
  const { html, map } = fillPage(src, cfg());
  const frag = parse5.parseFragment(html, { sourceCodeLocationInfo: true });
  const root = elementsOf(frag)[0];
  if (!root) stop(`${rel(file)} has no <section>: it cannot be read as a page.`);
  const els = [];
  const walk = (node, p, depth, hidden) => {
    elementsOf(node).forEach((c, i) => {
      const loc = c.sourceCodeLocation;
      const s = loc ? srcNear(map, loc.startOffset) : null;
      const own = hasOwnText(c);
      const kids = elementsOf(c);
      // text with only bold, italic and the like inside it is one thing to an editor: its inner tags are not listed
      const textLeaf = own && kids.every((k) => INLINE.has(k.tagName));
      const e = {
        node: c, path: [...p, i], depth, tag: c.tagName, classes: classesOf(c), line: s === null ? null : lineOf(src, s),
        text: flat(readText(c)), own, textLeaf, kids: kids.length, hidden, filled: !!loc && map.some((m) => loc.startOffset >= m.outStart && loc.startOffset < m.outEnd),
      };
      els.push(e);
      if (c.tagName !== 'svg') walk(c, e.path, depth + 1, hidden || textLeaf || c.tagName === 'tr');
    });
  };
  walk(root, [], 0, false);
  const sectionStart = root.sourceCodeLocation ? toSrc(map, root.sourceCodeLocation.startOffset) : 0;
  return { file, src, map, root, els, line: lineOf(src, sectionStart ?? 0) };
}
const at = (pg, p) => pg.els.find((e) => samePath(e.path, p)) || null;
function sourceOf(pg, e) {
  const loc = e.node.sourceCodeLocation;
  if (!loc) return null;
  const s = toSrc(pg.map, loc.startOffset), en = toSrc(pg.map, loc.endOffset);
  if (s === null || en === null) return null;
  return dedent(pg.src.slice(s, en), indentAt(pg.src, s));
}
const label = (e) => e.tag + e.classes.map((c) => '.' + c).join('');

/* ---------- which page is meant ---------- */
const isBody = (f) => !f.includes('/') && /^p\d+/.test(f);
const bodyFiles = () => pageFiles().filter(isBody);
const numberOf = (file) => { const i = bodyFiles().indexOf(file); return i === -1 ? null : i + 1; };
/** A tab's pages: "presentation/3" is its third. */
const tabPlace = (file) => { const [id] = file.split('/'); return `${id}/${(listTabs().find((t) => t.id === id)?.files.indexOf(file) ?? -1) + 1}`; };
const shortId = (file) => (isTabFile(file) ? tabPlace(file) : isBody(file) ? (file.match(/^p\d+/) || [file])[0] : notes.pageKey(file));
function pageNameOf(file) {
  if (isTabFile(file)) return tabPageName(file);
  const n = numberOf(file);
  if (n) return `page ${n}`;
  return /title|cover/.test(file) ? 'title page' : /contents|toc/.test(file) ? 'contents' : notes.pageKey(file);
}
function resolvePage(arg) {
  const files = pageFiles();
  const a = String(arg ?? '').trim().replace(/\\/g, '/').replace(/^(\.\/)?src\/(pages|tabs)\//, '').toLowerCase();
  if (!a) stop(`Which page? Give one like p07, 7, findings or p07-findings.html.`);
  if (a.includes('/')) {   // a page of a tab: presentation/3, presentation/what-we-found, presentation/03-what-we-found.html
    const [t, ...more] = a.split('/'), want = more.join('/');
    const tab = listTabs().find((x) => x.id === t || x.name.toLowerCase() === t);
    if (!tab) stop(`There is no tab "${t}". The tabs are: ${listTabs().map((x) => x.id).join(', ') || 'none yet'}.`);
    const names = tab.files.map((f) => f.split('/')[1].toLowerCase());
    const n = /^0*(\d+)$/.exec(want);
    const i = n ? +n[1] - 1 : names.findIndex((f) => f === want || f === want + '.html' || f.replace(/^\d+-?/, '').replace(/\.html$/, '') === want);
    if (!tab.files[i]) stop(`${tab.name} has no ${tab.unit.toLowerCase()} "${want}": it has ${tab.files.length}. Run \`${RUN} map\` to see them.`);
    return tab.files[i];
  }
  const exact = files.find((f) => f.toLowerCase() === a || f.toLowerCase() === a + '.html');
  if (exact) return exact;
  // p07 is the file that starts with p07; 7 is the seventh body page. They are the same unless the files were renumbered.
  const num = /^(p|page)?\s*0*(\d+)$/.exec(a);
  if (num) {
    const byFile = num[1] === 'p' ? files.filter((f) => +(/^p(\d+)/.exec(f) || [])[1] === +num[2]) : [];
    const f = byFile.length === 1 ? byFile[0] : bodyFiles()[+num[2] - 1];
    if (!f) stop(`There is no page ${+num[2]}: the book has ${bodyFiles().length} body pages.`);
    return f;
  }
  if (a === 'title' || a === 'cover') { const f = files.find((x) => !isBody(x) && /title|cover/.test(x)); if (f) return f; }
  if (a === 'contents' || a === 'toc') { const f = files.find((x) => !isBody(x) && /contents|toc/.test(x)); if (f) return f; }
  const byKey = files.filter((f) => notes.pageKey(f).toLowerCase() === a);
  if (byKey.length === 1) return byKey[0];
  const loose = files.filter((f) => f.toLowerCase().startsWith(a) || notes.pageKey(f).toLowerCase().includes(a));
  if (loose.length === 1) return loose[0];
  if (loose.length > 1) stop(`"${arg}" fits ${loose.length} pages: ${loose.join(', ')}. Name one of them.`);
  stop(`No page is called "${arg}". Run \`${RUN} map\` to see them all.`);
}
function parsePath(s) {
  const a = String(s ?? '').trim().toLowerCase();
  if (['page', 'whole', '.', '-', ''].includes(a)) return [];
  if (!/^\d+(\.\d+)*$/.test(a)) stop(`"${s}" is not an element position. Use one from \`${RUN} page <page>\`, like 2.0.1, or the word page for the whole page.`);
  return a.split('.').map(Number);
}

/* ---------- facts about a page ---------- */
const STATUS = { todo: 'not started', doing: 'in progress', review: 'ready for review', done: 'done' };
function tracker() {
  let saved = {};
  try { saved = JSON.parse(fs.readFileSync(TRACKER, 'utf8')); } catch {}
  return (file) => { const r = saved[notes.pageKey(file)] || {}; return { status: STATUS[r.status] ? r.status : 'todo', owner: String(r.owner || '') }; };
}
function chartType(name) {
  try { return JSON.parse(fs.readFileSync(path.join(CHARTS, name + '.json'), 'utf8')).type || '?'; } catch { return 'missing'; }
}
const isPlaceholderSrc = (src) => notes.isPlaceholder(src || '');
const wanted = (alt) => { const t = flat(alt).replace(/^photo to add:\s*/i, ''); return t ? t.charAt(0).toUpperCase() + t.slice(1) : ''; };
function facts(pg, comments, track) {
  const { els, root, file } = pg;
  const h1 = els.find((e) => e.tag === 'h1' && attr(e.node, 'data-section'));
  const rh = els.find((e) => e.classes.includes('rh-section'));
  const sub = els.find((e) => e.classes.includes('rh-sub'));
  const number = numberOf(file);
  const words = spacedText(root);
  const brackets = words.match(/\[[^\]\n]+\]/g) || [];
  const zeros = words.replace(/\[[^\]\n]+\]/g, '').match(/(?<![\d.,:])0[0,]*0(?!\d)/g) || [];   // the same rule as `npm run check`
  const photos = els.filter((e) => e.tag === 'img').map((e) => ({ path: pathText(e.path), line: e.line, src: attr(e.node, 'src') || '', alt: attr(e.node, 'alt') || '', placeholder: isPlaceholderSrc(attr(e.node, 'src')) }));
  const mine = comments.filter((c) => c.file === file && !c.done);
  const t = track(file);
  return {
    file, id: shortId(file), number, name: pageNameOf(file), title: (els.find((e) => ['h1', 'h2', 'h3'].includes(e.tag)) || {}).text || '',
    section: h1 ? `${attr(h1.node, 'data-section')}. ${h1.text}` : rh ? rh.text : number ? '' : pageNameOf(file),
    opensSection: !!h1, continued: !h1 && sub ? sub.text : '',
    // a page can end one section and open the next (the budget and the bibliography share the last page)
    alsoContinues: h1 && rh && h1.line > rh.line ? rh.text : '',
    status: t.status, statusWords: STATUS[t.status], owner: t.owner,
    words: number || isTabFile(file) ? words.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length : null,
    headings: els.filter((e) => e.tag === 'h2' || e.tag === 'h3').map((e) => ({ level: e.tag, text: e.text, line: e.line })),
    blanks: { brackets: brackets.length, zeros: zeros.length, examples: [...brackets, ...zeros].slice(0, 3) },
    photos,
    charts: els.filter((e) => e.tag === 'figure' && e.classes.includes('chart')).map((e) => ({ path: pathText(e.path), line: e.line, name: attr(e.node, 'data-chart') || '', type: chartType(attr(e.node, 'data-chart') || '') })),
    comments: { prompt: mine.filter((c) => c.kind === 'prompt').length, plan: mine.filter((c) => c.kind === 'plan').length, like: mine.filter((c) => c.kind === 'like').length },
  };
}

/* ---------- where a comment's element is now ---------- */
const squash = (s) => String(s ?? '').replace(/\s+/g, '');
/** Is this the element the comment quoted? Spaces are ignored, so it does not matter how a line break was read. */
function quoteFits(e, quote) {
  const q = squash(quote);
  if (!q) return true;
  const t = squash(e.text), n = Math.min(q.length, 50);
  return t.slice(0, n) === q.slice(0, n);
}
/** how: 'page' the whole page · 'same' where it was · 'moved' found again by its words · 'changed' same spot, other words · 'lost'. */
function anchor(c, pg) {
  if (!c.path.length) return { how: 'page', el: null };
  const here = at(pg, c.path);
  const tagFits = (e) => !c.tag || e.tag === c.tag;
  if (here && tagFits(here) && quoteFits(here, c.quote)) return { how: 'same', el: here };
  if (flat(c.quote)) {
    const found = pg.els.filter((e) => tagFits(e) && e.text && quoteFits(e, c.quote));
    if (found.length) return { how: 'moved', el: found[0] };
  }
  if (here && tagFits(here)) return { how: 'changed', el: here };
  return { how: 'lost', el: null };
}

/* =====================================================================
   map
   ===================================================================== */
async function cmdMap({ flags }) {
  await needParser();
  const comments = notes.readComments(), track = tracker();
  const pages = pageFiles().map((f) => facts(readPage(f), comments, track));
  const body = pages.filter((p) => p.number);
  const c = cfg();
  const totals = {
    bodyPages: body.length, bodyLimit: c.limits?.bodyPages ?? 20,
    words: body.reduce((n, p) => n + p.words, 0),
    blanks: pages.reduce((n, p) => n + p.blanks.brackets + p.blanks.zeros, 0),
    photosToAdd: pages.reduce((n, p) => n + p.photos.filter((x) => x.placeholder).length, 0),
    charts: pages.reduce((n, p) => n + p.charts.length, 0),
    openPrompts: comments.filter((x) => x.kind === 'prompt' && !x.done).length,
    openPlans: comments.filter((x) => x.kind === 'plan' && !x.done).length,
    likes: comments.filter((x) => x.kind === 'like' && !x.done).length,
    status: Object.fromEntries(Object.keys(STATUS).map((s) => [s, pages.filter((p) => p.status === s).length])),
  };
  const book = { title: c.projectTitle || '', business: c.business || '', sampleData: !!c.sampleData };
  // what the team makes beside the book: the presentation, a hand-out… (src/tabs/, edited like the book's pages)
  const tabs = listTabs().map((t) => ({ id: t.id, name: t.name, shape: t.shape, unit: t.unit.toLowerCase(), size: `${t.w} x ${t.h} in`, folder: `src/tabs/${t.id}/`, pages: t.files.map((f) => facts(readPage(f), comments, track)) }));
  if (flags.json) return out(JSON.stringify({ book, pages, totals, tabs }, null, 2));

  out(`${book.business}${book.title ? ` · "${book.title}"` : ''} · ${totals.bodyPages} body pages (DECA allows ${totals.bodyLimit}) plus the title page and contents` +
    (book.sampleData ? ' · the research and figures are SAMPLE DATA (docs/sample-data.md)' : ''));
  out('');
  for (const p of pages) {
    const head = [p.number ? (p.opensSection ? (p.alsoContinues ? `${p.alsoContinues} (continued), then ${p.section}` : p.section) : p.section ? `${p.section}${p.continued ? ` (${p.continued})` : ' (continued)'}` : 'no section title') : p.name, p.statusWords + (p.owner ? ` (${p.owner})` : '')];
    if (p.words !== null) head.push(plural(p.words, 'word'));
    out(`${pad(p.id, 9)}${pad(p.file, 36)} ${head.join(' · ')}`);
    const hs = p.headings.map((h) => (h.level === 'h2' ? h.text : '· ' + h.text));
    if (hs.length) out(`${' '.repeat(9)}${short(hs.join('  '), 130)}`);
    const bits = [];
    const toAdd = p.photos.filter((x) => x.placeholder), real = p.photos.filter((x) => !x.placeholder);
    if (toAdd.length) bits.push(`${plural(toAdd.length, 'photo')} to add (${short(toAdd.map((x) => wanted(x.alt) || 'no description').join('; '), 90)})`);
    if (real.length) bits.push(`${plural(real.length, 'photo')}: ${short(real.map((x) => path.basename(x.src)).join(', '), 70)}`);
    if (p.charts.length) bits.push(`${plural(p.charts.length, 'chart')}: ${p.charts.map((x) => `${x.name} (${x.type})`).join(', ')}`);
    const blanks = p.blanks.brackets + p.blanks.zeros;
    if (blanks) bits.push(`${plural(blanks, 'blank')} (${short(p.blanks.examples.join(' '), 50)})`);
    const cm = Object.entries(p.comments).filter(([, n]) => n).map(([k, n]) => plural(n, k));
    if (cm.length) bits.push(`comments: ${cm.join(', ')}`);
    if (bits.length) out(`${' '.repeat(9)}${bits.join(' · ')}`);
  }
  for (const t of tabs) {
    out('');
    out(`Tab "${t.name}" · ${plural(t.pages.length, t.unit)} of ${t.size} · ${t.folder} · not part of the 20 pages`);
    for (const p of t.pages) {
      const bits = [plural(p.words, 'word')];
      if (p.photos.length) bits.push(plural(p.photos.length, 'photo'));
      if (p.charts.length) bits.push(`chart: ${p.charts.map((x) => x.name).join(', ')}`);
      const cm = Object.entries(p.comments).filter(([, n]) => n).map(([k, n]) => plural(n, k));
      if (cm.length) bits.push(`comments: ${cm.join(', ')}`);
      out(`${pad(p.id, 18)}${pad(short(p.title || p.name, 44), 46)}${bits.join(' · ')}`);
    }
  }
  out('');
  out(`Totals: ${plural(totals.words, 'word')} on the body pages · ${plural(totals.blanks, 'blank')} · ${plural(totals.photosToAdd, 'photo')} to add · ${plural(totals.charts, 'chart')} · ` +
    `open: ${plural(totals.openPrompts, 'prompt')}, ${plural(totals.openPlans, 'plan')} · pages done: ${totals.status.done} of ${pages.length}`);
  out(`Next: \`${RUN} page <page>\` for one page's elements, \`${RUN} todo\` for what people asked for, \`${RUN} briefs\` for the pictures to make.`);
}

/* =====================================================================
   page
   ===================================================================== */
function describe(e) {
  if (e.tag === 'img') { const src = attr(e.node, 'src') || ''; return `${isPlaceholderSrc(src) ? 'PHOTO TO ADD' : 'photo'} ${path.basename(src)} · alt "${short(attr(e.node, 'alt') || '', 70)}"`; }
  if (e.tag === 'figure' && e.classes.includes('chart')) { const n = attr(e.node, 'data-chart') || ''; return `CHART ${n} (${chartType(n)}) · data in src/charts/${n}.json`; }
  if (e.tag === 'svg') return e.filled ? 'icon, written as {{icon name}} in the file' : 'drawing';
  if (e.tag === 'tr') return short(elementsOf(e.node).map((c) => flat(readText(c))).join(' | '), 96);
  if (e.own) return short(e.text, 96);
  return '';
}
async function cmdPage({ flags, rest }) {
  await needParser();
  const file = resolvePage(rest[0]);
  const pg = readPage(file);
  const comments = notes.readComments().filter((c) => c.file === file && !c.done);
  const f = facts(pg, notes.readComments(), tracker());
  // each comment sits on the element it is on now; one that cannot be found again sits on the page
  const on = new Map();
  for (const c of comments) {
    const a = anchor(c, pg);
    const key = a.el ? pathText(a.el.path) : 'page';
    if (!on.has(key)) on.set(key, []);
    on.get(key).push({ id: c.id, kind: c.kind, text: c.text, by: c.by, found: a.how });
  }
  if (flags.json) {
    return out(JSON.stringify({
      ...f, source: rel(file), line: pg.line, comments: on.get('page') || [],
      elements: pg.els.map((e) => ({
        path: pathText(e.path), tag: e.tag, classes: e.classes, line: e.line, text: e.own || e.tag === 'tr' ? e.text : '',
        ...(e.tag === 'img' ? { src: attr(e.node, 'src'), alt: attr(e.node, 'alt') || '', placeholder: isPlaceholderSrc(attr(e.node, 'src')) } : {}),
        ...(e.tag === 'figure' && e.classes.includes('chart') ? { chart: attr(e.node, 'data-chart'), chartType: chartType(attr(e.node, 'data-chart') || '') } : {}),
        comments: on.get(pathText(e.path)) || [],
      })),
    }, null, 2));
  }
  out(`${rel(file)} · ${f.name}${f.section && f.section !== f.name ? ` · ${f.section}` : ''}${isTabFile(file) ? '' : ` · ${f.statusWords}${f.owner ? ` (${f.owner})` : ''}`}${f.words !== null ? ` · ${plural(f.words, 'word')}` : ''}`);
  out(`<section class="${classesOf(pg.root).join(' ')}"> is on line ${pg.line}. "path" is how the editor and the comments name an element; "line" is where it starts in the file.`);
  for (const c of on.get('page') || []) out(`  >> ${c.kind.toUpperCase()} ${c.id}${c.found === 'lost' ? ' (its element is gone)' : ''}: ${short(c.text || '(liked)', 110)}`);
  out('');
  const WRAP = new Set(['thead', 'tbody', 'tfoot']);   // a table's inner wrappers: their rows are listed, with their full paths
  const shown = pg.els.filter((e) => flags.all || (!e.hidden && !WRAP.has(e.tag)));
  const wPath = Math.max(4, ...shown.map((e) => pathText(e.path).length));
  const wEl = Math.min(44, Math.max(...shown.map((e) => e.depth * 2 + label(e).length)));
  out(`${pad('path', wPath)}  ${pad('line', 5)} ${pad('element', wEl)}  text`);
  for (const e of shown) {
    const name = ' '.repeat(e.depth * 2) + label(e);
    out(`${pad(pathText(e.path), wPath)}  ${pad(e.line ?? '-', 5)} ${pad(short(name, wEl), wEl)}  ${describe(e)}`.trimEnd());
    // a comment on something not listed (a table cell, a bold word) shows on the row or text it belongs to
    const inside = flags.all ? [] : pg.els.filter((x) => (x.hidden || WRAP.has(x.tag)) && x.path.length > e.path.length && samePath(x.path.slice(0, e.path.length), e.path) && nearestShown(pg, x) === e);
    for (const x of [e, ...inside]) for (const c of on.get(pathText(x.path)) || []) {
      out(`${' '.repeat(wPath + 8)}>> ${c.kind.toUpperCase()} ${c.id}${x === e ? '' : ` (on ${pathText(x.path)})`}${c.found === 'changed' ? ' (the words here have changed since)' : ''}: ${short(c.text || '(liked)', 100)}`);
    }
  }
  if (!flags.all && pg.els.some((e) => e.hidden)) out(`\n(Table cells and the bold or italic words inside a text are folded in. \`${RUN} page ${f.id} --all\` lists every element.)`);
}
function nearestShown(pg, e) {
  for (let n = e.path.length - 1; n >= 1; n--) { const up = at(pg, e.path.slice(0, n)); if (up && !up.hidden && !['thead', 'tbody', 'tfoot'].includes(up.tag)) return up; }
  return null;
}

/* =====================================================================
   todo, comment, done, reopen
   ===================================================================== */
async function cmdTodo({ flags }) {
  await needParser();
  const pages = new Map();
  const page = (file) => { if (!pages.has(file)) pages.set(file, readPage(file)); return pages.get(file); };
  const all = notes.readComments().filter((c) => !c.done);
  const rows = all.map((c) => {
    if (!c.file) {
      return { id: c.id, kind: c.kind, text: c.text, by: c.by, at: c.at, file: null, page: c.page, pageName: `a page that was removed (${c.page})`, path: pathText(c.path), element: '',
        found: 'lost', line: null, where: null, quote: c.quote, html: null, context: null, note: 'Its page is no longer in the book.' };
    }
    const pg = page(c.file), a = anchor(c, pg);
    const e = a.el;
    const line = e ? e.line : pg.line;
    return {
      id: c.id, kind: c.kind, text: c.text, by: c.by, at: c.at, file: c.file, page: shortId(c.file), pageName: pageNameOf(c.file),
      path: e ? pathText(e.path) : 'page', element: e ? label(e) : 'the whole page', found: a.how, line, where: `${rel(c.file)}:${line ?? pg.line}`,
      quote: c.quote, html: e ? sourceOf(pg, e) : null,
      // a table cell or a bold word means little alone: say what it sits in
      context: e && (e.hidden || e.tag === 'td' || e.tag === 'th') && nearestShown(pg, e) ? { element: label(nearestShown(pg, e)), path: pathText(nearestShown(pg, e).path), text: describe(nearestShown(pg, e)) } : null,
      note: { page: 'It is about the whole page.', same: '', moved: 'The element has moved since the comment was written: this is where it is now.',
        changed: 'Not found by its words. This is what sits at its old position now: check it is the right element before changing it.',
        lost: 'Element not found, see the whole page. It was: ' + (c.quote ? `"${short(c.quote, 80)}"` : `a <${c.tag || '?'}> at ${pathText(c.path)}`) }[a.how],
    };
  });
  const pick = (k) => rows.filter((r) => r.kind === k);
  const prompts = pick('prompt'), plans = pick('plan'), likes = pick('like');
  if (flags.json) return out(JSON.stringify({ prompts, plans, likes }, null, 2));
  if (!rows.length) return out('Nothing to do: there are no open prompts, plans or likes.');

  const block = (r, i) => {
    out(`${i + 1}. ${r.id} · ${r.pageName} · ${r.where || 'no file'}`);
    out(`   "${r.text}"${r.by || r.at ? `   (${[r.by, day(r.at)].filter(Boolean).join(', ')})` : ''}`);
    if (r.file) out(`   on: ${r.element}${r.path !== 'page' ? `, path ${r.path}` : ''}${r.context ? `, in ${r.context.element} "${r.context.text}"` : ''}`);
    if (r.note) out(`   ${r.note}`);
    if (r.html) for (const l of short(r.html, 700).split('\n')) out(`   | ${l}`);
  };
  out(`PROMPTS: what an AI is asked to do (${prompts.length} open)`);
  if (!prompts.length) out('   none');
  prompts.forEach((r, i) => { out(''); block(r, i); out(`   when done:  ${RUN} done ${r.id} "what you changed"`); });
  out('');
  out(`PLANS: notes and to-dos the team left for itself (${plans.length} open). Read them; act only on one that asks you to.`);
  if (!plans.length) out('   none');
  plans.forEach((r, i) => { out(''); block(r, i); });
  out('');
  out(`KEEP AS IT IS: the team likes these (${likes.length}). Leave them alone unless a prompt says otherwise.`);
  if (!likes.length) out('   none');
  for (const r of likes) out(`   - ${r.pageName} · ${r.where || 'no file'} · ${r.element}${r.quote ? ` "${short(r.quote, 60)}"` : ''}${r.text ? ` (${short(r.text, 60)})` : ''}  [${r.id}]`);
  if (prompts.length) out(`\nBefore you edit: \`npm run sync -- pull\`, then \`npm run sync -- claim <page>\` for each page you will change.`);
}

async function cmdComment({ flags, rest }) {
  await needParser();
  const kindAt = rest.findIndex((a, i) => i >= 1 && notes.KINDS.includes(String(a).toLowerCase()));
  if (kindAt === -1) stop(`Use: ${RUN} comment <page> <path|page> <like|prompt|plan> "text" [--by Name]`);
  const file = resolvePage(rest[0]);
  const p = kindAt === 1 ? [] : parsePath(rest[1]);
  const kind = rest[kindAt].toLowerCase();
  const text = rest.slice(kindAt + 1).join(' ');
  const pg = readPage(file);
  const e = p.length ? at(pg, p) : null;
  if (p.length && !e) stop(`There is no element at ${pathText(p)} on ${rel(file)}. Run \`${RUN} page ${shortId(file)}\` to see the positions.`);
  let c;
  // the quote is the element's words as the browser reads them, so the editor finds the same element again
  try { c = notes.addComment({ kind, text, by: myName(flags), file, path: p, tag: e ? e.tag : '', quote: e ? flat(textOf(e.node)) : '' }); }
  catch (err) { stop(err.message); }
  if (flags.json) return out(JSON.stringify({ ...c, file }, null, 2));
  out(`✓ Left a ${kind} on ${pageNameOf(file)}${e ? ` (${label(e)}, path ${pathText(p)})` : ' (the whole page)'}: ${c.id}`);
  out(`  It is saved in docs/comments/${c.id}.json. \`npm run sync -- "left a ${kind}"\` shares it with the team.`);
}
function findComment(idArg) {
  const id = String(idArg ?? '').trim();
  if (!id) stop(`Which comment? Give its id from \`${RUN} todo\`.`);
  const all = notes.readComments();
  const hit = all.filter((c) => c.id === id);
  const loose = hit.length ? hit : all.filter((c) => c.id.startsWith(id));
  if (loose.length === 1) return loose[0];
  stop(loose.length ? `"${id}" fits ${loose.length} comments: give more of the id.` : `There is no comment "${id}". Run \`${RUN} todo\` to see the open ones.`);
}
async function cmdDone({ flags, rest }, done) {
  const c = findComment(rest[0]);
  const reply = rest.slice(1).join(' ');
  let saved;
  try { saved = notes.updateComment(c.id, done ? { done: true, doneBy: myName(flags), ...(reply ? { reply } : {}) } : { done: false }); }
  catch (err) { stop(err.message); }
  if (flags.json) return out(JSON.stringify(saved, null, 2));
  out(done ? `✓ Ticked off ${c.id} (${c.kind}: "${short(c.text || 'liked', 70)}")${reply ? `, with the note "${short(reply, 80)}"` : ''}.` : `✓ Reopened ${c.id}.`);
  if (done && !reply && c.kind === 'prompt') out(`  Tip: add what you changed, so the person who asked can see it:  ${RUN} done ${c.id} "what you changed"`);
}

/* =====================================================================
   photos
   ===================================================================== */
const IMAGE = /\.(jpe?g|png|webp|heic|tiff?|svg)$/i;
async function sharpOrNull() { try { return (await import('sharp')).default; } catch { return null; } }
/** PNG and WebP files with transparency stay PNG; every other photo is built as a JPEG (the rule in optimize-images.mjs). */
async function hasAlpha(file, sharp) {
  if (!/\.(png|webp)$/i.test(file)) return false;
  if (sharp) { try { return !!(await sharp(file).metadata()).hasAlpha; } catch { /* fall through to the header */ } }
  const b = fs.readFileSync(file);
  if (/\.png$/i.test(file)) return b.length > 26 && (b[25] === 4 || b[25] === 6 || b.includes(Buffer.from('tRNS')));
  const kind = b.toString('latin1', 12, 16);
  return kind === 'VP8X' ? !!(b[20] & 0x10) : kind === 'VP8L' ? !!(b[24] & 0x10) : false;
}
async function builtName(raw, sharp) {
  const base = raw.replace(/\.[^.]+$/, '');
  if (/\.svg$/i.test(raw)) return 'assets/images/' + raw;
  if (fs.existsSync(path.join(OPT, base + '.png'))) return `assets/images/${base}.png`;
  if (fs.existsSync(path.join(OPT, base + '.jpg'))) return `assets/images/${base}.jpg`;
  return `assets/images/${base}.${(await hasAlpha(path.join(RAW, raw), sharp)) ? 'png' : 'jpg'}`;
}
const rawFiles = () => (fs.existsSync(RAW) ? fs.readdirSync(RAW).filter((f) => !f.startsWith('.') && IMAGE.test(f)).sort() : []);
async function library() {
  const sharp = await sharpOrNull();
  const meta = notes.readPhotoMeta(), use = notes.photoUse();
  const rows = [];
  for (const raw of rawFiles()) {
    const built = await builtName(raw, sharp), m = meta.photos[raw] || {};
    let size = null;
    if (sharp && !/\.svg$/i.test(raw)) { try { const d = await sharp(path.join(RAW, raw)).metadata(); size = { width: d.width, height: d.height }; } catch {} }
    const usedOn = (use.get(built) || []).map((f) => (f.startsWith('styles/') ? f : shortId(f)));
    rows.push({ raw, built, size, folder: m.folder || '', maybe: !!m.maybe, ai: !!m.ai, note: m.note || '', usedOn, placeholder: notes.isPlaceholder(raw),
      state: usedOn.length ? 'in use' : m.maybe ? 'might use' : 'not used' });
  }
  return { folders: meta.folders, photos: rows, sizes: !!sharp };
}
async function cmdPhotos({ flags }) {
  const lib = await library();
  if (flags.json) return out(JSON.stringify(lib, null, 2));
  const real = lib.photos.filter((p) => !p.placeholder), ph = lib.photos.filter((p) => p.placeholder);
  const count = (s) => real.filter((p) => p.state === s).length;
  out(`${plural(real.length, 'photo')} in src/assets/images/raw: ${count('in use')} in use, ${count('might use')} marked "might use", ${count('not used')} not used · ${real.filter((p) => p.ai).length} made by an AI` +
    (lib.folders.length ? ` · folders: ${lib.folders.join(', ')}` : ''));
  out('');
  const w = Math.max(10, ...real.map((p) => p.raw.length));
  out(`${pad('file', w)}  ${pad('pixels', 11)} ${pad('use', 30)} ${pad('folder', 14)} in a page as`);
  for (const p of real) {
    const use = p.usedOn.length ? 'in use: ' + short(p.usedOn.join(', '), 22) : p.state;
    out(`${pad(p.raw, w)}  ${pad(p.size ? `${p.size.width}×${p.size.height}` : /\.svg$/i.test(p.raw) ? 'vector' : '?', 11)} ${pad(use, 30)} ${pad(p.folder || '-', 14)} ${p.built}${p.ai ? '  [AI]' : ''}`);
  }
  if (ph.length) out(`\n${plural(ph.length, 'placeholder')} (${ph.map((p) => p.raw).join(', ')}) stand in on ${plural(new Set(ph.flatMap((p) => p.usedOn)).size, 'page')} for pictures still to add: see \`${RUN} briefs\`.`);
  if (!lib.sizes) out('\n(Pixel sizes need the `sharp` package: run `npm install`.)');
}

/** `mark <photo> [--ai] [--not-ai] [--maybe] [--not-maybe] [--folder Name] [--note "…"]`: the marks of a photo already in the library. */
async function cmdMark({ flags, rest }) {
  const want = String(rest[0] ?? '').trim().replace(/\\/g, '/').split('/').pop().toLowerCase();
  if (!want) stop(`Use: ${RUN} mark <photo> [--ai] [--maybe] [--folder Name] [--note "…"]   (and --not-ai, --not-maybe to take a mark away)`);
  const files = rawFiles();
  const base = (f) => f.replace(/\.[^.]+$/, '').toLowerCase();
  const raw = files.find((f) => f.toLowerCase() === want) || files.find((f) => base(f) === base(want));
  if (!raw) stop(`There is no photo "${rest[0]}" in src/assets/images/raw. Run \`${RUN} photos\` to see them.`);
  const patch = {};
  if (flags.ai) patch.ai = true;
  if (flags['not-ai']) patch.ai = false;
  if (flags.maybe) patch.maybe = true;
  if (flags['not-maybe']) patch.maybe = false;
  if (typeof flags.folder === 'string') patch.folder = flags.folder;
  if (typeof flags.note === 'string') patch.note = flags.note;
  if (!Object.keys(patch).length) stop('Say what to mark: --ai, --maybe, --folder Name or --note "…".');
  try { notes.setPhoto(raw, patch); } catch (e) { stop(e.message); }
  const row = notes.readPhotoMeta().photos[raw] || {};
  if (flags.json) return out(JSON.stringify({ raw, ...row }, null, 2));
  const said = [row.ai ? 'made by an AI' : '', row.maybe ? 'might use' : '', row.folder ? `folder ${row.folder}` : '', row.note ? `note "${short(row.note, 60)}"` : ''].filter(Boolean);
  out(`✓ ${raw}: ${said.length ? said.join(', ') : 'no marks'}. Saved in docs/photos.json.`);
}

/* =====================================================================
   briefs: the pictures the book still needs
   ===================================================================== */
const RATIOS = [[1, 1], [5, 4], [4, 3], [3, 2], [16, 9], [2, 1], [3, 1], [4, 5], [3, 4], [2, 3], [9, 16], [1, 2], [1, 3]];
function ratioName(w, h) {
  const r = Math.log(w / h);
  const [a, b] = RATIOS.reduce((best, x) => (Math.abs(Math.log(x[0] / x[1]) - r) < Math.abs(Math.log(best[0] / best[1]) - r) ? x : best));
  const near = Math.abs(Math.log(a / b) - r) < 0.09;   // within about 9% of a familiar shape
  const name = near ? `${a}:${b}` : w >= h ? `${(w / h).toFixed(1)}:1` : `1:${(h / w).toFixed(1)}`;
  return `${near ? '' : 'about '}${name} ${Math.abs(r) < 0.05 ? 'square' : w > h ? 'landscape' : 'portrait'}`;
}
const even = (n) => Math.max(2, Math.round(n / 2) * 2);
function sizeFor(w, h) {
  const long = 2400;   // the pipeline keeps at most 2400 px on the long edge
  return w >= h ? { width: long, height: even(long * h / w) } : { width: even(long * w / h), height: long };
}
const KIND_NOTES = {
  scene: 'Sets a scene (a landscape, ingredients, a texture). Fine to generate in the house style. Mark it --ai.',
  'stand-in': "Shows Blis's own people, stand, products or the team's research. A generated picture is only a stand-in until the team has the real photo: mark it --ai, and show no recognisable faces, no logos and no readable labels.",
  'real-only': 'Shows a real, named person. Do not generate it: leave the placeholder and tell the team this spot needs their own photo.',
};
/** What kind of picture the description asks for, so an agent knows how careful to be. */
function kindOfPicture(alt) {
  const a = alt.toLowerCase();
  if (/\b(founder|owner|ceo|lembessis|dan)\b/.test(a)) return { kind: 'real-only', note: KIND_NOTES['real-only'] };
  if (/\b(customers?|team|staff|members?|producers?|farmers?|people|person|shoppers?|visitors?|meeting|training|survey|interviews?|observ\w*|stand|stall|market|sign(ing)?|cards?|labels?|printed|orders?|bundles?|products?|samples?)\b/.test(a)) {
    return { kind: 'stand-in', note: KIND_NOTES['stand-in'] };
  }
  return { kind: 'scene', note: KIND_NOTES.scene };
}
function houseStyle() {
  let text = '';
  try { text = fs.readFileSync(STYLE, 'utf8'); } catch {}
  const line = (/^Prompt:\s*(.+)$/mi.exec(text) || [])[1] || '';
  return { text: text.trim(), line: line.trim() };
}
/** The real size of each spot on the built page (CSS px, 96 to the inch), or null when the book cannot be opened in a browser here. */
async function measure(slots, flags) {
  if (flags['no-measure']) return { boxes: null, why: 'not measured (--no-measure)' };
  let browser = null;
  try {
    const lib = await import('./lib.mjs');
    const newest = Math.max(...pageFiles().map((f) => fs.statSync(path.join(PAGES, f)).mtimeMs));
    // whatever the build or the browser has to say goes nowhere: this command's answer may be JSON
    const said = { log: console.log, warn: console.warn };
    console.log = console.warn = () => {};
    let opened;
    try {
      if (!fs.existsSync(lib.BOOK_HTML) || fs.statSync(lib.BOOK_HTML).mtimeMs < newest) { const { build } = await import('./build.mjs'); await build({ quiet: true, clean: false }); }
      opened = await lib.openBook();
    } finally { Object.assign(console, said); }
    browser = opened.browser;
    const boxes = await opened.page.evaluate((list) => list.map(({ file, path: p }) => {
      let n = document.querySelector(`.page[data-file="${CSS.escape(file)}"]`);
      for (const i of p) n = n && n.children[i];
      if (!n || n.tagName !== 'IMG') return null;
      const r = n.getBoundingClientRect(), s = getComputedStyle(n);
      return r.width > 1 && r.height > 1 ? { w: r.width, h: r.height, fit: s.objectFit } : null;
    }), slots);
    return { boxes, why: '' };
  } catch (e) {
    return { boxes: null, why: 'the book could not be opened in a browser here (' + String(e.message || e).split('\n')[0] + ')' };
  } finally { await browser?.close().catch(() => {}); }
}
async function cmdBriefs({ flags }) {
  await needParser();
  const sharp = await sharpOrNull();
  const slots = [];
  for (const file of pageFiles()) {
    const pg = readPage(file);
    for (const e of pg.els) {
      if (e.tag !== 'img' || !isPlaceholderSrc(attr(e.node, 'src'))) continue;
      slots.push({ file, path: e.path, line: e.line, alt: attr(e.node, 'alt') || '', src: attr(e.node, 'src') || '', classes: [...e.classes, ...(at(pg, e.path.slice(0, -1))?.classes || []).map((c) => '^' + c)] });
    }
  }
  const { boxes, why } = slots.length ? await measure(slots, flags) : { boxes: [], why: '' };
  const style = houseStyle();
  const briefs = [];
  for (const [i, s] of slots.entries()) {
    let box = boxes?.[i] || null, measured = !!box;
    if (!box) {
      // no browser: go by the placeholder's own shape (square-ish, wide or tall), which the page was laid out around
      let w = 4, h = 3;
      const raw = rawFiles().find((f) => f.replace(/\.[^.]+$/, '') === path.basename(s.src).replace(/\.[^.]+$/, ''));
      if (raw && sharp) { try { const d = await sharp(path.join(RAW, raw)).metadata(); w = d.width; h = d.height; } catch {} }
      else if (/-wide/.test(s.src)) { w = 3; h = 1; } else if (/-tall/.test(s.src)) { w = 2; h = 3; }
      box = { w, h, fit: 'cover' };
    }
    const want = wanted(s.alt);
    const px = sizeFor(box.w, box.h), k = kindOfPicture(s.alt);
    const id = shortId(s.file);
    briefs.push({
      n: i + 1, page: id, pageName: pageNameOf(s.file), file: s.file, where: `${rel(s.file)}:${s.line}`, path: pathText(s.path), wanted: want, alt: s.alt,
      shape: ratioName(box.w, box.h), measured,
      box: measured ? { inches: [+(box.w / 96).toFixed(2), +(box.h / 96).toFixed(2)], minPixels: [Math.ceil(box.w / 96 * 300 / 10) * 10, Math.ceil(box.h / 96 * 300 / 10) * 10] } : null,
      make: px, cropped: box.fit === 'cover', kind: k.kind, note: k.note,
      prompt: k.kind === 'real-only' ? '' : [want.replace(/\.$/, '') + '.', style.line].filter(Boolean).join(' '),
      place: `${RUN} place <your-file> ${id} ${pathText(s.path)} --ai --alt "${want.replace(/"/g, "'")}"`,
    });
  }
  if (flags.json) return out(JSON.stringify({ count: briefs.length, measured: !!boxes, note: why, style: style.text, briefs }, null, 2));
  if (!briefs.length) return out('No pictures to add: no page uses a placeholder photo.');
  const n = (k) => briefs.filter((b) => b.kind === k).length;
  out(`${plural(briefs.length, 'picture')} still to add (the pages show a placeholder there): ${n('scene')} scene, ${n('stand-in')} stand-in, ${n('real-only')} real-only.`);
  out('');
  out(`  scene      ${KIND_NOTES.scene}`);
  out(`  stand-in   ${KIND_NOTES['stand-in']}`);
  out(`  real-only  ${KIND_NOTES['real-only']}`);
  out('');
  out('  "make" is the ideal size (2400 px on the long edge, the most the book keeps). The page crops a picture to its box, so if your image tool');
  out('  only makes fixed sizes, use its nearest shape, no smaller than the "print needs" size, and keep the subject in the middle.');
  if (!boxes) out(`  Sizes here are estimates from the placeholder's shape: ${why}.`);
  if (style.line) { out(''); out(`  The prompt for each picture is its "wanted" line, then the house style: ${style.line}`); }
  for (const b of briefs) {
    out('');
    out(`${b.n}. ${b.pageName} · ${b.where} · path ${b.path} · ${b.kind}`);
    out(`   wanted: ${b.wanted || '(no description: read the text around it)'}`);
    out(`   shape:  ${b.shape}${b.box ? `, box ${b.box.inches[0]} × ${b.box.inches[1]} in` : ' (estimate)'} · make ${b.make.width} × ${b.make.height} px` + (b.box ? ` · print needs ${b.box.minPixels[0]} × ${b.box.minPixels[1]} px` : ''));
    out(b.kind === 'real-only' ? '   Leave the placeholder. Tell the team this spot needs their own photo.' : `   then:   ${b.place}`);
  }
  out('');
  if (style.text) { out('HOUSE STYLE (docs/image-style.md)'); for (const l of style.text.split('\n')) out('   ' + l); }
  else out('There is no docs/image-style.md yet: match the real photos in src/assets/images/raw/.');
}

/* =====================================================================
   place: an image file into the library, and into a spot on a page
   ===================================================================== */
const escAttr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
/** Changes attributes of one element in the page's source text and nothing else (as editAttr in studio-server.mjs does). */
function setAttrs(pg, e, values) {
  const loc = e.node.sourceCodeLocation, edits = [];
  for (const [name, value] of Object.entries(values)) {
    const a = loc.attrs && loc.attrs[name];
    if (a) {
      const sa = toSrc(pg.map, a.startOffset), sb = toSrc(pg.map, a.endOffset);
      if (sa === null || sb === null) stop(`The ${name} of that picture is filled in from book.config.json, so it cannot be changed here.`);
      edits.push({ sa, sb, text: `${name}="${escAttr(value)}"` });
    } else {
      const end = toSrc(pg.map, loc.startTag.endOffset);
      if (end === null) stop('That element is filled in from book.config.json, so it cannot be changed here.');
      const close = end - (pg.src.slice(end - 2, end) === '/>' ? 2 : 1);
      edits.push({ sa: close, sb: close, text: ` ${name}="${escAttr(value)}"` });
    }
  }
  let src = pg.src;
  for (const ed of edits.sort((x, y) => y.sa - x.sa)) src = src.slice(0, ed.sa) + ed.text + src.slice(ed.sb);
  return src;
}
async function cmdPlace({ flags, rest }) {
  const from = rest[0] ? path.resolve(process.cwd(), rest[0]) : '';
  if (!from) stop(`Use: ${RUN} place <image file> [<page> <path>] [--alt "…"] [--ai] [--folder Name] [--maybe]`);
  if (!fs.existsSync(from) || !fs.statSync(from).isFile()) stop(`There is no file at ${from}.`);
  const ext = path.extname(from).toLowerCase();
  if (!/^\.(jpe?g|png|webp|heic|tiff?|svg)$/.test(ext)) stop('Give a JPG, PNG, WebP, HEIC, TIFF or SVG image.');
  const size = fs.statSync(from).size;
  if (!size) stop('That file is empty.');
  if (size > 60 * 1024 * 1024) stop('That image is over 60 MB.');
  if (ext === '.svg' && /<script|\son\w+\s*=|javascript:/i.test(fs.readFileSync(from, 'utf8'))) stop("That SVG contains code, so it can't be used.");
  if ((rest[1] === undefined) !== (rest[2] === undefined)) stop(`To put it on a page, give both the page and the position: ${RUN} place <image file> <page> <path>.`);

  // check the spot before anything is copied
  let pg = null, target = null, file = null;
  if (rest[1] !== undefined) {
    await needParser();
    file = resolvePage(rest[1]);
    pg = readPage(file);
    const p = parsePath(rest[2]);
    target = p.length ? at(pg, p) : null;
    if (!target) stop(`There is no element at ${rest[2]} on ${rel(file)}. Run \`${RUN} page ${shortId(file)}\` or \`${RUN} briefs\` to see the positions.`);
    if (target.tag !== 'img') {
      const inside = pg.els.filter((x) => x.tag === 'img' && x.path.length > target.path.length && samePath(x.path.slice(0, target.path.length), target.path));
      stop(`${pathText(target.path)} on ${rel(file)} is a <${target.tag}>, not a picture.` + (inside.length === 1 ? ` The picture inside it is at ${pathText(inside[0].path)}.` : ''));
    }
  }

  // the same naming rule as an upload in the editor: lowercase, dashes, never over an existing photo
  const base = path.basename(from, path.extname(from)).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'photo';
  fs.mkdirSync(RAW, { recursive: true });
  const taken = (f) => fs.readdirSync(RAW).some((x) => x.replace(/\.[^.]+$/, '') === f.replace(/\.[^.]+$/, ''));
  let raw = base + ext, n = 2;
  while (taken(raw)) raw = `${base}-${n++}${ext}`;
  fs.copyFileSync(from, path.join(RAW, raw));
  const built = await builtName(raw, await sharpOrNull());

  const marks = {};
  if (flags.ai) marks.ai = true;
  if (typeof flags.folder === 'string' && flags.folder.trim()) marks.folder = flags.folder.trim();
  if (flags.maybe) marks.maybe = true;
  if (typeof flags.note === 'string' && flags.note.trim()) marks.note = flags.note.trim();
  if (Object.keys(marks).length) { try { notes.setPhoto(raw, marks); } catch (e) { stop(e.message); } }

  const result = { raw, built, marks, page: null };
  const newAlt = typeof flags.alt === 'string' && flags.alt.trim() ? flags.alt.trim() : null;
  if (target) {
    const values = { src: built };
    if (newAlt) values.alt = newAlt;
    const was = attr(target.node, 'src');
    fs.writeFileSync(pagePath(file), setAttrs(pg, target, values));
    result.page = { file, path: pathText(target.path), line: target.line, was, alt: values.alt ?? attr(target.node, 'alt') ?? '' };
  }
  if (flags.json) return out(JSON.stringify(result, null, 2));
  out(`✓ Copied to src/assets/images/raw/${raw}. Pages use it as ${built}.`);
  if (Object.keys(marks).length) out(`✓ docs/photos.json: ${Object.entries(marks).map(([k, v]) => (v === true ? (k === 'ai' ? 'made by an AI' : k === 'maybe' ? 'might use' : k) : `${k}: ${v}`)).join(', ')}.`);
  if (result.page) {
    out(`✓ ${rel(file)}:${result.page.line} (path ${result.page.path}): src was ${result.page.was}, now ${built}${newAlt ? `; alt is now "${newAlt}"` : ''}. Nothing else in the file changed.`);
    if (!newAlt && /^photo to add:/i.test(result.page.alt)) out(`  Its alt text still says "${short(result.page.alt, 70)}": run it again with --alt "what the picture shows", or edit the line.`);
    out(`  Claim the page before you send it (\`npm run sync -- claim ${shortId(file)}\`), run \`npm run all\`, then \`npm run sync -- "added a picture to ${pageNameOf(file)}"\`.`);
  } else out(`  It is in the library now${marks.maybe ? ', marked "might use"' : ''}. To put it on a page: \`${RUN} briefs\` lists the spots, or set an <img src="${built}"> yourself.`);
  if (!flags.ai) out(`  If an AI made this picture, mark it now: \`${RUN} mark ${raw} --ai\`. AI pictures are always marked, so nobody takes one for a real Blis photo.`);
}

/* =====================================================================
   blocks
   ===================================================================== */
async function cmdBlocks({ flags }) {
  let lib;
  try { lib = await import(pathToFileURL(path.join(ROOT, 'studio', 'library.js')).href); }
  catch (e) { stop(`studio/library.js could not be read (${String(e.message).split('\n')[0]}). The blocks are also listed in CLAUDE.md and styled in src/styles/components.css.`); }
  const groups = [
    { group: 'Text', items: [...(lib.TEXT_STYLES || []).map((s) => ({ label: s.label, html: s.html, hint: s.hint || '' })), ...(lib.LIST_HTML ? [{ label: 'Bullet list', html: lib.LIST_HTML, hint: '' }] : [])] },
    ...(lib.ELEMENTS || []).map((g) => ({ group: g.group, items: g.items.map((it) => ({ label: it.label, html: it.html, hint: it.hint || '' })) })),
  ];
  if (flags.json) return out(JSON.stringify(groups, null, 2));
  out('The blocks a page can be built from. They use the classes in src/styles/components.css, so they match the book and export to PDF, PowerPoint and Canva.');
  out('The words and numbers inside are placeholders: write the real ones. More classes (colours tc-*, fills bg-*, spacing mt-*, photo sizes h-*) are listed in CLAUDE.md.');
  for (const g of groups) {
    out(`\n== ${g.group} ==`);
    for (const it of g.items) {
      out(`\n${it.label}${it.hint ? `  (${it.hint})` : ''}`);
      for (const l of it.html.split('\n')) out('    ' + l);
    }
  }
  out('\nA chart is <figure class="chart" data-chart="name" data-height="2"></figure> with its numbers in src/charts/name.json (types: bar, hbar, donut, line, stacked).');
}

/* =====================================================================
   help
   ===================================================================== */
function help() {
  out(`npm run book -- <command>     the DECA book for an AI agent.
Add --json to a listing for machine output, and call it as \`node scripts/book.mjs <command> --json\` (npm prints two lines of its own first).

  map                                      every page at a glance: section, status, words, headings, blanks, photos, charts, comments
  page <page> [--all]                      one page's elements: path, source line, classes, text
  todo                                     the prompts people left for an AI, then the team's plans, then what to leave alone
  comment <page> <path|page> <like|prompt|plan> "text" [--by Name]
  done <id> ["what was done"] [--by Name]  tick a comment off        ·  reopen <id>
  photos                                   the photo library: size, folder, where each photo is used
  briefs [--no-measure]                    a brief for every picture the book still needs: shape, size, house style, the command to place it
  place <image file> [<page> <path>] [--alt "…"] [--ai] [--folder Name] [--maybe]
  mark <photo> [--ai] [--maybe] [--folder Name] [--note "…"]     the marks of a photo already in the library (--not-ai, --not-maybe undo)
  blocks                                   the building blocks a page may use, with their HTML

  <page> is p07 (the file), 7 (the page number), findings or p07-findings.html. <path> is an element's position from \`page\`, like 2.0.1.
  A page of a tab (the presentation, a hand-out) is <tab>/<number>, like presentation/3: \`map\` lists the tabs after the book.
  Read CLAUDE.md first (the rules) and docs/AI.md (how to work on the book).`);
}

/* =====================================================================
   main
   ===================================================================== */
const COMMANDS = {
  map: cmdMap, page: cmdPage, todo: cmdTodo, comment: cmdComment, done: (a) => cmdDone(a, true), reopen: (a) => cmdDone(a, false),
  photos: cmdPhotos, mark: cmdMark, briefs: cmdBriefs, place: cmdPlace, blocks: cmdBlocks,
};
const [command, ...argv] = process.argv.slice(2);
try {
  if (!command || command === 'help' || command === '--help' || command === '-h') help();
  else if (!Object.hasOwn(COMMANDS, command)) { help(); stop(`\nThere is no command "${command}".`); }
  else await COMMANDS[command](parseArgs(argv));
} catch (e) {
  if (!(e instanceof Stop)) throw e;
  console.error((e.message.startsWith('\n') ? '\n✗ ' + e.message.trimStart() : '✗ ' + e.message));
  process.exitCode = 1;
}
