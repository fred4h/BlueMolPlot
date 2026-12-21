/* BlueMolPlot — graphs (BP.graph): the graph model, axes and ticks, page layout, legends, annotations, rendering
 * through BP.draw painters, hit testing for the mouse, and figure export. Plot types live in BP.plottypes.
 *
 * graph  = { kind: 'graph', page: { width, height (mm), bg, font, fontSize, lineScale, palette, theme }, layers: [layer] }
 * layer  = { id, type: 'xy' | 'polar' | 'ternary' | 'pie' | 'radar' | '3d', box: {x, y, w, h} (page fractions for the
 *            layer with its labels), axes: { x, y, y2 }, plots: [plot], legend, title, annotations, bg, frame,
 *            barMode: 'group'|'stack'|'percent'|'overlap', areaMode: 'overlap'|'stack'|'percent', offset: {dx, dy},
 *            colorbar, view3d }
 * axis   = { title, auto, min, max, scale: 'linear'|'log10'|'ln'|'log2'|'reciprocal'|'sqrt'|'probit', reverse, step,
 *            minor, format: 'auto'|'dec'|'sci'|'pow10'|'eng'|'percent'|'date', digits, ticks: 'out'|'in'|'both'|'none',
 *            grid, minorGrid, show, labels, opposite (draw on the other side too), color, zero (include 0) }
 * plot   = { id, type, data: { x, y, z, xErr, yErr, size, color, label, y2, cols: [refs], group, matrix, fn }, name,
 *            axis: 'y'|'y2', style: {...}, visible, legend } (refs = {book, sheet, col}) */
