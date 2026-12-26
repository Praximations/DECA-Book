// Comments on the book: a like ("keep this"), a prompt (an instruction for an AI) or a plan (a note for
// the team), tied to one element of a page or to the whole page. They are saved one file each in
// docs/comments/ by the server (scripts/book-data.mjs), so a Claude or Codex session reads the same
// list with `npm run book -- todo` and ticks a prompt off when it has done it.
//
// Here: the comment button on whatever is selected, the pins on the page, and the Comments panel.
import { studio } from './studio.js';
import { icon } from './library.js';

const { $, h, btn, toast, api, on } = studio;

const KINDS = {
  like: { label: 'Like', icon: 'heart', hint: 'Keep this as it is', ask: 'What do you like about it? (optional)', add: 'Add like' },
  prompt: { label: 'Prompt', icon: 'spark', hint: 'Tell an AI what to change', ask: 'What should the AI do here? For example: make this shorter and more direct', add: 'Add prompt' },
  plan: { label: 'Plan', icon: 'plan', hint: 'A note or to-do for the team', ask: 'What still needs to happen here?', add: 'Add plan' },
};
const ORDER = ['prompt', 'plan', 'like'];   // which one a pin shows when an element has several

let kind = 'plan';
try { if (KINDS[localStorage.getItem('deca-note-kind')]) kind = localStorage.getItem('deca-note-kind'); } catch {}
let filter = 'all', showDone = false;
let anchors = new Map();   // comment id -> the element it is on, in the page document on screen
let anchorDoc = null;

/* Comments of what is open: the book's, or those of the tab in view (a tab's page is named "<tab>/…"). */
const tabOfFile = (f) => (String(f || '').includes('/') ? String(f).split('/')[0] : '');
const all = () => (studio.state?.comments || []).filter((c) => tabOfFile(c.file) === (studio.tab || ''));
const open = () => all().filter((c) => !c.done);
const flat = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const quoteOf = (el) => (el.tagName === 'IMG' ? flat(el.getAttribute('alt')) || (el.getAttribute('src') || '').split('/').pop() : flat(el.textContent)).slice(0, 160);
const pageOf = (file) => studio.doc()?.querySelector(`.page[data-file="${CSS.escape(file)}"]`);

