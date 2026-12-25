// The visual maker (the Visuals panel): type your points once, then pick how to show them.
// The same rows of points become big numbers, bars, columns, a donut, a line, steps, a timeline,
// key points or a table. What it adds is the book's own markup (classes from components.css, no inline
// styles, no icons) or a chart file drawn by runtime.js, so it exports to PDF, PowerPoint and Canva.
// Nothing is ever filled in for you: the form starts empty and only what was typed reaches the page.
import { studio } from './studio.js';
import { CHART_INFO } from './library.js';

const { h, btn, toast } = studio;
/** Typed text, safe inside the page's HTML ({{…}} would otherwise be read as a book-details placeholder). */
const esc = (s) => studio.esc(String(s)).replace(/>/g, '&gt;').replace(/\{\{/g, '&#123;&#123;');
const art = (body) => `<svg viewBox="0 0 58 48" aria-hidden="true">${body}</svg>`;
const three = (fn) => [0, 1, 2].map(fn).join('');

/* =====================================================================
   The looks. `cols` are the boxes on a point's first line ([field, hint, narrow?]),
   `more` is a second line. Every look reads the same three fields: label, value, detail.
   ===================================================================== */
const LOOKS = [
  { id: 'kpis', label: 'Big numbers', hint: 'A row of key numbers, each with a few words under it.', unit: true,
    cols: [['label', 'What it measures'], ['value', 'Number', true]],
    art: three((i) => `<rect x="${5 + i * 17.5}" y="11" width="13" height="10" rx="2" class="hi"/><rect x="${5 + i * 17.5}" y="26" width="13" height="3" rx="1.5" class="lt"/><rect x="${5 + i * 17.5}" y="32" width="9" height="3" rx="1.5" class="lt"/>`) },
  { id: 'hbar', label: 'Bars', chart: 'hbar', hint: 'Bars side by side: good for comparing answers, even with long labels.', unit: true,
    cols: [['label', 'Label'], ['value', 'Number', true]], art: CHART_INFO.hbar.art },
  { id: 'bar', label: 'Columns', chart: 'bar', hint: 'Upright columns: good for a few short labels.', unit: true,
    cols: [['label', 'Label'], ['value', 'Number', true]], art: CHART_INFO.bar.art },
  { id: 'donut', label: 'Donut', chart: 'donut', hint: 'Parts of a whole, such as shares that add up to 100%.', unit: true,
    cols: [['label', 'Label'], ['value', 'Number', true]], art: CHART_INFO.donut.art },
  { id: 'line', label: 'Line', chart: 'line', hint: 'How one number changes over time. It needs at least two points.', unit: true,
    cols: [['label', 'Label'], ['value', 'Number', true]], art: CHART_INFO.line.art },
  { id: 'steps', label: 'Steps', hint: 'What happens, in order. The steps are numbered for you.',
    cols: [['label', 'Step']], more: ['detail', 'What happens (optional)'],
    art: three((i) => `<rect x="6" y="${7 + i * 13}" width="8" height="8" rx="2" class="hi"/><rect x="19" y="${9 + i * 13}" width="${[32, 26, 30][i]}" height="4" rx="2"/>`) },
  { id: 'timeline', label: 'Timeline', hint: 'What happens when, side by side on a line.',
    cols: [['value', 'When', true], ['label', 'What happens']], more: ['detail', 'A detail (optional)'],
    art: `<rect x="6" y="15" width="46" height="2" class="lt"/>` + three((i) => `<circle cx="${10 + i * 19}" cy="16" r="4" class="hi"/><rect x="${6 + i * 19}" y="26" width="12" height="3" rx="1.5"/><rect x="${6 + i * 19}" y="32" width="9" height="3" rx="1.5" class="lt"/>`) },
  { id: 'checks', label: 'Key points', hint: 'A short list of points, each with a gold diamond.',
    cols: [['label', 'Point']],
    art: three((i) => `<rect x="7" y="${8.5 + i * 13}" width="5.5" height="5.5" transform="rotate(45 9.75 ${11.25 + i * 13})" class="hi"/><rect x="19" y="${9 + i * 13}" width="${[30, 33, 24][i]}" height="4" rx="2"/>`) },
  { id: 'table', label: 'Table', hint: 'Rows of items with a value beside each.', unit: true, heads: true,
    cols: [['label', 'Item'], ['value', 'Value', true]],
    art: `<rect x="6" y="8" width="46" height="3" rx="1.5" class="hi"/>` + three((i) => `<rect x="6" y="${18 + i * 9}" width="${[26, 20, 24][i]}" height="3" rx="1.5"/><rect x="42" y="${18 + i * 9}" width="10" height="3" rx="1.5"/><rect x="6" y="${23.5 + i * 9}" width="46" height="1" class="lt"/>`) },
];
const UNITS = [['', 'None'], ['%', '%'], ['$', '$']];
const MAX_ROWS = 12;

/* =====================================================================
   The draft: kept while the editor is open and across reloads
   ===================================================================== */
const KEY = 'deca-maker-draft';
const blankRow = () => ({ label: '', value: '', detail: '' });
const blank = () => ({ look: 'kpis', title: '', note: '', unit: '', heads: ['', ''], rows: [blankRow(), blankRow(), blankRow()] });
function load() {
  try {
    const j = JSON.parse(localStorage.getItem(KEY));
    if (!j || !Array.isArray(j.rows)) return null;
    const str = (v) => (typeof v === 'string' ? v.slice(0, 400) : '');
    return {
      look: LOOKS.some((l) => l.id === j.look) ? j.look : 'kpis', title: str(j.title), note: str(j.note),
      unit: UNITS.some((u) => u[0] === j.unit) ? j.unit : '', heads: [str(j.heads?.[0]), str(j.heads?.[1])],
      rows: j.rows.slice(0, MAX_ROWS).map((r) => ({ label: str(r?.label), value: str(r?.value), detail: str(r?.detail) })).concat(j.rows.length ? [] : [blankRow()]),
    };
  } catch { return null; }
}
let draft = load() || blank();
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(draft)); } catch {} };
const look = () => LOOKS.find((l) => l.id === draft.look);

