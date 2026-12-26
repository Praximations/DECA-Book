// Tabs: the book, the presentation, and anything else the team makes beside it (a hand-out, a poster,
// a card). The strip in the top bar switches between them; "+" adds one. A tab's pages are edited with
// the same tools as the book's, and Present plays a slides tab as a film.
//
// How a slide moves in the film is a class on the slide or on one of its parts (see the end of
// src/styles/tabs.css): this file only sets those classes. With none, the film decides for itself.
import { studio } from './studio.js';

const { $, h, btn, icon, toast, api } = studio;
const tabs = () => studio.state?.tabs || [];
const isSlides = () => studio.tabInfo()?.shape === 'slide';

/* =====================================================================
   The strip
   ===================================================================== */
function draw() {
  const bar = $('#tabs');
  if (!bar) return;
  const pill = (id, name, title) => {
    const on = id === (studio.tab || '');
    const b = h('button', { type: 'button', class: 'tab' + (on ? ' cur' : ''), title, 'data-tab': id || 'book' }, h('span', {}, name));
    b.onclick = () => (on && id ? tabMenu(b, id) : studio.switchTab(id));
    if (on && id) b.insertAdjacentHTML('beforeend', icon('chevron'));
    return b;
  };
  const add = btn({ icon: 'plus', cls: 'ico tab-add', title: 'New tab: slides, a hand-out, a poster, a card' });
  // an editor whose server was started before tabs existed has no shapes to offer: say what to do, don't open a chooser that fails
  add.onclick = () => (studio.state.shapes ? chooser(add) : toast('Tabs are new: the host closes the workspace window and starts it again, then they work.', true));
  bar.replaceChildren(pill('', 'Book', 'The 20-page book'),
    ...tabs().map((t) => pill(t.id, t.name, `${t.name} · ${t.files.length} ${t.unit.toLowerCase()}${t.files.length === 1 ? '' : 's'}`)), add);
  bar.querySelector('.cur')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  const p = $('#presentBtn');
  if (p) p.title = studio.tabInfo() ? (isSlides() ? 'Play these slides as a film, full screen' : 'Show these pages full screen') : 'Present the book: an animated, full-screen tour';
}

/** Rename or delete the open tab. */
function tabMenu(anchor, id) {
  const t = tabs().find((x) => x.id === id);
  if (!t) return;
  studio.openPop(anchor, studio.menu([{ label: 'Rename', act: 'rename' }, { label: 'Delete this tab', act: 'remove' }], -1, async (it) => {
    if (it.act === 'rename') {
      const name = prompt('Name of the tab', t.name);
      if (name && name.trim() && name.trim() !== t.name) await studio.op('tab', { op: 'rename', id, name });
    } else if (confirm(`Delete the tab "${t.name}" and its ${t.files.length} ${t.unit.toLowerCase()}${t.files.length === 1 ? '' : 's'}? You can undo this with Ctrl+Z.`)) {
      await studio.switchTab('');
      await studio.op('tab', { op: 'remove', id });
    }
  }));
}

/* =====================================================================
   "+": a name and one of four shapes
   ===================================================================== */
const SHAPE_ART = { slide: [44, 25], sheet: [26, 34], wide: [40, 31], square: [31, 31] };
let draft = { shape: 'slide', name: '', fromBook: false };

function chooser(anchor) {
  const shapes = studio.state.shapes || {};
  const box = h('div', { class: 'newtab' });
  const name = h('input', { type: 'text', maxlength: 40, placeholder: 'Name, for example Hand-out', value: draft.name, 'aria-label': 'Name of the tab' });
  name.oninput = () => (draft.name = name.value);
  const grid = h('div', { class: 'shapes' });
  const fromBook = h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: draft.fromBook ? '' : null }), h('span', {}, 'Start with slides made from the book', h('small', {}, 'Its titles, numbers, charts and quotes, word for word. Then cut it down.')));
  fromBook.firstChild.onchange = (e) => (draft.fromBook = e.target.checked);
  const pick = (id) => {
    draft.shape = id;
    grid.querySelectorAll('button').forEach((b) => b.classList.toggle('sel', b.dataset.shape === id));
    fromBook.hidden = id !== 'slide';
    name.placeholder = `Name, for example ${{ slide: 'Presentation', sheet: 'Hand-out', wide: 'Journey map', square: 'Loyalty card' }[id] || 'Hand-out'}`;
  };
  for (const [id, s] of Object.entries(shapes)) {
    const [w, ht] = SHAPE_ART[id] || [30, 30];
    const b = h('button', { type: 'button', 'data-shape': id, title: `${s.w} × ${s.h} in` },
      h('span', { class: 'art' }, h('i', { style: { width: w + 'px', height: ht + 'px' } })), h('b', {}, s.label), h('small', {}, s.hint));
    b.onclick = () => pick(id);
    grid.append(b);
  }
  const go = btn({ label: 'Create tab', cls: 'primary' });
  go.onclick = async () => {
    const s = shapes[draft.shape];
    const wanted = name.value.trim() || { slide: 'Slides', sheet: 'Hand-out', wide: 'Poster', square: 'Card' }[draft.shape] || s.label;
    go.disabled = true;
    try {
      const r = await api('tab', { op: 'add', name: wanted, shape: draft.shape, start: draft.shape === 'slide' && draft.fromBook ? 'book' : '' });
      draft = { shape: 'slide', name: '', fromBook: false };
      studio.closePop();
      await studio.refreshState();
      await studio.switchTab(r.id);
      toast(`"${wanted}" is ready. It is saved with the book, so the whole team sees it.`);
    } catch (e) { toast(e.message, true); go.disabled = false; }
  };
  name.onkeydown = (e) => { if (e.key === 'Enter') go.click(); };
  box.append(h('h4', {}, 'New tab'), name, grid, fromBook, h('div', { class: 'row-end' }, go));
  studio.openPop(anchor, box);
  pick(draft.shape);
  name.focus();
}

