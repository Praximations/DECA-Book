// DECA Book Studio: a Canva-style editor for the book.  `npm run studio`  ->  http://localhost:4321
//
// The browser side lives in studio/ (index.html, studio.css, studio.js, library.js).
// This server is the only thing that writes files, and it writes the same sources you edit in
// VS Code: src/pages/*.html, src/charts/*.json, src/styles/tokens.css, book.config.json and
// src/assets/images/raw/. Every change made here is one undo step (Ctrl+Z in the studio).
//
// • Live preview: every save (here or in VS Code) rebuilds dist/book.html and refreshes the canvas.
// • Elements are addressed by { file, path }: the page file and the child-element indices from
//   the page's <section>, as the browser sees them in the built page. parse5 finds the same element
//   in the source; {{placeholders}} are mapped through so they are never edited by accident.
// • Export: PDF, PowerPoint + Canva kit, condensed PDF, the penalty check.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as parse5 from 'parse5';
import { build, fillPage, pageFiles, SRC } from './build.mjs';
import { ROOT, DIST, config, mb } from './lib.mjs';

const PORT = +process.env.PORT || 4321;
const STUDIO = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'studio');
const PAGES = path.join(SRC, 'pages');
const CHARTS = path.join(SRC, 'charts');
const SAMPLES = path.join(ROOT, 'docs/chart-samples');
const TOKENS = path.join(SRC, 'styles/tokens.css');
const CONFIG = path.join(ROOT, 'book.config.json');
const RAW_IMAGES = path.join(SRC, 'assets/images/raw');
const TASKS = { pdf: 'Book PDF', condense: 'Compact PDF', canva: 'PowerPoint + Canva kit', check: 'Penalty check', all: 'Everything' };

/* ---------- live reload ---------- */
const clients = new Set();
const send = (event, data) => { for (const res of clients) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); };
let timer = null, building = false, again = false;
async function rebuild() {
  if (building) { again = true; return; }
  building = true;
  try { await build({ quiet: true, clean: false }); send('reload', { at: Date.now() }); }
  catch (e) { send('log', { text: '✗ build failed: ' + e.message }); send('buildError', { message: e.message }); }
  building = false;
  if (again) { again = false; rebuild(); }
}
const schedule = () => { clearTimeout(timer); timer = setTimeout(rebuild, 120); };
fs.watch(SRC, { recursive: true }, (ev, name) => { if (name && !/assets[\\/]images[\\/]optimized/.test(name)) schedule(); });
fs.watch(CONFIG, schedule);

/* ---------- undo / redo ----------
   Every studio change runs inside mutate(): the tracked files are read before and after,
   and the files that differ become one history entry. Undo puts the "before" text back,
   but only if nothing else (VS Code, say) changed those files since. */
