// DECA Book Studio server: the Canva-style editor for the book.
//   `npm run studio`  one person on their own computer   (scripts/studio.mjs, no sign-in)
//   `npm run live`    the whole team in one copy          (scripts/live.mjs passes `live`)
//
// The browser side lives in studio/ (index.html, studio.css, studio.js, library.js, live.js, team.html).
// This server is the only thing that writes files, and it writes the same sources you edit in
// VS Code: src/pages/*.html, src/charts/*.json, src/styles/tokens.css, book.config.json,
// src/assets/images/raw/, docs/page-tracker.json, docs/comments/ and docs/photos.json (the last two through
// scripts/book-data.mjs, which `npm run book` shares). Every change to the book made here is one undo step.
//
// • Live preview: every save (here, in VS Code or merged in from GitHub) rebuilds dist/book.html and
//   refreshes every open canvas.
// • Elements are addressed by { file, path }: the page file and the child-element indices from
//   the page's <section>, as the browser sees them in the built page. parse5 finds the same element
//   in the source; {{placeholders}} are mapped through so they are never edited by accident.
// • Several people at once: a position is only trusted if the page has not been changed by someone
//   else since the browser last drew it (`rev`), one person types in a text at a time (`lock`), and
//   undo only ever takes back your own change.
// • Export: PDF, PowerPoint + Canva kit, condensed PDF, the penalty check.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as parse5 from 'parse5';
import { build, fillPage, pageFiles, SRC } from './build.mjs';
import { stagePage, PRESENT } from './present.mjs';
import { TABS, SHAPES, listTabs, readTab, tabFiles, allTabFiles, tabMetaFiles, pagePath, relPath, fileOf, tabOf, validTabId, tabPageOp, tabPageName, tabOutputBase, createTab, renameTab, removeTab, deckFromBook } from './tabs.mjs';
import { ROOT, DIST, config, mb } from './lib.mjs';
import { shortList } from './live/git.mjs';
import * as notes from './book-data.mjs';

const STUDIO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'studio');
const PAGES = path.join(SRC, 'pages');
const CHARTS = path.join(SRC, 'charts');
const SAMPLES = path.join(ROOT, 'docs/chart-samples');
const TOKENS = path.join(SRC, 'styles/tokens.css');
const CONFIG = path.join(ROOT, 'book.config.json');
const RAW_IMAGES = path.join(SRC, 'assets/images/raw');
const TRACKER = path.join(ROOT, 'docs', 'page-tracker.json');
const TASKS = { pdf: 'Book PDF', condense: 'Compact PDF', canva: 'PowerPoint + Canva kit', check: 'Penalty check', all: 'Everything' };
/** What a tab can be downloaded as (scripts/export-tab.mjs writes them). */
const TAB_TASKS = { pdf: { label: 'PDF', ext: '.pdf' }, pptx: { label: 'PowerPoint', ext: '.pptx' }, film: { label: 'Film file', ext: '-Film.html' }, images: { label: 'Pictures', ext: '-Pictures.zip' } };

class HttpError extends Error {
  constructor(status, message, extra) { super(message); this.status = status; this.extra = extra; }
}
const bad = (message) => new HttpError(400, message);

/* ---------- files ---------- */
const read = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null);
const chartFiles = () => (fs.existsSync(CHARTS) ? fs.readdirSync(CHARTS).filter((f) => f.endsWith('.json')).map((f) => path.join(CHARTS, f)) : []);
/** Everything an undo step can put back. */
function snapshot() {
  const files = [...fs.readdirSync(PAGES).filter((f) => f.endsWith('.html')).map((f) => path.join(PAGES, f)), ...allTabFiles().map(pagePath), ...tabMetaFiles(), ...chartFiles(), TOKENS, CONFIG, TRACKER];
  return new Map(files.map((f) => [f, read(f)]));
}
function restore(snap, keys) {
  for (const k of keys) {
    const want = snap.get(k) ?? null;
    if (want === null) takeAway(k);
    else if (read(k) !== want) putBack(k, want);
  }
}
/** Writes a file an undo step brings back; a deleted tab's folder is made again first. */
function putBack(file, text) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); }
/** Takes a file away for an undo step; a tab's folder goes with its last file, so an undone "Add tab" leaves nothing behind. */
function takeAway(file) {
  fs.rmSync(file, { force: true });
  const dir = path.dirname(file);
  if (path.dirname(dir) === TABS) { try { fs.rmdirSync(dir); } catch { /* not empty: it stays */ } }
}

/* ---------- what may be written into a page ----------
   Anyone with the team passcode can add to the book, so nothing that runs code goes in. */
