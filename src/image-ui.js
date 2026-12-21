/* BlueMolPlot — image dialogs (added to BP.analysis): operations on the active matrix (an imported picture or any matrix),
 * line profiles, particle counting, colour channels, and the digitizer that reads data points off a picture of a graph. */
(function (BP) {
  'use strict';
  const { h, form, dialog, num } = BP.ui, D = BP.data, U = BP.util, I = BP.image, G = BP.graph;
  const H = () => BP.analysis.helpers;
  const app = () => H().app();
  const R = (book, sheet, col) => ({ book: book.id, sheet: sheet.id, col: col.id });

  function matrixCtx() {
    const m = app().ctx().matrix;
    if (!m) throw new Error('Open a matrix (an imported picture, or any matrix) first.');
    return m;
  }
  /** Put a result into the matrix (or a new one): z and, when the size changes, its grid. Its colours go: they no longer
   *  match its values. */
  function store(m, res, asNew, label) {
    let target = m;
    if (asNew) { target = D.newMatrix(app().project, { name: D.nextName(app().project, m.name), nx: res.nx, ny: res.ny, x0: res.x0, x1: res.x1, y0: res.y0, y1: res.y1, zName: res.zName || m.zName, zUnits: m.zUnits, xName: res.xName || m.xName, yName: res.yName || m.yName }); target.comments = label + ' of ' + m.name; }
    Object.assign(target, { nx: res.nx, ny: res.ny, x0: res.x0, x1: res.x1, y0: res.y0, y1: res.y1, z: res.z.slice() });
    if (res.xName) target.xName = res.xName;
    if (res.yName) target.yName = res.yName;
    if (!asNew) { delete target.picture; target.comments = (target.comments ? target.comments + '\n' : '') + label; }
    return target;
  }

  // ---------------------------------------------------------------- operations
  async function imageOpsDialog() {
    const m = matrixCtx(), [lo, hi] = I.extent(m.z);
    const f = form([{ type: 'note', text: m.name + ': ' + m.nx + ' × ' + m.ny + ' cells, values ' + num(lo) + ' to ' + num(hi) },
      { key: 'op', label: 'Operation', type: 'select', value: app().prefs.imageOp || 'gauss', options: [['gauss', 'Smooth (Gaussian)'], ['median', 'Median filter (removes noise spikes)'], ['sobel', 'Edges (Sobel gradient)'], ['threshold', 'Threshold (black and white)'], ['invert', 'Invert'], ['equalize', 'Equalize the histogram'], ['background', 'Subtract the background'], ['rotate', 'Rotate'], ['flip', 'Flip'], ['crop', 'Crop'], ['resize', 'Resize']] },
      { key: 'sigma', label: 'Width σ (cells)', type: 'number', value: 1.5, show: v => v.op === 'gauss' },
      { key: 'radius', label: 'Radius (cells)', type: 'number', value: 2, step: 1, show: v => v.op === 'median' },
      { key: 'level', label: 'Level', type: 'number', placeholder: 'automatic (Otsu)', show: v => v.op === 'threshold' },
      { key: 'below', label: 'Keep the values below the level', type: 'check', show: v => v.op === 'threshold' },
      { key: 'ball', label: 'Largest feature (cells)', type: 'number', value: 15, step: 1, show: v => v.op === 'background', help: 'The background is what is left when features up to this size are removed' },
      { key: 'dark', label: 'Dark features on a light background', type: 'check', show: v => v.op === 'background' },
      { key: 'turn', label: 'Turn', type: 'select', options: [['1', '90° counter-clockwise'], ['2', '180°'], ['3', '90° clockwise']], show: v => v.op === 'rotate' },
      { key: 'dir', label: 'Direction', type: 'select', options: [['h', 'Left–right'], ['v', 'Top–bottom']], show: v => v.op === 'flip' },
      { key: 'x0', label: 'X from', type: 'number', value: m.x0, show: v => v.op === 'crop' }, { key: 'x1', label: 'X to', type: 'number', value: m.x1, show: v => v.op === 'crop' },
      { key: 'y0', label: 'Y from', type: 'number', value: m.y0, show: v => v.op === 'crop' }, { key: 'y1', label: 'Y to', type: 'number', value: m.y1, show: v => v.op === 'crop' },
      { key: 'nx', label: 'Columns', type: 'number', value: m.nx, step: 1, show: v => v.op === 'resize' }, { key: 'ny', label: 'Rows', type: 'number', value: m.ny, step: 1, show: v => v.op === 'resize' },
      { key: 'asNew', label: 'As a new matrix (else the matrix changes; Undo brings it back)', type: 'check', value: false }]);
    const r = await dialog({ title: 'Image and matrix operations', body: f.el, buttons: [{ label: 'Cancel', value: null }, { label: 'Apply', value: 'ok', primary: true }] });
    if (r !== 'ok') return;
    const v = f.values();
    app().prefs.imageOp = v.op; app().savePrefs();
    const base = { nx: m.nx, ny: m.ny, x0: m.x0, x1: m.x1, y0: m.y0, y1: m.y1, z: m.z, xName: m.xName, yName: m.yName };
    let res, label, extra = '';
    switch (v.op) {
      case 'gauss': res = Object.assign({}, base, { z: I.gaussian(m.z, m.nx, m.ny, v.sigma || 1.5) }); label = 'Gaussian smoothing σ = ' + (v.sigma || 1.5); break;
      case 'median': res = Object.assign({}, base, { z: I.median(m.z, m.nx, m.ny, v.radius || 2) }); label = 'Median filter, radius ' + (v.radius || 2); break;
      case 'sobel': res = Object.assign({}, base, { z: I.sobel(m.z, m.nx, m.ny), zName: 'Gradient' }); label = 'Sobel edges'; break;
      case 'threshold': { const lv = v.level !== null ? v.level : I.otsu(m.z); res = Object.assign({}, base, { z: I.threshold(m.z, lv, v.below) }); label = 'Threshold at ' + num(lv) + (v.level === null ? ' (Otsu)' : '') + (v.below ? ', values below' : ''); extra = label; break; }
      case 'invert': res = Object.assign({}, base, { z: I.invert(m.z) }); label = 'Inverted'; break;
      case 'equalize': res = Object.assign({}, base, { z: I.equalize(m.z) }); label = 'Histogram equalized'; break;
      case 'background': res = Object.assign({}, base, { z: I.background(m.z, m.nx, m.ny, v.ball || 15, v.dark).corrected }); label = 'Background subtracted (features up to ' + (v.ball || 15) + ' cells' + (v.dark ? ', dark' : '') + ')'; break;
      case 'rotate': res = I.rotate(base, +v.turn); label = 'Rotated ' + { 1: '90° counter-clockwise', 2: '180°', 3: '90° clockwise' }[v.turn]; break;
      case 'flip': res = I.flip(base, v.dir === 'h'); label = 'Flipped ' + (v.dir === 'h' ? 'left–right' : 'top–bottom'); break;
      case 'crop': res = I.crop(base, v.x0, v.x1, v.y0, v.y1); label = 'Cropped to x ' + v.x0 + '…' + v.x1 + ', y ' + v.y0 + '…' + v.y1; break;
      default: res = I.resize(base, v.nx || m.nx, v.ny || m.ny); label = 'Resized to ' + res.nx + ' × ' + res.ny;
    }
    app().commit(label, () => { const t = store(m, res, v.asNew, label); if (extra) H().log('Threshold of ' + m.name, [H().txt(extra)], m.name); app().showWindow(t.id); });
  }
  /** The colours of an imported picture as three matrices (red, green, blue). */
  function splitChannels() {
    const m = matrixCtx();
    if (!m.picture) throw new Error('This matrix has no colours of its own: only an imported colour picture can be split.');
    const img = I.pictureRGBA(m.picture);
    app().commit('Split colour channels', () => {
      let last;
      for (const ch of ['r', 'g', 'b']) { const t = I.toMatrix(img, { channel: ch }); last = D.newMatrix(app().project, Object.assign(t, { name: D.nextName(app().project, m.name + '_' + ch.toUpperCase()), x0: m.x0, x1: m.x1, y0: m.y0, y1: m.y1 })); last.comments = t.zName + ' channel of ' + m.name; }
      app().showWindow(last.id);
    });
  }
  async function profileDialog() {
    const m = matrixCtx();
    const f = form([{ type: 'note', text: 'Values of ' + m.name + ' along a straight line, sampled between the cells (bilinear).' },
      { key: 'xa', label: 'From x', type: 'number', value: m.x0 }, { key: 'ya', label: 'From y', type: 'number', value: (m.y0 + m.y1) / 2 },
      { key: 'xb', label: 'To x', type: 'number', value: m.x1 }, { key: 'yb', label: 'To y', type: 'number', value: (m.y0 + m.y1) / 2 },
      { key: 'n', label: 'Points', type: 'number', value: Math.max(m.nx, m.ny), step: 1 }]);
    const r = await dialog({ title: 'Line profile', body: f.el, buttons: [{ label: 'Cancel', value: null }, { label: 'OK', value: 'ok', primary: true }] });
    if (r !== 'ok') return;
    const v = f.values(), pr = I.profile(m, v.xa, v.ya, v.xb, v.yb, v.n || 200);
    app().commit('Line profile', () => {
      const b = H().newBook('Profile', [{ name: m.name.slice(0, 28), columns: [{ longName: 'Distance', role: 'X', data: pr.d }, { longName: m.zName || 'Z', units: m.zUnits, data: pr.z }, { longName: 'x', data: pr.x }, { longName: 'y', data: pr.y }] }]), sh = b.sheets[0];
      const g = BP.make.plotColumns(app().project, { book: b.id, sheet: sh.id, cols: [sh.columns[0].id, sh.columns[1].id] }, 'line', { name: D.nextName(app().project, 'Profile') });
      g.layers[0].axes.x.title = 'Distance'; g.layers[0].axes.y.title = m.zName || 'Z';
      app().showWindow(g.id);
    });
  }
  async function particlesDialog() {
    const m = matrixCtx(), auto = I.otsu(m.z);
    const f = form([{ type: 'note', text: 'Regions of touching cells (8 neighbours) above a level: their number, sizes, centres and intensities.' },
      { key: 'level', label: 'Level', type: 'number', placeholder: 'automatic (Otsu: ' + num(auto) + ')' },
      { key: 'below', label: 'Dark particles (below the level)', type: 'check' },
      { key: 'min', label: 'Smallest particle (cells)', type: 'number', value: 4, step: 1 },
      { key: 'mark', label: 'Mark them on a heat map', type: 'check', value: true }]);
    const r = await dialog({ title: 'Count particles', body: f.el, buttons: [{ label: 'Cancel', value: null }, { label: 'Count', value: 'ok', primary: true }] });
    if (r !== 'ok') return;
    const v = f.values(), lv = v.level !== null ? v.level : auto, pa = I.particles(m, lv, { below: v.below, minArea: v.min || 1 });
    const { kv, table } = H();
    const areas = pa.map(q => q.areaUnits), mean = areas.length ? areas.reduce((a, b) => a + b, 0) / areas.length : NaN;
    app().commit('Count particles', () => {
      H().log('Particles in ' + m.name, [kv([['Level', num(lv) + (v.level === null ? ' (Otsu)' : '')], ['Particles', pa.length], ['Mean area', mean], ['Total area', areas.reduce((a, b) => a + b, 0)]]),
        table(['#', 'Area (cells)', 'Area', 'Centre x', 'Centre y', 'Mean', 'Max'], pa.slice(0, 50).map((q, i) => [String(i + 1), q.area, q.areaUnits, q.x, q.y, q.mean, q.max]))], m.name);
      const b = H().newBook('Particles', [{ name: m.name.slice(0, 28), columns: [{ longName: 'Centre x', role: 'X', data: pa.map(q => q.x) }, { longName: 'Centre y', data: pa.map(q => q.y) }, { longName: 'Area', comments: 'cells × cell size', data: pa.map(q => q.areaUnits) }, { longName: 'Area (cells)', data: pa.map(q => q.area) }, { longName: 'Mean intensity', data: pa.map(q => q.mean) }, { longName: 'Maximum', data: pa.map(q => q.max) }] }]), sh = b.sheets[0];
      if (v.mark) {
        const g = BP.make.plotMatrix(app().project, m, 'heatmap');
        g.layers[0].plots.push(G.newPlot('scatter', { x: R(b, sh, sh.columns[0]), y: R(b, sh, sh.columns[1]) }, { name: 'Particles', style: { symbol: 'circle', symbolFill: 'hollow', color: '#ff3030', symbolSize: 6 } }));
        app().showWindow(g.id);
      } else app().showWindow(b.id);
    });
  }

  // ---------------------------------------------------------------- digitizer
  /** Choose a picture of a graph and read points off it. */
  async function digitize() {
    const a = app(), pick = () => new Promise(res => { const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*,.tif,.tiff'; inp.onchange = () => res(inp.files[0] || null); inp.click(); });
    let bytes = null, name = '';
    if (BP.native.openDialog) { const docs = await BP.native.openDialog({ multiple: false }); if (!docs || !docs.length) return; const rd = await a.readFile(docs[0]); bytes = rd.bytes; name = rd.name; }
    else { const fl = await pick(); if (!fl) return; bytes = new Uint8Array(await fl.arrayBuffer()); name = fl.name; }
    const img = await a.decodeImage(bytes);
    return digitizeImage(img, name);
  }
  async function digitizeImage(img, name) {
    const cal = { x1: null, x2: null, y1: null, y2: null }, vals = { x1: '', x2: '', y1: '', y2: '' }, pts = [];
    let mode = 'x1', traceColor = null;
    const maxW = 820, maxH = 560, sc = Math.min(1, maxW / img.w, maxH / img.h);
    const cv = h('canvas', { width: Math.round(img.w * sc), height: Math.round(img.h * sc), style: { cursor: 'crosshair', border: '1px solid var(--line)', display: 'block' } });
    cv.dataset.scale = String(sc);
    const g = cv.getContext('2d'), id = new ImageData(new Uint8ClampedArray(img.rgba), img.w, img.h), off = document.createElement('canvas');
    off.width = img.w; off.height = img.h; off.getContext('2d').putImageData(id, 0, 0);
    const status = h('div.dlg-note', { dataRole: 'status' });
    const modeBtns = {};
    const setMode = md => { mode = md; for (const k in modeBtns) modeBtns[k].classList.toggle('on', k === md); status.textContent = { x1: 'Click a point of the X axis whose value you know (X1).', x2: 'Click a second point of the X axis (X2).', y1: 'Click a point of the Y axis whose value you know (Y1).', y2: 'Click a second point of the Y axis (Y2).', points: 'Click the data points (right-click removes the last one).', color: 'Click the curve to trace: its colour is picked.' }[md]; };
    function redraw() {
      g.clearRect(0, 0, cv.width, cv.height);
      g.drawImage(off, 0, 0, cv.width, cv.height);
      const cross = (u, v, col, lab) => { const X = u * sc, Y = v * sc; g.strokeStyle = col; g.lineWidth = 1.5; g.beginPath(); g.moveTo(X - 7, Y); g.lineTo(X + 7, Y); g.moveTo(X, Y - 7); g.lineTo(X, Y + 7); g.stroke(); g.fillStyle = col; g.font = '11px sans-serif'; g.fillText(lab, X + 5, Y - 5); };
      for (const k of ['x1', 'x2', 'y1', 'y2']) if (cal[k]) cross(cal[k].u, cal[k].v, k[0] === 'x' ? '#0a7cff' : '#18a050', k.toUpperCase());
      g.fillStyle = 'rgba(230,30,30,0.85)';
      for (const p of pts) { g.beginPath(); g.arc(p[0] * sc, p[1] * sc, 3, 0, 2 * Math.PI); g.fill(); }
      count.textContent = pts.length + ' point' + (pts.length === 1 ? '' : 's');
    }
    const at = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) / sc, (e.clientY - r.top) / sc]; };
    cv.addEventListener('click', e => {
      const [u, v] = at(e);
      if (mode in cal) { cal[mode] = { u, v }; const order = ['x1', 'x2', 'y1', 'y2'], nx = order.find(k => !cal[k]); setMode(nx || 'points'); }
      else if (mode === 'points') pts.push([u, v]);
      else if (mode === 'color') { const i = (Math.round(v) * img.w + Math.round(u)) * 4; traceColor = [img.rgba[i], img.rgba[i + 1], img.rgba[i + 2]]; swatch.style.background = 'rgb(' + traceColor.join(',') + ')'; status.textContent = 'Colour picked: press Trace.'; }
      redraw();
    });
    cv.addEventListener('contextmenu', e => { e.preventDefault(); if (mode === 'points') { pts.pop(); redraw(); } });
    const valIn = k => { const i = h('input', { type: 'text', placeholder: 'value', style: { width: '6em' }, dataCal: k }); i.addEventListener('input', () => { vals[k] = i.value; }); return i; };
    for (const k of ['x1', 'x2', 'y1', 'y2', 'points', 'color']) modeBtns[k] = h('button.btn.small', { type: 'button', onclick: () => setMode(k), dataMode: k }, { x1: 'X1', x2: 'X2', y1: 'Y1', y2: 'Y2', points: 'Pick points', color: 'Pick a colour' }[k]);
    const xlog = h('input', { type: 'checkbox' }), ylog = h('input', { type: 'checkbox' }), tol = h('input', { type: 'number', value: 60, style: { width: '5em' } }), step = h('input', { type: 'number', value: 3, style: { width: '5em' } });
    const swatch = h('span', { style: { display: 'inline-block', width: '18px', height: '14px', border: '1px solid var(--line)', verticalAlign: 'middle' } });
    const count = h('div.dlg-note', { dataRole: 'count' }), sorted = h('input', { type: 'checkbox', checked: true });
    const calOf = () => I.calibrate({ x1: Object.assign({ value: U.parseNum(vals.x1) }, cal.x1), x2: Object.assign({ value: U.parseNum(vals.x2) }, cal.x2), y1: Object.assign({ value: U.parseNum(vals.y1) }, cal.y1), y2: Object.assign({ value: U.parseNum(vals.y2) }, cal.y2), xlog: xlog.checked, ylog: ylog.checked });
    const traceBtn = h('button.btn.small', { type: 'button', dataRole: 'trace', onclick: () => {
      if (!traceColor) { status.textContent = 'Pick the colour of the curve first.'; return; }
      // inside the axes: within the extremes of the calibration points, when there are some
      const set = ['x1', 'x2', 'y1', 'y2'].filter(k => cal[k]), us = set.map(k => cal[k].u), vs = set.map(k => cal[k].v);
      const box = set.length >= 3 ? [Math.min(...us), Math.min(...vs), Math.max(...us), Math.max(...vs)] : null;
      const got = I.trace(img.rgba, img.w, img.h, traceColor, { tol: +tol.value || 60, step: +step.value || 3, box });
      pts.length = 0; pts.push(...got); status.textContent = got.length + ' points traced.'; redraw();
    } }, 'Trace');
    const side = h('div', { style: { display: 'grid', gap: '8px', alignContent: 'start', minWidth: '230px' } },
      h('div.gt', '1. The axes'), h('div', modeBtns.x1, ' ', valIn('x1'), ' ', modeBtns.x2, ' ', valIn('x2')), h('div', modeBtns.y1, ' ', valIn('y1'), ' ', modeBtns.y2, ' ', valIn('y2')),
      h('div', h('label', xlog, ' X logarithmic'), '  ', h('label', ylog, ' Y logarithmic')),
      h('div.gt', '2. The data'), h('div', modeBtns.points, ' ', h('button.btn.small', { type: 'button', onclick: () => { pts.pop(); redraw(); } }, 'Remove last'), ' ', h('button.btn.small', { type: 'button', onclick: () => { pts.length = 0; redraw(); } }, 'Clear')),
      h('div', modeBtns.color, ' ', swatch, ' ', traceBtn), h('div', 'Tolerance ', tol, ' Step ', step, ' px'), count,
      h('label', sorted, ' Sort the points by X'), status);
    const body = h('div', { style: { display: 'flex', gap: '12px', alignItems: 'flex-start' } }, h('div', { style: { overflow: 'auto', maxWidth: maxW + 4 + 'px', maxHeight: maxH + 4 + 'px' } }, cv), side);
    setMode('x1'); redraw();
    const r = await dialog({ title: 'Digitize ' + (name || 'a graph'), body, wide: true, buttons: [{ label: 'Cancel', value: null }, { label: 'Make the worksheet', value: 'ok', primary: true }],
      validate: () => { try { calOf(); } catch (e) { return e.message; } return pts.length ? '' : 'Pick or trace some points.'; } });
    if (r !== 'ok') return null;
    const c = calOf();
    let data = pts.map(p => c.toData(p[0], p[1]));
    if (sorted.checked) data = data.slice().sort((a, b) => a[0] - b[0]);
    let book;
    app().commit('Digitize', () => {
      book = H().newBook('Digitized', [{ name: 'Points', columns: [{ longName: 'X', role: 'X', comments: 'Digitized from ' + (name || 'a picture'), data: data.map(d => d[0]) }, { longName: 'Y', data: data.map(d => d[1]) }] }]);
      const sh = book.sheets[0], gr = BP.make.plotColumns(app().project, { book: book.id, sheet: sh.id, cols: [sh.columns[0].id, sh.columns[1].id] }, 'linesymbol', { name: D.nextName(app().project, 'Digitized') });
      if (xlog.checked) gr.layers[0].axes.x.scale = 'log10';
      if (ylog.checked) gr.layers[0].axes.y.scale = 'log10';
      app().showWindow(book.id);
    });
    return book;
  }

  let loaded = null;
  const digitizeLoaded = () => { const l = loaded; loaded = null; return l ? digitizeImage(l.img, l.name) : digitize(); };
  BP.analysis.extend({ imageOps: imageOpsDialog, splitChannels, profile: profileDialog, particles: particlesDialog, digitize, digitizeLoaded });
  /** The digitizer on a picture already decoded ({ w, h, rgba }), e.g. one pasted or made by a test. */
  BP.imageUI = { digitizeImage: (a, img, name) => { loaded = { img, name }; return BP.analysis.run('digitizeLoaded', a); } };
})(typeof window !== 'undefined' ? (window.BP = window.BP || {}) : (globalThis.BP = globalThis.BP || {}));
