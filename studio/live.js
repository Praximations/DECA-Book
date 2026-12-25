// Several people in the book at once: who is here, what they have selected or are typing in,
// and the Team panel (page tracker, Claude sessions, activity, chat), which is studio/team.html
// shown inside the panel. Everything else about the editor is in studio.js.
import { studio } from './studio.js';

const { $, h, toast, api, hooks, doc, byPath, rectOf } = studio;
let people = [], away = 0, inPanel = 0, teamFrame = null, ready = false, wanted = new URLSearchParams(location.search).get('page');
const embedded = window.parent !== window;   // inside VS Code: its side panel counts new chat messages, this page doesn't

const tone = (name) => { let n = 0; for (const c of String(name)) n = (n * 31 + c.charCodeAt(0)) % 360; return n; };
const initials = (name) => String(name).split(/\s+/).map((w) => (w.match(/[\p{L}\p{N}]/u) || [''])[0]).join('').slice(0, 2).toUpperCase() || '?';
/** "findings" for p07-findings.html; "presentation: what we found" for a page of a tab. */
const label = (f) => {
  const [a, b] = String(f || '').split('/'), nice = (x) => x.replace(/^p?\d+-?/, '').replace(/\.html$/, '').replace(/-/g, ' ');
  return b ? `${a.replace(/-/g, ' ')}: ${nice(b)}` : nice(a);
};
const teamOpen = () => studio.panel === 'team' && !document.body.classList.contains('panel-closed');

/* ---------- who is here ---------- */
/** One entry per person, even with the book open in two tabs (or in VS Code and a browser). */
function persons() {
  const by = new Map();
  for (const p of people) {
    const mine = p.cid === studio.cid;
    const cur = by.get(p.name);
    if (!cur) by.set(p.name, { ...p, mine });
    else {
      if ((!cur.editing && p.editing) || (!cur.page && p.page)) Object.assign(cur, { page: p.page, sel: p.sel, editing: p.editing });
      cur.mine ||= mine;
    }
  }
  return [...by.values()].sort((a, b) => b.mine - a.mine);
}
function drawFaces() {
  const box = $('#faces');
  if (!box || !studio.state?.live) return;
  const list = persons(), shown = list.slice(0, 6);
  box.replaceChildren(...shown.map((p) => h('div', {
    class: 'face' + (p.mine ? ' me' : ''), style: { background: `hsl(${tone(p.name)} 70% 68%)` },
    title: `${p.name}${p.mine ? ' (you)' : ''}${p.page ? ' · on ' + label(p.page) : ''}${p.editing ? ' · typing' : ''}${p.mine ? '' : ' · click to go there'}`,
    onclick: () => { if (!p.mine && p.page) goTo(p.page); },
  }, initials(p.name))), ...(list.length > 6 ? [h('div', { class: 'face more', title: list.slice(6).map((p) => p.name).join(', ') }, '+' + (list.length - 6))] : []));
}
/** Outlines on the page for what teammates have selected (solid) or are typing in (dashed). */
function drawPeers() {
  const layer = $('#peers'), d = doc();
  if (!layer) return;
  const boxes = [];
  if (d && studio.state?.live && !studio.grid) {
    const tall = layer.parentElement.clientHeight;
    for (const p of people) {
      if (p.cid === studio.cid) continue;
      const at = p.editing || p.sel;
      const el = at && byPath(d, at.file, at.path);
      if (!el || el.classList.contains('page')) continue;
      const r = rectOf(el);
      if (r.w < 1 || r.y + r.h < 0 || r.y > tall) continue;
      const box = h('div', { class: 'peerbox' + (p.editing ? ' typing' : ''), style: { left: r.x - 3 + 'px', top: r.y - 3 + 'px', width: r.w + 6 + 'px', height: r.h + 6 + 'px' } },
        h('span', {}, p.editing ? `${p.name} is typing` : p.name));
      box.style.setProperty('--peer', `hsl(${tone(p.name)} 65% 42%)`);
      boxes.push(box);
    }
  }
  if (boxes.length || layer.childElementCount) layer.replaceChildren(...boxes);
}