/* =====================================================================
   Numbers and checks
   ===================================================================== */
/** "34", "34%", "$1,200", "1,200.5" → a number; anything else → NaN. */
function parseNum(raw) {
  let s = String(raw).replace(/\s+/g, '').replace(/^\$/, '').replace(/%$/, '');
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, '');
  return /^-?(\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : NaN;
}
/** A value in a big number or a table: a bare number gets the chosen unit, with its digits exactly as typed
    ("1,240.50" stays "1,240.50"); anything else stays as it is. */
const shown = (raw, unit) => (!unit || isNaN(parseNum(raw)) || /[$%]/.test(raw) ? raw : unit === '$' ? raw.replace(/^(-?)/, '$1$') : raw + unit);
/** The unit in use: a % or $ typed on every number wins, otherwise the one that was picked. */
function unitNow(rows = draft.rows) {
  const vals = rows.map((r) => r.value.trim()).filter(Boolean);
  if (vals.length && vals.every((v) => /%$/.test(v))) return '%';
  if (vals.length && vals.every((v) => /^\$/.test(v))) return '$';
  return draft.unit;
}

/** Which points are finished, what is still wrong, and whether it can go on a page. */
function check() {
  const L = look(), fields = [...L.cols.map((c) => c[0]), ...(L.more ? [L.more[0]] : [])];
  const done = [], problems = [];
  let used = 0;
  draft.rows.forEach((r, i) => {
    const f = { label: r.label.trim(), value: r.value.trim(), detail: r.detail.trim(), i };
    if (!fields.some((k) => f[k])) return;            // an empty row is simply left out
    used++;
    const n = i + 1, before = problems.length;
    const need = (field, text, bad) => problems.push({ i, field, text, bad });
    if (L.chart) {
      const v = parseNum(f.value);
      if (!f.label) need('label', `Point ${n} needs a label.`);
      if (!f.value) need('value', `Point ${n} needs a number.`);
      else if (isNaN(v)) need('value', `Point ${n}: “${f.value}” is not a number.`, true);
      else if (v < 0) need('value', `Point ${n}: use a number of 0 or more.`, true);
      f.num = v;
    } else if (L.id === 'kpis') {
      if (!f.value) need('value', `Point ${n} needs its number.`);
      if (!f.label) need('label', `Point ${n} needs a few words to say what the number measures.`);
    } else if (!f.label) need('label', { steps: `Point ${n} needs the name of the step.`, timeline: `Point ${n} needs what happens.`, checks: `Point ${n} needs some text.`, table: `Point ${n} needs an item name.` }[L.id]);
    if (problems.length === before) done.push(f);
  });
  let whole = null;                                   // something wrong with the points as a set
  if (L.chart && done.length) {
    if (L.id === 'line' && done.length < 2) whole = 'A line needs at least two points.';
    else if (!done.some((f) => f.num > 0)) whole = 'At least one number has to be above 0.';
  }
  return { L, used, done, problems, whole, drawable: done.length > 0 && !whole, ok: done.length > 0 && !whole && !problems.length };
}

