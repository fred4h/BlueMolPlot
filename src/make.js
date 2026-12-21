/* BlueMolPlot — making graphs from data (BP.make): selected worksheet columns to plots, following the columns' roles
 * (X, Y, Z, X error, Y error, label) the way Origin and QtiPlot do; matrix and function plots; multi-panel
 * layouts (stacked, side by side, 2 × 2, double Y, inset); adding data to an existing graph. */
(function (BP) {
  'use strict';
  const D = BP.data, G = BP.graph;

  const DIST_TYPES = ['histogram', 'kde', 'qq', 'ecdf'];
  const CAT_TYPES = ['box', 'violin', 'interval'];
  const XYZ_TYPES = ['scatter3d', 'line3d', 'surface', 'bar3d', 'heatmap', 'contour', 'ternary'];

  /** The columns of a selection, in sheet order. sel = { book, sheet, cols: [column ids] } (all columns if empty). */
  function selection(project, sel) {
    const book = D.win(project, sel.book), sheet = D.sheetOf(project, sel.book, sel.sheet);
    if (!book || !sheet) throw new Error('Select columns of a worksheet first.');
    const want = sel.cols && sel.cols.length ? new Set(sel.cols) : null;
    const cols = sheet.columns.filter(c => !want || want.has(c.id));
    const ref = c => (c ? { book: book.id, sheet: sheet.id, col: c.id } : null);
    return { book, sheet, cols, ref };
  }
  const isNumCol = c => c.type !== 'text';

  /** Plot specifications (type + data references) for a selection and a plot type. */
  function specs(project, sel, type) {
    const S = selection(project, sel), { sheet, cols, ref } = S, out = [];
    const xs = cols.filter(c => c.role === 'X');
    let ys = cols.filter(c => c.role === 'Y' || c.role === 'Z' && !XYZ_TYPES.includes(type));
    if (!ys.length) ys = cols.filter(c => c.role !== 'X' && c.role !== 'label' && c.role !== 'xErr' && c.role !== 'yErr' && isNumCol(c));
    const xOf = c => {
      // the selected X to the left of the column, else the sheet's X for it
      const i = sheet.columns.indexOf(c);
      let best = null;
      for (const x of xs) if (sheet.columns.indexOf(x) < i) best = x;
      return best || D.xFor(sheet, c);
    };
    const T = BP.plottypes.TYPES[type];
    if (!T) throw new Error('Unknown plot type: ' + type);
    if (DIST_TYPES.includes(type)) {
      for (const c of ys) out.push({ type, data: { y: ref(c) } });
      return { specs: out, S };
    }
    if (CAT_TYPES.includes(type)) {
      const g = cols.find(c => c.type === 'text');
      if (g && ys.length === 1) out.push({ type, data: { y: ref(ys[0]), group: ref(g) } });
      else out.push({ type, data: { cols: ys.map(ref) } });
      return { specs: out, S };
    }
    if (XYZ_TYPES.includes(type)) {
      const num = cols.filter(isNumCol);
      const x = cols.find(c => c.role === 'X' && isNumCol(c)) || num[0], y = cols.find(c => c.role === 'Y' && c !== x) || num.find(c => c !== x);
      const z = cols.find(c => c.role === 'Z') || num.find(c => c !== x && c !== y);
      if (!x || !y || !z) throw new Error('This plot needs three columns: X, Y and Z' + (type === 'ternary' ? ' (the three components)' : '') + '.');
      out.push({ type, data: { x: ref(x), y: ref(y), z: ref(z) } });
      return { specs: out, S };
    }
    if (type === 'bubble' || type === 'cscatter' || type === 'floating') {
      const key = type === 'bubble' ? 'size' : type === 'cscatter' ? 'color' : 'y2';
      if (ys.length < 2) throw new Error(type === 'floating' ? 'A floating column needs two Y columns: low and high values.' : 'This plot needs two Y columns: the values and the ' + (type === 'bubble' ? 'bubble sizes.' : 'colours.'));
      for (let k = 0; k + 1 < ys.length; k += 2) out.push({ type, data: { x: ref(xOf(ys[k])), y: ref(ys[k]), [key]: ref(ys[k + 1]) } });
      return { specs: out, S };
    }
    if (type === 'vector') {
      if (ys.length < 3) throw new Error('A vector plot needs X, Y, angle (degrees) and magnitude columns.');
      out.push({ type, data: { x: ref(xOf(ys[0])), y: ref(ys[0]), angle: ref(ys[1]), mag: ref(ys[2]) } });
      return { specs: out, S };
    }
    if (type === 'pie' || type === 'doughnut') {
      const lab = cols.find(c => c.type === 'text') || xs[0] || null;
      out.push({ type, data: { y: ref(ys[0]), label: ref(lab), x: ref(lab) } });
      return { specs: out, S };
    }
    // XY families: one plot per Y with its X, error bars and labels
    for (const c of ys) {
      const d = { x: ref(xOf(c)), y: ref(c) }, ye = D.errFor(sheet, c, 'yErr'), xe = D.errFor(sheet, c, 'xErr'), lab = D.errFor(sheet, c, 'label');
      if (ye) d.yErr = ref(ye);
      if (xe && type !== 'column' && type !== 'bar') d.xErr = ref(xe);
      if (lab) d.label = ref(lab);
      if (type === 'band' && !ye) throw new Error('An error band needs a Y error column after the Y column.');
      out.push({ type, data: d });
    }
    if (!out.length) throw new Error('Select at least one column with numbers.');
    return { specs: out, S };
  }

  /** Axis titles from the columns of the first plot. */
  function titles(project, L, spec, type) {
    const lab = r => { const c = D.colOf(project, r); return c ? D.colLabel(c) : ''; };
    const d = spec.data;
    if (DIST_TYPES.includes(type)) {
      if (type === 'qq') { L.axes.x.title = 'Theoretical quantiles'; L.axes.y.title = lab(d.y); }
      else { L.axes.x.title = lab(d.y); L.axes.y.title = type === 'histogram' ? 'Count' : type === 'kde' ? 'Density' : 'Cumulative probability'; }
      return;
    }
    if (CAT_TYPES.includes(type)) {
      const first = d.y || (d.cols && d.cols[0]), c = D.colOf(project, first);
      L.axes.y.title = c && c.units ? (d.cols && d.cols.length > 1 ? c.units : D.colLabel(c)) : d.cols && d.cols.length > 1 ? '' : lab(first);
      if (d.group) L.axes.x.title = lab(d.group);
      return;
    }
    if (type === 'bar') { L.axes.y.title = lab(d.x); L.axes.x.title = lab(d.y); return; }
    L.axes.x.title = d.x ? lab(d.x) : type === 'pie' ? '' : 'Row';
    L.axes.y.title = lab(d.y);
    if (d.z) L.axes.z = Object.assign(L.axes.z || G.newAxis(), { title: lab(d.z) });
    if (type === 'ternary') L.axes.y2.title = lab(d.z);
  }

  /** A new graph with plots of the selected columns. opts: { theme, name, layout: 'vertical'|'horizontal'|'grid'|
   *  'doubleY'|'inset' (one plot per panel), barMode, areaMode, offset }. Returns the graph. */
  function plotColumns(project, sel, type, opts) {
    opts = opts || {};
    const { specs: sp } = specs(project, sel, type), T = BP.plottypes.TYPES[type];
    const g = G.newGraph(project, { theme: opts.theme, layerType: T.layer || 'xy', name: opts.name });
    const L = g.layers[0];
    if (opts.layout && sp.length > 1 && !T.layer) return panels(project, g, sp, type, opts.layout);
    for (const s of sp) L.plots.push(G.newPlot(type, s.data));
    titles(project, L, sp[0], type);
    if (sp.length > 1 && !DIST_TYPES.includes(type) && !CAT_TYPES.includes(type)) {
      // several Y columns with different long names: the Y title is their common units, if any
      const units = [...new Set(sp.map(s => { const c = D.colOf(project, s.data.y); return c ? c.units : ''; }))];
      L.axes[type === 'bar' ? 'x' : 'y'].title = units.length === 1 && units[0] ? units[0] : '';
    }
    if (opts.barMode) L.barMode = opts.barMode;
    if (opts.areaMode) L.areaMode = opts.areaMode;
    // bars and areas fill the frame: with several series the legend goes above it, in one row
    if (/^(column|bar|area)$/.test(type) && sp.length > 1) { L.legend.pos = 'top'; L.legend.cols = Math.min(sp.length, 6); L.legend.frame = false; }
    if (opts.offset) L.offset = opts.offset;
    if (type === 'radar' || type === 'polar') L.legend.show = sp.length > 1;
    return g;
  }

  /** Lay out one plot per layer. */
  function panels(project, g, sp, type, layout) {
    const n = sp.length, L0 = g.layers[0];
    g.layers = [];
    const mk = (s, i) => {
      const L = G.newLayer('xy');
      L.plots.push(G.newPlot(type, s.data, { style: { color: BP.draw.PALETTES[g.page.palette || 'default'][i % 10] } }));
      titles(project, L, s, type);
      L.legend.show = false;
      return L;
    };
    if (layout === 'doubleY' && n >= 2) {
      const L = mk(sp[0], 0), p2 = G.newPlot(type, sp[1].data, { axis: 'y2', style: { color: BP.draw.PALETTES[g.page.palette || 'default'][1] } });
      L.plots.push(p2); L.axes.y2.show = true; L.axes.y2.title = (() => { const c = D.colOf(project, sp[1].data.y); return c ? D.colLabel(c) : ''; })();
      L.legend.show = true; L.legend.pos = 'tl';
      g.layers.push(L);
      return g;
    }
    if (layout === 'inset' && n >= 2) {
      const A = mk(sp[0], 0), B = mk(sp[1], 1);
      B.frameRect = { x: 0.58, y: 0.12, w: 0.34, h: 0.32 };
      B.axes.x.title = ''; B.axes.y.title = ''; B.bg = '#ffffff';
      g.layers.push(A, B);
      return g;
    }
    const fs = g.page.fontSize || 10;
    if (layout === 'grid') {
      const nc = Math.ceil(Math.sqrt(n)), nr = Math.ceil(n / nc);
      g.page.width = Math.max(g.page.width, 75 * nc); g.page.height = Math.max(g.page.height, 62 * nr);
      // gaps in points, for tick labels and axis titles, as fractions of the page
      const Wp = g.page.width * G.MM, Hp = g.page.height * G.MM, gx = fs * 5.2 / Wp, gy = fs * 4.2 / Hp, l = fs * 5.2 / Wp, r0 = fs * 1.2 / Wp, t0 = fs * 1.0 / Hp, b0 = fs * 3.8 / Hp;
      const cw = (1 - l - r0 - gx * (nc - 1)) / nc, rh = (1 - t0 - b0 - gy * (nr - 1)) / nr;
      sp.forEach((s, i) => { const L = mk(s, i), r = Math.floor(i / nc), c = i % nc; L.frameRect = { x: l + c * (cw + gx), y: t0 + r * (rh + gy), w: cw, h: rh }; g.layers.push(L); });
      return g;
    }
    const left = 0.13, right = 0.03, top = 0.04, bottom = 0.13;
    if (layout === 'horizontal') {
      const cw = (1 - left - right - 0.03 * (n - 1)) / n;
      sp.forEach((s, i) => { const L = mk(s, i); L.frameRect = { x: left + i * (cw + 0.03), y: top, w: cw, h: 1 - top - bottom }; if (i) { L.axes.y.labels = false; L.axes.y.title = ''; } g.layers.push(L); });
      g.page.width = Math.max(g.page.width, 60 * n);
      return g;
    }
    // vertical: stacked panels sharing the X axis, a little apart so that their tick labels do not meet
    g.page.height = Math.max(g.page.height, 45 * n);
    const gapV = fs * 0.9 / (g.page.height * G.MM), rh = (1 - top - bottom - gapV * (n - 1)) / n;
    sp.forEach((s, i) => { const L = mk(s, i); L.frameRect = { x: left, y: top + i * (rh + gapV), w: 1 - left - right, h: rh }; if (i < n - 1) { L.axes.x.labels = false; L.axes.x.title = ''; } g.layers.push(L); });
    void L0;
    return g;
  }

  /** Add the selected columns to a layer of an existing graph. */
  function addToGraph(project, g, layerIndex, sel, type, axis) {
    const L = g.layers[layerIndex || 0], { specs: sp } = specs(project, sel, type);
    for (const s of sp) L.plots.push(G.newPlot(type, s.data, { axis: axis || 'y' }));
    if (axis === 'y2') L.axes.y2.show = true;
    return sp.length;
  }
  /** A graph of a matrix: heatmap, contour or 3D surface. */
  function plotMatrix(project, m, type, opts) {
    const T = BP.plottypes.TYPES[type];
    const g = G.newGraph(project, { theme: opts && opts.theme, layerType: T.layer || 'xy' });
    const L = g.layers[0];
    L.plots.push(G.newPlot(type, { matrix: m.id }));
    L.axes.x.title = m.xName || 'X'; L.axes.y.title = m.yName || 'Y';
    if (type === 'surface' || type === 'bar3d') L.axes.z = Object.assign(L.axes.z || G.newAxis(), { title: (m.zName || 'Z') + (m.zUnits ? ' (' + m.zUnits + ')' : '') });
    L.colorbar.title = (m.zName || 'Z') + (m.zUnits ? ' (' + m.zUnits + ')' : '');
    return g;
  }
  /** A graph of a function y = f(x) over [lo, hi]. */
  function plotFunction(project, fn, lo, hi, opts) {
    BP.formula.makeFunction(fn, ['x']);   // throws on errors
    const g = G.newGraph(project, { theme: opts && opts.theme });
    g.layers[0].plots.push(G.newPlot('function', { fn, range: [lo, hi], n: (opts && opts.n) || 500 }));
    g.layers[0].axes.x.title = 'x'; g.layers[0].axes.y.title = 'y';
    return g;
  }

  /** A graph described by an importer (spreadsheet charts, .xvg files): its series name the imported book's sheets
   *  and columns by position. spec { name, title, type, x, y, y2: { title, scale, min, max, reverse, show }, legend:
   *  { show, pos }, barMode, series: [{ sheet, x, y, xErr, yErr, name, type, color, axis }] } */
  function fromSpec(project, book, spec) {
    const ref = (si, ci) => { const sh = book.sheets[si], c = sh && ci >= 0 ? sh.columns[ci] : null; return c ? { book: book.id, sheet: sh.id, col: c.id } : null; };
    const plots = [];
    for (const s of spec.series || []) {
      const y = ref(s.sheet, s.y);
      if (!y) continue;
      const type = BP.plottypes.TYPES[s.type || spec.type] ? s.type || spec.type : 'line';
      const data = { y }, x = s.x !== undefined ? ref(s.sheet, s.x) : null;
      if (x && type !== 'pie') data.x = x;
      if (s.yErr !== undefined && ref(s.sheet, s.yErr)) data.yErr = ref(s.sheet, s.yErr);
      if (s.xErr !== undefined && ref(s.sheet, s.xErr)) data.xErr = ref(s.sheet, s.xErr);
      const pl = G.newPlot(type, data);
      if (s.name) pl.name = String(s.name);
      if (s.color) pl.style.color = s.color;
      if (s.axis === 'y2') pl.axis = 'y2';
      plots.push(pl);
    }
    if (!plots.length) return null;
    const pie = plots.every(pl => pl.type === 'pie');
    const g = G.newGraph(project, { name: spec.name ? (project.windows.some(w => w.name === spec.name) ? D.nextName(project, spec.name.replace(/\d+$/, '') || 'Graph') : spec.name) : undefined, layerType: pie ? 'pie' : 'xy' });
    const L = g.layers[0];
    L.plots = pie ? plots.slice(0, 1) : plots;
    if (spec.title) L.title = spec.title;
    for (const k of ['x', 'y', 'y2']) {
      const a = spec[k], A = L.axes[k];
      if (!a || !A) continue;
      if (a.title) A.title = a.title;
      if (a.scale && a.scale !== 'linear') A.scale = a.scale;
      if (a.reverse) A.reverse = true;
      if (isFinite(a.min) && isFinite(a.max) && a.max > a.min) { A.auto = false; A.min = a.min; A.max = a.max; }
      if (a.show === false) A.show = false;
    }
    if (plots.some(pl => pl.axis === 'y2')) L.axes.y2.show = true;
    // without its own titles, the axes take the columns' names, as a graph made in BlueMolPlot does
    const first = plots[0], colName = r => { const c = r && D.colOf(project, r); return c ? D.colLabel(c) : ''; };
    if (!pie && !L.axes.x.title && first.data.x && !(spec.x && spec.x.title === '' && spec.keepTitles)) L.axes.x.title = colName(first.data.x);
    if (!pie && !L.axes.y.title && plots.length === 1) L.axes.y.title = colName(first.data.y);
    if (spec.barMode) L.barMode = spec.barMode;
    // a legend names the series (or a pie's slices)
    L.legend.show = spec.legend ? spec.legend.show !== false && (plots.length > 1 || pie) : plots.length > 1;
    if (L.legend.show && plots.length === 1) L.legend.always = true;
    if (spec.legend && spec.legend.pos && spec.legend.pos !== 'auto') L.legend.pos = spec.legend.pos;
    return g;
  }

  BP.make = { selection, specs, plotColumns, fromSpec, panels, addToGraph, plotMatrix, plotFunction, DIST_TYPES, CAT_TYPES, XYZ_TYPES };
})(typeof window !== 'undefined' ? (window.BP = window.BP || {}) : (globalThis.BP = globalThis.BP || {}));