function ago(iso) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (!isFinite(s)) return '';
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  if (s < 86400 * 7) return `${Math.round(s / 86400)} day${Math.round(s / 86400) === 1 ? '' : 's'} ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/* ---------- where a comment sits now ---------- */
/** The element a comment is on. Pages change after a comment is left, so: the same place if it is still the same
    kind of element with the same opening words; else that element wherever it moved to on the page; else the page. */
function findEl(c) {
  const page = c.file && pageOf(c.file);
  if (!page) return null;
  if (!c.path.length) return page;
  const tagIs = (el) => !!el && el.tagName.toLowerCase() === c.tag;
  const at = studio.byPath(studio.doc(), c.file, c.path);
  const start = c.quote.slice(0, 40);
  if (tagIs(at) && (!start || quoteOf(at).startsWith(start))) return at;
  if (start && c.tag) { const moved = [...page.querySelectorAll(c.tag)].find((el) => quoteOf(el).startsWith(start)); if (moved) return moved; }
  return tagIs(at) ? at : page;
}
function resolve() {
  anchors = new Map();
  anchorDoc = studio.doc();
  if (!anchorDoc) return;
  for (const c of all()) { const el = findEl(c); if (el) anchors.set(c.id, el); }
}
const elOf = (c) => { if (anchorDoc !== studio.doc()) resolve(); return anchors.get(c.id) || null; };
const onWholePage = (c) => { const el = elOf(c); return !!el && el.classList.contains('page'); };

/* ---------- saving ---------- */
async function send(data, okText) {
  try {
    const r = await api('comment', data, true);
    if (r.comments) studio.state.comments = r.comments;
    refresh();
    if (okText) toast(okText);
    return r;
  } catch (e) { toast(e.message, true); return null; }
}
/** What to leave a comment on: { file, path, tag, quote } for an element, or the whole page. */
function target(el) {
  const page = el.closest('.page');
  if (el === page) return { file: page.dataset.file, path: [], tag: '', quote: '' };
  return { file: page.dataset.file, path: studio.pathOf(el), tag: el.tagName.toLowerCase(), quote: quoteOf(el) };
}

/* ---------- the little window: comments on one element, and a box to add one ---------- */
function kindPicker(onPick) {
  const row = h('div', { class: 'nt-kinds' });
  const draw = () => row.replaceChildren(...Object.entries(KINDS).map(([k, v]) => h('button', { type: 'button', class: 'nt-kind nt-' + k + (k === kind ? ' on' : ''), title: v.hint,
    onClick: () => { kind = k; try { localStorage.setItem('deca-note-kind', k); } catch {} draw(); onPick(); }, html: icon(v.icon) }, h('span', {}, v.label))));
  draw();
  return row;
}
function composer(el, after) {
  const text = h('textarea', { rows: 3 });
  const add = h('button', { type: 'button', class: 'primary' });
  const hint = h('p', { class: 'hint' });
  const sync = () => {
    text.placeholder = KINDS[kind].ask;
    add.textContent = KINDS[kind].add;
    add.disabled = kind !== 'like' && !text.value.trim();
    hint.textContent = kind === 'prompt' ? 'A Claude or Codex session picks prompts up when you tell it: do the prompts in the book.' : KINDS[kind].hint + '.';
  };
  const go = async () => {
    if (add.disabled) return;
    add.disabled = true;
    const r = await send({ op: 'add', kind, text: text.value, ...target(el) });
    if (r) { studio.closePop(); after?.(r.comment); }
    else sync();
  };
  text.addEventListener('input', sync);
  text.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); go(); } });
  add.addEventListener('click', go);
  const box = h('div', { class: 'nt-compose' }, kindPicker(() => { sync(); text.focus(); }), text, hint, h('div', { class: 'nt-row' }, h('small', {}, 'Ctrl+Enter'), add));
  sync();
  requestAnimationFrame(() => text.focus());
  return box;
}
function card(c, { where } = {}) {
  const k = KINDS[c.kind];
  const who = [c.by, ago(c.at)].filter(Boolean).join(' · ');
  const tick = btn({ icon: c.done ? 'done' : 'circle', cls: 'ico nt-tick' + (c.done ? ' on' : ''), title: c.done ? 'Finished. Click to reopen it' : c.kind === 'like' ? 'Put away' : 'Mark as finished',
    onClick: (e) => { e.stopPropagation(); send({ op: 'update', id: c.id, done: !c.done }); } });
  const del = btn({ icon: 'trash', cls: 'ico nt-del', title: 'Remove this comment', onClick: (e) => { e.stopPropagation(); send({ op: 'remove', id: c.id }, 'Comment removed'); } });
  return h('div', { class: 'nt-card nt-' + c.kind + (c.done ? ' done' : ''), 'data-id': c.id, onclick: where ? () => goTo(c) : null },
    h('div', { class: 'nt-ico', html: icon(k.icon), title: k.label }),
    h('div', { class: 'nt-main' },
      h('div', { class: 'nt-text' }, c.text || (c.kind === 'like' ? 'Liked: keep this as it is.' : '')),
      where ? h('div', { class: 'nt-quote' }, onWholePage(c) ? (c.path.length ? 'The part this was on has changed' : 'The whole page') : '“' + c.quote.slice(0, 70) + (c.quote.length > 70 ? '…' : '') + '”') : null,
      c.done && (c.reply || c.doneBy) ? h('div', { class: 'nt-reply' }, [c.doneBy ? `Finished by ${c.doneBy}` : 'Finished', c.reply].filter(Boolean).join(': ')) : null,
      h('div', { class: 'nt-meta' }, [k.label, who].filter(Boolean).join(' · '))),
    h('div', { class: 'nt-acts' }, tick, del));
}
/** Opens the window for `el`: what is on it already, and the box to add to it. */
function openFor(el, anchor) {
  const on_ = open().filter((c) => elOf(c) === el);
  const box = h('div', { class: 'nt-pop' });
  if (on_.length) box.append(h('div', { class: 'nt-list' }, ...on_.map((c) => card(c))));
  box.append(composer(el));
  studio.openPop(anchor, box);
}

/* ---------- pins on the page ---------- */
function drawPins() {
  let layer = $('#notePins');
  if (!layer) { layer = h('div', { id: 'notePins' }); $('#overlay').append(layer); }
  const d = studio.doc();
  if (!d || studio.grid || !open().length) { if (layer.childElementCount) layer.replaceChildren(); return; }
  if (anchorDoc !== d) resolve();
  const tall = layer.parentElement.clientHeight, wide = layer.parentElement.clientWidth;
  const by = new Map();   // element -> its open comments
  for (const c of open()) { const el = anchors.get(c.id); if (el?.isConnected) { if (!by.has(el)) by.set(el, []); by.get(el).push(c); } }
  const pins = [];
  for (const [el, list] of by) {
    const r = studio.rectOf(el);
    if (r.w < 1 || r.y + r.h < -20 || r.y > tall + 20) continue;   // off screen, or on a page that is hidden
    const whole = el.classList.contains('page');
    const top = ORDER.find((k) => list.some((c) => c.kind === k));
    const x = whole ? Math.min(r.x + r.w + 8, wide - 30) : Math.min(r.x + r.w + 2, wide - 28), y = whole ? Math.max(r.y, 4) + 8 : r.y - 9;   // just outside the corner, so it covers no words
    const pin = h('button', { type: 'button', class: 'nt-pin nt-' + top, style: { left: x + 'px', top: y + 'px' }, html: icon(KINDS[top].icon),
      title: list.map((c) => `${KINDS[c.kind].label}: ${c.text || 'keep this'}`).join('\n') });
    if (list.length > 1) pin.append(h('b', {}, String(list.length)));
    pin.addEventListener('click', (e) => { e.stopPropagation(); if (!whole) studio.select(el); openFor(el, pin); });
    pins.push(pin);
  }
  layer.replaceChildren(...pins);
}

/* ---------- going to a comment ---------- */
function goTo(c) {
  const el = elOf(c);
  if (!el) return toast('That page is not in the book any more', true);
  if (studio.grid) studio.toggleGrid(false);
  if (el.classList.contains('page')) { studio.clearSel(); studio.scrollToPage(el.dataset.file, true); }
  else { studio.scrollToPage(el.closest('.page').dataset.file); studio.select(el, { scroll: true }); }
}

/* ---------- the Comments panel ---------- */
function promptText() {
  const lines = ['Prompts left on the book (' + (studio.state.title || 'DECA book') + '). Do each one, then mark it done with: npm run book -- done <id> "what you did"', ''];
  for (const c of open().filter((x) => x.kind === 'prompt')) {
    const page = c.file ? studio.pageFacts(pageOf(c.file)).label : 'a page that was removed';
    lines.push(`- [${c.id}] ${page} (src/pages/${c.file || '?'})${c.quote ? `, on the ${c.tag || 'element'} that starts “${c.quote.slice(0, 80)}”` : ', the whole page'}: ${c.text}`);
  }
  return lines.join('\n');
}
function panel(body) {
  const list = (showDone ? all() : open());
  const count = (k) => open().filter((c) => k === 'all' || c.kind === k).length;
  const chips = h('div', { class: 'nt-chips' }, ...[['all', 'All'], ['like', 'Likes'], ['prompt', 'Prompts'], ['plan', 'Plans']].map(([k, label]) =>
    h('button', { type: 'button', class: 'nt-chip' + (filter === k ? ' on' : ''), onClick: () => { filter = k; studio.renderPanel(); } }, label, h('i', {}, String(count(k))))));
  body.append(chips);
  const prompts = open().filter((c) => c.kind === 'prompt');
  if (prompts.length && (filter === 'all' || filter === 'prompt')) {
    body.append(h('div', { class: 'nt-ai' },
      h('div', {}, h('b', {}, `${prompts.length} prompt${prompts.length === 1 ? ' is' : 's are'} waiting for an AI.`), ' In a Claude or Codex session, say: ', h('i', {}, 'do the prompts in the book'), '.'),
      btn({ icon: 'copy', label: 'Copy them', cls: 'outline', title: 'Copy the prompts as text, to paste into any AI chat',
        onClick: async () => { try { await navigator.clipboard.writeText(promptText()); toast('Prompts copied'); } catch { toast('Copying is blocked in this browser', true); } } })));
  }
  const shown = list.filter((c) => filter === 'all' || c.kind === filter);
  if (!shown.length) {
    body.append(h('p', { class: 'nt-empty' }, all().length && !showDone && !open().length ? 'Everything is finished.' : filter === 'all'
      ? 'Nothing yet. Select something on a page and press the comment button to like it, leave a prompt for an AI, or plan what comes next.'
      : `No ${filter === 'like' ? 'likes' : filter === 'prompt' ? 'prompts' : 'plans'} yet.`));
  }
  // in book order, a heading per page
  const files = studio.tabInfo()?.files || studio.state.pages || [];   // the pages of what is open: the book, or a tab
  const groups = new Map();
  for (const c of shown) { const k = c.file || ''; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(c); }
  for (const f of [...files, '']) {
    const cs = groups.get(f); if (!cs) continue;
    const page = f && pageOf(f), facts = page && studio.pageFacts(page);
    body.append(h('h3', { class: 'nt-page', onclick: f ? () => { studio.clearSel(); studio.scrollToPage(f, true); } : null }, facts ? facts.label : 'A page that was removed', facts?.section ? h('small', {}, facts.section) : null));
    cs.sort((a, b) => a.done - b.done || ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || a.at.localeCompare(b.at));
    body.append(...cs.map((c) => card(c, { where: true })));
  }
  const doneN = all().length - open().length;
  if (doneN) body.append(h('label', { class: 'nt-done-toggle' }, h('input', { type: 'checkbox', checked: showDone, onchange: (e) => { showDone = e.target.checked; studio.renderPanel(); } }), `Show the ${doneN} finished`));
}

/* ---------- keeping everything in step ---------- */
function badge() {
  const b = document.querySelector('.rail button[data-panel="comments"]');
  if (!b) return;
  b.querySelector('.dotn')?.remove();
  const n = open().length;
  if (n) b.append(h('span', { class: 'dotn nt-count' }, String(n)));
}
function refresh() {
  resolve();
  drawPins();
  badge();
  if (studio.panel === 'comments' && studio.panelOpen && !document.activeElement?.matches?.('#panelBody input[type=text], #panelBody textarea')) studio.renderPanel();
}

studio.addPanel({ id: 'comments', title: 'Comments', render: panel });
on('state', refresh);
on('reloaded', refresh);
on('overlay', drawPins);
on('view', drawPins);
on('event', (type, data) => { if (type === 'comments') { studio.state.comments = data.comments; refresh(); } });
// the comment button on whatever is selected, and on each page's bar
on('float', (bar, sel) => {
  if (!sel) return;
  const n = open().filter((c) => elOf(c) === sel.el).length;
  const b = btn({ icon: 'comment', title: 'Comment: like it, leave a prompt for an AI, or plan what comes next', cls: 'ico nt-btn' + (n ? ' has' : ''), onClick: () => openFor(sel.el, b) });
  if (n) b.append(h('b', {}, String(n)));
  bar.append(b);
});
on('pageComment', (file) => {
  const page = pageOf(file);
  const anchor = $('#toolbar');   // the page's bar is inside the page view; the window opens under the toolbar instead
  if (page) openFor(page, anchor);
});