/* =====================================================================
   What gets added: the book's own markup, or a chart file
   ===================================================================== */
const indent = (s, by = '  ') => s.split('\n').map((l) => by + l).join('\n');
const titled = (title, block) => (title ? `<div class="stack gap-s">\n  <h3>${esc(title)}</h3>\n${indent(block)}\n</div>` : block);
const BUILD = {
  kpis: (rows, unit) => `<div class="kpis">\n${rows.map((r) => `  <div class="kpi">\n    <span class="value">${esc(shown(r.value, unit))}</span>\n    <span class="label">${esc(r.label)}</span>\n  </div>`).join('\n')}\n</div>`,
  steps: (rows) => `<div class="steps">\n${rows.map((r, i) => `  <div class="step">\n    <span class="step-num">${i + 1}</span>\n    <div class="step-body">\n      <h3>${esc(r.label)}</h3>${r.detail ? `\n      <p class="small">${esc(r.detail)}</p>` : ''}\n    </div>\n  </div>`).join('\n')}\n</div>`,
  timeline: (rows) => `<div class="timeline">\n  <div class="tl-rail"></div>\n${rows.map((r) => `  <div class="tl-step">\n    <span class="tl-dot"></span>${r.value ? `\n    <span class="tl-when">${esc(r.value)}</span>` : ''}\n    <h3>${esc(r.label)}</h3>${r.detail ? `\n    <p class="small">${esc(r.detail)}</p>` : ''}\n  </div>`).join('\n')}\n</div>`,
  checks: (rows) => `<div class="checks">\n${rows.map((r) => `  <div class="check">\n    <span class="mark"></span>\n    <p>${esc(r.label)}</p>\n  </div>`).join('\n')}\n</div>`,
  table: (rows, unit) => {
    const values = rows.some((r) => r.value), num = rows.every((r) => !r.value || !isNaN(parseNum(r.value))) ? ' class="num"' : '';
    const [a, b] = draft.heads.map((s) => s.trim());
    const head = a || b ? `  <thead>\n    <tr><th>${esc(a)}</th>${values ? `<th${num}>${esc(b)}</th>` : ''}</tr>\n  </thead>\n` : '';
    return `<table class="data">\n${head}  <tbody>\n${rows.map((r) => `    <tr><td>${esc(r.label)}</td>${values ? `<td${num}>${esc(r.value ? shown(r.value, unit) : '')}</td>` : ''}</tr>`).join('\n')}\n  </tbody>\n</table>`;
  },
};
/** { html } for the looks made of page elements, { type, chart } for the looks runtime.js draws. */
function result(c = check()) {
  if (!c.drawable) return null;
  const title = draft.title.trim(), unit = unitNow(c.done.map((f) => ({ value: f.value })));
  if (!c.L.chart) return { html: titled(title, BUILD[c.L.id](c.done, unit)), label: c.L.label };
  const chart = { type: c.L.chart };
  if (title) chart.title = title;
  if (unit) chart.unit = unit;
  chart.labels = c.done.map((f) => f.label);
  chart.series = [{ name: title, values: c.done.map((f) => f.num) }];
  if (draft.note.trim()) chart.caption = draft.note.trim();
  return { type: c.L.chart, chart, label: c.L.label };
}

