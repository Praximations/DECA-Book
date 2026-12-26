// Tabs: what the team makes beside the book, in the same project and with the same blocks and brand.
//
//   src/pages/                 the book (the "Book" tab; nothing about it changes)
//   src/tabs/<id>/tab.json     { "name": "Presentation", "shape": "slide", "order": 1 }
//   src/tabs/<id>/01-….html    its pages, in filename order, one <section class="page slide"> each
//
// A page in a tab is named "<id>/01-title.html" everywhere a book page is named "p07-findings.html"
// (the editor, the comments, `npm run book`), so the two can never be mixed up: only tab pages have a "/".
// build.mjs writes each tab to dist/tab-<id>.html. It needs nothing installed beyond the book's own tools.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './lib.mjs';

const SRC = path.join(ROOT, 'src');
const PAGES = path.join(SRC, 'pages');
export const TABS = path.join(SRC, 'tabs');

/** The shapes a tab's pages can have. w and h are inches; `cls` is the class every page of that shape carries. */
export const SHAPES = {
  slide: { label: 'Slides', hint: 'A presentation', w: 10, h: 5.625, cls: 'page slide', unit: 'Slide' },
  sheet: { label: 'Pages', hint: 'A hand-out, letter size', w: 8.5, h: 11, cls: 'page sheet', unit: 'Page' },
  wide: { label: 'Wide pages', hint: 'A map or a poster', w: 11, h: 8.5, cls: 'page sheet wide', unit: 'Page' },
  square: { label: 'Squares', hint: 'A card or a post', w: 8, h: 8, cls: 'page sheet square', unit: 'Square' },
};