/* ---------- telling the others where I am ---------- */
let sent = '', tellTimer;
function tell() {
  clearTimeout(tellTimer);
  tellTimer = setTimeout(() => {
    if (!studio.state?.live) return;
    const s = studio.sel ? { file: studio.sel.file, path: studio.sel.path } : null;
    const key = JSON.stringify([studio.current, s]);
    if (key === sent) return;
    sent = key;
    api('presence', { page: studio.current, sel: s }, true).catch(() => { sent = ''; });
  }, 250);
}
function goTo(file) {
  if (!ready) { wanted = file; return; }   // asked for before the book has loaded: go there once it has
  if (!studio.state?.pages.includes(file) && !studio.state?.tabs?.some((t) => t.files.includes(file))) return;   // a page of the book or of a tab
  studio.clearSel();
  if (studio.grid) studio.toggleGrid(false);
  studio.scrollToPage(file, true);
}

/* ---------- the Team panel ---------- */
function teamPanel(body) {
  const waiting = Math.max(away, inPanel);   // chat messages that arrived while this panel was closed
  away = 0;
  if (!teamFrame || !body.contains(teamFrame)) {
    inPanel = waiting;
    teamFrame = h('iframe', { title: 'Team', src: `/team?embed=1&theme=light${embedded ? '&vscode=1' : ''}&unread=${waiting}&page=${encodeURIComponent(studio.current || '')}` });
    body.replaceChildren(teamFrame);
  }
  drawBadge();
}
function drawBadge() {
  const b = document.querySelector('.rail button[data-panel="team"]');
  const count = teamFrame ? Math.max(away, inPanel) : away + inPanel;
  if (b) {
    b.querySelector('.dotn')?.remove();
    const name = b.querySelector('span:not(.dotn)');
    if (name && !studio.state?.live) name.textContent = 'Tracker';
    if (count && !(teamOpen() && !inPanel)) b.append(h('span', { class: 'dotn' }, String(count)));
  }
}

/* ---------- hooks from studio.js ---------- */
hooks.overlay = drawPeers;
hooks.page = (file) => { tell(); teamFrame?.contentWindow?.postMessage({ type: 'deca-current', file }, location.origin); };
hooks.select = tell;
hooks.reloaded = () => {
  ready = true;
  drawFaces(); drawPeers(); drawBadge();
  if (wanted) { const f = wanted; wanted = null; goTo(f); }
};
hooks.team = teamPanel;
hooks.panel = () => { teamFrame = null; requestAnimationFrame(drawBadge); };   // another panel took the place
hooks.event = (type, d) => {
  if (type === 'presence') { people = d.people; drawFaces(); drawPeers(); }
  else if (type === 'chat') {
    if (d.msg.who === studio.state.live?.me) return;
    if (!teamOpen()) { if (!embedded) away++; toast(`${d.msg.who}: ${d.msg.text.slice(0, 90)}`); }
    drawBadge();
  } else if (type === 'activity') {
    if (d.kind === 'merge') toast(`${d.who}: ${d.text}`);
    else if (d.kind === 'refused' || d.kind === 'problem') toast(`${d.who} was not merged: ${d.text}`, true);
    else if (d.kind === 'held') toast(`${d.who} is waiting for the host: ${d.text}`);
  }
};

/* ---------- messages: from the Team panel inside this page, and from VS Code around it ---------- */
window.addEventListener('message', (e) => {
  const m = e.data;
  if (!m || typeof m.type !== 'string') return;
  const fromTeam = teamFrame && e.source === teamFrame.contentWindow;
  const fromHost = embedded && e.source === window.parent;
  if ((m.type === 'deca-open-page' && fromTeam) || (m.type === 'deca-goto' && (fromHost || fromTeam))) { if (typeof m.file === 'string') goTo(m.file); }
  else if (m.type === 'deca-unread' && fromTeam) { inPanel = +m.count || 0; if (teamOpen()) away = 0; drawBadge(); }
  else if (m.type === 'deca-signed-out' && fromTeam) location.href = '/login';
});

// The first list of people comes with the state; after that, events keep it fresh
const boot = setInterval(() => {
  if (!studio.state) return;
  clearInterval(boot);
  people = studio.state.people || [];
  document.body.classList.toggle('live', !!studio.state.live);
  drawFaces(); drawBadge();
}, 100);