/* =====================================================================
   The panel
   ===================================================================== */
const root = h('div', { class: 'mk' });
const looksBox = h('div', { class: 'mk-looks', role: 'radiogroup', 'aria-label': 'Look' });
const lookHint = h('p', { class: 'hint mk-look-hint' });
const form = h('div', { class: 'mk-form' });
const message = h('p', { class: 'mk-msg', role: 'status' });
const pvBox = h('div', { class: 'mk-preview empty' });
const pvEmpty = h('div', { class: 'mk-empty' }, 'Type your points to see it here');
const addBtn = btn({ icon: 'plus', label: 'Add to page', cls: 'primary mk-add', onClick: add });
const where = h('p', { class: 'mk-where' });
const item = { kind: 'html', html: '', label: 'visual' };   // what a drag of the preview carries; kept up to date
studio.draggableItem(pvBox, item, () => {});
root.append(
  h('p', { class: 'hint' }, 'Type your points once, then pick how to show them.'),
  h('h3', {}, 'Look'), looksBox, lookHint,
  form,
  h('div', { class: 'mk-again' }, btn({ label: 'Start over', cls: 'ghost', title: 'Clear the points and the title', onClick: startOver })),
  // stays in view while the list of points grows: what it will look like, and the way onto the page
  h('div', { class: 'mk-foot' }, message, pvBox, addBtn, where),
);

function drawLooks() {
  looksBox.replaceChildren(...LOOKS.map((l) => {
    const b = h('button', { type: 'button', class: 'mk-look' + (l.id === draft.look ? ' on' : ''), role: 'radio', 'aria-checked': String(l.id === draft.look), title: l.hint, 'data-look': l.id, html: art(l.art) }, h('span', {}, l.label));
    b.addEventListener('click', () => { if (draft.look === l.id) return; draft.look = l.id; save(); drawLooks(); drawForm(); refresh(); looksBox.querySelector('.on')?.focus(); });
    return b;
  }));
  lookHint.textContent = look().hint;
}

