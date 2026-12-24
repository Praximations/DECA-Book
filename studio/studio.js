// Book Studio: a Canva-style editor for the DECA book. The server (scripts/studio-server.mjs) does all
// the writing; this page shows the built book, lets you pick and change things, and asks the
// server to make each change in the source. Elements are addressed by { file, path }: the page
// file and the child-element indices from the page's <section>.
import {
  icon, TEXT_STYLES, STYLE_CLASSES, LIST_HTML, ELEMENTS, CHART_INFO, TEXT_COLORS, FILLS, CARD_FILLS,
  PHOTO_SHAPES, PHOTO_SIZES, CHART_SIZES, SPACE_ABOVE, SPACE_INSIDE, GRID_COUNTS, GRID_RATIOS, nameOf,
} from './library.js';

/* =====================================================================
   Small helpers
   ===================================================================== */
const $ = (s, r = document) => r.querySelector(s);
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
}
/** A button: { icon, label, title, cls, onClick, keep (don't steal focus from text being edited), after, disabled } */
function btn(o) {
  const b = h('button', { type: 'button', class: o.cls ?? (o.label ? 'ghost' : 'ico'), title: o.title || null, disabled: !!o.disabled });
  if (o.icon) b.insertAdjacentHTML('beforeend', icon(o.icon));
  if (o.html) b.insertAdjacentHTML('beforeend', o.html);
  if (o.label) b.append(h('span', {}, o.label));
  if (o.after) b.insertAdjacentHTML('beforeend', icon(o.after));
  if (o.keep) b.addEventListener('mousedown', (e) => e.preventDefault());
  if (o.onClick) b.addEventListener('click', o.onClick);
  return b;
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const cs = (el) => el.ownerDocument.defaultView.getComputedStyle(el);
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const words = (k) => k.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase());
const altFrom = (raw) => words(raw.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ')).replace(/\s+/g, ' ').trim();

let toastTimer;
function toast(text, err, link) {
  const t = $('#toast');
  t.replaceChildren(h('span', {}, text));
  if (link) t.append(h('a', { href: link.href, target: '_blank' }, link.label));
  t.className = 'toast show' + (err ? ' err' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.className = 'toast' + (err ? ' err' : '')), err ? 6000 : link ? 6000 : 2400);
}
function setStatus(kind, text) {
  const s = $('#status');
  s.className = 'status' + (kind === 'busy' ? ' busy' : kind === 'err' ? ' err' : '');
  s.replaceChildren(h('span', { class: 'dot' }), h('span', {}, text));
}

/* =====================================================================
   State
   ===================================================================== */
let state = null;            // from /api/state
let revs = {};               // version of each page file that the canvas is showing right now
let cid;                     // this browser tab, so the server can tell people (and their undo steps) apart
try { cid = sessionStorage.getItem('deca-cid'); if (!cid) { cid = crypto.randomUUID(); sessionStorage.setItem('deca-cid', cid); } } catch { cid = String(Math.random()).slice(2); }
/** What studio/live.js (people, team panel, chat) plugs into. */
const hooks = { overlay: () => {}, page: () => {}, select: () => {}, reloaded: () => {}, event: () => {}, team: null };
let z = 1, fit = true, grid = false;
let active = 0, reloadTicket = 0, reloadPending = false, firstLoad = true;
let sel = null;              // { el, file, path, front }
let pendingSel = null, pendingTimer = null;
let editing = null;          // { el, file, path, before }
let current = null;          // file of the page in view
let drag = null;             // what is being dragged
let dragJustEnded = false, justSelected = false;
let clipboard = null;
let panel = 'text';
let running = null;
const logLines = [];
const frames = [$('#f0'), $('#f1')];
const front = () => frames[active];
const doc = () => front().contentDocument;
const isFrontFile = (f) => !/^p\d+/.test(f || '');

/* =====================================================================
   Server calls
   ===================================================================== */
let busy = 0;
async function api(name, data, quiet) {
  if (!quiet) { busy++; setStatus('busy', 'Saving…'); }
  try {
    const body = { cid, ...(data || {}) };
    if (typeof body.file === 'string' && revs[body.file]) body.rev = revs[body.file];
    if (body.to?.file && revs[body.to.file]) body.toRev = revs[body.to.file];
    if (name === 'page') body.pages = state.pages;
    const r = await fetch('/api/' + name, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (r.status === 401 && j.login) { location.href = '/login'; throw new Error('Sign in again.'); }
    if (j.history) setHistory(j.history);
    if (!r.ok) throw Object.assign(new Error(j.error || r.statusText), { status: r.status, info: j });
    return j;
  } finally {
    if (!quiet) { busy--; if (!busy) setStatus('ok', 'Saved'); }
  }
}
/** A change to the book: finishes any text edit first, reports errors, remembers where the element went. */
async function op(name, data) {
  await commitEdit();
  try {
    const r = await api(name, data);
    if (r.sel) expectSelection(r.sel);
    return r;
  } catch (e) { toast(e.message, true); return null; }
}
function expectSelection(s) {
  pendingSel = s;
  clearTimeout(pendingTimer);
  // If nothing changed on disk there is no rebuild; select it in the page we already have
  pendingTimer = setTimeout(() => { if (pendingSel) restoreSelection(); }, 2500);
}
async function refreshState() {
  const r = await fetch('/api/state?cid=' + encodeURIComponent(cid));
  if (r.status === 401) { location.href = '/login'; throw new Error('Sign in again.'); }
  state = await r.json();
  setHistory(state.history);
  $('#docTitle').replaceChildren(state.title || 'DECA Book', h('small', {}, state.business || ''));
  running = state.running;
  renderDownloadBtn();
}
function setHistory(hs) {
  const u = $('#undoBtn'), r = $('#redoBtn');
  u.disabled = !hs.undo; u.title = hs.undo ? `Undo: ${hs.undo} (Ctrl+Z)` : 'Nothing to undo';
  r.disabled = !hs.redo; r.title = hs.redo ? `Redo: ${hs.redo} (Ctrl+Shift+Z)` : 'Nothing to redo';
}
async function undo() { await commitEdit(); try { toast('Undone: ' + (await api('undo')).label); } catch (e) { toast(e.message, true); } }
async function redo() { await commitEdit(); try { toast('Redone: ' + (await api('redo')).label); } catch (e) { toast(e.message, true); } }

/* =====================================================================
   Live previews in the panels, drawn with the book's own CSS
   ===================================================================== */
const bookSheet = new CSSStyleSheet();
async function loadBookCss() {
  const get = (n) => fetch(`/styles/${n}.css?v=${Date.now()}`).then((r) => r.text());
  const [tokens, base, comp] = await Promise.all([get('tokens'), get('base'), get('components')]);
  const strip = (s) => s.replace(/@import[^;]+;/g, '').replace(/@page[^{]*\{[^}]*\}/g, '');
  bookSheet.replaceSync(strip(tokens).replace(/:root/g, ':host') + strip(base) + strip(comp) +
    '.pv{font-family:var(--font-body);font-size:var(--size-body);line-height:var(--leading-body);color:var(--color-ink);background:var(--color-surface);display:flex;flex-direction:column;gap:10px;padding:16px 18px}.pv>*{flex:none}');
}
function preview(html, width = 300, scale = 0.48) {
  const host = h('div', { class: 'pv-host' });
  const root = host.attachShadow({ mode: 'open' });
  root.adoptedStyleSheets = [bookSheet];
  root.innerHTML = `<div class="pv" style="width:${width}px;zoom:${scale}">${html}</div>`;
  return host;
}
function tokenValue(name, depth = 0) {
  const t = state?.tokens.find((x) => x.name === name);
  if (!t) return null;
  const m = t.value.match(/^var\((--[\w-]+)\)$/);
  return m && depth < 5 ? tokenValue(m[1], depth + 1) : t.value;
}

/* =====================================================================
   Canvas: two iframes take turns, so a rebuild swaps in without flashing
   ===================================================================== */
function whenReady(frame, src) {
  return new Promise((resolve) => {
    frame.addEventListener('load', () => {
      const w = frame.contentWindow; let n = 0;
      const tick = () => (w.__bookReady || n++ > 400 ? resolve() : setTimeout(tick, 25));
      tick();
    }, { once: true });
    frame.src = src;
  });
}
function sizeFrame(f) {
  const c = $('#canvas');
  f.style.width = c.clientWidth / z + 'px';
  f.style.height = c.clientHeight / z + 'px';
  f.style.transform = `scale(${z})`;
}
async function reloadCanvas() {
  const ticket = ++reloadTicket;
  const cur = front(), back = frames[1 - active];
  const se = cur.contentDocument?.scrollingElement;
  const pos = se && cur.src ? { x: se.scrollLeft, y: se.scrollTop } : null;
  const shown = state.revs || {};
  sizeFrame(back);
  await whenReady(back, '/book.html?v=' + Date.now());
  if (ticket !== reloadTicket) return;
  revs = shown;
  prepareDoc(back.contentDocument);
  if (firstLoad) { firstLoad = false; z = fitZoom(); frames.forEach(sizeFrame); }
  const nse = back.contentDocument.scrollingElement;
  if (pos) { nse.scrollLeft = pos.x; nse.scrollTop = pos.y; }
  back.classList.add('on'); cur.classList.remove('on');
  active = 1 - active;
  $('#loading').classList.add('gone');
  restoreSelection();
  trackPage(true);
  updateBadge();
  updateZoomUI();
  if (panel === 'pages' || panel === 'layers') renderPanel();
  if (panel === 'find' && findState.q.trim()) runFind(); else highlightFind();
  hooks.reloaded();
}
async function reloadAll() {
  if (editing) { reloadPending = true; return; }
  await refreshState();
  await loadBookCss();
  await Promise.all([reloadCanvas(), loadThumbs()]);
  if (['photos', 'charts', 'brand', 'details', 'advanced'].includes(panel) && !$('#panelBody').contains(document.activeElement)) renderPanel();
  if (!busy) setStatus('ok', 'Saved');
}

const PREVIEW_CSS = `
  html, body { background: #f3f1ec !important; }
  body { padding: 6px 0 80px; }
  .studio-p { width: 8.5in; margin: 0 auto; padding-top: 34px; position: relative; }
  .studio-p .page { margin: 0 !important; box-shadow: 0 1px 2px rgba(31,35,40,.08), 0 10px 30px rgba(31,35,40,.09); }
  .studio-bar { position: absolute; left: 0; right: 0; top: 0; height: 30px; display: flex; align-items: center; gap: 4px;
    font: 500 13px "DM Sans", system-ui, sans-serif; color: #6b7078; user-select: none; white-space: nowrap; }
  .studio-bar b { color: #1f2328; font-weight: 600; margin-right: 4px; }
  .studio-bar .t { flex: 1; overflow: hidden; text-overflow: ellipsis; }
  .studio-bar .warn { color: #d93a3a; font-weight: 600; margin-right: 6px; }
  .studio-bar .wc { color: #9aa0a8; margin: 0 6px; font-size: 12px; }
  ::highlight(studio-find) { background: rgba(186, 149, 97, .45); color: inherit; }
  .studio-bar button { all: unset; width: 26px; height: 26px; display: inline-flex; align-items: center; justify-content: center; border-radius: 7px; cursor: pointer; color: #6b7078; }
  .studio-bar button:hover { background: rgba(31,35,40,.07); color: #1f2328; }
  .studio-bar button svg { width: 16px; height: 16px; display: block; }
  .studio-p.current .studio-bar b { color: #7b61ff; }
  body.studio-grid { display: flex; flex-wrap: wrap; justify-content: center; align-content: flex-start; gap: 30px 70px; padding: 40px 50px 200px; }
  body.studio-grid .studio-p { margin: 0; padding-top: 90px; cursor: pointer; }
  body.studio-grid .studio-bar { height: 80px; font-size: 44px; }
  body.studio-grid .studio-bar button, body.studio-grid .studio-bar .t, body.studio-grid .studio-bar .wc { display: none; }
  body.studio-grid .studio-p.current .page { outline: 16px solid #7b61ff; }
  [contenteditable] { outline: none; cursor: text; caret-color: #7b61ff; -webkit-user-drag: none; }
  img { -webkit-user-drag: none; }
  [draggable="true"] { -webkit-user-drag: element; }
  ::selection { background: rgba(123, 97, 255, .25); }
`;

/** Page facts for labels: body number, section and first subsection title. */
function pageFacts(page) {
  const h1 = page.querySelector('h1[data-section]');
  const rh = page.querySelector('.rh-section');
  const section = h1 ? `${h1.dataset.section}. ${h1.textContent.trim()}` : rh ? rh.textContent.trim() : '';
  const h2 = page.querySelector('h2');
  const file = page.dataset.file;
  const num = page.dataset.pageNumber ? +page.dataset.pageNumber : null;
  const label = num ? `Page ${num}` : page.classList.contains('cover') ? 'Title page' : page.querySelector('[data-toc-target]') ? 'Table of contents' : 'Front page';
  return { file, num, label, section, sub: h2 ? h2.textContent.trim().replace(/\s+/g, ' ') : '', front: !num, overflow: overflows(page), words: wordCount(page) };
}
/** Words a reader sees on the page: not the footer, chart labels or other generated parts. */
function wordCount(page) {
  const c = page.cloneNode(true);
  c.querySelectorAll('.page-footer, [data-generated], svg, script, style').forEach((n) => n.remove());
  return c.textContent.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}
const wordsLabel = (n) => `${n.toLocaleString()} word${n === 1 ? '' : 's'}`;
function overflows(page) {
  if (!page.classList.contains('body')) return false;
  const r = page.getBoundingClientRect(), pad = parseFloat(cs(page).paddingBottom);
  return [...page.querySelectorAll('*')].some((el) => {
    if (el.closest('.page-footer, [data-bleed]')) return false;
    const e = el.getBoundingClientRect();
    return e.height > 0 && e.bottom > r.bottom - pad + 2;
  });
}

function prepareDoc(d) {
  d.head.append(Object.assign(d.createElement('style'), { textContent: PREVIEW_CSS }));
  d.body.classList.toggle('studio-grid', grid);
  const total = d.querySelectorAll('.page.body').length;
  for (const page of d.querySelectorAll('.page')) {
    const f = pageFacts(page);
    const w = d.createElement('div');
    w.className = 'studio-p'; w.dataset.file = f.file;
    page.before(w);
    const bar = d.createElement('div'); bar.className = 'studio-bar';
    const over = f.num && state && f.num > state.bodyLimit;
    let html = `<b>${f.label}</b>`;
    if (over) html += `<span class="warn">over the ${state.bodyLimit}-page limit</span>`;
    if (f.overflow) html += `<span class="warn">runs past the bottom margin</span>`;
    html += `<span class="t">${esc([f.section, f.sub].filter(Boolean).join(' · '))}</span>`;
    if (!f.front) html += `<span class="wc">${wordsLabel(f.words)}</span>`;
    if (!f.front) {
      html += `<button data-act="up" title="Move page up">${icon('up')}</button><button data-act="down" title="Move page down">${icon('down')}</button>` +
        `<button data-act="duplicate" title="Duplicate page">${icon('copy')}</button><button data-act="remove" title="Delete page">${icon('trash')}</button>`;
    }
    if (!f.front || page.querySelector('[data-toc-target]')) html += `<button data-act="add" title="Add a page after this one">${icon('plus')}</button>`;
    bar.innerHTML = html;
    w.append(bar, page);
  }
  d.body.dataset.total = total;

  d.addEventListener('mousedown', onDown, true);
  d.addEventListener('click', onClick, true);
  d.addEventListener('dblclick', onDbl, true);
  d.addEventListener('mousemove', onMove);
  d.documentElement.addEventListener('mouseleave', hideHover);
  d.addEventListener('scroll', () => requestAnimationFrame(() => { positionOverlay(); trackPage(); hideHover(); }), { passive: true });
  d.addEventListener('keydown', onKey);
  d.addEventListener('input', () => positionOverlay());
  d.addEventListener('paste', (e) => {
    if (!editing) return;
    e.preventDefault();
    d.execCommand('insertText', false, e.clipboardData.getData('text/plain'));
  });
  d.addEventListener('wheel', (e) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    fit = false;
    setZoom(z * (e.deltaY < 0 ? 1.1 : 1 / 1.1), { x: e.clientX * z, y: e.clientY * z });
  }, { passive: false });
  wireDrops(d);
}