/* =====================================================================
   A slide in the film: how it arrives, how it builds, where its content sits
   ===================================================================== */
const ARRIVES = [
  { cls: '', label: 'Auto', hint: 'The film picks what suits the slide' },
  { cls: 'cut-fade', label: 'Fade', hint: 'Dissolves in through the paper colour' },
  { cls: 'cut-push', label: 'Push', hint: 'Slides in and pushes the last one out' },
  { cls: 'cut-zoom', label: 'Zoom', hint: 'The camera flies through into it' },
  { cls: 'cut-wipe', label: 'Wipe', hint: 'A band of colour sweeps across' },
  { cls: 'cut-morph', label: 'Morph', hint: 'What both slides share glides into place' },
  { cls: 'cut-none', label: 'Cut', hint: 'Simply there, like a film cut' },
];
const BUILDS = [
  { cls: '', label: 'Step by step', hint: 'Each part appears on its own click' },
  { cls: 'at-once', label: 'All at once', hint: 'The whole slide appears together' },
];
const SITS = [
  { cls: '', label: 'Top', hint: 'Content starts at the top' },
  { cls: 'middle', label: 'Middle', hint: 'Centred, for a title or one big idea' },
  { cls: 'foot', label: 'Bottom', hint: 'Sits on the bottom edge, over a photo' },
];
const APPEARS = [
  { cls: '', label: 'On its own click', hint: 'Waits for you, then appears' },
  { cls: 'with-last', label: 'With the one before', hint: 'Appears together with the part above it' },
  { cls: 'with-slide', label: 'With the slide', hint: 'Already there when the slide arrives' },
];

/** One row of choices in the film popover: a label, then a button for each choice. */
function choice(title, items, el, label) {
  const cur = studio.currentOf(el, items), group = items.map((x) => x.cls).filter(Boolean);
  const row = h('div', { class: 'seg' });
  const hint = h('small', {}, cur.hint);
  for (const it of items) {
    const b = h('button', { type: 'button', class: it === cur ? 'sel' : '', title: it.hint }, it.label);
    b.onmouseenter = () => (hint.textContent = it.hint);
    b.onmouseleave = () => (hint.textContent = studio.currentOf(el, items).hint);
    b.onclick = async () => {
      row.querySelectorAll('button').forEach((x) => x.classList.toggle('sel', x === b));
      hint.textContent = it.hint;
      await studio.setClass(el, studio.swapClass(el, group, it.cls), label);
    };
    row.append(b);
  }
  return h('div', { class: 'film-row' }, h('label', {}, title), row, hint);
}

studio.on('pageToolbar', (tb, page) => {
  if (!isSlides()) return;
  const b = btn({ icon: 'play', label: 'Film', cls: 'ghost dd', after: 'chevron', title: 'How this slide moves when you present' });
  b.onclick = () => studio.openPop(b, h('div', { class: 'film' }, h('h4', {}, 'This slide in the film'),
    choice('Arrives', ARRIVES, page, 'Slide arrives'), choice('Builds', BUILDS, page, 'Slide builds'), choice('Content sits', SITS, page, 'Slide layout'),
    h('div', { class: 'row-end' }, btn({ icon: 'play', label: 'Play from here', cls: 'outline', onClick: () => { studio.closePop(); studio.present(page.dataset.file); } }))), 'right');
  tb.append(h('div', { class: 'sep' }), b);
});

/* A part of a slide: only the slide's own blocks take turns, so the choice is offered for those. */
studio.on('toolbar', (tb, sel) => {
  if (!isSlides() || !sel?.el || studio.editing) return;
  const el = sel.el, page = el.closest('.page');
  if (!page || el.parentElement !== page || el.closest('[data-generated]') || page.classList.contains('at-once')) return;
  const cur = studio.currentOf(el, APPEARS);
  const b = btn({ icon: 'play', label: cur.cls ? cur.label : 'Appears', cls: 'ghost dd' + (cur.cls ? ' on' : ''), after: 'chevron', title: 'When this part appears in the film' });
  b.onclick = () => studio.openPop(b, studio.menu(APPEARS, APPEARS.indexOf(cur), (it) => studio.setClass(el, studio.swapClass(el, APPEARS.map((x) => x.cls).filter(Boolean), it.cls), 'When it appears')), 'right');
  tb.append(h('div', { class: 'sep' }), b);
});

studio.on('state', draw);
studio.on('tab', draw);
if (studio.state) draw();