const field = (label, input) => h('div', { class: 'field' }, h('label', {}, label), input);
function textInput(value, hint, onInput, more = {}) {
  const i = h('input', { type: 'text', value, placeholder: hint, autocomplete: 'off', spellcheck: 'true', ...more });
  i.addEventListener('input', () => { onInput(i.value); save(); refresh(); });
  return i;
}
function drawForm(focus) {
  const L = look();
  form.replaceChildren();
  form.append(field('Title (optional)', textInput(draft.title, 'A short heading above it', (v) => (draft.title = v), { maxlength: 120, 'data-field': 'title' })));

  form.append(h('h3', {}, 'Your points'));
  if (L.heads) {
    form.append(h('div', { class: 'mk-row mk-heads' }, h('span', { class: 'mk-n' }), h('div', { class: 'mk-in' },
      textInput(draft.heads[0], 'Column title (optional)', (v) => (draft.heads[0] = v), { maxlength: 60, 'aria-label': 'Title of the first column' }),
      textInput(draft.heads[1], 'Title', (v) => (draft.heads[1] = v), { class: 'mk-narrow', maxlength: 40, 'aria-label': 'Title of the second column' })), h('div', { class: 'mk-acts' })));
  }
  const rows = h('div', { class: 'mk-rows' });
  draft.rows.forEach((r, i) => {
    const cell = ([f, hint, narrow]) => {
      const inp = textInput(r[f], hint, (v) => (r[f] = v), { class: narrow ? 'mk-narrow' : null, maxlength: f === 'detail' ? 300 : 160, 'data-row': i, 'data-field': f, 'aria-label': `Point ${i + 1}: ${hint}`, inputmode: L.chart && f === 'value' ? 'decimal' : null });
      inp.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        if (i === draft.rows.length - 1) addRow(L.cols[0][0]); else form.querySelector(`[data-row="${i + 1}"][data-field="${f}"]`)?.focus();
      });
      inp.addEventListener('paste', (e) => pasteRows(e, i));
      return inp;
    };
    const ins = h('div', { class: 'mk-in' }, ...L.cols.map(cell));
    const row = h('div', { class: 'mk-row' }, h('span', { class: 'mk-n' }, String(i + 1)), ins, h('div', { class: 'mk-acts' },
      btn({ icon: 'up', title: 'Move this point up', disabled: i === 0, onClick: () => moveRow(i, -1) }),
      btn({ icon: 'down', title: 'Move this point down', disabled: i === draft.rows.length - 1, onClick: () => moveRow(i, 1) }),
      btn({ icon: 'close', title: 'Remove this point', onClick: () => removeRow(i) })));
    row.querySelectorAll('.mk-acts button').forEach((b, k) => (b.dataset.act = ['up', 'down', 'remove'][k]));
    rows.append(row);
    if (L.more) rows.append(h('div', { class: 'mk-row mk-more' }, h('span', { class: 'mk-n' }), h('div', { class: 'mk-in' }, cell(L.more)), h('div', { class: 'mk-acts' })));
  });
  form.append(rows);
  const full = draft.rows.length >= MAX_ROWS;
  form.append(h('div', { class: 'mk-under' },
    btn({ icon: 'plus', label: 'Add a point', cls: 'outline mk-add-row', disabled: full, title: full ? `${MAX_ROWS} points is the most one visual holds` : 'Add another point (or press Enter in the last one)', onClick: () => addRow(L.cols[0][0]) }),
    L.unit ? h('div', { class: 'mk-unit', role: 'group', 'aria-label': 'Unit' }, h('span', {}, 'Unit'), ...UNITS.map(([u, name]) => {
      const b = h('button', { type: 'button', class: 'mk-seg', 'data-unit': u, title: u ? `Show the numbers with ${u}` : 'Show the numbers as they are' }, name);
      b.addEventListener('click', () => { draft.unit = u; save(); refresh(); });
      return b;
    })) : null));
  form.append(h('p', { class: 'hint mk-tip' }, 'Copied rows from a spreadsheet? Paste them into the first point.'));
  if (L.chart) form.append(field('Source note (optional)', textInput(draft.note, 'Where the numbers come from', (v) => (draft.note = v), { maxlength: 200, 'data-field': 'note' })));
  if (focus) form.querySelector(focus)?.focus();
}
function addRow(focusField) {
  if (draft.rows.length >= MAX_ROWS) return;
  draft.rows.push(blankRow()); save();
  drawForm(`[data-row="${draft.rows.length - 1}"][data-field="${focusField}"]`); refresh();
}
function removeRow(i) {
  if (draft.rows.length === 1) draft.rows[0] = blankRow(); else draft.rows.splice(i, 1);
  save(); drawForm(); refresh();
  (form.querySelectorAll('.mk-rows > .mk-row:not(.mk-more)')[Math.min(i, draft.rows.length - 1)]?.querySelector('[data-act="remove"]'))?.focus();
}
function moveRow(i, by) {
  const j = i + by;
  if (j < 0 || j >= draft.rows.length) return;
  [draft.rows[i], draft.rows[j]] = [draft.rows[j], draft.rows[i]];
  save(); drawForm(); refresh();
  const b = form.querySelectorAll('.mk-rows > .mk-row:not(.mk-more)')[j]?.querySelector(`[data-act="${by < 0 ? 'up' : 'down'}"]`);
  (b && !b.disabled ? b : form.querySelector(`[data-row="${j}"]`))?.focus();
}
function startOver() {
  const typed = draft.title || draft.note || draft.heads.some(Boolean) || draft.rows.some((r) => r.label || r.value || r.detail);
  if (typed && !confirm('Clear the points and the title you typed here? What is already on the pages stays.')) return;
  draft = { ...blank(), look: draft.look };
  save(); drawForm(); refresh();
}

