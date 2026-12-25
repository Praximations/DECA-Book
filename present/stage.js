/* Stage: Present mode for the book. A camera flies over the real pages, so the presentation always shows
   what the book says (nothing is written twice, and no fact is added here).

   It is added to the built book (after runtime.js) by the editor's /present address and by `npm run present`.
   The storyboard is worked out from each page's own layout:
     the whole book  ->  per page: the whole page (its parts rise into place), then two or three close-ups
     across the page, top to bottom (numbers count up, charts draw, meters fill)  ->  the whole book again.
   Everything moves on one clock, so a show can also be stepped frame by frame (window.__stage.capture). */
(function () {
  'use strict';
  const D = document, root = D.documentElement;
  if (window.__stage) return;
  const Q = new URLSearchParams(location.search);
  const BOOK = window.BOOK || {};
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
    if (type === 'bar') rects.forEach((r, i) => grow(r, '50% 100%', 'Y', delay + i * 70));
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
  const next = () => (mode !== 'show' || spot ? back() : at < shots.length - 1 ? go(at + 1) : (autoOn && Q.get('loop') ? go(0) : stopAuto()));
  const prev = () => (mode !== 'show' || spot ? back() : go(at - 1));
  const back = () => go(at, { quiet: true });
  function pageStep(dir) {
    const p = shots[at].p, i = p ? p.i + dir : dir > 0 ? 0 : pages.length - 1;
    if (!p && ((shots[at].type === 'open' && dir < 0) || (shots[at].type === 'close' && dir > 0))) return;
    if (i < 0) return go(0);
    if (i >= pages.length) return go(shots.length - 1);
    go(pages[i].shot);
  }
  function overview() {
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
    const names = { prev: 'Back (←)', next: 'Next (→)', atlas: 'The whole book (O)', auto: 'Play on its own (A)', timer: 'Timer (T)', laser: 'Pointer (L)', full: 'Full screen (F)', help: 'Keys (?)', close: 'Leave' };
    tools = el('div', 'st-tools');
    Object.keys(names).forEach((k) => {
      if (k === 'close' && location.protocol === 'file:') return;
      const b = el('button', '', `<svg viewBox="0 0 24 24">${ICON[k]}</svg>`);
      b.dataset.do = k; b.title = names[k]; b.setAttribute('aria-label', names[k]);
      tools.appendChild(b);
    });
    tools.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { e.stopPropagation(); DO[b.dataset.do](); } });
    help = el('div', 'st-help', '<div><h2>Presenting</h2><dl>' + [
      ['→ Space', 'Next step'], ['←', 'Back one step'], ['↓ ↑', 'Next or previous page'], ['Click', 'Close in on that part of the page. Click again to step back'],
      ['O', 'The whole book: click any page to go there'], ['1…20 then Enter', 'Go to that page'], ['F', 'Full screen'], ['L', 'Pointer'],
      ['T', 'Timer'], ['A', 'Play on its own'], ['B', 'Black screen'], ['R', 'Play this step again'], ['Home End', 'Start or end'],
    ].map(([k, v]) => `<dt>${k.split(' ').map((x) => (x === 'then' ? 'then ' : `<kbd>${x}</kbd>`)).join('')}</dt><dd>${v}</dd>`).join('') + '</dl></div>');
    help.addEventListener('click', () => help.classList.remove('on'));
    D.body.append(tools, help);
  }

  /* ---------- input ---------- */
  function onKey(e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key;
    if (help.classList.contains('on')) { help.classList.remove('on'); if (k === 'Escape' || k === '?') return; }
    if (black.classList.contains('on') && k !== 'b' && k !== 'B' && k !== '.') { black.classList.remove('on'); return; }
    if (/^\d$/.test(k)) { typed = (typed + k).slice(-2); say('Page ' + typed + '  ·  Enter'); return; }
    if (k === 'Enter' && typed) { const p = pages.find((x) => x.num === String(parseInt(typed, 10))); typed = ''; if (p) go(p.shot); else say('No such page'); return; }
    typed = '';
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
    titleBox.style.pointerEvents = 'none';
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
      if (flight) { flight.recs.forEach(stop); tweens.delete(flight.land); flight = null; }
      plan();
      place(mode === 'atlas' ? atlas() : viewOf(shots[at]));
      if (shots[at].type === 'band') light(shots[at].p, shots[at].b.items);
    }, 120); });
  }

  /* ---------- start ---------- */
  async function start() {
    await new Promise((res) => { const w = () => (window.__bookReady ? res() : setTimeout(w, 30)); w(); });
    await Promise.race([
      Promise.all([...D.images].map((i) => (i.complete ? 0 : new Promise((r) => { i.addEventListener('load', r); i.addEventListener('error', r); })))),
      new Promise((r) => setTimeout(r, 4000)),
    ]);
    scrollTo(0, 0);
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
    get shots() { return shots.map((s) => ({ type: s.type, page: s.p ? s.p.num || s.p.name : '', part: s.n ?? null, section: s.sec || '' })); },
    get state() { const v = view(); return { at, mode, spot: !!spot, flying: !!flight, zoom: vw / v.w, view: v, running: running.size, tweens: tweens.size, auto: autoOn }; },
    go: (i, o) => go(i, o), next, prev, overview, pageStep, toggleAuto,
    capture: {
      begin() { clock.t = now(); clock.manual = true; running.forEach((r) => { try { r.a.pause(); r.a.currentTime = Math.max(0, clock.t - r.start); } catch {} }); },
      step(ms) { clock.t += ms; tick(clock.t); return clock.t; },
    },
  };
  start();
})();
