/* BlueMolPlot — the graph window (BP.GraphView): the page drawn on a canvas at any zoom, with tools to select and
 * move things (legend, annotations), zoom and pan axes, read data values, add text, arrows, lines and shapes,
 * rotate 3D layers, and a context menu for every part of the graph. */
(function (BP) {
  'use strict';
  const { h, icon, clear } = BP.ui, G = BP.graph, U = BP.util;
  const TOOLS = [['pointer', 'i-pointer', 'Select and move (V)'], ['zoom', 'i-zoomrect', 'Zoom: drag a rectangle on a layer (Z)'], ['pan', 'i-pan', 'Pan the axes, or rotate a 3D layer (H)'], ['reader', 'i-reader', 'Data reader: values under the mouse (R)'],
    ['text', 'i-text', 'Add text (T)'], ['arrow', 'i-arrow', 'Draw an arrow (A)'], ['line', 'i-line', 'Draw a line (L)'], ['rect', 'i-rect', 'Draw a rectangle'], ['ellipse', 'i-ellipse', 'Draw an ellipse']];

  function GraphView(app, g) {
    const self = { graph: g, kind: 'graph', tool: 'pointer', selected: null };
    const view = { zoom: 0, ox: 0, oy: 0, fit: true };
    let info = null, hover = null, drag = null, raf = 0;

    const tools = h('div.vtools');
    const box = h('div.gcanvas', { tabIndex: 0 });
    const cv = h('canvas'), ov = h('canvas.overlay');
    const readout = h('div.readout.hidden');
    const zoomBox = h('div.gzoom',
      h('button.mini.icon', { title: 'Zoom out', onclick: () => zoomBy(1 / 1.25) }, icon('i-zoom-out')),
      h('button.mini', { title: 'Actual size (100 %)', onclick: () => setZoom(96 / 72) }, '1:1'),
      h('button.mini.icon', { title: 'Fit the page in the window', onclick: () => { view.fit = true; layout(); draw(); } }, icon('i-zoom-fit')),
      h('button.mini.icon', { title: 'Zoom in', onclick: () => zoomBy(1.25) }, icon('i-zoom-in')));
    box.append(cv, ov, readout, zoomBox);
    const el = h('div.gwin', tools, box);
    self.el = el;

    // ---------------------------------------------------------------- toolbar
    function buildTools() {
      clear(tools);
      const seg = h('div', { style: { display: 'inline-flex', gap: '2px' } });
      for (const [id, ic, tip] of TOOLS) seg.appendChild(h('button.mini.icon' + (self.tool === id ? '.on' : ''), { title: tip, onclick: () => setTool(id) }, icon(ic)));
      const layers = h('div.layer-pick', { title: 'Layers: click to make one active' });
      g.layers.forEach((L, i) => layers.appendChild(h('button' + (i === g.activeLayer ? '.on' : ''), { type: 'button', title: 'Layer ' + (i + 1) + ' (' + L.type + ')', onclick: () => { g.activeLayer = i; select({ kind: 'layer', layer: i }); buildTools(); } }, String(i + 1))));
      tools.append(seg, h('span.sep'),
        h('button.mini', { title: 'Rescale the axes to show all data (Ctrl+R)', onclick: () => rescale() }, icon('i-rescale'), 'Rescale'),
        h('button.mini', { title: 'Add columns to the active layer', onclick: () => app.addDataToGraph(g) }, icon('i-plus'), 'Add data'),
        h('span.lbl', 'Layer'), layers,
        h('button.mini.icon', { title: 'Add a layer', onclick: e => layerMenu(e) }, icon('i-layer')),
        h('span.sep'),
        h('button.mini', { title: 'Export the graph as an image or a vector file', onclick: () => app.exportGraph(g) }, icon('i-export'), 'Export'),
        h('button.mini.icon', { title: 'Copy the graph as a picture', onclick: () => app.copyGraph(g) }, icon('i-copy')));
    }
    function setTool(t) { self.tool = t; buildTools(); box.style.cursor = t === 'pointer' ? 'default' : t === 'pan' ? 'grab' : 'crosshair'; readout.classList.add('hidden'); drawOverlay(); }
    self.setTool = setTool;
    function layerMenu(e) {
      const r = e.currentTarget.getBoundingClientRect();
      BP.ui.contextMenu(r.left, r.bottom + 4, [
        { label: 'Right Y axis (double Y)', act: () => app.commit('Show right Y axis', () => { const L = g.layers[g.activeLayer]; L.axes.y2.show = true; }) },
        { label: 'Inset layer', act: () => app.commit('Add inset', () => { const L = G.newLayer('xy'); L.frameRect = { x: 0.58, y: 0.12, w: 0.34, h: 0.32 }; L.bg = '#ffffff'; L.legend.show = false; g.layers.push(L); g.activeLayer = g.layers.length - 1; }) },
        { label: 'Panel below (stack vertically)', act: () => app.commit('Add panel', () => stackLayers('v')) },
        { label: 'Panel to the right', act: () => app.commit('Add panel', () => stackLayers('h')) },
        { sep: true },
        { label: 'Delete the active layer', disabled: g.layers.length < 2, act: () => app.commit('Delete layer', () => { g.layers.splice(g.activeLayer, 1); g.activeLayer = Math.max(0, g.activeLayer - 1); }) }
      ]);
    }
    function stackLayers(dir) {
      const n = g.layers.length + 1, L = G.newLayer('xy');
      L.legend.show = false;
      g.layers.push(L);
      const Wp = g.page.width * G.MM, Hp = g.page.height * G.MM, fs = g.page.fontSize || 10;
      const l = fs * 5.2 / Wp, r = fs * 1.2 / Wp, t = fs * 1.0 / Hp, b = fs * 3.8 / Hp;
      g.layers.forEach((M, i) => {
        if (dir === 'v') { const hh = (1 - t - b) / n; M.frameRect = { x: l, y: t + i * hh, w: 1 - l - r, h: hh * 0.999 }; M.axes.x.labels = i === n - 1; if (i < n - 1) M.axes.x.title = ''; }
        else { const gap = fs * 2 / Wp, ww = (1 - l - r - gap * (n - 1)) / n; M.frameRect = { x: l + i * (ww + gap), y: t, w: ww, h: 1 - t - b }; }
      });
      if (dir === 'v') g.page.height = Math.max(g.page.height, 45 * n); else g.page.width = Math.max(g.page.width, 70 * n);
      g.activeLayer = n - 1;
    }

    // ---------------------------------------------------------------- drawing
    function layout() {
      const W = box.clientWidth, H = box.clientHeight, pw = g.page.width * G.MM, ph = g.page.height * G.MM;
      if (!W || !H) return;
      if (view.fit || !view.zoom) { view.zoom = Math.max(0.05, Math.min((W - 40) / pw, (H - 40) / ph)); view.ox = (W - pw * view.zoom) / 2; view.oy = (H - ph * view.zoom) / 2; }
      const dpr = window.devicePixelRatio || 1;
      for (const c of [cv, ov]) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); c.style.width = W + 'px'; c.style.height = H + 'px'; }
    }
    function setZoom(z, cx, cy) {
      const W = box.clientWidth, H = box.clientHeight;
      cx = cx === undefined ? W / 2 : cx; cy = cy === undefined ? H / 2 : cy;
      const px = (cx - view.ox) / view.zoom, py = (cy - view.oy) / view.zoom;
      view.zoom = Math.max(0.05, Math.min(20, z)); view.fit = false;
      view.ox = cx - px * view.zoom; view.oy = cy - py * view.zoom;
      draw();
    }
    const zoomBy = f => setZoom(view.zoom * f);
    function draw() {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(drawNow);
    }
    function drawNow() {
      if (!box.isConnected) return;
      if (!cv.width) layout();
      const dpr = window.devicePixelRatio || 1, ctx = cv.getContext('2d');
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, cv.width, cv.height);
      const pw = g.page.width * G.MM * view.zoom, ph = g.page.height * G.MM * view.zoom;
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = 18 * dpr; ctx.shadowOffsetY = 4 * dpr;
      ctx.fillStyle = g.page.bg && g.page.bg !== 'none' ? g.page.bg : '#ffffff';
      ctx.fillRect(view.ox * dpr, view.oy * dpr, pw * dpr, ph * dpr);
      ctx.restore();
      if (!g.page.bg || g.page.bg === 'none') { // transparent page: a checkerboard
        ctx.save(); ctx.beginPath(); ctx.rect(view.ox * dpr, view.oy * dpr, pw * dpr, ph * dpr); ctx.clip();
        const s = 8 * dpr; ctx.fillStyle = '#e9edf2';
        for (let y = 0; y < ph * dpr; y += s) for (let x = ((y / s) % 2) * s; x < pw * dpr; x += 2 * s) ctx.fillRect(view.ox * dpr + x, view.oy * dpr + y, s, s);
        ctx.restore();
      }
      ctx.save();
      ctx.translate(view.ox * dpr, view.oy * dpr);
      ctx.beginPath(); ctx.rect(0, 0, pw * dpr, ph * dpr); ctx.clip();
      try { info = G.render(app.project, g, BP.draw.canvasPainter(ctx, view.zoom * dpr), { screen: true }); }
      catch (e) { console.error(e); info = null; BP.ui.status('The graph could not be drawn: ' + e.message); }
      ctx.restore();
      const errs = info ? info.layers.flatMap(L => [L.error].concat((L.plots || []).map(p => p.error))).filter(Boolean) : [];
      if (errs.length) BP.ui.status('Graph: ' + errs[0]);
      drawOverlay();
    }
    // the canvas follows the size of its box (panels opened or closed, window resized)
    let lastW = 0, lastH = 0;
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => { const W = box.clientWidth, H = box.clientHeight; if (W && H && (W !== lastW || H !== lastH)) { lastW = W; lastH = H; layout(); drawNow(); } }).observe(box);
    self.render = () => { buildTools(); draw(); };
    self.onShow = () => { layout(); buildTools(); draw(); };
    self.onResize = () => { layout(); draw(); };
    self.redraw = draw;

    // ---------------------------------------------------------------- overlay
    const toScreen = (x, y) => [view.ox + x * view.zoom, view.oy + y * view.zoom];
    function drawOverlay() {
      const dpr = window.devicePixelRatio || 1, c = ov.getContext('2d');
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.clearRect(0, 0, ov.width, ov.height);
      if (!info) return;
      const box2 = (r, color, dash) => { if (!r) return; const [x, y] = toScreen(r.x, r.y); c.save(); c.strokeStyle = color || '#4f8cff'; c.lineWidth = 1.5; c.setLineDash(dash || [5, 3]); c.strokeRect(x - 2, y - 2, r.w * view.zoom + 4, r.h * view.zoom + 4); c.restore(); };
      const s = self.selected;
      if (s) {
        const L = info.layers[s.layer];
        if (s.kind === 'plot' && L) { const P = (L.plots || []).find(p => p.id === s.id); if (P && P.points) { c.fillStyle = 'rgba(79,140,255,0.9)'; const step = Math.max(1, Math.floor(P.points.length / 60)); for (let i = 0; i < P.points.length; i += step) { const [x, y] = toScreen(P.points[i].x, P.points[i].y); c.fillRect(x - 2.5, y - 2.5, 5, 5); } } }
        else if (s.kind === 'legend' && L) box2(L.legend);
        else if (s.kind === 'colorbar' && L) box2(L.colorbar);
        else if (s.kind === 'annotation') { const A = s.page ? info.annotations[s.index] : L && L.annotations[s.index]; if (A && A.line) { c.save(); c.strokeStyle = '#4f8cff'; c.setLineDash([4, 3]); const [x1, y1] = toScreen(A.line[0], A.line[1]), [x2, y2] = toScreen(A.line[2], A.line[3]); c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke(); c.setLineDash([]); c.fillStyle = '#4f8cff'; c.fillRect(x1 - 3, y1 - 3, 6, 6); c.fillRect(x2 - 3, y2 - 3, 6, 6); c.restore(); } else box2(A); }
        else if (s.kind === 'axis' && L) { const r = (L.axisRegions || []).find(a => a.k === s.axis); box2(r); }
        else if ((s.kind === 'layer' || s.kind === 'frame') && L) box2(L.frame, 'rgba(79,140,255,0.8)', [2, 3]);
      }
      if (drag && drag.rect) { const [x1, y1] = drag.start, [x2, y2] = drag.now; c.save(); c.strokeStyle = '#4f8cff'; c.fillStyle = 'rgba(79,140,255,0.12)'; c.setLineDash([4, 3]); if (drag.kind === 'line' || drag.kind === 'arrow') { c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke(); } else { c.fillRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1)); c.strokeRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1)); } c.restore(); }
      if (self.tool === 'reader' && hover && hover.point) {
        const [x, y] = toScreen(hover.point.x, hover.point.y), L = info.layers[hover.point.layer];
        c.save(); c.strokeStyle = 'rgba(214,39,40,0.75)'; c.setLineDash([3, 3]); c.lineWidth = 1;
        if (L && L.frame) { const [fx, fy] = toScreen(L.frame.x, L.frame.y); c.beginPath(); c.moveTo(x, fy); c.lineTo(x, fy + L.frame.h * view.zoom); c.moveTo(fx, y); c.lineTo(fx + L.frame.w * view.zoom, y); c.stroke(); }
        c.setLineDash([]); c.strokeStyle = '#d62728'; c.lineWidth = 2; c.beginPath(); c.arc(x, y, 6, 0, 7); c.stroke(); c.restore();
      }
    }

    // ---------------------------------------------------------------- selection
    function select(s) {
      self.selected = s;
      if (s && s.layer !== undefined && s.layer !== g.activeLayer && s.layer >= 0) { g.activeLayer = s.layer; buildTools(); }
      drawOverlay();
      app.selectionChanged(self);
    }
    self.select = select;
    function plotOf(s) { const L = g.layers[s.layer]; return L && L.plots.find(p => p.id === s.id); }
    function annotationOf(s) { return s.page ? g.annotations[s.index] : g.layers[s.layer] && g.layers[s.layer].annotations[s.index]; }

    // ---------------------------------------------------------------- mouse
    const pagePt = e => { const r = box.getBoundingClientRect(); const mx = e.clientX - r.left, my = e.clientY - r.top; return { mx, my, x: (mx - view.ox) / view.zoom, y: (my - view.oy) / view.zoom }; };
    function layerAt(x, y) {
      if (!info) return -1;
      for (let i = info.layers.length - 1; i >= 0; i--) if (G.inRect(info.layers[i].frame, x, y)) return i;
      for (let i = info.layers.length - 1; i >= 0; i--) if (G.inRect(info.layers[i].box, x, y)) return i;
      return -1;
    }
    function dataAt(li, x, y) { const L = info && info.layers[li]; if (!L || !L.axes || !L.axes.x) return null; return { x: L.axes.x.fromPx(x), y: L.axes.y.fromPx(y), y2: L.axes.y2 ? L.axes.y2.fromPx(y) : NaN }; }
    box.addEventListener('pointerdown', e => {
      if (e.button === 1 || (e.button === 0 && e.altKey && self.tool === 'pointer')) { // middle button: move the view
        e.preventDefault(); box.setPointerCapture(e.pointerId);
        drag = { kind: 'view', sx: e.clientX, sy: e.clientY, ox: view.ox, oy: view.oy };
        return;
      }
      if (e.button !== 0) return;
      box.focus({ preventScroll: true });
      const p = pagePt(e);
      box.setPointerCapture(e.pointerId);
      const li = layerAt(p.x, p.y), L = info && info.layers[li], gl = g.layers[li];
      if (self.tool === 'pointer') {
        const hit = info ? G.hitTest(info, p.x, p.y) : { kind: 'page' };
        if (hit.kind === 'point') {
          const pl = g.layers[hit.layer].plots[hit.plot];
          select({ kind: 'plot', layer: hit.layer, id: pl.id, index: hit.index });
          if (gl && gl.type === '3d') drag = { kind: 'rotate', layer: li, sx: e.clientX, sy: e.clientY, az: gl.view3d.az, el: gl.view3d.el };
        } else if (hit.kind === 'legend') { select({ kind: 'legend', layer: hit.layer }); drag = { kind: 'legend', layer: hit.layer, start: [p.x, p.y], L0: Object.assign({}, info.layers[hit.layer].legend), moved: false }; }
        else if (hit.kind === 'annotation') {
          select({ kind: 'annotation', layer: hit.layer, page: !!hit.page, index: hit.index });
          const a = annotationOf(self.selected);
          drag = { kind: 'annotation', start: [p.x, p.y], a, a0: JSON.parse(JSON.stringify(a)), layer: hit.layer, moved: false };
        }
        else if (hit.kind === 'colorbar') select({ kind: 'colorbar', layer: hit.layer });
        else if (hit.kind === 'axis') select({ kind: 'axis', layer: hit.layer, axis: hit.axis });
        else if (hit.kind === 'frame' || hit.kind === 'layer') {
          select({ kind: 'layer', layer: hit.layer });
          if (gl && gl.type === '3d') drag = { kind: 'rotate', layer: li, sx: e.clientX, sy: e.clientY, az: gl.view3d.az, el: gl.view3d.el };
        }
        else select({ kind: 'page' });
        return;
      }
      if (self.tool === 'pan') {
        if (gl && gl.type === '3d') { drag = { kind: 'rotate', layer: li, sx: e.clientX, sy: e.clientY, az: gl.view3d.az, el: gl.view3d.el }; return; }
        if (!L || !L.axes || !L.axes.x) return;
        box.style.cursor = 'grabbing';
        drag = { kind: 'pan', layer: li, sx: p.x, sy: p.y, axes: ['x', 'y', 'y2'].filter(k => L.axes[k]).map(k => ({ k, A: L.axes[k], min: L.axes[k].min, max: L.axes[k].max })) };
        return;
      }
      if (self.tool === 'zoom') { if (!L || !L.axes || !L.axes.x) return; drag = { kind: 'zoom', rect: true, layer: li, start: [p.mx, p.my], now: [p.mx, p.my], p0: p }; return; }
      if (self.tool === 'reader') { if (hover && hover.point) { const q = hover.point; BP.ui.status(q.label || ('x = ' + U.fmt(q.vx, 8) + ', y = ' + U.fmt(q.vy, 8))); if (e.shiftKey) addReaderLabel(q); } return; }
      if (self.tool === 'text') { addText(li, p); return; }
      drag = { kind: self.tool, rect: true, layer: li, start: [p.mx, p.my], now: [p.mx, p.my], p0: p };
    });
    box.addEventListener('pointermove', e => {
      const p = pagePt(e);
      if (drag) {
        if (drag.kind !== 'view' && !drag.rect && drag.snapshot === undefined) drag.snapshot = app.snapshot();   // for undo, taken before the first change
        if (drag.kind === 'view') { view.ox = drag.ox + e.clientX - drag.sx; view.oy = drag.oy + e.clientY - drag.sy; view.fit = false; draw(); return; }
        if (drag.kind === 'rotate') { const gl = g.layers[drag.layer]; gl.view3d.az = drag.az + (e.clientX - drag.sx) * 0.5; gl.view3d.el = Math.max(-89, Math.min(89, drag.el + (e.clientY - drag.sy) * 0.4)); drag.moved = true; draw(); return; }
        if (drag.kind === 'pan') {
          const L = g.layers[drag.layer];
          for (const a of drag.axes) {
            const A = a.A, d = a.k === 'x' ? p.x - drag.sx : p.y - drag.sy;
            if (!d) continue;
            const v0 = A.fromPx(A.toPx(a.min) - d), v1 = A.fromPx(A.toPx(a.max) - d);
            if (isFinite(v0) && isFinite(v1)) { L.axes[a.k].auto = false; L.axes[a.k].min = Math.min(v0, v1); L.axes[a.k].max = Math.max(v0, v1); }
          }
          drag.moved = true; draw(); return;
        }
        if (drag.kind === 'legend') {
          const L = info.layers[drag.layer], gl = g.layers[drag.layer], f = L.frame, nx = drag.L0.x + p.x - drag.start[0], ny = drag.L0.y + p.y - drag.start[1];
          gl.legend.pos = 'custom'; gl.legend.x = (nx - f.x) / f.w; gl.legend.y = 1 - (ny - f.y) / f.h; drag.moved = true; draw(); return;
        }
        if (drag.kind === 'annotation') { moveAnnotation(drag, p); drag.moved = true; draw(); return; }
        if (drag.rect) { drag.now = [p.mx, p.my]; drawOverlay(); return; }
        return;
      }
      // hover
      if (!info) return;
      const n = G.nearest(info, p.x, p.y, self.tool === 'reader' ? 40 : 6);
      hover = n ? { point: n } : null;
      const li = layerAt(p.x, p.y), dv = li >= 0 ? dataAt(li, p.x, p.y) : null;
      const sb = BP.ui.$('status-hover');
      if (n) {
        const pl = g.layers[n.layer] && g.layers[n.layer].plots[n.plot];
        const txt = (pl ? BP.plottypes.plotName(app.project, pl) + ' [' + (n.index + 1) + ']: ' : '') + (n.label || ('x = ' + U.fmt(n.vx, 7) + ', y = ' + U.fmt(n.vy, 7)));
        sb.textContent = txt;
        if (self.tool === 'reader') { readout.textContent = txt; readout.classList.remove('hidden'); readout.style.left = Math.min(p.mx + 14, box.clientWidth - readout.offsetWidth - 6) + 'px'; readout.style.top = Math.max(4, p.my - 30) + 'px'; }
      } else {
        sb.textContent = dv && isFinite(dv.x) ? 'x = ' + U.fmt(dv.x, 6) + ', y = ' + U.fmt(dv.y, 6) : '';
        readout.classList.add('hidden');
      }
      if (self.tool === 'reader') drawOverlay();
      if (self.tool === 'pointer') { const hit = info ? G.hitTest(info, p.x, p.y) : null; box.style.cursor = hit && (hit.kind === 'legend' || hit.kind === 'annotation') ? 'move' : hit && hit.kind === 'point' ? 'pointer' : 'default'; }
    });
    box.addEventListener('pointerleave', () => { readout.classList.add('hidden'); hover = null; BP.ui.$('status-hover').textContent = ''; drawOverlay(); });
    box.addEventListener('pointerup', e => {
      const d = drag;
      drag = null;
      if (!d) return;
      try { box.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      if (self.tool === 'pan') box.style.cursor = 'grab';
      if (d.kind === 'view') return;
      if ((d.kind === 'rotate' || d.kind === 'pan' || d.kind === 'legend' || d.kind === 'annotation') && d.moved) { app.commit(d.kind === 'rotate' ? 'Rotate 3D view' : d.kind === 'pan' ? 'Pan axes' : 'Move ' + d.kind, () => {}, { snapshotBefore: d.snapshot }); return; }
      if (d.kind === 'zoom') { zoomRect(d); drawOverlay(); return; }
      if (['arrow', 'line', 'rect', 'ellipse'].includes(d.kind)) { addShape(d); drawOverlay(); }
    });
    box.addEventListener('dblclick', e => {
      const p = pagePt(e);
      if (!info) return;
      if (p.x < 0 || p.y < 0 || p.x > g.page.width * G.MM || p.y > g.page.height * G.MM) { view.fit = true; layout(); draw(); return; }
      const hit = G.hitTest(info, p.x, p.y);
      if (hit.kind === 'annotation') { const s = { kind: 'annotation', layer: hit.layer, page: !!hit.page, index: hit.index }; select(s); const a = annotationOf(s); if (a && a.type === 'text') editText(a); else app.focusProps('annotation'); }
      else if (hit.kind === 'axis') { select({ kind: 'axis', layer: hit.layer, axis: hit.axis }); app.focusProps('axis'); }
      else if (hit.kind === 'point') { select({ kind: 'plot', layer: hit.layer, id: g.layers[hit.layer].plots[hit.plot].id }); app.focusProps('plot'); }
      else if (hit.kind === 'legend') { select({ kind: 'legend', layer: hit.layer }); app.focusProps('legend'); }
      else if (hit.kind === 'frame' || hit.kind === 'layer') { select({ kind: 'layer', layer: hit.layer }); app.focusProps('layer'); }
      else { select({ kind: 'page' }); app.focusProps('page'); }
    });
    box.addEventListener('wheel', e => {
      e.preventDefault();
      const p = pagePt(e);
      if (e.altKey || e.shiftKey) { // zoom the axes of the layer under the mouse
        const li = layerAt(p.x, p.y), L = info && info.layers[li], gl = g.layers[li];
        if (!L || !gl) return;
        if (gl.type === '3d') { gl.view3d.zoom = Math.max(0.3, Math.min(5, (gl.view3d.zoom || 1) * (e.deltaY < 0 ? 1.1 : 1 / 1.1))); draw(); return; }
        if (!L.axes || !L.axes.x) return;
        const f = e.deltaY < 0 ? 0.85 : 1 / 0.85;
        for (const k of ['x', 'y', 'y2']) {
          const A = L.axes[k];
          if (!A) continue;
          const c = k === 'x' ? p.x : p.y, a = A.toPx(A.min), b = A.toPx(A.max), v0 = A.fromPx(c + (a - c) * f), v1 = A.fromPx(c + (b - c) * f);
          if (isFinite(v0) && isFinite(v1) && v0 !== v1) { gl.axes[k].auto = false; gl.axes[k].min = Math.min(v0, v1); gl.axes[k].max = Math.max(v0, v1); }
        }
        draw();
        clearTimeout(self._wheelT); self._wheelT = setTimeout(() => app.markDirty(), 400);
        return;
      }
      const r = box.getBoundingClientRect();
      setZoom(view.zoom * (e.deltaY < 0 ? 1.12 : 1 / 1.12), e.clientX - r.left, e.clientY - r.top);
    }, { passive: false });
    box.addEventListener('contextmenu', e => {
      e.preventDefault();
      const p = pagePt(e);
      if (!info) return;
      const hit = G.hitTest(info, p.x, p.y);
      app.graphMenu(e.clientX, e.clientY, self, hit, p);
    });
    /** Keys of the graph window (called by the application for the active window). true when handled. */
    self.key = e => {
      const k = e.key.toLowerCase();
      if (e.ctrlKey || e.metaKey || e.altKey) return false;
      const tools = { v: 'pointer', z: 'zoom', h: 'pan', r: 'reader', t: 'text', a: 'arrow', l: 'line' };
      if (k === 'delete' || k === 'backspace') { if (!self.selected) return false; deleteSelected(); return true; }
      if (k === 'escape') { setTool('pointer'); select(null); return true; }
      if (tools[k]) { setTool(tools[k]); return true; }
      return false;
    };

    // ---------------------------------------------------------------- actions
    function zoomRect(d) {
      const L = info && info.layers[d.layer], gl = g.layers[d.layer];
      if (!L || !L.axes || !L.axes.x) return;
      const [x1, y1] = d.start, [x2, y2] = d.now;
      if (Math.abs(x2 - x1) < 4 && Math.abs(y2 - y1) < 4) return;
      const P = (mx, my) => [(mx - view.ox) / view.zoom, (my - view.oy) / view.zoom];
      const [a, b] = P(Math.min(x1, x2), Math.min(y1, y2)), [c, dd] = P(Math.max(x1, x2), Math.max(y1, y2));
      app.commit('Zoom axes', () => {
        const set = (k, v0, v1) => { if (isFinite(v0) && isFinite(v1) && v0 !== v1) { gl.axes[k].auto = false; gl.axes[k].min = Math.min(v0, v1); gl.axes[k].max = Math.max(v0, v1); } };
        if (Math.abs(x2 - x1) >= 4) set('x', L.axes.x.fromPx(a), L.axes.x.fromPx(c));
        if (Math.abs(y2 - y1) >= 4) { set('y', L.axes.y.fromPx(dd), L.axes.y.fromPx(b)); if (L.axes.y2) set('y2', L.axes.y2.fromPx(dd), L.axes.y2.fromPx(b)); }
      });
    }
    function rescale(li) {
      app.commit('Rescale', () => {
        const list = li === undefined ? g.layers : [g.layers[li]];
        for (const L of list) for (const a of Object.values(L.axes)) a.auto = true;
        for (const L of list) if (L.view3d) L.view3d.zoom = 1;
      });
    }
    self.rescale = rescale;
    function coordsFor(li, x, y) {
      const L = info && info.layers[li];
      if (L && L.axes && L.axes.x && G.inRect(L.frame, x, y)) { const dv = dataAt(li, x, y); return { coords: 'data', layer: li, x: dv.x, y: dv.y }; }
      return { coords: 'page', layer: -1, x: x / (g.page.width * G.MM), y: y / (g.page.height * G.MM) };
    }
    async function addText(li, p) {
      const txt = await BP.ui.promptBox('Add text', 'Text', '', 'Rich text: x^{2}, CO_{2}, \\alpha, \\Delta, \\bf{bold}, \\it{italic}, \\circ (°), \\pm');
      if (!txt) return;
      const c = coordsFor(li, p.x, p.y);
      app.commit('Add text', () => { const a = { id: U.uid('a'), type: 'text', coords: c.coords, x: c.x, y: c.y, text: txt }; if (c.layer >= 0) g.layers[c.layer].annotations.push(a); else g.annotations.push(a); });
      setTool('pointer');
    }
    function addReaderLabel(q) {
      const gl = g.layers[q.layer];
      app.commit('Label point', () => { gl.annotations.push({ id: U.uid('a'), type: 'text', coords: 'data', x: q.vx, y: q.vy, text: '(' + U.fmt(q.vx, 4) + ', ' + U.fmt(q.vy, 4) + ')', size: (g.page.fontSize || 10) * 0.8 }); });
    }
    function addShape(d) {
      const [x1, y1] = d.start, [x2, y2] = d.now;
      if (Math.abs(x2 - x1) < 3 && Math.abs(y2 - y1) < 3) return;
      const P = (mx, my) => [(mx - view.ox) / view.zoom, (my - view.oy) / view.zoom];
      const [a, b] = P(x1, y1), [c, e] = P(x2, y2), li = d.layer, c1 = coordsFor(li, a, b), c2 = coordsFor(li, c, e);
      const same = c1.coords === c2.coords;
      const k1 = same ? c1 : coordsFor(-1, a, b), k2 = same ? c2 : coordsFor(-1, c, e);
      app.commit('Add ' + d.kind, () => {
        const an = { id: U.uid('a'), type: d.kind, coords: k1.coords, x: k1.x, y: k1.y, x2: k2.x, y2: k2.y, width: 1, color: d.kind === 'rect' || d.kind === 'ellipse' ? '#1a1a1a' : '#1a1a1a' };
        if (k1.coords === 'data') g.layers[k1.layer].annotations.push(an); else g.annotations.push(an);
      });
    }
    function moveAnnotation(d, p) {
      const a = d.a, a0 = d.a0, dx = p.x - d.start[0], dy = p.y - d.start[1];
      if (a.coords === 'page') { const W = g.page.width * G.MM, H = g.page.height * G.MM; a.x = a0.x + dx / W; a.y = a0.y + dy / H; if (a.x2 !== undefined) { a.x2 = a0.x2 + dx / W; a.y2 = a0.y2 + dy / H; } return; }
      const L = info.layers[d.layer];
      if (a.coords === 'frame') { a.x = a0.x + dx / L.frame.w; a.y = a0.y - dy / L.frame.h; if (a.x2 !== undefined) { a.x2 = a0.x2 + dx / L.frame.w; a.y2 = a0.y2 - dy / L.frame.h; } return; }
      if (!L || !L.axes || !L.axes.x) return;
      const ya = a.axis === 'y2' && L.axes.y2 ? L.axes.y2 : L.axes.y;
      const mv = (x, y) => [L.axes.x.fromPx(L.axes.x.toPx(x) + dx), ya.fromPx(ya.toPx(y) + dy)];
      if (a.type === 'hline') { a.y = mv(0, a0.y)[1]; return; }
      if (a.type === 'vline') { a.x = mv(a0.x, 0)[0]; return; }
      [a.x, a.y] = mv(a0.x, a0.y);
      if (a0.x2 !== undefined) [a.x2, a.y2] = mv(a0.x2, a0.y2);
    }
    async function editText(a) {
      const t = await BP.ui.promptBox('Edit text', 'Text', a.text, 'Rich text: x^{2}, CO_{2}, \\alpha, \\Delta, \\bf{bold}, \\it{italic}, \\circ (°), \\pm');
      if (t !== null) app.commit('Edit text', () => { a.text = t; });
    }
    self.editText = editText;
    function deleteSelected() {
      const s = self.selected;
      if (!s) return;
      if (s.kind === 'annotation') app.commit('Delete annotation', () => { if (s.page) g.annotations.splice(s.index, 1); else g.layers[s.layer].annotations.splice(s.index, 1); });
      else if (s.kind === 'plot') app.commit('Remove plot', () => { const L = g.layers[s.layer]; L.plots = L.plots.filter(p => p.id !== s.id); });
      else if (s.kind === 'legend') app.commit('Hide legend', () => { g.layers[s.layer].legend.show = false; });
      else return;
      select(null);
    }
    self.deleteSelected = deleteSelected;
    self.plotOf = plotOf;
    self.info = () => info;
    self.layout = layout;
    self.focus = () => box.focus({ preventScroll: true });
    // a picture of the page for copying (PNG blob at the given dpi)
    self.png = async dpi => { const px = G.rasterize(app.project, g, dpi || 200); return BP.imagex.png(px, { dpi: dpi || 200 }); };
    self.destroy = () => cancelAnimationFrame(raf);
    buildTools();
    return self;
  }

  BP.GraphView = GraphView;
})(typeof window !== 'undefined' ? (window.BP = window.BP || {}) : (globalThis.BP = globalThis.BP || {}));
