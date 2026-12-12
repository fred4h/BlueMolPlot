/* BluePlot — the workspace (BP.Workspace): a project's windows inside the main window, as in Origin and QtiPlot.
 * Windows overlap, move by their title bar, resize from any edge or corner, minimize to the bottom of the workspace,
 * maximize to fill it, and are arranged by Cascade and Tile. Closing a window hides it: it stays in the project and
 * opens again from the project explorer. Each window's place is kept in the project, so a saved project opens as it
 * was left: w.geom = { x, y, w, h, state: 'normal' | 'min' | 'max', open, z } in CSS pixels from the workspace's top
 * left corner. */
(function (BP) {
  'use strict';
  const { h, icon, clear } = BP.ui;
  const TITLE_H = 28, MIN_W = 220, MIN_H = 150, ICON_W = 214, STEP = 26, KEEP = 90;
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
    const g$ = id => { const w = cb.win(id); return w ? geomOf(w) : null; };

    /** A window's place, with a free spot in the cascade for a window that has none yet. */
    function geomOf(w) {
      const g = w.geom && typeof w.geom === 'object' ? w.geom : null;
      if (!g || !isFinite(g.x) || !isFinite(g.y) || !(g.w > 0) || !(g.h > 0)) {
        const [dw, dh] = SIZE[w.kind] || [560, 400], n = self.order.filter(id => id !== w.id).length % 8;
        w.geom = Object.assign({ state: 'normal', open: false }, g || {}, { x: 10 + n * STEP, y: 8 + n * STEP, w: dw, h: dh });
        fit(w.geom, true);
      }
      if (!['normal', 'min', 'max'].includes(w.geom.state)) w.geom.state = 'normal';
      return w.geom;
    }
    /** Keep a window reachable: inside the workspace, or at least its title bar. shrink: also fit its size. */
    function fit(g, shrink) {
      const ww = W(), hh = H();
      if (shrink) { g.w = Math.min(g.w, Math.max(MIN_W, ww - g.x - 6)); g.h = Math.min(g.h, Math.max(MIN_H, hh - g.y - 6)); }
      g.w = Math.max(MIN_W, Math.min(g.w, Math.max(MIN_W, ww)));
      g.h = Math.max(MIN_H, Math.min(g.h, Math.max(MIN_H, hh)));
      g.x = Math.max(-(g.w - KEEP), Math.min(g.x, ww - KEEP));
      g.y = Math.max(0, Math.min(g.y, hh - TITLE_H));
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
        const k = minimized().indexOf(id), per = Math.max(1, Math.floor(W() / ICON_W));
        s.left = (k % per) * ICON_W + 'px'; s.top = (H() - TITLE_H - 2 - Math.floor(k / per) * (TITLE_H + 2)) + 'px';
        s.width = (ICON_W - 4) + 'px'; s.height = TITLE_H + 'px';
      } else { s.left = g.x + 'px'; s.top = g.y + 'px'; s.width = g.w + 'px'; s.height = g.h + 'px'; }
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
    function drag(e, onMove) {
      if (e.button !== 0) return;
      e.preventDefault();
      const t = e.currentTarget, sx = e.clientX, sy = e.clientY;
      let moved = false;
      try { t.setPointerCapture(e.pointerId); } catch (err) { /* synthetic events */ }
      const mv = ev => { const dx = ev.clientX - sx, dy = ev.clientY - sy; if (!moved && Math.abs(dx) + Math.abs(dy) < 3) return; moved = true; onMove(dx, dy); };
      const up = () => { t.removeEventListener('pointermove', mv); t.removeEventListener('pointerup', up); t.removeEventListener('pointercancel', up); host.classList.remove('dragging'); if (moved) cb.changed(); };
      host.classList.add('dragging');
      t.addEventListener('pointermove', mv); t.addEventListener('pointerup', up); t.addEventListener('pointercancel', up);
    }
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
        if (dir.includes('e')) g.w = Math.max(MIN_W, Math.min(o.w + dx, W() - o.x));
        if (dir.includes('s')) g.h = Math.max(MIN_H, Math.min(o.h + dy, H() - o.y));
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
      placeMinimized();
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
      const ids = self.order.filter(id => self.isVisible(id)), ww = W(), hh = H() - (minimized().length ? TITLE_H + 4 : 0);
      const w = Math.max(MIN_W, Math.round(ww * 0.62)), hgt = Math.max(MIN_H, Math.round(hh * 0.66));
      ids.forEach((id, k) => { const g = g$(id), n = k % Math.max(1, Math.floor(Math.min(ww - w, hh - hgt) / STEP) + 1); Object.assign(g, { state: 'normal', x: 6 + n * STEP, y: 6 + n * STEP, w, h: hgt }); fit(g); place(id); });
      if (active) self.activate(active, 'frame');
      for (const id of ids) cb.shown(id);
      cb.changed();
    };
    /** Tile: the windows side by side, in a grid that fills the workspace. */
    self.tile = () => {
      const ids = self.order.filter(id => self.isVisible(id)).reverse(), n = ids.length;
      if (!n) return;
      const ww = W(), hh = H() - (minimized().length ? TITLE_H + 4 : 0);
      const cols = Math.ceil(Math.sqrt(n * ww / Math.max(1, hh) / 1.3)) || 1, c = Math.min(n, Math.max(1, cols)), rows = Math.ceil(n / c);
      ids.forEach((id, k) => {
        const r = Math.floor(k / c), q = k % c, inRow = r === rows - 1 ? n - r * c : c;
        const cw = ww / inRow, ch = hh / rows, g = g$(id);
        Object.assign(g, { state: 'normal', x: Math.round(q * cw), y: Math.round(r * ch), w: Math.round(cw), h: Math.round(ch) });
        place(id);
      });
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
      for (const id of self.order) { const g = g$(id); g.open = true; const fresh = attach(id); describe(id); place(id); if (fresh && g.state !== 'min') cb.shown(id); }
      restack();
      if (active && !self.order.includes(active)) active = null;
      for (const [k, f] of frames) f.el.classList.toggle('active', k === active);
    };
    self.describeAll = () => { for (const id of frames.keys()) describe(id); };
    self.reset = () => { for (const f of frames.values()) f.el.remove(); frames.clear(); self.order = []; active = null; };
    /** The workspace changed size: maximized and minimized windows follow; the others stay reachable. */
    function relayout() { for (const id of self.order) { const g = g$(id); if (g && g.state === 'normal') fit(g); place(id); } }
    if (typeof ResizeObserver !== 'undefined') { let lw = 0, lh = 0; new ResizeObserver(() => { if (W() !== lw || H() !== lh) { lw = W(); lh = H(); relayout(); } }).observe(host); }
    self.relayout = relayout;
    return self;
  }

  BP.Workspace = Workspace;
})(typeof window !== 'undefined' ? (window.BP = window.BP || {}) : (globalThis.BP = globalThis.BP || {}));