const BAD_TAGS = new Set(['script', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet', 'link', 'meta', 'base', 'form', 'style', 'template', 'noscript']);
function checkAttr(name, value) {
  if (!/^[a-z][a-z0-9:_-]*$/i.test(name)) throw bad('bad attribute name');
  if (/^on/i.test(name) || /^(srcdoc|formaction)$/i.test(name)) throw bad(`the "${name}" attribute can't be used in the book`);
  const v = String(value ?? '').replace(/[\x00-\x20]+/g, '');
  if (/^(javascript|vbscript|data:text\/html)/i.test(v)) throw bad('that link or address is not allowed');
  // Pictures come from the project's own files, so the book never loads anything from another site
  if (/^(src|srcset|poster|background)$/i.test(name) && (/^[a-z][a-z0-9+.-]*:/i.test(v) || v.startsWith('//'))) throw bad('pictures have to come from the photo library, not from another website');
  if (/^style$/i.test(name) && /url\(|expression\(|@import|javascript:|behavior:/i.test(v)) throw bad("that style can't be used in the book");
}
function safeHtml(html) {
  html = String(html ?? '');
  if (html.length > 300_000) throw new HttpError(413, 'that is too much to add in one go');
  const walk = (n) => {
    for (const c of [...(n.childNodes || []), ...(n.content?.childNodes || [])]) {
      if (!c.tagName) continue;
      if (BAD_TAGS.has(c.tagName.toLowerCase())) throw bad(`<${c.tagName}> can't be added to a page`);
      for (const a of c.attrs || []) checkAttr(a.name, a.value);
      walk(c);
    }
  };
  walk(parse5.parseFragment(html));
  return html;
}

/* ---------- source mapping ---------- */
/** Position in the built page -> position in the source file (null if inside a {{placeholder}}). */
function toSrc(map, off) {
  let delta = 0;
  for (const r of map) {
    if (off <= r.outStart) return off + delta;
    if (off < r.outEnd) return null;
    delta = r.srcEnd - r.outEnd;
  }
  return off + delta;
}
/** Position in the source file -> position in the built page. */
function toOut(map, off) {
  let delta = 0;
  for (const r of map) {
    if (off <= r.srcStart) return off + delta;
    if (off < r.srcEnd) return null;
    delta = r.outEnd - r.srcEnd;
  }
  return off + delta;
}
const lineOf = (text, off) => text.slice(0, off).split('\n').length;
/** Every page that can be edited: the book's, then each tab's ("<tab>/01-name.html", see tabs.mjs). */
const allFiles = () => [...pageFiles(), ...allTabFiles()];
const checkFile = (file) => { if (!allFiles().includes(file)) throw bad(`unknown page ${file}`); return pagePath(file); };
const checkPath = (p) => { if (!Array.isArray(p) || p.length > 40 || p.some((i) => !Number.isInteger(i) || i < 0)) throw bad('bad element position'); return p; };
const elementsOf = (node) => (node.childNodes || []).filter((n) => n.tagName);

function parsePage(file) {
  const src = fs.readFileSync(checkFile(file), 'utf8');
  const { html, map } = fillPage(src, config());
  const frag = parse5.parseFragment(html, { sourceCodeLocationInfo: true });
  return { src, map, root: elementsOf(frag)[0] };
}

/** Finds the element at `idxPath` (child-element indices from the page section) in a page file. */
function locate(file, idxPath) {
  const { src, map, root } = parsePage(file);
  let node = root;
  for (const i of checkPath(idxPath)) {
    node = elementsOf(node)[i];
    if (!node) throw new Error('element not found in the source (was it generated by runtime.js?)');
  }
  const loc = node.sourceCodeLocation;
  if (!loc) throw new Error('this element was added by the browser, not written in the page');
  const start = toSrc(map, loc.startOffset);
  return { src, map, node, loc, start, line: start === null ? null : lineOf(src, start) };
}
function tokenInside(map, a, b) { return map.find((r) => r.outStart >= a && r.outEnd <= b && !(r.outStart === a && r.outEnd === a)); }

/** The element's whole source text range [s, e). */
function range(file, idxPath) {
  if (!idxPath.length) throw new Error('select an element on the page, not the page itself');
  const L = locate(file, idxPath);
  const s = toSrc(L.map, L.loc.startOffset), e = toSrc(L.map, L.loc.endOffset);
  if (s === null || e === null) throw new Error('this element is filled from book.config.json; change it under Book details');
  return { ...L, s, e };
}

/** Child-element index path of the element that starts at source offset `srcOff` (after a write). */
function pathAt(file, srcOff) {
  const { map, root } = parsePage(file);
  const out = toOut(map, srcOff);
  const walk = (node, p) => {
    for (const [i, c] of elementsOf(node).entries()) {
      const l = c.sourceCodeLocation;
      if (!l) continue;
      if (l.startOffset === out) return [...p, i];
      if (l.startOffset < out && out < l.endOffset) return walk(c, [...p, i]);
    }
    return null;
  };
  return walk(root, []);
}

/* ---------- text someone is typing in: is it still the text they opened? ---------- */
const textOf = (node) => (node.childNodes || []).map((c) => (c.nodeName === '#text' ? c.value : textOf(c))).join('');
const flat = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
/** The path of the text a person opened. If a teammate added or removed something above it meanwhile,
    the same text is found again by its words; if it was changed or is gone, the save is refused. */
function anchorText(file, idxPath, guard) {
  if (!guard || guard.baseText == null) return idxPath;
  const want = flat(guard.baseText), tag = String(guard.tag || '').toLowerCase();
  const fits = (node) => node && (!tag || node.tagName === tag) && flat(textOf(node)) === want;
  const { root } = parsePage(file);
  let node = root;
  for (const i of checkPath(idxPath)) node = node && elementsOf(node)[i];
  if (fits(node)) return idxPath;
  const found = [];
  const walk = (n, p) => elementsOf(n).forEach((c, i) => { if (fits(c)) found.push([...p, i]); walk(c, [...p, i]); });
  if (want) walk(root, []);
  if (found.length === 1) return found[0];
  throw new HttpError(409, 'Someone changed this text while you were typing, so your version was not saved over theirs.', { stale: true, keep: true });
}

/* ---------- editing helpers that keep the source tidy ---------- */
const indentAt = (src, off) => src.slice(src.lastIndexOf('\n', off - 1) + 1).match(/^[ \t]*/)[0];
const reindent = (html, ind) => html.trim().split('\n').map((l, i) => (i ? ind + l : l)).join('\n');
const dedent = (text, ind) => text.split('\n').map((l, i) => (i && l.startsWith(ind) ? l.slice(ind.length) : l)).join('\n');

/** Where to put new html relative to the element at idxPath: { off, text, start } (start = where the element begins). */
function plan(file, idxPath, where, html) {
  if (where === 'append') {
    const L = locate(file, idxPath);
    if (!L.loc.endTag) throw new Error('nothing can go inside this element');
    const endOff = toSrc(L.map, L.loc.endTag.startOffset);
    if (endOff === null) throw new Error('this element ends inside a placeholder');
    const kids = elementsOf(L.node).filter((k) => k.sourceCodeLocation);
    const last = kids.at(-1);
    const own = indentAt(L.src, toSrc(L.map, L.loc.startOffset));
    const lastAt = last ? toSrc(L.map, last.sourceCodeLocation.startOffset) : null;
    const ind = lastAt !== null ? indentAt(L.src, lastAt) : own + '  ';
    const lineStart = L.src.lastIndexOf('\n', endOff - 1) + 1;
    if (/^[ \t]*$/.test(L.src.slice(lineStart, endOff))) {
      return { src: L.src, off: lineStart, text: ind + reindent(html, ind) + '\n', start: lineStart + ind.length };
    }
    return { src: L.src, off: endOff, text: '\n' + ind + reindent(html, ind) + '\n' + own, start: endOff + 1 + ind.length };
  }
  const R = range(file, idxPath);
  const ind = indentAt(R.src, R.s);
  if (where === 'before') return { src: R.src, off: R.s, text: reindent(html, ind) + '\n' + ind, start: R.s };
  if (where === 'after') return { src: R.src, off: R.e, text: '\n' + ind + reindent(html, ind), start: R.e + 1 + ind.length };
  throw new Error('where must be before, after or append');
}

/** Source range to delete for an element, taking its whole line when it sits alone on one. */
function cutRange(src, s, e) {
  const ls = src.lastIndexOf('\n', s - 1) + 1;
  let le = src.indexOf('\n', e); if (le === -1) le = src.length;
  if (/^[ \t]*$/.test(src.slice(ls, s)) && /^[ \t]*$/.test(src.slice(e, le))) return [ls, Math.min(le + 1, src.length)];
  return [s, e];
}

function insert(file, idxPath, where, html) {
  const p = plan(file, idxPath, where, html);
  fs.writeFileSync(pagePath(file), p.src.slice(0, p.off) + p.text + p.src.slice(p.off));
  return { file, path: pathAt(file, p.start) };
}
function remove(file, idxPath) {
  const R = range(file, idxPath);
  const [a, b] = cutRange(R.src, R.s, R.e);
  fs.writeFileSync(pagePath(file), R.src.slice(0, a) + R.src.slice(b));
}
const outerOf = (R) => dedent(R.src.slice(R.s, R.e), indentAt(R.src, R.s));
function duplicate(file, idxPath) {
  const R = range(file, idxPath);
  return insert(file, idxPath, 'after', outerOf(R));
}
function move(file, idxPath, to) {
  const R = range(file, idxPath);
  const text = outerOf(R);
  checkFile(to.file); checkPath(to.path);
  if (to.file !== file) {
    const res = insert(to.file, to.path, to.where, text);
    remove(file, idxPath);
    return res;
  }
  const inside = to.path.length >= idxPath.length && idxPath.every((v, i) => v === to.path[i]);
  if (inside) throw new Error("an element can't move inside itself");
  const p = plan(file, to.path, to.where, text);
  const [a, b] = cutRange(R.src, R.s, R.e);
  let out, start;
  if (p.off >= b) { out = R.src.slice(0, a) + R.src.slice(b, p.off) + p.text + R.src.slice(p.off); start = p.start - (b - a); }
  else if (p.off <= a) { out = R.src.slice(0, p.off) + p.text + R.src.slice(p.off, a) + R.src.slice(b); start = p.start; }
  else throw new Error("an element can't move inside itself");
  fs.writeFileSync(pagePath(file), out);
  return { file, path: pathAt(file, start) };
}
function shift(file, idxPath, dir) {
  if (!idxPath.length) throw new Error('select an element first');
  const L = locate(file, idxPath.slice(0, -1));
  const sibs = elementsOf(L.node);
  const i = idxPath.at(-1), j = dir === 'up' ? i - 1 : i + 1;
  if (j < 0 || j >= sibs.length || !sibs[j].sourceCodeLocation) throw new Error(dir === 'up' ? 'already first' : 'already last');
  return move(file, idxPath, { file, path: [...idxPath.slice(0, -1), j], where: dir === 'up' ? 'before' : 'after' });
}

/** The source range of an element's inner text, or an error saying why it can't be typed in. */
function innerRange(file, idxPath) {
  const { src, map, loc } = locate(file, idxPath);
  if (!loc.endTag) throw new Error('this element has no inner text');
  const a = loc.startTag.endOffset, b = loc.endTag.startOffset;
  const tok = tokenInside(map, a, b);
  if (tok) throw new Error(`this text is filled from book.config.json (${tok.token}); change it under Book details`);
  const sa = toSrc(map, a), sb = toSrc(map, b);
  if (sa === null || sb === null) throw new Error('this element starts inside a placeholder');
  return { src, sa, sb };
}
function editInner(file, idxPath, innerHTML) {
  const { src, sa, sb } = innerRange(file, idxPath);
  fs.writeFileSync(pagePath(file), src.slice(0, sa) + safeHtml(innerHTML) + src.slice(sb));
}
function editAttr(file, idxPath, name, value) {
  if (!/^[a-z][a-z-]*$/.test(name)) throw new Error('bad attribute name');
  if (value !== null) checkAttr(name, value);
  const { src, map, loc } = locate(file, idxPath);
  const tag = loc.startTag;
  const attr = loc.attrs && loc.attrs[name];
  const esc = String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
  let sa, sb, text;
  if (attr) {
    sa = toSrc(map, attr.startOffset); sb = toSrc(map, attr.endOffset);
    text = value === null ? '' : `${name}="${esc}"`;
    if (value === null && sa !== null && /[ \t]/.test(src[sa - 1])) sa--; // take the space before it too
  } else {
    if (value === null) return;
    const end = toSrc(map, tag.endOffset);
    const close = end - (src.slice(end - 2, end) === '/>' ? 2 : 1);
    sa = sb = close;
    text = ` ${name}="${esc}"`;
  }
  if (sa === null || sb === null) throw new Error('this attribute sits inside a placeholder');
  fs.writeFileSync(pagePath(file), src.slice(0, sa) + text + src.slice(sb));
}
const TAGS = ['p', 'h2', 'h3', 'span', 'div', 'figcaption'];
function retag(file, idxPath, tag) {
  if (!TAGS.includes(tag)) throw new Error(`can't turn this into <${tag}>`);
  const R = range(file, idxPath);
  if (!R.loc.endTag) throw new Error("this element can't change type");
  const old = R.node.tagName;
  if (old === tag) return;
  const es = toSrc(R.map, R.loc.endTag.startOffset);
  let src = R.src;
  src = src.slice(0, es) + `</${tag}>` + src.slice(es + old.length + 3);
  src = src.slice(0, R.s + 1) + tag + src.slice(R.s + 1 + old.length);
  fs.writeFileSync(pagePath(file), src);
}

/* ---------- find and replace ----------
   Searches the text between tags in every page file: never tags, attributes, comments or
   {{placeholders}} (text filled from book.config.json is changed under Book details instead).
   The query is matched against the HTML source, so it is HTML-encoded first, and any run of
   spaces in it also matches a line break and indentation in the source. */
const encodeText = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const decodeText = (s) => s.replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
function finder(q, caseSensitive) {
  const words = encodeText(String(q || '').trim()).split(/\s+/).filter(Boolean);
  if (!words.length) throw new Error('type something to find');
  if (words.join(' ').length > 200) throw new Error('that search is too long');
  return new RegExp(words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+'), caseSensitive ? 'g' : 'gi');
}
/** Every match in one page file: { s, e } in the source, the element around it and a snippet. */
function matchesIn(file, re) {
  const { src, map, root } = parsePage(file);
  const out = [];
  const walk = (node, p) => {
    if (['script', 'style', 'template', 'svg'].includes(node.tagName)) return;
    let i = 0;
    for (const c of node.childNodes || []) {
      if (c.tagName) { walk(c, [...p, i++]); continue; }
      if (c.nodeName !== '#text' || !c.sourceCodeLocation) continue;
      const { startOffset: a, endOffset: b } = c.sourceCodeLocation;
      // Split the text around any placeholder inside it; only the parts written in the page are searched
      const cuts = [a, ...map.filter((r) => r.outStart >= a && r.outEnd <= b).flatMap((r) => [r.outStart, r.outEnd]), b];
      for (let k = 0; k < cuts.length; k += 2) {
        const sa = toSrc(map, cuts[k]), sb = toSrc(map, cuts[k + 1]);
        if (sa === null || sb === null || sb <= sa) continue;
        const text = src.slice(sa, sb);
        for (const m of text.matchAll(re)) {
          if (!m[0]) continue;
          const s = sa + m.index, e = s + m[0].length;
          const clean = (t) => decodeText(t).replace(/\s+/g, ' ');
          const before = (s - 50 > sa ? '…' : '') + clean(src.slice(Math.max(sa, s - 50), s)).trimStart();
          const after = clean(src.slice(e, Math.min(sb, e + 50))).trimEnd() + (e + 50 < sb ? '…' : '');
          out.push({ file, path: p, s, e, before, match: clean(m[0]), after });
        }
      }
    }
  };
  walk(root, []);
  return out;
}
/** Find and replace look through the tab the person is in: the book's pages, or one tab's. */
const scope = (tab) => (validTabId(tab) ? tabFiles(tab) : pageFiles());
function find(q, caseSensitive, tab) {
  const re = finder(q, caseSensitive);
  const results = scope(tab).flatMap((f) => matchesIn(f, re).map(({ s, e, ...m }, index) => ({ ...m, index })));
  return { results: results.slice(0, 500), total: results.length };
}
function replace(q, withText, caseSensitive, file, index, tab) {
  const re = finder(q, caseSensitive);
  const rep = encodeText(withText ?? '');
  let count = 0;
  for (const f of file ? [file] : scope(tab)) {
    let found = matchesIn(f, re);
    if (index != null) found = found.filter((m, i) => i === index);
    if (!found.length) continue;
    let src = fs.readFileSync(pagePath(f), 'utf8');
    for (const m of found.reverse()) src = src.slice(0, m.s) + rep + src.slice(m.e);
    fs.writeFileSync(pagePath(f), src);
    count += found.length;
  }
  if (!count) throw new Error('no matches to replace (has the text changed?)');
  return { count };
}

/* ---------- pages ---------- */
const isBody = (f) => /^p\d+/.test(f);
const slugOf = (f) => f.replace(/^p\d+-?/, '').replace(/\.html$/, '') || 'page';
/** Writes the body pages in this order as p01-…, p02-…; `list` holds { slug, content }. */
function writeBody(list) {
  for (const f of pageFiles().filter(isBody)) fs.rmSync(pagePath(f));
  const used = new Set();
  const names = list.map(({ slug }, i) => {
    let s = slug, n = 2;
    while (used.has(s)) s = `${slug}-${n++}`;
    used.add(s);
    return `p${String(i + 1).padStart(2, '0')}-${s}.html`;
  });
  list.forEach((p, i) => fs.writeFileSync(pagePath(names[i]), p.content));
  return names;
}
const bodyList = () => pageFiles().filter(isBody).map((f) => ({ file: f, slug: slugOf(f), content: fs.readFileSync(pagePath(f), 'utf8') }));
function blankPage(after) {
  // A continuation page for whatever section the page before it is in
  let section = 'Section';
  if (after) {
    const src = fs.readFileSync(pagePath(after), 'utf8');
    const marks = [...src.matchAll(/<span class="rh-section">([^<]*)<\/span>|<h1 data-section="([IVX]+)">([^<]*)<\/h1>/g)];
    const m = marks.at(-1);
    if (m) section = m[1] ? m[1].trim() : `${m[2]}. ${m[3].trim()}`;
  }
  return `<!-- ${section}: new page -->
<section class="page body">
  <header class="running-head">
    <span class="rh-section">${section}</span>
    <span class="rh-sub">Continued</span>
  </header>
  <p>Start writing here. Add text, photos, charts and layouts from the panel on the left.</p>
</section>
`;
}
function pageOp({ op, file, index }) {
  const list = bodyList();
  const i = list.findIndex((p) => p.file === file);
  if (op === 'add') {
    const at = i === -1 ? 0 : i + 1; // after the current page; first body page when on the title or contents
    list.splice(at, 0, { slug: 'new-page', content: blankPage(i === -1 ? null : file) });
    return { file: writeBody(list)[at] };
  }
  if (i === -1) throw new Error('the title page and table of contents stay where they are');
  if (op === 'duplicate') {
    list.splice(i + 1, 0, { slug: list[i].slug + '-copy', content: list[i].content });
    return { file: writeBody(list)[i + 1] };
  }
  if (op === 'remove') {
    if (list.length === 1) throw new Error('the book needs at least one body page');
    list.splice(i, 1);
    const names = writeBody(list);
    return { file: names[Math.min(i, names.length - 1)] };
  }
  if (op === 'move') {
    const to = Math.max(0, Math.min(list.length - 1, +index));
    const [p] = list.splice(i, 1);
    list.splice(to, 0, p);
    return { file: writeBody(list)[to] };
  }
  throw new Error('unknown page operation');
}

/* ---------- page tracker: who has each page and how far along it is (docs/page-tracker.json) ----------
   Rows are keyed by the page's name without its number, so they follow a page when pages are reordered. */
const STATUSES = ['todo', 'doing', 'review', 'done'];
const STATUS_WORDS = { todo: 'not started', doing: 'in progress', review: 'ready for review', done: 'done' };
const trackerKey = (file) => file.replace(/^p?\d+-?/, '').replace(/\.html$/, '') || file;
const cleanName = (s) => String(s ?? '').replace(/[<>"\\\x00-\x1f]/g, '').trim().slice(0, 30);
function readTracker() {
  let saved = {};
  try { saved = JSON.parse(fs.readFileSync(TRACKER, 'utf8')); } catch {}
  return Object.fromEntries(pageFiles().map((f) => {
    const row = saved[trackerKey(f)] || {};
    return [f, { owner: cleanName(row.owner), status: STATUSES.includes(row.status) ? row.status : 'todo' }];
  }));
}
/** One page per line with a blank line between, so git merges two people's changes to neighbouring pages. */
function writeTracker(byFile) {
  const rows = Object.entries(byFile).map(([f, v]) => `  ${JSON.stringify(trackerKey(f))}: ${JSON.stringify({ owner: v.owner, status: v.status })}`);
  const text = '{\n' + rows.join(',\n\n') + '\n}\n';
  if (read(TRACKER) !== text) { fs.mkdirSync(path.dirname(TRACKER), { recursive: true }); fs.writeFileSync(TRACKER, text); }
}
function setTracker(file, patch) {
  const t = readTracker();
  if (!t[file]) throw bad('unknown page');
  if (patch.status !== undefined) { if (!STATUSES.includes(patch.status)) throw bad('unknown status'); t[file].status = patch.status; }
  if (patch.owner !== undefined) t[file].owner = cleanName(patch.owner);
  writeTracker(t);
  return t;
}

/* ---------- charts ---------- */
const CHART_TYPES = ['bar', 'hbar', 'donut', 'line', 'stacked'];
const SAMPLE_FOR = { bar: 'sample-visit-frequency', hbar: 'sample-loyalty-drivers', donut: 'sample-program-interest', line: 'sample-repeat-trend', stacked: 'sample-satisfaction' };
const charts = () => Object.fromEntries(chartFiles().map((f) => {
  try { return [path.basename(f, '.json'), JSON.parse(fs.readFileSync(f, 'utf8'))]; } catch { return [path.basename(f, '.json'), null]; }
}));
function validChart(d) {
  if (!d || !CHART_TYPES.includes(d.type)) throw new Error('chart type must be one of ' + CHART_TYPES.join(', '));
  if (!Array.isArray(d.labels) || !Array.isArray(d.series) || !d.series.length) throw new Error('a chart needs labels and at least one series');
  for (const s of d.series) {
    if (!Array.isArray(s.values) || s.values.length !== d.labels.length) throw new Error(`series "${s.name}" needs one value per label`);
    if (s.values.some((v) => typeof v !== 'number' || !isFinite(v))) throw new Error(`series "${s.name}" has a value that isn't a number`);
  }
  return d;
}
function writeChart(name, data) {
  if (!/^[a-z0-9][\w-]*$/i.test(name)) throw new Error('chart names use letters, numbers and dashes');
  fs.mkdirSync(CHARTS, { recursive: true });
  fs.writeFileSync(path.join(CHARTS, name + '.json'), JSON.stringify(validChart(data), null, 2) + '\n');
}
function newChart(type) {
  if (!CHART_TYPES.includes(type)) throw new Error('unknown chart type');
  const data = JSON.parse(fs.readFileSync(path.join(SAMPLES, SAMPLE_FOR[type] + '.json'), 'utf8'));
  data.caption = 'Sample data: replace with your survey results';
  const have = charts();
  let n = 1; while (have[`${type}-chart-${n}`]) n++;
  const name = `${type}-chart-${n}`;
  writeChart(name, data);
  return name;
}

/* ---------- tokens, config, images, outputs ---------- */
function readTokens() {
  const css = fs.readFileSync(TOKENS, 'utf8');
  const out = [];
  let group = '';
  for (const line of css.split('\n')) {
    const g = line.match(/^\s*\/\*\s*([^*].*?)\s*(?:\*\/|$)/);
    if (g && !/^-/.test(g[1]) && !line.includes('--')) group = g[1].replace(/[:(\[,].*$/, '').trim();
    for (const m of line.matchAll(/(--[\w-]+)\s*:\s*([^;]+);[ \t]*(?:\/\*\s*(.*?)\s*\*\/)?/g)) out.push({ name: m[1], value: m[2].trim(), note: (m[3] || '').trim(), group });
  }
  return out;
}
function writeToken(name, value) {
  value = String(value ?? '').trim();
  if (!/^--[\w-]+$/.test(name) || !value || value.length > 200 || /[;{}<>\\\n\r]|\/\*|\*\/|@import|url\s*\(|expression\s*\(/i.test(value)) throw new Error('that value can\'t be used in the brand kit');
  const css = fs.readFileSync(TOKENS, 'utf8');
  const re = new RegExp(`(${name.replace(/[-]/g, '\\-')}\\s*:\\s*)([^;]+)(;)`);
  if (!re.test(css)) throw new Error(`token ${name} not found`);
  fs.writeFileSync(TOKENS, css.replace(re, (m, a, b, c) => a + value + c));
}
function writeConfig(key, value) {
  const cfg = JSON.parse(fs.readFileSync(CONFIG, 'utf8'));
  if (!Object.hasOwn(cfg, key) || typeof cfg[key] === 'object' && !Array.isArray(cfg[key])) throw new Error(`cannot edit ${key} here`);
  value = String(value ?? '');
  if (value.length > 2000 || /<\s*\/?\s*script|<\s*iframe|\bon\w+\s*=|javascript:/i.test(value)) throw new Error('that text can\'t be used here');
  cfg[key] = Array.isArray(cfg[key]) ? value.split('\n').map((s) => s.trim()).filter(Boolean) : value;
  fs.writeFileSync(CONFIG, JSON.stringify(cfg, null, 2) + '\n');
}
const OPT = path.join(SRC, 'assets/images/optimized');
const builtName = (f) => {
  const base = f.replace(/\.[^.]+$/, '');
  return 'assets/images/' + (/\.svg$/i.test(f) ? f : fs.existsSync(path.join(OPT, base + '.png')) ? base + '.png' : base + '.jpg');
};
/** The photo library: each photo with its marks (folder, "might use", made by an AI) and the pages it is on. */
function images() {
  const meta = notes.readPhotoMeta(), use = notes.photoUse();
  return fs.readdirSync(RAW_IMAGES).filter((f) => !f.startsWith('.') && /\.(jpe?g|png|webp|heic|tiff?|svg)$/i.test(f)).sort().map((f) => {
    const built = builtName(f), m = meta.photos[f] || {};
    return { raw: f, built, folder: m.folder || '', maybe: !!m.maybe, ai: !!m.ai, note: m.note || '', usedOn: use.get(built) || [], placeholder: notes.isPlaceholder(f) };
  });
}
/** What has been exported so far: the book's files, then each tab's (those carry `tab` and `kind`). */
function outputs() {
  const cfg = config(), name = cfg.outputName || 'DECA-Book';
  const seen = (f, extra = {}) => (fs.existsSync(path.join(DIST, f)) ? [{ file: f, size: mb(fs.statSync(path.join(DIST, f)).size), when: fs.statSync(path.join(DIST, f)).mtime, ...extra }] : []);
  return [
    ...[`${name}.pdf`, `${name}-compact.pdf`, `${name}.pptx`, `${name}-Canva-Kit.zip`].flatMap((f) => seen(f)),
    ...listTabs().flatMap((t) => Object.entries(TAB_TASKS).flatMap(([kind, k]) => seen(tabOutputBase(cfg, t) + k.ext, { tab: t.id, kind }))),
  ];
}

/* ---------- http helpers ---------- */
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.pdf': 'application/pdf', '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation', '.zip': 'application/zip' };
const json = (res, code, data) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); res.end(JSON.stringify(data)); };
const readJson = (req) => new Promise((ok, no) => {
  let s = '';
  req.on('data', (c) => { s += c; if (s.length > 2_000_000) { no(new HttpError(413, 'too large')); req.destroy(); } });
  req.on('end', () => { try { ok(s ? JSON.parse(s) : {}); } catch { no(bad('bad request')); } });
  req.on('error', no);
});
/** Serves a file from inside `dir` only. An SVG someone uploaded is sent as a picture that cannot run scripts. */
function serve(res, dir, rel) {
  const file = path.resolve(dir, '.' + path.sep + rel);
  if (!file.startsWith(path.resolve(dir) + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end('not found'); }
  const ext = path.extname(file).toLowerCase();
  const head = { 'Content-Type': TYPES[ext] || 'application/octet-stream', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };
  if (ext === '.svg') head['Content-Security-Policy'] = "default-src 'none'; style-src 'unsafe-inline'; sandbox";
  res.writeHead(200, head);
  fs.createReadStream(file).pipe(res);
}
/** A request made on the host computer itself (not through the team link or the Wi-Fi address). */
const isLocal = (req) => /^(::1|127\.|::ffff:127\.)/.test(req.socket.remoteAddress || '') && !req.headers['x-forwarded-for'] && !req.headers['cf-connecting-ip'];
const lower = (s) => s.charAt(0).toLowerCase() + s.slice(1);
/** "Edit text" -> "edited text": how a change reads in the activity list and in the GitHub history. */
const PAST = { Edit: 'edited', Change: 'changed', Add: 'added', Delete: 'deleted', Duplicate: 'duplicated', Move: 'moved', Replace: 'replaced', Update: 'updated' };
const past = (label) => { const [first, ...rest] = String(label).split(' '); return PAST[first] ? [PAST[first], ...rest].join(' ') : `changed ${lower(String(label))}`; };
const pageName = (file) => { const inTab = tabPageName(file); if (inTab) return inTab; const m = /^p(\d+)/.exec(file); return m ? `page ${+m[1]}` : /title/.test(file) ? 'the title page' : /contents/.test(file) ? 'the contents page' : file.replace(/\.html$/, ''); };

export async function startStudio({ port = 4321, host = '127.0.0.1', live = null, log = console.log } = {}) {
  const boot = crypto.randomUUID();

  /* ---------- events: long-poll, which works through any tunnel ---------- */
  let seq = 0;
  const backlog = [];
  const waiters = new Set();
  const emit = (type, data = {}) => {
    backlog.push({ id: ++seq, type, data });
    if (backlog.length > 400) backlog.shift();
    for (const w of [...waiters]) w();
  };

  /* ---------- page versions: was a page changed by someone else since a browser last drew it? ---------- */
  const hashOf = (text) => (text == null ? null : crypto.createHash('sha1').update(text).digest('hex').slice(0, 12));
  const fileLog = new Map(); // page file -> [{ rev, cid }], oldest first; cid null = changed outside the studio
  function noteRev(file, cid) {
    const rev = hashOf(read(pagePath(file)));
    let l = fileLog.get(file);
    if (!l) fileLog.set(file, (l = []));
    if (l.at(-1)?.rev !== rev) { l.push({ rev, cid }); if (l.length > 80) l.shift(); }
    return rev;
  }
  const currentRevs = () => Object.fromEntries(allFiles().map((f) => [f, noteRev(f, null)]));
  /** Is the page still as this browser drew it, apart from this person's own changes since? */
  function revOk(file, rev, cid) {
    if (noteRev(file, null) === rev) return true;
    const l = fileLog.get(file);
    const i = l.findLastIndex((e) => e.rev === rev);
    return i !== -1 && !!cid && l.slice(i + 1).every((e) => e.cid === cid);
  }
  /** Refuses a change aimed at a position in a page that others have changed since this browser drew it. */
  function guardRev(file, rev, cid) {
    if (!rev) return;
    checkFile(file);
    if (!revOk(file, rev, cid)) throw new HttpError(409, 'This page was just changed by someone else, so that was not applied. Your view is refreshing: try again in a moment.', { stale: true });
  }

  /* ---------- people ---------- */
  const people = new Map(); // tab id -> { cid, name, page, sel, editing, seen }
  const peopleList = () => [...people.values()].map(({ cid, name, page, sel, editing }) => ({ cid, name, page, sel, editing }));
  const sameEl = (a, b) => a && b && a.file === b.file && a.path.join('.') === b.path.join('.');
  const touch = (cid, name, page) => {
    if (!cid || typeof cid !== 'string' || cid.length > 64) return null;
    let p = people.get(cid);
    const fresh = !p;
    if (!p) { p = { cid, name, page: null, sel: null, editing: null, seen: 0 }; people.set(cid, p); }
    const moved = page !== undefined && (page || null) !== p.page;
    if (page !== undefined) p.page = page || null;
    p.name = name; p.seen = Date.now();
    if (fresh || moved) emit('presence', { people: peopleList() });
    return p;
  };
  const lockedBy = (el, cid) => [...people.values()].find((p) => p.cid !== cid && sameEl(p.editing, el));
  /** Refuses to take away something (or what it sits in) while a teammate is typing in it. */
  const notTypedIn = (b, cid) => {
    const p = [...people.values()].find((x) => x.cid !== cid && x.editing && x.editing.file === b.file && (b.path || []).every((v, i) => x.editing.path[i] === v));
    if (p) throw new HttpError(423, `${p.name} is typing in this right now.`);
  };
  const sweep = setInterval(() => {
    let gone = false;
    for (const [cid, p] of people) if (Date.now() - p.seen > 45000) { people.delete(cid); gone = true; }
    if (gone) emit('presence', { people: peopleList() });
    for (const [cid, x] of histories) if (Date.now() - x.seen > 12 * 3600_000) histories.delete(cid);
  }, 10000);

  /* ---------- rebuild on change ---------- */
  let timer = null, building = false, again = false, builtRevs = {};
  async function rebuild() {
    if (building) { again = true; return; }
    building = true;
    const revs = currentRevs(); // the built page is at least this new
    try { await build({ quiet: true, clean: false }); builtRevs = revs; emit('reload', { revs, pages: pageFiles(), tabs: listTabs() }); }
    catch (e) { emit('log', { text: '✗ build failed: ' + e.message }); emit('buildError', { message: e.message }); }
    building = false;
    if (again) { again = false; rebuild(); }
  }
  const schedule = () => { clearTimeout(timer); timer = setTimeout(rebuild, 120); live?.sync.kick(); };
  const rebuildNow = async () => { clearTimeout(timer); await rebuild(); };
  const docTimers = {};
  const watchers = [
    fs.watch(SRC, { recursive: true }, (ev, name) => { if (name && !/assets[\\/]images[\\/]optimized/.test(name)) schedule(); }),
    fs.watch(ROOT, (ev, name) => { if (name === 'book.config.json') schedule(); }),
    // the tracker also changes when a Claude session's work is merged in
    // (comments and the photo library's marks live in docs/ too, and change the same way)
    fs.watch(path.join(ROOT, 'docs'), { recursive: true }, (ev, name) => {
      const n = String(name || '').replace(/\\/g, '/');
      const kind = n === 'page-tracker.json' ? 'tracker' : n.startsWith('comments') ? 'comments' : n === 'photos.json' ? 'photos' : null;
      if (!kind) return;
      clearTimeout(docTimers[kind]);
      docTimers[kind] = setTimeout(() => emit(kind, kind === 'tracker' ? { tracker: readTracker() } : kind === 'comments' ? { comments: notes.readComments() } : { images: images(), folders: notes.readPhotoMeta().folders }), 200);
      live?.sync.kick();
    }),
  ];

  /* ---------- undo / redo ----------
     Every studio change runs inside mutate(): the tracked files are read before and after, and the
     files that differ become one history entry for the person who made it. Undo puts the "before"
     text back, but only if nobody (a teammate, VS Code, a merge) changed those files since. */
  const histories = new Map(); // tab id -> { undo, redo, seen }
  const hist = (cid) => {
    const k = cid || '-';
    let x = histories.get(k);
    if (!x) histories.set(k, (x = { undo: [], redo: [], seen: 0 }));
    x.seen = Date.now();
    return x;
  };
  const historyState = (cid) => { const x = hist(cid); return { undo: x.undo.at(-1)?.label ?? null, redo: x.redo.at(-1)?.label ?? null }; };
  const pagesIn = (changes) => changes.map((c) => fileOf(c.file)).filter(Boolean);
  const relFiles = (changes) => changes.map((c) => path.relative(ROOT, c.file).replace(/\\/g, '/'));
  function mutate(ctx, label, fn) {
    currentRevs(); // anything changed outside the studio is noted as such before this change is
    const before = snapshot();
    let result;
    try { result = fn(); }
    catch (e) { const now = snapshot(); restore(before, new Set([...before.keys(), ...now.keys()])); throw e; }
    const after = snapshot();
    const changes = [];
    for (const k of new Set([...before.keys(), ...after.keys()])) {
      const b = before.get(k) ?? null, a = after.get(k) ?? null;
      if (a !== b) changes.push({ file: k, before: b, after: a });
    }
    if (changes.length) {
      const x = hist(ctx.cid);
      x.undo.push({ label, changes });
      if (x.undo.length > 200) x.undo.shift();
      x.redo = [];
      for (const f of pagesIn(changes)) if (fs.existsSync(pagePath(f))) noteRev(f, ctx.cid || null);
    }
    return { result, changes };
  }
  function step(ctx, dir) {
    const x = hist(ctx.cid), from = dir === 'undo' ? x.undo : x.redo, to = dir === 'undo' ? x.redo : x.undo;
    const entry = from.pop();
    if (!entry) throw new Error(`nothing to ${dir}`);
    const want = dir === 'undo' ? 'after' : 'before';
    const moved = entry.changes.find((c) => read(c.file) !== c[want]);
    if (moved) {
      from.push(entry);
      throw new HttpError(409, `${path.relative(ROOT, moved.file).replace(/\\/g, '/')} was changed by someone else after that, so "${entry.label}" can't be ${dir === 'undo' ? 'undone' : 'redone'} safely`);
    }
    currentRevs();
    for (const c of entry.changes) {
      const v = dir === 'undo' ? c.before : c.after;
      if (v === null) takeAway(c.file); else putBack(c.file, v);
    }
    for (const f of pagesIn(entry.changes)) if (fs.existsSync(pagePath(f))) noteRev(f, ctx.cid || null);
    to.push(entry);
    return { label: entry.label, changes: entry.changes };
  }
  /** Runs a change. In the live workspace: one at a time with the GitHub sync, then noted for the next save. */
  async function change(ctx, label, fn, verb = past) {
    const run = () => (typeof fn === 'function' ? mutate(ctx, label, fn) : step(ctx, fn.step));
    const out = live ? await live.sync.lock(async () => run()) : run();
    if (out.changes.length) {
      if (out.changes.some((c) => c.file === TRACKER || c.before === null || c.after === null)) emit('tracker', { tracker: readTracker() });
      if (live) {
        const pages = pagesIn(out.changes);
        const what = verb(out.label || label) + (pages.length && pages.length <= 3 ? ` on ${shortList(pages.map(pageName))}` : '');
        live.sync.note(ctx.user.name, what);
        live.sync.act('save', ctx.user.name, what, { files: relFiles(out.changes) });
      }
    }
    return out.result ?? { label: out.label };
  }

  /** A change to the team's notes (comments, photo folders): saved and shared like any other change, but not an undo step. */
  async function aside(ctx, what, fn) {
    const out = live ? await live.sync.lock(async () => fn()) : fn();
    if (live && what) { live.sync.note(ctx.user.name, what); live.sync.act('save', ctx.user.name, what); }
    return out;
  }

  /* ---------- team chat (live only). Kept on the host computer, never sent to GitHub ---------- */
  const chatFile = path.join(ROOT, '.live', 'chat.jsonl');
  let chat = [];
  if (live) try { chat = fs.readFileSync(chatFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).slice(-500); } catch {}
  const lastSaid = new Map();
  function say(user, text) {
    text = String(text || '').replace(/[\x00-\x08\x0b-\x1f]/g, '').trim().slice(0, 600);
    if (!text) throw bad('Type a message first.');
    if (Date.now() - (lastSaid.get(user.name) || 0) < 500) throw new HttpError(429, 'Slow down a little.');
    lastSaid.set(user.name, Date.now());
    const msg = { id: crypto.randomUUID(), at: new Date().toISOString(), who: user.name, text };
    chat.push(msg); if (chat.length > 500) chat.shift();
    fs.mkdirSync(path.dirname(chatFile), { recursive: true });
    fs.appendFileSync(chatFile, JSON.stringify(msg) + '\n');
    emit('chat', { msg });
    return msg;
  }

  /** A Claude session claimed or released a page: the tracker moves along. Returns what it did, if anything. */
  function autoTracker(event, file, name) {
    const page = file.replace(/^src\/pages\//, '');
    const t = readTracker();
    if (!t[page]) return null;
    const was = JSON.stringify(t[page]);
    if (event === 'claim') { if (t[page].status === 'todo') t[page].status = 'doing'; if (!t[page].owner) t[page].owner = cleanName(name); }
    else if (event === 'release' && t[page].status === 'doing' && t[page].owner === cleanName(name)) t[page].status = 'review';
    if (JSON.stringify(t[page]) === was) return null;
    writeTracker(t);
    return `marked ${pageName(page)} as ${STATUS_WORDS[t[page].status]}`;
  }

  /* ---------- uploads and exports ---------- */
  async function receive(req, name) {
    const ext = path.extname(name).toLowerCase();
    if (!/^\.(jpe?g|png|webp|heic|tiff?|svg)$/.test(ext)) throw new Error('upload a JPG, PNG, WebP, HEIC, TIFF or SVG image');
    const chunks = []; let size = 0;
    for await (const c of req) { size += c.length; if (size > 60 * 1024 * 1024) throw new HttpError(413, 'that image is over 60 MB'); chunks.push(c); }
    const data = Buffer.concat(chunks);
    if (!data.length) throw bad('that file is empty');
    if (ext === '.svg' && /<script|\son\w+\s*=|javascript:/i.test(data.toString('utf8'))) throw bad("that SVG contains code, so it can't be used");
    return { ext, data };
  }
  async function store(name, { ext, data }) {
    const base = path.basename(name, path.extname(name)).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'photo';
    let file = base + ext, n = 2;
    const taken = (f) => fs.readdirSync(RAW_IMAGES).some((x) => x.replace(/\.[^.]+$/, '') === f.replace(/\.[^.]+$/, ''));
    while (taken(file)) file = `${base}-${n++}${ext}`;
    fs.writeFileSync(path.join(RAW_IMAGES, file), data);
    // Same rule as optimize-images.mjs: PNG/WebP with transparency stay PNG, everything else becomes JPEG
    let built = 'assets/images/' + (ext === '.svg' ? file : file.replace(/\.[^.]+$/, '.jpg'));
    if (/\.(png|webp)$/.test(ext)) {
      const sharp = (await import('sharp')).default;
      if ((await sharp(path.join(RAW_IMAGES, file)).metadata()).hasAlpha) built = built.replace(/\.jpg$/, '.png');
    }
    await rebuildNow();
    return { raw: file, built };
  }
  let running = null;
  function run(task) {
    if (!Object.hasOwn(TASKS, task)) throw new Error('unknown task');
    if (running) throw new HttpError(409, `${TASKS[running]} is still running`);
    running = task;
    emit('log', { text: `▶ ${TASKS[task]}…`, start: true, task });
    // Through a shell so Windows finds npm.cmd (task is one of the fixed TASKS keys, checked above)
    const child = spawn(`npm run ${task} --silent`, { cwd: ROOT, env: process.env, shell: true, windowsHide: true });
    const relay = (chunk) => chunk.toString().split(/\r?\n/).filter((l) => l.trim()).forEach((text) => emit('log', { text }));
    child.stdout.on('data', relay); child.stderr.on('data', relay);
    const finish = (code) => { if (running !== task) return; running = null; emit('done', { task, code, outputs: outputs() }); };
    child.on('error', (e) => { emit('log', { text: `✗ ${e.message}` }); finish(1); });
    child.on('close', finish);
  }

  /** Downloads of a tab: its PDF, PowerPoint, film file or pictures. One export runs at a time, as for the book. */
  function runTab(id, kind) {
    const tab = readTab(id);
    if (!tab || !Object.hasOwn(TAB_TASKS, kind)) throw new Error('unknown download');
    if (running) throw new HttpError(409, `${TASKS[running] || 'A download'} is still running`);
    const task = `tab:${id}:${kind}`, label = `${tab.name}: ${TAB_TASKS[kind].label}`;
    running = task;
    emit('log', { text: `▶ ${label}…`, start: true, task });
    // no shell: the tab's id and the kind were checked above, and are passed as arguments
    const child = spawn(process.execPath, [path.join(ROOT, 'scripts', 'export-tab.mjs'), id, kind], { cwd: ROOT, env: process.env, windowsHide: true });
    const relay = (chunk) => chunk.toString().split(/\r?\n/).filter((l) => l.trim()).forEach((text) => emit('log', { text }));
    child.stdout.on('data', relay); child.stderr.on('data', relay);
    const finish = (code) => { if (running !== task) return; running = null; emit('done', { task, code, outputs: outputs() }); };
    child.on('error', (e) => { emit('log', { text: `✗ ${e.message}` }); finish(1); });
    child.on('close', finish);
  }

  function state(ctx) {
    const cfg = config();
    const editable = Object.fromEntries(Object.entries(cfg).filter(([, v]) => typeof v === 'string' || (Array.isArray(v) && v.every((x) => typeof x === 'string'))));
    return {
      root: ctx.local ? ROOT : null, boot, seq, pages: pageFiles(), tabs: listTabs(), shapes: SHAPES, tabTasks: TAB_TASKS, config: editable, title: cfg.projectTitle, business: cfg.business,
      tokens: readTokens(), images: images(), photoFolders: notes.readPhotoMeta().folders, comments: notes.readComments(), charts: charts(), chartTypes: CHART_TYPES,
      outputs: outputs(), tasks: TASKS, running, limit: cfg.limits.pdfMegabytes, bodyLimit: cfg.limits.bodyPages,
      history: historyState(ctx.cid), revs: builtRevs, people: peopleList(), tracker: readTracker(), statuses: STATUSES,
      live: live ? { me: ctx.user.name, branch: live.sync.cfg.branch, link: live.sync.link } : null,
    };
  }

  /* ---------- POST /api/<name> ----------
     Each change is one undo step; `sel` in the answer is where the element is now.
     `rev` (and `toRev`) say which version of the page the browser was looking at. */
  const el = (b) => ({ file: b.file, path: b.path });
  const at = (ctx, b) => { guardRev(b.file, b.rev, ctx.cid); return b; };
  const ACTIONS = {
    edit: async (b, ctx) => {
      const other = lockedBy(el(b), ctx.cid);
      if (other) throw new HttpError(423, `${other.name} is editing this right now.`);
      await change(ctx, 'Edit text', () => {
        let where;
        try { where = anchorText(b.file, b.path, b.guard); }
        catch (e) {
          // The words differ, but nobody else has touched the page since this browser drew it: the position is still right
          if (!b.rev || !revOk(b.file, b.rev, ctx.cid)) throw e;
          where = b.path;
        }
        editInner(b.file, where, b.innerHTML);
      });
      if (ctx.me?.editing) { ctx.me.editing = null; emit('presence', { people: peopleList() }); }
    },
    attr: (b, ctx) => change(ctx, b.label || `Change ${b.name}`, () => editAttr(at(ctx, b).file, b.path, b.name, b.value)),
    attrs: (b, ctx) => change(ctx, b.label || 'Change element', () => { at(ctx, b); for (const [k, v] of Object.entries(b.attrs)) editAttr(b.file, b.path, k, v); }),
    style: (b, ctx) => change(ctx, 'Change text style', () => { at(ctx, b); retag(b.file, b.path, b.tag); editAttr(b.file, b.path, 'class', b.cls || null); return { sel: el(b) }; }),
    insert: (b, ctx) => change(ctx, b.label || 'Add element', () => {
      at(ctx, b);
      let html = b.html;
      if (!b.chart && !String(html ?? '').trim()) throw bad('nothing to add');
      if (b.chart) {
        const name = newChart(b.chart);
        if (b.chartData) writeChart(name, { ...b.chartData, type: b.chart });   // the visual maker sends the chart filled in
        html = `<figure class="chart" data-chart="${name}" data-height="${['1.6', '2.2', '3', '4'].includes(b.height) ? b.height : '2.2'}"></figure>`;
      }
      return { sel: insert(b.file, b.path, b.where, safeHtml(html)) };
    }),
    remove: (b, ctx) => { notTypedIn(b, ctx.cid); return change(ctx, 'Delete element', () => remove(at(ctx, b).file, b.path)); },
    duplicate: (b, ctx) => change(ctx, 'Duplicate element', () => ({ sel: duplicate(at(ctx, b).file, b.path) })),
    move: (b, ctx) => { notTypedIn(b, ctx.cid); return change(ctx, 'Move element', () => { at(ctx, b); guardRev(b.to?.file, b.toRev, ctx.cid); return { sel: move(b.file, b.path, b.to) }; }); },
    shift: (b, ctx) => change(ctx, `Move element ${b.dir === 'up' ? 'up' : 'down'}`, () => ({ sel: shift(at(ctx, b).file, b.path, b.dir) })),
    outer: (b, ctx) => { at(ctx, b); return { html: outerOf(range(b.file, b.path)) }; },
    locate: (b, ctx) => { const l = locate(b.file, b.path); return { line: l.line, rel: relPath(b.file), file: ctx.local ? pagePath(b.file) : null }; },
    page: (b, ctx) => {
      // A page of a tab: its files are renamed inside the tab only, so nothing here waits for a Claude session
      const tab = validTabId(b.tab) ? b.tab : tabOf(b.file || '');
      if (tab) {
        if (!readTab(tab)) throw bad('unknown tab');
        if (b.op === 'remove' && b.file) notTypedIn({ file: b.file, path: [] }, ctx.cid);
        if (b.pages && b.pages.join('|') !== tabFiles(tab).join('|')) throw new HttpError(409, 'The pages were just changed by someone else. Your view is refreshing: try again in a moment.', { stale: true });
        const unit = readTab(tab).unit.toLowerCase();
        return change(ctx, { add: `Add ${unit}`, duplicate: `Duplicate ${unit}`, remove: `Delete ${unit}`, move: `Move ${unit}` }[b.op] || 'Page', () => tabPageOp(tab, b),
          () => ({ add: `added a ${unit}`, duplicate: `duplicated a ${unit}`, remove: `deleted a ${unit}`, move: `moved a ${unit}` }[b.op]) + ` in ${readTab(tab)?.name || tab}`);
      }
      // Reordering renames the page files, so it waits while a Claude session is in the middle of a page
      const busy = live?.sync.activeClaims() || [];
      if (busy.length) throw new HttpError(409, `${[...new Set(busy.map((c) => c.name))].join(' and ')} (a Claude session) is working on a page right now. Pages can be added, moved or removed when it has finished.`);
      if (b.op === 'remove' && b.file) notTypedIn({ file: b.file, path: [] }, ctx.cid);
      if (b.pages && b.pages.join('|') !== pageFiles().join('|')) throw new HttpError(409, 'The pages were just changed by someone else. Your view is refreshing: try again in a moment.', { stale: true });
      return change(ctx, { add: 'Add page', duplicate: 'Duplicate page', remove: 'Delete page', move: 'Move page' }[b.op] || 'Page', () => {
        const out = pageOp(b);
        if (fs.existsSync(TRACKER)) writeTracker(readTracker()); // rows follow their page by name; new pages get one, deleted pages lose theirs
        return out;
      }, () => ({ add: 'added a page', duplicate: 'duplicated a page', remove: 'deleted a page', move: 'moved a page' }[b.op]));
    },
    /* tabs: the presentation and whatever else the team makes beside the book (src/tabs/, see tabs.mjs) */
    tab: async (b, ctx) => {
      if (b.op === 'add') {
        if (!Object.hasOwn(SHAPES, b.shape)) throw bad('unknown shape');
        const pages = b.start === 'book' && b.shape === 'slide' ? await deckFromBook() : null;   // read before the change: it only reads
        const made = await change(ctx, 'Add tab', () => createTab({ name: b.name, shape: b.shape, pages }), () => `added the tab ${String(b.name).slice(0, 40)}`);
        // the editor opens the new tab straight away, so its page has to be built before this answers
        await rebuildNow();
        for (let i = 0; i < 100 && !fs.existsSync(path.join(DIST, `tab-${made.id}.html`)); i++) await new Promise((r) => setTimeout(r, 100));
        return made;
      }
      const tab = readTab(b.id);
      if (!tab) throw bad('unknown tab');
      if (b.op === 'rename') return change(ctx, 'Rename tab', () => renameTab(b.id, b.name), () => `renamed the tab ${tab.name}`);
      if (b.op === 'remove') {
        for (const f of tab.files || tabFiles(b.id)) notTypedIn({ file: f, path: [] }, ctx.cid);
        return change(ctx, 'Delete tab', () => removeTab(b.id), () => `deleted the tab ${tab.name}`);
      }
      throw bad('unknown tab action');
    },
    chart: (b, ctx) => change(ctx, 'Edit chart data', () => writeChart(b.name, b.data)),
    token: (b, ctx) => change(ctx, 'Change brand kit', () => writeToken(b.name, b.value), () => `changed ${String(b.name).replace(/^--/, '')} in the brand kit`),
    config: (b, ctx) => change(ctx, 'Change book details', () => writeConfig(b.key, b.value), () => `changed "${b.key}" in the book details`),
    find: (b) => find(b.q, b.caseSensitive, b.tab),
    replace: (b, ctx) => change(ctx, b.file ? 'Replace text' : 'Replace all', () => { if (b.file) at(ctx, b); return replace(b.q, b.with, b.caseSensitive, b.file, b.index, b.tab); }),
    undo: (b, ctx) => change(ctx, 'Undo', { step: 'undo' }, (l) => `took back "${lower(l)}"`),
    redo: (b, ctx) => change(ctx, 'Redo', { step: 'redo' }, (l) => `redid "${lower(l)}"`),
    run: (b) => (b.tab ? runTab(String(b.tab), String(b.kind)) : run(b.task)),

    /* who is where */
    presence: (b, ctx) => {
      if (!ctx.me) return;
      const sel = b.sel && allFiles().includes(b.sel.file) ? { file: b.sel.file, path: checkPath(b.sel.path) } : null;
      const changed = !sameEl(ctx.me.sel, sel) && (ctx.me.sel || sel);
      ctx.me.sel = sel;
      if (b.page !== undefined) touch(ctx.cid, ctx.user.name, b.page);
      if (changed) emit('presence', { people: peopleList() });
    },
    lock: (b, ctx) => {
      innerRange(checkFile(b.file) && b.file, checkPath(b.path));
      const other = lockedBy(el(b), ctx.cid);
      if (other) throw new HttpError(423, `${other.name} is editing this right now.`);
      if (ctx.me) { ctx.me.editing = el(b); emit('presence', { people: peopleList() }); }
    },
    unlock: (b, ctx) => { if (ctx.me?.editing) { ctx.me.editing = null; emit('presence', { people: peopleList() }); } },

    /* page tracker and chat */
    tracker: async (b, ctx) => {
      checkFile(b.file);
      const patch = {};
      if (b.status !== undefined) patch.status = b.status;
      if (b.owner !== undefined) patch.owner = b.owner;
      const page = pageName(b.file);
      const what = patch.status ? `marked ${page} as ${STATUS_WORDS[patch.status] || patch.status}` : patch.owner ? `put ${cleanName(patch.owner)} on ${page}` : `took the name off ${page}`;
      await change(ctx, 'Update the page tracker', () => { setTracker(b.file, patch); }, () => what);
      return { tracker: readTracker() };
    },
    chat: (b, ctx) => { if (!live) throw bad('chat is part of the live workspace'); return { msg: say(ctx.user, b.text) }; },

    /* comments on the page: a like, a prompt for an AI, or a plan (docs/comments/, one file each) */
    comment: async (b, ctx) => {
      const who = live ? ctx.user.name : '';
      const page = b.file ? pageName(b.file) : 'a page';
      if (b.op === 'add') {
        const c = await aside(ctx, `left a ${notes.KIND_WORDS[b.kind] || 'comment'} on ${page}`, () => notes.addComment({ kind: b.kind, text: b.text, by: who, file: b.file, path: b.path || [], tag: b.tag, quote: b.quote }));
        emit('comments', { comments: notes.readComments() });
        return { comment: c, comments: notes.readComments() };
      }
      if (b.op === 'update') {
        const patch = {};
        for (const k of ['text', 'kind', 'reply', 'done']) if (b[k] !== undefined) patch[k] = b[k];
        if (patch.done) patch.doneBy = who;
        if (b.anchor) { patch.path = checkPath(b.anchor.path); patch.quote = b.anchor.quote; patch.tag = b.anchor.tag; }
        // moving a comment's anchor along with its element is housekeeping: it is saved, but not announced
        const what = b.done === true ? 'ticked off a comment' : b.done === false ? 'reopened a comment' : b.text !== undefined ? 'changed a comment' : '';
        await aside(ctx, what, () => notes.updateComment(b.id, patch));
      } else if (b.op === 'remove') await aside(ctx, 'removed a comment', () => notes.removeComment(b.id));
      else throw bad('unknown comment action');
      emit('comments', { comments: notes.readComments() });
      return { comments: notes.readComments() };
    },
    /* the photo library's marks (docs/photos.json): folders, "might use", made by an AI */
    photos: async (b, ctx) => {
      if (b.op === 'set') {
        if (!images().some((i) => i.raw === b.raw)) throw bad('unknown photo');
        const patch = {};
        for (const k of ['folder', 'maybe', 'ai', 'note']) if (b[k] !== undefined) patch[k] = b[k];
        const what = patch.folder !== undefined ? (patch.folder ? `moved the photo ${b.raw} to ${patch.folder}` : `took the photo ${b.raw} out of its folder`) : patch.maybe !== undefined ? (patch.maybe ? `marked the photo ${b.raw} as one we might use` : `unmarked the photo ${b.raw}`) : `changed the photo ${b.raw}`;
        await aside(ctx, what, () => notes.setPhoto(b.raw, patch));
      } else if (b.op === 'addFolder') await aside(ctx, 'added a photo folder', () => notes.addFolder(b.name));
      else if (b.op === 'renameFolder') await aside(ctx, 'renamed a photo folder', () => notes.renameFolder(String(b.from), b.to));
      else if (b.op === 'removeFolder') await aside(ctx, 'removed a photo folder', () => notes.removeFolder(String(b.name)));
      else throw bad('unknown photo action');
      const out = { images: images(), folders: notes.readPhotoMeta().folders };
      emit('photos', out);
      return out;
    },

    /* live workspace */
    restore: async (b, ctx) => {
      if (!live) throw bad('history is part of the live workspace');
      checkFile(b.file);
      return { changed: await live.sync.restore(relPath(b.file), String(b.sha), ctx.user.name) };
    },
    approve: (b) => {
      if (!live) throw bad('not in live mode');
      if (!live.auth.hostKeyOk(b.hostKey)) throw new HttpError(403, 'That host key is not right. It is shown in the window where the workspace was started.');
      live.sync.approve(String(b.branch));
    },
  };
  const READS = new Set(['find', 'outer', 'locate', 'presence', 'lock', 'unlock', 'comment', 'photos']);

  /* ---------- http ---------- */
  const server = http.createServer(async (req, res) => {
    let cid = null;
    try {
      const url = new URL(req.url, 'http://x');
      const p = decodeURIComponent(url.pathname);
      cid = url.searchParams.get('cid');

      /* sign-in (live only) */
      let user = { name: 'You' };
      if (live) {
        if (p === '/login') return serve(res, STUDIO, 'login.html');
        if (p === '/api/login' && req.method === 'POST') {
          const r = live.auth.login(req, await readJson(req));
          if (r.error) return json(res, r.wait ? 429 : 401, { error: r.error });
          res.setHeader('Set-Cookie', r.cookie);
          return json(res, 200, { ok: true, name: r.name });
        }
        user = live.auth.user(req);
        if (!user) {
          if (p.startsWith('/api/')) return json(res, 401, { error: 'Sign in again.', login: true });
          res.writeHead(302, { Location: '/login' });
          return res.end();
        }
        if (p === '/api/logout' && req.method === 'POST') { res.setHeader('Set-Cookie', live.auth.logout()); return json(res, 200, { ok: true }); }
      }
      const local = isLocal(req);

      if (p === '/favicon.ico') { res.writeHead(204); return res.end(); }
      if (p === '/') return serve(res, STUDIO, 'index.html');
      if (p === '/team') return serve(res, STUDIO, 'team.html');
      // Present mode: the book as it is right now, with the stage (present/) added to it
      if (p === '/present') {
        // ?tab=<id> plays a tab (its slides as a film); without it, the book
        const tab = url.searchParams.get('tab');
        if (tab && !readTab(tab)) { res.writeHead(404); return res.end('That tab is not in the project any more.'); }
        const book = path.join(DIST, tab ? `tab-${tab}.html` : 'book.html');
        if (!fs.existsSync(book)) { res.writeHead(503); return res.end('It is still being built. Try again in a moment.'); }
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
        return res.end(stagePage(fs.readFileSync(book, 'utf8')));
      }
      if (p.startsWith('/present/')) return serve(res, PRESENT, p.slice(9));

      if (p === '/api/events') {
        const q = url.searchParams, since = +q.get('since') || 0;
        touch(cid, user.name, q.has('page') ? q.get('page') : undefined);
        if (q.get('boot') !== boot || since > seq || (backlog.length && since < backlog[0].id - 1)) return json(res, 200, { boot, reset: true, last: seq });
        const fresh = () => backlog.filter((e) => e.id > since);
        let evs = fresh();
        if (!evs.length) {
          await new Promise((resolve) => {
            const done = () => { clearTimeout(t); waiters.delete(done); resolve(); };
            const t = setTimeout(done, 25000);
            waiters.add(done);
            req.on('close', done);
          });
          evs = fresh();
        }
        return json(res, 200, { boot, events: evs, last: evs.length ? evs[evs.length - 1].id : since });
      }
      if (req.method === 'GET' && p.startsWith('/api/')) {
        if (p === '/api/state') return json(res, 200, state({ user, cid, local }));
        if (p === '/api/team') return json(res, 200, live ? { ...live.sync.team(), people: peopleList() } : { people: peopleList() });
        if (p === '/api/chat') { if (!live) throw bad('chat is part of the live workspace'); return json(res, 200, { messages: chat.slice(-200) }); }
        if (p === '/api/history') {
          if (!live) throw bad('history is part of the live workspace');
          const file = url.searchParams.get('file');
          checkFile(file);
          return json(res, 200, { versions: await live.sync.history(relPath(file)) });
        }
        throw new HttpError(404, 'unknown api');
      }
      if (p.startsWith('/api/')) {
        if (req.method !== 'POST') throw new HttpError(405, 'use POST');
        // Only this editor's own pages may change the book: a page on another website cannot
        const from = req.headers.origin;
        if (from) {
          const mine = [req.headers.host, req.headers['x-forwarded-host']];
          try { if (live?.sync.link) mine.push(new URL(live.sync.link).host); } catch {}
          let host = null;
          try { host = new URL(from).host; } catch {}
          if (!host || !mine.includes(host)) throw new HttpError(403, 'not allowed from another website');
        }
        const name = p.slice(5);
        if (name === 'upload') {
          const fileName = url.searchParams.get('name') || 'photo.jpg';
          const got = await receive(req, fileName); // the upload itself can be slow; nobody waits on it
          const out = live ? await live.sync.lock(() => store(fileName, got)) : await store(fileName, got);
          if (live) { live.sync.note(user.name, `added the photo ${out.raw}`); live.sync.act('save', user.name, `added the photo ${out.raw}`); }
          return json(res, 200, out);
        }
        // JSON only: a web form on another site cannot send it, so it cannot act for a signed-in person
        if (!/application\/json/.test(req.headers['content-type'] || '')) throw new HttpError(415, 'send JSON');
        const action = Object.hasOwn(ACTIONS, name) ? ACTIONS[name] : null;
        if (!action) throw new HttpError(404, 'unknown api');
        const b = await readJson(req);
        cid = typeof b.cid === 'string' ? b.cid : cid;
        const ctx = { user, cid, local, me: touch(cid, user.name) };
        if (typeof b.file === 'string') checkFile(b.file);
        if (b.path !== undefined) checkPath(b.path);
        const out = (await action(b, ctx)) || {};
        return json(res, 200, { ok: true, ...out, history: historyState(cid), ...(READS.has(name) ? {} : { revs: currentRevs() }) });
      }
      if (p.startsWith('/studio/')) return serve(res, STUDIO, p.slice(8));
      if (p.startsWith('/raw-images/')) return serve(res, RAW_IMAGES, path.basename(p));
      return serve(res, DIST, p.slice(1));
    } catch (e) {
      if (res.headersSent) return res.end();
      if (e instanceof TypeError || e instanceof ReferenceError || e instanceof RangeError) log('  server problem: ' + (e.stack || e));
      return json(res, e.status || 400, { error: e.message, ...(e.extra || {}), history: historyState(cid) });
    }
  });

  builtRevs = currentRevs();
  await build({ quiet: true });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, host, resolve); });
  return {
    server, emit, peopleList, autoTracker, port: server.address().port,
    close: () => { clearInterval(sweep); clearTimeout(timer); watchers.forEach((w) => w.close()); for (const w of [...waiters]) w(); return new Promise((r) => { server.close(r); server.closeAllConnections?.(); }); },
  };
}
