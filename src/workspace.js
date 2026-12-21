/* BlueMolPlot — the workspace (BP.Workspace): a project's windows inside the main window, as in Origin and QtiPlot.
 * Windows overlap, move by their title bar, resize from any edge or corner, minimize to the bottom of the workspace,
 * maximize to fill it, and are arranged by Cascade and Tile. Closing a window hides it: it stays in the project and
 * opens again from the project explorer. Each window's place is kept in the project, so a saved project opens as it
 * was left: w.geom = { x, y, w, h, state: 'normal' | 'min' | 'max', open, z } in CSS pixels from the workspace's top
 * left corner. The workspace scrolls both ways, as far as its windows reach: a window dragged or resized past an edge
 * scrolls it, a window shown from the explorer is scrolled into view, and a drag on the empty background moves the
 * view. */
(function (BP) {
  'use strict';
  const { h, icon, clear } = BP.ui;
  const TITLE_H = 28, MIN_W = 220, MIN_H = 150, ICON_W = 214, STEP = 26, MAX_POS = 30000, MAX_SIZE = 10000, PAD = 40;
  const SIZE = { book: [660, 440], graph: [640, 540], matrix: [640, 450], note: [520, 380] };
  const DIRS = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];

  /** host: the workspace element. cb: { win(id), view(w), describe(w) → { icon, name, sub, tip }, activated(id, how),
   *  shown(id), hidden(id), menu(event, id), changed() }. */
  function Workspace(host, cb) {
    const self = { order: [] };   // the open windows, from the bottom to the top
    const frames = new Map();     // id → { el, body, nameEl, subEl, ic, maxB }
    let active = null;
    host.classList.add('mdi');
    const W = () => host.clientWidth || 900, H = () => host.clientHeight || 600;
    /** the workspace's size without scroll bars (what it is once the windows fit) */
    const FW = () => Math.max(W(), host.offsetWidth - 2 * host.clientLeft || 0), FH = () => Math.max(H(), host.offsetHeight - 2 * host.clientTop || 0);
    const g$ = id => { const w = cb.win(id); return w ? geomOf(w) : null; };
    // a point beyond the windows: the scrollable area reaches it
    const extent = h('div.mdi-extent');
    host.appendChild(extent);

    /** A window's place, with a free spot in the cascade for a window that has none yet. */
    function geomOf(w) {
      const g = w.geom && typeof w.geom === 'object' ? w.geom : null;
      if (!g || !isFinite(g.x) || !isFinite(g.y) || !(g.w > 0) || !(g.h > 0)) {
        const [dw, dh] = SIZE[w.kind] || [560, 400], n = self.order.filter(id => id !== w.id).length % 8;
        // in the part of the workspace in view
        w.geom = Object.assign({ state: 'normal', open: false }, g || {}, { x: host.scrollLeft + 10 + n * STEP, y: host.scrollTop + 8 + n * STEP, w: dw, h: dh });
        fit(w.geom, true);
      }
      if (!['normal', 'min', 'max'].includes(w.geom.state)) w.geom.state = 'normal';
      return w.geom;
    }
    /** Keep a window reachable: right of and below the workspace's corner (the workspace scrolls to the rest), with a
     *  sensible size. shrink: also fit its size to the part in view (new windows). */
    function fit(g, shrink) {
      if (shrink) { g.w = Math.min(g.w, Math.max(MIN_W, host.scrollLeft + W() - g.x - 6)); g.h = Math.min(g.h, Math.max(MIN_H, host.scrollTop + H() - g.y - 6)); }
      g.w = Math.max(MIN_W, Math.min(g.w, MAX_SIZE));
      g.h = Math.max(MIN_H, Math.min(g.h, MAX_SIZE));
      g.x = Math.max(0, Math.min(g.x, MAX_POS));
      g.y = Math.max(0, Math.min(g.y, MAX_POS));
    }
    /** The scrollable area: as far as the windows reach, and a little more to drag them into. A maximized window fills
     *  the view, without scroll bars. */
    function extentUpdate() {
      let r = 0, b = 0, max = false;
      for (const id of self.order) {
        const g = g$(id);
        if (!g) continue;
        if (g.state === 'max') max = true;
        else if (g.state === 'normal') { r = Math.max(r, g.x + g.w); b = Math.max(b, g.y + g.h); }
      }
      extent.style.left = Math.max(0, r + PAD - 1) + 'px';
      extent.style.top = Math.max(0, b + PAD - 1) + 'px';
      if (max !== host.classList.contains('maxed')) { host.classList.toggle('maxed', max); if (max) host.scrollTo(0, 0); }
    }
    /** Scroll so that a window's top left part is in view. */
    function reveal(id) {
      const g = g$(id);
      if (!g || g.state !== 'normal') return;
      const sl = host.scrollLeft, st = host.scrollTop, ww = W(), hh = H();
      let l = sl, t = st;
      if (g.x < sl || g.x + Math.min(g.w, ww - 20) > sl + ww) l = Math.max(0, g.x - 10);
      if (g.y < st || g.y + Math.min(g.h, hh - 20) > st + hh) t = Math.max(0, g.y - 8);
      if (l !== sl || t !== st) { host.scrollLeft = l; host.scrollTop = t; }
    }

    // ---------------------------------------------------------------- frames
    function frame(id) {
      let f = frames.get(id);
      if (f) return f;
      const btn = (cls, tip, ico, on) => h('button.wb.' + cls, { type: 'button', title: tip, onclick: e => { e.stopPropagation(); on(); } }, icon(ico));
      const nameEl = h('span.nm'), subEl = h('span.sub'), ic = h('span.wic');
      const maxB = btn('max', 'Maximize', 'i-win-max', () => self.toggleMax(id));
      const title = h('div.mdi-title', ic, nameEl, subEl, h('span.sp'),
        btn('min', 'Minimize', 'i-win-min', () => self.minimize(id)), maxB,
        btn('close', 'Hide the window (it stays in the project: open it again from the project explorer)', 'i-close', () => self.hide(id)));
      const body = h('div.mdi-body');
      const el = h('div.mdiwin', { dataId: id }, title, body, DIRS.map(d => h('div.rz.rz-' + d, { dataDir: d })));
      // any click in a window makes it the active one, before the click itself is handled
      el.addEventListener('pointerdown', e => self.activate(id, e.target.closest('.mdi-body') ? 'body' : 'frame'), true);
      title.addEventListener('pointerdown', e => startMove(e, id));
      title.addEventListener('dblclick', e => { if (!e.target.closest('button')) self.toggleMax(id); });
      title.addEventListener('contextmenu', e => { e.preventDefault(); cb.menu(e, id); });
      for (const r of el.querySelectorAll('.rz')) r.addEventListener('pointerdown', e => startResize(e, id, r.dataset.dir));
      f = { el, body, nameEl, subEl, ic, maxB };
      frames.set(id, f);
      host.appendChild(el);
      return f;
    }
    function describe(id) {
      const f = frames.get(id), w = cb.win(id);
      if (!f || !w) return;
      const d = cb.describe(w);
      f.nameEl.textContent = d.name;
      f.subEl.textContent = d.sub ? ' — ' + d.sub : '';
      f.el.querySelector('.mdi-title').title = d.tip || d.name;
      clear(f.ic); f.ic.appendChild(icon(d.icon));
    }
    /** Put a frame where its geometry says. */
    function place(id) {
      const f = frames.get(id), g = g$(id);
      if (!f || !g) return;
      const s = f.el.style;
      f.el.classList.toggle('min', g.state === 'min');
      f.el.classList.toggle('max', g.state === 'max');
      if (g.state === 'max') { s.left = '0px'; s.top = '0px'; s.width = '100%'; s.height = '100%'; }
      else if (g.state === 'min') {
        // along the bottom of the part in view
        const k = minimized().indexOf(id), per = Math.max(1, Math.floor(W() / ICON_W));
        s.left = (host.scrollLeft + (k % per) * ICON_W) + 'px'; s.top = (host.scrollTop + H() - TITLE_H - 2 - Math.floor(k / per) * (TITLE_H + 2)) + 'px';
        s.width = (ICON_W - 4) + 'px'; s.height = TITLE_H + 'px';
      } else { s.left = g.x + 'px'; s.top = g.y + 'px'; s.width = g.w + 'px'; s.height = g.h + 'px'; }
      extentUpdate();
      const mi = g.state === 'max';
      f.maxB.title = mi ? 'Restore' : 'Maximize';
      clear(f.maxB); f.maxB.appendChild(icon(mi ? 'i-win-restore' : 'i-win-max'));
    }
    const minimized = () => self.order.filter(id => { const g = g$(id); return g && g.state === 'min'; });
    function placeMinimized() { for (const id of minimized()) place(id); }
    function restack() {
      self.order.forEach((id, i) => { const f = frames.get(id), g = g$(id); if (f) f.el.style.zIndex = String(i + 1); if (g) g.z = i; });
    }
    function attach(id) {
      const w = cb.win(id), f = frame(id), v = cb.view(w);
      const fresh = f.body.firstChild !== v.el;
      if (fresh) { clear(f.body); f.body.appendChild(v.el); }
      return fresh;
    }
    const topNormal = except => { for (let i = self.order.length - 1; i >= 0; i--) { const id = self.order[i], g = g$(id); if (id !== except && g && g.state !== 'min') return id; } return null; };

    // ---------------------------------------------------------------- mouse: move and resize
    /** A drag from e: onMove(dx, dy) in workspace pixels (the scrolling during the drag included). Near or past an edge
     *  of the workspace, it scrolls, and what is dragged follows. */
    function drag(e, onMove) {
      if (e.button !== 0) return;
      e.preventDefault();
      const t = e.currentTarget, sx = e.clientX, sy = e.clientY, sl0 = host.scrollLeft, st0 = host.scrollTop;
      let moved = false, last = null, timer = null;
      try { t.setPointerCapture(e.pointerId); } catch (err) { /* synthetic events */ }
      const apply = () => {
        const dx = last.x - sx + host.scrollLeft - sl0, dy = last.y - sy + host.scrollTop - st0;
        if (!moved && Math.abs(dx) + Math.abs(dy) < 3) return;
        moved = true; onMove(dx, dy);
      };
      const edge = () => {
        const r = host.getBoundingClientRect(), M = 28, sp = d => Math.min(36, 4 + d / 2);
        let vx = 0, vy = 0;
        if (last.x > r.left + W() - M) vx = sp(last.x - (r.left + W() - M)); else if (last.x < r.left + M && host.scrollLeft > 0) vx = -sp(r.left + M - last.x);
        if (last.y > r.top + H() - M) vy = sp(last.y - (r.top + H() - M)); else if (last.y < r.top + M && host.scrollTop > 0) vy = -sp(r.top + M - last.y);
        if (!vx && !vy) return false;
        const l0 = host.scrollLeft, t0 = host.scrollTop;
        host.scrollLeft += vx; host.scrollTop += vy;
        if (host.scrollLeft === l0 && host.scrollTop === t0 && vx <= 0 && vy <= 0) return false;
        apply();
        return true;
      };
      const tick = () => { timer = null; if (last && moved && edge()) timer = setTimeout(tick, 30); };
      const mv = ev => { last = { x: ev.clientX, y: ev.clientY }; apply(); if (moved && !timer) tick(); };
      const up = () => { clearTimeout(timer); timer = null; last = null; t.removeEventListener('pointermove', mv); t.removeEventListener('pointerup', up); t.removeEventListener('pointercancel', up); host.classList.remove('dragging'); if (moved) cb.changed(); };
      host.classList.add('dragging');
      t.addEventListener('pointermove', mv); t.addEventListener('pointerup', up); t.addEventListener('pointercancel', up);
    }
    // a drag on the empty background (or with the middle button) moves the view
    host.addEventListener('pointerdown', e => {
      if ((e.target !== host && e.target !== extent) || (e.button !== 0 && e.button !== 1)) return;
      const r = host.getBoundingClientRect();
      if (e.clientX - r.left - host.clientLeft >= W() || e.clientY - r.top - host.clientTop >= H()) return;   // on a scroll bar
      if (host.scrollWidth <= W() && host.scrollHeight <= H()) return;
      e.preventDefault();
      const sx = e.clientX, sy = e.clientY, l0 = host.scrollLeft, t0 = host.scrollTop;
      try { host.setPointerCapture(e.pointerId); } catch (err) { /* synthetic events */ }
      host.classList.add('panning');
      const mv = ev => { host.scrollLeft = l0 - (ev.clientX - sx); host.scrollTop = t0 - (ev.clientY - sy); };
      const up = () => { host.removeEventListener('pointermove', mv); host.removeEventListener('pointerup', up); host.removeEventListener('pointercancel', up); host.classList.remove('panning'); };
      host.addEventListener('pointermove', mv); host.addEventListener('pointerup', up); host.addEventListener('pointercancel', up);
    });
    host.addEventListener('scroll', () => { if (minimized().length) placeMinimized(); }, { passive: true });
    function startMove(e, id) {
      if (e.target.closest('button')) return;
      const g = g$(id);
      if (!g || g.state === 'max') return;
      if (g.state === 'min') { if (e.button === 0) { e.preventDefault(); self.restore(id); } return; }
      const ox = g.x, oy = g.y;
      drag(e, (dx, dy) => { g.x = ox + dx; g.y = oy + dy; fit(g); place(id); });
    }
    function startResize(e, id, dir) {
      const g = g$(id);
      if (!g || g.state !== 'normal') return;
      e.stopPropagation();
      const o = { x: g.x, y: g.y, w: g.w, h: g.h };
      drag(e, (dx, dy) => {
        if (dir.includes('e')) g.w = Math.max(MIN_W, Math.min(o.w + dx, MAX_SIZE));
        if (dir.includes('s')) g.h = Math.max(MIN_H, Math.min(o.h + dy, MAX_SIZE));
        if (dir.includes('w')) { const nw = Math.max(MIN_W, o.w - Math.max(dx, -o.x)); g.x = o.x + o.w - nw; g.w = nw; }
        if (dir.includes('n')) { const nh = Math.max(MIN_H, o.h - Math.max(dy, -o.y)); g.y = o.y + o.h - nh; g.h = nh; }
        place(id);
      });
    }

    // ---------------------------------------------------------------- the public side
    self.isOpen = id => self.order.includes(id);
    self.isVisible = id => { const g = g$(id); return self.order.includes(id) && !!g && g.state !== 'min'; };
    self.active = () => active;
    self.frameOf = id => (frames.get(id) || {}).el || null;
    self.stateOf = id => { const g = g$(id); return g ? g.state : null; };
    /** Show a window: open it if hidden, restore it if minimized, bring it to the front and make it active. */
    self.open = (id, how) => {
      const w = cb.win(id);
      if (!w) return;
      const g = geomOf(w), wasOpen = self.order.includes(id);
      if (!wasOpen) { self.order.push(id); g.open = true; fit(g); }
      if (g.state === 'min' && how !== 'load') g.state = 'normal';   // showing a window restores it; opening a project keeps it as saved
      attach(id);
      describe(id);
      place(id); placeMinimized();
      if (how !== 'load') reveal(id);
      self.activate(id, how || 'open');
      cb.shown(id);   // (an open window is drawn again: what it shows may have changed while it was behind others)
      if (!wasOpen) cb.changed();
    };
    /** Bring a window to the front and make it the active one. A maximized workspace stays maximized. */
    self.activate = (id, how) => {
      if (!frames.has(id)) return;
      const top = self.order[self.order.length - 1];
      if (active === id && top === id) { if (how !== 'body') cb.activated(id, how, true); return; }
      const prev = active, g = g$(id);
      if (prev && prev !== id && how !== 'load') {
        const pg = g$(prev);
        if (pg && pg.state === 'max' && g && g.state !== 'min') { pg.state = 'normal'; g.state = 'max'; place(prev); place(id); if (self.isVisible(id)) cb.shown(id); }
      }
      const i = self.order.indexOf(id);
      if (i >= 0) { self.order.splice(i, 1); self.order.push(id); }
      restack();
      active = id;
      for (const [k, f] of frames) f.el.classList.toggle('active', k === id);
      cb.activated(id, how, false);
    };
    /** Hide a window: it leaves the workspace and stays in the project. */
    self.hide = id => {
      const f = frames.get(id);
      if (f) { f.el.remove(); frames.delete(id); }
      const i = self.order.indexOf(id);
      if (i >= 0) self.order.splice(i, 1);
      const g = g$(id);
      if (g) { g.open = false; if (g.state === 'min') g.state = 'normal'; }
      placeMinimized(); extentUpdate();
      if (active === id) { active = null; const next = topNormal() || self.order[self.order.length - 1]; if (next) self.activate(next, 'frame'); else cb.activated(null); }
      cb.hidden(id);
      cb.changed();
    };
    self.minimize = id => {
      const g = g$(id);
      if (!g || !frames.has(id)) return;
      g.state = 'min';
      place(id); placeMinimized();
      if (active === id) { const next = topNormal(id); if (next) self.activate(next, 'frame'); else { for (const f of frames.values()) f.el.classList.remove('active'); active = null; cb.activated(null); } }
      cb.changed();
    };
    self.restore = id => {
      const g = g$(id);
      if (!g) return;
      const wasMin = g.state === 'min';
      g.state = 'normal'; fit(g);
      place(id); placeMinimized();
      reveal(id);
      self.activate(id, 'frame');
      if (wasMin) cb.shown(id);
      cb.changed();
    };
    self.maximize = id => {
      const g = g$(id);
      if (!g) return;
      const wasMin = g.state === 'min';
      for (const o of self.order) { const og = g$(o); if (o !== id && og && og.state === 'max') { og.state = 'normal'; place(o); } }
      g.state = 'max';
      place(id); placeMinimized();
      self.activate(id, 'frame');
      if (wasMin) cb.shown(id);
      cb.changed();
    };
    self.toggleMax = id => { const g = g$(id); if (g && g.state === 'max') self.restore(id); else self.maximize(id); };
    /** Cascade: the windows overlap from the top left corner, each a step lower and to the right. */
    self.cascade = () => {
      host.scrollTo(0, 0);
      const ids = self.order.filter(id => self.isVisible(id)), ww = FW(), hh = FH() - (minimized().length ? TITLE_H + 4 : 0);
      const w = Math.max(MIN_W, Math.round(ww * 0.62)), hgt = Math.max(MIN_H, Math.round(hh * 0.66));
      ids.forEach((id, k) => { const g = g$(id), n = k % Math.max(1, Math.floor(Math.min(ww - w, hh - hgt) / STEP) + 1); Object.assign(g, { state: 'normal', x: 6 + n * STEP, y: 6 + n * STEP, w, h: hgt }); fit(g); place(id); });
      placeMinimized();
      if (active) self.activate(active, 'frame');
      for (const id of ids) cb.shown(id);
      cb.changed();
    };
    /** Tile: the windows side by side, in a grid that fills the workspace. */
    self.tile = () => {
      const ids = self.order.filter(id => self.isVisible(id)).reverse(), n = ids.length;
      if (!n) return;
      host.scrollTo(0, 0);
      const ww = FW(), hh = FH() - (minimized().length ? TITLE_H + 4 : 0);
      const cols = Math.ceil(Math.sqrt(n * ww / Math.max(1, hh) / 1.3)) || 1, c = Math.min(n, Math.max(1, cols)), rows = Math.ceil(n / c);
      ids.forEach((id, k) => {
        const r = Math.floor(k / c), q = k % c, inRow = r === rows - 1 ? n - r * c : c;
        const cw = ww / inRow, ch = hh / rows, g = g$(id);
        Object.assign(g, { state: 'normal', x: Math.round(q * cw), y: Math.round(r * ch), w: Math.round(cw), h: Math.round(ch) });
        place(id);
      });
      placeMinimized();
      for (const id of ids) cb.shown(id);
      cb.changed();
    };
    self.arrangeIcons = () => placeMinimized();
    self.minimizeAll = () => { for (const id of self.order.slice()) { const g = g$(id); if (g) { g.state = 'min'; place(id); } } placeMinimized(); active = null; for (const f of frames.values()) f.el.classList.remove('active'); cb.activated(null); cb.changed(); };
    self.hideAll = () => { for (const id of self.order.slice()) self.hide(id); };
    /** The next (dir 1) or previous (dir -1) window, as Ctrl+Tab goes through them. */
    self.next = dir => {
      if (!self.order.length) return;
      const ids = self.order.slice().sort((a, b) => (cb.win(a) || {}).name > (cb.win(b) || {}).name ? 1 : -1);
      const i = ids.indexOf(active);
      self.open(ids[((i < 0 ? 0 : i + (dir < 0 ? -1 : 1)) + ids.length) % ids.length], 'frame');
    };
    /** After the project changed under the windows (undo, a new project): drop frames of windows that are gone or
     *  closed, and put each open window's view back in its frame. order: the windows to show, bottom to top. */
    self.sync = order => {
      if (order) self.order = order.filter(id => cb.win(id));
      self.order = self.order.filter(id => cb.win(id));
      for (const id of [...frames.keys()]) if (!self.order.includes(id)) { frames.get(id).el.remove(); frames.delete(id); }
      extentUpdate();
      for (const id of self.order) { const g = g$(id); g.open = true; const fresh = attach(id); describe(id); place(id); if (fresh && g.state !== 'min') cb.shown(id); }
      restack();
      if (active && !self.order.includes(active)) active = null;
      for (const [k, f] of frames) f.el.classList.toggle('active', k === active);
    };
    self.describeAll = () => { for (const id of frames.keys()) describe(id); };
    self.reset = () => { for (const f of frames.values()) f.el.remove(); frames.clear(); self.order = []; active = null; extentUpdate(); host.scrollTo(0, 0); };
    /** The workspace changed size: maximized and minimized windows follow; the others stay where they are (the
     *  workspace scrolls to them). */
    function relayout() { for (const id of self.order) { const g = g$(id); if (g && g.state === 'normal') fit(g); place(id); } extentUpdate(); }
    if (typeof ResizeObserver !== 'undefined') { let lw = 0, lh = 0; new ResizeObserver(() => { if (W() !== lw || H() !== lh) { lw = W(); lh = H(); relayout(); } }).observe(host); }
    self.relayout = relayout;
    self.reveal = reveal;
    return self;
  }

  BP.Workspace = Workspace;
})(typeof window !== 'undefined' ? (window.BP = window.BP || {}) : (globalThis.BP = globalThis.BP || {}));