/* ---------- pasting rows copied from a spreadsheet ---------- */
/** "Label, 34" or "Label; $1,200" (or the number first) → its two cells; a line without a number stays whole. */
function splitPair(l) {
  const q = /^"((?:[^"]|"")*)"\s*[,;]\s*(.*)$/.exec(l);
  if (q) return [q[1].replace(/""/g, '"'), q[2].trim()];
  const k = l.search(/[,;]/);
  return k === -1 ? [l] : [l.slice(0, k).trim(), l.slice(k + 1).trim()];
}
function pasteRows(e, at) {
  const text = (e.clipboardData?.getData('text/plain') || '').replace(/\r/g, '');
  if (!/[\t\n]/.test(text.trim())) return;                       // an ordinary paste into one box
  e.preventDefault();
  const L = look(), lines = text.split('\n').filter((l) => l.trim());
  const numbered = L.cols.some((c) => c[0] === 'value') && L.id !== 'timeline';
  let cells;
  if (lines.some((l) => l.includes('\t'))) cells = lines.map((l) => l.split('\t').map((c) => c.trim()));   // copied from a spreadsheet
  else {
    // typed lists: "label, number" on every line is two columns; anything else is one point per line
    const pairs = lines.map(splitPair);
    cells = numbered && pairs.every((c) => c.length === 2 && c.some((x) => !isNaN(parseNum(x)))) ? pairs : lines.map((l) => [l.trim()]);
  }
  // which column is which: a timeline reads "when, what, detail"; steps and key points have no number;
  // everything else is "label, number", or "number, label" when the numbers come first
  let order = L.id === 'timeline' ? ['value', 'label', 'detail'] : numbered ? ['label', 'value', 'detail'] : ['label', 'detail'];
  if (numbered && cells.every((c) => c.length > 1 && !isNaN(parseNum(c[0])) && isNaN(parseNum(c[1])))) order = ['value', 'label', 'detail'];
  const fresh = cells.slice(0, MAX_ROWS - at).map((c) => { const r = blankRow(); order.forEach((f, k) => { if (c[k]) r[f] = c[k].slice(0, 300); }); return r; });
  draft.rows.splice(at, fresh.length, ...fresh);
  save(); drawForm(`[data-row="${Math.min(at + fresh.length, draft.rows.length) - 1}"]`); refresh();
  toast(fresh.length < cells.length ? `Pasted the first ${fresh.length} rows: ${MAX_ROWS} points is the most one visual holds` : `Pasted ${fresh.length} point${fresh.length === 1 ? '' : 's'}`);
}

/* =====================================================================
   Preview: the real thing, drawn with the book's own styles in the colours of the page it will land on.
   Page elements go straight into the preview; a chart is first drawn by the real runtime.js in a
   hidden frame and its finished drawing is shown here.
   ===================================================================== */
const PAD = 16, PV_MAX = 172;   // room around the visual, and the tallest the preview gets (px)
const PV_WIDE = 440;             // a spot wider than this (a whole page width) is previewed at this width, so the words stay readable
const host = studio.preview('', 300, 1);
const pv = host.shadowRoot.querySelector('.pv');
const pvSheet = new CSSStyleSheet();
pvSheet.replaceSync(`.pv { padding: 0 !important; gap: 0 !important; background: none !important; }
  .mk-stage.page { width: auto; height: auto; margin: 0; padding: ${PAD}px; overflow: visible; break-after: auto; }`);