/* ---------- zoom ---------- */
function fitZoom() {
  const c = $('#canvas');
  if (grid) {
    const cols = c.clientWidth > 1400 ? 5 : c.clientWidth > 950 ? 4 : 3;
    return (c.clientWidth - 30) / (cols * 816 + (cols - 1) * 70 + 100);
  }
  return clamp((c.clientWidth - 90) / 816, 0.25, 1);
}
function setZoom(nz, anchor) {
  nz = clamp(nz, 0.1, 2);
  const c = $('#canvas'), se = doc()?.scrollingElement;
  const ax = anchor?.x ?? c.clientWidth / 2, ay = anchor?.y ?? c.clientHeight / 2;
  const px = se ? se.scrollLeft + ax / z : 0, py = se ? se.scrollTop + ay / z : 0;
  z = nz;
  frames.forEach(sizeFrame);
  if (se) { se.scrollLeft = px - ax / z; se.scrollTop = py - ay / z; }
  updateZoomUI();
  positionOverlay();
}
function zoomFit() { fit = true; setZoom(fitZoom()); }
function updateZoomUI() {
  $('#zoomRange').value = Math.round(z * 100);
  $('#zoomLabel').textContent = Math.round(z * 100) + '%';
  $('#gridBtn').innerHTML = icon(grid ? 'single' : 'grid');
  $('#gridBtn').title = grid ? 'Back to page view' : 'Grid view: every page at once';
  $('#gridBtn').classList.toggle('on', grid);
}
function toggleGrid(on = !grid) {
  grid = on;
  frames.forEach((f) => f.contentDocument?.body?.classList.toggle('studio-grid', grid));
  clearSel();
  fit = true;
  setZoom(fitZoom());
  if (current) scrollToPage(current);
}

/* ---------- pages in view ---------- */
function wrapOf(file, d = doc()) { return d?.querySelector(`.studio-p[data-file="${CSS.escape(file)}"]`); }
function scrollToPage(file, smooth) {
  const w = wrapOf(file); if (!w) return;
  doc().scrollingElement.scrollTo({ top: Math.max(0, w.offsetTop - 12), left: grid ? 0 : doc().scrollingElement.scrollLeft, behavior: smooth ? 'smooth' : 'auto' });
  setCurrent(file);
}
function trackPage(force) {
  const d = doc(); if (!d) return;
  const mid = d.documentElement.clientHeight / 2;
  let best = null, bestD = Infinity;
  for (const w of d.querySelectorAll('.studio-p')) {
    const r = w.getBoundingClientRect();
    const dist = r.top <= mid && r.bottom >= mid ? 0 : Math.min(Math.abs(r.top - mid), Math.abs(r.bottom - mid));
    if (dist < bestD) { bestD = dist; best = w; }
  }
  if (best && (force || best.dataset.file !== current)) setCurrent(best.dataset.file, !!sel);
}
function setCurrent(file, quiet) {
  const changed = file !== current;
  current = file;
  const d = doc();
  d?.querySelectorAll('.studio-p.current').forEach((w) => w.classList.remove('current'));
  wrapOf(file, d)?.classList.add('current');
  const td = $('#thumbs').contentDocument;
  td?.querySelectorAll('.t.cur').forEach((t) => t.classList.remove('cur'));
  const t = td?.querySelector(`.t[data-file="${CSS.escape(file)}"]`);
  if (t) {
    t.classList.add('cur');
    const strip = $('#strip'), x = t.offsetLeft * TZ, w = t.offsetWidth * TZ;
    if (x < strip.scrollLeft || x + w > strip.scrollLeft + strip.clientWidth) strip.scrollTo({ left: x - strip.clientWidth / 2 + w / 2, behavior: 'smooth' });
  }
  const page = d?.querySelector(`.page[data-file="${CSS.escape(file)}"]`);
  if (page) {
    const f = pageFacts(page), total = +d.body.dataset.total;
    $('#pageInfo').textContent = f.num ? `Page ${f.num} of ${total}${f.section ? ' · ' + f.section : ''} · ${wordsLabel(f.words)}` : f.label;
  }
  if (changed && panel === 'layers') renderPanel();
  if (changed && !sel && !quiet) renderToolbar();
  if (changed && panel === 'pages') document.querySelectorAll('.list-row[data-file]').forEach((r) => r.classList.toggle('current', r.dataset.file === file));
  if (changed) hooks.page(file);
}
function updateBadge() {
  const n = doc()?.querySelectorAll('.page.body').length || 0, lim = state?.bodyLimit || 20;
  const b = $('#pageBadge');
  b.textContent = `${n} / ${lim} pages`;
  b.classList.toggle('over', n > lim);
}

/* =====================================================================
   Picking elements (Canva style: the first click takes the outer group,
   each further click goes one level in; Ctrl+click goes straight to the innermost)
   ===================================================================== */
const isInlineEl = (el) => el.tagName !== 'IMG' && ['inline', 'contents'].includes(cs(el).display);
function deepest(t) {
  if (!t || t.nodeType !== 1) return null;
  let el = t.closest('svg') || t;
  const gen = el.closest('[data-generated]');
  if (gen) { if (gen.classList.contains('page-footer')) return null; el = gen; }
  const page = el.closest('.page');
  if (!page || el === page) return null;
  while (el.parentElement !== page && isInlineEl(el)) el = el.parentElement;
  return el;
}
/** The groups from the page down to `el`. Wrappers that only lay out the page (.spread, .half)
    and a table's body are skipped, so a first click picks the part you pointed at (a table goes
    table → row → cell); "Select parent" still reaches them. */
const LAYOUT = '.spread, .half, thead, tbody, tfoot';
function chainOf(el) {
  const page = el.closest('.page'), c = [];
  for (let n = el; n && n !== page; n = n.parentElement) if (n === el || !n.matches(LAYOUT)) c.unshift(n);
  return c;
}
function pathOf(el) {
  const p = [];
  for (let n = el; n && !n.classList.contains('page'); n = n.parentElement) p.unshift([...n.parentElement.children].indexOf(n));
  return p;
}
function byPath(d, file, p) {
  let n = d.querySelector(`.page[data-file="${CSS.escape(file)}"]`);
  for (const i of p) n = n?.children[i];
  return n || null;
}
function isEditable(el) {
  if (el.closest('[data-generated]')) return false;
  if (el.matches('ul, ol')) return el.children.length > 0 && [...el.children].every((c) => c.tagName === 'LI');
  if (['IMG', 'svg', 'TABLE', 'THEAD', 'TBODY', 'TR', 'HR', 'BR', 'FIGURE'].includes(el.tagName)) return false;
  const inline = [...el.children].every((c) => c.tagName === 'BR' || (isInlineEl(c) && c.tagName !== 'svg'));
  return inline && (el.textContent.trim() !== '' || el.matches('p, h1, h2, h3, span, td, th, li, figcaption'));
}
function kindOf(el) {
  if (el.tagName === 'IMG') return 'image';
  if (el.matches('figure.chart')) return 'chart';
  if (el.closest('[data-generated]')) return 'generated';
  if (el.matches('ul, ol')) return 'list';
  if (isEditable(el)) return 'text';
  return 'box';
}

function onDown(e) {
  if (e.button !== 0) return;
  closePop();
  if (e.target.closest?.('.studio-bar')) return;
  if (editing) { if (editing.el.contains(e.target)) return; commitEdit(); }
  if (grid) return;
  const deep = deepest(e.target);
  justSelected = false;
  if (!deep) return;
  if (e.ctrlKey || e.metaKey) { select(deep); justSelected = true; return; }
  if (sel && sel.el.isConnected && sel.el.contains(deep)) return;
  select(chainOf(deep)[0]);
  justSelected = true;
}
function onClick(e) {
  const bar = e.target.closest?.('.studio-bar');
  if (bar) {
    e.preventDefault();
    const b = e.target.closest('button'), file = bar.parentElement.dataset.file;
    if (b) pageAction(b.dataset.act, file); else { clearSel(); setCurrent(file); }
    return;
  }
  if (editing && editing.el.contains(e.target)) return;
  e.preventDefault();
  if (grid) {
    const w = e.target.closest('.studio-p');
    if (w) { setCurrent(w.dataset.file); toggleGrid(false); }
    return;
  }
  if (dragJustEnded) return;
  const deep = deepest(e.target);
  if (!deep) {
    clearSel();
    const w = e.target.closest?.('.studio-p');
    if (w) setCurrent(w.dataset.file);
  } else if (!justSelected && sel && sel.el !== deep && sel.el.contains(deep)) {
    const c = chainOf(deep);
    select(c[c.indexOf(sel.el) + 1]);
  }
  justSelected = false;
}
function onDbl(e) {
  if (editing || grid || e.target.closest?.('.studio-bar')) return;
  const deep = deepest(e.target);
  if (!deep) return;
  e.preventDefault();
  if (deep.tagName === 'IMG') { select(deep); openPanel('photos', true); return toast('Pick a photo to swap in, or drag one onto it'); }
  if (deep.matches('figure.chart')) { select(deep); return openPanel('charts', true); }
  const target = deep.tagName === 'LI' ? deep.parentElement : deep;
  select(target);
  if (isEditable(target)) startEdit(true);
}
let hoverRaf = 0;
function onMove(e) {
  if (hoverRaf) return;
  hoverRaf = requestAnimationFrame(() => {
    hoverRaf = 0;
    if (editing || drag || grid) return hideHover();
    const deep = deepest(e.target);
    let t = null;
    if (deep) {
      if (sel && sel.el.isConnected && sel.el.contains(deep)) { const c = chainOf(deep); t = c[c.indexOf(sel.el) + 1] || null; }
      else t = chainOf(deep)[0];
    }
    if (!t) return hideHover();
    place($('#hoverbox'), rectOf(t), 1);
  });
}
function hideHover() { $('#hoverbox').style.display = 'none'; }

function select(el, opts = {}) {
  if (!el) return clearSel();
  if (sel?.el && sel.el !== el) sel.el.removeAttribute('draggable');
  const page = el.closest('.page');
  sel = { el, file: page.dataset.file, path: pathOf(el), front: page.classList.contains('front-page') };
  if (!sel.front && !editing) el.setAttribute('draggable', 'true');
  setCurrent(sel.file, true);
  hideHover();
  renderFloat();
  positionOverlay();
  renderToolbar();
  if ((panel === 'advanced' || panel === 'charts') && !$('#panelBody').contains(document.activeElement)) renderPanel();
  if (panel === 'layers') syncLayers();
  if (opts.scroll) revealEl(el);
  hooks.select(sel);
}
function clearSel() {
  sel?.el?.removeAttribute('draggable');
  sel = null;
  positionOverlay();
  renderToolbar();
  if (panel === 'advanced') renderPanel();
  if (panel === 'layers') syncLayers();
  hooks.select(null);
}
function restoreSelection() {
  clearTimeout(pendingTimer);
  const want = pendingSel || (sel && { file: sel.file, path: sel.path });
  const reveal = !!pendingSel;
  pendingSel = null;
  sel = null;
  if (!want) { positionOverlay(); renderToolbar(); return; }
  const el = want.path ? byPath(doc(), want.file, want.path) : null;
  if (el && !el.classList.contains('page')) select(el, { scroll: reveal });
  else { clearSel(); if (reveal && want.file) scrollToPage(want.file); }
}
function revealEl(el) {
  const r = el.getBoundingClientRect(), vh = doc().documentElement.clientHeight;
  if (r.top < 40 || r.bottom > vh - 20) doc().scrollingElement.scrollBy({ top: r.top - vh / 3, behavior: 'smooth' });
}