const fail = (message) => Object.assign(new Error(message), { status: 400 });
const read = (f) => fs.readFileSync(f, 'utf8');
const htmlIn = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.html')).sort() : []);
export const validTabId = (id) => typeof id === 'string' && /^[a-z0-9][a-z0-9-]{0,39}$/.test(id) && id !== 'book';
const cleanTabName = (s) => String(s ?? '').replace(/[<>"\\\x00-\x1f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);

/* ---------- reading ---------- */
export const isTabFile = (file) => typeof file === 'string' && file.includes('/');
export const tabOf = (file) => (isTabFile(file) ? file.split('/')[0] : '');
/** Where a page's source is on disk, for a book page ("p07-findings.html") or a tab page ("deck/01-title.html"). */
export const pagePath = (file) => (isTabFile(file) ? path.join(TABS, ...file.split('/')) : path.join(PAGES, file));
/** The same, as the path people and git see. */
export const relPath = (file) => (isTabFile(file) ? `src/tabs/${file}` : `src/pages/${file}`);
/** An absolute path back to the page's name, or null when it is not a page. */
export function fileOf(abs) {
  const inPages = path.relative(PAGES, abs);
  if (!inPages.startsWith('..') && !path.isAbsolute(inPages) && !/[\\/]/.test(inPages) && inPages.endsWith('.html')) return inPages;
  const parts = path.relative(TABS, abs).split(/[\\/]/);
  return parts.length === 2 && parts[0] !== '..' && parts[1].endsWith('.html') ? parts.join('/') : null;
}

export function readTab(id) {
  if (!validTabId(id)) return null;
  let meta;
  try { meta = JSON.parse(read(path.join(TABS, id, 'tab.json'))); } catch { return null; }
  const shape = Object.hasOwn(SHAPES, meta.shape) ? meta.shape : 'sheet';
  const { w, h, unit } = SHAPES[shape];
  return { id, name: cleanTabName(meta.name) || id, shape, order: Number.isFinite(meta.order) ? meta.order : 0, w, h, unit };
}
export const tabFiles = (id) => (validTabId(id) ? htmlIn(path.join(TABS, id)).map((f) => `${id}/${f}`) : []);
/** Every tab with its pages, in the order the team put them. */
export function listTabs() {
  if (!fs.existsSync(TABS)) return [];
  return fs.readdirSync(TABS).map(readTab).filter(Boolean)
    .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
    .map((t) => ({ ...t, files: tabFiles(t.id) }));
}
export const allTabFiles = () => listTabs().flatMap((t) => t.files);
/** How a page is called in a sentence: "slide 3 of Presentation". Null for a book page. */
export function tabPageName(file) {
  const tab = readTab(tabOf(file)), n = /\/(\d+)/.exec(file || '');
  return tab ? `${tab.unit.toLowerCase()}${n ? ' ' + +n[1] : ''} of ${tab.name}` : null;
}
/** The start of a tab's download names: "Blis-Farms-DECA-Book-Presentation". */
export const tabOutputBase = (cfg, tab) => `${cfg.outputName || 'DECA-Book'}-${tab.name.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '') || tab.id}`;
/** tab.json of every tab: an undo step can put these back too. */
export const tabMetaFiles = () => listTabs().map((t) => path.join(TABS, t.id, 'tab.json'));

/* ---------- pages ---------- */
export const tabSlug = (file) => path.basename(file).replace(/^\d+-?/, '').replace(/\.html$/, '') || 'page';
/** Writes a tab's pages in this order as 01-…, 02-…; `list` holds { slug, content }. Returns their names. */
export function writeTabPages(id, list) {
  const dir = path.join(TABS, id);
  for (const f of htmlIn(dir)) fs.rmSync(path.join(dir, f));
  const used = new Set();
  const names = list.map(({ slug }, i) => {
    let s = slug, n = 2;
    while (used.has(s)) s = `${slug}-${n++}`;
    used.add(s);
    return `${String(i + 1).padStart(2, '0')}-${s}.html`;
  });
  list.forEach((p, i) => fs.writeFileSync(path.join(dir, names[i]), p.content));
  return names.map((f) => `${id}/${f}`);
}
export const tabPageList = (id) => tabFiles(id).map((f) => ({ file: f, slug: tabSlug(f), content: read(pagePath(f)) }));

/** An empty page of a shape, ready to type in. */
export function blankPage(shape) {
  const s = SHAPES[shape] || SHAPES.sheet;
  if (shape === 'slide') return `<section class="${s.cls}">
  <h2>Slide title</h2>
  <p>Start writing here. Add text, photos and visuals from the panel on the left.</p>
</section>
`;
  return `<section class="${s.cls}">
  <h2>Title</h2>
  <p>Start writing here. Add text, photos and visuals from the panel on the left.</p>
</section>
`;
}
/** add / duplicate / remove / move, for a page of a tab. Mirrors the book's page operations. */
export function tabPageOp(id, { op, file, index }) {
  const tab = readTab(id);
  if (!tab) throw fail('unknown tab');
  const list = tabPageList(id);
  const i = list.findIndex((p) => p.file === file);
  if (op === 'add') {
    const at = i === -1 ? list.length : i + 1;
    list.splice(at, 0, { slug: tab.shape === 'slide' ? 'slide' : 'page', content: blankPage(tab.shape) });
    return { file: writeTabPages(id, list)[at] };
  }
  if (i === -1) throw fail('unknown page');
  if (op === 'duplicate') {
    list.splice(i + 1, 0, { slug: list[i].slug.replace(/-copy$/, '') + '-copy', content: list[i].content });
    return { file: writeTabPages(id, list)[i + 1] };
  }
  if (op === 'remove') {
    if (list.length === 1) throw fail(`a tab needs at least one ${tab.unit.toLowerCase()}: delete the tab instead`);
    list.splice(i, 1);
    const names = writeTabPages(id, list);
    return { file: names[Math.min(i, names.length - 1)] };
  }
  if (op === 'move') {
    const to = Math.max(0, Math.min(list.length - 1, +index));
    const [p] = list.splice(i, 1);
    list.splice(to, 0, p);
    return { file: writeTabPages(id, list)[to] };
  }
  throw fail('unknown page operation');
}

/* ---------- tabs ---------- */
function freeId(name) {
  const base = cleanTabName(name).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30) || 'tab';
  let id = base === 'book' ? 'book-2' : base, n = 2;
  while (fs.existsSync(path.join(TABS, id))) id = `${base}-${n++}`;
  return id;
}
const writeMeta = (id, meta) => fs.writeFileSync(path.join(TABS, id, 'tab.json'), JSON.stringify(meta, null, 2) + '\n');
/**
 * A new tab. `pages` ({ slug, content } each) fills it, for example with deckFromBook(); without them it gets
 * one empty page. Returns { id, file } with the page to open.
 */
export function createTab({ name, shape = 'slide', pages = null }) {
  if (!Object.hasOwn(SHAPES, shape)) throw fail('unknown shape');
  const clean = cleanTabName(name);
  if (!clean) throw fail('give the tab a name');
  if (listTabs().length >= 24) throw fail('that is a lot of tabs: delete one first');
  const id = freeId(clean);
  if (!pages?.length) pages = [{ slug: shape === 'slide' ? 'slide' : 'page', content: blankPage(shape) }];
  fs.mkdirSync(path.join(TABS, id), { recursive: true });
  writeMeta(id, { name: clean, shape, order: Math.max(0, ...listTabs().map((t) => t.order)) + 1 });
  const names = writeTabPages(id, pages);
  return { id, file: names[0] };
}
export function renameTab(id, name) {
  const tab = readTab(id), clean = cleanTabName(name);
  if (!tab) throw fail('unknown tab');
  if (!clean) throw fail('give the tab a name');
  writeMeta(id, { name: clean, shape: tab.shape, order: tab.order });
  return { id };
}
/** Takes a tab away: its pages and tab.json. (The editor does this inside an undo step, which can put them back.) */
export function removeTab(id) {
  if (!readTab(id)) throw fail('unknown tab');
  const dir = path.join(TABS, id);
  for (const f of [...htmlIn(dir), 'tab.json']) fs.rmSync(path.join(dir, f), { force: true });
  try { fs.rmdirSync(dir); } catch {}   // anything else someone put there stays
  return { id };
}

/* ---------- a first deck, made from the book ----------
   Nothing is written for the team here: every slide is a piece of the book as it stands (a section's title and
   opening sentence, a row of numbers, a chart, a quote, the objectives, the card), copied word for word. Charts
   are the same chart files as in the book, so they can never disagree. It is a first cut to edit down. */
const attr = (node, name) => node.attrs?.find((a) => a.name === name)?.value ?? null;
const has = (node, cls) => (attr(node, 'class') || '').split(/\s+/).includes(cls);
const kids = (node) => (node.childNodes || []).filter((n) => n.tagName);
const textOf = (node) => (node.nodeName === '#text' ? node.value : (node.childNodes || []).map(textOf).join('')).replace(/\s+/g, ' ');
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const indent = (html, by) => html.split('\n').map((l) => (l.trim() ? by + l : l)).join('\n');

export async function deckFromBook() {
  const parse5 = await import('parse5');
  const slides = [];
  const add = (slug, cls, parts) => slides.push({ slug, content: `<section class="page slide${cls ? ' ' + cls : ''}">\n${parts.filter(Boolean).map((p) => indent(p, '  ')).join('\n')}\n</section>\n` });
  add('title', 'bg-sand middle', ['<span class="eyebrow">{{event}}</span>', '<h1>{{business}}</h1>', '<p class="lede">{{participants|dots}}</p>', '<p class="by">{{school}} · {{date}}</p>']);

  let section = null;   // { roman, title, tone, at, page, lede }
  const sections = [];
  const used = new Set();
  const name = (base) => { const s = String(base).replace(/<[^>]*>/g, ' ').replace(/&[a-z]+;/g, ' ').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 28) || 'slide'; let out = s, n = 2; while (used.has(out)) out = `${s}-${n++}`; used.add(out); return out; };

  for (const file of htmlIn(PAGES).filter((f) => /^p\d+/.test(f))) {
    const src = read(path.join(PAGES, file));
    const page = kids(parse5.parseFragment(src, { sourceCodeLocationInfo: true })).find((n) => n.tagName === 'section');
    if (!page) continue;
    const outer = (n) => src.slice(n.sourceCodeLocation.startOffset, n.sourceCodeLocation.endOffset).trim().replace(/\n {2,}/g, (m) => '\n' + ' '.repeat(Math.max(0, m.length - 1 - (n.sourceCodeLocation.startCol - 1))));
    const inner = (n) => (n.sourceCodeLocation.startTag && n.sourceCodeLocation.endTag ? src.slice(n.sourceCodeLocation.startTag.endOffset, n.sourceCodeLocation.endTag.startOffset).trim().replace(/\s+/g, ' ') : esc(textOf(n).trim()));
    const tone = (attr(page, 'class') || '').match(/\btone-[a-z]+\b/)?.[0] || '';
    const label = () => (section ? `<span class="eyebrow">${esc(section.title)}</span>` : null);
    let h2 = null, h3 = null, objectives = [];
    const title = () => { const t = h3 || h2; return t ? `<h2>${t}</h2>` : section ? `<h2>${esc(section.title)}</h2>` : null; };
    const flushObjectives = () => {
      if (!objectives.length) return;
      add(name((section?.title || 'numbers') + ' numbers'), tone, [label(), h2 ? `<h2>${h2}</h2>` : null,
        `<div class="kpis">\n${objectives.map((o) => `  <div class="kpi">\n    <span class="value">${o.value}</span>\n    <span class="label">${o.label}</span>\n  </div>`).join('\n')}\n</div>`]);
      objectives = [];
    };
    const walk = (node) => {
      for (const n of kids(node)) {
        if (n.tagName === 'h1' && attr(n, 'data-section')) {
          flushObjectives();
          // its slide is filled in at the end, once the section's opening sentence is known
          section = { roman: attr(n, 'data-section'), title: textOf(n).trim(), tone, at: slides.length, page: file, lede: null };
          sections.push(section);
          slides.push(null);
          h2 = h3 = null;
          continue;
        }
        if (n.tagName === 'h2') { flushObjectives(); h2 = inner(n); h3 = null; continue; }
        if (n.tagName === 'h3') { h3 = inner(n); continue; }
        // a section's opening sentence goes under its title; a lede that is only a label (no full stop) does not
        if (n.tagName === 'p' && has(n, 'lede')) { if (section && section.page === file && !section.lede && /[.?!]”?\s*$/.test(textOf(n))) section.lede = inner(n); continue; }
        if (has(n, 'kpis')) { add(name(h3 || h2 || section?.title || 'numbers'), tone, [label(), title(), outer(n)]); continue; }
        if (n.tagName === 'figure' && has(n, 'chart') && attr(n, 'data-chart')) {
          add(name('chart ' + attr(n, 'data-chart')), tone, [label(), title(), `<figure class="chart" data-chart="${attr(n, 'data-chart')}" data-height="2.1"></figure>`]);
          continue;
        }
        if (n.tagName === 'p' && has(n, 'quote')) {
          const sibs = kids(node), by = sibs[sibs.indexOf(n) + 1];
          add(name('quote'), [tone, 'middle'].filter(Boolean).join(' '), [`<p class="quote">${inner(n)}</p>`, by && has(by, 'by') ? `<p class="by">${inner(by)}</p>` : null]);
          continue;
        }
        if (has(n, 'cols-obj')) {
          const big = kids(n).flatMap(kids).find((x) => has(x, 'big'));
          if (big) { const sibs = kids(big.parentNode || n), by = sibs.find((x) => has(x, 'by')); objectives.push({ value: inner(big), label: by ? inner(by) : '' }); continue; }
        }
        if (has(n, 'loyalty')) { add(name('card'), [tone, 'middle'].filter(Boolean).join(' '), [`<div class="grid-2 cols-23">\n  <div class="stack">\n    ${label() || ''}\n    ${title() || ''}\n  </div>\n${indent(outer(n), '  ')}\n</div>`]); continue; }
        if (has(n, 'steps') && kids(n).length <= 5) { add(name(h3 || h2 || 'steps'), tone, [label(), title(), outer(n)]); continue; }
        walk(n);
      }
    };
    walk(page);
    flushObjectives();
  }
  for (const s of sections) {
    if (/bibliograph/i.test(s.title)) continue;   // a list of sources is for the book, not the screen
    slides[s.at] = { slug: name(s.title), content: `<section class="page slide ${[s.tone, 'accent', 'middle'].filter(Boolean).join(' ')}">\n  <span class="eyebrow">Section ${s.roman}</span>\n  <h1>${esc(s.title)}</h1>\n${s.lede ? `  <p class="lede">${s.lede}</p>\n` : ''}</section>\n` };
  }
  return slides.filter(Boolean);
}