host.shadowRoot.adoptedStyleSheets = [...host.shadowRoot.adoptedStyleSheets, pvSheet];
pvBox.append(host, pvEmpty);

let rig = null;   // the hidden frame the runtime draws charts in
function chartRig() {
  if (rig) return rig;
  const f = h('iframe', { class: 'mk-rig', title: 'Chart drawing board', tabindex: '-1', 'aria-hidden': 'true' });
  rig = new Promise((resolve) => {
    f.addEventListener('load', () => resolve(f), { once: true });
    f.srcdoc = '<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="/styles/base.css"><link rel="stylesheet" href="/styles/components.css">' +
      '<style>html,body{background:none!important}#stage{height:auto;margin:0;padding:0;overflow:visible}.page-footer,.dress{display:none!important}</style></head>' +
      '<body><section id="stage" class="page body"></section></body></html>';
    document.body.append(f);
  });
  return rig;
}
/** The chart as runtime.js draws it: its title, drawing and caption, at the width it will have on the page. */
async function drawChart(chart, ctx) {
  const f = await chartRig(), d = f.contentDocument, w = f.contentWindow, stage = d.getElementById('stage');
  stage.className = 'page body ' + ctx.classes;
  stage.style.width = ctx.width + 'px';
  stage.innerHTML = '<figure class="chart" data-chart="preview" data-height="2.2"></figure>';
  w.BOOK = ctx.book; w.CHARTS = { preview: chart }; w.__bookReady = false;
  await new Promise((resolve, reject) => {
    const s = d.createElement('script');
    s.src = '/js/runtime.js?maker=' + Date.now();
    s.onerror = () => reject(new Error('the chart could not be drawn'));
    let n = 0;
    const tick = () => (w.__bookReady ? resolve() : n++ > 200 ? reject(new Error('the chart could not be drawn')) : setTimeout(tick, 15));
    s.onload = () => { s.remove(); tick(); };
    d.body.append(s);
  });
  return `<figure class="chart" data-height="2.2">${stage.querySelector('figure.chart').innerHTML}</figure>`;
}
/** Where it goes: after what is selected, or at the end of the page in view (the studio's own rule). If the
    selection has slipped onto something the page draws itself (the footer, after an undo), the end of that page. */
function spotNow() {
  const s = studio.insertSpot(), sel = studio.sel;
  if (s && sel && !sel.front && sel.el?.closest?.('[data-generated]')) return { file: sel.file, path: [], where: 'append' };
  return s;
}
/** The page it will be added to: its section colours, and the width of the spot (a column keeps its own width). */
function context() {
  const d = studio.doc(), win = d?.defaultView, spot = d ? spotNow() : null;
  const ctx = { classes: '', width: PV_WIDE, book: win?.BOOK || { business: '', outline: [] }, spot, page: null };
  const page = spot && d.querySelector(`.page[data-file="${CSS.escape(spot.file)}"]`);
  if (!page) return ctx;
  ctx.page = page;
  ctx.classes = [...page.classList].filter((c) => /^(tone-[\w-]+|tint|dense)$/.test(c)).join(' ');
  const el = studio.byPath(d, spot.file, spot.path);
  if (el) {
    const inner = (box) => { const s = win.getComputedStyle(box); return box.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight); };
    const box = spot.where === 'append' ? el : el.parentElement || el, s = win.getComputedStyle(box);
    const sideBySide = spot.where !== 'append' && (s.display.includes('grid') || (s.display.includes('flex') && !s.flexDirection.startsWith('column')));
    const w = sideBySide ? el.getBoundingClientRect().width : inner(box);
    if (w > 0) ctx.width = Math.round(studio.clamp(w, 200, PV_WIDE));
  }
  return ctx;
}
let pvTimer = 0, pvSeq = 0;
function preview(c) {
  clearTimeout(pvTimer);
  pvTimer = setTimeout(async () => {
    const seq = ++pvSeq, out = result(c), ctx = context();
    pvBox.classList.toggle('empty', !out);
    pvBox.draggable = !!out?.html && c.ok;            // a chart is added with the button, so its numbers go with it
    pvBox.title = pvBox.draggable ? 'Drag it onto a page, or use Add to page' : '';
    Object.assign(item, { html: out?.html || '', label: out?.label || 'visual' });
    if (!out) { pv.innerHTML = ''; pvEmpty.textContent = c.whole || (c.used ? 'Finish a point to see it here' : 'Type your points to see it here'); return; }
    let inner = out.html;
    if (out.chart) {
      try { inner = await drawChart(out.chart, ctx); } catch (e) { if (seq === pvSeq) { pv.innerHTML = ''; pvBox.classList.add('empty'); pvEmpty.textContent = `The preview is not available (${e.message}). Add to page still works.`; } return; }
      if (seq !== pvSeq) return;
    }
    const full = ctx.width + PAD * 2, room = pvBox.clientWidth - 2 || 298;
    pv.style.width = full + 'px';
    pv.style.zoom = '1';
    pv.innerHTML = `<section class="mk-stage page body ${ctx.classes}">${inner}</section>`;
    // as large as the panel allows; a tall one is made smaller, never cut off
    pv.style.zoom = String(Math.min(1, room / full, PV_MAX / (pv.offsetHeight || 1)));
  }, 140);
}