(function (BP) {
  'use strict';
  const U = BP.util, D = BP.draw;
  const MM = 72 / 25.4;   // points per millimetre

  // ---------------------------------------------------------------- model
  const THEMES = {
    default: { name: 'BlueMolPlot', font: 'sans', fontSize: 10, frame: true, ticks: 'out', grid: false, bg: '#ffffff', layerBg: 'none', fg: '#1a1a1a', gridColor: '#d9dde3', lineScale: 1, mirror: false },
    classic: { name: 'Classic (box, ticks in)', font: 'sans', fontSize: 11, frame: true, ticks: 'in', grid: false, bg: '#ffffff', layerBg: 'none', fg: '#000000', gridColor: '#cccccc', lineScale: 1.2, mirror: true, palette: 'classic', boldTitles: true },
    minimal: { name: 'Minimal (open axes)', font: 'sans', fontSize: 10, frame: false, ticks: 'out', grid: false, bg: '#ffffff', layerBg: 'none', fg: '#222222', gridColor: '#dddddd', lineScale: 1, mirror: false },
    grid: { name: 'Grey panel with grid', font: 'sans', fontSize: 10, frame: false, ticks: 'out', grid: true, bg: '#ffffff', layerBg: '#ebebeb', fg: '#222222', gridColor: '#ffffff', lineScale: 1, mirror: false, gridWidth: 1 },
    journal: { name: 'Journal (8 pt, single column)', font: 'sans', fontSize: 8, frame: true, ticks: 'in', grid: false, bg: '#ffffff', layerBg: 'none', fg: '#000000', gridColor: '#cccccc', lineScale: 0.8, mirror: true, width: 85, height: 65, palette: 'okabe' },
    serif: { name: 'Serif (Times)', font: 'serif', fontSize: 11, frame: true, ticks: 'in', grid: false, bg: '#ffffff', layerBg: 'none', fg: '#000000', gridColor: '#cccccc', lineScale: 1, mirror: true },
    dark: { name: 'Dark (for slides)', font: 'sans', fontSize: 12, frame: true, ticks: 'out', grid: true, bg: '#0f1724', layerBg: 'none', fg: '#dce5f2', gridColor: '#26344b', lineScale: 1.3, mirror: false, palette: 'bright' }
  };
  const PAGE_PRESETS = [
    { id: 'default', name: 'Screen (150 × 110 mm)', w: 150, h: 110 }, { id: 'col1', name: 'Journal, single column (85 × 65 mm)', w: 85, h: 65 },
    { id: 'col15', name: 'Journal, 1.5 columns (120 × 85 mm)', w: 120, h: 85 }, { id: 'col2', name: 'Journal, double column (175 × 110 mm)', w: 175, h: 110 },
    { id: 'square', name: 'Square (100 × 100 mm)', w: 100, h: 100 }, { id: 'slide', name: 'Slide 16:9 (254 × 143 mm)', w: 254, h: 143 }, { id: 'a4', name: 'A4 landscape (297 × 210 mm)', w: 297, h: 210 }
  ];
  function newAxis(o) {
    return Object.assign({ title: '', auto: true, min: 0, max: 1, scale: 'linear', reverse: false, step: 0, minor: 1, format: 'auto', digits: 3, ticks: null, grid: null, minorGrid: false, show: true, labels: true, opposite: null, color: null, zero: false, lineWidth: null }, o || {});
  }
  function newLayer(type, o) {
    o = o || {};
    return Object.assign({
      id: U.uid('l'), type: type || 'xy', box: { x: 0, y: 0, w: 1, h: 1 },
      axes: { x: newAxis(o.x), y: newAxis(o.y), y2: newAxis(Object.assign({ show: false }, o.y2)), z: newAxis(o.z) },
      plots: [], legend: { show: true, pos: 'auto', frame: true, cols: 1, size: null, x: 0.98, y: 0.98 }, title: '', annotations: [], bg: null, frame: null,
      barMode: 'group', areaMode: 'overlap', offset: { dx: 0, dy: 0 }, colorbar: { show: true, title: '' }, view3d: { az: -55, el: 25, persp: false }, gap: 0.2
    }, o.layer || {});
  }
  function newGraph(p, o) {
    o = o || {};
    const th = THEMES[o.theme || 'default'] || THEMES.default;
    const g = { id: U.uid('g'), kind: 'graph', name: o.name || BP.data.nextName(p, 'Graph'), title: o.title || '', comments: '', created: new Date().toISOString(),
      page: { width: o.width || th.width || 150, height: o.height || th.height || 110, bg: th.bg, font: th.font, fontSize: th.fontSize, lineScale: th.lineScale, palette: th.palette || 'default', theme: o.theme || 'default' },
      layers: o.layers || [newLayer(o.layerType || 'xy')], activeLayer: 0, annotations: [] };
    return BP.data.addWindow(p, g, o.folder);
  }
  function newPlot(type, data, o) {
    return Object.assign({ id: U.uid('p'), type, data: data || {}, name: '', axis: 'y', style: {}, visible: true, legend: true }, o || {});
  }
  /** Fill in missing parts of a graph read from a file (older or hand-edited projects). */
  function reviveGraph(g) {
    const page = { width: 150, height: 110, bg: '#ffffff', font: 'sans', fontSize: 10, lineScale: 1, palette: 'default', theme: 'default' };
    g.page = Object.assign(page, g.page || {});
    for (const k of ['width', 'height', 'fontSize', 'lineScale']) if (!(g.page[k] > 0)) g.page[k] = page[k] || 1;
    const objects = a => (Array.isArray(a) ? a.filter(x => x && typeof x === 'object') : []);   // a damaged file may hold nulls
    g.layers = objects(g.layers);
    if (!g.layers.length) g.layers = [newLayer('xy')];
    g.layers = g.layers.map(L => {
      const base = newLayer(L.type || 'xy');
      const out = Object.assign(base, L, { axes: {}, legend: Object.assign(base.legend, L.legend || {}), colorbar: Object.assign(base.colorbar, L.colorbar || {}), view3d: Object.assign(base.view3d, L.view3d || {}), offset: Object.assign(base.offset, L.offset || {}) });
      for (const k of ['x', 'y', 'y2', 'z']) { out.axes[k] = Object.assign(newAxis(k === 'y2' ? { show: false } : null), (L.axes || {})[k] || {}); if (!Number.isFinite(out.axes[k].min) || !Number.isFinite(out.axes[k].max)) { out.axes[k].min = 0; out.axes[k].max = 1; out.axes[k].auto = true; } }   // a NaN limit is saved as null, and isFinite(null) is true
      out.plots = Array.isArray(L.plots) ? L.plots.filter(p => p && typeof p.type === 'string').map(p => Object.assign({ id: U.uid('p'), data: {}, name: '', axis: 'y', style: {}, visible: true, legend: true }, p)) : [];
      out.annotations = objects(L.annotations);
      return out;
    });
    g.annotations = objects(g.annotations);
    g.activeLayer = Math.min(Math.max(0, g.activeLayer | 0), g.layers.length - 1);
    return g;
  }
  /** Theme values for the graph (unknown themes fall back to the default). */
  const themeOf = g => Object.assign({}, THEMES.default, THEMES[g.page.theme] || {});
  /** Apply a theme to an existing graph: page fonts, sizes, colours; axes ticks, grids and frames. */
  function applyTheme(g, name) {
    const th = Object.assign({}, THEMES.default, THEMES[name] || {});
    g.page.theme = name; g.page.font = th.font; g.page.fontSize = th.fontSize; g.page.bg = th.bg; g.page.lineScale = th.lineScale;
    if (th.palette) g.page.palette = th.palette;
    if (th.width) { g.page.width = th.width; g.page.height = th.height; }
    for (const L of g.layers) { L.bg = null; L.frame = null; for (const a of Object.values(L.axes)) { a.ticks = null; a.grid = null; a.opposite = null; } }
  }

  // ---------------------------------------------------------------- scales and ticks
  const qnorm = p => BP.stats ? BP.stats.qnorm(p) : NaN;
  const pnorm = z => BP.stats ? BP.stats.pnorm(z) : NaN;
  const SCALES = {
    linear: { f: v => v, inv: t => t, ok: () => true },
    log10: { f: v => Math.log10(v), inv: t => Math.pow(10, t), ok: v => v > 0, base: 10 },
    ln: { f: v => Math.log(v), inv: t => Math.exp(t), ok: v => v > 0, base: Math.E },
    log2: { f: v => Math.log2(v), inv: t => Math.pow(2, t), ok: v => v > 0, base: 2 },
    reciprocal: { f: v => 1 / v, inv: t => 1 / t, ok: v => v !== 0 },
    sqrt: { f: v => Math.sqrt(v), inv: t => t * t, ok: v => v >= 0 },
    probit: { f: v => qnorm(v / 100), inv: t => 100 * pnorm(t), ok: v => v > 0 && v < 100 }
  };
  const SCALE_NAMES = { linear: 'Linear', log10: 'Log₁₀', ln: 'Ln', log2: 'Log₂', reciprocal: 'Reciprocal (1/x)', sqrt: 'Square root', probit: 'Probability (%)' };
  function niceNum(x, round) {
    const e = Math.floor(Math.log10(x)), f = x / Math.pow(10, e);
    let nf;
    if (round) nf = f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10; else nf = f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10;
    return nf * Math.pow(10, e);
  }
  /** Nice limits for an automatic axis: rounded out to the major ticks (linear) or whole decades (log). */
  function niceRange(lo, hi, scale, nTicks) {
    if (!isFinite(lo) || !isFinite(hi)) return [0, 1];
    if (scale === 'log10' || scale === 'ln' || scale === 'log2') {
      const S = SCALES[scale], a = S.f(lo), b = S.f(hi);
      if (b - a < 0.5) { const m = Math.pow(S.base, 0.25); return [lo / m, hi * m]; }
      return [S.inv(Math.floor(a + 1e-9)), S.inv(Math.ceil(b - 1e-9))];
    }
    if (scale === 'probit') return [Math.max(0.01, Math.min(lo, 1)), Math.min(99.99, Math.max(hi, 99))];
    if (lo === hi) { const d = lo === 0 ? 1 : Math.abs(lo) * 0.1; lo -= d; hi += d; }
    const step = niceNum((hi - lo) / Math.max(2, (nTicks || 5) - 1), true);
    const a = Math.floor(lo / step + 1e-9) * step, b = Math.ceil(hi / step - 1e-9) * step;
    return [a === -0 ? 0 : a, b];
  }
  /** Major tick values and minor tick values for an axis range. */
  function tickValues(min, max, scale, step, minor, nTarget) {
    const lo = Math.min(min, max), hi = Math.max(min, max), majors = [], minors = [];
    if ((scale === 'log10' || scale === 'ln' || scale === 'log2') && lo > 0) {
      const S = SCALES[scale], a = Math.floor(S.f(lo) + 1e-9), b = Math.ceil(S.f(hi) - 1e-9);
      if (b - a >= 1) {
        const every = Math.max(1, Math.ceil((b - a) / Math.max(2, nTarget || 6)));
        for (let e = a; e <= b; e++) {
          const v = S.inv(e);
          if (v >= lo * (1 - 1e-9) && v <= hi * (1 + 1e-9) && (e - a) % every === 0) majors.push(v);
          if (scale === 'log10' && every === 1) for (let m = 2; m <= 9; m++) { const mv = m * v; if (mv > lo && mv < hi) minors.push(mv); }
        }
        if (majors.length >= 2) return { majors, minors };
        majors.length = 0;
      }
      // less than about a decade: 1-2-5 values on the log axis
      const st = niceNum((hi - lo) / 4, true);
      for (let v = Math.ceil(lo / st) * st; v <= hi * (1 + 1e-9); v += st) if (v > 0) majors.push(+v.toPrecision(12));
      return { majors, minors };
    }
    if (scale === 'probit') {
      for (const v of [0.01, 0.1, 1, 5, 10, 20, 30, 50, 70, 80, 90, 95, 99, 99.9, 99.99]) if (v >= lo && v <= hi) majors.push(v);
      return { majors, minors };
    }
    if (!(hi > lo)) return { majors: isFinite(lo) ? [lo] : [], minors, step: 0 };
    let st = step > 0 ? step : niceNum((hi - lo) / Math.max(2, nTarget || 5), true);
    // more than 200 ticks: a multiple of the chosen step, about 10 ticks
    if ((hi - lo) / st > 200) st = step > 0 ? step * niceNum((hi - lo) / step / 10, true) : niceNum((hi - lo) / 10, true);
    const first = Math.ceil(lo / st - 1e-9);
    for (let k = first; k * st <= hi + st * 1e-9; k++) majors.push(cleanTick(k * st, st));
    const m = Math.max(0, minor | 0);
    if (m > 0) {
      const ms = st / (m + 1);
      for (let k = Math.floor(lo / ms); k * ms <= hi + ms * 1e-9; k++) { const v = k * ms; if (v >= lo - ms * 1e-9 && Math.abs(Math.round(v / st) * st - v) > ms * 1e-6) minors.push(v); }
    }
    return { majors, minors, step: st };
  }
  /** Significant digits of a step (2.5 → 2, 0.15 → 2, 50 → 1). */
  const stepDigits = st => String(+(+st).toPrecision(12)).replace(/e.*$/, '').replace(/^-?0*\.?0*/, '').replace('.', '').replace(/0+$/, '').length || 1;
  /** A multiple of the step without floating-point noise (3 × 0.1 → 0.3), with as many digits as it holds next to
   *  the step (1e15 + 2 stays 1e15 + 2). */
  function cleanTick(v, st) {
    if (v === 0 || !isFinite(v)) return v === 0 ? 0 : v;
    const p = Math.floor(Math.log10(Math.abs(v))) - Math.floor(Math.log10(st)) + stepDigits(st);
    const c = +v.toPrecision(Math.min(17, Math.max(1, p)));
    return c === 0 ? 0 : c;
  }
  /** Decimals a label needs for ticks of this step (2.5 → 1, 0.25 → 2, 0.15 → 2, 50 → 0). */
  const stepDecimals = st => (st > 0 && isFinite(st) ? Math.max(0, Math.min(10, stepDigits(st) - 1 - Math.floor(Math.log10(st) + 1e-9))) : 6);
  const SUP = { '-': '⁻', 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };
  /** Tick label text (rich text) for a value. */
  function tickLabel(v, ax, step) {
    const fmt = ax.format || 'auto', s = ax.scale;
    if (fmt === 'date') return dateLabel(v, step);
    if (v === 0) return '0';
    if (fmt === 'percent') return U.fmt(v * 100, 6) + '%';
    if ((s === 'log10' || s === 'ln' || s === 'log2') && fmt === 'auto') {
      const base = s === 'log10' ? 10 : s === 'log2' ? 2 : Math.E, e = Math.log(v) / Math.log(base);
      if (Math.abs(e - Math.round(e)) < 1e-6) {
        const r = Math.round(e);
        if (s === 'log10' && r >= -2 && r <= 3) return U.fmt(v, 6);
        return (s === 'ln' ? 'e' : base) + '^{' + (r < 0 ? '−' + -r : r) + '}';
      }
      return U.fmt(v, 4);
    }
    if (fmt === 'sci') return v.toExponential(Math.max(0, ax.digits || 1)).replace('e+', 'E').replace('e-', 'E−');
    if (fmt === 'dec') return v.toFixed(Math.max(0, ax.digits === undefined ? 1 : ax.digits)).replace('-', '−');
    if (fmt === 'eng') {
      const p = Math.floor(Math.log10(Math.abs(v)) / 3) * 3, pre = { '-12': 'p', '-9': 'n', '-6': 'µ', '-3': 'm', 0: '', 3: 'k', 6: 'M', 9: 'G', 12: 'T' }[p];
      return pre === undefined ? U.fmt(v, 4) : (+(v / Math.pow(10, p)).toPrecision(4)).toString().replace('-', '−') + pre;
    }
    const a = Math.abs(v), big = fmt === 'pow10' || (fmt === 'auto' && (a >= 1e5 || (step && step < 1e-3) || a < 1e-4));
    if (big) {
      // at least 4 significant digits, and as many as the step needs to tell the ticks apart (1e15, 1e15 + 2…)
      const need = step > 0 ? Math.floor(Math.log10(a)) - Math.floor(Math.log10(step)) + stepDigits(step) : 4;
      if (need > 6 && fmt === 'auto' && step >= 1 && a < 9e15) return String(Math.round(v)).replace('-', '−');
      const e = Math.floor(Math.log10(a) + 1e-9), m = +(v / Math.pow(10, e)).toPrecision(Math.min(17, Math.max(4, need)));
      return (m === 1 ? '' : m === -1 ? '−' : String(m).replace('-', '−') + '×') + '10^{' + (e < 0 ? '−' + -e : e) + '}';
    }
    // as many decimals as the step needs (2.5 → one, 0.25 → two)
    return (+v.toFixed(step ? stepDecimals(step) : 6)).toString().replace('-', '−');
  }
  // dates: numbers are milliseconds since 1970 (UTC)
  const DAY = 86400000;
  const DATE_STEPS = [1000, 2000, 5000, 10000, 15000, 30000, 60000, 120000, 300000, 600000, 900000, 1800000, 3600000, 7200000, 10800000, 21600000, 43200000, DAY, 2 * DAY, 7 * DAY, 14 * DAY];
  function dateTicks(lo, hi, n) {
    const span = hi - lo, want = span / Math.max(2, n || 6), out = [];
    let step = DATE_STEPS.find(s => s >= want);
    if (step) { for (let t = Math.ceil(lo / step) * step; t <= hi; t += step) out.push(t); return { majors: out, minors: [], step }; }
    // months, or years in steps of 1, 2, 5, 10, 20, 50… (the first day of the month or year; years below 100 too)
    const first = (y, mo) => BP.data.utcTime(y + Math.floor(mo / 12), (mo % 12) + 1, 1, 0, 0, 0);
    const d = new Date(lo), y0 = d.getUTCFullYear(), months = [1, 2, 3, 6].find(m => m * 30.44 * DAY >= want);
    if (months) {
      for (let mo = Math.ceil(d.getUTCMonth() / months) * months; ; mo += months) {
        const t = first(y0, mo);
        if (!(t <= hi)) break;
        if (t >= lo) out.push(t);
      }
      return { majors: out, minors: [], step: months * 30.44 * DAY };
    }
    const years = Math.max(1, niceNum(want / (365.25 * DAY), false));
    for (let y = Math.ceil(y0 / years) * years; ; y += years) {
      const t = first(y, 0);
      if (!(t <= hi)) break;
      if (t >= lo) out.push(t);
    }
    return { majors: out, minors: [], step: years * 365.25 * DAY };
  }
  function dateLabel(t, step) {
    const s = BP.data.formatDate(t, true);
    if (!step || step >= 365 * DAY) return s.slice(0, s.indexOf('-', 1) > 0 ? s.indexOf('-', 1) : 4);
    if (step >= 28 * DAY) return s.slice(0, 7);
    if (step >= DAY) return s.slice(0, 10);
    // times of day: the date where a day starts, so that labels over several days are not repeated
    if (((t % DAY) + DAY) % DAY === 0) return s.slice(0, 10);
    return step >= 60000 ? s.slice(11, 16) : s.slice(11, 19);
  }

  // ---------------------------------------------------------------- data ranges
  /** Data extents of the visible plots of a layer, per axis: {x: [lo, hi], y: [...], y2: [...]}. */
  function layerExtents(project, layer) {
    const T = BP.plottypes, ext = { x: [Infinity, -Infinity], y: [Infinity, -Infinity], y2: [Infinity, -Infinity] }, cats = { x: null, y: null };
    // near: the values closest to zero on each side, [largest negative, smallest positive] (log and reciprocal axes)
    const near = { x: [-Infinity, Infinity], y: [-Infinity, Infinity], y2: [-Infinity, Infinity] };
    let nTight = 0, nAll = 0;
    const grow = (k, a, b, nz) => {
      if (isFinite(a)) ext[k][0] = Math.min(ext[k][0], a);
      if (isFinite(b)) ext[k][1] = Math.max(ext[k][1], b);
      // without the plot's own values closest to zero, its range says what it can: a range above (below) zero
      const [n, p] = nz || [b < 0 ? b : -Infinity, a > 0 ? a : Infinity];
      if (n > near[k][0]) near[k][0] = n;
      if (p < near[k][1]) near[k][1] = p;
    };
    const stacks = stackBases(project, layer);
    layer.plots.forEach((pl, i) => {
      if (pl.visible === false) return;
      const t = T.TYPES[pl.type];
      if (!t || !t.range) return;
      const d = T.resolve(project, pl, layer, i);
      if (!d) return;
      const ck = t.horizontal ? 'y' : 'x';
      if (d.cats && !cats[ck]) cats[ck] = d.cats;
      const r = t.range(d, pl, layer, stacks.get(pl.id), ext);
      if (!r) return;
      nAll++; if (t.tight) nTight++;
      const ya = pl.axis === 'y2' ? 'y2' : 'y';
      if (r.x) grow('x', r.x[0], r.x[1], r.near && r.near.x);
      if (r.y) grow(ya, r.y[0], r.y[1], r.near && r.near.y);
    });
    return { ext, near, cats, tight: nAll > 0 && nTight === nAll };
  }
  /** For stacked columns, bars and areas: each plot's base values (the sum of the plots below it), per x index. */
  function stackBases(project, layer) {
    const T = BP.plottypes, out = new Map();
    for (const group of [['column', 'barMode'], ['bar', 'barMode'], ['area', 'areaMode']]) {
      const mode = layer[group[1]];
      if (mode !== 'stack' && mode !== 'percent') continue;
      const plots = layer.plots.filter(p => p.type === group[0] && p.visible !== false);
      if (plots.length < 1) continue;
      const data = plots.map(p => { const d = T.resolve(project, p, layer, layer.plots.indexOf(p)); return d && d.y ? d : null; });
      const n = data.reduce((m, d) => Math.max(m, d ? d.y.length : 0), 0);
      const totals = new Float64Array(n), acc = new Float64Array(n), accNeg = new Float64Array(n);
      if (mode === 'percent') for (const d of data) if (d) for (let i = 0; i < d.y.length; i++) if (isFinite(d.y[i])) totals[i] += Math.abs(d.y[i]);
      plots.forEach((p, k) => {
        const d = data[k];
        if (!d) return;
        const base = new Float64Array(d.y.length), top = new Float64Array(d.y.length);
        for (let i = 0; i < d.y.length; i++) {
          let v = isFinite(d.y[i]) ? d.y[i] : 0;
          if (mode === 'percent') v = totals[i] ? v / totals[i] * 100 : 0;
          const a = v >= 0 ? acc : accNeg;
          base[i] = a[i]; top[i] = a[i] + v; a[i] += v;
        }
        out.set(p.id, { base, top, percent: mode === 'percent' });
      });
    }
    return out;
  }

  // ---------------------------------------------------------------- render
  /** Render a graph with a painter. opts: { scale (painter units per point, informational), screen (draw page
   *  shadow etc. no), selection }. Returns hit-test info: { page: {w, h}, layers: [{frame, axes, plots, legend, ...}] }. */
  function render(project, g, P, opts) {
    opts = opts || {};
    const W = g.page.width * MM, H = g.page.height * MM, th = themeOf(g);
    const info = { page: { w: W, h: H }, layers: [], annotations: [] };
    if (g.page.bg && g.page.bg !== 'none') P.rect(0, 0, W, H, { fill: g.page.bg });
    const fs = g.page.fontSize || 10, fam = g.page.font || 'sans', ls = g.page.lineScale || 1, fg = th.fg;
    const env = { W, H, fs, fam, ls, fg, th, palette: D.PALETTES[g.page.palette] || D.PALETTES.default, project, graph: g, opts };
    g.layers.forEach((L, li) => {
      let li2;
      try { li2 = renderLayer(env, P, L, li); } catch (e) { li2 = { frame: { x: 0, y: 0, w: 0, h: 0 }, error: e.message, plots: [] }; if (typeof console !== 'undefined') console.error(e); }
      info.layers.push(li2);
    });
    for (const a of g.annotations || []) info.annotations.push(drawAnnotation(env, P, a, null, { x: 0, y: 0, w: W, h: H }));
    if (g.title) { const sz = fs * 1.3; P.text(W / 2, sz * 1.2, g.title, { size: sz, family: fam, color: fg, anchor: 'middle', bold: true }); }
    return info;
  }

  function renderLayer(env, P, L, li) {
    const T = BP.plottypes, { W, H, fs, fam, ls, fg, th } = env;
    const box = { x: L.box.x * W, y: L.box.y * H, w: L.box.w * W, h: L.box.h * H };
    const out = { id: L.id, index: li, type: L.type, box, plots: [], axes: {}, legend: null, annotations: [], colorbar: null };
    if (L.type === 'pie' || L.type === 'radar' || L.type === 'polar' || L.type === 'ternary' || L.type === '3d') {
      const frame = shrink(box, fs * 1.2);
      out.frame = frame;
      if (L.title) P.text(box.x + box.w / 2, box.y + fs * 1.3, L.title, { size: fs * 1.15, family: fam, color: fg, anchor: 'middle', bold: !!th.boldTitles });
      const ctxBase = { P, env, layer: L, frame: L.title ? { x: frame.x, y: frame.y + fs * 1.2, w: frame.w, h: frame.h - fs * 1.2 } : frame, out };
      T.renderSpecial(ctxBase);
      drawLegend(env, P, L, out, out.frame);
      for (const a of L.annotations || []) out.annotations.push(drawAnnotation(env, P, a, out, out.frame));
      return out;
    }
    const { ext, near, cats, tight } = layerExtents(env.project, L);
    const hasY2 = L.plots.some(p => p.axis === 'y2' && p.visible !== false) || L.axes.y2.show === true;
    const SYMBOLIC = ['scatter', 'linesymbol', 'bubble', 'cscatter', 'qq', 'stem'];
    const symbolic = L.plots.some(p => p.visible !== false && (SYMBOLIC.includes(p.type) || (p.style && p.style.symbol && p.style.symbol !== 'none' && ['line', 'spline', 'step'].includes(p.type))));
    const tickSize = fs * 0.9, titleSize = fs * 1.05, tickLen = fs * 0.4;
    // axis limits
    const lim = {}, flip = {};
    const logLike = sc => sc === 'log10' || sc === 'ln' || sc === 'log2';
    out.notes = [];
    for (const k of ['x', 'y', 'y2']) {
      const a = L.axes[k];
      let [lo, hi] = ext[k];
      if (!(lo <= hi)) { lo = cats[k] ? 0.5 : 0; hi = cats[k] ? Math.max(1.5, cats[k].length + 0.5) : 1; }
      const S = SCALES[a.scale] || SCALES.linear, [nNeg, nPos] = near[k];
      if (a.zero && a.scale === 'linear') { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
      if (logLike(a.scale) && !(lo > 0)) {
        // a log axis shows the values above zero: from the smallest of them (not a thousandth of the largest)
        if (nPos <= hi) lo = nPos;
        else if (hi > 0) lo = hi / 1000;
        else { lo = 1; hi = 10; if (ext[k][0] <= ext[k][1]) out.notes.push('No values above zero to show on the logarithmic ' + (k === 'y2' ? 'right y' : k) + ' axis.'); }
      } else if (a.scale === 'reciprocal' && lo < 0 && hi > 0) {
        // 1/v jumps at zero: the side of zero that holds values above zero, else the side below
        if (nPos < Infinity) lo = nPos; else hi = nNeg;
      }
      if (!S.ok(lo)) lo = a.scale === 'probit' ? 0.1 : hi > 0 ? hi / 1000 : 0.1;
      if (a.auto) {
        if (cats[k]) { lo = 0.5; hi = cats[k].length + 0.5; }
        else if (!(tight && k !== 'y2' && a.scale === 'linear')) {
          const d0 = lo, d1 = hi;
          [lo, hi] = niceRange(lo, hi, a.scale, 6);
          // symbols right at the edge of the frame would be cut in half: a small margin there (not at zero)
          if (symbolic && a.scale === 'linear' && hi > lo) { const span = hi - lo; if (hi - d1 < 0.01 * span && d1 !== 0) hi += 0.03 * span; if (d0 - lo < 0.01 * span && d0 !== 0) lo -= 0.03 * span; }
        }
      } else {
        // fixed limits: "from" above "to" turns the axis round (as in Origin); limits the scale cannot show (0 on a
        // log axis) give way to the data's own
        lo = a.min; hi = a.max;
        if (lo > hi) { [lo, hi] = [hi, lo]; flip[k] = true; }
        if (!S.ok(lo) || (logLike(a.scale) && !(lo > 0))) lo = logLike(a.scale) ? (nPos < hi ? nPos : hi > 0 ? hi / 1000 : 1) : a.scale === 'probit' ? 0.1 : lo;
        if (!S.ok(hi) || (logLike(a.scale) && !(hi > lo))) hi = logLike(a.scale) ? Math.max(lo * 10, ext[k][1] > lo ? ext[k][1] : 0) : a.scale === 'probit' ? 99.9 : hi;
        if (a.scale === 'reciprocal' && lo < 0 && hi > 0) { if (nPos < hi) lo = nPos; else hi = nNeg > lo ? nNeg : -lo / 1000; }
      }
      if (hi === lo && isFinite(lo)) { if (logLike(a.scale)) { lo /= Math.sqrt(10); hi *= Math.sqrt(10); } else { const d = lo === 0 ? 1 : Math.abs(lo) * 0.1; lo -= d; hi += d; } }
      if (!(isFinite(lo) && isFinite(hi) && hi > lo)) { lo = logLike(a.scale) ? 1 : 0; hi = logLike(a.scale) ? 10 : 1; }
      lim[k] = [lo, hi];
      if (a.auto) { a.min = lo; a.max = hi; }
    }
    // axis breaks: a stretch of values left out, shown as a gap with marks across the axis line
    const brk = {};
    for (const k of ['x', 'y', 'y2']) brk[k] = breakOf(L.axes[k], lim[k], !!cats[k]);
    // margins: tick labels and titles
    const tickFor = (k, len) => {
      const a = L.axes[k], b = brk[k];
      if (b) {
        // ticks of each side of the break, each in proportion to its length on the axis
        const t1 = tickValues(lim[k][0], b.b0, a.scale, a.step, a.minor, Math.max(2, Math.round(len * b.at / (k === 'x' ? fs * 6 : fs * 3.2))));
        const t2 = tickValues(b.b1, lim[k][1], a.scale, a.step, a.minor, Math.max(2, Math.round(len * (1 - b.at) / (k === 'x' ? fs * 6 : fs * 3.2))));
        const tol = 1e-9 * Math.abs(lim[k][1] - lim[k][0]);
        // not at the edges of the gap, where the labels of both sides would run into each other
        return { majors: t1.majors.filter(v => v < b.b0 - tol).concat(t2.majors.filter(v => v > b.b1 + tol)), minors: t1.minors.filter(v => v < b.b0).concat(t2.minors.filter(v => v > b.b1)), step: Math.min(t1.step || Infinity, t2.step || Infinity) };
      }
      if (a.format === 'date') return dateTicks(lim[k][0], lim[k][1], Math.max(2, Math.round(len / (fs * 7))));
      if (cats[k] && !a.step && a.scale === 'linear') return tickValues(lim[k][0], lim[k][1], 'linear', cats[k].length > 60 ? 0 : 1, 0, 10);
      return tickValues(lim[k][0], lim[k][1], a.scale, a.step, a.minor, Math.max(2, Math.round(len / (k === 'x' ? fs * 6 : fs * 3.2))));
    };
    const labelsOf = (k, tv) => {
      const a = L.axes[k];
      if (cats[k] && a.format === 'auto') return tv.majors.map(v => (Math.abs(v - Math.round(v)) < 1e-9 && cats[k][Math.round(v) - 1] !== undefined ? String(cats[k][Math.round(v) - 1]) : ''));
      return tv.majors.map(v => tickLabel(v, a, tv.step));
    };
    const showX = L.axes.x.show !== false, showY = L.axes.y.show !== false;
    let tvX0 = tickFor('x', box.w * 0.8), tvY0 = tickFor('y', box.h * 0.8), tvY20 = hasY2 ? tickFor('y2', box.h * 0.8) : null;
    const wmax = labels => labels.reduce((m, s) => Math.max(m, D.measure(s, tickSize, fam)), 0);
    const yLabW = showY && L.axes.y.labels !== false ? wmax(labelsOf('y', tvY0)) : 0;
    const y2LabW = hasY2 && L.axes.y2.show !== false && L.axes.y2.labels !== false ? wmax(labelsOf('y2', tvY20)) : 0;
    const xLabH = showX && L.axes.x.labels !== false ? tickSize * 1.15 : 0;
    const colorbarW = T.needsColorbar(env.project, L) && L.colorbar.show !== false ? T.colorbarWidth(env, L) + fs * 1.3 : 0;
    const legendOut = L.legend.show && (L.legend.pos === 'right' || L.legend.pos === 'outside-right') ? legendSize(env, L).w + fs : 0;
    const legendTop = L.legend.show && L.legend.pos === 'top' ? legendSize(env, L).h + fs * 0.5 : 0;
    const legendBottom = L.legend.show && L.legend.pos === 'bottom' ? legendSize(env, L).h + fs * 0.5 : 0;
    const pad = fs * 0.6, tsz = k => (L.axes[k].titleSize > 0 ? L.axes[k].titleSize : titleSize);   // an axis title may have a size of its own
    const left = pad + (showY ? tickLen + fs * 0.3 + yLabW + (L.axes.y.title ? tsz('y') * 1.5 : 0) : 0);
    const right = pad + Math.max(fs * 0.8, hasY2 && L.axes.y2.show !== false ? tickLen + fs * 0.3 + y2LabW + (L.axes.y2.title ? tsz('y2') * 1.5 : 0) : 0) + colorbarW + legendOut;
    const top = pad + (L.title ? fs * 1.8 : fs * 0.4) + legendTop + (L.axes.x.opposite && L.axes.x.labels !== false ? xLabH : 0);
    const bottom = pad + (showX ? tickLen + fs * 0.3 + xLabH + (L.axes.x.title ? tsz('x') * 1.55 : 0) : 0) + legendBottom;
    const frame = L.frameRect ? { x: L.frameRect.x * W, y: L.frameRect.y * H, w: L.frameRect.w * W, h: L.frameRect.h * H } : { x: box.x + left, y: box.y + top, w: Math.max(10, box.w - left - right), h: Math.max(10, box.h - top - bottom) };
    out.frame = frame;
    // axes transforms
    const mk = (k, p0, p1) => {
      const a = L.axes[k], S = SCALES[a.scale] || SCALES.linear, [lo, hi] = lim[k];
      const f0 = S.f(lo), f1 = S.f(hi), rev = !!a.reverse !== !!flip[k];
      const A = { key: k, model: a, min: lo, max: hi, scale: a.scale, S, p0: rev ? p1 : p0, p1: rev ? p0 : p1 };
      A.toPx = v => { const t = S.f(v); return A.p0 + (t - f0) / (f1 - f0) * (A.p1 - A.p0); };
      A.fromPx = p => S.inv(f0 + (p - A.p0) / (A.p1 - A.p0) * (f1 - f0));
      const b = brk[k];
      if (b) {
        // two pieces: [lo, b0] up to the gap, [b1, hi] after it; values in the break cross the gap
        const g = Math.min(fs * 0.9, Math.abs(A.p1 - A.p0) * 0.1) * Math.sign(A.p1 - A.p0), pb = A.p0 + b.at * (A.p1 - A.p0);
        const e0 = pb - g / 2, e1 = pb + g / 2, fb0 = S.f(b.b0), fb1 = S.f(b.b1);
        A.toPx = v => { const t = S.f(v); return v <= b.b0 ? A.p0 + (t - f0) / (fb0 - f0) * (e0 - A.p0) : v >= b.b1 ? e1 + (t - fb1) / (f1 - fb1) * (A.p1 - e1) : e0 + (t - fb0) / (fb1 - fb0) * (e1 - e0); };
        A.fromPx = p => { const s0 = (p - A.p0) / (e0 - A.p0), s1 = (p - e1) / (A.p1 - e1); return S.inv(s0 <= 1 ? f0 + s0 * (fb0 - f0) : s1 >= 0 ? fb1 + s1 * (f1 - fb1) : fb0 + (p - e0) / (e1 - e0) * (fb1 - fb0)); };
        A.brk = { b0: b.b0, b1: b.b1, e0, e1 };
      }
      return A;
    };
    const ax = mk('x', frame.x, frame.x + frame.w), ay = mk('y', frame.y + frame.h, frame.y), ay2 = mk('y2', frame.y + frame.h, frame.y);
    out.axes = { x: ax, y: ay, y2: hasY2 ? ay2 : null };
    const tvX = tickFor('x', frame.w), tvY = tickFor('y', frame.h), tvY2 = hasY2 ? tickFor('y2', frame.h) : null;
    // background and grid
    const layerBg = L.bg || th.layerBg;
    if (layerBg && layerBg !== 'none') P.rect(frame.x, frame.y, frame.w, frame.h, { fill: layerBg });
    const gridColor = th.gridColor, gw = (th.gridWidth || 0.5) * ls;
    const gridOn = k => (L.axes[k].grid === null || L.axes[k].grid === undefined ? th.grid : L.axes[k].grid);
    const inside = (v, A) => { const p = A.toPx(v); return isFinite(p) && p >= Math.min(A.p0, A.p1) - 0.01 && p <= Math.max(A.p0, A.p1) + 0.01; };
    if (L.axes.x.minorGrid) for (const v of tvX.minors) if (inside(v, ax)) P.line(ax.toPx(v), frame.y, ax.toPx(v), frame.y + frame.h, { stroke: gridColor, width: gw * 0.6, opacity: 0.6 });
    if (L.axes.y.minorGrid) for (const v of tvY.minors) if (inside(v, ay)) P.line(frame.x, ay.toPx(v), frame.x + frame.w, ay.toPx(v), { stroke: gridColor, width: gw * 0.6, opacity: 0.6 });
    if (gridOn('x')) for (const v of tvX.majors) if (inside(v, ax)) P.line(ax.toPx(v), frame.y, ax.toPx(v), frame.y + frame.h, { stroke: gridColor, width: gw });
    if (gridOn('y')) for (const v of tvY.majors) if (inside(v, ay)) P.line(frame.x, ay.toPx(v), frame.x + frame.w, ay.toPx(v), { stroke: gridColor, width: gw });
    // plots
    const stacks = stackBases(env.project, L);
    const nBars = { column: L.plots.filter(p => p.type === 'column' && p.visible !== false).length, bar: L.plots.filter(p => p.type === 'bar' && p.visible !== false).length };
    const barIdx = { column: 0, bar: 0 };
    let ci = 0;
    L.plots.forEach((pl, i) => {
      const t = T.TYPES[pl.type];
      const color = pl.style.color || env.palette[ci % env.palette.length];
      ci++;
      if (pl.visible === false || !t) { out.plots.push({ id: pl.id, points: null }); return; }
      const d = T.resolve(env.project, pl, L, i);
      const yA = pl.axis === 'y2' && hasY2 ? ay2 : ay;
      const off = { dx: (L.offset.dx || 0) * i, dy: (L.offset.dy || 0) * i };
      const ctx = { P, env, layer: L, plot: pl, d, ax, ay: yA, frame, color, st: T.style(pl, color, env), stack: stacks.get(pl.id), off,
        bar: pl.type in nBars ? { n: L.barMode === 'group' ? nBars[pl.type] : 1, i: L.barMode === 'group' ? barIdx[pl.type]++ : 0 } : null, hits: [] };
      if (d && d.error) { out.plots.push({ id: pl.id, points: [], error: d.error }); return; }
      // symbols may stick out of the frame by their radius; lines and areas stop at it
      const m = SYMBOLIC.includes(pl.type) || (ctx.st.symbol && ctx.st.symbol !== 'none' && ['line', 'linesymbol', 'spline', 'step'].includes(pl.type)) ? ctx.st.ss / 2 + 1 : 0.5;
      P.clip(frame.x - m, frame.y - m, frame.w + 2 * m, frame.h + 2 * m);
      if (d) { try { t.draw(ctx); } catch (e) { ctx.error = e.message; if (typeof console !== 'undefined') console.error(e); } }
      P.unclip();
      out.plots.push({ id: pl.id, points: ctx.hits, error: ctx.error || null, axis: yA.key });
    });
    // frame and axes
    const axColor = k => L.axes[k].color || fg, lw = 0.8 * ls;
    const frameOn = L.frame === null || L.frame === undefined ? th.frame : L.frame;
    const tickDir = k => L.axes[k].ticks || th.ticks;
    const mirror = k => (L.axes[k].opposite === null || L.axes[k].opposite === undefined ? th.mirror : L.axes[k].opposite);
    if (frameOn) P.rect(frame.x, frame.y, frame.w, frame.h, { stroke: fg, width: lw, join: 'miter' });
    const drawAxis = (k, A, tv, side) => {
      const a = L.axes[k];
      if (a.show === false) return null;
      const col = axColor(k), dir = tickDir(k), horiz = k === 'x';
      const pos = horiz ? (side === 'far' ? frame.y : frame.y + frame.h) : (side === 'far' ? frame.x + frame.w : frame.x);
      const sgn = (horiz ? (side === 'far' ? -1 : 1) : (side === 'far' ? 1 : -1));
      if (!frameOn || a.color) { if (horiz) P.line(frame.x, pos, frame.x + frame.w, pos, { stroke: col, width: a.lineWidth || lw }); else P.line(pos, frame.y, pos, frame.y + frame.h, { stroke: col, width: a.lineWidth || lw }); }
      const tick = (v, len) => {
        const p = A.toPx(v);
        if (!isFinite(p) || p < Math.min(A.p0, A.p1) - 0.01 || p > Math.max(A.p0, A.p1) + 0.01) return;
        if (dir === 'none') return;
        const from = dir === 'out' ? 0 : -len, to = dir === 'in' ? 0 : len;   // outward is +sgn
        if (horiz) P.line(p, pos + sgn * from, p, pos + sgn * to, { stroke: col, width: lw });
        else P.line(pos + sgn * from, p, pos + sgn * to, p, { stroke: col, width: lw });
      };
      for (const v of tv.majors) tick(v, tickLen);
      for (const v of tv.minors) tick(v, tickLen * 0.55);
      const region = { k, side, x: horiz ? frame.x : (side === 'far' ? pos : box.x), y: horiz ? (side === 'far' ? box.y : pos) : frame.y, w: horiz ? frame.w : (side === 'far' ? box.x + box.w - pos : pos - box.x), h: horiz ? (side === 'far' ? pos - box.y : box.y + box.h - pos) : frame.h };
      if (side === 'far' && !(k === 'y2')) return region;
      if (a.labels === false) return region;
      const labs = labelsOf(k, tv), off = (dir === 'out' || dir === 'both' ? tickLen : 0) + fs * 0.3;
      let maxW = 0;
      tv.majors.forEach((v, j) => {
        const p = A.toPx(v);
        if (!isFinite(p) || p < Math.min(A.p0, A.p1) - 0.01 || p > Math.max(A.p0, A.p1) + 0.01 || !labs[j]) return;
        if (horiz) P.text(p, pos + off + tickSize * 0.8, labs[j], { size: tickSize, family: fam, color: col, anchor: 'middle' });
        else { P.text(pos + sgn * off, p, labs[j], { size: tickSize, family: fam, color: col, anchor: sgn < 0 ? 'end' : 'start', base: 'middle' }); maxW = Math.max(maxW, D.measure(labs[j], tickSize, fam)); }
      });
      if (a.title) {
        const ts = a.titleSize > 0 ? a.titleSize : titleSize;
        const tsty = { size: ts, family: fam, color: a.titleColor || col, anchor: 'middle', bold: !!th.boldTitles };
        if (horiz) P.text(frame.x + frame.w / 2, pos + off + tickSize * 1.15 + ts * 1.15, a.title, tsty);
        else P.text(pos + sgn * (off + maxW + ts * 0.55), frame.y + frame.h / 2, a.title, Object.assign(tsty, { rotate: sgn < 0 ? 90 : -90, base: sgn < 0 ? 'bottom' : 'bottom' }));
      }
      return region;
    };
    out.axisRegions = [];
    const push = r => { if (r) out.axisRegions.push(r); };
    push(drawAxis('x', ax, tvX, 'near'));
    push(drawAxis('y', ay, tvY, 'near'));
    if (mirror('x') && showX) drawAxis('x', ax, tvX, 'far');
    if (hasY2) push(drawAxis('y2', ay2, tvY2, 'far'));
    else if (mirror('y') && showY) drawAxis('y', ay, tvY, 'far');
    // the breaks: the axis lines cut, and two slanted marks
    const bg = env.graph.page.bg && env.graph.page.bg !== 'none' ? env.graph.page.bg : '#ffffff';
    for (const A of [ax, ay, hasY2 ? ay2 : null]) {
      if (!A || !A.brk || L.axes[A.key].show === false) continue;
      const { e0, e1 } = A.brk, s = fs * 0.32, horiz = A.key === 'x';
      const sides = horiz ? [frame.y + frame.h].concat(frameOn || mirror('x') ? [frame.y] : []) : (A.key === 'y2' ? [frame.x + frame.w] : [frame.x].concat(frameOn || (mirror('y') && !hasY2) ? [frame.x + frame.w] : []));
      for (const pos of sides) {
        const st = { stroke: axColor(A.key), width: lw };
        if (horiz) { P.rect(Math.min(e0, e1), pos - s * 1.6, Math.abs(e1 - e0), s * 3.2, { fill: bg }); for (const e of [e0, e1]) P.line(e - s * 0.6, pos + s * 1.3, e + s * 0.6, pos - s * 1.3, st); }
        else { P.rect(pos - s * 1.6, Math.min(e0, e1), s * 3.2, Math.abs(e1 - e0), { fill: bg }); for (const e of [e0, e1]) P.line(pos - s * 1.3, e + s * 0.6, pos + s * 1.3, e - s * 0.6, st); }
      }
    }
    if (L.title) P.text(frame.x + frame.w / 2, box.y + pad + fs * 1.1, L.title, { size: fs * 1.15, family: fam, color: fg, anchor: 'middle', bold: !!th.boldTitles });
    // colour scale, legend, annotations
    if (colorbarW) out.colorbar = T.drawColorbar({ P, env, layer: L, frame, x: frame.x + frame.w + (hasY2 ? tickLen + y2LabW + fs * 1.5 + (L.axes.y2.title ? tsz('y2') * 1.5 : 0) : fs * 0.9) });
    drawLegend(env, P, L, out, frame);
    for (const a of L.annotations || []) out.annotations.push(drawAnnotation(env, P, a, out, frame));
    // why the frame stays empty (no values a log axis can show), on screen only
    if (out.notes.length && !(env.opts && env.opts.export)) out.notes.forEach((t, i) => P.text(frame.x + frame.w / 2, frame.y + frame.h / 2 + (i - (out.notes.length - 1) / 2) * fs * 1.3, t, { size: fs * 0.95, family: fam, color: th.muted || '#888888', anchor: 'middle' }));
    return out;
  }
  const shrink = (r, d) => ({ x: r.x + d, y: r.y + d, w: Math.max(1, r.w - 2 * d), h: Math.max(1, r.h - 2 * d) });
  /** An axis's break { b0, b1, at } when it has one inside its range (a.breakFrom, a.breakTo; a.breakAt: where on the axis,
   *  as a fraction from its start, 0.5 by default), else null. Not on categories or dates. */
  function breakOf(a, lim, categorical) {
    if (!a || categorical || a.format === 'date' || !isFinite(a.breakFrom) || !isFinite(a.breakTo) || a.breakFrom === a.breakTo || a.breakFrom === null || a.breakTo === null) return null;
    const b0 = Math.min(a.breakFrom, a.breakTo), b1 = Math.max(a.breakFrom, a.breakTo);
    if (!(b0 > lim[0] && b1 < lim[1])) return null;
    const S = SCALES[a.scale] || SCALES.linear;
    if (!S.ok(b0) || !S.ok(b1)) return null;
    return { b0, b1, at: Math.min(0.9, Math.max(0.1, isFinite(a.breakAt) && a.breakAt !== null ? a.breakAt : 0.5)) };
  }

  // ---------------------------------------------------------------- legend
  function legendEntries(env, L) {
    const T = BP.plottypes, out = [];
    L.plots.forEach((p, i) => {
      if (p.visible === false || p.legend === false) return;
      const t = T.TYPES[p.type];
      if (!t) return;
      const color = p.style.color || env.palette[i % env.palette.length];
      if (t.legendItems) { for (const it of t.legendItems(env.project, p, L, i, color, env)) out.push(it); return; }
      out.push({ text: T.plotName(env.project, p), plot: p, color, st: T.style(p, color, env), type: p.type });
    });
    return out;
  }
  function legendSize(env, L) {
    const items = legendEntries(env, L), sz = L.legend.size || env.fs * 0.9, cols = Math.max(1, L.legend.cols || 1);
    const rows = Math.ceil(items.length / cols), sw = sz * 2.2;
    const colW = items.reduce((m, it) => Math.max(m, D.measure(it.text, sz, env.fam)), 0) + sw + sz * 0.9;
    return { w: colW * Math.min(cols, items.length || 1) + sz * 0.6, h: rows * sz * 1.35 + sz * 0.6, items, sz, sw, cols, colW };
  }
  function drawLegend(env, P, L, out, frame) {
    if (!L.legend || !L.legend.show) return;
    const T = BP.plottypes, s = legendSize(env, L);
    if (!s.items.length || (s.items.length === 1 && !L.legend.always && L.plots.length === 1)) return;
    let pos = L.legend.pos || 'tr';
    const m = env.fs * 0.5;
    if (pos === 'auto') pos = L.type === 'xy' ? bestCorner(out, frame, s, m) : 'tr';
    let x, y;
    if (pos === 'custom') {
      x = frame.x + L.legend.x * frame.w; y = frame.y + (1 - L.legend.y) * frame.h;
      // inside the frame when it fits (a legend placed for another program's fonts can be wider here)
      if (s.w < frame.w) x = Math.max(frame.x, Math.min(x, frame.x + frame.w - s.w));
      if (s.h < frame.h) y = Math.max(frame.y, Math.min(y, frame.y + frame.h - s.h));
    }
    else if (pos === 'right' || pos === 'outside-right') { x = frame.x + frame.w + env.fs * (out.colorbar ? 6 : 1) + (out.axes && out.axes.y2 ? env.fs * 4 : 0); y = frame.y; }
    else if (pos === 'top') { x = frame.x + (frame.w - s.w) / 2; y = frame.y - s.h - env.fs * 0.3; }
    else if (pos === 'bottom') { x = frame.x + (frame.w - s.w) / 2; y = out.box ? out.box.y + out.box.h - s.h - env.fs * 0.2 : frame.y + frame.h + env.fs * 3; }
    else { x = pos[1] === 'l' ? frame.x + m : frame.x + frame.w - s.w - m; y = pos[0] === 't' ? frame.y + m : frame.y + frame.h - s.h - m; }
    if (L.legend.frame) P.rect(x, y, s.w, s.h, { fill: env.graph.page.bg && env.graph.page.bg !== 'none' ? env.graph.page.bg : '#ffffff', stroke: env.fg, width: 0.5 * env.ls, fillOpacity: 0.9 });
    s.items.forEach((it, k) => {
      const c = k % s.cols, r = Math.floor(k / s.cols), ix = x + s.sz * 0.4 + c * s.colW, iy = y + s.sz * 0.3 + r * s.sz * 1.35 + s.sz * 0.65;
      T.swatch(P, it, ix, iy, s.sw, s.sz, env);
      P.text(ix + s.sw + s.sz * 0.4, iy, it.text, { size: s.sz, family: env.fam, color: env.fg, base: 'middle' });
    });
    out.legend = { x, y, w: s.w, h: s.h };
  }

  /** The inside corner where the legend covers the fewest data points and bars. */
  function bestCorner(out, frame, s, m) {
    let best = 'tr', bestScore = Infinity;
    const pts = (out.plots || []).flatMap(q => q.points || []);
    for (const c of ['tr', 'tl', 'br', 'bl']) {
      const r = { x: c[1] === 'l' ? frame.x + m : frame.x + frame.w - s.w - m, y: c[0] === 't' ? frame.y + m : frame.y + frame.h - s.h - m, w: s.w, h: s.h };
      let score = 0;
      for (const h of pts) {
        if (h.r) { if (h.r.x < r.x + r.w && h.r.x + h.r.w > r.x && h.r.y < r.y + r.h && h.r.y + h.r.h > r.y) score += 3; }
        else if (h.x >= r.x - 2 && h.x <= r.x + r.w + 2 && h.y >= r.y - 2 && h.y <= r.y + r.h + 2) score++;
      }
      if (score < bestScore) { bestScore = score; best = c; }
    }
    return best;
  }

  // ---------------------------------------------------------------- annotations
  /** a = { type: 'text'|'arrow'|'line'|'rect'|'ellipse'|'hline'|'vline'|'band', coords: 'data'|'frame'|'page',
   *        x, y, x2, y2, text, size, color, width, dash, fill, opacity, rotate } */
  function drawAnnotation(env, P, a, lo, frame) {
    const toPt = (x, y) => {
      if (a.coords === 'data' && lo && lo.axes && lo.axes.x) { const ya = a.axis === 'y2' && lo.axes.y2 ? lo.axes.y2 : lo.axes.y; return [lo.axes.x.toPx(x), ya.toPx(y)]; }
      if (a.coords === 'page') return [x * env.W, y * env.H];
      return [frame.x + x * frame.w, frame.y + (1 - y) * frame.h];
    };
    const color = a.color || env.fg, w = (a.width || 1) * env.ls, st = { stroke: color, width: w, dash: a.dash ? D.dashFor(a.dash, w) : null, fill: a.fill || 'none', fillOpacity: a.opacity === undefined ? 0.25 : a.opacity };
    const r = { id: a.id, type: a.type };
    if (a.type === 'hline' || a.type === 'vline') {
      if (!lo || !lo.axes || !lo.axes.x) return r;
      const ya = a.axis === 'y2' && lo.axes.y2 ? lo.axes.y2 : lo.axes.y;
      if (a.type === 'hline') { const y = ya.toPx(a.y); if (isFinite(y)) { P.line(frame.x, y, frame.x + frame.w, y, st); if (a.text) P.text(frame.x + frame.w - 2, y - 2, a.text, { size: (a.size || env.fs * 0.85), family: env.fam, color, anchor: 'end' }); } Object.assign(r, { x: frame.x, y: y - 3, w: frame.w, h: 6 }); }
      else { const x = lo.axes.x.toPx(a.x); if (isFinite(x)) { P.line(x, frame.y, x, frame.y + frame.h, st); if (a.text) P.text(x + 2, frame.y + (a.size || env.fs * 0.85) + 2, a.text, { size: (a.size || env.fs * 0.85), family: env.fam, color }); } Object.assign(r, { x: x - 3, y: frame.y, w: 6, h: frame.h }); }
      return r;
    }
    if (a.type === 'band') {
      if (!lo || !lo.axes || !lo.axes.x) return r;
      const ya = lo.axes.y, y1 = ya.toPx(a.y), y2 = ya.toPx(a.y2);
      P.rect(frame.x, Math.min(y1, y2), frame.w, Math.abs(y2 - y1), { fill: a.fill || color, fillOpacity: a.opacity === undefined ? 0.15 : a.opacity });
      return Object.assign(r, { x: frame.x, y: Math.min(y1, y2), w: frame.w, h: Math.abs(y2 - y1) });
    }
    const [x1, y1] = toPt(a.x, a.y);
    if (a.type === 'text') {
      const sz = a.size || env.fs, tw = D.measure(a.text || '', sz, env.fam, a.bold);
      if (a.box) P.rect(x1 - 3, y1 - sz, tw + 6, sz * 1.35, { fill: a.boxFill || '#ffffff', stroke: color, width: 0.5 * env.ls });
      P.text(x1, y1, a.text || '', { size: sz, family: env.fam, color, bold: a.bold, italic: a.italic, rotate: a.rotate || 0 });
      return Object.assign(r, { x: x1 - 2, y: y1 - sz, w: tw + 4, h: sz * 1.3 });
    }
    const [x2, y2] = toPt(a.x2, a.y2);
    if (a.type === 'line' || a.type === 'arrow') {
      P.line(x1, y1, x2, y2, st);
      if (a.type === 'arrow') {
        const ang = Math.atan2(y2 - y1, x2 - x1), hl = Math.max(4, w * 4), hw = hl * 0.45;
        P.path([['M', x2, y2], ['L', x2 - hl * Math.cos(ang) + hw * Math.sin(ang), y2 - hl * Math.sin(ang) - hw * Math.cos(ang)], ['L', x2 - hl * Math.cos(ang) - hw * Math.sin(ang), y2 - hl * Math.sin(ang) + hw * Math.cos(ang)], ['Z']], { fill: color, stroke: color, width: w * 0.5 });
      }
      return Object.assign(r, { x: Math.min(x1, x2) - 3, y: Math.min(y1, y2) - 3, w: Math.abs(x2 - x1) + 6, h: Math.abs(y2 - y1) + 6, line: [x1, y1, x2, y2] });
    }
    if (a.type === 'rect') { P.rect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1), st); }
    if (a.type === 'ellipse') {
      const cx = (x1 + x2) / 2, cy = (y1 + y2) / 2, rx = Math.abs(x2 - x1) / 2, ry = Math.abs(y2 - y1) / 2, k = 0.5523;
      P.path([['M', cx + rx, cy], ['C', cx + rx, cy + ry * k, cx + rx * k, cy + ry, cx, cy + ry], ['C', cx - rx * k, cy + ry, cx - rx, cy + ry * k, cx - rx, cy], ['C', cx - rx, cy - ry * k, cx - rx * k, cy - ry, cx, cy - ry], ['C', cx + rx * k, cy - ry, cx + rx, cy - ry * k, cx + rx, cy], ['Z']], st);
    }
    return Object.assign(r, { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) });
  }

  // ---------------------------------------------------------------- hit testing (page points)
  const inRect = (r, x, y, m) => r && x >= r.x - (m || 0) && x <= r.x + r.w + (m || 0) && y >= r.y - (m || 0) && y <= r.y + r.h + (m || 0);
  /** The data point nearest to (x, y) within `radius` points: { layer, plot, index, x, y (page), dist }. */
  function nearest(info, x, y, radius, onlyLayer) {
    let best = null;
    info.layers.forEach((L, li) => {
      if (onlyLayer !== undefined && li !== onlyLayer) return;
      (L.plots || []).forEach((pl, pi) => {
        const pts = pl.points;
        if (!pts) return;
        for (const h of pts) {
          const d = Math.hypot(h.x - x, h.y - y);
          if (d <= radius && (!best || d < best.dist)) best = { layer: li, plot: pi, index: h.i, x: h.x, y: h.y, vx: h.vx, vy: h.vy, label: h.label, dist: d };
        }
      });
    });
    return best;
  }
  /** What is under the mouse: an annotation, the legend, an axis, a data point, the frame or the page. */
  function hitTest(info, x, y) {
    for (let k = info.annotations.length - 1; k >= 0; k--) if (inRect(info.annotations[k], x, y, 3)) return { kind: 'annotation', page: true, index: k, id: info.annotations[k].id };
    for (let li = info.layers.length - 1; li >= 0; li--) {
      const L = info.layers[li];
      for (let k = (L.annotations || []).length - 1; k >= 0; k--) if (inRect(L.annotations[k], x, y, 3)) return { kind: 'annotation', layer: li, index: k, id: L.annotations[k].id };
      if (inRect(L.legend, x, y)) return { kind: 'legend', layer: li };
      if (inRect(L.colorbar, x, y)) return { kind: 'colorbar', layer: li };
      const n = nearest(info, x, y, 6, li);
      if (n) return Object.assign({ kind: 'point' }, n);
      if (inRect(L.frame, x, y)) return { kind: 'frame', layer: li };
      for (const r of L.axisRegions || []) if (inRect(r, x, y)) return { kind: 'axis', layer: li, axis: r.k };
      if (inRect(L.box, x, y)) return { kind: 'layer', layer: li };
    }
    return { kind: 'page' };
  }

  // ---------------------------------------------------------------- export
  const pageSize = g => ({ w: g.page.width * MM, h: g.page.height * MM });
  function toSVG(project, g) { const s = pageSize(g), P = D.svgPainter(s.w, s.h); render(project, g, P, { export: true }); return P.done(g.title || g.name); }
  function toPDF(project, g) { const s = pageSize(g), P = D.pdfPainter(s.w, s.h); render(project, g, P, { export: true }); return P.done(g.title || g.name); }
  function toEPS(project, g) { const s = pageSize(g), P = D.epsPainter(s.w, s.h); render(project, g, P, { export: true }); return P.done(g.title || g.name); }
  /** RGBA pixels of the graph at `dpi` (browser only: draws on a canvas). */
  function rasterize(project, g, dpi, opts) {
    const s = pageSize(g), k = (dpi || 300) / 72, w = Math.max(1, Math.round(s.w * k)), h = Math.max(1, Math.round(s.h * k));
    if (w * h > 16384 * 16384) throw new Error('The image would be too large (' + w + ' × ' + h + ' pixels): lower the resolution.');
    const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
    const ctx = c.getContext('2d');
    if (opts && opts.transparent) { const bg = g.page.bg; g.page.bg = 'none'; try { render(project, g, D.canvasPainter(ctx, k), { export: true }); } finally { g.page.bg = bg; } }
    else { ctx.fillStyle = g.page.bg && g.page.bg !== 'none' ? g.page.bg : '#ffffff'; ctx.fillRect(0, 0, w, h); render(project, g, D.canvasPainter(ctx, k), { export: true }); }
    const id = ctx.getImageData(0, 0, w, h);
    return { width: w, height: h, data: new Uint8Array(id.data.buffer.slice(0)) };
  }

  BP.graph = { MM, THEMES, PAGE_PRESETS, SCALES, SCALE_NAMES, newAxis, newLayer, newGraph, newPlot, reviveGraph, themeOf, applyTheme, niceNum, niceRange, tickValues, tickLabel, dateTicks,
    layerExtents, stackBases, render, legendEntries, nearest, hitTest, inRect, pageSize, toSVG, toPDF, toEPS, rasterize };
})(typeof window !== 'undefined' ? (window.BP = window.BP || {}) : (globalThis.BP = globalThis.BP || {}));