/* ---------- overlay (selection box, floating bar, drop marks) ---------- */
function rectOf(el) { const r = el.getBoundingClientRect(); return { x: r.left * z, y: r.top * z, w: r.width * z, h: r.height * z }; }
function place(box, r, pad = 0) {
  Object.assign(box.style, { display: 'block', left: r.x - pad + 'px', top: r.y - pad + 'px', width: r.w + pad * 2 + 'px', height: r.h + pad * 2 + 'px' });
}
function positionOverlay() {
  const sb = $('#selbox'), fl = $('#float');
  hooks.overlay();
  if (!sel || !sel.el.isConnected || sel.el.ownerDocument !== doc()) { sb.style.display = 'none'; fl.style.display = 'none'; return; }
  const r = rectOf(sel.el), c = $('#canvas');
  place(sb, r, 3);
  sb.classList.toggle('editing', !!editing);
  const chip = $('#selchip');
  chip.textContent = editing ? 'Editing text · Enter or Esc to finish' : nameOf(sel.el);
  chip.classList.toggle('up', r.y + r.h + 30 > c.clientHeight);
  if (editing || !fl.childElementCount) { fl.style.display = 'none'; return; }
  fl.style.display = 'flex';
  const fw = fl.offsetWidth, fh = fl.offsetHeight;
  let x = r.x + r.w / 2 - fw / 2, y = r.y - fh - 12;
  if (y < 6) y = Math.min(r.y + r.h + 34, c.clientHeight - fh - 6);
  fl.style.left = clamp(x, 6, c.clientWidth - fw - 6) + 'px';
  fl.style.top = Math.max(6, y) + 'px';
}
function renderFloat() {
  const f = $('#float');
  f.replaceChildren();
  if (!sel) return;
  const el = sel.el;
  if (!sel.front) {
    const grip = btn({ icon: 'grip', title: 'Drag to move', cls: 'grip' });
    grip.draggable = true;
    grip.addEventListener('dragstart', (e) => {
      drag = { kind: 'move', file: sel.file, path: sel.path, el: sel.el };
      e.dataTransfer.setData('text/plain', 'move'); e.dataTransfer.effectAllowed = 'move';
    });
    grip.addEventListener('dragend', endDrag);
    f.append(grip,
      btn({ icon: 'up', title: 'Move up (Alt+↑)', onClick: () => shiftSel('up') }),
      btn({ icon: 'down', title: 'Move down (Alt+↓)', onClick: () => shiftSel('down') }),
      btn({ icon: 'copy', title: 'Duplicate (Ctrl+D)', onClick: duplicateSel }),
      btn({ icon: 'trash', title: 'Delete (Del)', onClick: deleteSel }));
  }
  if (el.parentElement && !el.parentElement.classList.contains('page')) f.append(btn({ icon: 'parent', title: 'Select the group around this (Esc goes all the way out)', onClick: () => select(el.parentElement) }));
  if (isEditable(el) || el.tagName === 'LI') f.append(btn({ icon: 'edit', title: 'Edit text (Enter)', onClick: () => startEdit() }));
  f.append(btn({ icon: 'more', title: 'Advanced: classes, style, source', onClick: () => openPanel('advanced', true) }));
}

/* =====================================================================
   Text editing, in place
   ===================================================================== */
function cleanHTML(html) {
  const t = document.createElement('template');
  t.innerHTML = html;
  const walk = (n) => {
    for (const c of [...n.childNodes]) {
      if (c.nodeType !== 1) continue;
      walk(c);
      for (const a of [...c.attributes]) if (['style', 'contenteditable', 'draggable'].includes(a.name) || a.name.startsWith('data-studio')) c.removeAttribute(a.name);
      if (c.tagName === 'FONT' || (c.tagName === 'SPAN' && !c.attributes.length)) c.replaceWith(...c.childNodes);
      else if (c.tagName === 'DIV') c.replaceWith(document.createElement('br'), ...c.childNodes);
      else if (c.tagName === 'LI' && !c.textContent.trim()) c.remove();
    }
  };
  walk(t.content);
  return t.innerHTML.replace(/&nbsp;/g, ' ').replace(/(\s*<br>\s*)+$/, '');
}
function startEdit(fromDblClick) {
  if (!sel || editing) return;
  let el = sel.el;
  if (el.tagName === 'LI') { el = el.parentElement; select(el); }
  if (!isEditable(el)) return toast("This element's text can't be edited here: pick the text inside it", true);
  el.removeAttribute('draggable');
  editing = { el, file: sel.file, path: sel.path, before: cleanHTML(el.innerHTML), tag: el.tagName.toLowerCase(), baseText: el.textContent };
  el.setAttribute('contenteditable', 'true');
  el.focus();
  // Tell the others; if a teammate is already typing here, step back
  api('lock', { file: sel.file, path: sel.path }, true).catch((e) => { if (e.status === 423 && editing?.el === el) { abortEdit(); toast(e.message, true); } });
  if (!fromDblClick) {
    const d = doc(), r = d.createRange();
    r.selectNodeContents(el); r.collapse(false);
    d.getSelection().removeAllRanges(); d.getSelection().addRange(r);
  }
  positionOverlay(); renderToolbar();
}
async function commitEdit() {
  if (!editing) return;
  const ed = editing;
  editing = null;
  const after = cleanHTML(ed.el.innerHTML);
  ed.el.removeAttribute('contenteditable');
  ed.el.ownerDocument.getSelection()?.removeAllRanges();
  if (sel?.el === ed.el && !sel.front) ed.el.setAttribute('draggable', 'true');
  positionOverlay(); renderToolbar();
  if (after !== ed.before) {
    reloadPending = false;
    try { await api('edit', { file: ed.file, path: ed.path, innerHTML: after, guard: { tag: ed.tag, baseText: ed.baseText } }); }
    catch (e) {
      let kept = false;
      if (e.info?.keep) try { await navigator.clipboard.writeText(ed.el.innerText); kept = true; } catch {}
      toast(e.message + (kept ? ' Your text was copied: paste it back in.' : ''), true);
      reloadAll();
    }
  } else {
    api('unlock', {}, true).catch(() => {});
    if (reloadPending) { reloadPending = false; reloadAll(); }
  }
}
/** Leaves a text without saving it (a teammate got there first). */
function abortEdit() {
  if (!editing) return;
  const ed = editing;
  editing = null;
  ed.el.innerHTML = ed.before;
  ed.el.removeAttribute('contenteditable');
  positionOverlay(); renderToolbar();
  reloadPending = false;
  reloadAll();
}
/** Bold / italic: on the selected words while typing, or on the whole text box otherwise. */
async function textCommand(cmd) {
  const d = doc();
  front().contentWindow.focus();
  if (editing) return d.execCommand(cmd);
  if (!sel || !isEditable(sel.el)) return;
  startEdit();
  const r = d.createRange(); r.selectNodeContents(editing.el);
  d.getSelection().removeAllRanges(); d.getSelection().addRange(r);
  d.execCommand(cmd);
  await commitEdit();
}

/* =====================================================================
   Element actions
   ===================================================================== */
const ATOMIC = 'p,h1,h2,h3,h4,h5,h6,li,ul,ol,table,thead,tbody,tfoot,tr,td,th,figcaption,figure.chart,.section-head,.running-head,.stat,.callout,[data-generated],svg,a,span,b,strong,em,i,img,.todo';
function blockOf(el) {
  const page = el.closest('.page');
  while (el.parentElement && el.parentElement !== page && (isInlineEl(el) || el.parentElement.matches(ATOMIC))) el = el.parentElement;
  return el;
}
/** New content never becomes a direct child of a .spread: each child there gets an equal share of
    the page, so it goes inside the part next to it instead. Moving a part itself is left alone. */
function intoPart(spot, item) {
  const el = spot.el;
  if (!el || spot.where === 'append' || !el.parentElement?.matches('.spread') || !isContainer(el)) return spot;
  if (item?.el && item.el.parentElement === el.parentElement) return spot;
  if (spot.where === 'after' || !el.firstElementChild) return { ...spot, el, where: 'append' };
  return { ...spot, el: el.firstElementChild, where: 'before', axis: 'y' };
}
function insertSpot() {
  if (sel && !sel.front && sel.el.isConnected) {
    const s = intoPart({ el: blockOf(sel.el), where: 'after' });
    return { file: sel.file, path: pathOf(s.el), where: s.where };
  }
  if (!current || isFrontFile(current)) return null;
  return { file: current, path: [], where: 'append' };
}
async function addHtml(html, label) {
  const spot = insertSpot();
  if (!spot) return toast('Scroll to a body page first: the title page and contents keep their fixed layout', true);
  await op('insert', { ...spot, html, label: 'Add ' + (label || 'element').toLowerCase() });
}
async function deleteSel() {
  if (!sel) return;
  if (sel.front) return toast('The title page and contents keep their layout: edit their text instead', true);
  if (sel.el.matches('h1[data-section]') || sel.el.querySelector('h1[data-section]')) {
    if (!confirm('This removes a section title that the outline check and the table of contents need. Delete it anyway?')) return;
  }
  const s = sel; clearSel();
  await op('remove', { file: s.file, path: s.path });
}
async function duplicateSel() { if (sel && !sel.front) await op('duplicate', { file: sel.file, path: sel.path }); }
async function shiftSel(dir) { if (sel && !sel.front) await op('shift', { file: sel.file, path: sel.path, dir }); }
async function copySel(cut) {
  if (!sel || sel.front) return;
  try {
    clipboard = (await api('outer', { file: sel.file, path: sel.path }, true)).html;
    if (cut) await deleteSel(); else toast('Copied: paste with Ctrl+V on any body page');
  } catch (e) { toast(e.message, true); }
}
async function paste() { if (clipboard) await addHtml(clipboard, 'pasted element'); }
async function setClass(el, value, label) {
  const page = el.closest('.page');
  el.className = value || '';
  positionOverlay();
  await op('attr', { file: page.dataset.file, path: el === page ? [] : pathOf(el), name: 'class', value: value || null, label });
  renderToolbar();
}
function swapClass(el, group, cls) {
  const list = [...el.classList].filter((c) => !group.includes(c));
  if (cls) list.push(cls);
  return list.join(' ');
}
const photoHtml = (img) => /\.svg$/i.test(img.built)
  ? `<img class="photo contain h-s" src="${img.built}" alt="${esc(altFrom(img.raw))}">`
  : `<img class="photo h-m" src="${img.built}" alt="${esc(altFrom(img.raw))}">`;
async function usePhoto(img) {
  if (sel?.el.tagName === 'IMG') {
    sel.el.src = '/' + img.built;
    const r = await op('attrs', { file: sel.file, path: sel.path, attrs: { src: img.built, alt: altFrom(img.raw) }, label: 'Replace photo' });
    return r && toast('Photo replaced');
  }
  await addHtml(photoHtml(img), 'photo');
}
async function addChart(type) {
  const spot = insertSpot();
  if (!spot) return toast('Scroll to a body page first', true);
  const r = await op('insert', { ...spot, chart: type, label: 'Add chart' });
  if (r) openPanel('charts', true);
}

/* =====================================================================
   Drag and drop: panel items, photos from your computer, and moving elements
   ===================================================================== */
