/* Stage: Present mode for the book. A camera flies over the real pages, so the presentation always shows
   what the book says (nothing is written twice, and no fact is added here).

   It is added to the built book (after runtime.js) by the editor's /present address and by `npm run present`.
   The storyboard is worked out from each page's own layout:
     the whole book  ->  per page: the whole page (its parts rise into place), then two or three close-ups
     across the page, top to bottom (numbers count up, charts draw, meters fill)  ->  the whole book again.
   A tab of slides (<body data-tab>) is played as a film instead: one slide fills the screen, arrives with a cut
   and builds beat by beat (see "film mode" below).
   Everything moves on one clock, so a show can also be stepped frame by frame (window.__stage.capture). */
(function () {
  'use strict';
  const D = document, root = D.documentElement;
  if (window.__stage) return;
  const Q = new URLSearchParams(location.search);
  const BOOK = window.BOOK || {};
  const FILM = !!D.body.dataset.tab;   // a tab of slides, not the book
  const REDUCED = Q.get('motion') === 'off' ||
    (Q.get('motion') !== 'on' && !!window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);

  const el = (tag, cls, html) => { const e = D.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const inOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const outCubic = (t) => 1 - Math.pow(1 - t, 3);
  const OUT = 'cubic-bezier(.16,.84,.24,1)';
  const pick = (node, sel) => (node.matches(sel) ? [node] : [...node.querySelectorAll(sel)]);

  const loader = el('div', 'st-load', esc(BOOK.business || ''));
  D.body.appendChild(loader);

  /* ---------- one clock for everything that moves ---------- */
  const clock = { manual: false, t: 0 };
  const now = () => (clock.manual ? clock.t : (D.timeline && D.timeline.currentTime != null ? D.timeline.currentTime : performance.now()));
  const running = new Set();   // browser animations: { a, start, end, done }
  const tweens = new Set();    // things only script can move (counting numbers, timers): { start, delay, dur, tick, done }
  let scene = [];              // what the current shot started, so a quick next press can clear it

  function animate(node, frames, o = {}) {
    if (REDUCED && !o.keep) return null;
    const opts = { duration: Math.max(1, o.duration ?? 600), delay: o.delay ?? 0, easing: o.easing ?? 'linear', fill: o.fill ?? 'backwards' };
    if (o.iterations) { opts.iterations = o.iterations; opts.direction = o.direction || 'normal'; }
    let a;
    try { a = node.animate(frames, opts); } catch { return null; }
    const start = now();
    const rec = { a, start, end: o.hold || o.iterations === Infinity ? Infinity : start + opts.delay + opts.duration * (o.iterations || 1), done: o.done };
    if (clock.manual) { a.pause(); a.currentTime = 0; } else { try { a.startTime = start; } catch {} }
    running.add(rec);
    if (o.scene !== false) scene.push(rec);
    return rec;
  }
  function stop(rec) {
    if (!rec || !running.delete(rec)) return;
    try { rec.a.cancel(); } catch {}
  }
  function tween(o) {
    const t = { start: now(), delay: o.delay || 0, dur: Math.max(1, o.dur || 1), tick: o.tick, done: o.done, ease: o.ease || ((x) => x) };
    tweens.add(t);
    if (o.scene !== false) scene.push(t);
    if (t.tick) t.tick(0);
    return t;
  }
  const after = (ms, fn, keep) => tween({ delay: ms, dur: 1, done: fn, scene: !keep });
  function clearScene() {
    for (const s of scene) {
      if (s.a) stop(s);
      else if (tweens.delete(s) && s.tick) s.tick(1); // a number left half counted shows its real value
    }
    scene = [];
  }
  function tick(t) {
    for (const r of [...running]) {
      if (clock.manual) { try { r.a.currentTime = Math.max(0, t - r.start); } catch {} }
      if (t >= r.end) { running.delete(r); if (r.done) r.done(); try { r.a.cancel(); } catch {} }
    }
    for (const w of [...tweens]) {
      const p = clamp((t - w.start - w.delay) / w.dur, 0, 1);
      if (t - w.start < w.delay) continue;
      if (w.tick) w.tick(w.ease(p));
      if (p >= 1) { tweens.delete(w); if (w.done) w.done(); }
    }
    if (timer.on) drawTimer();
  }
  function frame() { if (!clock.manual) tick(now()); requestAnimationFrame(frame); }

  const faded = new WeakMap();
  // Opacity with a resting value, so a part can be dimmed and lit again without tracking who dimmed it
  function fadeTo(node, to, dur = 520, delay = 0) {
    const was = faded.has(node) ? faded.get(node) : 1;
    if (was === to) return;
    const from = parseFloat(getComputedStyle(node).opacity);
    faded.set(node, to);
    node.style.opacity = to === 1 ? '' : String(to);
    if (Math.abs(from - to) > 0.01) animate(node, [{ opacity: from }, { opacity: to }], { duration: dur, delay, easing: 'ease', keep: true, scene: false });
  }

  /* ---------- the world: every page laid out by section ---------- */
  const SKIP = '.dress, .page-footer, .fr-frame, .fr-frame-inner, .cv-arc, script, style, template';
  const PART = ['.section-head', '.running-head', '.card', '.panel', '.kpi', '.stat', '.callout', '.quote', '.note', '.lead',
    'figure', 'table', 'svg', 'img', 'ul', 'ol', 'p', 'h1', 'h2', 'h3', 'h4', '.chips', '.timeline', '.steps', '.ladder', '.receipt',
    '.loyalty', '.phone', '.coupon', '.stall', '.sign', '.label-card', '.checks', '.biblio', '.photo', '.framed', '.medal', '.meter',
    '.divider', '.todo', '.toc-sec', '.toc-sub', '.cv-medallion', '.go'].join(',');
  const INLINE = new Set(['SPAN', 'B', 'I', 'EM', 'STRONG', 'A', 'SMALL', 'BR', 'SUP', 'SUB', 'U', 'MARK', 'CODE', 'ABBR', 'TIME', 'LABEL']);
  const PAGE_GAP = 76, SECTION_GAP = 250, ROW_GAP = 190, LABEL_H = 250;

  let stage, tints, bg, orbit, world, shade, card, titleBox, hud, where, bar, fill, clockBox, tools, help, toast, black, laser;
  let pages = [], shots = [], labels = [], PW = 816, PH = 1056, W = 0, H = 0;
  let vw = innerWidth, vh = innerHeight;
  let cam = { cx: 0, cy: 0, w: 1 }, flight = null;
  let at = 0, mode = 'show', spot = null, curPage = null, auto = null, autoOn = false, typed = '';
  // DECA allows 15 minutes for the presentation, set-up and the judge's questions included; ?min=12 changes it, ?min=0 removes it
  const timer = { on: false, start: 0, limit: (Q.has('min') ? parseFloat(Q.get('min')) || 0 : 15) * 60000 };

  function scan(pg) {
    const base = pg.getBoundingClientRect(), parts = [], decor = [];
    const rel = (e) => { const r = e.getBoundingClientRect(); return { x: r.left - base.left, y: r.top - base.top, w: r.width, h: r.height }; };
    const hasText = (e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.nodeValue.trim());
    const walk = (node, depth) => {
      for (const k of node.children) {
        if (k.matches(SKIP)) continue;
        if (k.hasAttribute('data-bleed') || k.matches('.corner')) { decor.push(k); continue; } // photos and fills behind the text
        const r = rel(k);
        if (r.w < 2 || r.h < 2) continue;
        const kids = [...k.children];
        const leaf = depth >= 5 || !kids.length || k.matches(PART) || hasText(k) || kids.every((c) => INLINE.has(c.tagName));
        if (leaf) parts.push({ el: k, ...r }); else walk(k, depth + 1);
      }
    };
    walk(pg, 0);
    parts.sort((a, b) => (Math.abs(a.y - b.y) < 6 ? a.x - b.x : a.y - b.y));
    return { parts, decor };
  }

  function layout(perRow) {
    const maxW = perRow * PW + (perRow - 1) * PAGE_GAP + SECTION_GAP;
    const count = {};
    pages.forEach((p) => (count[p.sec] = (count[p.sec] || 0) + 1));
    let x = 0, y = LABEL_H, col = 0, prev, row = 0;
    const out = [], rows = [0];
    pages.forEach((p) => {
      const fresh = p.sec !== prev;
      if (col) x += fresh ? SECTION_GAP : PAGE_GAP;
      const need = fresh ? Math.min(count[p.sec], 2) : 1; // don't leave one page of a section alone at the end of a row
      let wrapped = false;
      if (col && x + need * PW + (need - 1) * PAGE_GAP > maxW) { x = 0; y += PH + ROW_GAP + LABEL_H; col = 0; wrapped = true; rows.push(0); row++; }
      p.x = x; p.y = y; p.row = row;
      if (fresh || wrapped) out.push({ sec: p.sec, x, y, row, cont: !fresh, first: p, n: 0 });
      out[out.length - 1].n++;
      x += PW; col++; prev = p.sec; rows[row] = x;
    });
    const w = Math.max(...rows), h = y + PH;
    pages.forEach((p) => (p.x += (w - rows[p.row]) / 2)); // every row centred
    out.forEach((l) => (l.x += (w - rows[l.row]) / 2));
    return { w, h, labels: out, split: out.filter((l) => l.cont).length };
  }

  function build() {
    const order = (BOOK.outline || []);
    const title = (sec) => (order.find((s) => s.section === sec) || {}).title || '';
    const nodes = [...D.querySelectorAll('.page')];
    PW = nodes[0].offsetWidth; PH = nodes[0].offsetHeight;
    let cur = null;
    pages = nodes.map((node, i) => {
      const body = node.classList.contains('body');
      const heads = body ? [...node.querySelectorAll('h1[data-section]')].map((h) => h.dataset.section) : [];
      const sec = body ? (node.querySelector('.running-head') && cur ? cur : heads[0] || cur) : null; // as runtime.js tabs them
      const starts = body && !!heads[0] && sec === heads[0] && sec !== cur;
      if (body) cur = heads.at(-1) || cur;
      return { el: node, i, body, sec, starts, num: node.dataset.pageNumber || '', name: body ? '' : (i === 0 ? 'Title page' : 'Table of contents'),
        tone: getComputedStyle(node).getPropertyValue('--accent').trim(), ...scan(node) };
    });
    // ?hide=name,name leaves pages out of this show (the editor passes the pages hidden there); the book itself keeps them
    const skip = new Set((Q.get('hide') || '').split(',').filter(Boolean));
    const nameOfFile = (f) => String(f || '').replace(/^p?\d+-?/, '').replace(/\.html$/, '');
    if (skip.size && pages.some((p) => !skip.has(nameOfFile(p.el.dataset.file)))) {
      pages = pages.filter((p) => { if (!skip.has(nameOfFile(p.el.dataset.file))) return true; p.el.remove(); return false; });
      pages.forEach((p, i) => { p.i = i; });
    }
    // where a second section begins part-way down a page (the bibliography under the budget)
    pages.forEach((p) => {
      p.marks = [...p.el.querySelectorAll('h1[data-section]')].map((h) => {
        const tone = h.closest('[class*="tone-"]');
        return { sec: h.dataset.section, y: h.getBoundingClientRect().top - p.el.getBoundingClientRect().top,
          tone: tone && tone !== p.el ? getComputedStyle(tone).getPropertyValue('--accent').trim() : '' };
      });
    });

    root.classList.add('st-on');
    stage = el('div', 'st-stage');
    tints = [el('div', 'st-tint'), el('div', 'st-tint')];
    bg = el('div', 'st-bg');
    orbit = el('div', 'st-orbit');
    world = el('div', 'st-world');
    orbit.appendChild(world);
    tints.forEach((t) => { t.style.opacity = '0'; faded.set(t, 0); });
    stage.append(tints[0], tints[1], bg, orbit, el('div', 'st-vignette'));
    D.body.appendChild(stage);
    pages.forEach((p) => world.appendChild(p.el));

    // rows that come closest to the shape of the screen
    let best = null;
    for (let n = 4; n <= 11; n++) {
      const l = layout(n), score = Math.abs(Math.log((l.w / l.h) / (vw / vh))) + l.split * 0.09;
      if (!best || score < best.score) best = { n, score };
    }
    const l = layout(best.n);
    W = l.w; H = l.h; labels = l.labels;
    pages.forEach((p) => { p.el.style.left = p.x + 'px'; p.el.style.top = p.y + 'px'; });
    labels.forEach((lab) => {
      const pagesTxt = lab.first.body ? `Page${lab.n > 1 ? 's' : ''} ${lab.first.num}${lab.n > 1 ? '–' + pages[lab.first.i + lab.n - 1].num : ''}` : '';
      const node = el('div', 'st-label' + (lab.cont ? ' cont' : ''), lab.sec
        ? `<b>${esc(lab.sec)}</b><span>${esc(title(lab.sec))}${lab.cont ? ', continued' : ''}</span><small>${pagesTxt}</small>`
        : `<span>${esc(BOOK.projectTitle || BOOK.business || '')}</span><small>${esc(BOOK.business || '')}</small>`);
      node.style.left = lab.x + 'px';
      node.style.top = lab.y - LABEL_H + 40 + 'px';
      node.style.height = LABEL_H - 96 + 'px';
      node.style.width = lab.n * PW + (lab.n - 1) * PAGE_GAP + 'px';
      lab.node = node;
      world.appendChild(node);
    });

    // a quiet field of rings and dust behind the pages; it drifts slower than they do, which gives the depth
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    let dust = '';
    for (let i = 0; i < 11; i++) { const r = 180 + rnd() * 900; dust += `<i style="left:${(rnd() - 0.5) * 3800}px;top:${(rnd() - 0.5) * 2400}px;width:${r * 2}px;height:${r * 2}px"></i>`; }
    for (let i = 0; i < 9; i++) { const r = 260 + i * 62; dust += `<i style="left:1500px;top:900px;width:${r * 2}px;height:${r * 2}px;opacity:.2"></i>`; }
    for (let i = 0; i < 46; i++) { const r = 2 + rnd() * 4; dust += `<i class="dot" style="left:${(rnd() - 0.5) * 4400}px;top:${(rnd() - 0.5) * 2800}px;width:${r}px;height:${r}px"></i>`; }
    bg.innerHTML = dust;

    shade = el('div', 'st-shade'); shade.style.opacity = '0'; faded.set(shade, 0);
    card = el('div', 'st-card');
    titleBox = el('div', 'st-title');
    hud = el('div', 'st-hud', '<div class="st-where"></div><div class="st-clock"></div><div class="st-bar"><i></i></div>');
    where = hud.querySelector('.st-where'); clockBox = hud.querySelector('.st-clock'); bar = hud.querySelector('.st-bar'); fill = bar.querySelector('i');
    toast = el('div', 'st-toast'); black = el('div', 'st-black'); laser = el('div', 'st-laser');
    D.body.append(shade, card, titleBox, hud, toast, black, laser);
    buildTools();
    plan();
  }

  /* ---------- the storyboard ---------- */
  const HUD_H = 44;
  const fit = (x, y, w, h, fw = 0.94, fh = 0.94) => {
    const useH = vh - HUD_H, vwNeed = Math.max(w / fw, (h / fh) * (vw / useH));
    return { cx: x + w / 2, cy: y + h / 2 + (HUD_H / 2) * (vwNeed / vw), w: vwNeed };
  };
  const atlas = () => fit(-60, -20, W + 120, H + 60, 0.95, 0.93);

  function bandsOf(p) {
    if (!p.body || !p.parts.length) return [];
    const seeH = (vh - HUD_H) / (vw * 0.94 / PW), maxH = seeH * 1.14;
    if (maxH >= PH * 0.8) return []; // a tall screen already shows the page large enough to read
    const out = []; let b = null;
    for (const it of p.parts) {
      const top = it.y, bot = it.y + it.h;
      if (b && Math.max(b.bot, bot) - b.top <= maxH) { b.items.push(it); b.bot = Math.max(b.bot, bot); }
      else { b = { top, bot, items: [it] }; out.push(b); }
    }
    const heading = (it) => it.h < 60 && (it.el.matches('.lead, h2, h3, h4, .eyebrow') || !!it.el.querySelector(':scope > h2, :scope > h3'));
    for (let i = 0; i < out.length - 1; i++) { // a heading left at the foot of a close-up moves on with what it introduces
      const a = out[i];
      while (a.items.length > 1) {
        const lastY = Math.max(...a.items.map((it) => it.y)), tail = a.items.filter((it) => it.y >= lastY - 6);
        if (!tail.every(heading)) break;
        a.items = a.items.filter((it) => !tail.includes(it));
        out[i + 1].items.unshift(...tail);
        out[i + 1].top = Math.min(out[i + 1].top, ...tail.map((it) => it.y));
        a.bot = Math.max(...a.items.map((it) => it.y + it.h));
      }
    }
    for (let i = 0; i < out.length - 1; i++) { // a short strip on its own joins the next one
      if (out[i].bot - out[i].top < 96) { out[i + 1].items.unshift(...out[i].items); out[i + 1].top = Math.min(out[i].top, out[i + 1].top); out.splice(i, 1); i--; }
    }
    const last = out.at(-1);
    if (out.length > 1 && last.bot - last.top < 96) { out.at(-2).items.push(...last.items); out.at(-2).bot = Math.max(out.at(-2).bot, last.bot); out.pop(); }
    return out.length > 1 ? out : [];
  }
  function bandView(p, b) {
    const v = fit(p.x, p.y + b.top - 16, PW, b.bot - b.top + 32, 0.94, 0.97);
    const seeH = (vh - HUD_H) * (v.w / vw);
    if (seeH < PH + 60) v.cy = clamp(v.cy, p.y - 34 + seeH / 2 + (HUD_H / 2) * (v.w / vw), p.y + PH + 34 - seeH / 2 + (HUD_H / 2) * (v.w / vw));
    return v;
  }
  const secAt = (p, bottom) => { let sec = p.sec, tone = p.tone; for (const m of p.marks) if (m.y < bottom) { sec = m.sec; tone = m.tone || p.tone; } return { sec, tone }; };

  function plan() {
    const keep = shots[at];
    shots = [{ type: 'open' }];
    pages.forEach((p) => {
      p.shot = shots.length;
      shots.push({ type: 'page', p, sec: p.sec, tone: p.tone });
      p.bands = bandsOf(p);
      p.bands.forEach((b, n) => shots.push({ type: 'band', p, b, n, ...secAt(p, b.bot) }));
    });
    shots.push({ type: 'close' });
    if (keep) { // after a resize, stay on the same page
      const i = shots.findIndex((s) => s.type === keep.type && s.p === keep.p && (s.n || 0) === Math.min(keep.n || 0, (keep.p?.bands.length || 1) - 1));
      at = i < 0 ? (keep.p ? keep.p.shot : 0) : i;
    }
    bar.querySelectorAll('u').forEach((u) => u.remove());
    pages.filter((p) => p.starts).forEach((p) => { const u = el('u'); u.style.left = (p.shot / (shots.length - 1)) * 100 + '%'; bar.appendChild(u); });
  }
  const viewOf = (s) => (s.type === 'page' ? fit(s.p.x, s.p.y, PW, PH, 0.9, 0.9) : s.type === 'band' ? bandView(s.p, s.b) : atlas());

  /* ---------- the camera ---------- */
  const worldTf = (v) => { const k = vw / v.w; return `translate(${(vw / 2 - v.cx * k).toFixed(2)}px, ${(vh / 2 - v.cy * k).toFixed(2)}px) scale(${k.toFixed(5)})`; };
  const bgTf = (v) => { const s = Math.pow(vw / v.w, 0.36); return `translate(${(-(v.cx - W / 2) * 0.13 * s).toFixed(1)}px, ${(-(v.cy - H / 2) * 0.13 * s).toFixed(1)}px) scale(${s.toFixed(4)})`; };

  // The smooth zoom-and-pan path of van Wijk and Nuij (2003): pull back, travel, close in, as one move
  function zoomPath(a, b, rho) {
    const dx = b.cx - a.cx, dy = b.cy - a.cy, d2 = dx * dx + dy * dy, r2 = rho * rho, r4 = r2 * r2;
    if (d2 < 1e-6) {
      const S = Math.log(b.w / a.w) / rho;
      return { S: Math.abs(S), at: (t) => ({ cx: a.cx + t * dx, cy: a.cy + t * dy, w: a.w * Math.exp(rho * t * S) }) };
    }
    const d1 = Math.sqrt(d2),
      b0 = (b.w * b.w - a.w * a.w + r4 * d2) / (2 * a.w * r2 * d1),
      b1 = (b.w * b.w - a.w * a.w - r4 * d2) / (2 * b.w * r2 * d1),
      r0 = Math.log(Math.sqrt(b0 * b0 + 1) - b0), r1 = Math.log(Math.sqrt(b1 * b1 + 1) - b1), S = (r1 - r0) / rho;
    return { S: Math.abs(S), at: (t) => {
      const s = t * S, c0 = Math.cosh(r0), u = (a.w / (r2 * d1)) * (c0 * Math.tanh(rho * s + r0) - Math.sinh(r0));
      return { cx: a.cx + u * dx, cy: a.cy + u * dy, w: (a.w * c0) / Math.cosh(rho * s + r0) };
    } };
  }
  function view() {
    if (!flight) return cam;
    return flight.path.at(flight.ease(clamp((now() - flight.start) / flight.dur, 0, 1)));
  }
  function place(v) {
    cam = v;
    world.style.transform = worldTf(v);
    bg.style.transform = bgTf(v);
    orbit.style.transform = '';
  }
  function flyTo(to, o = {}) {
    const from = view();
    if (flight) { flight.recs.forEach(stop); tweens.delete(flight.land); flight = null; }
    place(from);
    const path = zoomPath(from, to, 1.3);
    let dur = o.duration || clamp(420 + path.S * 640, 760, 2500);
    if (o.min) dur = Math.max(dur, o.min);
    if (REDUCED) { place(to); return 0; }
    const ease = o.ease || inOut, N = clamp(Math.round(dur / 20), 8, 80);
    const wf = [], bf = [], of = [], pts = [];
    for (let i = 0; i <= N; i++) pts.push(path.at(ease(i / N)));
    for (let i = 0; i <= N; i++) {
      const v = pts[i], k = vw / v.w, p0 = pts[Math.max(0, i - 1)], p1 = pts[Math.min(N, i + 1)];
      // lean into the move: the faster the page crosses the screen, the more the stage banks
      const sx = ((p1.cx - p0.cx) * k) / vw * N, sy = ((p1.cy - p0.cy) * k) / vh * N;
      wf.push({ offset: i / N, transform: worldTf(v) });
      bf.push({ offset: i / N, transform: bgTf(v) });
      of.push({ offset: i / N, transform: `rotateY(${clamp(sx * 0.42, -2.6, 2.6).toFixed(3)}deg) rotateX(${clamp(-sy * 0.3, -1.8, 1.8).toFixed(3)}deg)` });
    }
    const opt = { duration: dur, fill: 'both', keep: true, scene: false, hold: true };
    flight = { path, ease, start: now(), dur, recs: [animate(world, wf, opt), animate(bg, bf, opt), animate(orbit, of, opt)] };
    flight.land = after(dur, () => { const f = flight; flight = null; place(to); f.recs.forEach(stop); }, true);
    return dur;
  }

  /* ---------- what moves on a page ---------- */
  // Hidden from the first moment of the move, then brought in once the camera is close enough to watch it
  function late(node, hidden, shown, delay, dur, easing) {
    const total = delay + dur;
    if (delay < 140) return animate(node, [{ ...hidden }, { ...shown }], { duration: dur, delay, easing: easing || OUT });
    return animate(node, [
      { ...shown, opacity: 1, offset: 0 },
      { ...shown, opacity: 0, offset: Math.min(170, delay * 0.4) / total },
      { ...hidden, offset: delay / total, easing: easing || OUT },
      { ...shown, opacity: 1, offset: 1 },
    ], { duration: total, fill: 'none' });
  }
  const NONE = 'inset(0 0 0 0)';

  function assemble(p, delay) {
    const n = p.parts.length, step = Math.min(64, 1250 / Math.max(n, 1));
    p.parts.forEach((it, i) => {
      const d = delay + i * step, node = it.el;
      if (node.matches('.section-head')) {
        const h = node.querySelector('h1'), rule = node.querySelector('.rule'), eye = node.querySelector('.eyebrow');
        late(node, { opacity: 0 }, { opacity: 1 }, d, 300);
        if (eye) late(eye, { opacity: 0, translate: '0 8px' }, { opacity: 1, translate: '0 0' }, d + 60, 520);
        if (h) late(h, { opacity: 1, clipPath: 'inset(0 0 100% 0)', translate: '0 46%' }, { opacity: 1, clipPath: NONE, translate: '0 0' }, d + 120, 860);
        if (rule) late(rule, { opacity: 1, scale: '0 1' }, { opacity: 1, scale: '1 1' }, d + 420, 760);
        return;
      }
      late(node, { opacity: 0, translate: '0 30px', scale: 0.985 }, { opacity: 1, translate: '0 0', scale: 1 }, d, 680);
    });
    return delay + n * step + 700;
  }

  function countUp(node, delay) {
    if (node.children.length) return;
    const text = node.textContent, m = text.match(/^(\D*?)(\d[\d,]*\.?\d*)([\s\S]*)$/);
    if (!m || /\d/.test(m[3])) return;
    const val = parseFloat(m[2].replace(/,/g, ''));
    if (!val) return;                                                             // zeros are blanks that wait for the team
    if (/^\d{4}$/.test(m[2]) && val >= 1900 && val <= 2100 && !m[1].trim()) return; // a year is not a quantity
    const dec = (m[2].split('.')[1] || '').length, commas = m[2].includes(',');
    const show = (v) => { let s = v.toFixed(dec); if (commas) s = s.replace(/\B(?=(\d{3})+(?!\d))/g, ','); return m[1] + s + m[3]; };
    tween({ delay, dur: 1150, ease: outCubic, tick: (q) => { node.textContent = q >= 1 ? text : show(val * q); }, done: () => { node.textContent = text; } });
  }

  function chartIn(fig, delay) {
    const svg = fig.querySelector('svg.chart-svg');
    if (!svg) return;
    const type = ((window.CHARTS || {})[fig.dataset.chart] || {}).type;
    const rects = [...svg.querySelectorAll('rect')], texts = [...svg.querySelectorAll('text')];
    const grow = (r, origin, axis, d, dur = 820) => {
      r.style.transformBox = 'fill-box'; r.style.transformOrigin = origin;
      animate(r, [{ transform: `scale${axis}(0)` }, { transform: `scale${axis}(1)` }], { duration: dur, delay: d, easing: OUT });
    };
    const draw = (shape, d, dur) => {
      const len = shape.getTotalLength ? shape.getTotalLength() : 0;
      if (!len) return;
      animate(shape, [{ strokeDasharray: `${len} ${len}`, strokeDashoffset: len }, { strokeDasharray: `${len} ${len}`, strokeDashoffset: 0 }], { duration: dur, delay: d, easing: 'ease-in-out' });
    };
    let textAt = delay + 520;
    const bars = [...svg.querySelectorAll('path')];   // runtime.js draws a bar as a path with rounded ends (it used to be a rect on a track)
    if (type === 'bar') (bars.length ? bars : rects).forEach((r, i) => grow(r, '50% 100%', 'Y', delay + i * 70));
    else if (type === 'hbar' && bars.length) bars.forEach((r, i) => grow(r, '0 50%', 'X', delay + i * 85, 900));
    else if (type === 'hbar') rects.forEach((r, i) => { if (i % 2) grow(r, '0 50%', 'X', delay + (i >> 1) * 85, 900); });
    else if (type === 'stacked') { animate(svg, [{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: NONE }], { duration: 1150, delay, easing: OUT }); textAt = -1; }
    else if (type === 'donut') {
      const arcs = [...svg.querySelectorAll('path')], total = arcs.reduce((s, a) => s + a.getTotalLength(), 0) || 1;
      let d = delay;
      arcs.forEach((a) => { const dur = Math.max(120, (a.getTotalLength() / total) * 1100); draw(a, d, dur); d += dur; });
      rects.forEach((r, i) => animate(r, [{ opacity: 0 }, { opacity: 1 }], { duration: 300, delay: delay + 500 + i * 90 }));
    } else if (type === 'line') {
      svg.querySelectorAll('polyline').forEach((l) => draw(l, delay, 1200));
      [...svg.querySelectorAll('circle')].forEach((c, i, all) => {
        c.style.transformBox = 'fill-box'; c.style.transformOrigin = '50% 50%';
        animate(c, [{ transform: 'scale(0)' }, { transform: 'scale(1)' }], { duration: 360, delay: delay + 200 + (i % (all.length || 1)) * 90, easing: OUT });
      });
      textAt = delay + 700;
    }
    if (textAt >= 0) texts.forEach((t, i) => animate(t, [{ opacity: 0 }, { opacity: 1 }], { duration: 420, delay: textAt + Math.min(i * 22, 500) }));
  }

  // The close-up: what was a still figure on the page comes alive when the camera reaches it
  function enliven(items, delay) {
    items.forEach((it, i) => {
      const d = delay + Math.min(i * 55, 520), node = it.el;
      pick(node, '.value').forEach((v) => countUp(v, d));
      pick(node, 'figure.chart').forEach((f) => chartIn(f, d));
      pick(node, '.meter-fill').forEach((m) => animate(m, [{ scale: '0 1' }, { scale: '1 1' }], { duration: 1000, delay: d + 120, easing: OUT }));
      pick(node, 'table').forEach((t) => [...t.rows].forEach((row, r) => animate(row, [{ opacity: 0.16 }, { opacity: 1 }], { duration: 420, delay: d + 120 + r * 70, easing: 'ease-out' })));
      pick(node, '.timeline, .steps, .ladder, .chips, .checks, .punch, .stall').forEach((group) => {
        [...group.children].forEach((c, k) => animate(c, [{ scale: 1 }, { scale: 1.07, offset: 0.4 }, { scale: 1 }], { duration: 620, delay: d + 160 + k * 95, easing: 'ease-in-out', fill: 'none' }));
      });
      if (node.matches('.go, .medal')) animate(node, [{ scale: 1 }, { scale: 1.22, offset: 0.4 }, { scale: 1 }], { duration: 560, delay: d + 200, easing: 'ease-in-out', fill: 'none' });
    });
  }

  // A slow pan of each photo inside its own frame on the page in view (the frame stays put, so nothing spills)
  function drift(p) {
    p.el.querySelectorAll('img').forEach((img) => {
      const cs = getComputedStyle(img), m = cs.objectPosition.match(/^([\d.]+)% ([\d.]+)%$/);
      if (cs.objectFit !== 'cover' || !m) return;
      const to = (v) => clamp(parseFloat(v) + (parseFloat(v) > 50 ? -14 : 14), 0, 100);
      animate(img, [{ objectPosition: `${m[1]}% ${m[2]}%` }, { objectPosition: `${to(m[1])}% ${to(m[2])}%` }],
        { duration: 14000, iterations: Infinity, direction: 'alternate', easing: 'ease-in-out', fill: 'none' });
    });
  }

  /* ---------- moving through the show ---------- */
  function setTone(colour) {
    const c = colour || '#9C6C28';
    if (tints.tone === c) return;
    tints.tone = c;
    const [show, hide] = tints.flip ? [tints[0], tints[1]] : [tints[1], tints[0]];
    tints.flip = !tints.flip;
    show.style.background = `radial-gradient(120% 90% at 50% 38%, color-mix(in srgb, ${c} 34%, #1d1b18) 0%, color-mix(in srgb, ${c} 11%, #121110) 46%, #0b0a09 100%)`;
    fadeTo(show, 1, 1300); fadeTo(hide, 0, 1300);
  }
  function focusPage(p) {
    if (curPage && curPage !== p) { curPage.el.classList.remove('st-cur'); curPage.parts.forEach((it) => { faded.delete(it.el); it.el.style.opacity = ''; }); }
    curPage = p;
    pages.forEach((x) => fadeTo(x.el, !p || x === p ? 1 : 0.4, 700));
    labels.forEach((l) => fadeTo(l.node, p ? 0.5 : 1, 700));
    if (p) p.el.classList.add('st-cur');
    world.classList.toggle('st-pick', !p);
  }
  function light(p, items) { // items = the parts in view; the rest of the page steps back
    p.parts.forEach((it) => fadeTo(it.el, !items || items.includes(it) ? 1 : 0.16, 480));
  }
  function showCard(s, dur) {
    const t = (BOOK.outline || []).find((o) => o.section === s.sec);
    if (!t) return;
    card.innerHTML = `<b>${esc(s.sec)}</b><span>${esc(t.title)}</span>`;
    const o = { duration: dur * 0.86, fill: 'both', easing: 'ease-in-out', keep: true };
    animate(shade, [{ opacity: 0 }, { opacity: 0.62, offset: 0.22 }, { opacity: 0.62, offset: 0.64 }, { opacity: 0 }], o);
    animate(card, [{ opacity: 0, scale: 0.97 }, { opacity: 1, scale: 1, offset: 0.22 }, { opacity: 1, scale: 1.015, offset: 0.68 }, { opacity: 0, scale: 1.04 }], o);
  }
  function overlay(kind) {
    const who = (BOOK.participants || []).join('  ·  ');
    const meta = [BOOK.school, BOOK.date].filter(Boolean).join('  ·  ');
    titleBox.innerHTML = kind === 'open'
      ? `<div class="ey">${esc(BOOK.event || '')}</div><div class="rule"></div><h1>${esc(BOOK.business || '')}</h1>` +
        (BOOK.projectTitle ? `<div class="sub">${esc(BOOK.projectTitle)}</div>` : '') +
        `<div class="who">${esc(who)}${who && meta ? '<br>' : ''}${esc(meta)}</div><div class="go"><kbd>→</kbd> or <kbd>Space</kbd> to begin</div>`
      : `<div class="ey">${esc(BOOK.business || '')}</div><div class="rule"></div><h1>Thank you</h1>` +
        (BOOK.projectTitle ? `<div class="sub">${esc(BOOK.projectTitle)}</div>` : '') + `<div class="who">${esc(who)}</div>`;
    titleBox.style.opacity = 1;
    fadeTo(shade, 0.78, 900);
    [...titleBox.children].forEach((c, i) => {
      c.style.opacity = 1;
      animate(c, [{ opacity: 0, translate: '0 26px' }, { opacity: 1, translate: '0 0' }], { duration: 900, delay: 350 + i * 170, easing: OUT, scene: false });
    });
    animate(titleBox, [{ opacity: 0 }, { opacity: 1 }], { duration: 700, keep: true, scene: false });
    titleBox.dataset.on = '1';
  }
  function hideOverlay() {
    if (!titleBox.dataset.on) return;
    delete titleBox.dataset.on;
    titleBox.style.opacity = 0;
    fadeTo(shade, 0, 600);
    animate(titleBox, [{ opacity: 1 }, { opacity: 0 }], { duration: 450, keep: true, scene: false });
  }

  function label(s) {
    const t = (sec) => ((BOOK.outline || []).find((o) => o.section === sec) || {}).title || '';
    if (s.type === 'open' || s.type === 'close') return `<span>${esc(BOOK.business || '')}</span><small>${s.type === 'open' ? 'The whole book' : 'End'}</small>`;
    const body = s.p.body;
    return (s.sec ? `<b>${esc(s.sec)}</b><span>${esc(t(s.sec))}</span>` : `<span>${esc(s.p.name)}</span>`) +
      (body ? `<small>Page ${esc(s.p.num)}${s.type === 'band' ? ' · ' + (s.n + 1) + ' of ' + s.p.bands.length : ''}</small>` : '');
  }

  function go(i, o = {}) {
    i = clamp(i, 0, shots.length - 1);
    const s = shots[i], from = shots[at], first = o.first;
    const samePage = !first && mode === 'show' && !!from && !!from.p && from.p === s.p; // moving about one page: nothing is rebuilt
    clearScene();
    hideOverlay();
    mode = 'show'; spot = null; at = i;
    const p = s.p || null;
    focusPage(p);
    setTone(p ? s.tone : '');
    const opening = p && p.starts && s.type === 'page' && !samePage && !o.quiet;
    const dur = flyTo(viewOf(s), { min: opening ? 2100 : 0, duration: o.duration, ease: o.ease });
    if (opening && dur) showCard(s, dur);

    if (!p) overlay(s.type);
    else if (s.type === 'page') {
      light(p, null);
      if (!samePage) { const end = assemble(p, dur * (opening ? 0.7 : 0.46)); if (!p.bands.length) enliven(p.parts, end - 500); }
    } else {
      light(p, s.b.items);
      enliven(s.b.items, dur * 0.6);
    }
    if (p && !samePage) drift(p);
    where.innerHTML = label(s);
    fill.style.width = (i / (shots.length - 1)) * 100 + '%';
    try { history.replaceState(null, '', '#' + (p ? (p.body ? 'p' + p.num : p.i === 0 ? 'title' : 'contents') + (s.type === 'band' ? '.' + (s.n + 1) : '') : s.type === 'close' ? 'end' : '')); } catch {}
    arm(dur);
    return dur;
  }
  const next = () => (FILM ? filmNext() : mode !== 'show' || spot ? back() : at < shots.length - 1 ? go(at + 1) : (autoOn && Q.get('loop') ? go(0) : stopAuto()));
  const prev = () => (FILM ? filmPrev() : mode !== 'show' || spot ? back() : go(at - 1));
  const back = () => go(at, { quiet: true });
  function pageStep(dir) {
    if (FILM) return filmSlide(dir);
    const p = shots[at].p, i = p ? p.i + dir : dir > 0 ? 0 : pages.length - 1;
    if (!p && ((shots[at].type === 'open' && dir < 0) || (shots[at].type === 'close' && dir > 0))) return;
    if (i < 0) return go(0);
    if (i >= pages.length) return go(shots.length - 1);
    go(pages[i].shot);
  }
  function overview() {
    if (FILM) return filmGrid();
    if (mode === 'atlas') return back();
    clearScene(); hideOverlay();
    mode = 'atlas'; spot = null;
    focusPage(null);
    if (shots[at].p) shots[at].p.el.classList.add('st-cur');
    flyTo(atlas());
    where.innerHTML = `<span>${esc(BOOK.business || '')}</span><small>The whole book · pick a page</small>`;
  }
  function spotlight(it) {
    const p = shots[at].p;
    if (!p) return;
    clearScene();
    spot = it; mode = 'show';
    light(p, [it]);
    const v = fit(p.x + it.x - 26, p.y + it.y - 26, it.w + 52, it.h + 52, 0.8, 0.78);
    v.w = clamp(v.w, 300, viewOf({ type: 'page', p }).w);
    flyTo(v);
    enliven([it], 500);
  }

  /* ---------- auto play, timer, small tools ---------- */
  const dwell = () => (parseFloat(Q.get('dwell')) || 0) * 1000;
  function arm(dur) {
    if (FILM) return filmArm(dur);
    if (auto) { tweens.delete(auto); auto = null; }
    if (!autoOn) return;
    const s = shots[at], stay = dwell() || (s.type === 'band' ? 4200 : s.type === 'page' ? 2600 : 3600);
    auto = after((dur || 0) + stay, () => { auto = null; next(); }, true);
  }
  function stopAuto() { autoOn = false; if (auto) { tweens.delete(auto); auto = null; } mark('auto', false); }
  function toggleAuto() { autoOn = !autoOn; mark('auto', autoOn); say(autoOn ? 'Playing on its own. Press A to stop.' : 'Stopped'); if (autoOn) arm(0); else stopAuto(); }
  function drawTimer() {
    const ms = now() - timer.start, s = Math.floor(ms / 1000), txt = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` + (timer.limit ? ` / ${Math.round(timer.limit / 60000)}:00` : '');
    if (clockBox.textContent !== txt) clockBox.textContent = txt;
    clockBox.classList.toggle('warn', !!timer.limit && ms > timer.limit * 0.8 && ms <= timer.limit);
    clockBox.classList.toggle('over', !!timer.limit && ms > timer.limit);
  }
  function toggleTimer() { timer.on = !timer.on; timer.start = now(); clockBox.classList.toggle('on', timer.on); mark('timer', timer.on); if (timer.on) drawTimer(); }
  let toastT = 0;
  function say(text) { toast.textContent = text; toast.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => toast.classList.remove('on'), 1800); }
  const full = () => (D.fullscreenElement ? D.exitFullscreen() : root.requestFullscreen && root.requestFullscreen().catch(() => say('Full screen is not available here')));
  const mark = (name, on) => { const b = tools && tools.querySelector(`[data-do="${name}"]`); if (b) b.classList.toggle('on', !!on); };

  const ICON = {
    prev: '<path d="M15 5l-7 7 7 7"/>', next: '<path d="M9 5l7 7-7 7"/>',
    atlas: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.2"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.2"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.2"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.2"/>',
    auto: '<path d="M8 5.5v13l10-6.5z"/>', timer: '<circle cx="12" cy="13" r="7.5"/><path d="M12 9v4l2.5 2M9.5 3h5"/>',
    laser: '<circle cx="12" cy="12" r="2.6"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3"/>',
    full: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>', help: '<circle cx="12" cy="12" r="8.5"/><path d="M9.6 9.6a2.5 2.5 0 1 1 3.6 2.2c-.8.4-1.2 1-1.2 1.9M12 16.8v.2"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
  };
  const DO = { prev, next, atlas: overview, auto: toggleAuto, timer: toggleTimer, laser: () => { root.classList.toggle('st-pointing'); mark('laser', root.classList.contains('st-pointing')); },
    full, help: () => help.classList.toggle('on'), close: () => { if (window.opener) window.close(); location.href = './'; } };
  function buildTools() {
    const names = { prev: 'Back (←)', next: 'Next (→)', atlas: FILM ? 'All the slides (O)' : 'The whole book (O)', auto: 'Play on its own (A)', timer: 'Timer (T)', laser: 'Pointer (L)', full: 'Full screen (F)', help: 'Keys (?)', close: 'Leave' };
    tools = el('div', 'st-tools');
    Object.keys(names).forEach((k) => {
      if (k === 'close' && location.protocol === 'file:') return;
      const b = el('button', '', `<svg viewBox="0 0 24 24">${ICON[k]}</svg>`);
      b.dataset.do = k; b.title = names[k]; b.setAttribute('aria-label', names[k]);
      tools.appendChild(b);
    });
    tools.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { e.stopPropagation(); b.blur(); DO[b.dataset.do](); } });   // blur: Space must not press it again
    help = el('div', 'st-help', '<div><h2>Presenting</h2><dl>' + (FILM ? [
      ['→ Space', 'Next: the next part of the slide, then the next slide'], ['←', 'Back one step'], ['↓ ↑', 'Next or previous slide'],
      ['O', 'All the slides: click one to go there'], [`1…${slides.length} then Enter`, 'Go to that slide'], ['F', 'Full screen'], ['L', 'Pointer'],
      ['T', 'Timer'], ['A', 'Play on its own, like a film'], ['B', 'Black screen'], ['R', 'Play this step again'], ['Home End', 'First or last slide'],
    ] : [
      ['→ Space', 'Next step'], ['←', 'Back one step'], ['↓ ↑', 'Next or previous page'], ['Click', 'Close in on that part of the page. Click again to step back'],
      ['O', 'The whole book: click any page to go there'], ['1…20 then Enter', 'Go to that page'], ['F', 'Full screen'], ['L', 'Pointer'],
      ['T', 'Timer'], ['A', 'Play on its own'], ['B', 'Black screen'], ['R', 'Play this step again'], ['Home End', 'Start or end'],
    ]).map(([k, v]) => `<dt>${k.split(' ').map((x) => (x === 'then' ? 'then ' : `<kbd>${x}</kbd>`)).join('')}</dt><dd>${v}</dd>`).join('') + '</dl></div>');
    help.addEventListener('click', () => help.classList.remove('on'));
    D.body.append(tools, help);
  }

  /* ---------- input ---------- */
  function onKey(e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key;
    if (help.classList.contains('on')) { help.classList.remove('on'); if (k === 'Escape' || k === '?') return; }
    if (black.classList.contains('on') && k !== 'b' && k !== 'B' && k !== '.') { black.classList.remove('on'); return; }
    if (/^\d$/.test(k)) { typed = (typed + k).slice(FILM ? -3 : -2); say((FILM ? 'Slide ' : 'Page ') + typed + '  ·  Enter'); return; }
    if (k === 'Enter' && typed) {
      const n = parseInt(typed, 10); typed = '';
      if (FILM) { if (n >= 1 && n <= slides.length) filmJump(n - 1); else say('No such slide'); return; }
      const p = pages.find((x) => x.num === String(n));
      if (p) go(p.shot); else say('No such page');
      return;
    }
    typed = '';
    if (FILM) { if (filmKey(k)) e.preventDefault(); return; }
    const map = {
      ArrowRight: next, ' ': next, PageDown: next, Enter: next, ArrowLeft: prev, PageUp: prev, Backspace: prev,
      ArrowDown: () => pageStep(1), ArrowUp: () => pageStep(-1), Home: () => go(0), End: () => go(shots.length - 1),
      o: overview, O: overview, Escape: () => (spot || mode === 'atlas' ? back() : overview()),
      f: full, F: full, b: () => black.classList.toggle('on'), B: () => black.classList.toggle('on'), '.': () => black.classList.toggle('on'),
      t: toggleTimer, T: toggleTimer, l: DO.laser, L: DO.laser, a: toggleAuto, A: toggleAuto, '?': DO.help, h: DO.help, H: DO.help,
      r: () => go(at, { first: true }), R: () => go(at, { first: true }),
    };
    if (map[k]) { e.preventDefault(); map[k](); }
  }
  function onClick(e) {
    if (e.target.closest('.st-tools, .st-help')) return;
    if (FILM) return filmClick(e);
    const pg = e.target.closest('.page'), p = pg && pages.find((x) => x.el === pg);
    if (mode === 'atlas') return p ? go(p.shot) : back();
    const s = shots[at];
    if (!s.p) return p ? go(p.shot) : next();
    if (p && p !== s.p) return go(p.shot);
    if (spot) return back();
    if (p) { const it = p.parts.find((x) => x.el.contains(e.target)); if (it) return spotlight(it); }
    next();
  }
  let idleT = 0, touch = null;
  function wake() { root.classList.remove('st-idle'); clearTimeout(idleT); idleT = setTimeout(() => root.classList.add('st-idle'), 2600); }
  function listen() {
    addEventListener('keydown', onKey);
    stage.addEventListener('click', onClick);
    if (titleBox) titleBox.style.pointerEvents = 'none';
    addEventListener('mousemove', (e) => { wake(); laser.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`; });
    addEventListener('touchstart', (e) => { touch = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null; wake(); }, { passive: true });
    addEventListener('touchend', (e) => {
      if (!touch) return;
      const dx = e.changedTouches[0].clientX - touch.x, dy = e.changedTouches[0].clientY - touch.y; touch = null;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) (dx < 0 ? next : prev)();
      else if (Math.abs(dy) > 60) pageStep(dy < 0 ? 1 : -1);
    }, { passive: true });
    addEventListener('wheel', (e) => { e.preventDefault(); }, { passive: false });
    let rz = 0;
    addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => {
      vw = innerWidth; vh = innerHeight;
      if (FILM) return filmResize();
      if (flight) { flight.recs.forEach(stop); tweens.delete(flight.land); flight = null; }
      plan();
      place(mode === 'atlas' ? atlas() : viewOf(shots[at]));
      if (shots[at].type === 'band') light(shots[at].p, shots[at].b.items);
    }, 120); });
  }

  /* ---------- film mode: a tab of slides, played like a film ----------
     A built tab (<body data-tab>) has no book to fly over. One slide fills the screen: it arrives with a cut, builds
     beat by beat (one press each), and the camera never quite stands still. The beats and the cuts are read from the
     slide's own markup (the few classes are listed at the end of src/styles/tabs.css), so nothing is written here. */
  const F_HEAD = '.eyebrow, h1, h2, .section-head, .running-head';
  const F_DECOR = '[data-bleed], .backdrop, .shade, .dress, .page-footer, script, style, template';
  const F_BOX = '.grid-2, .grid-3, .grid-4, .stack, .row';
  const F_LIST = '.steps, .checks, .timeline, ul, ol';
  const F_KEYED = '.eyebrow, h1, h2, h3, img, figure.chart';
  const F_EASE = 'cubic-bezier(.65,0,.25,1)';
  const CAM0 = 1.012, CAM1 = 1.05, PUSH = 36000;   // the camera starts a touch inside the slide and creeps in for as long as it is up
  let screenBox, camBox, underBox, wipeBox, gridBox, gridPlan = null, camRec = null;
  let slides = [], si = 0, bi = 0, SW = 960, SH = 540, fitK = 1, busyUntil = 0, lastCut = '', gridOn = false, gridAt = 0;

  const fKids = (node) => [...node.children].filter((k) => !k.matches(F_DECOR));
  const fKey = (n) => {
    if (n.matches('img')) { const s = n.currentSrc || n.getAttribute('src') || ''; return s ? 'img|' + s.length + '|' + s.slice(-80) : ''; }
    if (n.matches('figure.chart')) return n.dataset.chart ? 'chart|' + n.dataset.chart : '';
    const t = n.textContent.replace(/\s+/g, ' ').trim();
    return t.length > 1 ? n.tagName + '|' + t : '';
  };
  const fForced = (s) => (s.el.className.match(/(?:^|\s)cut-(fade|push|zoom|wipe|morph|none)(?=\s|$)/) || [])[1] || '';

  /* The storyboard of one slide. Beat 0 is what arrives with the slide: its head (eyebrow and title; on a title card
     or a quote slide, everything) and anything marked with-slide. Then one beat for each part that follows; a short
     list (steps, checks, a timeline) gives one beat for each item. with-last joins the beat before; at-once makes one beat. */
  function storyboard(node) {
    let parts = fKids(node);
    if (parts.length === 1 && parts[0].matches(F_BOX)) parts = fKids(parts[0]);   // one wrapper around everything: its columns are the parts
    const head = (k) => k.matches(F_HEAD) || (k.matches(F_BOX) && k.children.length > 0 && [...k.children].every((c) => c.matches(F_HEAD)));
    const quote = parts.some((k) => k.matches('.quote, blockquote'));
    const whole = node.classList.contains('at-once') || quote || parts.some((k) => k.matches('h1'));
    const beats = [[]];
    let lead = true;
    for (const k of parts) {
      if (whole || k.classList.contains('with-slide') || (lead && head(k))) { beats[0].push(k); continue; }
      lead = false;
      if (k.classList.contains('with-last')) { beats.at(-1).push(k); continue; }
      const rails = k.matches(F_LIST) ? [...k.children].filter((c) => c.matches('.tl-rail')) : [];
      const items = k.matches(F_LIST) ? [...k.children].filter((c) => !c.matches('.tl-rail')) : [];
      if (items.length < 2 || items.length > 6) { beats.push([k]); continue; }
      items.forEach((it, n) => {
        if (!it.classList.contains('with-last')) beats.push([]);
        if (!n) beats.at(-1).push(...rails);   // the line of a timeline is drawn with its first step
        beats.at(-1).push(it);
      });
    }
    if (!beats[0].length && beats.length > 1) beats.shift();   // no head: the first part comes with the slide
    return { beats, quote, title: node.classList.contains('accent') || parts.some((k) => k.matches('h1')) };
  }

  // What two slides share: the same words in the same kind of element, the same picture, the same chart.
  // how = 'plan' (all of a, the arrival of b), 'go' (what is showing of a, the arrival of b), 'built' (what is showing of both)
  function fPairs(a, b, how) {
    const pool = new Map(), out = [], arrive = b.beats[0];
    a.el.querySelectorAll(F_KEYED).forEach((n) => {
      const k = fKey(n);
      if (!k || (how !== 'plan' && n.closest('.st-wait'))) return;
      if (!pool.has(k)) pool.set(k, []);
      pool.get(k).push(n);
    });
    b.el.querySelectorAll(F_KEYED).forEach((n) => {
      if (how === 'built' ? n.closest('.st-wait') : !arrive.some((p) => p === n || p.contains(n))) return;
      if (out.some((p) => p.te.contains(n))) return;
      const list = pool.get(fKey(n));
      if (list && list.length) out.push({ fe: list.shift(), te: n });
    });
    return out;
  }
  // A picture or a chart that is on both slides stays on screen through the cut, so on the second slide it arrives with the slide
  function fPromote(a, b) {
    const have = new Set([...a.el.querySelectorAll('img, figure.chart')].map(fKey).filter(Boolean));
    if (!have.size) return;
    for (let j = b.beats.length - 1; j >= 1; j--) {
      b.beats[j] = b.beats[j].filter((p) => {
        const n = p.matches('img, figure.chart') ? p : p.matches('figure') ? p.querySelector('img') : null;
        if (!n || !have.has(fKey(n))) return true;
        b.beats[0].push(p);
        return false;
      });
      if (!b.beats[j].length) b.beats.splice(j, 1);
    }
  }
  // The cut that brings slide b in after slide a: the slide's own cut-* class, or the one the film chooses
  function fCutFor(a, b) {
    const forced = fForced(b);
    if (forced) return forced;
    if (b.el.classList.contains('accent')) return 'wipe';      // a title card sweeps in, in its section's colour
    if (a.title && b.i === a.i + 1) return 'zoom';            // from a title card, through it, into its first slide
    if (b.quote) return 'fade';
    return fPairs(a, b, 'plan').length ? 'morph' : 'push';     // neighbours that share something: a match cut
  }
  function filmPlan(nodes, numbers) {
    slides = nodes.map((node, i) => {
      const cs = getComputedStyle(node);
      return { el: node, i, n: numbers.get(node), file: node.dataset.file || '', tone: cs.getPropertyValue('--accent').trim(), bg: cs.backgroundColor, live: [], cell: null, cut: 'open', ...storyboard(node) };
    });
    slides.forEach((b, i) => {
      const a = slides[i - 1];
      if (!a) return;
      const forced = fForced(b);
      if (forced === 'morph' || (!forced && !b.el.classList.contains('accent') && !a.title && !b.quote)) fPromote(a, b);
      b.cut = fCutFor(a, b);
    });
  }

  /* ---- how each kind of part comes in. Every one returns the moment (ms from now) it has arrived ---- */
  // Something to put back when an entrance ends. It also runs if the next press comes first (clearScene finishes it).
  const fDone = (ms, fn) => { let did = false; return tween({ delay: ms, dur: 1, tick: (q) => { if (q >= 1 && !did) { did = true; fn(); } } }); };
  const fFade = (node, d = 0, dur = 300) => animate(node, [{ opacity: 0 }, { opacity: 1 }], { duration: dur, delay: d, easing: 'ease-out', keep: true });
  function fRise(node, d, dy = 22, dur = 720) {
    animate(node, [{ opacity: 0, translate: `0 ${dy}px` }, { opacity: 1, translate: '0 0' }], { duration: dur, delay: d, easing: OUT });
    return d + dur;
  }
  const fEach = (list, d, gap, skip, fn = fEnter) => list.reduce((end, n, i) => Math.max(end, fn(n, d + i * gap, skip)), d);

  // A title or a quote cut into its lines, exactly as the browser wrapped it, so each line (or word) can move on its
  // own. Only while it moves: the slide gets its own markup back when the entrance ends, and the source is never touched.
  function fSplit(node, open) {
    const html = node.innerHTML, units = [], gap = new Map();
    let space = false;
    for (const n of [...node.childNodes]) {
      if (n.nodeType === 3) {
        const frag = D.createDocumentFragment();
        n.nodeValue.split(/(\s+)/).forEach((w) => {
          if (!w) return;
          if (!w.trim()) { frag.append(' '); space = true; return; }
          const s = el('span', 'st-w');
          s.textContent = w;
          gap.set(s, space); space = false; units.push(s); frag.append(s);
        });
        node.replaceChild(frag, n);
      } else if (n.nodeType === 1) {
        if (n.tagName === 'BR') { space = false; continue; }
        gap.set(n, space); space = false; units.push(n);
      }
    }
    const lines = [];
    let bottom = -Infinity;
    if (units.length && !units.some((u) => u.getClientRects().length > 1)) {
      units.forEach((u) => {
        const r = u.getBoundingClientRect();
        if (r.top > bottom - r.height * 0.5) { lines.push([]); bottom = r.bottom; }
        lines.at(-1).push(u);
        bottom = Math.max(bottom, r.bottom);
      });
    }
    if (!lines.length) { node.innerHTML = html; return null; }
    node.textContent = '';
    const inners = lines.map((line) => {
      const ln = el('span', 'st-ln' + (open ? ' st-open' : '')), li = el('span', 'st-li');
      line.forEach((u, i) => { if (i && gap.get(u)) li.append(' '); li.appendChild(u); });
      ln.appendChild(li); node.appendChild(ln);
      return li;
    });
    return { html, inners, words: units };
  }
  // The small label: its letters start spread out and settle into their spacing as it fades in
  function fEyebrowIn(node, d) {
    const text = node.textContent.trim(), cs = getComputedStyle(node), em = parseFloat(cs.fontSize) || 12;
    if (node.children.length || !text || text.length > 64 || node.offsetHeight > em * 2.4) return fRise(node, d, 10, 620);
    const html = node.innerHTML, chars = [...text], mid = /center/.test(cs.textAlign) ? (chars.length - 1) / 2 : 0;
    node.innerHTML = chars.map((c) => `<span class="st-ch">${esc(c)}</span>`).join('');
    node.classList.add('st-row');
    [...node.children].forEach((c, i) => animate(c, [{ opacity: 0, translate: `${((i - mid) * em * 0.2).toFixed(1)}px 0` }, { opacity: 1, translate: '0 0' }], { duration: 950, delay: d, easing: OUT }));
    fDone(d + 950, () => { node.innerHTML = html; node.classList.remove('st-row'); });
    return d + 700;
  }
  // A title: line by line, each rising out of a mask
  function fHeadIn(node, d) {
    const sp = fSplit(node);
    if (!sp) {
      animate(node, [{ opacity: 0, clipPath: 'inset(0 0 100% 0)', translate: '0 40%' }, { opacity: 1, clipPath: NONE, translate: '0 0' }], { duration: 860, delay: d, easing: OUT });
      return d + 860;
    }
    sp.inners.forEach((li, i) => animate(li, [{ opacity: 0, translate: '0 125%' }, { opacity: 1, offset: 0.28 }, { opacity: 1, translate: '0 0' }], { duration: 920, delay: d + i * 115, easing: OUT }));
    const end = d + (sp.inners.length - 1) * 115 + 920;
    fDone(end, () => { node.innerHTML = sp.html; });
    return end;
  }
  // A quote: word by word, in reading order
  function fQuoteIn(node, d) {
    const sp = fSplit(node, true);
    if (!sp) return fRise(node, d, 26, 900);
    const gap = Math.min(64, 1500 / sp.words.length);
    sp.words.forEach((w, i) => {
      w.classList.add('st-wd');
      animate(w, [{ opacity: 0, translate: '0 0.34em', filter: 'blur(5px)' }, { opacity: 1, translate: '0 0', filter: 'blur(0px)' }], { duration: 640, delay: d + i * gap, easing: OUT });
    });
    const end = d + (sp.words.length - 1) * gap + 640;
    fDone(end, () => { node.innerHTML = sp.html; });
    return end;
  }
  // A number with its label: the rule above it draws in, the number counts up, the label follows
  function fKpiIn(node, d) {
    animate(node, [{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: NONE }], { duration: 760, delay: d, easing: OUT });
    [...node.children].forEach((c, i) => animate(c, [{ opacity: 0, translate: '0 18px' }, { opacity: 1, translate: '0 0' }], { duration: 680, delay: d + 160 + i * 140, easing: OUT }));
    pick(node, '.value, .big').forEach((v) => countUp(v, d + 160));
    return d + 160 + 1150;
  }
  function fChartIn(fig, d) {
    animate(fig, [{ opacity: 0 }, { opacity: 1 }], { duration: 420, delay: d, easing: 'ease-out' });
    chartIn(fig, d + 180);
    return d + 180 + 1400;
  }
  // A photo: wiped open (afterwards it drifts for as long as the slide is up, see fDrift)
  function fPhotoIn(node, d) {
    const img = node.matches('img') ? null : node.querySelector('img'), cap = node.matches('img') ? null : node.querySelector('figcaption');
    animate(node, [{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: NONE }], { duration: 1100, delay: d, easing: F_EASE });
    if (img) animate(img, [{ scale: 1.08 }, { scale: 1 }], { duration: 1100, delay: d, easing: OUT });
    if (cap) animate(cap, [{ opacity: 0 }, { opacity: 1 }], { duration: 500, delay: d + 650 });
    return d + 1100;
  }
  function fTableIn(node, d) {
    const rows = [...node.rows], gap = Math.min(75, 900 / Math.max(rows.length, 1));
    animate(node, [{ opacity: 0 }, { opacity: 1 }], { duration: 300, delay: d });
    rows.forEach((r, i) => animate(r, [{ opacity: 0, translate: '0 10px' }, { opacity: 1, translate: '0 0' }], { duration: 520, delay: d + i * gap, easing: OUT }));
    return d + Math.max(0, rows.length - 1) * gap + 520;
  }
  // The loyalty card tips in with a little depth, then its dots land one by one
  function fCardIn(node, d) {
    animate(node, [{ opacity: 0, transform: 'perspective(1200px) translateY(38px) rotateX(15deg) rotateY(-11deg) scale(.94)' },
      { opacity: 1, transform: 'perspective(1200px) translateY(0px) rotateX(0deg) rotateY(0deg) scale(1)' }], { duration: 1050, delay: d, easing: OUT });
    const dots = [...node.querySelectorAll('.punch-dot')];
    dots.forEach((dot, i) => animate(dot, [{ opacity: 0, scale: 0.2 }, { opacity: 1, scale: 1.2, offset: 0.6 }, { opacity: 1, scale: 1 }], { duration: 440, delay: d + 640 + i * 75, easing: 'ease-out' }));
    return d + 640 + Math.max(0, dots.length - 1) * 75 + 440;
  }
  // A step, a check or a point on a timeline: its number or mark first, then its words
  function fStepIn(node, d) {
    const [first, ...rest] = [...node.children];
    if (!first || !rest.length) return fRise(node, d, 16, 600);
    animate(first, [{ opacity: 0, scale: 0.5 }, { opacity: 1, scale: 1 }], { duration: 480, delay: d, easing: OUT });
    rest.forEach((c, i) => animate(c, [{ opacity: 0, translate: '18px 0' }, { opacity: 1, translate: '0 0' }], { duration: 640, delay: d + 180 + i * 80, easing: OUT }));
    return d + 180 + (rest.length - 1) * 80 + 640;
  }
  function fEnter(node, d, skip) {
    if (skip && skip.size) {   // what glides over from the slide before is already there
      if (skip.has(node)) return d;
      if ([...skip].some((s) => node.contains(s))) return fEach([...node.children], d, 90, skip);
    }
    if (node.matches('.tl-rail')) { animate(node, [{ scale: '0 1' }, { scale: '1 1' }], { duration: 900, delay: d, easing: OUT }); return d + 300; }
    if (node.matches('.eyebrow')) return fEyebrowIn(node, d);
    if (node.matches('h1, h2')) return fHeadIn(node, d);
    if (node.matches('.quote, blockquote')) return fQuoteIn(node, d);
    if (node.matches('.kpis')) return fEach([...node.children], d, 170, skip);
    if (node.matches('.kpi, .stat')) return fKpiIn(node, d);
    if (node.matches('figure.chart')) return fChartIn(node, d);
    if (node.matches('img') || (node.matches('figure, .photo, .framed') && node.querySelector('img'))) return fPhotoIn(node, d);
    if (node.matches('table')) return fTableIn(node, d);
    if (node.matches('.loyalty')) return fCardIn(node, d);
    if (node.matches('.step, .check, .tl-step')) return fStepIn(node, d);
    if (node.matches(F_LIST)) return fEach([...node.children], d, 130, skip);
    if (node.matches(F_BOX)) return fEach(fKids(node), d, 170, skip);
    const end = fRise(node, d, node.matches('p, li, .lede, .by') ? 16 : 24, 720);   // anything else: a soft rise
    pick(node, '.value, .big').forEach((v) => countUp(v, d + 120));
    pick(node, 'figure.chart').forEach((f) => chartIn(f, d + 220));
    return end;
  }
  // One beat: its parts in order, each a moment after the one before (a title or a quote is given time to land first)
  function fPlay(nodes, d, skip) {
    if (REDUCED) { nodes.forEach((n) => fFade(n, d, 280)); return d + 280; }
    let t = d, end = d;
    nodes.forEach((n) => {
      const e = fEnter(n, t, skip);
      end = Math.max(end, e);
      t = n.matches('h1, h2, .quote, blockquote') ? Math.max(t + 180, e - 520) : t + 160;
    });
    return end;
  }
  const fShow = (s, upto) => s.beats.forEach((nodes, j) => nodes.forEach((n) => n.classList.toggle('st-wait', j > upto)));
  const fStill = (s) => { s.live.forEach(stop); s.live = []; };
  // Photos keep moving a little inside their frames for as long as their slide is up
  function fDrift(s) {
    fStill(s);
    s.el.querySelectorAll('img').forEach((img) => {
      const cs = getComputedStyle(img), m = cs.objectPosition.match(/^([\d.]+)% ([\d.]+)%$/);
      if (cs.objectFit !== 'cover' || !m) return;
      const to = (v) => clamp(parseFloat(v) + (parseFloat(v) > 50 ? -14 : 14), 0, 100);
      const rec = animate(img, [{ objectPosition: `${m[1]}% ${m[2]}%` }, { objectPosition: `${to(m[1])}% ${to(m[2])}%` }],
        { duration: 16000, iterations: Infinity, direction: 'alternate', easing: 'ease-in-out', fill: 'none', scene: false });
      if (rec) s.live.push(rec);
    });
  }

  /* ---- the camera: a very slow push-in while a slide is up, and a small move toward each new beat ---- */
  const camTf = (c) => `translate(${c.x.toFixed(2)}px, ${c.y.toFixed(2)}px) scale(${c.s.toFixed(5)})`;
  function camNow() {
    const m = getComputedStyle(camBox).transform.match(/matrix\(([^)]+)\)/);
    if (!m) return { s: 1, x: 0, y: 0 };
    const v = m[1].split(',').map(parseFloat);
    return { s: v[0], x: v[4], y: v[5] };
  }
  function camMove(mid, midDur, end) {   // from where it is now to `mid`, then on to `end` as slowly as the slide stays
    if (REDUCED) return;
    const from = camNow(), total = midDur + PUSH;
    if (camRec) stop(camRec);
    camBox.style.transform = camTf(from);
    camRec = animate(camBox, [{ transform: camTf(from), easing: 'cubic-bezier(.45,0,.2,1)' }, { transform: camTf(mid), offset: midDur / total, easing: 'cubic-bezier(.2,.4,.5,1)' }, { transform: camTf(end) }],
      { duration: total, fill: 'both', hold: true, scene: false });
  }
  function fNudge(nodes) {
    if (REDUCED || !nodes.length) return;
    const c = camNow(), o = slides[si].el.getBoundingClientRect(), k = o.width / SW || 1;
    let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
    nodes.forEach((n) => { const q = n.getBoundingClientRect(); l = Math.min(l, q.left); t = Math.min(t, q.top); r = Math.max(r, q.right); b = Math.max(b, q.bottom); });
    const s = clamp(c.s + 0.006, CAM0, CAM1), room = ((s - 1) / 2) * 0.8;
    const x = clamp((SW / 2 - ((l + r) / 2 - o.left) / k) * 0.035, -SW * room, SW * room);
    const y = clamp((SH / 2 - ((t + b) / 2 - o.top) / k) * 0.035, -SH * room, SH * room);
    camMove({ s, x, y }, 1500, { s: Math.min(s + 0.03, CAM1 + 0.012), x, y });
  }

  /* ---- the cuts. `a` leaves, `b` arrives; back = the same cut mirrored and quicker ---- */
  function fCut(kind, a, b, back) {
    const q = back ? 0.62 : 1, dirn = back ? -1 : 1, held = [], undo = [];
    const hold = (node, frames, o) => { const rec = animate(node, frames, { fill: 'both', hold: true, ...o }); if (rec) held.push(rec); };
    let dur = 0, at = 0, skip = null;
    b.el.classList.remove('st-off');
    b.el.style.zIndex = 2;
    if (a) a.el.style.zIndex = 1;
    const finish = () => {
      held.forEach(stop);
      undo.forEach((fn) => fn());
      if (a) { a.el.classList.add('st-off'); a.el.style.zIndex = ''; a.el.style.transformOrigin = ''; a.el.style.visibility = ''; fStill(a); }
      b.el.style.zIndex = ''; b.el.style.transformOrigin = '';
      wipeBox.style.display = ''; underBox.style.display = '';
    };
    if (!a) {                               // the film opens
      dur = REDUCED ? 320 : 900; at = REDUCED ? 0 : 380;
      animate(b.el, [{ opacity: 0 }, { opacity: 1 }], { duration: dur, easing: 'ease-out', keep: true });
    } else if (kind === 'fade') {           // a dissolve
      dur = REDUCED ? 320 : 820 * q; at = REDUCED ? 0 : dur * 0.7;
      animate(b.el, [{ opacity: 0 }, { opacity: 1 }], { duration: dur, easing: 'ease-in-out', keep: true });
    } else if (kind === 'push') {           // the old slide leaves, the new one enters from the reading direction; what is on them moves a little faster
      dur = 1080 * q; at = dur * 0.4;
      hold(a.el, [{ transform: 'translateX(0%)', opacity: 1 }, { transform: `translateX(${-30 * dirn}%)`, opacity: 0.3 }], { duration: dur, easing: F_EASE });
      fKids(a.el).forEach((k) => hold(k, [{ translate: '0 0' }, { translate: `${-110 * dirn}px 0` }], { duration: dur, easing: F_EASE }));
      animate(b.el, [{ transform: `translateX(${100 * dirn}%)` }, { transform: 'translateX(0%)' }], { duration: dur, easing: F_EASE });
      if (back) fKids(b.el).forEach((k) => animate(k, [{ translate: `${90 * dirn}px 0` }, { translate: '0 0' }], { duration: dur * 1.1, easing: OUT }));
    } else if (kind === 'zoom') {           // the camera goes through the old slide into the new one
      dur = 1150 * q; at = dur * 0.46;
      const front = back ? b : a, rear = back ? a : b;
      underBox.style.background = rear.bg; underBox.style.display = 'block';
      front.el.style.zIndex = 3;
      const o = front.el.getBoundingClientRect(), r = (front.el.querySelector('h1, h2') || front.el).getBoundingClientRect();
      front.el.style.transformOrigin = `${(((r.left + r.width / 2 - o.left) / o.width) * 100).toFixed(1)}% ${(((r.top + r.height / 2 - o.top) / o.height) * 100).toFixed(1)}%`;
      if (!back) {
        hold(a.el, [{ transform: 'scale(1)', opacity: 1 }, { opacity: 1, offset: 0.3 }, { transform: 'scale(3.4)', opacity: 0 }], { duration: dur * 0.8, easing: 'cubic-bezier(.5,0,.85,.35)' });
        animate(b.el, [{ transform: 'scale(.84)' }, { transform: 'scale(1)' }], { duration: dur, easing: OUT });
      } else {
        animate(b.el, [{ transform: 'scale(3.4)', opacity: 0 }, { opacity: 1, offset: 0.7 }, { transform: 'scale(1)', opacity: 1 }], { duration: dur, easing: OUT });
        hold(a.el, [{ transform: 'scale(1)' }, { transform: 'scale(.84)' }], { duration: dur, easing: 'ease-in' });
      }
    } else if (kind === 'wipe') {           // a panel in the new slide's own colour sweeps across with a slanted edge, the slide behind it
      dur = 1180 * q; at = dur * 0.5;
      const S = 16, B = 34, x = (v) => (back ? 100 - v : v), side = back ? 100 : 0;
      const poly = (top) => `polygon(${side}% 0%, ${x(top)}% 0%, ${x(top - S)}% 100%, ${side}% 100%)`;
      const band = (t, l) => `polygon(${x(t)}% 0%, ${x(l)}% 0%, ${x(l - S)}% 100%, ${x(t - S)}% 100%)`;
      wipeBox.style.background = b.el.classList.contains('accent') ? b.bg : (b.tone || '#9C6C28');
      wipeBox.style.display = 'block';
      animate(b.el, [{ clipPath: poly(-B) }, { clipPath: poly(100 + S + 2) }], { duration: dur, easing: F_EASE });
      hold(wipeBox, [{ clipPath: band(-B - 1, 0) }, { clipPath: band(100 + S + 1, 100 + S + B + 2) }], { duration: dur, easing: F_EASE });
    } else if (kind === 'morph') {          // a match cut: what both slides have glides from its old place to its new one
      const A = 340 * q, G = 860 * q;
      dur = A + G; at = A + G * 0.3;
      const prs = fPairs(a, b, back ? 'built' : 'go');
      skip = new Set(prs.map((p) => p.te));
      const fes = new Set(prs.map((p) => p.fe));
      a.el.style.zIndex = 3;
      const oa = a.el.getBoundingClientRect(), ob = b.el.getBoundingClientRect(), k = oa.width / SW || 1;
      const leave = (n) => {                // the rest of the old slide leaves
        if (fes.has(n) || n.classList.contains('st-wait')) return;
        if ([...fes].some((f) => n.contains(f))) { [...n.children].forEach(leave); return; }
        hold(n, [{ opacity: 1, translate: '0 0' }, { opacity: 0, translate: '0 -14px' }], { duration: A, easing: 'ease-in' });
      };
      fKids(a.el).forEach(leave);
      prs.forEach(({ fe, te }) => {
        const f = fe.getBoundingClientRect(), t = te.getBoundingClientRect();
        if (!t.width || !t.height) return;
        const words = !te.matches('img, figure'), fs = words ? parseFloat(getComputedStyle(fe).fontSize) / (parseFloat(getComputedStyle(te).fontSize) || 1) : 1;
        const sx = words ? fs : f.width / t.width, sy = words ? fs : f.height / t.height;
        const dx = ((f.left - oa.left) - (t.left - ob.left)) / k, dy = ((f.top - oa.top) - (t.top - ob.top)) / k;
        te.style.transformOrigin = '0 0';
        undo.push(() => { te.style.transformOrigin = ''; });
        animate(te, [{ transform: `translate(${dx.toFixed(2)}px, ${dy.toFixed(2)}px) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})` }, { transform: 'translate(0px, 0px) scale(1, 1)' }], { duration: G, delay: A, easing: F_EASE });
      });
      const bleed = ':scope > .backdrop, :scope > [data-bleed]';
      if (a.bg === b.bg && !a.el.querySelector(bleed) && !b.el.querySelector(bleed)) fDone(A, () => { a.el.style.visibility = 'hidden'; });   // same paper: the swap is not seen
      else hold(a.el, [{ opacity: 1 }, { opacity: 0 }], { duration: 300 * q, delay: A, easing: 'ease-out' });
      if (back) {                           // going back, the slide is already built: the rest of it simply comes up
        const come = (n) => {
          if (skip.has(n) || n.classList.contains('st-wait')) return;
          if ([...skip].some((s) => n.contains(s))) { [...n.children].forEach(come); return; }
          animate(n, [{ opacity: 0 }, { opacity: 1 }], { duration: 320, delay: A, easing: 'ease-out' });
        };
        fKids(b.el).forEach(come);
      }
    }
    lastCut = (a ? kind : 'open') + (back ? ' back' : '');
    if (dur) fDone(dur, finish); else finish();
    return { dur, at, skip };
  }

  /* ---- moving through the film ---- */
  // o.first = the film opens; o.built = arrive with every beat up to j showing (no build-up); o.cut = this cut; o.replay = play the beat again
  function filmGo(i, j, o = {}) {
    if (j && typeof j === 'object') { o = j; j = undefined; }
    i = clamp(i, 0, slides.length - 1);
    clearScene();
    if (gridOn) fGridClose();
    const from = o.first ? null : slides[si], to = slides[i], last = to.beats.length - 1;
    if (o.first) slides.forEach((s) => s.el.classList.add('st-off'));
    const back = !!from && i < si, built = o.built ?? back;
    let dur = 0;
    if (from === to) {
      j = clamp(j ?? bi, 0, last);
      const fresh = j > bi || !!o.replay;
      fShow(to, j);
      if (fresh) { dur = fPlay(to.beats[j], 0); if (j > bi) fNudge(to.beats[j]); }
    } else {
      j = clamp(j ?? (built ? last : 0), 0, last);
      fShow(to, j);
      const kind = o.cut || (REDUCED ? (fForced(back ? from : to) === 'none' ? 'none' : 'fade')
        : back ? (i === si - 1 ? from.cut : 'fade') : (i === si + 1 ? to.cut : from ? fCutFor(from, to) : 'open'));
      const c = fCut(kind, from, to, back);
      dur = built ? c.dur : Math.max(c.dur, fPlay(to.beats[0], c.at, c.skip));
      setTone(to.tone);
      camMove({ s: CAM0, x: 0, y: 0 }, Math.max(c.dur, 700), { s: CAM1, x: 0, y: 0 });
      fDrift(to);
    }
    si = i; bi = j;
    busyUntil = now() + dur + 40;
    fHud();
    filmArm(dur);
    return dur;
  }
  function fHud() {
    where.innerHTML = `<b>${si + 1}</b><span>/ ${slides.length}</span>` + (gridOn ? '<small>All the slides · pick one</small>' : '');
    let done = 0, all = 0;
    slides.forEach((s, k) => { all += s.beats.length; if (k < si) done += s.beats.length; });
    fill.style.width = (((done + bi + 1) / all) * 100).toFixed(2) + '%';
    try { history.replaceState(null, '', '#s' + slides[si].n + (bi ? '.' + (bi + 1) : '')); } catch {}
  }
  function filmNext() {
    if (gridOn) return fGridPick(gridAt);
    if (bi < slides[si].beats.length - 1) return filmGo(si, bi + 1);
    if (si < slides.length - 1) return filmGo(si + 1, 0);
    if (autoOn && Q.get('loop')) return filmGo(0, 0, { built: false, cut: 'fade' });
    stopAuto();   // the end: the last slide stays up
  }
  function filmPrev() {
    if (gridOn) return fGridMove(-1);
    if (bi > 0) return filmGo(si, bi - 1);       // one step back: shown at once, as it was
    if (si > 0) return filmGo(si - 1);           // the slide before, fully built
  }
  function filmSlide(dir) {
    if (gridOn) return fGridMove(dir * gridPlan.cols);
    if (dir > 0) return si < slides.length - 1 ? filmGo(si + 1, 0) : filmGo(si, slides[si].beats.length - 1);
    if (si > 0) return filmGo(si - 1);
  }
  const filmJump = (i) => (i === si ? null : filmGo(i, i > si ? 0 : undefined));   // forward: it builds; back: it is there
  function filmArm(dur) {
    if (auto) { tweens.delete(auto); auto = null; }
    if (!autoOn || gridOn) return;
    const nodes = slides[si].beats[bi];
    const words = nodes.reduce((n, p) => n + p.textContent.trim().split(/\s+/).filter(Boolean).length, 0);
    const look = nodes.some((p) => p.matches('figure, table, img') || p.querySelector('figure, table, img')) ? 1800 : 0;   // a chart or a photo takes a moment to read too
    const stay = dwell() || clamp(1300 + words * 290 + look, 2400, 12000);
    auto = after((dur || 0) + stay, () => { auto = null; next(); }, true);
  }

  /* ---- all the slides at once, to pick one ---- */
  function fGridPlan() {
    const n = slides.length, pad = Math.max(26, vw * 0.035), gap = Math.max(12, vw * 0.014);
    let best = null;
    for (let cols = 1; cols <= n; cols++) {
      const rows = Math.ceil(n / cols);
      const w = Math.min((vw - pad * 2 - gap * (cols - 1)) / cols, ((vh - pad * 2 - 34 - gap * (rows - 1)) / rows) * (SW / SH));
      if (!best || w > best.w) best = { cols, rows, w };
    }
    const w = Math.max(best.w, 20), h = (w * SH) / SW;
    const x0 = (vw - (best.cols * w + (best.cols - 1) * gap)) / 2, y0 = (vh - 20 - (best.rows * h + (best.rows - 1) * gap)) / 2;
    return { cols: best.cols, w, h, at: (i) => ({ x: x0 + (i % best.cols) * (w + gap), y: y0 + Math.floor(i / best.cols) * (h + gap) }) };
  }
  function fGridOpen(quiet) {
    clearScene();
    if (auto) { tweens.delete(auto); auto = null; }
    const frame = screenBox.getBoundingClientRect();
    gridOn = true; gridAt = si; gridPlan = fGridPlan();
    gridBox.textContent = '';
    slides.forEach((s, i) => {
      const p = gridPlan.at(i), cell = el('div', 'st-cell' + (i === si ? ' cur' : ''));
      cell.style.cssText = `left:${p.x.toFixed(1)}px;top:${p.y.toFixed(1)}px;width:${gridPlan.w.toFixed(1)}px;height:${gridPlan.h.toFixed(1)}px`;
      cell.dataset.i = i;
      s.el.style.transform = `scale(${(gridPlan.w / SW).toFixed(5)})`;
      cell.append(s.el, el('b', '', String(i + 1)));
      gridBox.appendChild(cell);
      s.cell = cell;
    });
    gridBox.classList.add('on');
    screenBox.style.visibility = 'hidden';
    mark('atlas', true);
    fHud();
    if (quiet) return;
    const cur = slides[si].cell, r = cur.getBoundingClientRect();   // the slide on screen draws back to its place among the others
    cur.classList.add('st-flip');
    fDone(620, () => cur.classList.remove('st-flip'));
    animate(cur, [{ transform: `translate(${(frame.left - r.left).toFixed(1)}px, ${(frame.top - r.top).toFixed(1)}px) scale(${(frame.width / r.width).toFixed(4)})` }, { transform: 'translate(0px, 0px) scale(1)' }], { duration: 620, easing: F_EASE });
    slides.forEach((s, i) => { if (i !== si) animate(s.cell, [{ opacity: 0, scale: 0.92 }, { opacity: 1, scale: 1 }], { duration: 420, delay: 140 + Math.min(i * 16, 400), easing: OUT }); });
    busyUntil = now() + 700;
  }
  function fGridClose() {
    if (!gridOn) return;
    gridOn = false;
    slides.forEach((s) => { s.el.style.transform = ''; camBox.insertBefore(s.el, wipeBox); s.cell = null; });
    gridBox.classList.remove('on');
    gridBox.textContent = '';
    screenBox.style.visibility = '';
    mark('atlas', false);
    fHud();
  }
  function fGridMove(d) {
    const i = clamp(gridAt + d, 0, slides.length - 1);
    slides[gridAt].cell.classList.remove('cur');
    gridAt = i;
    slides[i].cell.classList.add('cur');
  }
  function fGridPick(i) {
    const r = slides[i].cell.getBoundingClientRect();
    clearScene();
    fGridClose();
    if (i !== si) filmGo(i, undefined, { built: true, cut: 'none' });   // a slide picked from the grid is there in full
    else filmArm(0);
    const s = slides[i], o = s.el.getBoundingClientRect(), k = o.width / SW || 1;
    s.el.style.transformOrigin = '0 0';                                  // and it grows from where it was in the grid
    animate(s.el, [{ transform: `translate(${((r.left - o.left) / k).toFixed(1)}px, ${((r.top - o.top) / k).toFixed(1)}px) scale(${(r.width / o.width).toFixed(4)})` }, { transform: 'translate(0px, 0px) scale(1)' }], { duration: 560, easing: F_EASE });
    fDone(560, () => { s.el.style.transformOrigin = ''; });
    busyUntil = now() + 600;
  }
  const filmGrid = () => (gridOn ? (fGridClose(), filmArm(0)) : fGridOpen());

  /* ---- input, the screen, the start ---- */
  function filmKey(k) {
    const blackOut = () => black.classList.toggle('on');
    const map = gridOn ? {
      ArrowRight: () => fGridMove(1), ArrowLeft: () => fGridMove(-1), ArrowDown: () => fGridMove(gridPlan.cols), ArrowUp: () => fGridMove(-gridPlan.cols),
      Enter: () => fGridPick(gridAt), ' ': () => fGridPick(gridAt), Home: () => fGridMove(-slides.length), End: () => fGridMove(slides.length),
      o: filmGrid, O: filmGrid, Escape: filmGrid,
    } : {
      // PageDown and PageUp are what a presentation clicker sends, so they step like → and ←
      ArrowRight: next, ' ': next, Enter: next, PageDown: next, ArrowLeft: prev, Backspace: prev, PageUp: prev,
      ArrowDown: () => filmSlide(1), ArrowUp: () => filmSlide(-1),
      Home: () => filmGo(0, 0, { built: false }), End: () => filmGo(slides.length - 1, undefined, { built: true }),
      o: filmGrid, O: filmGrid, Escape: filmGrid, r: () => filmGo(si, bi, { replay: true }), R: () => filmGo(si, bi, { replay: true }),
    };
    Object.assign(map, { f: full, F: full, b: blackOut, B: blackOut, '.': blackOut, t: toggleTimer, T: toggleTimer, l: DO.laser, L: DO.laser,
      a: toggleAuto, A: toggleAuto, '?': DO.help, h: DO.help, H: DO.help });
    if (!map[k]) return false;
    map[k]();
    return true;
  }
  function filmClick(e) {
    if (!gridOn) return next();
    const cell = e.target.closest('.st-cell');
    return cell ? fGridPick(+cell.dataset.i) : filmGrid();
  }
  function filmFit() {
    fitK = Math.min(vw / SW, vh / SH);
    screenBox.style.transform = `translate(-50%, -50%) scale(${fitK.toFixed(5)})`;
  }
  function filmResize() {
    const open = gridOn;
    clearScene();
    if (open) fGridClose();
    filmFit();
    if (open) fGridOpen(true);
  }
  const filmSlides = () => slides.map((s) => ({ type: 'slide', page: String(s.n), file: s.file, beats: s.beats.length, cut: s.cut, title: s.title, quote: s.quote, section: '' }));
  const filmState = () => ({ film: true, at: si, slide: si + 1, slides: slides.length, beat: bi, beats: slides[si] ? slides[si].beats.length : 0, busy: now() < busyUntil,
    mode: gridOn ? 'grid' : 'show', grid: gridOn, cut: lastCut, zoom: fitK, camera: camBox ? camNow() : null, spot: false, flying: false,
    running: running.size, tweens: tweens.size, auto: autoOn });

  function filmStart() {
    const nodes = [...D.querySelectorAll('.page')];
    if (!nodes.length) { root.classList.add('st-on'); loader.textContent = 'This tab has no pages yet'; api.ready = true; return; }
    SW = nodes[0].offsetWidth || SW; SH = nodes[0].offsetHeight || SH;
    const numbers = new Map(nodes.map((n, i) => [n, i + 1]));   // #s7 counts the slides of the file, hidden ones included
    // ?hide=file,file leaves slides out of this showing (the editor passes the ones hidden there); the tab itself keeps them
    const hide = new Set((Q.get('hide') || '').split(',').map((f) => f.trim()).filter(Boolean));
    const out = (n) => { const f = n.dataset.file || ''; return !!f && (hide.has(f) || hide.has(f.split('/').pop())); };
    let keep = nodes.filter((n) => !out(n));
    if (!keep.length) keep = nodes;
    nodes.forEach((n) => { if (!keep.includes(n)) n.remove(); });
    filmPlan(keep, numbers);

    root.classList.add('st-on', 'st-film');
    stage = el('div', 'st-stage');
    tints = [el('div', 'st-tint'), el('div', 'st-tint')];
    tints.forEach((t) => { t.style.opacity = '0'; faded.set(t, 0); });
    screenBox = el('div', 'st-screen'); camBox = el('div', 'st-cam'); underBox = el('div', 'st-under'); wipeBox = el('div', 'st-wipe'); gridBox = el('div', 'st-grid');
    screenBox.style.width = SW + 'px'; screenBox.style.height = SH + 'px';
    camBox.appendChild(underBox);
    slides.forEach((s) => { s.el.classList.add('st-off'); camBox.appendChild(s.el); });
    camBox.appendChild(wipeBox);
    screenBox.appendChild(camBox);
    stage.append(tints[0], tints[1], screenBox, gridBox);
    D.body.appendChild(stage);
    hud = el('div', 'st-hud', '<div class="st-where"></div><div class="st-clock"></div><div class="st-bar"><i></i></div>');
    where = hud.querySelector('.st-where'); clockBox = hud.querySelector('.st-clock'); bar = hud.querySelector('.st-bar'); fill = bar.querySelector('i');
    toast = el('div', 'st-toast'); black = el('div', 'st-black'); laser = el('div', 'st-laser');
    D.body.append(hud, toast, black, laser);
    buildTools();
    filmFit();
    listen();
    wake();

    // open on the first slide, or on the one named in the address (#s7, #s7.2 = with its second beat showing)
    const m = decodeURIComponent(location.hash.slice(1)).match(/^s(\d+)(?:\.(\d+))?$/);
    let first = 0, beat = 0;
    if (m) {
      const k = slides.findIndex((s) => s.n >= +m[1]);
      first = k < 0 ? slides.length - 1 : k;
      if (slides[first].n === +m[1] && m[2]) beat = clamp(+m[2] - 1, 0, slides[first].beats.length - 1);
    }
    requestAnimationFrame(frame);
    filmGo(first, beat, { first: true });
    loader.classList.add('gone');
    setTimeout(() => loader.remove(), 800);
    if (Q.get('auto')) { autoOn = true; mark('auto', true); filmArm(1400); }
    if (Q.get('timer')) toggleTimer();
    api.ready = true;
  }

  /* ---------- start ---------- */
  async function start() {
    await new Promise((res) => { const w = () => (window.__bookReady ? res() : setTimeout(w, 30)); w(); });
    await Promise.race([
      Promise.all([...D.images].map((i) => (i.complete ? 0 : new Promise((r) => { i.addEventListener('load', r); i.addEventListener('error', r); })))),
      new Promise((r) => setTimeout(r, 4000)),
    ]);
    scrollTo(0, 0);
    if (FILM) return filmStart();
    build();
    listen();
    wake();

    // open on the whole book, drawing back slowly, or straight on the page named in the address (#p7, #p7.2, #contents)
    const want = decodeURIComponent(location.hash.slice(1)), m = want.match(/^p(\d+)(?:\.(\d+))?$/);
    let first = 0;
    if (m) { const p = pages.find((x) => x.num === m[1]); if (p) first = p.shot + clamp(parseInt(m[2] || '0', 10), 0, p.bands.length); }
    else if (want === 'title') first = pages[0].shot; else if (want === 'contents' && pages[1]) first = pages[1].shot; else if (want === 'end') first = shots.length - 1;
    const a = atlas();
    place(first ? viewOf(shots[first]) : { cx: a.cx, cy: a.cy, w: a.w * 0.72 });
    requestAnimationFrame(frame);
    go(first, first ? { first: true, duration: 1 } : { first: true, duration: 3200, ease: outCubic });
    loader.classList.add('gone');
    setTimeout(() => loader.remove(), 800);
    if (Q.get('auto')) { autoOn = true; mark('auto', true); arm(1400); }
    if (Q.get('timer')) toggleTimer();
    api.ready = true;
  }

  /* For tests and for filming a show frame by frame: capture.begin() freezes the clock, step(ms) moves it. */
  const api = window.__stage = {
    ready: false,
    film: FILM,
    get shots() { return FILM ? filmSlides() : shots.map((s) => ({ type: s.type, page: s.p ? s.p.num || s.p.name : '', part: s.n ?? null, section: s.sec || '' })); },
    get state() { if (FILM) return filmState(); const v = view(); return { at, mode, spot: !!spot, flying: !!flight, zoom: vw / v.w, view: v, running: running.size, tweens: tweens.size, auto: autoOn }; },
    go: (i, o, x) => (FILM ? filmGo(i, o, x) : go(i, o)), next, prev, overview, pageStep, toggleAuto,
    settle() { clearScene(); busyUntil = now(); },   // finish what is moving right now (a test can then look at the settled screen)
    capture: {
      begin() { clock.t = now(); clock.manual = true; running.forEach((r) => { try { r.a.pause(); r.a.currentTime = Math.max(0, clock.t - r.start); } catch {} }); },
      step(ms) { clock.t += ms; tick(clock.t); return clock.t; },
    },
  };
  start();
})();