const read = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null);
const chartFiles = () => (fs.existsSync(CHARTS) ? fs.readdirSync(CHARTS).filter((f) => f.endsWith('.json')).map((f) => path.join(CHARTS, f)) : []);
function snapshot() {
  const files = [...fs.readdirSync(PAGES).filter((f) => f.endsWith('.html')).map((f) => path.join(PAGES, f)), ...chartFiles(), TOKENS, CONFIG];
  return new Map(files.map((f) => [f, read(f)]));
}
function restore(snap, keys) {
  for (const k of keys) {
    const want = snap.get(k) ?? null;
    if (want === null) fs.rmSync(k, { force: true });
    else if (read(k) !== want) fs.writeFileSync(k, want);
  }
}
const history = { undo: [], redo: [] };
function mutate(label, fn) {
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
    history.undo.push({ label, changes });
    if (history.undo.length > 300) history.undo.shift();
    history.redo = [];
  }
  return result;
}
function step(from, to, dir) {
  const entry = from.pop();
  if (!entry) throw new Error(`nothing to ${dir}`);
  const want = dir === 'undo' ? 'after' : 'before';
  const moved = entry.changes.find((c) => read(c.file) !== c[want]);
  if (moved) {
    from.push(entry);
    throw new Error(`${path.relative(ROOT, moved.file)} was changed outside the studio, so "${entry.label}" can't be ${dir === 'undo' ? 'undone' : 'redone'} safely`);
  }
  for (const c of entry.changes) {
    const v = dir === 'undo' ? c.before : c.after;
    if (v === null) fs.rmSync(c.file, { force: true }); else fs.writeFileSync(c.file, v);
  }
  to.push(entry);
  return entry.label;
}
const historyState = () => ({ undo: history.undo.at(-1)?.label ?? null, redo: history.redo.at(-1)?.label ?? null });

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
const checkFile = (file) => { if (!pageFiles().includes(file)) throw new Error(`unknown page ${file}`); return path.join(PAGES, file); };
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
  for (const i of idxPath) {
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
  fs.writeFileSync(path.join(PAGES, file), p.src.slice(0, p.off) + p.text + p.src.slice(p.off));
  return { file, path: pathAt(file, p.start) };
}
function remove(file, idxPath) {
  const R = range(file, idxPath);
  const [a, b] = cutRange(R.src, R.s, R.e);
  fs.writeFileSync(path.join(PAGES, file), R.src.slice(0, a) + R.src.slice(b));
}
const outerOf = (R) => dedent(R.src.slice(R.s, R.e), indentAt(R.src, R.s));
function duplicate(file, idxPath) {
  const R = range(file, idxPath);
  return insert(file, idxPath, 'after', outerOf(R));
}
function move(file, idxPath, to) {
  const R = range(file, idxPath);
  const text = outerOf(R);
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
  fs.writeFileSync(path.join(PAGES, file), out);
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

function editInner(file, idxPath, innerHTML) {
  const { src, map, loc } = locate(file, idxPath);
  if (!loc.endTag) throw new Error('this element has no inner text');
  const a = loc.startTag.endOffset, b = loc.endTag.startOffset;
  const tok = tokenInside(map, a, b);
  if (tok) throw new Error(`this text is filled from book.config.json (${tok.token}); change it under Book details`);
  const sa = toSrc(map, a), sb = toSrc(map, b);
  if (sa === null || sb === null) throw new Error('this element starts inside a placeholder');
  fs.writeFileSync(path.join(PAGES, file), src.slice(0, sa) + innerHTML + src.slice(sb));
}
function editAttr(file, idxPath, name, value) {
  if (!/^[a-z][a-z-]*$/.test(name)) throw new Error('bad attribute name');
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
  fs.writeFileSync(path.join(PAGES, file), src.slice(0, sa) + text + src.slice(sb));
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
  fs.writeFileSync(path.join(PAGES, file), src);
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
function find(q, caseSensitive) {
  const re = finder(q, caseSensitive);
  const results = pageFiles().flatMap((f) => matchesIn(f, re).map(({ s, e, ...m }, index) => ({ ...m, index })));
  return { results: results.slice(0, 500), total: results.length };
}
function replace(q, withText, caseSensitive, file, index) {
  const re = finder(q, caseSensitive);
  const rep = encodeText(withText ?? '');
  let count = 0;
  for (const f of file ? [file] : pageFiles()) {
    let found = matchesIn(f, re);
    if (index != null) found = found.filter((m, i) => i === index);
    if (!found.length) continue;
    let src = fs.readFileSync(path.join(PAGES, f), 'utf8');
    for (const m of found.reverse()) src = src.slice(0, m.s) + rep + src.slice(m.e);
    fs.writeFileSync(path.join(PAGES, f), src);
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
  for (const f of pageFiles().filter(isBody)) fs.rmSync(path.join(PAGES, f));
  const used = new Set();
  const names = list.map(({ slug }, i) => {
    let s = slug, n = 2;
    while (used.has(s)) s = `${slug}-${n++}`;
    used.add(s);
    return `p${String(i + 1).padStart(2, '0')}-${s}.html`;
  });
  list.forEach((p, i) => fs.writeFileSync(path.join(PAGES, names[i]), p.content));
  return names;
}
const bodyList = () => pageFiles().filter(isBody).map((f) => ({ file: f, slug: slugOf(f), content: fs.readFileSync(path.join(PAGES, f), 'utf8') }));
function blankPage(after) {
  // A continuation page for whatever section the page before it is in
  let section = 'Section';
  if (after) {
    const src = fs.readFileSync(path.join(PAGES, after), 'utf8');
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
  if (!/^--[\w-]+$/.test(name) || /[;{}]/.test(value)) throw new Error('bad token');
  const css = fs.readFileSync(TOKENS, 'utf8');
  const re = new RegExp(`(${name.replace(/[-]/g, '\\-')}\\s*:\\s*)([^;]+)(;)`);
  if (!re.test(css)) throw new Error(`token ${name} not found`);
  fs.writeFileSync(TOKENS, css.replace(re, `$1${value}$3`));
}
function writeConfig(key, value) {
  const cfg = JSON.parse(fs.readFileSync(CONFIG, 'utf8'));
  if (!(key in cfg) || typeof cfg[key] === 'object' && !Array.isArray(cfg[key])) throw new Error(`cannot edit ${key} here`);
  cfg[key] = Array.isArray(cfg[key]) ? String(value).split('\n').map((s) => s.trim()).filter(Boolean) : value;
  fs.writeFileSync(CONFIG, JSON.stringify(cfg, null, 2) + '\n');
}
const OPT = path.join(SRC, 'assets/images/optimized');
const builtName = (f) => {
  const base = f.replace(/\.[^.]+$/, '');
  return 'assets/images/' + (/\.svg$/i.test(f) ? f : fs.existsSync(path.join(OPT, base + '.png')) ? base + '.png' : base + '.jpg');
};
const images = () => fs.readdirSync(RAW_IMAGES).filter((f) => !f.startsWith('.') && /\.(jpe?g|png|webp|heic|tiff?|svg)$/i.test(f)).sort().map((f) => ({ raw: f, built: builtName(f) }));
async function upload(req, name) {
  const ext = path.extname(name).toLowerCase();
  if (!/^\.(jpe?g|png|webp|heic|tiff?|svg)$/.test(ext)) throw new Error('upload a JPG, PNG, WebP, HEIC, TIFF or SVG image');
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > 60 * 1024 * 1024) throw new Error('that image is over 60 MB'); chunks.push(c); }
  const base = path.basename(name, path.extname(name)).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'photo';
  let file = base + ext, n = 2;
  const taken = (f) => fs.readdirSync(RAW_IMAGES).some((x) => x.replace(/\.[^.]+$/, '') === f.replace(/\.[^.]+$/, ''));
  while (taken(file)) file = `${base}-${n++}${ext}`;
  fs.writeFileSync(path.join(RAW_IMAGES, file), Buffer.concat(chunks));
  // Same rule as optimize-images.mjs: PNG/WebP with transparency stay PNG, everything else becomes JPEG
  let built = 'assets/images/' + (ext === '.svg' ? file : file.replace(/\.[^.]+$/, '.jpg'));
  if (/\.(png|webp)$/.test(ext)) {
    const sharp = (await import('sharp')).default;
    if ((await sharp(path.join(RAW_IMAGES, file)).metadata()).hasAlpha) built = built.replace(/\.jpg$/, '.png');
  }
  await rebuildNow();
  return { raw: file, built };
}
const rebuildNow = async () => { clearTimeout(timer); await rebuild(); };
function outputs() {
  const cfg = config(), name = cfg.outputName || 'DECA-Book';
  return [`${name}.pdf`, `${name}-compact.pdf`, `${name}.pptx`, `${name}-Canva-Kit.zip`]
    .filter((f) => fs.existsSync(path.join(DIST, f)))
    .map((f) => ({ file: f, size: mb(fs.statSync(path.join(DIST, f)).size), when: fs.statSync(path.join(DIST, f)).mtime }));
}
function state() {
  const cfg = config();
  const editable = Object.fromEntries(Object.entries(cfg).filter(([k, v]) => typeof v === 'string' || (Array.isArray(v) && v.every((x) => typeof x === 'string'))));
  return {
    root: ROOT, pages: pageFiles(), config: editable, title: cfg.projectTitle, business: cfg.business,
    tokens: readTokens(), images: images(), charts: charts(), chartTypes: CHART_TYPES,
    outputs: outputs(), tasks: TASKS, running, limit: cfg.limits.pdfMegabytes, bodyLimit: cfg.limits.bodyPages,
    history: historyState(),
  };
}

/* ---------- tasks ---------- */
let running = null;
function run(task) {
  if (!TASKS[task]) throw new Error('unknown task');
  if (running) throw new Error(`${TASKS[running]} is still running`);
  running = task;
  send('log', { text: `▶ ${TASKS[task]}…`, start: true, task });
  // Through a shell so Windows finds npm.cmd (task is one of the fixed TASKS keys, checked above)
  const child = spawn(`npm run ${task} --silent`, { cwd: ROOT, env: process.env, shell: true });
  const relay = (chunk) => chunk.toString().split(/\r?\n/).filter((l) => l.trim()).forEach((text) => send('log', { text }));
  child.stdout.on('data', relay); child.stderr.on('data', relay);
  const finish = (code) => { if (running !== task) return; running = null; send('done', { task, code, outputs: outputs() }); };
  child.on('error', (e) => { send('log', { text: `✗ ${e.message}` }); finish(1); });
  child.on('close', finish);
}

/* ---------- http ---------- */
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff', '.pdf': 'application/pdf', '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation', '.zip': 'application/zip' };
const json = (res, code, data) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)); };
const body = async (req) => { let s = ''; for await (const c of req) s += c; return s ? JSON.parse(s) : {}; };
/** Serves a file from inside `dir` only. */
function serve(res, dir, rel) {
  const file = path.resolve(dir, '.' + path.sep + rel);
  if (!file.startsWith(path.resolve(dir) + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end('not found'); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  fs.createReadStream(file).pipe(res);
}

/** POST /api/<name>: each change is one undo step; `sel` in the answer is where the element is now. */
const ACTIONS = {
  edit: (b) => mutate('Edit text', () => editInner(b.file, b.path, b.innerHTML)),
  attr: (b) => mutate(b.label || `Change ${b.name}`, () => editAttr(b.file, b.path, b.name, b.value)),
  attrs: (b) => mutate(b.label || 'Change element', () => { for (const [k, v] of Object.entries(b.attrs)) editAttr(b.file, b.path, k, v); }),
  style: (b) => mutate('Change text style', () => { retag(b.file, b.path, b.tag); editAttr(b.file, b.path, 'class', b.cls || null); return { sel: { file: b.file, path: b.path } }; }),
  insert: (b) => mutate(b.label || 'Add element', () => {
    let html = b.html;
    if (b.chart) { const name = newChart(b.chart); html = `<figure class="chart" data-chart="${name}" data-height="2.2"></figure>`; }
    return { sel: insert(b.file, b.path, b.where, html) };
  }),
  remove: (b) => mutate('Delete element', () => remove(b.file, b.path)),
  duplicate: (b) => mutate('Duplicate element', () => ({ sel: duplicate(b.file, b.path) })),
  move: (b) => mutate('Move element', () => ({ sel: move(b.file, b.path, b.to) })),
  shift: (b) => mutate(`Move element ${b.dir}`, () => ({ sel: shift(b.file, b.path, b.dir) })),
  outer: (b) => { const R = range(b.file, b.path); return { html: outerOf(R) }; },
  locate: (b) => { const l = locate(b.file, b.path); return { line: l.line, file: path.join(PAGES, b.file) }; },
  page: (b) => mutate({ add: 'Add page', duplicate: 'Duplicate page', remove: 'Delete page', move: 'Move page' }[b.op] || 'Page', () => pageOp(b)),
  chart: (b) => mutate('Edit chart data', () => writeChart(b.name, b.data)),
  token: (b) => mutate('Change brand kit', () => writeToken(b.name, b.value)),
  config: (b) => mutate('Change book details', () => writeConfig(b.key, b.value)),
  find: (b) => find(b.q, b.caseSensitive),
  replace: (b) => mutate(b.file ? 'Replace text' : 'Replace all', () => replace(b.q, b.with, b.caseSensitive, b.file, b.index)),
  undo: () => ({ label: step(history.undo, history.redo, 'undo') }),
  redo: () => ({ label: step(history.redo, history.undo, 'redo') }),
  run: (b) => run(b.task),
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = decodeURIComponent(url.pathname);
  try {
    if (p === '/') return serve(res, STUDIO, 'index.html');
    if (p === '/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      res.write('event: hello\ndata: {}\n\n');
      clients.add(res);
      const ping = setInterval(() => res.write(': ping\n\n'), 25000);
      req.on('close', () => { clearInterval(ping); clients.delete(res); });
      return;
    }
    if (p === '/api/state') return json(res, 200, state());
    if (req.method === 'POST' && p === '/api/upload') return json(res, 200, await upload(req, url.searchParams.get('name') || 'photo.jpg'));
    if (req.method === 'POST' && p.startsWith('/api/')) {
      const action = ACTIONS[p.slice(5)];
      if (!action) return json(res, 404, { error: 'unknown api' });
      const out = (await action(await body(req))) || {};
      return json(res, 200, { ok: true, ...out, history: historyState() });
    }
    if (p.startsWith('/studio/')) return serve(res, STUDIO, p.slice(8));
    if (p.startsWith('/raw-images/')) return serve(res, RAW_IMAGES, path.basename(p));
    return serve(res, DIST, p.slice(1));
  } catch (e) {
    return json(res, 400, { error: e.message, history: historyState() });
  }
});

await build({ quiet: true });
server.listen(PORT, '127.0.0.1', () => {
  console.log(`\n  DECA Book Studio  →  http://localhost:${PORT}\n  Watching src/ and book.config.json. Press Ctrl+C to stop.\n`);
});
