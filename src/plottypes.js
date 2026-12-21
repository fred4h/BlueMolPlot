/* BlueMolPlot — plot types (BP.plottypes): how each kind of plot gets its data, how far it reaches on the axes, and
 * how it is drawn. Every draw function receives ctx = { P (painter), plot, d (data), ax, ay (axes with toPx),
 * frame, color, st (style with defaults), stack, off, bar, hits (points for the mouse), env, layer }.
 * Special layers (pie, polar, ternary, radar, 3D) are drawn by renderSpecial(). */
(function (BP) {
  'use strict';
  const U = BP.util, D = BP.draw;
  const S = () => BP.stats;

  // ---------------------------------------------------------------- data
  function colData(project, ref) {
    const c = BP.data.colOf(project, ref);
    return c ? { col: c, v: BP.data.numbers(c), text: c.type === 'text' ? c.data : null, name: BP.data.colLabel(c) } : null;
  }
  /** The numbers a plot needs, from its column references (or its matrix or function). */
  function resolve(project, plot, layer) {
    const dd = plot.data || {}, t = TYPES[plot.type];
    const out = { names: {} };
    if (dd.fn) {
      const lo = dd.range ? dd.range[0] : 0, hi = dd.range ? dd.range[1] : 10, n = Math.max(2, Math.min(20000, dd.n || 400));
      let f;
      try { f = BP.formula.makeFunction(dd.fn, ['x']); } catch (e) { return { error: e.message, x: new Float64Array(0), y: new Float64Array(0), names: {} }; }
      out.x = new Float64Array(n); out.y = new Float64Array(n);
      const logx = layer && layer.axes && layer.axes.x.scale === 'log10' && lo > 0;
      for (let i = 0; i < n; i++) { const x = logx ? lo * Math.pow(hi / lo, i / (n - 1)) : lo + (hi - lo) * i / (n - 1); out.x[i] = x; const y = f({ x }); out.y[i] = typeof y === 'number' ? y : NaN; }
      out.names.y = 'y = ' + dd.fn; out.n = n;
      return out;
    }
    if (dd.matrix) {
      const m = BP.data.win(project, dd.matrix);
      if (!m || m.kind !== 'matrix') return { error: 'The matrix of this plot no longer exists.', names: {} };
      out.matrix = m; out.names.z = m.zName || m.name;
      return out;
    }
    if (dd.cols && dd.cols.length) {
      out.cols = dd.cols.map(r => colData(project, r)).filter(Boolean).map(c => ({ name: c.col.longName || c.col.name, v: c.v, col: c.col }));
      if (!out.cols.length) return { error: 'The columns of this plot no longer exist.', names: {} };
    }
    const y = colData(project, dd.y);
    if (dd.y && !y) return { error: 'The column of this plot no longer exists.', names: {}, x: new Float64Array(0), y: new Float64Array(0) };
    if (y) { out.y = y.v; out.names.y = y.name; out.ycol = y.col; }
    const x = colData(project, dd.x);
    if (x && x.text) {
      // text X: categories, in the order they first appear
      const cats = [], idx = new Map();
      out.x = new Float64Array(x.text.length);
      x.text.forEach((s, i) => { const k = String(s); if (!idx.has(k)) { idx.set(k, cats.length + 1); cats.push(k); } out.x[i] = idx.get(k); });
      out.cats = cats; out.xtext = x.text; out.names.x = x.name;
    } else if (x) { out.x = x.v; out.names.x = x.name; out.xcol = x.col; }
    else if (out.y) { out.x = new Float64Array(out.y.length); for (let i = 0; i < out.y.length; i++) out.x[i] = i + 1; out.names.x = 'Row'; }
    for (const k of ['z', 'xErr', 'yErr', 'y2', 'size', 'color', 'x2', 'angle', 'mag']) { const c = colData(project, dd[k]); if (c) { out[k] = c.v; out.names[k] = c.name; } }
    const lab = BP.data.colOf(project, dd.label);
    if (lab) out.labels = lab.data.map(v => BP.data.cellText(lab, v));
    const g = BP.data.colOf(project, dd.group);
    if (g) { out.groups = g.data.map(v => BP.data.cellText(g, v)); out.names.group = BP.data.colLabel(g); }
    if (t && t.categorical && !out.cols) {
      // box, violin, interval: one group per column, or groups from a text column
      if (out.groups && out.y) { const map = new Map(); out.groups.forEach((gname, i) => { if (i >= out.y.length) return; if (!map.has(gname)) map.set(gname, []); map.get(gname).push(out.y[i]); }); out.cols = [...map].map(([name, v]) => ({ name, v: Float64Array.from(v) })); }
      else if (out.y) out.cols = [{ name: out.ycol ? out.ycol.longName || out.ycol.name : out.names.y, v: out.y }];
    }
    if (t && t.categorical && out.cols) out.cats = out.cols.map(c => c.name);
    out.n = out.y ? Math.min(out.y.length, out.x ? out.x.length : Infinity) : 0;
    return out;
  }
  const plotName = (project, p) => {
    if (p.name) return p.name;
    const t = TYPES[p.type];
    if (p.data && p.data.fn) return 'y = ' + p.data.fn;
    if (p.data && p.data.matrix) { const m = BP.data.win(project, p.data.matrix); return m ? (m.title || m.name) : 'Matrix'; }
    const c = BP.data.colOf(project, p.data && (p.data.y || (p.data.cols && p.data.cols[0])));
    return c ? (c.longName || c.name) : (t ? t.name : p.type);
  };

  // ---------------------------------------------------------------- style
  const DEF = { lineWidth: 1.2, lineStyle: 'solid', symbol: 'circle', symbolSize: 5, symbolFill: 'solid', opacity: 1, fillOpacity: 0.35, connect: 'straight', barWidth: 0.7, errCap: 3, colormap: 'viridis', levels: 10, labels: false, labelSize: 0, showPoints: false, whisker: 'iqr', bins: 0, normalize: 'count', curve: false, edge: true, mean: true, outliers: true, smooth: false, fillArea: false, baseline: 0, jitter: 0.3, sizeScale: 1, contourLines: true, contourFill: true, mesh: true };
  function style(p, color, env) {
    const t = TYPES[p.type] || {}, s = Object.assign({}, DEF, t.defaults || {}, p.style || {});
    s.color = color;
    s.fill = p.style && p.style.fill ? p.style.fill : color;
    s.lw = (s.lineWidth || 0) * (env ? env.ls : 1);
    s.ss = (s.symbolSize || 0) * (env ? Math.sqrt(env.ls) : 1);
    return s;
  }
  const lineStyle = (s, color) => ({ stroke: color || s.color, width: s.lw, dash: D.dashFor(s.lineStyle, s.lw), opacity: s.opacity, cap: 'round', join: 'round' });
  function drawSymbol(P, type, x, y, size, color, s, colorFill) {
    if (type === 'none' || !(size > 0)) return;
    if (s.symbolColor) color = s.symbolColor;   // symbols in a colour of their own (the line keeps its colour)
    const hollow = s.symbolFill === 'hollow', fillC = colorFill || color;
    const st = { fill: hollow ? (s.hollowBg || '#ffffff') : fillC, fillOpacity: hollow ? 1 : s.opacity, stroke: s.edge === false && !hollow ? 'none' : (s.symbolEdge || (hollow ? color : darker(fillC))), width: Math.max(0.4, size * 0.12), opacity: s.opacity };
    if (type === 'circle' || type === 'dot') { P.circle(x, y, type === 'dot' ? size / 4 : size / 2, st); return; }
    const path = D.symbolPath(type, x, y, size);
    if (!path) return;
    if (type === 'cross' || type === 'plus') P.path(path, { stroke: color, width: Math.max(0.6, size * 0.16), opacity: s.opacity });
    else P.path(path, st);
  }
  const darker = c => U.mix(c, '#000000', 0.35);

  // ---------------------------------------------------------------- geometry helpers
  /** Catmull-Rom spline through points as Bezier path commands (open curve). */
  function splinePath(px) {
    const cmds = [['M', px[0], px[1]]], n = px.length / 2;
    for (let i = 0; i < n - 1; i++) {
      const x0 = px[Math.max(0, i - 1) * 2], y0 = px[Math.max(0, i - 1) * 2 + 1], x1 = px[i * 2], y1 = px[i * 2 + 1], x2 = px[(i + 1) * 2], y2 = px[(i + 1) * 2 + 1];
      const x3 = px[Math.min(n - 1, i + 2) * 2], y3 = px[Math.min(n - 1, i + 2) * 2 + 1];
      cmds.push(['C', x1 + (x2 - x0) / 6, y1 + (y2 - y0) / 6, x2 - (x3 - x1) / 6, y2 - (y3 - y1) / 6, x2, y2]);
    }
    return cmds;
  }
  /** Step paths: 'stepH' goes horizontally first, 'stepV' vertically first, 'stepMid' changes half way. */
  function stepPoints(px, mode) {
    const o = [px[0], px[1]];
    for (let i = 2; i < px.length; i += 2) {
      const x0 = px[i - 2], y0 = px[i - 1], x1 = px[i], y1 = px[i + 1];
      if (mode === 'stepV') o.push(x0, y1, x1, y1);
      else if (mode === 'stepMid') { const xm = (x0 + x1) / 2; o.push(xm, y0, xm, y1, x1, y1); }
      else o.push(x1, y0, x1, y1);
    }
    return o;
  }
  /** Points to page coordinates in runs (broken at missing values); big runs are reduced to the minimum and maximum
   *  per half point of width, which looks the same and draws much faster. */
  function runs(ctx, xs, ys, base) {
    const { ax, ay, off } = ctx, out = [];
    let cur = [];
    const n = Math.min(xs.length, ys.length);
    for (let i = 0; i < n; i++) {
      const yv = base ? ys[i] + base[i] : ys[i];
      const X = ax.toPx(xs[i]) + (off ? off.dx : 0), Y = ay.toPx(yv) - (off ? off.dy : 0);
      if (!isFinite(X) || !isFinite(Y)) { if (cur.length) out.push(cur); cur = []; continue; }
      cur.push(X, Y, i);
    }
    if (cur.length) out.push(cur);
    return out.map(r => {
      const m = r.length / 3;
      if (m < 20000) { const p = new Array(m * 2), idx = new Array(m); for (let k = 0; k < m; k++) { p[2 * k] = r[3 * k]; p[2 * k + 1] = r[3 * k + 1]; idx[k] = r[3 * k + 2]; } return { p, idx }; }
      // min-max decimation (x sorted)
      const p = [], idx = [];
      let col = Math.round(r[0] * 2), mn = null, mx = null, first = null, last = null;
      const flush = () => { if (!first) return; const pts = [first, mn, mx, last].filter((v, j, a) => a.indexOf(v) === j).sort((a, b) => a[2] - b[2]); for (const q of pts) { p.push(q[0], q[1]); idx.push(q[2]); } };
      for (let k = 0; k < m; k++) {
        const q = [r[3 * k], r[3 * k + 1], r[3 * k + 2]], c = Math.round(q[0] * 2);
        if (c !== col) { flush(); col = c; mn = mx = first = last = q; continue; }
        if (!first) first = q;
        if (!mn || q[1] < mn[1]) mn = q;
        if (!mx || q[1] > mx[1]) mx = q;
        last = q;
      }
      flush();
      return { p, idx };
    });
  }
  function errorBars(ctx, xs, ys, base) {
    const { P, ax, ay, d, st } = ctx, cap = st.errCap, w = Math.max(0.5, st.lw * 0.8), col = st.errColor || st.color;
    const n = Math.min(xs.length, ys.length);
    for (let i = 0; i < n; i++) {
      const y = base ? ys[i] + base[i] : ys[i], X = ax.toPx(xs[i]), Y = ay.toPx(y);
      if (!isFinite(X) || !isFinite(Y)) continue;
      if (d.yErr && isFinite(d.yErr[i]) && d.yErr[i] !== 0) {
        const lo = ay.toPx(y - (st.errPlusOnly ? 0 : d.yErr[i])), hi = ay.toPx(y + d.yErr[i]);
        P.line(X, isFinite(lo) ? lo : Y, X, hi, { stroke: col, width: w });
        if (cap > 0) { if (isFinite(lo) && !st.errPlusOnly) P.line(X - cap, lo, X + cap, lo, { stroke: col, width: w }); P.line(X - cap, hi, X + cap, hi, { stroke: col, width: w }); }
      }
      if (d.xErr && isFinite(d.xErr[i]) && d.xErr[i] !== 0) {
        const lo = ax.toPx(xs[i] - d.xErr[i]), hi = ax.toPx(xs[i] + d.xErr[i]);
        P.line(isFinite(lo) ? lo : X, Y, hi, Y, { stroke: col, width: w });
        if (cap > 0) { if (isFinite(lo)) P.line(lo, Y - cap, lo, Y + cap, { stroke: col, width: w }); P.line(hi, Y - cap, hi, Y + cap, { stroke: col, width: w }); }
      }
    }
  }
  function dataLabels(ctx, xs, ys, base) {
    const { P, ax, ay, d, st, env } = ctx, sz = st.labelSize || env.fs * 0.75;
    for (let i = 0; i < Math.min(xs.length, ys.length); i++) {
      const y = base ? ys[i] + base[i] : ys[i], X = ax.toPx(xs[i]), Y = ay.toPx(y);
      if (!isFinite(X) || !isFinite(Y)) continue;
      const text = d.labels ? d.labels[i] : U.fmt(ys[i], 4);
      if (text) P.text(X, Y - sz * 0.6 - (st.ss || 0) / 2, text, { size: sz, family: env.fam, color: env.fg, anchor: 'middle' });
    }
  }
  /** Lines, symbols, error bars and labels of an XY plot. */
  function drawXY(ctx, opts) {
    const { P, d, st } = ctx;
    const base = ctx.stack ? ctx.stack.base : null, ys = ctx.stack ? Float64Array.from(d.y, (v, i) => (ctx.stack.top[i] - ctx.stack.base[i])) : d.y;
    const rs = runs(ctx, d.x, ys, base);
    const line = opts.line && st.lineStyle !== 'none' && st.lw > 0;
    if (opts.fill) {
      const stepped = /^step/.test(st.connect), bottom = ctx.frame.y + ctx.frame.h, dy = ctx.off ? ctx.off.dy : 0;
      const yb = v => { const y = ctx.ay.toPx(v) - dy; return isFinite(y) ? y : bottom; };
      for (const r of rs) {
        if (r.p.length < 4) continue;
        let lower;
        if (base) { const b = []; r.idx.forEach((i, k) => b.push(r.p[2 * k], yb(base[i]))); lower = stepped ? stepPoints(b, st.connect) : b; }
        else { const y0 = yb(st.baseline || 0); lower = [r.p[0], y0, r.p[r.p.length - 2], y0]; }
        const back = [];
        for (let k = lower.length - 2; k >= 0; k -= 2) back.push(['L', lower[k], lower[k + 1]]);
        const fillSt = { fill: st.fill, fillOpacity: st.fillOpacity };
        if (st.connect === 'spline' && r.p.length < 4000) P.path(splinePath(r.p).concat(back, [['Z']]), fillSt);
        else { const top = stepped ? stepPoints(r.p, st.connect) : r.p; P.polyline(top.concat(back.flatMap(c => [c[1], c[2]])), fillSt, true); }
      }
    }
    if (line) {
      const ls = lineStyle(st);
      for (const r of rs) {
        if (r.p.length < 4) continue;
        if (st.connect === 'spline' && r.p.length < 4000) P.path(splinePath(r.p), Object.assign({ fill: 'none' }, ls));
        else if (st.connect === 'stepH' || st.connect === 'stepV' || st.connect === 'stepMid') P.polyline(stepPoints(r.p, st.connect), ls);
        else P.polyline(r.p, ls);
      }
    }
    if (d.yErr || d.xErr) errorBars(ctx, d.x, ys, base);
    if (opts.drop) {
      for (const r of rs) for (let k = 0; k < r.idx.length; k++) { const b = ctx.ay.toPx(st.baseline || 0); P.line(r.p[2 * k], r.p[2 * k + 1], r.p[2 * k], isFinite(b) ? b : ctx.frame.y + ctx.frame.h, { stroke: st.color, width: st.lw, opacity: st.opacity }); }
    }
    if (opts.symbols && st.symbol !== 'none') {
      const many = rs.reduce((s, r) => s + r.idx.length, 0) > 50000;
      for (const r of rs) for (let k = 0; k < r.idx.length; k++) {
        const i = r.idx[k];
        let size = st.ss, fillC = null;
        if (opts.sizeBy && d.size) { const v = d.size[i]; if (!isFinite(v)) continue; size = opts.sizeBy(v); }
        if (opts.colorBy && d.color) { const v = d.color[i]; fillC = isFinite(v) ? opts.colorBy(v) : '#999999'; }
        if (many) P.rect(r.p[2 * k] - size / 4, r.p[2 * k + 1] - size / 4, size / 2, size / 2, { fill: fillC || st.color });
        else drawSymbol(P, st.symbol, r.p[2 * k], r.p[2 * k + 1], size, st.color, st, fillC);
      }
    }
    if (st.labels) dataLabels(ctx, d.x, ys, base);
    for (const r of rs) { const step = Math.max(1, Math.floor(r.idx.length / 5000)); for (let k = 0; k < r.idx.length; k += step) ctx.hits.push({ x: r.p[2 * k], y: r.p[2 * k + 1], i: r.idx[k], vx: d.x[r.idx[k]], vy: d.y[r.idx[k]] }); }
  }
  function rangeXY(d, p, layer, stack) {
    const r = { x: U.extent(d.x), y: stack ? U.extent(Array.from(stack.top).concat(Array.from(stack.base))) : U.extent(d.y) };
    if (d.yErr) { const lo = [], hi = []; for (let i = 0; i < d.y.length; i++) if (isFinite(d.y[i])) { const e = isFinite(d.yErr[i]) ? d.yErr[i] : 0; lo.push(d.y[i] - e); hi.push(d.y[i] + e); } const a = U.extent(lo), b = U.extent(hi); r.y = [Math.min(r.y[0], a[0]), Math.max(r.y[1], b[1])]; }
    if (d.xErr) { const lo = [], hi = []; for (let i = 0; i < d.x.length; i++) if (isFinite(d.x[i])) { const e = isFinite(d.xErr[i]) ? d.xErr[i] : 0; lo.push(d.x[i] - e); hi.push(d.x[i] + e); } const a = U.extent(lo), b = U.extent(hi); r.x = [Math.min(r.x[0], a[0]), Math.max(r.x[1], b[1])]; }
    if (d.y2) { const e = U.extent(d.y2); r.y = [Math.min(r.y[0], e[0]), Math.max(r.y[1], e[1])]; }
    // the values closest to zero on each side, for log and reciprocal axes: [largest negative, smallest positive]
    r.near = { x: nearZero([d.x]), y: nearZero(stack ? [stack.top] : [d.y, d.y2]) };
    return r;
  }
  function nearZero(arrays) {
    let neg = -Infinity, pos = Infinity;
    for (const a of arrays) if (a) for (let i = 0; i < a.length; i++) { const v = a[i]; if (v > 0) { if (v < pos) pos = v; } else if (v < 0 && v > neg) neg = v; }
    return [neg, pos];
  }

  // ---------------------------------------------------------------- bars
  function barGeom(ctx) {
    const { d, st, bar } = ctx, xs = d.x, n = xs.length;
    // the smallest distance between neighbouring x values sets the slot width
    let minDx = Infinity;
    const sorted = Array.from(xs).filter(isFinite).sort((a, b) => a - b);
    for (let i = 1; i < sorted.length; i++) if (sorted[i] > sorted[i - 1]) minDx = Math.min(minDx, sorted[i] - sorted[i - 1]);
    if (!isFinite(minDx)) minDx = 1;
    const slot = minDx * (st.barWidth || 0.7), each = slot / (bar ? bar.n : 1), shift = bar ? -slot / 2 + each * (bar.i + 0.5) : 0;
    return { each, shift, n };
  }
  function drawBars(ctx, horizontal) {
    const { P, d, st, ax, ay } = ctx, g = barGeom(ctx), stk = ctx.stack;
    const valA = horizontal ? ax : ay, posA = horizontal ? ay : ax;
    const n = Math.min(d.x.length, d.y.length);
    for (let i = 0; i < n; i++) {
      const xv = d.x[i];
      let lo = stk ? stk.base[i] : (st.baseline || 0), hi = stk ? stk.top[i] : d.y[i];
      if (d.y2 && ctx.plot.type === 'floating') { lo = d.y[i]; hi = d.y2[i]; if (!isFinite(lo)) continue; }   // no low end: no bar (not one from the frame's edge)
      if (!isFinite(xv) || !isFinite(hi)) continue;
      const p0 = posA.toPx(xv + g.shift - g.each / 2), p1 = posA.toPx(xv + g.shift + g.each / 2);
      let v0 = valA.toPx(lo), v1 = valA.toPx(hi);
      if (!isFinite(v0)) v0 = horizontal ? ctx.frame.x : ctx.frame.y + ctx.frame.h;
      if (!isFinite(p0) || !isFinite(p1) || !isFinite(v1)) continue;
      const fillC = st.colorByPoint ? ctx.env.palette[i % ctx.env.palette.length] : st.fill;
      const r = horizontal ? { x: Math.min(v0, v1), y: Math.min(p0, p1), w: Math.abs(v1 - v0), h: Math.abs(p1 - p0) } : { x: Math.min(p0, p1), y: Math.min(v0, v1), w: Math.abs(p1 - p0), h: Math.abs(v1 - v0) };
      P.rect(r.x, r.y, r.w, r.h, { fill: fillC, fillOpacity: st.barOpacity === undefined ? 1 : st.barOpacity, stroke: st.edge ? darker(fillC) : 'none', width: Math.max(0.4, st.lw * 0.6) });
      const cx = horizontal ? v1 : (p0 + p1) / 2, cy = horizontal ? (p0 + p1) / 2 : v1;
      ctx.hits.push({ x: cx, y: cy, i, vx: xv, vy: d.y[i], r });
      if (d.yErr && isFinite(d.yErr[i]) && d.yErr[i] !== 0) {
        // along the value axis: up and down for columns, left and right for horizontal bars
        const e0 = valA.toPx(hi - (st.errPlusOnly ? 0 : d.yErr[i])), e1 = valA.toPx(hi + d.yErr[i]), cap = Math.min(st.errCap, (horizontal ? r.h : r.w) / 3), col = st.errColor || '#000000', ew = Math.max(0.5, st.lw * 0.7);
        if (horizontal) {
          if (isFinite(e1)) { P.line(isFinite(e0) ? e0 : v1, cy, e1, cy, { stroke: col, width: ew }); P.line(e1, cy - cap, e1, cy + cap, { stroke: col, width: ew }); }
          if (!st.errPlusOnly && isFinite(e0)) P.line(e0, cy - cap, e0, cy + cap, { stroke: col, width: ew });
        } else {
          if (isFinite(e1)) { P.line(cx, isFinite(e0) ? e0 : v1, cx, e1, { stroke: col, width: ew }); P.line(cx - cap, e1, cx + cap, e1, { stroke: col, width: ew }); }
          if (!st.errPlusOnly && isFinite(e0)) P.line(cx - cap, e0, cx + cap, e0, { stroke: col, width: ew });
        }
      }
      if (st.labels) { const txt = d.labels ? d.labels[i] : U.fmt(d.y[i], 4), sz = st.labelSize || ctx.env.fs * 0.75; if (horizontal) P.text(v1 + 2, cy, txt, { size: sz, family: ctx.env.fam, color: ctx.env.fg, base: 'middle' }); else P.text(cx, v1 - 3, txt, { size: sz, family: ctx.env.fam, color: ctx.env.fg, anchor: 'middle' }); }
    }
  }
  function rangeBars(d, p, layer, stack, horizontal) {
    let y = stack ? U.extent(Array.from(stack.top).concat(Array.from(stack.base))) : U.extent(d.y);
    if (d.y2) { const e = U.extent(d.y2); y = [Math.min(y[0], e[0]), Math.max(y[1], e[1])]; }
    if (d.yErr) {
      const plusOnly = p.style && p.style.errPlusOnly, ends = [];
      for (let i = 0; i < d.y.length; i++) {
        const tip = stack ? stack.top[i] : d.y2 && p.type === 'floating' ? d.y2[i] : d.y[i], e = d.yErr[i];
        if (isFinite(tip) && isFinite(e)) { ends.push(tip + e); if (!plusOnly) ends.push(tip - e); }
      }
      const e = U.extent(ends);
      if (e[0] <= e[1]) y = [Math.min(y[0], e[0]), Math.max(y[1], e[1])];
    }
    const base = (p.style && p.style.baseline) || 0;
    if (p.type !== 'floating') y = [Math.min(y[0], base), Math.max(y[1], base)];
    const xs = U.extent(d.x), sorted = Array.from(d.x).filter(isFinite).sort((a, b) => a - b);
    let minDx = Infinity;
    for (let i = 1; i < sorted.length; i++) if (sorted[i] > sorted[i - 1]) minDx = Math.min(minDx, sorted[i] - sorted[i - 1]);
    if (!isFinite(minDx)) minDx = 1;
    const x = [xs[0] - minDx * 0.5, xs[1] + minDx * 0.5];
    return horizontal ? { x: y, y: x } : { x, y };
  }

  // ---------------------------------------------------------------- statistical plots
  function boxStats(v, whisker) {
    const s = Array.from(v).filter(isFinite).sort((a, b) => a - b), n = s.length;
    if (!n) return null;
    const q = p => S().quantile(s, p), q1 = q(0.25), q3 = q(0.75), iqr = q3 - q1;
    let lo, hi;
    if (whisker === 'minmax') { lo = s[0]; hi = s[n - 1]; }
    else if (whisker === 'p5') { lo = q(0.05); hi = q(0.95); }
    else if (whisker === 'p10') { lo = q(0.1); hi = q(0.9); }
    else if (whisker === 'sd') { const m = s.reduce((a, b) => a + b, 0) / n, sd = Math.sqrt(s.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, n - 1)); lo = m - sd; hi = m + sd; }
    else { lo = s.find(x => x >= q1 - 1.5 * iqr); hi = s.slice().reverse().find(x => x <= q3 + 1.5 * iqr); }
    return { n, s, q1, med: q(0.5), q3, lo, hi, mean: s.reduce((a, b) => a + b, 0) / n, outliers: s.filter(x => x < lo || x > hi) };
  }
  function categoricalRange(d) {
    const k = d.cols ? d.cols.length : 0, all = [];
    if (d.cols) for (const c of d.cols) for (const v of c.v) if (isFinite(v)) all.push(v);
    return { x: [0.5, k + 0.5], y: U.extent(all) };
  }
  /** Position of category k (1-based) for grouped box plots of several plots in one layer. */
  function catPos(ctx, k) {
    const L = ctx.layer, same = L.plots.filter(p => p.visible !== false && TYPES[p.type] && TYPES[p.type].categorical), n = same.length, i = same.indexOf(ctx.plot);
    const w = 0.8 / Math.max(1, n);
    return { x: k - 0.4 + w * (i + 0.5), w: w * (ctx.st.boxWidth || 0.8) };
  }
  function drawBox(ctx) {
    const { P, d, st, ax, ay } = ctx;
    d.cols.forEach((c, j) => {
      const b = boxStats(c.v, st.whisker);
      if (!b) return;
      const pos = catPos(ctx, j + 1), x0 = ax.toPx(pos.x - pos.w / 2), x1 = ax.toPx(pos.x + pos.w / 2), xm = (x0 + x1) / 2;
      const fill = st.colorByPoint ? ctx.env.palette[j % ctx.env.palette.length] : st.fill;
      const line = { stroke: st.boxLine || darker(fill), width: Math.max(0.6, st.lw * 0.8) };
      P.line(xm, ay.toPx(b.lo), xm, ay.toPx(b.q1), line); P.line(xm, ay.toPx(b.q3), xm, ay.toPx(b.hi), line);
      const cw = (x1 - x0) * 0.25;
      P.line(xm - cw, ay.toPx(b.lo), xm + cw, ay.toPx(b.lo), line); P.line(xm - cw, ay.toPx(b.hi), xm + cw, ay.toPx(b.hi), line);
      P.rect(x0, ay.toPx(b.q3), x1 - x0, ay.toPx(b.q1) - ay.toPx(b.q3), Object.assign({ fill, fillOpacity: st.fillOpacity }, line));
      P.line(x0, ay.toPx(b.med), x1, ay.toPx(b.med), { stroke: line.stroke, width: line.width * 1.8 });
      if (st.mean) drawSymbol(P, 'square', xm, ay.toPx(b.mean), Math.max(3, st.ss * 0.8), line.stroke, { symbolFill: 'hollow', opacity: 1 });
      if (st.outliers) for (const o of b.outliers) drawSymbol(P, 'circle', xm, ay.toPx(o), Math.max(2.5, st.ss * 0.7), line.stroke, { symbolFill: 'hollow', opacity: 1 });
      if (st.showPoints) jitterPoints(ctx, c.v, pos, fill);
      ctx.hits.push({ x: xm, y: ay.toPx(b.med), i: j, vx: j + 1, vy: b.med, label: c.name + ': median ' + U.fmt(b.med, 5) + ', Q1 ' + U.fmt(b.q1, 5) + ', Q3 ' + U.fmt(b.q3, 5) + ', n = ' + b.n });
    });
  }
  function jitterPoints(ctx, v, pos, color) {
    const { P, ax, ay, st } = ctx;
    let seed = 12345;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (const y of v) { if (!isFinite(y)) continue; const x = ax.toPx(pos.x + (rnd() - 0.5) * pos.w * st.jitter * 2); drawSymbol(P, st.symbol === 'none' ? 'circle' : st.symbol, x, ay.toPx(y), Math.max(2, st.ss * 0.65), darker(color), Object.assign({}, st, { opacity: 0.75 })); }
  }
  function drawViolin(ctx) {
    const { P, d, st, ax, ay } = ctx;
    d.cols.forEach((c, j) => {
      const v = Array.from(c.v).filter(isFinite);
      if (v.length < 2) return;
      const k = S().kde(v, { points: 80 }), mx = Math.max(...k.y), pos = catPos(ctx, j + 1), half = pos.w / 2;
      const fill = st.colorByPoint ? ctx.env.palette[j % ctx.env.palette.length] : st.fill, poly = [];
      for (let i = 0; i < k.x.length; i++) poly.push(ax.toPx(pos.x + k.y[i] / mx * half), ay.toPx(k.x[i]));
      for (let i = k.x.length - 1; i >= 0; i--) poly.push(ax.toPx(pos.x - k.y[i] / mx * half), ay.toPx(k.x[i]));
      P.polyline(poly, { fill, fillOpacity: st.fillOpacity, stroke: darker(fill), width: Math.max(0.6, st.lw * 0.8) }, true);
      const b = boxStats(v, 'iqr'), xm = ax.toPx(pos.x), bw = Math.max(2, (ax.toPx(pos.x + half) - xm) * 0.12);
      P.line(xm, ay.toPx(b.lo), xm, ay.toPx(b.hi), { stroke: '#333333', width: 0.8 });
      P.rect(xm - bw, ay.toPx(b.q3), bw * 2, ay.toPx(b.q1) - ay.toPx(b.q3), { fill: '#333333' });
      P.circle(xm, ay.toPx(b.med), bw * 0.8, { fill: '#ffffff' });
      if (st.showPoints) jitterPoints(ctx, v, pos, fill);
      ctx.hits.push({ x: xm, y: ay.toPx(b.med), i: j, vx: j + 1, vy: b.med, label: c.name + ': median ' + U.fmt(b.med, 5) + ', n = ' + b.n });
    });
  }
  function drawInterval(ctx) {
    const { P, d, st, ax, ay } = ctx, kind = st.interval || 'sd';
    d.cols.forEach((c, j) => {
      const v = Array.from(c.v).filter(isFinite);
      if (!v.length) return;
      const ds = S().describe(v), pos = catPos(ctx, j + 1), xm = ax.toPx(pos.x);
      const e = kind === 'se' ? ds.se : kind === 'ci' ? (ds.ci95[1] - ds.mean) : ds.sd;
      if (st.showPoints) jitterPoints(ctx, v, pos, st.fill);
      const y0 = ay.toPx(ds.mean - e), y1 = ay.toPx(ds.mean + e), cap = Math.max(3, (ax.toPx(pos.x + pos.w / 2) - xm) * 0.4);
      P.line(xm, y0, xm, y1, { stroke: st.color, width: st.lw * 1.2 });
      P.line(xm - cap, y0, xm + cap, y0, { stroke: st.color, width: st.lw * 1.2 }); P.line(xm - cap, y1, xm + cap, y1, { stroke: st.color, width: st.lw * 1.2 });
      P.line(xm - cap * 1.6, ay.toPx(ds.mean), xm + cap * 1.6, ay.toPx(ds.mean), { stroke: st.color, width: st.lw * 2 });
      ctx.hits.push({ x: xm, y: ay.toPx(ds.mean), i: j, vx: j + 1, vy: ds.mean, label: c.name + ': mean ' + U.fmt(ds.mean, 5) + ' ± ' + U.fmt(e, 4) + ' (' + kind.toUpperCase() + '), n = ' + ds.n });
    });
  }
  /** Histogram bins of a plot (cached on the data object). */
  function bins(d, st) {
    if (d._bins) return d._bins;
    const h = S().histogram(d.y, { bins: st.bins > 0 ? st.bins : undefined, width: st.binWidth > 0 ? st.binWidth : undefined, method: st.binMethod });
    const n = h.counts.reduce((a, b) => a + b, 0), w = h.edges[1] - h.edges[0];
    const scale = st.normalize === 'density' ? 1 / (n * w) : st.normalize === 'percent' ? 100 / n : st.normalize === 'probability' ? 1 / n : 1;
    let vals = h.counts.map(c => c * scale);
    // cumulative: a density adds up bin areas (density × width), so that it ends at 1
    if (st.cumulative) { let acc = 0; vals = vals.map(v => (acc += st.normalize === 'density' ? v * w : v)); }
    return (d._bins = { edges: h.edges, vals, n, w, scale });
  }
  function drawHistogram(ctx) {
    const { P, d, st, ax, ay } = ctx, b = bins(d, st);
    const y0 = ay.toPx(0);
    b.vals.forEach((v, i) => {
      const x0 = ax.toPx(b.edges[i]), x1 = ax.toPx(b.edges[i + 1]), y1 = ay.toPx(v);
      if (!isFinite(x0) || !isFinite(x1) || !isFinite(y1)) return;
      P.rect(x0, Math.min(y0, y1), x1 - x0, Math.abs(y1 - y0), { fill: st.fill, fillOpacity: st.barOpacity === undefined ? 0.85 : st.barOpacity, stroke: st.edge ? darker(st.fill) : 'none', width: 0.5 });
      ctx.hits.push({ x: (x0 + x1) / 2, y: y1, i, vx: (b.edges[i] + b.edges[i + 1]) / 2, vy: v, label: 'bin ' + U.fmt(b.edges[i], 5) + ' – ' + U.fmt(b.edges[i + 1], 5) + ': ' + U.fmt(v, 5), r: { x: x0, y: Math.min(y0, y1), w: x1 - x0, h: Math.abs(y1 - y0) } });
    });
    let par = null;
    if (st.curve && !st.cumulative) { try { par = S().fitDistribution(st.curveDist || 'normal', Array.from(d.y).filter(isFinite)); } catch (e) { par = null; } }   // data the distribution cannot fit: no curve
    if (par) {
      const D2 = S().DIST[st.curveDist || 'normal'], pts = [];
      const lo = b.edges[0], hi = b.edges[b.edges.length - 1];
      for (let k = 0; k <= 200; k++) { const xv = lo + (hi - lo) * k / 200, dens = D2.pdf(xv, ...par); pts.push(ax.toPx(xv), ay.toPx(dens * b.n * b.w * b.scale)); }
      P.polyline(pts.filter(isFinite).length === pts.length ? pts : pts.map(v => (isFinite(v) ? v : 0)), { stroke: st.curveColor || '#d62728', width: st.lw * 1.2 });
    }
  }
  function drawQQ(ctx) {
    const { P, d, st, ax, ay } = ctx, s = Array.from(d.y).filter(isFinite).sort((a, b) => a - b), n = s.length;
    if (n < 2) return;
    const m = s.reduce((a, b) => a + b, 0) / n, sd = Math.sqrt(s.reduce((a, b) => a + (b - m) ** 2, 0) / (n - 1));
    const zs = s.map((_, i) => S().qnorm((i + 1 - 0.375) / (n + 0.25)));
    P.line(ax.toPx(zs[0]), ay.toPx(m + sd * zs[0]), ax.toPx(zs[n - 1]), ay.toPx(m + sd * zs[n - 1]), { stroke: st.refColor || '#d62728', width: st.lw, dash: D.dashFor('dash', st.lw) });
    for (let i = 0; i < n; i++) { const X = ax.toPx(zs[i]), Y = ay.toPx(s[i]); drawSymbol(P, st.symbol, X, Y, st.ss, st.color, st); ctx.hits.push({ x: X, y: Y, i, vx: zs[i], vy: s[i] }); }
  }
  function drawECDF(ctx) {
    const { P, d, st, ax, ay } = ctx, s = Array.from(d.y).filter(isFinite).sort((a, b) => a - b), n = s.length;
    if (!n) return;
    const pts = [ax.toPx(s[0]), ay.toPx(0)];
    s.forEach((v, i) => { const X = ax.toPx(v); pts.push(X, ay.toPx(i / n), X, ay.toPx((i + 1) / n)); ctx.hits.push({ x: X, y: ay.toPx((i + 1) / n), i, vx: v, vy: (i + 1) / n }); });
    pts.push(ax.toPx(s[n - 1]) + 8, ay.toPx(1));
    P.polyline(pts, lineStyle(st));
  }
  function drawKDE(ctx) {
    const { P, d, st, ax, ay } = ctx, k = S().kde(d.y, { bw: st.bandwidth, points: 300 }), pts = [];
    for (let i = 0; i < k.x.length; i++) pts.push(ax.toPx(k.x[i]), ay.toPx(k.y[i]));
    if (st.fillArea) { const poly = pts.slice(); poly.push(pts[pts.length - 2], ay.toPx(0), pts[0], ay.toPx(0)); P.polyline(poly, { fill: st.fill, fillOpacity: st.fillOpacity }, true); }
    P.polyline(pts, lineStyle(st));
    for (let i = 0; i < k.x.length; i += 3) ctx.hits.push({ x: pts[2 * i], y: pts[2 * i + 1], i, vx: k.x[i], vy: k.y[i] });
  }

  // ---------------------------------------------------------------- maps: heatmap, contour, vectors
  // Gridding scattered points takes a while (up to a second for 20 000 points) and a graph is drawn often (ranges,
  // drawing, colour scale, every change): the last few grids are kept, keyed by the settings and a hash of the data.
  const gridMemo = [], f64 = new Float64Array(1), u32 = new Uint32Array(f64.buffer);
  function dataHash(arrays) {
    let a = 0x811c9dc5, b = 0x9e3779b9;
    for (const arr of arrays) for (let i = 0; i < arr.length; i++) {
      f64[0] = arr[i];
      a = Math.imul(a ^ u32[0], 16777619); a = Math.imul(a ^ u32[1], 16777619);
      b = Math.imul(b ^ u32[1], 0x85ebca6b); b = Math.imul(b ^ u32[0], 0xc2b2ae35); b ^= b >>> 13;
    }
    return (a >>> 0).toString(36) + '.' + (b >>> 0).toString(36);
  }
  /** A regular grid for a plot: its matrix, or X, Y, Z columns gridded (st.gridN points a side, st.gridMethod). */
  function gridOf(d, st) {
    st = st || {};
    if (d.matrix) { const m = d.matrix; return { nx: m.nx, ny: m.ny, x0: m.x0, x1: m.x1, y0: m.y0, y1: m.y1, z: m.z }; }
    if (!(d.x && d.y && d.z)) return null;
    const o = { method: st.gridMethod === 'idw' ? 'idw' : 'plane' };
    if (st.gridN) { o.nx = st.gridN; o.ny = st.gridN; }
    const key = o.method + ':' + (o.nx || 0) + ':' + d.x.length + ':' + d.y.length + ':' + d.z.length + ':' + dataHash([d.x, d.y, d.z]);
    const hit = gridMemo.find(e => e.key === key);
    if (hit) return hit.grid;
    const grid = BP.data.xyzToMatrix(d.x, d.y, d.z, o);
    gridMemo.unshift({ key, grid });
    if (gridMemo.length > 6) gridMemo.pop();
    return grid;
  }
  /** The colour scale's range: the limits the user set (either or both), the data for the rest. */
  function colourRange(ext, st) {
    const a = Number.isFinite(st.zmin), b = Number.isFinite(st.zmax);
    let lo = a ? st.zmin : ext[0], hi = b ? st.zmax : ext[1];
    if (!(hi > lo)) {
      if (a && b) return ext;   // limits the wrong way round: the data's
      if (a && !b) hi = lo + (Math.abs(lo) || 1);
      else if (b && !a) lo = hi - (Math.abs(hi) || 1);
      else return ext;
    }
    return [lo, hi];
  }
  const zRange = (g, st) => colourRange(U.extent(g.z), st);
  function drawHeatmap(ctx) {
    const { P, d, st, ax, ay } = ctx, g = gridOf(d, st);
    if (!g) return;
    if (truePicture(d, st)) {
      // an imported colour picture: its own colours
      const pic = BP.image.pictureRGBA(d.matrix.picture), img = { width: pic.w, height: pic.h, data: pic.rgba };
      const dx = g.nx > 1 ? (g.x1 - g.x0) / (g.nx - 1) : 1, dy = g.ny > 1 ? (g.y1 - g.y0) / (g.ny - 1) : 1;
      const X0 = ax.toPx(g.x0 - dx / 2), X1 = ax.toPx(g.x1 + dx / 2), Y0 = ay.toPx(g.y1 + dy / 2), Y1 = ay.toPx(g.y0 - dy / 2);
      P.image(Math.min(X0, X1), Math.min(Y0, Y1), Math.abs(X1 - X0), Math.abs(Y1 - Y0), img, !!st.smooth);
      hitsGrid(ctx, g);
      return;
    }
    const [lo, hi] = zRange(g, st), L = D.lut(st.colormap), img = { width: g.nx, height: g.ny, data: new Uint8Array(g.nx * g.ny * 4) };
    for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) {
      const v = g.z[j * g.nx + i], o = ((g.ny - 1 - j) * g.nx + i) * 4;
      if (!isFinite(v)) { img.data[o + 3] = 0; continue; }
      let t = hi > lo ? (v - lo) / (hi - lo) : 0.5;
      if (st.levelsDiscrete) t = Math.min(st.levels - 1, Math.floor(t * st.levels)) / Math.max(1, st.levels - 1);
      const c = L[Math.max(0, Math.min(255, Math.round(t * 255)))];
      img.data[o] = c[0]; img.data[o + 1] = c[1]; img.data[o + 2] = c[2]; img.data[o + 3] = 255;
    }
    const dx = g.nx > 1 ? (g.x1 - g.x0) / (g.nx - 1) : 1, dy = g.ny > 1 ? (g.y1 - g.y0) / (g.ny - 1) : 1;
    const X0 = ax.toPx(g.x0 - dx / 2), X1 = ax.toPx(g.x1 + dx / 2), Y0 = ay.toPx(g.y1 + dy / 2), Y1 = ay.toPx(g.y0 - dy / 2);
    P.image(Math.min(X0, X1), Math.min(Y0, Y1), Math.abs(X1 - X0), Math.abs(Y1 - Y0), img, !!st.smooth);
    hitsGrid(ctx, g);
  }
  function hitsGrid(ctx, g) {
    const step = Math.max(1, Math.round(Math.sqrt(g.nx * g.ny / 3000)));
    for (let j = 0; j < g.ny; j += step) for (let i = 0; i < g.nx; i += step) { const x = BP.data.mx(g, i), y = BP.data.my(g, j); ctx.hits.push({ x: ctx.ax.toPx(x), y: ctx.ay.toPx(y), i: j * g.nx + i, vx: x, vy: y, label: 'x ' + U.fmt(x, 5) + ', y ' + U.fmt(y, 5) + ', z ' + U.fmt(g.z[j * g.nx + i], 5) }); }
  }
  /** Contour levels for a z range. */
  function levelsOf(lo, hi, st) {
    if (Array.isArray(st.levelValues) && st.levelValues.length) return st.levelValues.slice();
    const n = Math.max(2, st.levels || 10), step = BP.graph.niceNum((hi - lo) / n, true), out = [];
    for (let v = Math.ceil(lo / step) * step; v < hi; v += step) out.push(+v.toPrecision(12));
    return out;
  }
  /** Marching squares: line segments of the level set z = c on the grid. */
  function contourSegments(g, c) {
    const segs = [], Z = (i, j) => g.z[j * g.nx + i], X = i => BP.data.mx(g, i), Y = j => BP.data.my(g, j);
    for (let j = 0; j < g.ny - 1; j++) for (let i = 0; i < g.nx - 1; i++) {
      const z0 = Z(i, j), z1 = Z(i + 1, j), z2 = Z(i + 1, j + 1), z3 = Z(i, j + 1);
      if (!isFinite(z0) || !isFinite(z1) || !isFinite(z2) || !isFinite(z3)) continue;
      const k = (z0 > c ? 1 : 0) | (z1 > c ? 2 : 0) | (z2 > c ? 4 : 0) | (z3 > c ? 8 : 0);
      if (k === 0 || k === 15) continue;
      const e = [
        () => [X(i) + (c - z0) / (z1 - z0) * (X(i + 1) - X(i)), Y(j)], () => [X(i + 1), Y(j) + (c - z1) / (z2 - z1) * (Y(j + 1) - Y(j))],
        () => [X(i) + (c - z3) / (z2 - z3) * (X(i + 1) - X(i)), Y(j + 1)], () => [X(i), Y(j) + (c - z0) / (z3 - z0) * (Y(j + 1) - Y(j))]];
      const T = { 1: [[0, 3]], 2: [[0, 1]], 3: [[1, 3]], 4: [[1, 2]], 5: [[0, 1], [2, 3]], 6: [[0, 2]], 7: [[2, 3]], 8: [[2, 3]], 9: [[0, 2]], 10: [[0, 3], [1, 2]], 11: [[1, 2]], 12: [[1, 3]], 13: [[0, 1]], 14: [[0, 3]] }[k];
      for (const [a, b] of T) segs.push(e[a](), e[b]());
    }
    return segs;
  }
  function drawContour(ctx) {
    const { P, d, st, ax, ay } = ctx, g = gridOf(d, st);
    if (!g) return;
    const [lo, hi] = zRange(g, st), lv = levelsOf(lo, hi, st);
    if (st.contourFill !== false) {
      // filled bands: the grid resampled finely, each value coloured by its band
      const f = Math.max(1, Math.min(6, Math.floor(400 / Math.max(g.nx, g.ny)))), nx = (g.nx - 1) * f + 1, ny = (g.ny - 1) * f + 1;
      const zz = new Array(nx * ny);
      for (let J = 0; J < ny; J++) for (let I = 0; I < nx; I++) {
        const fi = I / f, fj = J / f, i = Math.min(g.nx - 2, Math.floor(fi)), j = Math.min(g.ny - 2, Math.floor(fj)), u = fi - i, v = fj - j;
        const z00 = g.z[j * g.nx + i], z10 = g.z[j * g.nx + i + 1], z01 = g.z[(j + 1) * g.nx + i], z11 = g.z[(j + 1) * g.nx + i + 1];
        zz[J * nx + I] = g.nx < 2 || g.ny < 2 ? g.z[0] : z00 * (1 - u) * (1 - v) + z10 * u * (1 - v) + z01 * (1 - u) * v + z11 * u * v;
      }
      const edges = [lo].concat(lv.filter(v => v > lo && v < hi), [hi]);
      const band = v => { let k = 0; while (k < edges.length - 2 && v >= edges[k + 1]) k++; return k; };
      const L = D.lut(st.colormap), nb = edges.length - 1, img = { width: nx, height: ny, data: new Uint8Array(nx * ny * 4) };
      for (let J = 0; J < ny; J++) for (let I = 0; I < nx; I++) {
        const v = zz[J * nx + I], o = ((ny - 1 - J) * nx + I) * 4;
        if (!isFinite(v)) continue;
        const c = L[Math.round(nb > 1 ? band(v) / (nb - 1) * 255 : 128)];
        img.data[o] = c[0]; img.data[o + 1] = c[1]; img.data[o + 2] = c[2]; img.data[o + 3] = 255;
      }
      const X0 = ax.toPx(g.x0), X1 = ax.toPx(g.x1), Y0 = ay.toPx(g.y1), Y1 = ay.toPx(g.y0);
      P.image(Math.min(X0, X1), Math.min(Y0, Y1), Math.abs(X1 - X0), Math.abs(Y1 - Y0), img, false);
    }
    if (st.contourLines !== false) {
      for (const c of lv) {
        const segs = contourSegments(g, c), lc = st.lineColor || (st.contourFill !== false ? '#000000' : D.mapColor(st.colormap, c, lo, hi));
        for (let k = 0; k < segs.length; k += 2) P.line(ax.toPx(segs[k][0]), ay.toPx(segs[k][1]), ax.toPx(segs[k + 1][0]), ay.toPx(segs[k + 1][1]), { stroke: lc, width: Math.max(0.3, st.lw * 0.5), opacity: 0.85 });
      }
    }
    hitsGrid(ctx, g);
  }
  function drawVector(ctx) {
    const { P, d, st, ax, ay, frame } = ctx, n = d.x.length, col = st.color, w = Math.max(0.5, st.lw * 0.8);
    // magnitudes are scaled so that the longest arrow is about the spacing of the points
    let mmax = 1e-300;
    if (d.mag) for (let i = 0; i < d.mag.length; i++) { const v = Math.abs(d.mag[i]); if (v > mmax && v < Infinity) mmax = v; }
    else mmax = 1;
    const sc = (st.vectorScale || 1) * 0.9 * Math.sqrt(frame.w * frame.h / Math.max(1, n)) / mmax / ctx.env.fs;
    for (let i = 0; i < n; i++) {
      const X = ax.toPx(d.x[i]), Y = ay.toPx(d.y[i]);
      let X2, Y2;
      if (d.x2 && d.y2) { X2 = ax.toPx(d.x2[i]); Y2 = ay.toPx(d.y2[i]); }
      else if (d.angle && d.mag) { const a = d.angle[i] * Math.PI / 180, m = d.mag[i] * sc * ctx.env.fs; X2 = X + m * Math.cos(a); Y2 = Y - m * Math.sin(a); }
      else continue;
      if (![X, Y, X2, Y2].every(isFinite)) continue;
      P.line(X, Y, X2, Y2, { stroke: col, width: w });
      const ang = Math.atan2(Y2 - Y, X2 - X), hl = Math.max(3, w * 4), hw = hl * 0.4;
      P.path([['M', X2, Y2], ['L', X2 - hl * Math.cos(ang) + hw * Math.sin(ang), Y2 - hl * Math.sin(ang) - hw * Math.cos(ang)], ['L', X2 - hl * Math.cos(ang) - hw * Math.sin(ang), Y2 - hl * Math.sin(ang) + hw * Math.cos(ang)], ['Z']], { fill: col, stroke: 'none' });
      ctx.hits.push({ x: X, y: Y, i, vx: d.x[i], vy: d.y[i] });
    }
  }

  // ---------------------------------------------------------------- the registry
  const TYPES = {
    line: { name: 'Line', group: 'Basic 2D', needs: ['y'], defaults: { symbol: 'none' }, range: rangeXY, draw: c => drawXY(c, { line: true, symbols: c.st.symbol !== 'none', fill: c.st.fillArea }) },
    scatter: { name: 'Scatter', group: 'Basic 2D', needs: ['y'], defaults: { lineStyle: 'none' }, range: rangeXY, draw: c => drawXY(c, { line: c.st.lineStyle !== 'none' && c.st.connectScatter, symbols: true }) },
    linesymbol: { name: 'Line + symbol', group: 'Basic 2D', needs: ['y'], range: rangeXY, draw: c => drawXY(c, { line: true, symbols: true }) },
    spline: { name: 'Spline', group: 'Basic 2D', needs: ['y'], defaults: { symbol: 'none', connect: 'spline' }, range: rangeXY, draw: c => drawXY(c, { line: true, symbols: c.st.symbol !== 'none' }) },
    step: { name: 'Step', group: 'Basic 2D', needs: ['y'], defaults: { symbol: 'none', connect: 'stepH' }, range: rangeXY, draw: c => drawXY(c, { line: true, symbols: c.st.symbol !== 'none' }) },
    stem: { name: 'Stem (drop lines)', group: 'Basic 2D', needs: ['y'], defaults: { lineStyle: 'none' }, range: (d, p, l, s) => { const r = rangeXY(d, p, l, s); r.y = [Math.min(r.y[0], 0), Math.max(r.y[1], 0)]; return r; }, draw: c => drawXY(c, { line: false, symbols: true, drop: true }) },
    area: { name: 'Area', group: 'Basic 2D', needs: ['y'], defaults: { symbol: 'none', fillOpacity: 0.45 }, range: (d, p, l, s) => { const r = rangeXY(d, p, l, s); r.y = [Math.min(r.y[0], 0), Math.max(r.y[1], 0)]; return r; }, draw: c => drawXY(c, { line: true, symbols: false, fill: true }) },
    band: { name: 'Error band', group: 'Basic 2D', needs: ['y', 'yErr'], defaults: { symbol: 'none', fillOpacity: 0.25 },
      range: (d, p, l, s) => rangeXY(d, p, l, s),
      draw: c => {
        const { P, d, st, ax, ay } = c, up = [], dn = [];
        for (let i = 0; i < d.x.length; i++) { const lo = d.y2 ? d.y2[i] : d.y[i] - (d.yErr ? d.yErr[i] : 0), hi = d.y2 ? d.y[i] : d.y[i] + (d.yErr ? d.yErr[i] : 0), X = ax.toPx(d.x[i]); if (!isFinite(X) || !isFinite(lo) || !isFinite(hi)) continue; up.push(X, ay.toPx(hi)); dn.unshift(X, ay.toPx(lo)); }
        const fix = []; for (let k = 0; k < dn.length; k += 2) fix.push(dn[k], dn[k + 1]);
        P.polyline(up.concat(fix), { fill: st.fill, fillOpacity: st.fillOpacity }, true);
        const dd = Object.assign({}, d, { yErr: null, xErr: null });
        drawXY(Object.assign({}, c, { d: dd }), { line: true, symbols: st.symbol !== 'none' });
      } },
    bubble: { name: 'Bubble', group: 'Basic 2D', needs: ['y', 'size'], defaults: { lineStyle: 'none', opacity: 0.7 }, range: rangeXY,
      draw: c => { const e = U.extent(c.d.size || [1]), mx = Math.max(Math.abs(e[0]), Math.abs(e[1])) || 1; drawXY(c, { symbols: true, sizeBy: v => Math.max(1, Math.sqrt(Math.abs(v) / mx) * c.env.fs * 3 * (c.st.sizeScale || 1)) }); } },
    cscatter: { name: 'Colour-mapped scatter', group: 'Basic 2D', needs: ['y', 'color'], defaults: { lineStyle: 'none' }, colormapped: true, range: rangeXY,
      draw: c => { const e = cRange(c.d, c.st); drawXY(c, { symbols: true, colorBy: v => D.mapColor(c.st.colormap, v, e[0], e[1]) }); } },
    column: { name: 'Column', group: 'Bars and pies', needs: ['y'], range: (d, p, l, s) => rangeBars(d, p, l, s, false), draw: c => drawBars(c, false) },
    bar: { name: 'Bar (horizontal)', group: 'Bars and pies', needs: ['y'], horizontal: true, range: (d, p, l, s) => rangeBars(d, p, l, s, true), draw: c => drawBars(c, true) },
    floating: { name: 'Floating column (low–high)', group: 'Bars and pies', needs: ['y', 'y2'], range: (d, p, l, s) => rangeBars(d, p, l, s, false), draw: c => drawBars(c, false) },
    histogram: { name: 'Histogram', group: 'Statistics', needs: ['y'], defaults: { edge: true },
      range: (d, p, l) => { const st = style(p, '#000'); const b = bins(d, st); const y = U.extent(b.vals)[1] || 0; return { x: [b.edges[0], b.edges[b.edges.length - 1]], y: [0, st.curve ? y * 1.1 : y] }; }, draw: drawHistogram },
    box: { name: 'Box plot', group: 'Statistics', needs: ['y'], categorical: true, defaults: { fillOpacity: 0.45 }, range: categoricalRange, draw: drawBox },
    violin: { name: 'Violin plot', group: 'Statistics', needs: ['y'], categorical: true, defaults: { fillOpacity: 0.5 },
      range: d => { const r = categoricalRange(d); const pad = (r.y[1] - r.y[0]) * 0.15; return { x: r.x, y: [r.y[0] - pad, r.y[1] + pad] }; }, draw: drawViolin },
    interval: { name: 'Mean ± SD (points)', group: 'Statistics', needs: ['y'], categorical: true, defaults: { symbolSize: 4, showPoints: true }, range: categoricalRange, draw: drawInterval },
    qq: { name: 'Normal Q–Q plot', group: 'Statistics', needs: ['y'], defaults: { lineStyle: 'none' },
      range: d => { const s = Array.from(d.y).filter(isFinite), n = s.length; return { x: [S().qnorm(0.625 / (n + 0.25)), S().qnorm((n - 0.375) / (n + 0.25))], y: U.extent(s) }; }, draw: drawQQ, xTitle: 'Theoretical quantiles (normal)' },
    ecdf: { name: 'Empirical CDF', group: 'Statistics', needs: ['y'], range: d => ({ x: U.extent(d.y), y: [0, 1] }), draw: drawECDF, yTitle: 'Cumulative probability' },
    kde: { name: 'Kernel density', group: 'Statistics', needs: ['y'], defaults: { symbol: 'none' }, range: (d, p) => { const k = S().kde(d.y, { bw: p.style && p.style.bandwidth, points: 120 }); return { x: [k.x[0], k.x[k.x.length - 1]], y: [0, U.extent(k.y)[1] || 0] }; }, draw: drawKDE, yTitle: 'Density' },
    heatmap: { name: 'Heat map', group: 'Contour and maps', needs: ['matrix|xyz'], colormapped: true, tight: true, range: (d, pl) => { const g = gridOf(d, pl && pl.style); if (!g) return null; const dx = g.nx > 1 ? (g.x1 - g.x0) / (g.nx - 1) / 2 : 0.5, dy = g.ny > 1 ? (g.y1 - g.y0) / (g.ny - 1) / 2 : 0.5; return { x: [g.x0 - dx, g.x1 + dx], y: [g.y0 - dy, g.y1 + dy] }; }, draw: drawHeatmap },
    contour: { name: 'Contour (filled)', group: 'Contour and maps', needs: ['matrix|xyz'], colormapped: true, tight: true, range: (d, pl) => { const g = gridOf(d, pl && pl.style); return g ? { x: [g.x0, g.x1], y: [g.y0, g.y1] } : null; }, draw: drawContour },
    vector: { name: 'Vectors (XYAM or XYXY)', group: 'Contour and maps', needs: ['y', 'angle|x2'], range: d => ({ x: U.extent(d.x2 ? Array.from(d.x).concat(Array.from(d.x2)) : d.x), y: U.extent(d.y2 ? Array.from(d.y).concat(Array.from(d.y2)) : d.y) }), draw: drawVector },
    function: { name: 'Function y = f(x)', group: 'Basic 2D', needs: ['fn'], defaults: { symbol: 'none' }, range: rangeXY, draw: c => drawXY(c, { line: true, symbols: false }) },
    // special layers (drawn by renderSpecial)
    pie: { name: 'Pie', group: 'Bars and pies', needs: ['y'], layer: 'pie' },
    doughnut: { name: 'Doughnut', group: 'Bars and pies', needs: ['y'], layer: 'pie', defaults: { hole: 0.5 } },
    polar: { name: 'Polar (θ in degrees, r)', group: 'Specialised', needs: ['y'], layer: 'polar', defaults: { symbol: 'none' } },
    ternary: { name: 'Ternary (A, B, C)', group: 'Specialised', needs: ['y', 'z'], layer: 'ternary', defaults: { lineStyle: 'none' } },
    radar: { name: 'Radar (spider)', group: 'Specialised', needs: ['y'], layer: 'radar', defaults: { fillOpacity: 0.2 } },
    scatter3d: { name: '3D scatter', group: '3D', needs: ['y', 'z'], layer: '3d', defaults: { lineStyle: 'none' } },
    line3d: { name: '3D line (trajectory)', group: '3D', needs: ['y', 'z'], layer: '3d', defaults: { symbol: 'none' } },
    surface: { name: '3D surface', group: '3D', needs: ['matrix|xyz'], layer: '3d', colormapped: true },
    bar3d: { name: '3D bars', group: '3D', needs: ['matrix|xyz'], layer: '3d', colormapped: true, defaults: { barWidth: 0.7 } }
  };
  const cRange = (d, st) => colourRange(U.extent(d.color || d.z || [0, 1]), st);

  // ---------------------------------------------------------------- legends and colour bars
  function swatch(P, it, x, y, w, size, env) {
    const st = it.st || style({ type: it.type || 'line' }, it.color, env), t = TYPES[it.type] || {};
    if (it.fillOnly || ['column', 'bar', 'floating', 'histogram', 'box', 'violin', 'area', 'band', 'pie', 'doughnut', 'heatmap', 'contour', 'radar', 'surface'].includes(it.type)) {
      P.rect(x + w * 0.15, y - size * 0.4, w * 0.7, size * 0.8, { fill: it.color, fillOpacity: it.type === 'area' || it.type === 'band' ? Math.max(0.35, st.fillOpacity) : 1, stroke: darker(it.color), width: 0.5 });
      return;
    }
    const noLine = ['stem', 'bubble', 'cscatter', 'qq', 'scatter3d', 'vector'].includes(it.type) || (it.type === 'scatter' && !st.connectScatter);
    if (!noLine && st.lineStyle !== 'none' && st.lw > 0) P.line(x, y, x + w, y, lineStyle(st));
    void t;
    if (st.symbol && st.symbol !== 'none' && it.type !== 'line3d') drawSymbol(P, st.symbol, x + w / 2, y, Math.min(st.ss, size * 0.9), st.color, st);
  }
  /** Whether a heat map shows the colours of an imported picture (its matrix keeps them) rather than a colour map. */
  const truePicture = (d, st) => !!(d && d.matrix && d.matrix.picture && st && st.trueColor !== false && BP.image && d.matrix.picture.length > 30);
  function needsColorbar(project, L) {
    return L.plots.some(p => p.visible !== false && TYPES[p.type] && TYPES[p.type].colormapped && !(p.type === 'heatmap' && p.data && p.data.matrix && (BP.data.win(project, p.data.matrix) || {}).picture && p.style.trueColor !== false));
  }
  /** What the colour bar of a layer shows, and how wide it is (points). */
  function colorbarInfo(env, layer) {
    const p = layer.plots.find(q => q.visible !== false && TYPES[q.type] && TYPES[q.type].colormapped);
    if (!p) return null;
    const d = resolve(env.project, p, layer), st = style(p, '#000', env);
    if (!d || d.error) return null;
    if (p.type === 'heatmap' && truePicture(d, st)) return null;
    let lo, hi;
    if (p.type === 'cscatter') [lo, hi] = cRange(d, st);
    else { let g = null; try { g = gridOf(d, st); } catch (e) { return null; } if (!g) return null; [lo, hi] = zRange(g, st); }
    if (!(hi > lo)) hi = lo + 1;
    const tv = BP.graph.tickValues(lo, hi, 'linear', 0, 0, 5), eps = (hi - lo) * 1e-9;
    const ts = env.fs * 0.8, labels = tv.majors.filter(v => v >= lo - eps && v <= hi + eps).map(v => [v, BP.graph.tickLabel(v, { format: 'auto' }, tv.step)]);
    const labW = labels.reduce((m, l) => Math.max(m, D.measure(l[1], ts, env.fam)), 0), barW = env.fs * 0.9;
    const title = layer.colorbar && layer.colorbar.title ? layer.colorbar.title : (d.names.z || d.names.color || '');
    return { p, st, lo, hi, labels, labW, ts, barW, title, w: barW + 4.5 + labW + (title ? env.fs * 1.5 : 0) };
  }
  function colorbarWidth(env, layer) { const c = colorbarInfo(env, layer); return c ? c.w : 0; }
  function drawColorbar(c) {
    const { P, env, layer, frame } = c, info = colorbarInfo(env, layer);
    if (!info) return null;
    const { lo, hi, st, barW, ts, labW } = info;
    const h = frame.h * 0.8, x = c.x, y = frame.y + frame.h * 0.1, L = D.lut(st.colormap), N = 64;
    const img = { width: 1, height: N, data: new Uint8Array(N * 4) };
    for (let k = 0; k < N; k++) { const cc = L[Math.round((N - 1 - k) / (N - 1) * 255)]; img.data.set([cc[0], cc[1], cc[2], 255], k * 4); }
    P.image(x, y, barW, h, img, true);
    P.rect(x, y, barW, h, { stroke: env.fg, width: 0.5 });
    for (const [v, s] of info.labels) { const yy = y + h - (v - lo) / (hi - lo) * h; P.line(x + barW, yy, x + barW + 3, yy, { stroke: env.fg, width: 0.5 }); P.text(x + barW + 4.5, yy, s, { size: ts, family: env.fam, color: env.fg, base: 'middle' }); }
    if (info.title) P.text(x + barW + 4.5 + labW + env.fs * 1.35, y + h / 2, info.title, { size: env.fs * 0.9, family: env.fam, color: env.fg, anchor: 'middle', base: 'bottom', rotate: 90 });
    return { x, y, w: info.w, h };
  }

  // ---------------------------------------------------------------- special layers
  function renderSpecial(c) {
    const L = c.layer, plots = L.plots.filter(p => p.visible !== false);
    if (L.type === 'pie') return drawPie(c, plots[0]);
    if (L.type === 'polar') return drawPolar(c, plots);
    if (L.type === 'ternary') return drawTernary(c, plots);
    if (L.type === 'radar') return drawRadar(c, plots);
    if (L.type === '3d') return BP.plot3d ? BP.plot3d.draw(c, plots) : null;
  }
  function drawPie(c, p) {
    if (!p) return;
    const { P, env, frame, out } = c, d = resolve(env.project, p, c.layer), st = style(p, '#000', env), hits = [];
    out.plots = [{ id: p.id, points: hits }];
    const raw = Array.from(d.y), vals = raw.map(v => (isFinite(v) && v > 0 ? v : 0)), tot = vals.reduce((a, b) => a + b, 0);
    // a slice cannot be negative: such values are left out, and the screen says so (exports stay clean)
    const neg = raw.filter(v => v < 0).length;
    if (neg && !(env.opts && env.opts.export)) P.text(frame.x + frame.w / 2, frame.y + frame.h - env.fs * 0.4, neg + (neg === 1 ? ' value below zero is' : ' values below zero are') + ' left out: a pie shows values above zero.', { size: env.fs * 0.8, family: env.fam, color: '#888888', anchor: 'middle' });
    if (!tot) return;
    const legendW = c.layer.legend.show ? Math.min(frame.w * 0.4, env.fs * 9) : 0;
    const cx = frame.x + (frame.w - legendW) / 2, cy = frame.y + frame.h / 2, R = Math.min(frame.w - legendW, frame.h) / 2 * 0.82, hole = (p.type === 'doughnut' ? (st.hole || 0.5) : 0) * R;
    let a = -Math.PI / 2 + (st.startAngle || 0) * Math.PI / 180;
    vals.forEach((v, i) => {
      const da = v / tot * 2 * Math.PI, col = (st.colors && st.colors[i]) || env.palette[i % env.palette.length], cmds = [];
      const steps = Math.max(2, Math.ceil(da / 0.05));
      for (let k = 0; k <= steps; k++) { const t = a + da * k / steps; cmds.push([k ? 'L' : 'M', cx + R * Math.cos(t), cy + R * Math.sin(t)]); }
      if (hole > 0) for (let k = steps; k >= 0; k--) { const t = a + da * k / steps; cmds.push(['L', cx + hole * Math.cos(t), cy + hole * Math.sin(t)]); }
      else cmds.push(['L', cx, cy]);
      cmds.push(['Z']);
      P.path(cmds, { fill: col, stroke: '#ffffff', width: Math.max(0.5, env.ls) });
      const mid = a + da / 2, lr = hole > 0 ? (R + hole) / 2 : R * 0.65;
      const label = st.pieLabels === 'value' ? U.fmt(v, 4) : st.pieLabels === 'none' ? '' : (100 * v / tot).toFixed(1) + '%';
      if (label && da > 0.15) P.text(cx + lr * Math.cos(mid), cy + lr * Math.sin(mid), label, { size: env.fs * 0.85, family: env.fam, color: U.luminance(col) > 0.45 ? '#000000' : '#ffffff', anchor: 'middle', base: 'middle' });
      const name = d.labels ? d.labels[i] : d.cats ? d.cats[i] : 'Slice ' + (i + 1);
      hits.push({ x: cx + lr * Math.cos(mid), y: cy + lr * Math.sin(mid), i, vx: i + 1, vy: raw[i], label: name + ': ' + (raw[i] < 0 ? U.fmt(raw[i], 6) + ' (left out: below zero)' : U.fmt(v, 6) + ' (' + (100 * v / tot).toFixed(1) + '%)') });
      a += da;
    });
  }
  function legendForPie(project, p, L, i, color, env) {
    const d = resolve(project, p, L), n = d.y ? d.y.length : 0, st = p.style || {}, out = [];
    for (let k = 0; k < n; k++) out.push({ text: d.labels ? d.labels[k] : d.xtext ? d.xtext[k] : 'Slice ' + (k + 1), color: (st.colors && st.colors[k]) || env.palette[k % env.palette.length], type: 'pie' });
    return out;
  }
  TYPES.pie.legendItems = legendForPie; TYPES.doughnut.legendItems = legendForPie;
  function circleGrid(c, rmax, ticks, labelAngle) {
    const { P, env } = c, cx = c.cx, cy = c.cy, R = c.R;
    for (const v of ticks) { const r = v / rmax * R; if (r <= 0) continue; const pts = []; for (let k = 0; k <= 120; k++) { const t = k / 120 * 2 * Math.PI; pts.push(cx + r * Math.cos(t), cy + r * Math.sin(t)); } P.polyline(pts, { stroke: env.th.gridColor, width: 0.5 * env.ls }); P.text(cx + r * Math.cos(labelAngle) + 2, cy - r * Math.sin(labelAngle) - 2, BP.graph.tickLabel(v, { format: 'auto' }, ticks[1] - ticks[0]), { size: env.fs * 0.8, family: env.fam, color: env.fg }); }
  }
  function drawPolar(c, plots) {
    const { P, env, frame, out } = c;
    out.plots = [];
    const data = plots.map(p => resolve(env.project, p, c.layer));
    let rmax = 0;
    for (const d of data) if (d && d.y) rmax = Math.max(rmax, U.extent(d.y)[1]);
    const L = c.layer, rAx = L.axes.y;
    if (!rAx.auto && rAx.max > 0) rmax = rAx.max;
    const tv = BP.graph.tickValues(0, rmax || 1, 'linear', 0, 0, 5);
    rmax = tv.majors[tv.majors.length - 1] < rmax ? rmax : tv.majors[tv.majors.length - 1] || 1;
    const legendW = L.legend.show && plots.length > 1 ? env.fs * 8 : 0;
    Object.assign(c, { cx: frame.x + (frame.w - legendW) / 2, cy: frame.y + frame.h / 2, R: Math.min(frame.w - legendW, frame.h) / 2 * 0.85 });
    circleGrid(c, rmax, tv.majors, Math.PI / 8);
    for (let a = 0; a < 360; a += 30) {
      const t = a * Math.PI / 180;
      P.line(c.cx, c.cy, c.cx + c.R * Math.cos(t), c.cy - c.R * Math.sin(t), { stroke: env.th.gridColor, width: 0.5 * env.ls });
      P.text(c.cx + (c.R + env.fs) * Math.cos(t), c.cy - (c.R + env.fs) * Math.sin(t), a + '°', { size: env.fs * 0.85, family: env.fam, color: env.fg, anchor: 'middle', base: 'middle' });
    }
    P.circle(c.cx, c.cy, c.R, { stroke: env.fg, width: 0.8 * env.ls });
    plots.forEach((p, k) => {
      const d = data[k], st = style(p, p.style.color || env.palette[L.plots.indexOf(p) % env.palette.length], env), hits = [];
      out.plots.push({ id: p.id, points: hits });
      if (!d || !d.y) return;
      const pts = [];
      for (let i = 0; i < d.y.length; i++) {
        const t = d.x[i] * Math.PI / 180, r = d.y[i] / rmax * c.R;
        if (!isFinite(t) || !isFinite(r)) continue;
        const X = c.cx + r * Math.cos(t), Y = c.cy - r * Math.sin(t);
        pts.push(X, Y); hits.push({ x: X, y: Y, i, vx: d.x[i], vy: d.y[i] });
      }
      if (st.lineStyle !== 'none') P.polyline(st.closed ? pts.concat(pts.slice(0, 2)) : pts, lineStyle(st));
      if (st.symbol !== 'none') for (let i = 0; i < pts.length; i += 2) drawSymbol(P, st.symbol, pts[i], pts[i + 1], st.ss, st.color, st);
    });
  }
  function drawRadar(c, plots) {
    const { P, env, frame, out } = c;
    out.plots = [];
    const data = plots.map(p => resolve(env.project, p, c.layer)), n = data.reduce((m, d) => Math.max(m, d && d.y ? d.y.length : 0), 0);
    if (n < 3) return;
    let rmax = 0;
    for (const d of data) if (d && d.y) rmax = Math.max(rmax, U.extent(d.y)[1]);
    const tv = BP.graph.tickValues(0, rmax || 1, 'linear', 0, 0, 4);
    rmax = Math.max(rmax, tv.majors[tv.majors.length - 1] || 1);
    const legendW = c.layer.legend.show ? env.fs * 8 : 0;
    const cx = frame.x + (frame.w - legendW) / 2, cy = frame.y + frame.h / 2 + env.fs * 0.3, R = Math.min(frame.w - legendW, frame.h) / 2 * 0.72;
    const ang = k => Math.PI / 2 - k * 2 * Math.PI / n;
    for (const v of tv.majors) { if (v <= 0) continue; const pts = []; for (let k = 0; k <= n; k++) { const r = v / rmax * R; pts.push(cx + r * Math.cos(ang(k % n)), cy - r * Math.sin(ang(k % n))); } P.polyline(pts, { stroke: env.th.gridColor, width: 0.5 * env.ls }); }
    const names = data[0] && (data[0].labels || data[0].xtext) ? (data[0].labels || data[0].xtext) : null;
    for (let k = 0; k < n; k++) {
      P.line(cx, cy, cx + R * Math.cos(ang(k)), cy - R * Math.sin(ang(k)), { stroke: env.th.gridColor, width: 0.5 * env.ls });
      const lx = cx + (R + env.fs * 0.9) * Math.cos(ang(k)), ly = cy - (R + env.fs * 0.9) * Math.sin(ang(k));
      P.text(lx, ly, names ? names[k] : String(k + 1), { size: env.fs * 0.85, family: env.fam, color: env.fg, anchor: Math.abs(Math.cos(ang(k))) < 0.2 ? 'middle' : Math.cos(ang(k)) > 0 ? 'start' : 'end', base: 'middle' });
    }
    plots.forEach((p, j) => {
      const d = data[j], st = style(p, p.style.color || env.palette[c.layer.plots.indexOf(p) % env.palette.length], env), hits = [], pts = [];
      out.plots.push({ id: p.id, points: hits });
      if (!d || !d.y) return;
      for (let k = 0; k < n; k++) { const v = isFinite(d.y[k]) ? d.y[k] : 0, r = v / rmax * R, X = cx + r * Math.cos(ang(k)), Y = cy - r * Math.sin(ang(k)); pts.push(X, Y); hits.push({ x: X, y: Y, i: k, vx: k + 1, vy: d.y[k] }); }
      P.polyline(pts, { fill: st.fill, fillOpacity: st.fillOpacity, stroke: st.color, width: st.lw }, true);
      if (st.symbol !== 'none') for (let i = 0; i < pts.length; i += 2) drawSymbol(P, st.symbol, pts[i], pts[i + 1], st.ss * 0.8, st.color, st);
    });
  }
  function drawTernary(c, plots) {
    const { P, env, frame, out } = c, L = c.layer;
    out.plots = [];
    const legendW = L.legend.show && plots.length > 1 ? env.fs * 8 : 0;
    const side = Math.min((frame.w - legendW) * 0.86, frame.h * 0.86 / 0.866), h = side * 0.866;
    const x0 = frame.x + (frame.w - legendW - side) / 2, y0 = frame.y + (frame.h + h) / 2 + env.fs * 0.2;
    const A = [x0 + side / 2, y0 - h], B = [x0, y0], C = [x0 + side, y0];   // top = component A, left = B, right = C
    const pt = (a, b, cc) => { const s = a + b + cc; if (!(s > 0)) return null; a /= s; b /= s; cc /= s; return [a * A[0] + b * B[0] + cc * C[0], a * A[1] + b * B[1] + cc * C[1]]; };
    for (let k = 1; k < 10; k++) {
      const f = k / 10, g = { stroke: env.th.gridColor, width: 0.4 * env.ls };
      let p1 = pt(f, 1 - f, 0), p2 = pt(f, 0, 1 - f); P.line(p1[0], p1[1], p2[0], p2[1], g);
      p1 = pt(1 - f, f, 0); p2 = pt(0, f, 1 - f); P.line(p1[0], p1[1], p2[0], p2[1], g);
      p1 = pt(1 - f, 0, f); p2 = pt(0, 1 - f, f); P.line(p1[0], p1[1], p2[0], p2[1], g);
      const ts = env.fs * 0.7, lab = String(k * 10);
      let q = pt(f, 0, 1 - f); P.text(q[0] + 3, q[1], lab, { size: ts, family: env.fam, color: env.fg, base: 'middle' });
      q = pt(1 - f, f, 0); P.text(q[0] - 3, q[1], lab, { size: ts, family: env.fam, color: env.fg, anchor: 'end', base: 'middle' });
      q = pt(0, 1 - f, f); P.text(q[0], q[1] + ts * 1.1, lab, { size: ts, family: env.fam, color: env.fg, anchor: 'middle' });
    }
    P.polyline([A[0], A[1], B[0], B[1], C[0], C[1]], { stroke: env.fg, width: 0.9 * env.ls }, true);
    const d0 = plots.length ? resolve(env.project, plots[0], L) : null;
    const names = [L.axes.x.title || (d0 && d0.names.x) || 'A', L.axes.y.title || (d0 && d0.names.y) || 'B', L.axes.y2.title || (d0 && d0.names.z) || 'C'];
    P.text(A[0], A[1] - env.fs * 0.6, names[0], { size: env.fs, family: env.fam, color: env.fg, anchor: 'middle' });
    P.text(B[0] - env.fs * 0.3, B[1] + env.fs * 1.9, names[1], { size: env.fs, family: env.fam, color: env.fg, anchor: 'start' });
    P.text(C[0] + env.fs * 0.3, C[1] + env.fs * 1.9, names[2], { size: env.fs, family: env.fam, color: env.fg, anchor: 'end' });
    plots.forEach(p => {
      const d = resolve(env.project, p, L), st = style(p, p.style.color || env.palette[L.plots.indexOf(p) % env.palette.length], env), hits = [], pts = [];
      out.plots.push({ id: p.id, points: hits });
      if (!d || !d.y || !d.z) return;
      for (let i = 0; i < d.x.length; i++) { const q = pt(d.x[i], d.y[i], d.z[i]); if (!q) continue; pts.push(q[0], q[1]); hits.push({ x: q[0], y: q[1], i, vx: d.x[i], vy: d.y[i], label: names[0] + ' ' + U.fmt(d.x[i], 4) + ', ' + names[1] + ' ' + U.fmt(d.y[i], 4) + ', ' + names[2] + ' ' + U.fmt(d.z[i], 4) }); }
      if (st.lineStyle !== 'none') P.polyline(pts, lineStyle(st));
      if (st.symbol !== 'none') for (let i = 0; i < pts.length; i += 2) drawSymbol(P, st.symbol, pts[i], pts[i + 1], st.ss, st.color, st);
    });
  }

  /** The plot types in groups, for menus and the gallery. */
  function gallery() {
    const g = {};
    for (const [id, t] of Object.entries(TYPES)) (g[t.group] = g[t.group] || []).push({ id, name: t.name });
    return g;
  }

  BP.plottypes = { TYPES, resolve, plotName, style, drawSymbol, swatch, needsColorbar, colorbarInfo, colorbarWidth, drawColorbar, renderSpecial, gallery, gridOf, contourSegments, levelsOf, boxStats, splinePath, runs, drawXY, lineStyle };
})(typeof window !== 'undefined' ? (window.BP = window.BP || {}) : (globalThis.BP = globalThis.BP || {}));