function axisOf(box) {
  const s = cs(box);
  if (s.display.includes('grid')) return 'grid';
  if (s.display.includes('flex') && !s.flexDirection.startsWith('column')) return 'x';
  return 'y';
}
const CONTAINER_TAGS = ['DIV', 'SECTION', 'HEADER', 'FOOTER', 'FIGURE', 'ARTICLE', 'ASIDE', 'MAIN'];
const isContainer = (el) => CONTAINER_TAGS.includes(el.tagName) && !el.matches(ATOMIC) && !el.matches('.dash, .divider, .rule');
function beforeAfter(el, x, y, page) {
  const axis = axisOf(el.parentElement), r = el.getBoundingClientRect();
  const before = axis === 'y' ? y < r.top + r.height / 2 : x < r.left + r.width / 2;
  return { el, where: before ? 'before' : 'after', page, axis: axis === 'y' ? 'y' : 'x' };
}
function spotIn(box, x, y, item, page) {
  const kids = [...box.children].filter((c) => !c.matches('.page-footer, [data-bleed], script, style') && c.getClientRects().length && c !== item.el);
  if (!kids.length) return { el: box, where: 'append', page };
  const axis = axisOf(box);
  if (axis === 'grid') {
    let best = null, bd = Infinity;
    for (const k of kids) { const r = k.getBoundingClientRect(); const d = Math.hypot(x - (r.left + r.width / 2), y - (r.top + r.height / 2)); if (d < bd) { bd = d; best = k; } }
    return beforeAfter(best, x, y, page);
  }
  for (const k of kids) {
    const r = k.getBoundingClientRect();
    if (axis === 'y' ? y < r.top + r.height / 2 : x < r.left + r.width / 2) return { el: k, where: 'before', page, axis };
  }
  return { el: kids.at(-1), where: 'after', page, axis };
}
function spotAt(d, x, y, item) {
  const hit = d.elementFromPoint(x, y);
  const page = hit?.closest('.page');
  if (!page || page.classList.contains('front-page')) return null;
  if (item.kind === 'photo' || item.kind === 'files') {
    const img = hit.closest('img');
    if (img && !img.closest('[data-generated], [data-bleed]')) return { replace: img, page };
  }
  let el = hit.closest('[data-generated]') || hit;
  if (el.classList.contains('page-footer')) el = page;
  if (el === page) return intoPart(spotIn(page, x, y, item, page), item);
  el = blockOf(el);
  if (item.el && (item.el === el || item.el.contains(el))) return null;
  if (el === hit && isContainer(el)) return intoPart(spotIn(el, x, y, item, page), item);
  return intoPart(beforeAfter(el, x, y, page), item);
}
function showDrop(spot) {
  const line = $('#dropline'), box = $('#dropbox');
  line.style.display = box.style.display = 'none';
  if (!spot) return;
  if (spot.replace) return place(box, rectOf(spot.replace), 3);
  if (spot.where === 'append') return place(box, rectOf(spot.el), 3);
  const r = rectOf(spot.el), before = spot.where === 'before';
  if (spot.axis === 'x') place(line, { x: before ? r.x - 6 : r.x + r.w + 3, y: r.y, w: 3, h: r.h });
  else place(line, { x: r.x, y: before ? r.y - 6 : r.y + r.h + 3, w: r.w, h: 3 });
}
function endDrag() { drag = null; showDrop(null); dragJustEnded = true; setTimeout(() => (dragJustEnded = false), 80); positionOverlay(); }
function wireDrops(d) {
  d.addEventListener('dragstart', (e) => {
    if (sel && !editing && !sel.front && sel.el.contains(e.target)) {
      drag = { kind: 'move', file: sel.file, path: sel.path, el: sel.el };
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', 'move');
      $('#float').style.display = 'none';
    } else e.preventDefault();
  });
  d.addEventListener('dragover', (e) => {
    const item = drag || (e.dataTransfer.types.includes('Files') ? { kind: 'files' } : null);
    if (!item || item.kind === 'page') return;
    const spot = spotAt(d, e.clientX, e.clientY, item);
    showDrop(spot);
    e.preventDefault();
    e.dataTransfer.dropEffect = spot ? (item.kind === 'move' ? 'move' : 'copy') : 'none';
  });
  d.addEventListener('dragleave', (e) => { if (!e.relatedTarget) showDrop(null); });
  d.addEventListener('drop', async (e) => {
    e.preventDefault();
    const files = [...(e.dataTransfer.files || [])];
    const item = drag || (files.length ? { kind: 'files' } : null);
    const spot = item ? spotAt(d, e.clientX, e.clientY, item) : null;
    endDrag();
    if (item && spot) await dropInto(item, spot, files);
  });
  d.addEventListener('dragend', endDrag);
}
async function dropInto(item, spot, files) {
  const file = spot.page.dataset.file;
  if (spot.replace) {
    const path = pathOf(spot.replace);
    let img = item;
    if (item.kind === 'files') { const up = await uploadFiles(files); if (!up.length) return; img = up[0]; }
    const r = await op('attrs', { file, path, attrs: { src: img.built, alt: altFrom(img.raw) }, label: 'Replace photo' });
    if (r) expectSelection({ file, path });
    return;
  }
  const to = { file, path: spot.el === spot.page ? [] : pathOf(spot.el), where: spot.where };
  if (item.kind === 'move') return op('move', { file: item.file, path: item.path, to });
  if (item.kind === 'html') return op('insert', { ...to, html: item.html, label: 'Add ' + item.label.toLowerCase() });
  if (item.kind === 'photo') return op('insert', { ...to, html: photoHtml(item), label: 'Add photo' });
  if (item.kind === 'chart') { const r = await op('insert', { ...to, chart: item.type, label: 'Add chart' }); if (r) openPanel('charts', true); return; }
  if (item.kind === 'files') {
    const up = await uploadFiles(files);
    if (up.length) await op('insert', { ...to, html: up.map(photoHtml).join('\n'), label: up.length > 1 ? 'Add photos' : 'Add photo' });
  }
}
/** Panel items: click to add after the selection, or drag onto a page. */
function draggableItem(el, item, onClick) {
  el.draggable = true;
  el.addEventListener('dragstart', (e) => { drag = item; e.dataTransfer.setData('text/plain', item.label || item.kind); e.dataTransfer.effectAllowed = 'copy'; });
  el.addEventListener('dragend', endDrag);
  el.addEventListener('click', onClick);
  return el;
}
async function uploadFiles(files) {
  const out = [];
  for (const f of files) {
    if (!/^image\//.test(f.type) && !/\.(heic|tiff?)$/i.test(f.name)) { toast(`${f.name} isn't an image`, true); continue; }
    setStatus('busy', `Uploading ${f.name}…`);
    try {
      const r = await fetch('/api/upload?name=' + encodeURIComponent(f.name), { method: 'POST', body: f });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      out.push(j);
    } catch (e) { toast(e.message, true); }
  }
  setStatus('ok', 'Saved');
  if (out.length) { toast(out.length > 1 ? `${out.length} photos uploaded` : `Uploaded ${out[0].raw}`); await refreshState(); if (panel === 'photos') renderPanel(); }
  return out;
}

/* =====================================================================
   Pages: thumbnail strip and page actions
   ===================================================================== */
const TZ = 0.105;
const THUMB_CSS = `
  html, body { background: transparent !important; }
  body { display: flex; gap: 60px; padding: 46px 60px 0; width: max-content; margin: 0; align-items: flex-start; }
  .t { position: relative; cursor: pointer; padding-bottom: 150px; }
  .t .page { margin: 0 !important; box-shadow: 0 0 0 3px rgba(31,35,40,.07), 0 12px 30px rgba(31,35,40,.1); pointer-events: none; }
  .t:hover .page { box-shadow: 0 0 0 14px #ba9561; }
  .t.cur .page { box-shadow: 0 0 0 22px #7b61ff; }
  .t .lbl { position: absolute; left: 0; right: 0; bottom: 20px; text-align: center; font: 500 84px "DM Sans", sans-serif; color: #6b7078; }
  .t.cur .lbl { color: #7b61ff; }
  .t.over .lbl { color: #d93a3a; }
  .t.dragging { opacity: .35; }
  .ins { position: absolute; top: 40px; width: 22px; height: 1080px; margin-left: -41px; background: #7b61ff; border-radius: 11px; display: none; }
`;
let thumbTicket = 0;
async function loadThumbs() {
  const f = $('#thumbs'), ticket = ++thumbTicket;
  Object.assign(f.style, { width: '60000px', height: '1400px', transform: `scale(${TZ})` });
  await whenReady(f, '/book.html?thumbs=' + Date.now());
  if (ticket !== thumbTicket) return;
  const d = f.contentDocument;
  d.head.append(Object.assign(d.createElement('style'), { textContent: THUMB_CSS }));
  for (const page of d.querySelectorAll('.page')) {
    const fx = pageFacts(page);
    const t = d.createElement('div');
    t.className = 't' + (fx.num && fx.num > state.bodyLimit ? ' over' : '');
    t.dataset.file = fx.file;
    if (fx.num) { t.dataset.body = '1'; t.draggable = true; }
    t.title = [fx.label, fx.section].filter(Boolean).join(' · ');
    page.before(t);
    t.append(page, Object.assign(d.createElement('div'), { className: 'lbl', textContent: fx.num ?? (fx.label === 'Title page' ? 'Title' : 'Contents') }));
  }
  const ins = Object.assign(d.createElement('div'), { className: 'ins' });
  d.body.append(ins);
  const W = d.body.scrollWidth, H = d.body.scrollHeight;
  Object.assign(f.style, { width: W + 'px', height: H + 'px' });
  Object.assign($('#stripSizer').style, { width: W * TZ + 'px' });
  document.documentElement.style.setProperty('--strip-h', Math.ceil(H * TZ) + 14 + 'px');

  d.addEventListener('click', (e) => {
    const t = e.target.closest('.t'); if (!t) return;
    clearSel();
    if (grid) toggleGrid(false);
    scrollToPage(t.dataset.file, true);
  });
  const bodies = () => [...d.querySelectorAll('.t[data-body]')];
  const indexAt = (x) => bodies().filter((t) => t.dataset.file !== drag?.file).filter((t) => t.offsetLeft + t.offsetWidth / 2 < x).length;
  d.addEventListener('dragstart', (e) => {
    const t = e.target.closest?.('.t[data-body]');
    if (!t) return e.preventDefault();
    drag = { kind: 'page', file: t.dataset.file };
    e.dataTransfer.setData('text/plain', 'page'); e.dataTransfer.effectAllowed = 'move';
    t.classList.add('dragging');
  });
  d.addEventListener('dragover', (e) => {
    if (drag?.kind !== 'page') return;
    e.preventDefault();
    const x = e.clientX + d.scrollingElement.scrollLeft;
    const others = bodies().filter((t) => t.dataset.file !== drag.file), i = indexAt(x);
    const ref = others[i] || others.at(-1);
    if (!ref) return;
    ins.style.display = 'block';
    ins.style.left = (others[i] ? ref.offsetLeft : ref.offsetLeft + ref.offsetWidth + 60) + 'px';
  });
  d.addEventListener('drop', async (e) => {
    if (drag?.kind !== 'page') return;
    e.preventDefault();
    const file = drag.file, index = indexAt(e.clientX + d.scrollingElement.scrollLeft);
    ins.style.display = 'none';
    endDrag();
    await pageAction('move', file, index);
  });
  d.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); e.dataTransfer.dropEffect = 'none'; } });
  d.addEventListener('drop', (e) => e.preventDefault());
  d.addEventListener('dragend', () => { ins.style.display = 'none'; d.querySelectorAll('.dragging').forEach((t) => t.classList.remove('dragging')); endDrag(); });
  if (current) setCurrent(current, true);
}
async function pageAction(act, file, index) {
  const list = [...doc().querySelectorAll('.page.body')].map((p) => p.dataset.file);
  const i = list.indexOf(file);
  const facts = pageFacts(doc().querySelector(`.page[data-file="${CSS.escape(file)}"]`));
  if (act === 'up' || act === 'down') {
    const to = act === 'up' ? i - 1 : i + 1;
    if (to < 0 || to >= list.length) return toast(act === 'up' ? 'Already the first page' : 'Already the last page');
    return pageAction('move', file, to);
  }
  if (act === 'remove' && !confirm(`Delete ${facts.label}${facts.section ? ` (${facts.section})` : ''}? You can undo this with Ctrl+Z.`)) return;
  if (act === 'add' && list.length >= (state.bodyLimit || 20)) toast(`That makes ${list.length + 1} body pages: DECA allows ${state.bodyLimit} (5 penalty points for each extra page)`, true);
  clearSel();
  const r = await op('page', { op: act, file, index });
  if (r?.file) expectSelection({ file: r.file, path: null });
}

/* =====================================================================
   Contextual toolbar
   ===================================================================== */
let popAnchor = null;
function openPop(anchor, content, align = 'left') {
  const p = $('#pop');
  if (popAnchor === anchor && p.classList.contains('open')) return closePop();
  p.replaceChildren(content);
  p.classList.add('open');
  popAnchor = anchor;
  const r = anchor.getBoundingClientRect();
  let x = align === 'right' ? r.right - p.offsetWidth : r.left, y = r.bottom + 6;
  if (align === 'side') { x = r.right + 10; y = r.bottom - p.offsetHeight; }   // beside the rail, growing upwards
  else if (y + p.offsetHeight > innerHeight - 8) y = Math.max(8, r.top - p.offsetHeight - 6);
  y = clamp(y, 8, Math.max(8, innerHeight - p.offsetHeight - 8));
  p.style.left = clamp(x, 8, innerWidth - p.offsetWidth - 8) + 'px';
  p.style.top = y + 'px';
}
function closePop() { $('#pop').classList.remove('open'); popAnchor = null; }
document.addEventListener('mousedown', (e) => {
  if (popAnchor && !$('#pop').contains(e.target) && !popAnchor.contains(e.target)) closePop();
  if (editing && !e.target.closest('#toolbar, #pop')) commitEdit();
}, true);

function menu(items, currentIdx, onPick, { previews } = {}) {
  const box = h('div');
  items.forEach((it, i) => {
    const b = btn({ cls: 'menu-item' + (i === currentIdx ? ' sel' : ''), keep: true, onClick: () => { closePop(); onPick(it, i); } });
    if (previews && it.html) b.append(preview(it.html, 420, 0.55));
    else b.append(h('span', {}, it.label, it.hint ? h('small', {}, it.hint) : null));
    box.append(b);
  });
  return box;
}
function palette(title, items, currentCls, onPick) {
  const box = h('div', {}, h('h4', {}, title));
  const pal = h('div', { class: 'pal' });
  for (const it of items) {
    const color = it.token ? tokenValue(it.token) : null;
    const b = btn({ cls: (color ? '' : 'none') + (it.cls === currentCls ? ' sel' : ''), title: it.label, keep: true, onClick: () => { closePop(); onPick(it); } });
    if (color) b.style.background = color;
    pal.append(b);
  }
  box.append(pal);
  return box;
}
const currentOf = (el, items) => items.find((it) => it.cls && el.classList.contains(it.cls)) || items[0];