/* ---------- everything that follows what was typed ---------- */
function whereText(ctx) {
  if (!ctx.spot || !ctx.page) return 'Scroll to a body page first: the title page and contents keep their layout.';
  const label = studio.pageFacts(ctx.page).label.toLowerCase();
  return ctx.spot.where === 'append' ? `It goes at the end of ${label}.` : `It goes after what you have selected on ${label}.`;
}
function refresh() {
  if (!root.isConnected) return;
  const c = check(), unit = unitNow();
  form.querySelectorAll('input.mk-bad').forEach((i) => i.classList.remove('mk-bad'));
  for (const p of c.problems) if (p.bad) form.querySelector(`[data-row="${p.i}"][data-field="${p.field}"]`)?.classList.add('mk-bad');
  form.querySelectorAll('.mk-seg').forEach((b) => b.classList.toggle('on', b.dataset.unit === unit));
  const first = c.problems[0];
  message.textContent = first ? first.text : c.whole || '';
  message.classList.toggle('bad', !!(first?.bad || (!first && c.whole)));
  addBtn.disabled = !c.ok;
  addBtn.title = c.ok ? '' : first ? first.text : c.whole || 'Type at least one point first';
  where.textContent = whereText(context());
  preview(c);
}
async function add() {
  const c = check(), out = c.ok && result(c);
  if (!out) return;
  const spot = spotNow();
  if (!spot) return toast('Scroll to a body page first', true);
  // one undo step either way; for a chart the server writes the chart file with these numbers in the same step
  if (out.html) await studio.op('insert', { ...spot, html: out.html, label: 'Add ' + out.label.toLowerCase() });
  else await studio.op('insert', { ...spot, chart: out.type, chartData: out.chart, label: 'Add chart' });
  addBtn.blur();   // the panel may now follow the selection (a new chart opens its data)
}

studio.addPanel({
  id: 'maker', title: 'Visuals',
  render(body) {
    if (!looksBox.childElementCount) { drawLooks(); drawForm(); }
    body.append(root);
    refresh();
  },
});
studio.on('select', (sel) => {
  // while a chart is selected this panel shows that chart's numbers; hand it back when nothing is selected any more
  if (!sel && studio.panel === 'charts' && !root.isConnected && !studio.$('#panelBody')?.contains(document.activeElement)) studio.renderPanel();
  else refresh();
});
for (const ev of ['page', 'reloaded']) studio.on(ev, () => refresh());
window.addEventListener('resize', () => refresh());
