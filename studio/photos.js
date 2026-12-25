// The Photos panel: the photo library, kept simple.
//   In use      photos that are on a page right now, page by page, and the spots still waiting for one
//   Might use   photos the team starred and has not placed yet
//   All         everything, with folders as a row of chips
// The marks (star, folder, "made by an AI") are kept by the server in docs/photos.json through
// scripts/book-data.mjs; which page a photo is on is worked out from the pages themselves.
// Everything else about the editor is in studio.js; this file only draws the panel.
import { studio } from './studio.js';

const { $, h, btn, toast, api } = studio;

const svg = (body, fill) => `<svg viewBox="0 0 24 24" fill="${fill ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const STAR = svg('<path d="M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8-4.2-4.1 5.8-.8z"/>');
const DOTS = svg('<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>');
const DOWN = svg('<path d="M6 9l6 6 6-6"/>');
const TICK = svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>');

let tab = 'used';            // 'used' | 'maybe' | 'all'
let folder = '*';            // '*' every folder, '' photos in no folder, or a folder's name
let allSpots = false;        // the whole "Waiting for a photo" list, or only its start
let known = null;            // the photo names at the last draw, to notice an upload
let fresh = new Set();       // just uploaded here: ringed until another tab is opened
let expectUpload = false;
let dirty = false;           // a redraw is waiting for a drag or some typing to finish
let root = null, hintEl = null, addingFolder = false;

const images = () => studio.state?.images || [];
const folders = () => studio.state?.photoFolders || [];
const isLogo = (i) => /\.svg$/i.test(i.raw) && /logo/i.test(i.raw);
/** A photo the team chose: not the grey placeholders, not the logo files. */
const isPhoto = (i) => !i.placeholder && !isLogo(i);
const used = (i) => i.usedOn.length > 0;
const open = () => studio.panel === 'photos' && studio.panelOpen;
const typing = () => { const a = document.activeElement, pop = $('#pop'); return !!a && a.tagName === 'INPUT' && (!!root?.contains(a) || (pop.classList.contains('open') && pop.contains(a))); };

/* ---------- the pages, for labels (worked out once per build of the book) ---------- */
const factsCache = new WeakMap();
function pages() {
  const d = studio.doc();
  const els = d ? [...d.querySelectorAll('.page')] : [];
  if (!els.length) return (studio.state?.pages || []).map((file) => { const m = /^p(\d+)/.exec(file); return { file, num: m ? +m[1] : null, label: m ? `Page ${+m[1]}` : /title/.test(file) ? 'Title page' : 'Table of contents', section: '' }; });
  if (!factsCache.has(d)) factsCache.set(d, els.map((p) => studio.pageFacts(p)));
  return factsCache.get(d);
}
const shortOf = (p) => (p.num ? 'p' + p.num : p.label === 'Title page' ? 'Title' : p.label === 'Table of contents' ? 'Contents' : 'Front');
/** The page a use points at: a page file, or the cover's stylesheet (which counts as the title page). */
function pageOfUse(use, list = pages()) {
  if (use.startsWith('styles/')) return list.find((p) => p.label === 'Title page') || (studio.tab ? null : list[0]) || null;   // the cover's photos belong to the book, not to a tab's first page
  return list.find((p) => p.file === use) || null;
}
const pagesOf = (img, list = pages()) => [...new Set(img.usedOn.map((u) => pageOfUse(u, list)).filter(Boolean))].sort((a, b) => list.indexOf(a) - list.indexOf(b));
function goPage(file) {
  studio.clearSel();
  if (studio.grid) studio.toggleGrid(false);
  studio.scrollToPage(file, true);
}
/** "Photo to add: the stand with customers" → "The stand with customers" (every spot is a photo to add). */
const sayAlt = (alt) => { const t = String(alt || '').trim().replace(/^photo to add:\s*/i, ''); return t.charAt(0).toUpperCase() + t.slice(1); };
/** Spots in the book that still show the grey placeholder: the alt text says which photo belongs there. */
function waiting() {
  const d = studio.doc();
  if (!d) return [];
  const list = pages();
  return [...d.querySelectorAll('.page img')].filter((img) => /photo-placeholder/i.test(img.getAttribute('src') || ''))
    .map((img) => ({ img, page: list.find((p) => p.file === img.closest('.page').dataset.file), alt: sayAlt(img.getAttribute('alt')) }))
    .filter((w) => w.page);
}

/* ---------- saving a mark ---------- */
function apply(r) {
  if (r?.images) { studio.state.images = r.images; studio.state.photoFolders = r.folders || []; }
  redraw();
}
async function send(data) {
  try { apply(await api('photos', data)); return true; }
  catch (e) { toast(e.message, true); redraw(); return false; }
}
async function mark(img, patch, said) {
  if (await send({ op: 'set', raw: img.raw, ...patch }) && said) toast(said);
}
const moveTo = (img, name) => mark(img, { folder: name }, name ? `Moved to ${name}` : 'Taken out of its folder');
const star = (img, on) => mark(img, { maybe: on }, on && tab !== 'maybe' ? (used(img) ? 'Starred' : 'Kept under Might use') : null);

/** Draws again, unless that would interrupt a drag or what someone is typing: then as soon as that is over. */
function redraw() {
  if (!open()) return;
  if (studio.drag || typing()) { dirty = true; return; }
  dirty = false;
  studio.renderPanel();
}
const settle = () => setTimeout(() => { if (dirty) redraw(); }, 0);

/* ---------- small pieces ---------- */
/** A text box that asks for a name in place: Enter saves, Esc or clicking away cancels. */
function nameBox({ value = '', placeholder, cls, onSave, onCancel }) {
  const input = h('input', { type: 'text', class: cls, placeholder, value, maxlength: 24, 'aria-label': placeholder });
  let done = false;
  const finish = (save) => {
    if (done || !input.isConnected) return;
    done = true;
    const name = input.value.trim();
    input.blur();   // so the redraw that follows is not held back as "someone is typing"
    if (save && name) onSave(name); else onCancel?.();
    settle();
  };
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') { e.preventDefault(); finish(true); } else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
  });
  input.addEventListener('blur', () => finish(false));
  input.save = () => finish(true);
  return input;
}
const item = (label, onClick, { on, hint, tick, cls = '' } = {}) => {
  const b = h('button', { type: 'button', class: `menu-item ${on ? 'sel' : ''} ${cls}`, onclick: onClick }, h('span', {}, label, hint ? h('small', {}, hint) : null));
  if (tick) b.insertAdjacentHTML('beforeend', `<span class="ph-tick">${TICK}</span>`);
  return b;
};
const sep = () => h('div', { class: 'menu-sep' });

/** The menu behind a photo's "…": star, folder, where it is used, made by an AI. */
function tileMenu(anchor, img) {
  const box = h('div', { class: 'ph-menu' });
  const pick = (fn) => () => { studio.closePop(); fn(); };
  if (isPhoto(img)) box.append(item(img.maybe ? 'Not needed' : 'Might use', pick(() => star(img, !img.maybe)), { hint: img.maybe ? 'Takes the star off' : 'Keeps it handy until it has a place in the book' }), sep());
  box.append(h('h4', {}, 'Folder'), item('No folder', pick(() => img.folder && moveTo(img, '')), { on: !img.folder, tick: !img.folder }));
  for (const f of folders()) box.append(item(f, pick(() => img.folder !== f && moveTo(img, f)), { on: img.folder === f, tick: img.folder === f }));
  const add = item('New folder…', () => {
    const input = nameBox({ placeholder: 'Folder name', onSave: (name) => { studio.closePop(); moveTo(img, name); }, onCancel: () => studio.closePop() });
    const row = h('div', { class: 'ph-namerow' }, input, btn({ label: 'Add', cls: 'primary', keep: true, onClick: () => input.save() }));
    add.replaceWith(row);
    input.focus();
  });
  box.append(add);
  const on = pagesOf(img);
  if (on.length) {
    box.append(sep());
    for (const p of on.slice(0, 4)) box.append(item(`Go to ${p.num ? 'page ' + p.num : p.label.toLowerCase().replace(/^/, 'the ')}`, pick(() => goPage(p.file))));
  }
  if (isPhoto(img)) box.append(sep(), item('Made by an AI', pick(() => mark(img, { ai: !img.ai }, img.ai ? null : 'Marked as made by an AI')), { on: img.ai, tick: img.ai, hint: 'Shows an AI badge on it, so the team knows' }));
  studio.openPop(anchor, box);
}
/** Rename or remove the folder whose chip is selected. */
function folderMenu(anchor, name) {
  const box = h('div', { class: 'ph-menu' });
  const rename = item('Rename', () => {
    const input = nameBox({ value: name, placeholder: 'Folder name', onCancel: () => studio.closePop(),
      onSave: async (to) => {
        studio.closePop();
        const shown = folder === name;   // drawing again drops a filter on a name that is gone, so it is put back under the new name
        if (to !== name && await send({ op: 'renameFolder', from: name, to }) && shown) { folder = folders().find((f) => f.toLowerCase() === to.replace(/\s+/g, ' ').toLowerCase()) || '*'; redraw(); }
      } });
    const row = h('div', { class: 'ph-namerow' }, input, btn({ label: 'Save', cls: 'primary', keep: true, onClick: () => input.save() }));
    rename.replaceWith(row);
    input.focus(); input.select();
  });
  box.append(rename, item('Remove folder', async () => {
    studio.closePop();
    if (await send({ op: 'removeFolder', name })) { if (folder === name) folder = '*'; redraw(); toast(`${name} removed. Its photos are still in the library.`); }
  }, { hint: 'Its photos stay in the library', cls: 'ph-danger' }));
  studio.openPop(anchor, box);
}

/** One photo: click adds it (or swaps it into the selected photo), drag puts it on the page or on a folder. */
function tile(img, list, under) {
  const pic = h('div', { class: 'ph-pic' + (/\.svg$/i.test(img.raw) ? ' ph-svg' : '') }, h('img', { src: '/' + img.built, alt: '', loading: 'lazy' }));
  const name = img.placeholder ? 'Placeholder' : studio.altFrom(img.raw);
  const t = h('div', { class: 'ph-tile' + (fresh.has(img.raw) ? ' ph-fresh' : ''), 'data-raw': img.raw, title: img.raw + (img.note ? '\n' + img.note : '') }, pic, h('div', { class: 'ph-name' }, name));
  const quiet = (fn) => (e) => { e.stopPropagation(); fn(e); };
  if (isPhoto(img)) {
    const s = h('button', { type: 'button', class: 'ph-star' + (img.maybe ? ' ph-on' : ''), 'aria-pressed': String(!!img.maybe), title: img.maybe ? 'Starred: we might use this. Click to take the star off' : 'Might use: star it',
      html: STAR, onclick: quiet(() => { s.classList.toggle('ph-on'); star(img, !img.maybe); }) });
    pic.append(s);
  }
  if (!img.placeholder) {
    const m = h('button', { type: 'button', class: 'ph-more', title: 'Folder and more', html: DOTS, onclick: quiet(() => tileMenu(m, img)) });
    pic.append(m);
  }
  const marks = h('div', { class: 'ph-marks' });
  const on = isPhoto(img) ? pagesOf(img, list).filter((p) => p !== under) : [];   // under a page's own heading, only its other pages
  for (const p of on.slice(0, 2)) marks.append(h('button', { type: 'button', class: 'ph-badge', title: `On ${p.label.toLowerCase()}: go there`, onclick: quiet(() => goPage(p.file)) }, shortOf(p)));
  if (on.length > 2) marks.append(h('span', { class: 'ph-badge', title: on.slice(2).map((p) => p.label).join(', ') }, '+' + (on.length - 2)));
  if (img.ai) marks.append(h('span', { class: 'ph-badge ph-ai', title: 'Made by an AI' }, 'AI'));
  if (marks.childElementCount) pic.append(marks);
  studio.draggableItem(t, { kind: 'photo', ...img, label: 'photo' }, () => studio.usePhoto(img));
  t.addEventListener('dragend', settle);
  return t;
}
const gridOf = (list, pageList, under) => h('div', { class: 'ph-grid' }, ...list.map((i) => tile(i, pageList, under)));
const empty = (text) => h('p', { class: 'ph-empty' }, text);

/** All · each folder · No folder · + Folder. A photo dragged onto a folder's chip moves there. */
function chips(list) {
  const row = h('div', { class: 'ph-chips' });
  const chip = (label, value, isFolder) => {
    const sel = folder === value;
    const c = h('button', { type: 'button', class: 'ph-chip' + (sel ? ' ph-on' : ''), 'data-folder': value, title: sel && isFolder ? 'Rename or remove this folder' : null }, h('span', {}, label));
    if (sel && isFolder) c.insertAdjacentHTML('beforeend', DOWN);
    c.onclick = () => { if (sel && isFolder) return folderMenu(c, value); folder = value; redraw(); };
    if (value !== '*') {
      c.addEventListener('dragover', (e) => { if (studio.drag?.kind !== 'photo') return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; c.classList.add('ph-drop'); });
      c.addEventListener('dragleave', () => c.classList.remove('ph-drop'));
      c.addEventListener('drop', (e) => {
        e.preventDefault(); e.stopPropagation();
        c.classList.remove('ph-drop');
        const img = images().find((i) => i.raw === studio.drag?.raw);
        if (img && img.folder !== value) moveTo(img, value);
      });
    }
    return c;
  };
  row.append(chip('All', '*'));
  for (const f of folders()) row.append(chip(f, f, true));
  if (folders().length && list.some((i) => !i.folder)) row.append(chip('No folder', ''));
  if (addingFolder) {
    const input = nameBox({ placeholder: 'Folder name', cls: 'ph-newfolder', onCancel: () => { addingFolder = false; redraw(); },
      onSave: async (name) => { addingFolder = false; if (await send({ op: 'addFolder', name })) { folder = folders().find((f) => f.toLowerCase() === name.toLowerCase()) || '*'; redraw(); } } });
    row.append(input);
    requestAnimationFrame(() => input.focus());
  } else row.append(h('button', { type: 'button', class: 'ph-chip ph-add', title: 'Make a folder', onclick: () => { addingFolder = true; redraw(); } }, '+ Folder'));
  return row;
}
const inFolder = (list) => (folder === '*' ? list : list.filter((i) => (i.folder || '') === folder));

function hintText() {
  const el = studio.sel?.el;
  if (el?.tagName !== 'IMG') return 'Click a photo to add it to the page, or drag it to the exact spot.';
  return /photo-placeholder/i.test(el.getAttribute('src') || '') ? 'This spot is waiting for a photo: click one below to put it there.' : 'A photo on the page is selected: click one below to swap it in.';
}

/* ---------- the panel ---------- */
function render(body) {
  // an upload made from here shows up under All, ringed
  const names = new Set(images().map((i) => i.raw));
  if (known && expectUpload) {
    const added = [...names].filter((n) => !known.has(n));
    if (added.length) { fresh = new Set(added); tab = 'all'; folder = '*'; expectUpload = false; }
  }
  known = names;
  if (folder !== '*' && folder !== '' && !folders().includes(folder)) folder = '*';
  if (folder === '' && !folders().length) folder = '*';

  const pageList = pages();
  const photos = images().filter(isPhoto);
  const inUse = photos.filter(used), maybe = photos.filter((i) => i.maybe && !used(i));
  const everything = [...photos, ...images().filter(isLogo), ...images().filter((i) => i.placeholder)];

  root = h('div', { class: 'ph-root' });
  root.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); root.classList.add('ph-over'); } });
  root.addEventListener('dragleave', (e) => { if (!root.contains(e.relatedTarget)) root.classList.remove('ph-over'); });
  root.addEventListener('drop', (e) => {
    if (!e.dataTransfer.files?.length) return;
    e.preventDefault();
    root.classList.remove('ph-over');
    expectUpload = true;
    studio.uploadFiles([...e.dataTransfer.files]);
  });

  hintEl = h('p', { class: 'hint ph-hint' }, hintText());
  root.append(
    h('div', { class: 'ph-up' }, btn({ icon: 'upload', label: 'Upload photos', cls: 'outline', onClick: () => $('#filePick').click() }), h('small', {}, 'or drop them here')),
    hintEl);

  const tabs = h('div', { class: 'ph-tabs', role: 'tablist' });
  for (const [id, label, n] of [['used', 'In use', inUse.length], ['maybe', 'Might use', maybe.length], ['all', 'All', everything.length]]) {
    tabs.append(h('button', { type: 'button', role: 'tab', 'aria-selected': String(tab === id), 'data-tab': id, class: tab === id ? 'ph-on' : '',
      onclick: () => { if (tab !== id) { tab = id; fresh = new Set(); addingFolder = false; $('#panelBody').scrollTop = 0; redraw(); } } }, label, h('i', {}, String(n))));
  }
  root.append(tabs);

  if (tab === 'used') {
    const title = pageList.find((p) => p.label === 'Title page') || (studio.tab ? null : pageList[0]);
    let any = false;
    for (const p of pageList) {
      const list = inUse.filter((i) => i.usedOn.includes(p.file) || (p === title && i.usedOn.every((u) => u.startsWith('styles/'))));
      if (!list.length) continue;
      any = true;
      root.append(h('button', { type: 'button', class: 'ph-group', title: 'Go to this page', onclick: () => goPage(p.file) }, h('b', {}, p.label), p.section ? h('small', {}, p.section) : null), gridOf(list, pageList, p));
    }
    if (!any) root.append(empty(photos.length ? 'No photo is on a page yet. Click one under All to add it.' : 'No photos yet. Upload some to start.'));
    const spots = waiting();
    if (spots.length) {
      root.append(h('h3', { class: 'ph-wait' }, h('span', {}, 'Waiting for a photo'), h('span', { class: 'ph-count' }, String(spots.length))),
        h('p', { class: 'hint' }, 'These spots still show the grey placeholder. Click one, then the photo that goes there.'));
      const rows = h('div', { class: 'ph-spots' });
      for (const w of allSpots ? spots : spots.slice(0, 6)) {
        rows.append(h('button', { type: 'button', class: 'ph-spot' + (studio.sel?.el === w.img ? ' ph-on' : ''), onclick: () => pickSpot(w) },
          h('span', { class: 'ph-where' }, w.page.num ? `Page ${w.page.num}` : shortOf(w.page)), h('span', { class: 'ph-alt' }, w.alt || 'No description yet')));
      }
      root.append(rows);
      if (spots.length > 6) root.append(h('button', { type: 'button', class: 'ghost ph-all', onclick: () => { allSpots = !allSpots; redraw(); } }, allSpots ? 'Show fewer' : `Show all ${spots.length}`));
    }
  } else {
    const base = tab === 'maybe' ? maybe : everything;
    const list = inFolder(base);
    if (base.length || folders().length) root.append(chips(base));
    if (list.length) root.append(gridOf(list, pageList));
    else if (!base.length) root.append(empty(tab === 'maybe' ? 'Star a photo to keep it here until it has a place in the book.' : 'No photos yet. Upload some to start.'));
    else root.append(empty(folder === '' ? 'Every photo here is in a folder.' : "Nothing in this folder yet. Drag a photo onto the folder's name, or use the photo's “…” menu."));
  }
  body.append(root);
  if (fresh.size) requestAnimationFrame(() => root?.querySelector('.ph-fresh')?.scrollIntoView({ block: 'nearest' }));
}
/** A waiting spot was clicked: select it on the page and show the photos that are free to go there. */
function pickSpot(w) {
  if (studio.grid) studio.toggleGrid(false);
  studio.select(w.img, { scroll: true });
  const free = images().some((i) => isPhoto(i) && i.maybe && !used(i));
  tab = free ? 'maybe' : 'all';
  folder = '*';
  $('#panelBody').scrollTop = 0;
  redraw();
  toast('Now click the photo that goes in this spot');
}

studio.addPanel({ id: 'photos', title: 'Photos', render });

studio.on('select', () => { if (hintEl?.isConnected) hintEl.textContent = hintText(); });
studio.on('reloaded', redraw);   // the pages changed: so may where each photo is used, and the waiting spots
studio.on('event', (type, data) => {
  if (type !== 'photos' || !studio.state || !data?.images) return;
  studio.state.images = data.images;
  studio.state.photoFolders = data.folders || [];
  redraw();
});
// A file chosen with the Upload button: studio.js uploads it; remember to show it when it arrives
$('#filePick')?.addEventListener('change', () => { expectUpload = true; });