function renderToolbar() {
  const tb = $('#toolbar');
  tb.replaceChildren();
  if (grid) { tb.append(h('div', { class: 'what' }, 'Grid view', h('small', {}, 'Click a page to open it · drag pages in the strip below to reorder'))); return; }
  if (!sel) return pageTools(tb);
  const el = sel.el, kind = kindOf(el);
  tb.append(h('div', { class: 'what' }, nameOf(el)));
  if (!sel.front && el.matches('table.gantt td:not(:first-child)')) ganttTools(tb, el);
  if (kind === 'text' || kind === 'list') textTools(tb, el, kind);
  if (kind === 'image') imageTools(tb, el);
  if (kind === 'chart') chartTools(tb, el);
  if (kind === 'box' && !sel.front && el.matches('.grid-2, .grid-3, .grid-4')) columnTools(tb, el);
  if (kind === 'box' && !sel.front && el.matches('div, header, section, figure, aside')) fillTools(tb, el);
  if (!sel.front && kind !== 'generated') spacingTools(tb, el);
  if (kind === 'generated') tb.append(h('span', { class: 'hint' }, 'Filled in automatically from book.config.json and the page headings'));
  if (el.matches('table.gantt')) tb.append(h('span', { class: 'hint' }, 'Ctrl+click a month cell to fill it'));
  tb.append(h('div', { class: 'spacer' }));
  tb.append(btn({ icon: 'advanced', label: 'Advanced', title: 'Classes, inline style and the source line', onClick: () => openPanel('advanced', true) }));
}
function textTools(tb, el, kind) {
  const canStyle = !sel.front && ['P', 'H2', 'H3', 'SPAN', 'FIGCAPTION'].includes(el.tagName) && !el.closest('[data-generated]');
  if (canStyle) {
    const cur = TEXT_STYLES.find((s) => s.tag === el.tagName.toLowerCase() && (s.cls ? el.classList.contains(s.cls) : !STYLE_CLASSES.some((c) => el.classList.contains(c))));
    const dd = btn({ cls: 'ghost dd', label: cur ? cur.label : 'Custom', after: 'chevron', title: 'Text style', keep: true });
    dd.onclick = () => openPop(dd, menu(TEXT_STYLES, TEXT_STYLES.indexOf(cur), (s) =>
      op('style', { file: sel.file, path: sel.path, tag: s.tag, cls: swapClass(el, STYLE_CLASSES, s.cls) || null }), { previews: true }));
    tb.append(dd, h('div', { class: 'sep' }));
  }
  tb.append(
    btn({ icon: 'bold', title: 'Bold (Ctrl+B)', keep: true, onClick: () => textCommand('bold') }),
    btn({ icon: 'italic', title: 'Italic (Ctrl+I)', keep: true, onClick: () => textCommand('italic') }));
  const colorGroup = TEXT_COLORS.map((c) => c.cls).filter(Boolean);
  const cc = currentOf(el, TEXT_COLORS);
  const cb = btn({ cls: 'ico colorbtn', html: icon('color') + `<i style="background:${cc.token ? tokenValue(cc.token) : 'currentColor'}"></i>`, title: 'Text colour', keep: true });
  cb.onclick = () => openPop(cb, palette('Text colour', TEXT_COLORS, cc.cls, (c) => setClass(el, swapClass(el, colorGroup, c.cls), 'Text colour')));
  tb.append(cb, h('div', { class: 'sep' }));
  const aligns = [['alignLeft', '', 'Align left'], ['alignCenter', 'ta-center', 'Centre'], ['alignRight', 'ta-right', 'Align right']];
  for (const [ic, cls, title] of aligns) {
    const on = cls ? el.classList.contains(cls) : !el.classList.contains('ta-center') && !el.classList.contains('ta-right');
    const b = btn({ icon: ic, title, cls: 'ico' + (on ? ' on' : ''), keep: true, onClick: () => setClass(el, swapClass(el, ['ta-center', 'ta-right'], cls), title) });
    tb.append(b);
  }
  tb.append(h('div', { class: 'sep' }));
  if (editing) tb.append(btn({ label: 'Done', cls: 'primary', onClick: () => commitEdit() }));
  else tb.append(btn({ icon: 'edit', label: 'Edit text', onClick: () => startEdit() }));
  if (el.tagName === 'H2' && !/^[A-Z]\./.test(el.textContent.trim())) tb.append(h('span', { class: 'warn' }, h('span', { html: icon('warn') }), 'Start with its letter (A., B., …) so the contents page lists it'));
}
function imageTools(tb, el) {
  tb.append(btn({ icon: 'swap', label: 'Replace', title: 'Pick another photo', onClick: () => { openPanel('photos', true); toast('Click a photo to swap it in, or drag one onto this photo'); } }));
  if (el.classList.contains('photo')) {
    const shapeGroup = PHOTO_SHAPES.map((s) => s.cls).filter(Boolean), sizeGroup = PHOTO_SIZES.map((s) => s.cls).filter(Boolean);
    const sh = currentOf(el, PHOTO_SHAPES), sz = currentOf(el, PHOTO_SIZES);
    const sb = btn({ cls: 'ghost dd', icon: 'shape', label: sh.label, after: 'chevron', title: 'Shape' });
    sb.onclick = () => openPop(sb, menu(PHOTO_SHAPES, PHOTO_SHAPES.indexOf(sh), (s) => setClass(el, swapClass(el, shapeGroup, s.cls), 'Photo shape')));
    const zb = btn({ cls: 'ghost dd', icon: 'size', label: sz.label.replace(/ \(.*/, ''), after: 'chevron', title: 'Height' });
    zb.onclick = () => openPop(zb, menu(PHOTO_SIZES, PHOTO_SIZES.indexOf(sz), (s) => setClass(el, swapClass(el, sizeGroup, s.cls), 'Photo size')));
    tb.append(sb, zb);
  }
  const alt = h('input', { type: 'text', class: 'alt', placeholder: 'Describe the photo (alt text)', value: el.getAttribute('alt') || '' });
  alt.addEventListener('change', () => op('attr', { file: sel.file, path: sel.path, name: 'alt', value: alt.value, label: 'Photo description' }));
  tb.append(h('div', { class: 'sep' }), alt);
}
function chartTools(tb, el) {
  const name = el.dataset.chart, data = state.charts[name];
  tb.append(h('small', { class: 'hint' }, name));
  tb.append(btn({ icon: 'data', label: 'Edit data', cls: 'primary', onClick: () => openPanel('charts', true) }));
  if (data) {
    const types = state.chartTypes.map((t) => ({ label: CHART_INFO[t].label, value: t }));
    const tbn = btn({ cls: 'ghost dd', icon: 'charts', label: CHART_INFO[data.type]?.label || data.type, after: 'chevron', title: 'Chart type' });
    tbn.onclick = () => openPop(tbn, menu(types, types.findIndex((t) => t.value === data.type), (t) => saveChart(name, { ...data, type: t.value })));
    tb.append(tbn);
  }
  const hgt = el.dataset.height || '2.2';
  const sz = CHART_SIZES.find((s) => s.value === hgt) || { label: hgt + ' in' };
  const sb = btn({ cls: 'ghost dd', icon: 'size', label: sz.label, after: 'chevron', title: 'Chart height' });
  sb.onclick = () => openPop(sb, menu(CHART_SIZES, CHART_SIZES.indexOf(sz), (s) => op('attr', { file: sel.file, path: sel.path, name: 'data-height', value: s.value, label: 'Chart size' })));
  tb.append(sb);
}
function fillTools(tb, el) {
  const isCard = el.classList.contains('card');
  const items = isCard ? [...FILLS, ...CARD_FILLS] : FILLS;
  const group = items.map((f) => f.cls).filter(Boolean);
  const cur = currentOf(el, items);
  const fb = btn({ cls: 'ghost dd', html: icon('fill') + `<span class="chipc" style="background:${cur.token ? tokenValue(cur.token) : 'transparent'}"></span>`, label: 'Fill', after: 'chevron', title: 'Background colour' });
  fb.onclick = () => openPop(fb, palette(isCard ? 'Card colour' : 'Background', items, cur.cls, (f) => setClass(el, swapClass(el, group, f.cls), 'Fill colour')));
  tb.append(fb);
}
/** Space above the element and, for a group, between its items: classes from components.css. */
function spacingTools(tb, el) {
  if (el.matches('td, th, tr, thead, tbody, tfoot, li') || isInlineEl(el)) return;
  const above = SPACE_ABOVE.map((s) => s.cls).filter(Boolean), inside = SPACE_INSIDE.map((s) => s.cls).filter(Boolean);
  const group = /flex|grid/.test(cs(el).display) && el.children.length > 1;
  const on = [...above, ...inside].some((c) => el.classList.contains(c));
  const b = btn({ cls: 'ghost dd' + (on ? ' on' : ''), icon: 'spacing', label: 'Spacing', after: 'chevron', title: 'Space above this, and between the items inside it' });
  b.onclick = () => {
    const box = h('div', {}, h('h4', {}, 'Space above'),
      menu(SPACE_ABOVE, SPACE_ABOVE.indexOf(currentOf(el, SPACE_ABOVE)), (s) => setClass(el, swapClass(el, above, s.cls), 'Spacing')));
    if (group) box.append(h('h4', {}, 'Space between the items inside'),
      menu(SPACE_INSIDE, SPACE_INSIDE.indexOf(currentOf(el, SPACE_INSIDE)), (s) => setClass(el, swapClass(el, inside, s.cls), 'Spacing')));
    openPop(b, box);
  };
  tb.append(b);
}
/** Number of columns and their widths, for .grid-2/3/4. */
function columnTools(tb, el) {
  const counts = GRID_COUNTS.map((g) => g.cls);
  const count = GRID_COUNTS.find((g) => el.classList.contains(g.cls));
  const ratios = GRID_RATIOS[count.cls], allRatios = Object.values(GRID_RATIOS).flat().map((r) => r.cls).filter(Boolean);
  const ratio = currentOf(el, ratios);
  const cb = btn({ cls: 'ghost dd', icon: 'columns', label: count.label, after: 'chevron', title: 'Number of columns' });
  cb.onclick = () => openPop(cb, menu(GRID_COUNTS, GRID_COUNTS.indexOf(count), (g) => setClass(el, swapClass(el, [...counts, ...allRatios], g.cls), 'Columns')));
  tb.append(cb);
  if (ratios.length > 1) {
    const rb = btn({ cls: 'ghost dd', label: ratio.label.replace(/ \(.*/, ''), after: 'chevron', title: 'Column widths' });
    rb.onclick = () => openPop(rb, menu(ratios, ratios.indexOf(ratio), (r) => setClass(el, swapClass(el, allRatios, r.cls), 'Column widths')));
    tb.append(rb);
  }
  tb.append(h('div', { class: 'sep' }));
}
/** A month cell in a Gantt chart: empty, a bar (.on) or a milestone (.key). */
function ganttTools(tb, el) {
  const states = [['', 'Empty'], ['on', 'Bar'], ['key', 'Milestone']];
  for (const [cls, label] of states) {
    const isOn = cls ? el.classList.contains(cls) : !el.classList.contains('on') && !el.classList.contains('key');
    tb.append(btn({ label, cls: 'ghost' + (isOn ? ' on' : ''), title: `Make this cell ${label.toLowerCase()}`, onClick: () => setClass(el, swapClass(el, ['on', 'key'], cls), 'Gantt cell') }));
  }
  tb.append(h('div', { class: 'sep' }));
}
function pageTools(tb) {
  const page = current && doc()?.querySelector(`.page[data-file="${CSS.escape(current)}"]`);
  if (!page) return;
  const f = pageFacts(page);
  tb.append(h('div', { class: 'what' }, f.label, h('small', {}, f.section)));
  if (f.front) {
    tb.append(h('span', { class: 'hint' }, 'Fixed layout · names and dates come from Book details'));
    if (page.querySelector('[data-toc-target]')) tb.append(h('div', { class: 'spacer' }), btn({ icon: 'plus', label: 'Add page', onClick: () => pageAction('add', f.file) }));
    return;
  }
  const group = FILLS.map((x) => x.cls).filter(Boolean), cur = currentOf(page, FILLS);
  const fb = btn({ cls: 'ghost dd', html: icon('fill') + `<span class="chipc" style="background:${cur.token ? tokenValue(cur.token) : '#fff'}"></span>`, label: 'Background', after: 'chevron' });
  fb.onclick = () => openPop(fb, palette('Page background', FILLS, cur.cls, (x) => setClass(page, swapClass(page, group, x.cls), 'Page background')));
  tb.append(fb, h('div', { class: 'sep' }),
    btn({ icon: 'plus', label: 'Add page', onClick: () => pageAction('add', f.file) }),
    btn({ icon: 'copy', label: 'Duplicate', onClick: () => pageAction('duplicate', f.file) }),
    btn({ icon: 'up', title: 'Move page up', onClick: () => pageAction('up', f.file) }),
    btn({ icon: 'down', title: 'Move page down', onClick: () => pageAction('down', f.file) }),
    btn({ icon: 'trash', label: 'Delete', cls: 'ghost danger', onClick: () => pageAction('remove', f.file) }));
  if (f.overflow) tb.append(h('span', { class: 'warn' }, h('span', { html: icon('warn') }), 'Content runs past the bottom margin'));
}

/* =====================================================================
   Side panels
   ===================================================================== */
const PANELS = [
  { id: 'text', label: 'Text', icon: 'text' },
  { id: 'elements', label: 'Elements', icon: 'elements' },
  { id: 'photos', label: 'Photos', icon: 'photos' },
  { id: 'charts', label: 'Charts', icon: 'charts' },
  { id: 'pages', label: 'Pages', icon: 'pages' },
  { id: 'team', label: 'Team', icon: 'team' },
  { gap: true },
  { id: 'more', label: 'More', icon: 'more' },
];
/** The panels behind the rail's More button (the rest of the editor opens them too: Ctrl+F, the toolbar's Advanced). */
const MORE = [
  { id: 'brand', label: 'Brand kit', icon: 'brand', sub: 'Colours, fonts and sizes' },
  { id: 'details', label: 'Book details', icon: 'details', sub: 'Names, school, date and title' },
  { id: 'layers', label: 'Layers', icon: 'layers', sub: 'Everything on this page, in order' },
  { id: 'find', label: 'Find and replace', icon: 'search', sub: 'Search the whole book', key: 'Ctrl F' },
  { id: 'advanced', label: 'Advanced', icon: 'advanced', sub: 'Classes, style and the source line' },
];
const TITLES = { text: 'Text', elements: 'Elements', photos: 'Photos', charts: 'Charts', pages: 'Pages', brand: 'Brand kit', details: 'Book details', team: 'Team', layers: 'Layers', find: 'Find and replace', advanced: 'Advanced' };
function renderRail() {
  const r = $('#rail');
  r.replaceChildren();
  for (const p of PANELS) {
    if (p.gap) { r.append(h('div', { class: 'rail-gap' })); continue; }
    const b = btn({ cls: '', icon: p.icon, label: p.label, onClick: () => (p.id === 'more' ? moreMenu(b) : openPanel(p.id)) });
    b.dataset.panel = p.id;
    if (p.id === 'more') b.title = 'Brand kit, book details, layers, find and replace, advanced, shortcuts';
    r.append(b);
  }
  markRail();
}
function moreMenu(anchor) {
  const box = h('div', { class: 'more-menu' });
  const closed = document.body.classList.contains('panel-closed');
  for (const m of MORE) {
    const b = h('button', { type: 'button', class: 'menu-item' + (!closed && panel === m.id ? ' sel' : ''), 'data-panel': m.id, html: icon(m.icon),
      onClick: () => { closePop(); openPanel(m.id, true); } }, h('span', {}, m.label, h('small', {}, m.sub)));
    if (m.key) b.append(h('kbd', {}, m.key));
    box.append(b);
  }
  box.append(h('div', { class: 'menu-sep' }),
    h('button', { type: 'button', class: 'menu-item', 'data-panel': 'shortcuts', html: icon('help'), onClick: () => shortcuts(anchor) }, h('span', {}, 'Keyboard shortcuts')));
  openPop(anchor, box, 'side');
}
function markRail() {
  const closed = document.body.classList.contains('panel-closed');
  const inMore = MORE.some((m) => m.id === panel);
  document.querySelectorAll('.rail button').forEach((b) => b.classList.toggle('active', !closed && (b.dataset.panel === panel || (b.dataset.panel === 'more' && inMore))));
  highlightFind();
}
function openPanel(id, keepOpen) {
  const closed = document.body.classList.contains('panel-closed');
  if (id === panel && !closed && !keepOpen) document.body.classList.add('panel-closed');
  else { panel = id; document.body.classList.remove('panel-closed'); renderPanel(); }
  markRail();
}
function renderPanel() {
  if (document.body.classList.contains('panel-closed') || !state) return;
  $('#panelTitle').textContent = panel === 'team' && !state.live ? 'Page tracker' : TITLES[panel];
  const b = $('#panelBody');
  const top = b.scrollTop;
  b.classList.toggle('flush', panel === 'team');
  if (panel === 'team' && hooks.team) return hooks.team(b); // keeps its own frame between redraws
  hooks.panel?.(panel);
  b.replaceChildren();
  ({ text: textPanel, elements: elementsPanel, photos: photosPanel, charts: chartsPanel, pages: pagesPanel, brand: brandPanel, details: detailsPanel, team: () => {}, layers: layersPanel, find: findPanel, advanced: advancedPanel })[panel](b);
  if (panel !== 'find') highlightFind();
  b.scrollTop = top;
}
const addHint = () => h('p', { class: 'hint' }, 'Click to add after the selected element (or at the end of the page), or drag it to the exact spot.');

function tile(item) {
  const t = h('div', { class: 'tile' + (item.wide ? ' wide' : '') + (item.text ? ' text-tile' : ''), title: item.label });
  t.append(preview(item.html, item.text ? 400 : item.wide ? 600 : 300, item.text ? 0.74 : item.wide ? 0.5 : 0.48), h('div', { class: 'tile-label' }, item.label));
  return draggableItem(t, { kind: 'html', html: item.html, label: item.label }, () => addHtml(item.html, item.label));
}
function textPanel(b) {
  const big = h('div', { class: 'addbig' });
  for (const [cls, label, s] of [['a1', 'Add a subsection title', TEXT_STYLES[0]], ['a2', 'Add a heading', TEXT_STYLES[1]], ['a3', 'Add a paragraph', TEXT_STYLES[2]]]) {
    big.append(draggableItem(btn({ label, cls }), { kind: 'html', html: s.html, label: s.label }, () => addHtml(s.html, s.label)));
  }
  b.append(big, addHint(), h('h3', {}, 'Text styles'));
  const tiles = h('div', { class: 'tiles' });
  for (const s of TEXT_STYLES.slice(3)) tiles.append(tile({ label: s.label, html: s.html, wide: true, text: true }));
  tiles.append(tile({ label: 'Bullet list', html: LIST_HTML, wide: true, text: true }));
  b.append(tiles);
  b.append(h('p', { class: 'hint' }, 'Fonts and sizes come from the brand kit, so every page stays consistent. To restyle text already on a page, select it and use the Text style menu in the toolbar.'));
}
function elementsPanel(b) {
  const search = h('input', { type: 'search', class: 'search', placeholder: 'Search elements' });
  const list = h('div');
  const draw = () => {
    list.replaceChildren();
    const q = search.value.trim().toLowerCase();
    for (const g of ELEMENTS) {
      const items = g.items.filter((it) => !q || it.label.toLowerCase().includes(q) || g.group.toLowerCase().includes(q));
      if (!items.length) continue;
      const tiles = h('div', { class: 'tiles' });
      items.forEach((it) => tiles.append(tile(it)));
      list.append(h('h3', {}, g.group), tiles);
    }
  };
  search.addEventListener('input', draw);
  b.append(search, addHint(), list);
  draw();
}
function photosPanel(b) {
  const zone = h('div', { class: 'dropzone', html: icon('upload') }, h('div', {}, h('b', {}, 'Upload photos'), ' or drop them here'), h('small', {}, 'They are copied into src/assets/images/raw and compressed for print'));
  zone.addEventListener('click', () => $('#filePick').click());
  zone.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); zone.classList.add('over'); } });
  zone.addEventListener('dragleave', () => zone.classList.remove('over'));
  zone.addEventListener('drop', (e) => { e.preventDefault(); zone.classList.remove('over'); uploadFiles([...e.dataTransfer.files]); });
  const replacing = sel?.el.tagName === 'IMG';
  b.append(zone, h('p', { class: 'hint' }, replacing ? 'A photo is selected: click a photo below to swap it in.' : 'Click to add a photo, drag it to a spot, or drop it onto a photo on the page to replace it. You can also drop photos from your computer straight onto a page.'));
  const grid = h('div', { class: 'photos' });
  for (const img of state.images) {
    const t = h('div', { class: 'photo-tile' + (/\.svg$/i.test(img.raw) ? ' svg' : ''), title: img.raw }, h('img', { src: '/' + img.built, alt: '', loading: 'lazy' }), h('span', {}, altFrom(img.raw)));
    grid.append(draggableItem(t, { kind: 'photo', ...img, label: 'photo' }, () => usePhoto(img)));
  }
  b.append(grid);
}
function chartsPanel(b) {
  const chart = sel?.el.matches?.('figure.chart') ? sel.el.dataset.chart : null;
  if (chart) chartEditor(b, chart);
  b.append(h('h3', {}, 'Add a chart'), h('p', { class: 'hint' }, 'Each starts with sample data in the book colours; edit the numbers after adding it.'));
  const tiles = h('div', { class: 'chart-tiles' });
  for (const t of state.chartTypes) {
    const el = h('div', { class: 'chart-tile', html: `<svg viewBox="0 0 58 48">${CHART_INFO[t].art}</svg>` }, CHART_INFO[t].label);
    tiles.append(draggableItem(el, { kind: 'chart', type: t, label: CHART_INFO[t].label + ' chart' }, () => addChart(t)));
  }
  b.append(tiles);
  const names = Object.keys(state.charts);
  if (names.length) {
    b.append(h('h3', {}, 'Charts in this book'));
    const rows = h('div', { class: 'list-rows' });
    for (const n of names) {
      const fig = doc()?.querySelector(`figure.chart[data-chart="${CSS.escape(n)}"]`);
      const where = fig ? pageFacts(fig.closest('.page')).label : 'not on a page yet';
      rows.append(h('div', { class: 'list-row' + (n === chart ? ' current' : ''), onclick: () => { if (fig) { select(fig, { scroll: true }); renderPanel(); } else toast('Drag a chart onto a page first, or add one from above'); } },
        h('div', { class: 'num', html: icon('charts') }), h('div', { class: 'ttl' }, h('div', {}, state.charts[n]?.title || n), h('small', {}, `${n} · ${where}`))));
    }
    b.append(rows);
  }
}
const saveChart = async (name, data) => {
  try { await api('chart', { name, data }); state.charts[name] = data; renderToolbar(); }
  catch (e) { toast(e.message, true); }
};
function chartEditor(b, name) {
  const data = structuredClone(state.charts[name] || {});
  const wrap = h('div', { class: 'chart-editor' });
  b.append(h('h3', {}, 'Chart data', h('small', {}, name)), wrap);
  if (!data.type) { wrap.append(h('p', { class: 'hint' }, `src/charts/${name}.json is missing or not valid JSON.`)); return; }
  const save = debounce(() => saveChart(name, structuredClone(data)), 450);
  const redraw = () => { wrap.replaceChildren(); draw(); };
  const field = (label, input) => h('div', { class: 'field' }, h('label', {}, label), input);
  const text = (key, ph) => { const i = h('input', { type: 'text', value: data[key] ?? '', placeholder: ph || '' }); i.addEventListener('input', () => { if (i.value) data[key] = i.value; else delete data[key]; save(); }); return i; };
  const num = (key) => { const i = h('input', { type: 'number', value: data[key] ?? '', placeholder: 'auto' }); i.addEventListener('input', () => { if (i.value === '') delete data[key]; else data[key] = +i.value; save(); }); return i; };
  const draw = () => {
    const type = h('select', {}, ...state.chartTypes.map((t) => h('option', { value: t, selected: t === data.type }, CHART_INFO[t].label)));
    type.addEventListener('change', () => { data.type = type.value; save(); redraw(); });
    wrap.append(field('Type', type), field('Title', text('title')), field('Caption or source', text('caption', 'e.g. Customer survey, n = 312')));
    wrap.append(h('div', { class: 'two' }, field('Unit', text('unit', '%, $ or blank')), data.type === 'bar' || data.type === 'hbar' ? field('Highlight', (() => {
      const s = h('select', {}, h('option', { value: '' }, 'None'), ...data.labels.map((l, i) => h('option', { value: i, selected: data.highlight === i }, l)));
      s.addEventListener('change', () => { if (s.value === '') delete data.highlight; else data.highlight = +s.value; save(); });
      return s;
    })()) : null));
    if (data.type === 'donut') {
      data.center ??= { value: '', label: '' };
      const cv = h('input', { type: 'text', value: data.center.value }), cl = h('input', { type: 'text', value: data.center.label });
      cv.addEventListener('input', () => { data.center.value = cv.value; save(); });
      cl.addEventListener('input', () => { data.center.label = cl.value; save(); });
      wrap.append(h('div', { class: 'two' }, field('Centre number', cv), field('Centre label', cl)));
    }
    if (data.type === 'line' || data.type === 'bar') wrap.append(h('div', { class: 'two' }, field('Axis minimum', num('min')), field('Axis maximum', num('max'))));
    const single = ['hbar', 'donut'].includes(data.type);
    if (single && data.series.length > 1) wrap.append(h('p', { class: 'hint' }, 'This chart type shows the first series only.'));
    const cols = data.series.length;
    const g = h('div', { class: 'grid', style: { gridTemplateColumns: `minmax(90px, 1.4fr) repeat(${cols}, minmax(64px, 1fr)) 28px` } });
    g.append(h('div', { class: 'head' }, 'Label'));
    data.series.forEach((s, j) => {
      const i = h('input', { type: 'text', value: s.name || '', title: 'Series name', placeholder: 'Series name' });
      i.addEventListener('input', () => { s.name = i.value; save(); });
      g.append(i);
    });
    g.append(btn({ icon: 'plus', title: 'Add a series (a column of values)', onClick: () => { data.series.push({ name: 'New series', values: data.labels.map(() => 0) }); save(); redraw(); } }));
    data.labels.forEach((l, r) => {
      const li = h('input', { type: 'text', value: l });
      li.addEventListener('input', () => { data.labels[r] = li.value; save(); });
      g.append(li);
      data.series.forEach((s) => {
        const vi = h('input', { type: 'number', value: s.values[r], step: 'any' });
        vi.addEventListener('input', () => { const v = parseFloat(vi.value); vi.style.borderColor = isFinite(v) ? '' : 'var(--ui-danger)'; if (isFinite(v)) { s.values[r] = v; save(); } });
        g.append(vi);
      });
      g.append(btn({ icon: 'close', title: 'Remove this row', disabled: data.labels.length < 2, onClick: () => { data.labels.splice(r, 1); data.series.forEach((s) => s.values.splice(r, 1)); if (data.highlight >= data.labels.length) delete data.highlight; save(); redraw(); } }));
    });
    wrap.append(g);
    const btns = h('div', { class: 'row-btns' }, btn({ icon: 'plus', label: 'Add row', cls: 'outline', onClick: () => { data.labels.push('New'); data.series.forEach((s) => s.values.push(0)); save(); redraw(); } }));
    if (cols > 1) btns.append(btn({ icon: 'close', label: 'Remove last series', cls: 'outline', onClick: () => { data.series.pop(); save(); redraw(); } }));
    wrap.append(btns, h('p', { class: 'hint' }, `Saved to src/charts/${name}.json as you type.`));
  };
  draw();
}
function pagesPanel(b) {
  const d = doc(); if (!d) return;
  const pages = [...d.querySelectorAll('.page')].map(pageFacts);
  const bodyN = pages.filter((p) => !p.front).length;
  b.append(h('div', { class: 'row-btns' }, btn({ icon: 'plus', label: 'Add page after this one', cls: 'outline', onClick: () => pageAction('add', current) })));
  const totalWords = pages.filter((p) => !p.front).reduce((n, p) => n + p.words, 0);
  b.append(h('p', { class: 'hint' }, `${bodyN} of ${state.bodyLimit} body pages, ${wordsLabel(totalWords)}. The title page and contents don't count. Drag thumbnails in the strip below to reorder.`));
  const rows = h('div', { class: 'list-rows' });
  for (const p of pages) {
    const acts = p.front ? h('div', { class: 'acts' }) : h('div', { class: 'acts' },
      btn({ icon: 'up', title: 'Move up', onClick: (e) => { e.stopPropagation(); pageAction('up', p.file); } }),
      btn({ icon: 'down', title: 'Move down', onClick: (e) => { e.stopPropagation(); pageAction('down', p.file); } }),
      btn({ icon: 'copy', title: 'Duplicate', onClick: (e) => { e.stopPropagation(); pageAction('duplicate', p.file); } }),
      btn({ icon: 'trash', title: 'Delete', onClick: (e) => { e.stopPropagation(); pageAction('remove', p.file); } }));
    const row = h('div', { class: 'list-row' + (p.file === current ? ' current' : ''), 'data-file': p.file, onclick: () => { clearSel(); if (grid) toggleGrid(false); scrollToPage(p.file, true); } },
      h('div', { class: 'num' }, p.num ?? '–'),
      h('div', { class: 'ttl' }, h('div', {}, p.num ? p.section || p.label : p.label), h('small', { style: p.overflow || (p.num > state.bodyLimit) ? { color: 'var(--ui-danger)' } : null },
        p.num > state.bodyLimit ? 'Over the page limit' : p.overflow ? 'Runs past the bottom margin' : [p.front ? '' : wordsLabel(p.words), p.sub || (p.front ? p.file : '')].filter(Boolean).join(' · '))),
      acts);
    rows.append(row);
  }
  b.append(rows);
}
function brandPanel(b) {
  b.append(h('p', { class: 'hint' }, 'Every colour, font and size in the book comes from src/styles/tokens.css. Change one here and every page follows, in the PDF and the PowerPoint too.'));
  const colorPick = $('#colorPick');
  const groups = [];
  for (const t of state.tokens) { let g = groups.find((x) => x.name === t.group); if (!g) groups.push(g = { name: t.group, tokens: [] }); g.tokens.push(t); }
  const live = (name, v) => [...frames, $('#thumbs')].forEach((f) => f.contentDocument?.documentElement.style.setProperty(name, v));
  for (const g of groups) {
    const hexes = g.tokens.filter((t) => /^#[0-9a-f]{6}$/i.test(t.value));
    const fonts = g.tokens.filter((t) => t.name.startsWith('--font-'));
    const rest = g.tokens.filter((t) => !hexes.includes(t) && !fonts.includes(t));
    b.append(h('h3', {}, g.name || 'Tokens'));
    if (hexes.length) {
      const sw = h('div', { class: 'swatches' });
      for (const t of hexes) {
        const s = h('div', { class: 'swatch', title: `${t.name}: ${t.value}${t.note ? '\n' + t.note : ''}` }, h('i', { style: { background: t.value } }), t.name.replace(/^--(color|tone|chart)-/, ''));
        s.addEventListener('click', () => {
          colorPick.value = t.value.toLowerCase();
          colorPick.oninput = () => { s.firstChild.style.background = colorPick.value; live(t.name, colorPick.value); };
          colorPick.onchange = () => op('token', { name: t.name, value: colorPick.value.toUpperCase() });
          colorPick.click();
        });
        sw.append(s);
      }
      b.append(sw);
    }
    for (const t of fonts) {
      b.append(h('div', { class: 'font-card' }, h('div', { class: 'big', style: { fontFamily: t.value } }, t.value.split(',')[0].replace(/"/g, '')), h('small', {}, `${t.name} · ${t.note || ''}`)));
    }
    for (const t of rest) {
      const i = h('input', { type: 'text', value: t.value });
      i.addEventListener('change', () => op('token', { name: t.name, value: i.value.trim() }));
      b.append(h('div', { class: 'token-row', title: t.note || '' }, h('code', {}, t.name.slice(2)), i));
    }
  }
  b.append(h('p', { class: 'hint' }, 'Fonts must be Google Fonts so Canva has them: add new ones through @fontsource and the fonts list in book.config.json.'));
}
function detailsPanel(b) {
  b.append(h('p', { class: 'hint' }, 'The facts on the title page and in the page footers (book.config.json). Lists take one item per line.'));
  for (const [k, v] of Object.entries(state.config)) {
    const multi = Array.isArray(v) || /<br>/.test(v) || v.length > 60;
    const inp = h(multi ? 'textarea' : 'input', { type: multi ? null : 'text', value: Array.isArray(v) ? v.join('\n') : v });
    inp.addEventListener('change', () => op('config', { key: k, value: inp.value }));
    b.append(h('div', { class: 'field' }, h('label', {}, words(k)), inp));
  }
}
/* ---------- Layers: every element on the page in view, as a tree ---------- */
let layersFile = null;
function layersPanel(b) {
  const page = current && doc()?.querySelector(`.page[data-file="${CSS.escape(current)}"]`);
  layersFile = page ? current : null;
  if (!page) { b.append(h('p', { class: 'hint' }, 'Scroll to a page to see what is on it.')); return; }
  const f = pageFacts(page);
  b.append(h('p', { class: 'hint' }, `${f.label}${f.section ? ' · ' + f.section : ''}. Everything on the page from top to bottom: click a row to select it${f.front ? '' : ', or use the arrows to move it'}.`));
  const rows = h('div', { class: 'layers' });
  const walk = (el, depth) => {
    for (const c of el.children) {
      if (c.matches('.page-footer, script, style, br, template') || (isInlineEl(c) && c.tagName !== 'svg') || c.tagName === 'svg') continue;
      const open = !c.matches(ATOMIC) && !c.closest('[data-generated]') && c.children.length > 0;
      rows.append(layerRow(c, depth, f.front, open));
      if (open) walk(c, depth + 1);
    }
  };
  walk(page, 0);
  b.append(rows);
  syncLayers();
}
function layerRow(el, depth, frontPage, open) {
  const text = el.tagName === 'IMG' ? el.getAttribute('alt') || '' : !open ? el.textContent.trim().replace(/\s+/g, ' ').slice(0, 60) : '';
  const r = h('div', { class: 'layer', style: { paddingLeft: 8 + depth * 14 + 'px' }, title: nameOf(el) + (text ? ': ' + text : '') },
    h('span', { class: 'tw' }, open ? '▾' : ''), h('span', { class: 'ln' }, nameOf(el)), h('small', {}, text));
  r._el = el;
  const sibs = [...el.parentElement.children].filter((s) => !s.matches('.page-footer'));
  if (!frontPage && !el.closest('[data-generated]')) {
    const mv = (dir) => (e) => { e.stopPropagation(); select(el); shiftSel(dir); };
    r.append(h('span', { class: 'acts' },
      btn({ icon: 'up', title: 'Move up', disabled: sibs[0] === el, onClick: mv('up') }),
      btn({ icon: 'down', title: 'Move down', disabled: sibs.at(-1) === el, onClick: mv('down') })));
  }
  r.addEventListener('click', () => select(el, { scroll: true }));
  r.addEventListener('mouseenter', () => { if (el.isConnected) place($('#hoverbox'), rectOf(el), 1); });
  r.addEventListener('mouseleave', hideHover);
  return r;
}
function syncLayers() {
  if (panel !== 'layers' || document.body.classList.contains('panel-closed')) return;
  if ((current || null) !== layersFile) return renderPanel();
  for (const r of document.querySelectorAll('#panelBody .layer')) {
    const on = !!sel && r._el === sel.el;
    r.classList.toggle('sel', on);
    if (on) {
      const box = $('#panelBody'), rr = r.getBoundingClientRect(), br = box.getBoundingClientRect();
      if (rr.top < br.top || rr.bottom > br.bottom) r.scrollIntoView({ block: 'center' });
    }
  }
}

/* ---------- Find and replace (searches every page's text in the source) ---------- */
const findState = { q: '', with: '', cs: false, results: null, total: 0, err: null, cur: -1 };
let findBox = null, findSeq = 0;
function findPanel(b) {
  const q = h('input', { type: 'search', id: 'findInput', placeholder: 'Find text on every page', value: findState.q });
  const w = h('input', { type: 'text', id: 'replaceInput', placeholder: 'Replace with', value: findState.with });
  const cbx = h('input', { type: 'checkbox', checked: findState.cs });
  const go = debounce(runFind, 250);
  q.addEventListener('input', () => { findState.q = q.value; go(); });
  q.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); stepFind(e.shiftKey ? -1 : 1); } });
  w.addEventListener('input', () => { findState.with = w.value; });
  w.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); replaceAll(); } });
  cbx.addEventListener('change', () => { findState.cs = cbx.checked; runFind(); });
  findBox = h('div', { class: 'find-results' });
  b.append(
    h('div', { class: 'field' }, h('label', {}, 'Find'), q),
    h('div', { class: 'field' }, h('label', {}, 'Replace with'), w),
    h('label', { class: 'check-row' }, cbx, 'Match upper and lower case'),
    h('div', { class: 'row-btns' },
      btn({ icon: 'up', title: 'Previous match (Shift+Enter)', cls: 'ico outline', onClick: () => stepFind(-1) }),
      btn({ icon: 'down', title: 'Next match (Enter)', cls: 'ico outline', onClick: () => stepFind(1) }),
      btn({ label: 'Replace all', cls: 'primary', onClick: replaceAll })),
    findBox,
    h('p', { class: 'hint' }, 'Searches the text you wrote on every page. Text filled in from Book details (names, dates, the title) is changed there, under More. Replace all is one step: Ctrl+Z undoes it.'));
  drawFind();
  if (findState.q.trim() && !findState.results) runFind();
}
async function runFind() {
  const q = findState.q.trim(), seq = ++findSeq;
  if (!q) { findState.results = null; findState.err = null; drawFind(); return; }
  try {
    const r = await api('find', { q, caseSensitive: findState.cs }, true);
    if (seq !== findSeq) return;
    Object.assign(findState, { results: r.results, total: r.total, err: null, cur: Math.min(findState.cur, r.results.length - 1) });
  } catch (e) {
    if (seq !== findSeq) return;
    Object.assign(findState, { results: [], total: 0, err: e.message, cur: -1 });
  }
  drawFind();
}
const pageLabel = (file) => { const p = doc()?.querySelector(`.page[data-file="${CSS.escape(file)}"]`); return p ? pageFacts(p).label : file; };
function drawFind() {
  highlightFind();
  if (!findBox?.isConnected) return;
  findBox.replaceChildren();
  const res = findState.results;
  if (!res) return;
  if (findState.err) return findBox.append(h('p', { class: 'hint', style: { color: 'var(--ui-danger)' } }, findState.err));
  const files = [...new Set(res.map((r) => r.file))];
  findBox.append(h('p', { class: 'hint' }, res.length ? `${findState.total} match${findState.total === 1 ? '' : 'es'} on ${files.length} page${files.length === 1 ? '' : 's'}${findState.total > res.length ? ` (showing the first ${res.length})` : ''}` : 'No matches.'));
  for (const file of files) {
    findBox.append(h('h3', {}, pageLabel(file)));
    res.forEach((r, i) => {
      if (r.file !== file) return;
      const row = h('div', { class: 'find-hit' + (i === findState.cur ? ' cur' : '') },
        h('div', { class: 'snip' }, r.before, h('mark', {}, r.match), r.after),
        btn({ label: 'Replace', cls: 'outline', title: 'Replace this one', onClick: (e) => { e.stopPropagation(); replaceOne(r); } }));
      row.addEventListener('click', () => showHit(i));
      findBox.append(row);
    });
  }
}
function showHit(i) {
  const r = findState.results?.[i];
  if (!r) return;
  findState.cur = i;
  findBox?.querySelectorAll('.find-hit').forEach((x, j) => x.classList.toggle('cur', j === i));
  findBox?.querySelectorAll('.find-hit')[i]?.scrollIntoView({ block: 'nearest' });
  if (grid) toggleGrid(false);
  const el = r.path.length ? byPath(doc(), r.file, r.path) : null;
  if (el) select(el, { scroll: true }); else { clearSel(); scrollToPage(r.file, true); }
}
function stepFind(dir) {
  const n = findState.results?.length;
  if (!n) return findState.q.trim() ? runFind() : null;
  showHit(((findState.cur < 0 && dir < 0 ? 0 : findState.cur) + dir + n) % n);
}
async function replaceOne(r) {
  const out = await op('replace', { q: findState.q, with: findState.with, caseSensitive: findState.cs, file: r.file, index: r.index });
  if (out) toast('Replaced 1 match');
}
async function replaceAll() {
  const q = findState.q.trim();
  if (!q) return toast('Type the text to find first', true);
  if (!findState.results) await runFind();
  const n = findState.total;
  if (!n) return toast('No matches to replace', true);
  if (!confirm(`Replace ${n} match${n === 1 ? '' : 'es'} of "${q}" with "${findState.with}" on every page? You can undo it with Ctrl+Z.`)) return;
  const out = await op('replace', { q, with: findState.with, caseSensitive: findState.cs });
  if (out) toast(`Replaced ${out.count} match${out.count === 1 ? '' : 'es'}`);
}
/** Marks every match on the canvas (CSS custom highlights), while the Find panel is open. */
function highlightFind() {
  const win = front()?.contentWindow, d = doc();
  if (!win?.CSS?.highlights || !d) return;
  win.CSS.highlights.delete('studio-find');
  const q = findState.q.trim();
  if (panel !== 'find' || document.body.classList.contains('panel-closed') || !q || !findState.results?.length) return;
  const re = new RegExp(q.split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+'), findState.cs ? 'g' : 'gi');
  const ranges = [];
  for (const page of d.querySelectorAll('.page')) {
    const tw = d.createTreeWalker(page, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.parentElement.closest('.page-footer, [data-generated], script, style') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
    for (let n = tw.nextNode(); n; n = tw.nextNode()) {
      for (const m of n.data.matchAll(re)) {
        if (!m[0] || ranges.length > 2000) continue;
        const r = new win.Range(); r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length); ranges.push(r);
      }
    }
  }
  if (ranges.length) win.CSS.highlights.set('studio-find', new win.Highlight(...ranges));
}

function advancedPanel(b) {
  if (!sel) { b.append(h('p', { class: 'hint' }, 'Select an element on a page to see its classes, inline style and source line.')); return; }
  const el = sel.el, gen = !!el.closest('[data-generated]') && !el.matches('figure.chart');
  const tag = `<${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? ` class="${el.className}"` : ''}>`;
  const link = h('a', { href: '#' }, 'Open in VS Code');
  b.append(h('div', { class: 'selinfo' }, h('b', {}, tag), h('br'), sel.file, ' ', link));
  api('locate', { file: sel.file, path: sel.path }, true).then((l) => {
    link.after(h('span', {}, ` · line ${l.line ?? '?'}`));
    // Inside VS Code the add-on opens the file; on the host computer a vscode:// link does; a teammate's browser has no copy of the file
    if (window.parent !== window) link.onclick = (e) => { e.preventDefault(); window.parent.postMessage({ type: 'deca-open-source', file: l.rel, line: l.line }, '*'); };
    else if (l.file) link.href = `vscode://file/${l.file.replace(/\\/g, '/')}${l.line ? ':' + l.line : ''}`;
    else link.remove();
  }).catch(() => link.remove());
  if (gen) { b.append(h('p', { class: 'hint' }, 'This part is generated by src/js/runtime.js: change the data behind it (book.config.json or src/charts).')); return; }
  const fields = {};
  const add = (name, label, value, hint) => { fields[name] = h('input', { type: 'text', value: value ?? '' }); b.append(h('div', { class: 'field' }, h('label', {}, label), fields[name], hint ? h('p', { class: 'hint' }, hint) : null)); };
  add('class', 'Classes', typeof el.className === 'string' ? el.className.trim() : '', 'From src/styles/components.css. A class keeps pages consistent; prefer it to an inline style.');
  add('style', 'Inline style', el.getAttribute('style') || '');
  if (el.tagName === 'IMG') { add('src', 'Image', el.getAttribute('src')); add('alt', 'Description (alt text)', el.getAttribute('alt')); }
  if (el.matches('figure.chart')) { add('data-chart', 'Chart data file (src/charts/…json)', el.dataset.chart); add('data-height', 'Height in inches', el.dataset.height); }
  b.append(h('div', { class: 'row-btns' },
    btn({ label: 'Apply', cls: 'primary', onClick: () => op('attrs', { file: sel.file, path: sel.path, label: 'Change element', attrs: Object.fromEntries(Object.entries(fields).map(([k, i]) => [k, i.value.trim() || null])) }) }),
    el.parentElement && !el.parentElement.classList.contains('page') ? btn({ icon: 'parent', label: 'Select parent', cls: 'outline', onClick: () => select(el.parentElement) }) : null));
}

/* =====================================================================
   Header: undo/redo, check, export
   ===================================================================== */
function renderDownloadBtn() {
  const b = $('#downloadBtn');
  b.replaceChildren();
  if (running && running !== 'check') b.append(h('span', { class: 'spin' }), h('span', {}, 'Exporting…'));
  else { b.insertAdjacentHTML('beforeend', icon('download')); b.append(h('span', {}, 'Download')); }
  const c = $('#checkBtn');
  c.replaceChildren();
  if (running === 'check') c.append(h('span', { class: 'spin' }), h('span', {}, 'Checking…'));
  else { c.insertAdjacentHTML('beforeend', icon('check')); c.append(h('span', {}, 'Check')); }
}
const TASK_INFO = {
  pdf: 'The entry to submit: 8.5 × 11 in, vector text, under 50 MB',
  condense: 'A lighter PDF with 1600 px photos, if the full one gets heavy',
  canva: 'An editable .pptx and a zip with photos, fonts and page images for Canva',
  all: 'All of the above, then the penalty-point check',
};
function logBox() { const l = h('div', { class: 'log', id: 'logView' }, logLines.slice(-300).join('\n') || 'No output yet.'); requestAnimationFrame(() => (l.scrollTop = l.scrollHeight)); return l; }
function openDownload() {
  const box = h('div');
  box.append(h('h4', {}, 'Export'));
  for (const [task, label] of Object.entries(state.tasks)) {
    if (task === 'check') continue;
    box.append(btn({ cls: 'menu-item', disabled: !!running, onClick: () => runTask(task) }));
    box.lastChild.append(h('span', { html: icon(task === 'canva' ? 'file' : task === 'all' ? 'play' : 'download') }), h('span', {}, label, h('small', {}, TASK_INFO[task])));
  }
  if (state.outputs.length) {
    box.append(h('h4', {}, 'Files'));
    const files = h('div', { class: 'files' });
    for (const o of state.outputs) files.append(h('a', { href: '/' + o.file, target: '_blank', download: /\.pdf$/.test(o.file) ? null : o.file }, o.file, h('span', {}, o.size)));
    box.append(files);
  }
  box.append(h('h4', {}, 'Log'), logBox());
  openPop($('#downloadBtn'), box, 'right');
}
async function runTask(task) {
  closePop();
  try { await api('run', { task }); running = task; renderDownloadBtn(); if (task === 'check') openCheck(); }
  catch (e) { toast(e.message, true); }
}
function openCheck() {
  const box = h('div', {}, h('h4', {}, 'Penalty-point check'),
    h('p', { class: 'hint', style: { margin: '0 10px' } }, 'Page count, section order and names, Executive Summary length, page size and text running past the margins.'),
    logBox(),
    h('div', { class: 'row-btns', style: { padding: '0 4px 4px' } }, btn({ label: running === 'check' ? 'Checking…' : 'Run again', cls: 'outline', disabled: !!running, onClick: () => runTask('check') })));
  if ($('#pop').classList.contains('open') && popAnchor === $('#checkBtn')) closePop();
  openPop($('#checkBtn'), box, 'right');
}
function shortcuts(from) {
  const rows = [['Click', 'Select (again to go into a group)'], ['Ctrl + click', 'Select the innermost element'], ['Double-click', 'Edit text'], ['Enter', 'Edit / finish editing'],
    ['Shift + Enter', 'New line while editing'], ['Esc', 'Finish editing / deselect'], ['Delete', 'Delete the selection'], ['Ctrl + D', 'Duplicate'],
    ['Ctrl + C / X / V', 'Copy, cut, paste'], ['Alt + ↑ / ↓', 'Move up or down'], ['Ctrl + F', 'Find and replace'], ['Ctrl + Z', 'Undo'], ['Ctrl + Shift + Z', 'Redo'],
    ['Ctrl + scroll', 'Zoom'], ['Ctrl + 0', 'Zoom to fit']];
  const k = h('div', { class: 'keys' });
  for (const [a, b] of rows) k.append(h('div', {}, ...a.split(' + ').flatMap((x, i) => (i ? [' + ', h('kbd', {}, x)] : [h('kbd', {}, x)]))), h('div', {}, b));
  const anchor = from instanceof Element ? from : $('#helpBtn');
  if (from instanceof Element && popAnchor === anchor) closePop();   // opened from the More menu: swap the menu for the list
  openPop(anchor, h('div', {}, h('h4', {}, 'Keyboard shortcuts'), k), anchor === $('#helpBtn') ? 'right' : 'side');
}

/* =====================================================================
   Keyboard
   ===================================================================== */
function onKey(e) {
  const k = e.key, mod = e.ctrlKey || e.metaKey, low = k.length === 1 ? k.toLowerCase() : k;
  if (editing) {
    if (k === 'Escape') { e.preventDefault(); commitEdit(); }
    else if (k === 'Enter' && (mod || (!e.shiftKey && !editing.el.matches('ul, ol')))) { e.preventDefault(); commitEdit(); }
    return;
  }
  if (mod && low === 'f' && !e.shiftKey && !e.altKey) {
    e.preventDefault();
    openPanel('find', true);
    const fi = $('#findInput');
    if (fi) { fi.focus(); fi.select(); }
    return;
  }
  const t = e.target;
  if (t && t.closest && t.ownerDocument === document && t.closest('input, textarea, select')) { if (k === 'Escape') t.blur(); return; }
  if (mod && low === 'z' && !e.shiftKey) { e.preventDefault(); return undo(); }
  if (mod && (low === 'y' || (low === 'z' && e.shiftKey))) { e.preventDefault(); return redo(); }
  if (mod && (k === '=' || k === '+')) { e.preventDefault(); fit = false; return setZoom(z * 1.15); }
  if (mod && k === '-') { e.preventDefault(); fit = false; return setZoom(z / 1.15); }
  if (mod && k === '0') { e.preventDefault(); return zoomFit(); }
  if (mod && low === 'v') { e.preventDefault(); return paste(); }
  if (k === 'Escape') { if (popAnchor) return closePop(); if (grid) return toggleGrid(false); return clearSel(); }
  if (!sel) return;
  if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); return deleteSel(); }
  if (mod && low === 'd') { e.preventDefault(); return duplicateSel(); }
  if (mod && low === 'c') { e.preventDefault(); return copySel(); }
  if (mod && low === 'x') { e.preventDefault(); return copySel(true); }
  if (e.altKey && (k === 'ArrowUp' || k === 'ArrowDown')) { e.preventDefault(); return shiftSel(k === 'ArrowUp' ? 'up' : 'down'); }
  if (k === 'Enter') {
    e.preventDefault();
    if (isEditable(sel.el) || sel.el.tagName === 'LI') return startEdit();
    const inner = sel.el.firstElementChild; if (inner) select(inner);
  }
}

