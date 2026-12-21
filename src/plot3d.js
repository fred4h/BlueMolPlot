/* BlueMolPlot — 3D layers (BP.plot3d): a box with grids on its back walls, tick labels, and scatter, line (trajectory)
 * and surface plots drawn with the painter's algorithm. The view is layer.view3d = { az, el (degrees), persp }.
 * Works with every painter (screen, SVG, PDF, EPS): everything is flat polygons, lines and text. */
(function (BP) {
  'use strict';
  const U = BP.util, D = BP.draw;
  const RAD = Math.PI / 180, H = 0.75;   // half height of the box (the box is 2 × 2 × 2H in its own units)

  function axisRange(a, lo, hi, tight) {
    if (!(lo <= hi)) { lo = 0; hi = 1; }
    if (a && !a.auto && a.max > a.min) return [a.min, a.max];
    const r = tight && hi > lo ? [lo, hi] : BP.graph.niceRange(lo, hi, 'linear', 5);
    if (a) { a.min = r[0]; a.max = r[1]; }
    return r;
  }
  /** The camera: data-box units (u, v in [-1, 1], w in [-H, H]) to page points, plus a depth (larger = nearer). */
  function camera(view, persp) {
    const az = (view.az || 0) * RAD, el = (view.el || 0) * RAD, ca = Math.cos(az), sa = Math.sin(az), ce = Math.cos(el), se = Math.sin(el);
    const f = (u, v, w) => {
      const x1 = u * ca - v * sa, y1 = u * sa + v * ca, depth = -y1 * ce + w * se, k = persp ? 4 / (4 - depth) : 1;
      return [x1 * k, -(y1 * se + w * ce) * k, depth];
    };
    // which walls are at the back: the ones whose outward normal points away from the viewer
    f.back = { u: -sa * ce > 0 ? -1 : 1, v: -ca * ce > 0 ? -1 : 1, w: se >= 0 ? -H : H };
    return f;
  }

  function draw(c, plots) {
    const { P, env, layer: L, out } = c, PT = BP.plottypes, fs = env.fs, fam = env.fam, fg = env.fg;
    let frame = c.frame;
    out.plots = [];
    L.axes.z = L.axes.z || BP.graph.newAxis();
    const view = L.view3d || (L.view3d = { az: -55, el: 25, persp: false });
    // data
    const items = plots.map(p => {
      const d = PT.resolve(env.project, p, L), st = PT.style(p, p.style.color || env.palette[L.plots.indexOf(p) % env.palette.length], env);
      let pts = null, grid = null, bars = null;
      if (d && !d.error) {
        if (p.type === 'surface') { try { grid = PT.gridOf(d, st); } catch (e) { d.error = e.message; } }
        else if (p.type === 'bar3d') bars = barsOf(d, st);
        else if (d.x && d.y && d.z) { pts = []; for (let i = 0; i < Math.min(d.x.length, d.y.length, d.z.length); i++) pts.push([d.x[i], d.y[i], d.z[i], i]); }
      }
      return { p, d, st, pts, grid, bars };
    });
    const ext = { x: [Infinity, -Infinity], y: [Infinity, -Infinity], z: [Infinity, -Infinity] };
    const grow = (k, v) => { if (isFinite(v)) { ext[k][0] = Math.min(ext[k][0], v); ext[k][1] = Math.max(ext[k][1], v); } };
    for (const it of items) {
      if (it.pts) for (const q of it.pts) if (isFinite(q[0]) && isFinite(q[1]) && isFinite(q[2])) { grow('x', q[0]); grow('y', q[1]); grow('z', q[2]); }
      if (it.grid) { grow('x', it.grid.x0); grow('x', it.grid.x1); grow('y', it.grid.y0); grow('y', it.grid.y1); for (const v of it.grid.z) grow('z', v); }
      if (it.bars) for (const b of it.bars) { grow('x', b.x - b.hx); grow('x', b.x + b.hx); grow('y', b.y - b.hy); grow('y', b.y + b.hy); grow('z', b.z); grow('z', 0); }
    }
    const tight = items.length > 0 && items.every(it => it.grid || it.bars);   // surfaces and bars fill the box exactly in x and y
    const R = { x: axisRange(L.axes.x, ext.x[0], ext.x[1], tight), y: axisRange(L.axes.y, ext.y[0], ext.y[1], tight), z: axisRange(L.axes.z, ext.z[0], ext.z[1]) };
    const nu = v => (v - R.x[0]) / (R.x[1] - R.x[0]) * 2 - 1, nv = v => (v - R.y[0]) / (R.y[1] - R.y[0]) * 2 - 1, nw = v => ((v - R.z[0]) / (R.z[1] - R.z[0]) * 2 - 1) * H;
    // colour bar on the right for surfaces
    const surf = items.find(it => it.grid || it.bars);
    if (surf && L.colorbar.show !== false) frame = { x: frame.x, y: frame.y, w: frame.w - fs * 5.5, h: frame.h };
    // fit the box in the frame
    const cam = camera(view, !!view.persp);
    let mnx = Infinity, mxx = -Infinity, mny = Infinity, mxy = -Infinity;
    for (const u of [-1, 1]) for (const v of [-1, 1]) for (const w of [-H, H]) { const q = cam(u, v, w); mnx = Math.min(mnx, q[0]); mxx = Math.max(mxx, q[0]); mny = Math.min(mny, q[1]); mxy = Math.max(mxy, q[1]); }
    const margin = fs * 4.2, sc = Math.max(1, Math.min((frame.w - 2 * margin) / (mxx - mnx), (frame.h - 2 * margin) / (mxy - mny))) * (view.zoom || 1);
    const ox = frame.x + frame.w / 2 - (mnx + mxx) / 2 * sc, oy = frame.y + frame.h / 2 - (mny + mxy) / 2 * sc;
    const proj = (u, v, w) => { const q = cam(u, v, w); return [ox + q[0] * sc, oy + q[1] * sc, q[2]]; };
    const pd = (x, y, z) => proj(nu(x), nv(y), nw(z));
    out.view = { R, proj: pd, frame };

    // back walls with grids
    const b = cam.back, wallFill = U.mix(env.graph.page.bg && env.graph.page.bg !== 'none' ? env.graph.page.bg : '#ffffff', fg, 0.045);
    const ticks = k => BP.graph.tickValues(R[k][0], R[k][1], 'linear', L.axes[k].step || 0, 0, 5).majors.filter(v => v >= R[k][0] - 1e-9 * Math.abs(R[k][1] - R[k][0]) && v <= R[k][1] + 1e-9 * Math.abs(R[k][1] - R[k][0]));
    const T = { x: ticks('x'), y: ticks('y'), z: ticks('z') };
    const poly = pts => pts.flatMap(q => [q[0], q[1]]);
    const gridSt = { stroke: env.th.gridColor === '#ffffff' ? '#c9ced6' : env.th.gridColor, width: 0.5 * env.ls };
    const edgeSt = { stroke: fg, width: 0.6 * env.ls };
    const wallU = [proj(b.u, -1, -H), proj(b.u, 1, -H), proj(b.u, 1, H), proj(b.u, -1, H)];
    const wallV = [proj(-1, b.v, -H), proj(1, b.v, -H), proj(1, b.v, H), proj(-1, b.v, H)];
    const wallW = [proj(-1, -1, b.w), proj(1, -1, b.w), proj(1, 1, b.w), proj(-1, 1, b.w)];
    for (const wall of [wallW, wallU, wallV]) P.polyline(poly(wall), { fill: wallFill, stroke: 'none' }, true);
    const seg = (a, z) => P.line(a[0], a[1], z[0], z[1], gridSt);
    if (L.axes.x.grid !== false) for (const t of T.x) { const u = nu(t); seg(proj(u, b.v, -H), proj(u, b.v, H)); seg(proj(u, -1, b.w), proj(u, 1, b.w)); }
    if (L.axes.y.grid !== false) for (const t of T.y) { const v = nv(t); seg(proj(b.u, v, -H), proj(b.u, v, H)); seg(proj(-1, v, b.w), proj(1, v, b.w)); }
    if (L.axes.z.grid !== false) for (const t of T.z) { const w = nw(t); seg(proj(b.u, -1, w), proj(b.u, 1, w)); seg(proj(-1, b.v, w), proj(1, b.v, w)); }
    for (const wall of [wallW, wallU, wallV]) P.polyline(poly(wall), edgeSt, true);

    // tick labels and titles: x along the front floor edge, y along the other front floor edge, z on the leftmost vertical edge
    const fu = -b.u, fv = -b.v, ts = fs * 0.85, center = proj(0, 0, b.w);
    const label = (q, edge, text, size, bold) => {
      const dx = q[0] - edge[0], anchor = Math.abs(dx) < size * 0.6 ? 'middle' : dx > 0 ? 'start' : 'end';
      P.text(q[0], q[1], text, { size, family: fam, color: fg, anchor, base: q[1] > center[1] + size ? 'top' : 'middle', bold });
    };
    const fmt = (v, k) => BP.graph.tickLabel(v, L.axes[k], T[k].length > 1 ? T[k][1] - T[k][0] : 0);
    const name = (k, it) => L.axes[k].title || (it && it.d && it.d.names ? (k === 'x' ? it.d.names.x : k === 'y' ? it.d.names.y : it.d.names.z) : '') || k.toUpperCase();
    const first = items.find(it => it.d && !it.d.error);
    if (L.axes.x.show !== false) {
      for (const t of T.x) label(proj(nu(t), fv * 1.16, b.w), proj(nu(t), fv, b.w), fmt(t, 'x'), ts);
      label(proj(0, fv * 1.5, b.w), proj(0, fv, b.w), first && surf === first && !L.axes.x.title ? 'X' : name('x', first), fs, !!env.th.boldTitles);
    }
    if (L.axes.y.show !== false) {
      for (const t of T.y) label(proj(fu * 1.16, nv(t), b.w), proj(fu, nv(t), b.w), fmt(t, 'y'), ts);
      label(proj(fu * 1.5, 0, b.w), proj(fu, 0, b.w), first && surf === first && !L.axes.y.title ? 'Y' : name('y', first), fs, !!env.th.boldTitles);
    }
    if (L.axes.z.show !== false) {
      let best = null;
      for (const u of [-1, 1]) for (const v of [-1, 1]) { const q = proj(u, v, 0); if (!best || q[0] < best.x) best = { u, v, x: q[0] }; }
      let maxW = 0;
      for (const t of T.z) { if (Math.abs(nw(t) - b.w) < 1e-9 * H) continue;   // the floor label would sit on the X or Y labels
        const q = proj(best.u, best.v, nw(t)), s = fmt(t, 'z'); P.text(q[0] - fs * 0.5, q[1], s, { size: ts, family: fam, color: fg, anchor: 'end', base: 'middle' }); maxW = Math.max(maxW, D.measure(s, ts, fam)); P.line(q[0] - fs * 0.35, q[1], q[0], q[1], edgeSt); }
      const q = proj(best.u, best.v, 0);
      P.text(q[0] - fs * 0.9 - maxW, q[1], name('z', first), { size: fs, family: fam, color: fg, anchor: 'middle', base: 'bottom', rotate: 90, bold: !!env.th.boldTitles });
    }

    // plots (clipped to the layer frame)
    P.clip(c.frame.x, c.frame.y, c.frame.w, c.frame.h);
    for (const it of items) {
      const hits = [];
      out.plots.push({ id: it.p.id, points: hits, error: it.d && it.d.error ? it.d.error : null });
      if (!it.d || it.d.error) continue;
      const st = it.st;
      if (it.grid) drawSurface(P, it, pd, st, hits, L, cam);
      if (it.bars) drawBars(P, it, pd, st, hits, R);
      if (it.pts) {
        const q = it.pts.filter(r => isFinite(r[0]) && isFinite(r[1]) && isFinite(r[2])).map(r => { const s = pd(r[0], r[1], r[2]); return { X: s[0], Y: s[1], depth: s[2], r }; });
        if (it.p.type === 'line3d' || (st.lineStyle !== 'none' && it.p.type !== 'scatter3d')) P.polyline(q.flatMap(s => [s.X, s.Y]), PT.lineStyle(st));
        const zl = R.z;
        if (st.drop) for (const s of q) { const f = pd(s.r[0], s.r[1], R.z[b.w < 0 ? 0 : 1]); P.line(s.X, s.Y, f[0], f[1], { stroke: st.color, width: 0.5 * env.ls, opacity: 0.5 }); }
        if (st.symbol !== 'none' && (it.p.type === 'scatter3d' || it.p.style.symbol)) {
          q.slice().sort((a, b2) => a.depth - b2.depth).forEach(s => {
            const col = st.colorByZ ? D.mapColor(st.colormap, s.r[2], zl[0], zl[1]) : null, k = view.persp ? 4 / (4 - s.depth) : 1;
            PT.drawSymbol(P, st.symbol, s.X, s.Y, st.ss * k, st.color, st, col);
          });
        }
        const step = Math.max(1, Math.floor(q.length / 5000));
        for (let k = 0; k < q.length; k += step) { const r = q[k].r; hits.push({ x: q[k].X, y: q[k].Y, i: r[3], vx: r[0], vy: r[1], label: 'x ' + U.fmt(r[0], 5) + ', y ' + U.fmt(r[1], 5) + ', z ' + U.fmt(r[2], 5) }); }
      }
    }
    P.unclip();
    if (surf && L.colorbar.show !== false) out.colorbar = PT.drawColorbar({ P, env, layer: L, frame, x: frame.x + frame.w + fs * 1.2 });
  }

  function drawSurface(P, it, pd, st, hits, L, cam) {
    const g = it.grid, PT = BP.plottypes;
    const step = Math.max(1, Math.ceil(Math.max(g.nx, g.ny) / (st.resolution || 64)));
    const is = [], js = [];
    for (let i = 0; i < g.nx; i += step) is.push(i);
    if (is[is.length - 1] !== g.nx - 1) is.push(g.nx - 1);
    for (let j = 0; j < g.ny; j += step) js.push(j);
    if (js[js.length - 1] !== g.ny - 1) js.push(g.ny - 1);
    const Z = (i, j) => g.z[j * g.nx + i], X = i => BP.data.mx(g, i), Y = j => BP.data.my(g, j);
    const zr = st.zmin !== undefined && st.zmax !== undefined && st.zmax > st.zmin ? [st.zmin, st.zmax] : U.extent(g.z);
    const P3 = {};
    const proj = (i, j) => { const k = i + ',' + j; return P3[k] || (P3[k] = pd(X(i), Y(j), Z(i, j))); };
    const quads = [];
    for (let b = 0; b < js.length - 1; b++) for (let a = 0; a < is.length - 1; a++) {
      const i0 = is[a], i1 = is[a + 1], j0 = js[b], j1 = js[b + 1];
      const zs = [Z(i0, j0), Z(i1, j0), Z(i1, j1), Z(i0, j1)];
      if (!zs.every(isFinite)) continue;
      const q = [proj(i0, j0), proj(i1, j0), proj(i1, j1), proj(i0, j1)];
      const zm = (zs[0] + zs[1] + zs[2] + zs[3]) / 4;
      // shading: how much the (screen-space) quad faces the viewer, from the 2D cross product of its diagonals
      const ax = q[2][0] - q[0][0], ay = q[2][1] - q[0][1], bx = q[3][0] - q[1][0], by = q[3][1] - q[1][1];
      const area = Math.abs(ax * by - ay * bx) / 2, full = Math.hypot(ax, ay) * Math.hypot(bx, by) / 2 || 1;
      quads.push({ q, zm, depth: (q[0][2] + q[1][2] + q[2][2] + q[3][2]) / 4, shade: 0.72 + 0.28 * Math.min(1, area / full) });
    }
    quads.sort((a, b) => a.depth - b.depth);
    const mesh = st.mesh !== false && quads.length < 6000;
    for (const Q of quads) {
      let col = D.mapColor(st.colormap, Q.zm, zr[0], zr[1]);
      if (st.shade !== false) col = U.mix('#000000', col, Q.shade);
      const pts = Q.q.flatMap(p => [p[0], p[1]]);
      P.polyline(pts, { fill: col, fillOpacity: st.surfaceOpacity === undefined ? 1 : st.surfaceOpacity, stroke: mesh ? U.mix(col, '#000000', 0.35) : col, width: mesh ? 0.3 : 0.25, join: 'round' }, true);
    }
    const hs = Math.max(1, Math.round(Math.sqrt(is.length * js.length / 2500)));
    for (let b = 0; b < js.length; b += hs) for (let a = 0; a < is.length; a += hs) { const i = is[a], j = js[b], p = proj(i, j); if (isFinite(p[0])) hits.push({ x: p[0], y: p[1], i: j * g.nx + i, vx: X(i), vy: Y(j), label: 'x ' + U.fmt(X(i), 5) + ', y ' + U.fmt(Y(j), 5) + ', z ' + U.fmt(Z(i, j), 5) }); }
    void PT; void L; void cam;
  }

  /** The bars of a 3D bar plot: one per matrix cell, or per X, Y, Z point; widths a fraction (barWidth) of the spacing. */
  function barsOf(d, st) {
    const f = Math.min(1, Math.max(0.05, st.barWidth || 0.7)), out = [];
    if (d.matrix) {
      const m = d.matrix, dx = m.nx > 1 ? Math.abs(m.x1 - m.x0) / (m.nx - 1) : 1, dy = m.ny > 1 ? Math.abs(m.y1 - m.y0) / (m.ny - 1) : 1;
      for (let j = 0; j < m.ny; j++) for (let i = 0; i < m.nx; i++) { const z = m.z[j * m.nx + i]; if (isFinite(z)) out.push({ x: BP.data.mx(m, i), y: BP.data.my(m, j), z, hx: dx * f / 2, hy: dy * f / 2, i: j * m.nx + i }); }
      return out;
    }
    if (!(d.x && d.y && d.z)) return null;
    const spacing = v => { const u = [...new Set(v.filter(isFinite))].sort((a, b) => a - b); let s = Infinity; for (let k = 1; k < u.length; k++) s = Math.min(s, u[k] - u[k - 1]); return isFinite(s) && s > 0 ? s : (u.length ? Math.max(1, Math.abs(u[u.length - 1] - u[0]) / 10) : 1); };
    const sx = spacing(Array.from(d.x)), sy = spacing(Array.from(d.y));
    for (let i = 0; i < Math.min(d.x.length, d.y.length, d.z.length); i++) if (isFinite(d.x[i]) && isFinite(d.y[i]) && isFinite(d.z[i])) out.push({ x: d.x[i], y: d.y[i], z: d.z[i], hx: sx * f / 2, hy: sy * f / 2, i });
    return out;
  }
  /** 3D bars from the floor (or zero) to their height, coloured by height, far ones first. */
  function drawBars(P, it, pd, st, hits, R) {
    const U2 = BP.util, base = Math.min(R.z[1], Math.max(R.z[0], 0)), zs = it.bars.map(b => b.z), zr = st.zmin !== undefined && st.zmax !== undefined && st.zmax > st.zmin ? [st.zmin, st.zmax] : U2.extent(zs);
    const list = it.bars.map(b => {
      const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => [b.x + sx * b.hx, b.y + sy * b.hy]);
      const lo = c.map(q => pd(q[0], q[1], base)), hi = c.map(q => pd(q[0], q[1], b.z));
      const faces = [{ pts: hi, shade: 1 }, { pts: lo, shade: 0.5 }];
      for (let k = 0; k < 4; k++) faces.push({ pts: [lo[k], lo[(k + 1) % 4], hi[(k + 1) % 4], hi[k]], shade: k % 2 ? 0.68 : 0.82 });
      faces.forEach(f => { f.depth = f.pts.reduce((s, q) => s + q[2], 0) / 4; });
      faces.sort((a, b2) => a.depth - b2.depth);
      return { b, faces, depth: pd(b.x, b.y, (base + b.z) / 2)[2], top: pd(b.x, b.y, b.z) };
    });
    list.sort((a, b2) => a.depth - b2.depth);
    const mesh = st.mesh !== false;
    for (const L2 of list) {
      const col = st.colorByZ === false ? st.color : D.mapColor(st.colormap, L2.b.z, zr[0], zr[1]);
      for (const f of L2.faces) {
        const c = U2.mix('#000000', col, f.shade);
        P.polyline(f.pts.flatMap(q => [q[0], q[1]]), { fill: c, stroke: mesh ? U2.mix(c, '#000000', 0.35) : c, width: mesh ? 0.35 : 0.2, join: 'round' }, true);
      }
      hits.push({ x: L2.top[0], y: L2.top[1], i: L2.b.i, vx: L2.b.x, vy: L2.b.y, label: 'x ' + U2.fmt(L2.b.x, 5) + ', y ' + U2.fmt(L2.b.y, 5) + ', z ' + U2.fmt(L2.b.z, 5) });
    }
  }

  BP.plot3d = { draw, camera, H };
})(typeof window !== 'undefined' ? (window.BP = window.BP || {}) : (globalThis.BP = globalThis.BP || {}));