/* =====================================================================
   Start
   ===================================================================== */
function wireChrome() {
  $('#undoBtn').innerHTML = icon('undo'); $('#redoBtn').innerHTML = icon('redo');
  $('#undoBtn').onclick = undo; $('#redoBtn').onclick = redo;
  $('#helpBtn').innerHTML = icon('help'); $('#helpBtn').onclick = () => shortcuts();
  $('#presentBtn').innerHTML = icon('play') + '<span>Present</span>';
  $('#presentBtn').onclick = () => {
    // the show starts on the page in view; inside VS Code (or if the new tab is blocked) it takes over this one
    const page = current && doc()?.querySelector(`.page[data-file="${CSS.escape(current)}"]`);
    const url = '/present' + (page?.dataset.pageNumber ? '#p' + page.dataset.pageNumber : '');
    if (window.parent !== window || !window.open(url, '_blank')) location.href = url;
  };
  $('#checkBtn').onclick = () => (running === 'check' ? openCheck() : runTask('check'));
  $('#downloadBtn').onclick = openDownload;
  $('#panelClose').innerHTML = icon('close');
  $('#panelClose').onclick = () => { document.body.classList.add('panel-closed'); markRail(); };
  $('#gridBtn').onclick = () => toggleGrid();
  $('#zoomRange').oninput = (e) => { fit = false; setZoom(+e.target.value / 100); };
  $('#zoomLabel').onclick = zoomFit;
  const strip = () => { const closed = document.body.classList.contains('strip-closed'); $('#stripToggle').innerHTML = icon(closed ? 'up' : 'down') + `<span>${closed ? 'Show pages' : 'Hide pages'}</span>`; };
  $('#stripToggle').onclick = () => { document.body.classList.toggle('strip-closed'); strip(); };
  strip();
  $('#filePick').onchange = (e) => { uploadFiles([...e.target.files]); e.target.value = ''; };
  document.addEventListener('keydown', onKey);
  document.addEventListener('dragover', (e) => e.preventDefault());
  document.addEventListener('drop', (e) => e.preventDefault());
  new ResizeObserver(() => { if (fit) setZoom(fitZoom()); else { frames.forEach(sizeFrame); positionOverlay(); } }).observe($('#canvas'));
  $('#canvas').addEventListener('wheel', (e) => { if (e.ctrlKey) e.preventDefault(); }, { passive: false });
}
/** One open request at a time: the server answers as soon as something happens (works through any tunnel). */
async function connect() {
  const on = {
    reload: () => reloadAll(),
    buildError: (m) => setStatus('err', 'Build failed: ' + m.message),
    log: (m) => {
      if (m.start) logLines.length = 0;
      logLines.push(m.text);
      const v = $('#logView');
      if (v) { v.textContent = logLines.slice(-300).join('\n'); v.scrollTop = v.scrollHeight; }
    },
    done: async (m) => {
      running = null;
      await refreshState();
      const label = state.tasks[m.task];
      if (m.task === 'check') {
        const ok = logLines.some((l) => /No penalty risks found/.test(l));
        toast(ok ? 'Check passed: no penalty risks found' : 'The check found problems: see the list', !ok);
        if (popAnchor === $('#checkBtn')) { closePop(); openCheck(); }
        return;
      }
      const main = (f) => f.endsWith('.pdf') && !f.endsWith('-compact.pdf');
      const want = { pdf: main, all: main, condense: (f) => f.endsWith('-compact.pdf'), canva: (f) => f.endsWith('.zip') }[m.task];
      const name = want && state.outputs.find((o) => want(o.file));
      if (m.code) toast(`${label} failed: open Download to see the log`, true);
      else toast(`${label} ready`, false, name ? { href: '/' + name.file, label: 'Open ' + name.file } : null);
      if (popAnchor === $('#downloadBtn')) { closePop(); openDownload(); }
    },
  };
  let since = state.seq || 0, boot = state.boot, down = false;
  for (;;) {
    try {
      const r = await fetch(`/api/events?since=${since}&boot=${boot}&cid=${encodeURIComponent(cid)}&page=${encodeURIComponent(current || '')}`);
      if (r.status === 401) { location.href = '/login'; return; }
      const j = await r.json();
      if (down) { down = false; setStatus('ok', 'Saved'); }
      if (j.reset) {
        // The server was restarted (or this tab slept for a long time): start again from where it is now
        boot = j.boot; since = j.last;
        reloadAll();
        continue;
      }
      since = j.last;
      for (const ev of j.events || []) { try { (on[ev.type] || ((d) => hooks.event(ev.type, d)))(ev.data); } catch (e) { console.error(e); } }
    } catch {
      down = true;
      setStatus('err', state.live ? 'Reconnecting… (is the host still running the workspace?)' : 'Disconnected: is `npm run studio` still running?');
      await new Promise((r) => setTimeout(r, 2500));
    }
  }
}

/** What studio/live.js builds on. */
export const studio = {
  $, h, btn, icon, toast, api, hooks, doc, byPath, rectOf, pathOf, scrollToPage, openPanel, renderPanel, toggleGrid, clearSel,
  get state() { return state; }, get cid() { return cid; }, get current() { return current; }, get sel() { return sel; },
  get editing() { return editing; }, get panel() { return panel; }, get grid() { return grid; },
};

(async function start() {
  wireChrome();
  setStatus('busy', 'Loading…');
  await refreshState();
  await loadBookCss();
  renderRail();
  renderPanel();
  connect();
  await reloadCanvas();
  await loadThumbs();
  setStatus('ok', 'Saved');
})();
