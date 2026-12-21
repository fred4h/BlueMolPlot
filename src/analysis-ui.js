/* BlueMolPlot — analysis and statistics dialogs (BP.analysis): curve fitting with a live preview, peaks, smoothing,
 * FFT and filters, baselines, calculus, interpolation, descriptive statistics, hypothesis tests, ANOVA,
 * correlation, and the data tools (column formulas, series, sorting, filtering, reshaping, matrices).
 * Results go to the Results log (as text, never as HTML), to new columns or sheets, and to graphs. */
(function (BP) {
  'use strict';
  const { h, form, dialog, num, pval } = BP.ui, D = BP.data, U = BP.util, S = BP.stats, F = BP.fit, SG = BP.signal, G = BP.graph;
  let app = null;

  // ---------------------------------------------------------------- inputs from the selection
  function sheetCtx(need) {
    const c = app.ctx();
    if (!c.sheet) throw new Error('Select columns in a worksheet first' + (need ? ' (' + need + ').' : '.'));
    return c;
  }
  /** Numeric columns of the selection (or all Y columns of the sheet when nothing particular is selected). */
  function numCols(c, min, what) {
    let cols = c.cols.filter(x => x.type !== 'text' && D.numbers(x).some(isFinite));
    if (cols.length < (min || 1)) throw new Error('Select at least ' + (min || 1) + ' column' + ((min || 1) > 1 ? 's' : '') + ' with numbers' + (what ? ' (' + what + ')' : '') + '.');
    return cols;
  }
  const label = c => D.colLabel(c);
  /** The curves (x, y pairs) the analysis can work on: the selected plot or the XY plots of the active graph layer,
   *  or the selected Y columns with their X columns. */
  function curves() {
    const c = app.ctx(), out = [];
    if (c.graph) {
      const L = c.graph.layers[c.layerIndex] || c.graph.layers[0], sel = c.view.selected;
      const plots = L.plots.filter(p => p.data && p.data.y && p.visible !== false && !(p.data.fn || p.data.matrix) && !BP.make.CAT_TYPES.includes(p.type) && !BP.make.DIST_TYPES.includes(p.type));
      const ordered = sel && sel.kind === 'plot' ? plots.filter(p => p.id === sel.id).concat(plots.filter(p => p.id !== sel.id)) : plots;
      for (const p of ordered) {
        const yc = D.colOf(app.project, p.data.y), xc = p.data.x ? D.colOf(app.project, p.data.x) : null;
        if (!yc) continue;
        const ec = p.data.yErr ? D.colOf(app.project, p.data.yErr) : null;
        out.push({ name: BP.plottypes.plotName(app.project, p), yCol: yc, xCol: xc, eCol: ec, ref: p.data.y, graph: c.graph, layer: L, plot: p });
      }
      if (!out.length) throw new Error('The active layer has no XY data plot to analyse.');
      return out;
    }
    const s = sheetCtx('a Y column, with its X column');
    let ys = s.cols.filter(x => x.role === 'Y' && x.type !== 'text');
    if (!ys.length) ys = s.cols.filter(x => x.role !== 'X' && x.type !== 'text' && x.role !== 'yErr' && x.role !== 'xErr');
    if (!ys.length) ys = s.sheet.columns.filter(x => x.role === 'Y' && x.type !== 'text');
    for (const yc of ys) {
      const xc = s.cols.find(x => x.role === 'X' && s.sheet.columns.indexOf(x) < s.sheet.columns.indexOf(yc)) || D.xFor(s.sheet, yc);
      out.push({ name: label(yc) + (xc ? ' vs ' + label(xc) : ''), yCol: yc, xCol: xc && xc.type !== 'text' ? xc : null, eCol: D.errFor(s.sheet, yc, 'yErr'), ref: { book: s.book.id, sheet: s.sheet.id, col: yc.id } });
    }
    if (!out.length) throw new Error('Select a Y column with numbers.');
    return out;
  }
  /** x, y (and errors) of a curve, finite pairs only, sorted by x. */
  function xyOf(cv, range) {
    const y = D.numbers(cv.yCol), x = cv.xCol ? D.numbers(cv.xCol) : Float64Array.from(y, (_, i) => i + 1), e = cv.eCol ? D.numbers(cv.eCol) : null;
    const idx = [];
    for (let i = 0; i < Math.min(x.length, y.length); i++) if (isFinite(x[i]) && isFinite(y[i]) && (!range || (x[i] >= range[0] && x[i] <= range[1]))) idx.push(i);
    idx.sort((a, b) => x[a] - x[b]);
    return { x: idx.map(i => x[i]), y: idx.map(i => y[i]), e: e ? idx.map(i => e[i]) : null, rows: idx };
  }
  function sheetOfCol(col) {
    for (const w of app.project.windows) if (w.kind === 'book') for (const s of w.sheets) if (s.columns.includes(col)) return { book: w, sheet: s };
    return null;
  }
  const curveField = list => ({ key: 'curve', label: 'Data', type: 'select', options: list.map((c, i) => [String(i), c.name]), value: '0' });
  const rangeFields = () => [{ key: 'x0', label: 'X from', type: 'number', placeholder: 'start of the data' }, { key: 'x1', label: 'X to', type: 'number', placeholder: 'end of the data' }];
  const rangeOf = v => (v.x0 !== null || v.x1 !== null ? [v.x0 === null ? -Infinity : v.x0, v.x1 === null ? Infinity : v.x1] : null);

  // ---------------------------------------------------------------- outputs
  function addCols(sheet, list) { return list.map(o => D.addColumn(sheet, Object.assign({ role: 'Y' }, o))); }
  function newBook(name, sheets) {
    const b = D.newBook(app.project, { name: D.nextName(app.project, name), sheets: sheets.map(s => { const sh = D.newSheet(s.name || 'Sheet1', 0); for (const c of s.columns) D.addColumn(sh, c); return sh; }) });
    return b;
  }
  const refOf = (book, sheet, col) => ({ book: book.id, sheet: sheet.id, col: col.id });
  /** Show a curve's analysis output on its graph (when the analysis started from a graph). */
  function addPlot(cv, type, data, style, name) {
    if (!cv.graph) return null;
    const p = G.newPlot(type, data, { style: style || {}, name: name || '' });
    cv.layer.plots.push(p);
    return p;
  }
  const kv = rows => ({ t: 'kv', rows: rows.map(([k, v]) => [k, typeof v === 'number' ? num(v) : String(v)]) });
  const table = (head, rows, sigCol) => ({ t: 'table', head, rows: rows.map(r => r.map(v => (typeof v === 'number' ? num(v) : v === undefined || v === null ? '' : String(v)))), sigCol });
  const txt = (text, cls) => ({ t: 'text', text, cls });
  const conclude = (p, h1, h0, alpha) => txt((p < (alpha || 0.05) ? '✔ ' + h1 : '✘ ' + h0) + ' (p ' + (p < 1e-4 ? '< 0.0001' : '= ' + p.toFixed(4)) + ', α = ' + (alpha || 0.05) + ')', 'conc');
  const log = (title, blocks, source) => app.log(title, blocks, source);

  // ---------------------------------------------------------------- curve fitting
  function previewSvg(x, y, f, extra) {
    const p = D.newProject('preview'), b = D.newBook(p, { ncols: 0 }), s = b.sheets[0];
    const step = Math.max(1, Math.floor(x.length / 1500));
    const xs = x.filter((_, i) => i % step === 0), ys = y.filter((_, i) => i % step === 0);
    const cx = D.addColumn(s, { role: 'X', data: xs }), cy = D.addColumn(s, { data: ys });
    const g = G.newGraph(p, { width: 150, height: 78 });
    g.page.fontSize = 8;
    const L = g.layers[0];
    L.legend.show = false;
    L.plots.push(G.newPlot('scatter', { x: { book: b.id, sheet: s.id, col: cx.id }, y: { book: b.id, sheet: s.id, col: cy.id } }, { style: { symbolSize: 3.5, color: '#1f77b4' } }));
    if (f) L.plots.push(G.newPlot('function', { fn: f, range: U.extent(x), n: 300 }, { style: { color: '#d62728', lineWidth: 1.6 } }));
    for (const e of extra || []) L.plots.push(G.newPlot('function', { fn: e, range: U.extent(x), n: 300 }, { style: { color: '#2ca02c', lineWidth: 0.9, lineStyle: 'dash' } }));
    return G.toSVG(p, g);
  }
  function setSvg(el, svg) { el.innerHTML = svg; }   // markup made by BlueMolPlot's own SVG painter (text escaped there)

  async function fitDialog(kind) {
    const list = curves();
    const models = F.MODELS.filter(m => m.id !== 'line');
    let model = kind === 'nonlinear' ? (models.find(m => m.id === app.prefs.lastModel) || models.find(m => m.id === 'gauss')) : null;
    let userFormula = app.prefs.userFormula || 'a*exp(-x/b) + c';
    const pState = {};   // parameter settings: {name: {init, fixed, lo, hi}}
    const fields = [curveField(list), ...rangeFields(),
      { key: 'kind', label: 'Model', type: 'select', value: kind || 'linear', options: [['linear', 'Straight line'], ['poly', 'Polynomial'], ['nonlinear', 'Built-in function (nonlinear)'], ['user', 'My own formula (nonlinear)']] },
      { key: 'through0', label: 'Through the origin', type: 'check', show: v => v.kind === 'linear' },
      { key: 'order', label: 'Order', type: 'number', value: 2, min: 1, max: 12, step: 1, show: v => v.kind === 'poly' },
      { key: 'formula', label: 'y =', type: 'text', mono: true, value: userFormula, help: 'Use x and any parameter names, e.g. a*exp(-x/b) + c', show: v => v.kind === 'user' },
      { key: 'weight', label: 'Weighting', type: 'select', options: [['none', 'None'], ['instrumental', 'Instrumental (1/σ², from the Y error column)'], ['statistical', 'Statistical (1/y)']] },
      { key: 'out', label: 'Output', type: 'checks', value: ['curve', 'conf'], options: [['curve', 'Fitted curve on the graph'], ['conf', '95 % confidence band'], ['pred', '95 % prediction band'], ['cols', 'Fitted values and residuals in the sheet'], ['resid', 'Residual plot']] },
      { key: 'auto', label: 'Fit again when the data change', type: 'check', value: true }];
    const f = form(fields);
    const modelBox = h('div.fgroup', { style: { display: 'none' } });
    const ptable = h('table.ptable');
    const prev = h('div.preview-svg');
    const resBox = h('div.dlg-note');
    const body = h('div.twocol', h('div', { style: { display: 'grid', gap: '9px' } }, f.el, modelBox), h('div', { style: { display: 'grid', gap: '9px' } }, prev, h('div.fgroup', h('div.gt', 'Parameters (nonlinear fits)'), ptable), resBox));
    const curModel = () => { const v = f.values(); if (v.kind === 'nonlinear') return model; if (v.kind === 'user') { try { return F.userModel(v.formula); } catch (e) { return null; } } return null; };
    function data() { const v = f.values(), cv = list[+v.curve]; return Object.assign(xyOf(cv, rangeOf(v)), { cv }); }
    function fillModels() {
      BP.ui.clear(modelBox);
      const v = f.values();
      modelBox.style.display = v.kind === 'nonlinear' ? '' : 'none';
      if (v.kind !== 'nonlinear') return;
      const ml = h('div.model-list');
      let cat = '';
      for (const m of models) {
        if (m.cat !== cat) { cat = m.cat; ml.appendChild(h('div.cat', cat)); }
        ml.appendChild(h('button' + (m === model ? '.on' : ''), { type: 'button', onclick: () => { model = m; for (const k of Object.keys(pState)) delete pState[k]; fillModels(); fillParams(true); } }, h('span', m.name), h('code', m.formula)));
      }
      modelBox.append(h('div.gt', 'Function'), ml, h('div.dlg-note', 'y = ' + model.formula + (model.note ? ' — ' + model.note : '')));
      setTimeout(() => { const on = ml.querySelector('button.on'); if (on) on.scrollIntoView({ block: 'nearest' }); }, 0);
    }
    function fillParams(guess) {
      BP.ui.clear(ptable);
      const m = curModel();
      if (!m) { ptable.appendChild(h('tr', h('td.dlg-note', f.values().kind === 'user' ? 'The formula is not complete yet.' : 'Linear models need no starting values.'))); updatePreview(); return; }
      let d;
      try { d = data(); } catch (e) { d = { x: [], y: [] }; }
      let g0 = null;
      if (guess || m.params.some(p => !pState[p])) { try { g0 = m.guess(d.x, d.y); } catch (e) { g0 = null; } }
      m.params.forEach((p, j) => { if (!pState[p] || guess) pState[p] = { init: g0 && isFinite(g0[j]) ? +(+g0[j]).toPrecision(6) : 1, fixed: false, lo: '', hi: '' }; });
      ptable.appendChild(h('tr', h('th', 'Parameter'), h('th', 'Start value'), h('th', 'Fixed'), h('th', 'Lower bound'), h('th', 'Upper bound')));
      for (const p of m.params) {
        const st = pState[p];
        const inp = (k, ph) => { const i = h('input', { type: 'text', value: st[k] === '' ? '' : st[k], placeholder: ph || '' }); i.addEventListener('input', () => { st[k] = i.value.trim() === '' ? '' : U.parseNum(i.value); updatePreview(); }); return i; };
        const fx = h('input', { type: 'checkbox', checked: st.fixed, onchange: e => { st.fixed = e.target.checked; } });
        ptable.appendChild(h('tr', h('td.nm', p), h('td', inp('init')), h('td', fx), h('td', inp('lo', '−∞')), h('td', inp('hi', '+∞'))));
      }
      ptable.appendChild(h('tr', h('td', { attrs: { colspan: 5 } }, h('button.btn.small', { type: 'button', onclick: () => fillParams(true) }, 'Guess the start values from the data'))));
      updatePreview();
    }
    let prevT = 0;
    function updatePreview() {
      clearTimeout(prevT);
      prevT = setTimeout(() => {
        try {
          const d = data(), m = curModel();
          if (d.x.length < 2) { prev.textContent = 'Not enough points.'; return; }
          let fn = null;
          if (m) { let s = m.formula; m.params.forEach(p => { s = s.replace(new RegExp('\\b' + p + '\\b', 'g'), '(' + (isFinite(pState[p].init) ? pState[p].init : 1) + ')'); }); fn = s; }
          setSvg(prev, previewSvg(d.x, d.y, fn));
        } catch (e) { prev.textContent = e.message; }
      }, 120);
    }
    f.onChange(k => { if (k === 'kind') { fillModels(); fillParams(false); } else if (k === 'formula') fillParams(false); else if (k === 'curve' || k === 'x0' || k === 'x1') fillParams(false); });
    fillModels(); fillParams(false);
    const r = await dialog({ title: 'Curve fitting', body, wide: true, buttons: [{ label: 'Cancel', value: null }, { label: 'Fit', value: 'fit', primary: true }],
      validate: () => { const v = f.values(); if (v.kind === 'user') { try { F.userModel(v.formula); } catch (e) { return e.message; } } return ''; } });
    if (r !== 'fit') return;
    const v = f.values(), d = data(), cv = d.cv;
    if (v.kind === 'user') app.prefs.userFormula = v.formula;
    if (v.kind === 'nonlinear') app.prefs.lastModel = model.id;
    app.savePrefs();
    const w = v.weight !== 'none' ? F.weightsFrom(v.weight, d.e, d.y) : null;
    if (v.weight === 'instrumental' && !d.e) throw new Error('Instrumental weighting needs a Y error column after the Y column.');
    const method = { kind: v.kind, through0: !!v.through0, order: v.order || 2, weight: v.weight };
    if (v.kind === 'nonlinear' || v.kind === 'user') {
      const m = curModel(), p0 = {}, fixed = {}, bounds = {};
      for (const p of m.params) { const st = pState[p]; p0[p] = isFinite(st.init) ? st.init : 1; if (st.fixed) fixed[p] = true; if (st.lo !== '' || st.hi !== '') bounds[p] = [st.lo === '' ? -Infinity : st.lo, st.hi === '' ? Infinity : st.hi]; }
      Object.assign(method, { modelId: v.kind === 'nonlinear' ? m.id : null, formula: v.kind === 'user' ? v.formula : null, p0, fixed, bounds });
    }
    const res = runCurveFit(method, d);
    const recipe = v.auto ? { kind: 'curve', method, src: { y: cv.ref || refOfCol(cv.yCol), x: cv.xCol ? refOfCol(cv.xCol) : null, e: cv.eCol ? refOfCol(cv.eCol) : null, range: rangeOf(v) } } : null;
    applyFit(res, cv, d, v.out || [], recipe);
  }
  /** A curve fit from its settings (as kept with a fit that updates itself) and data {x, y, e}. */
  function runCurveFit(method, d) {
    const w = method.weight && method.weight !== 'none' ? F.weightsFrom(method.weight, d.e, d.y) : null;
    if (method.weight === 'instrumental' && !d.e) throw new Error('Instrumental weighting needs a Y error column after the Y column.');
    if (method.kind === 'linear') return F.linear(d.x, d.y, { through0: method.through0, w });
    if (method.kind === 'poly') return F.polynomial(d.x, d.y, method.order || 2, { w });
    const m = method.kind === 'user' ? F.userModel(method.formula) : F.modelById(method.modelId);
    if (!m) throw new Error('Unknown fit function.');
    return F.nonlinear(m, d.x, d.y, { p0: method.p0, fixed: method.fixed, bounds: method.bounds, w });
  }
  function refOfCol(col) { const loc = sheetOfCol(col); return loc ? refOf(loc.book, loc.sheet, col) : null; }
  /** The report of a fit, as Results blocks. */
  function fitBlocks(res, name) {
    const blocks = [txt('Data: ' + name + ' (' + res.n + ' points' + (res.w ? ', weighted' : '') + ')'), txt((res.kind === 'surface' ? '' : 'y = ') + res.formula), txt(res.message + (res.note ? ' ' + res.note + '.' : ''), res.converged === false ? 'warn' : '')];
    blocks.push(table(['Parameter', 'Value', 'Standard error', 't', 'p', '95 % CI low', '95 % CI high'], F.paramTable(res).map(p => [p.name + (p.fixed ? ' (fixed)' : ''), p.value, p.fixed ? '—' : p.se, p.fixed ? '—' : p.t, p.fixed ? '—' : pval(p.p), p.fixed ? '—' : p.lo, p.fixed ? '—' : p.hi])));
    blocks.push(kv(F.statsTable(res)));
    if (res.anova) blocks.push(table(['Source', 'DF', 'Sum of squares', 'Mean square', 'F', 'p'], res.anova.map(a => [a.source, a.df, a.ss, a.ms, a.F, a.p === undefined ? '' : pval(a.p)])));
    if (res.peaks) blocks.push(table(['Peak', 'Centre', 'SE', 'Height', 'SE', 'FWHM', 'Area'], res.peaks.map((p, i) => [String(i + 1), p.center, p.seCenter, p.height, p.seHeight, p.fwhm, p.area])));
    return blocks;
  }
  /** Write a fit's report and outputs. With a recipe, the fit is kept with the project and done again when its data
   *  change (see refits). */
  function applyFit(res, cv, d, out, recipe) {
    app.commit('Fit ' + res.name, () => {
      const blocks = fitBlocks(res, cv.name), outputs = {};
      if (recipe) blocks.push(txt('This fit is done again when its data change (Analysis › Fits that update themselves).'));
      log('Fit: ' + res.name, blocks, cv.name);
      const fn = F.formulaWithValues(res);
      const [lo, hi] = U.extent(d.x);
      let graph = cv.graph, layer = cv.layer;
      if (!graph && (out.includes('curve') || out.includes('conf') || out.includes('pred'))) {
        // fitted from a sheet: a new graph of the data with the fit
        const loc = sheetOfCol(cv.yCol);
        graph = BP.make.plotColumns(app.project, { book: loc.book.id, sheet: loc.sheet.id, cols: [cv.xCol, cv.yCol, cv.eCol].filter(Boolean).map(c => c.id) }, 'scatter');
        layer = graph.layers[0];
        cv = Object.assign({}, cv, { graph, layer });
      }
      if (out.includes('conf') || out.includes('pred')) {
        const xs = Array.from({ length: 200 }, (_, i) => lo + (hi - lo) * i / 199), b = F.bands(res, xs);
        const loc = sheetOfCol(cv.yCol);
        const sh = D.newSheet('Fit ' + (loc.sheet.name || ''), 0);
        loc.book.sheets.push(sh);
        const cx = D.addColumn(sh, { longName: 'X for the fit', role: 'X', data: b.x }), cyf = D.addColumn(sh, { longName: 'Fitted Y', data: b.y });
        const cols = { cl: D.addColumn(sh, { longName: 'Lower 95 % confidence', data: b.confLo }), ch: D.addColumn(sh, { longName: 'Upper 95 % confidence', data: b.confHi }), pl: D.addColumn(sh, { longName: 'Lower 95 % prediction', data: b.predLo }), ph: D.addColumn(sh, { longName: 'Upper 95 % prediction', data: b.predHi }) };
        void cyf;
        const R = c => refOf(loc.book, sh, c);
        outputs.band = { book: loc.book.id, sheet: sh.id };
        if (out.includes('pred')) layer.plots.push(G.newPlot('band', { x: R(cx), y: R(cols.ph), y2: R(cols.pl) }, { name: '95 % prediction band', style: { color: '#ff7f0e', fillOpacity: 0.12, lineStyle: 'none' } }));
        if (out.includes('conf')) layer.plots.push(G.newPlot('band', { x: R(cx), y: R(cols.ch), y2: R(cols.cl) }, { name: '95 % confidence band', style: { color: '#d62728', fillOpacity: 0.2, lineStyle: 'none' } }));
      }
      if ((out.includes('curve') || out.includes('conf') || out.includes('pred')) && fn) {
        const fp = G.newPlot('function', { fn, range: [lo, hi], n: 600 }, { name: 'Fit: ' + res.name, style: { color: '#d62728', lineWidth: 1.6 } });
        layer.plots.push(fp);
        outputs.plot = { graph: graph.id, plot: fp.id };
        if (res.peaks && res.peaks.length > 1) res.peaks.forEach((p, i) => layer.plots.push(G.newPlot('function', { fn: res.baselineFormula + ' + ' + p.formula, range: [lo, hi], n: 400 }, { name: 'Peak ' + (i + 1), legend: false, style: { color: '#2ca02c', lineWidth: 0.9, lineStyle: 'dash' } })));
      }
      if (out.includes('cols') || out.includes('resid')) {
        const loc = sheetOfCol(cv.yCol), n = loc.sheet.columns.reduce((m, c) => Math.max(m, c.data.length), 0);
        const fitted = new Array(n).fill(NaN), resid = new Array(n).fill(NaN), xv = cv.xCol ? D.numbers(cv.xCol) : null;
        const yv = D.numbers(cv.yCol);
        for (let i = 0; i < yv.length; i++) { const xx = xv ? xv[i] : i + 1; if (!isFinite(xx) || !res.f) continue; fitted[i] = res.f(xx); if (isFinite(yv[i])) resid[i] = yv[i] - fitted[i]; }
        const [cf, cr] = addCols(loc.sheet, [{ longName: 'Fitted ' + (cv.yCol.longName || cv.yCol.name), units: cv.yCol.units, comments: res.name, data: fitted }, { longName: 'Residuals of ' + (cv.yCol.longName || cv.yCol.name), units: cv.yCol.units, comments: res.name, data: resid }]);
        outputs.cols = { fitted: refOf(loc.book, loc.sheet, cf), resid: refOf(loc.book, loc.sheet, cr) };
        if (out.includes('resid')) {
          const rg = BP.make.plotColumns(app.project, { book: loc.book.id, sheet: loc.sheet.id, cols: [cv.xCol, cr].filter(Boolean).map(c => c.id) }, 'scatter');
          rg.name = D.nextName(app.project, 'Residuals');
          rg.layers[0].annotations.push({ id: U.uid('a'), type: 'hline', y: 0, color: '#888888', dash: 'dash' });
          rg.layers[0].axes.y.title = 'Residuals';
        }
        void cf;
      }
      if (recipe && recipe.src.y) {
        app.project.fits = Array.isArray(app.project.fits) ? app.project.fits : [];
        const id = U.uid('fit');
        app.project.fits.push(Object.assign({ id, name: res.name, label: cv.name, out: outputs, hash: dataHash(recipe), last: lastOf(res) }, recipe));
        app.project.log[app.project.log.length - 1].fitId = id;
      }
      if (graph) app.showWindow(graph.id);
    });
  }

  // ---------------------------------------------------------------- fits that update themselves
  /** What a fit gave, kept with its recipe (for batch processing): parameters with errors, R², points. */
  function lastOf(res) {
    const fin = v => (typeof v === 'number' && isFinite(v) ? v : null);
    return { params: F.paramTable(res).map(p => ({ name: p.name, value: fin(p.value), se: p.fixed ? null : fin(p.se) })), r2: fin(res.r2), adjR2: fin(res.adjR2), n: res.n };
  }
  /** A hash of the numbers a fit recipe reads (FNV-1a over the bits of the values), to see when they change. */
  function dataHash(recipe) {
    let h = 2166136261 >>> 0;
    const buf = new Float64Array(1), bytes = new Uint8Array(buf.buffer);
    const add = col => { if (!col) { h = Math.imul(h ^ 0xff, 16777619) >>> 0; return; } const v = D.numbers(col); h = Math.imul(h ^ v.length, 16777619) >>> 0; for (let i = 0; i < v.length; i++) { buf[0] = v[i]; for (let b = 0; b < 8; b++) h = Math.imul(h ^ bytes[b], 16777619) >>> 0; } };
    for (const ref of recipeRefs(recipe)) add(ref ? D.colOf(app.project, ref) : null);
    return h;
  }
  const recipeRefs = r => (r.kind === 'global' ? [].concat(...r.src.map(s => [s.y, s.x, s.e])) : [r.src.y, r.src.x, r.src.e]);
  /** After every change: fits kept with the project whose data changed are done again, and their curves, bands, columns
   *  and report updated (the report replaces the previous update of the same fit when it is the last entry). */
  function refits(a) {
    app = a;
    const fits = app.project.fits;
    if (!Array.isArray(fits) || !fits.length) return;
    app.project.fits = fits.filter(r => recipeRefs(r).every(ref => !ref || D.colOf(app.project, ref)) && D.colOf(app.project, r.kind === 'global' ? r.src[0].y : r.src.y));
    for (const r of app.project.fits) {
      const hsh = dataHash(r);
      if (hsh === r.hash) continue;
      r.hash = hsh;
      let blocks;
      try { blocks = r.kind === 'global' ? BP.analysis.refitGlobal(app, r) : refitCurve(r); }
      catch (e) { r.last = { error: e.message || String(e) }; blocks = [txt('The fit could not be done again with the changed data: ' + (e.message || e) + '. Its curve and values are those of the last fit.', 'warn')]; }
      const last = app.project.log[app.project.log.length - 1], entry = { time: new Date().toISOString(), title: 'Fit updated: ' + r.name, source: r.label, blocks, fitId: r.id };
      if (last && last.fitId === r.id && /^Fit updated/.test(last.title)) app.project.log[app.project.log.length - 1] = entry;
      else app.project.log.push(entry);
    }
  }
  function refitCurve(r) {
    const yCol = D.colOf(app.project, r.src.y), xCol = r.src.x ? D.colOf(app.project, r.src.x) : null, eCol = r.src.e ? D.colOf(app.project, r.src.e) : null;
    const d = xyOf({ yCol, xCol, eCol }, r.src.range), res = runCurveFit(r.method, d);
    updateFitOutputs(r.out, res, d, yCol, xCol);
    r.last = lastOf(res);
    return fitBlocks(res, r.label);
  }
  /** Put a new fit result into the outputs made for the first fit: the curve, the bands and the columns. */
  function updateFitOutputs(out, res, d, yCol, xCol) {
    const fn = F.formulaWithValues(res), [lo, hi] = U.extent(d.x);
    if (out.plot) {
      const g = D.win(app.project, out.plot.graph), pl = g && [].concat(...g.layers.map(L => L.plots)).find(q => q.id === out.plot.plot);
      if (pl && fn) { pl.data.fn = fn; pl.data.range = [lo, hi]; }
    }
    if (out.band) {
      const b = D.win(app.project, out.band.book), sh = b && b.sheets.find(x => x.id === out.band.sheet);
      if (sh && sh.columns.length >= 6) {
        const xs = Array.from({ length: 200 }, (_, i) => lo + (hi - lo) * i / 199), bd = F.bands(res, xs);
        [bd.x, bd.y, bd.confLo, bd.confHi, bd.predLo, bd.predHi].forEach((v, k) => { sh.columns[k].data = v.slice(); });
      }
    }
    if (out.cols) {
      const cf = D.colOf(app.project, out.cols.fitted), cr = D.colOf(app.project, out.cols.resid), yv = D.numbers(yCol), xv = xCol ? D.numbers(xCol) : null;
      if (cf && cr && res.f) {
        cf.data = Array.from(yv, (_, i) => { const xx = xv ? xv[i] : i + 1; return isFinite(xx) ? res.f(xx) : NaN; });
        cr.data = Array.from(yv, (y, i) => (isFinite(y) && isFinite(cf.data[i]) ? y - cf.data[i] : NaN));
      }
    }
  }

  async function mlrDialog() {
    const c = sheetCtx('the dependent Y and the independent X columns');
    const cols = c.sheet.columns.filter(x => x.type !== 'text');
    const opts = cols.map(x => [x.id, x.name + (x.longName ? ' — ' + x.longName : '')]);
    const sel = numCols(c, 1);
    const f = form([{ key: 'y', label: 'Dependent (Y)', type: 'select', options: opts, value: (sel.find(x => x.role === 'Y') || sel[sel.length - 1]).id },
      { key: 'xs', label: 'Independent', type: 'checks', options: opts, value: sel.filter(x => x.role !== 'Y').map(x => x.id).concat(sel.length > 1 ? [] : []) },
      { key: 'through0', label: 'No intercept (through the origin)', type: 'check' }]);
    const r = await dialog({ title: 'Multiple linear regression', body: f.el, buttons: [{ label: 'Cancel', value: null }, { label: 'Fit', value: 'ok', primary: true }],
      validate: () => { const v = f.values(); return !v.xs.length ? 'Choose at least one independent column.' : v.xs.includes(v.y) ? 'Y cannot also be an independent column.' : ''; } });
    if (r !== 'ok') return;
    const v = f.values(), yc = cols.find(x => x.id === v.y), xcs = v.xs.map(id => cols.find(x => x.id === id));
    const res = F.multiple(xcs.map(x => D.numbers(x)), D.numbers(yc), { names: xcs.map(x => x.longName || x.name), through0: v.through0 });
    applyFit(res, { name: label(yc) + ' on ' + xcs.map(label).join(', '), yCol: yc, xCol: null }, { x: [], y: [] }, []);
  }

  async function peaksDialog() {
    const list = curves();
    const f = form([curveField(list), ...rangeFields(),
      { key: 'sign', label: 'Find', type: 'radio', value: '1', options: [['1', 'Peaks (maxima)'], ['-1', 'Valleys (minima)']] },
      { key: 'prom', label: 'Minimum prominence', type: 'number', placeholder: 'auto: 5 % of the range', help: 'How far a peak rises above its surroundings' },
      { key: 'dist', label: 'Minimum distance', type: 'number', placeholder: 'in X units' },
      { key: 'width', label: 'Minimum width (FWHM)', type: 'number', placeholder: 'in X units' },
      { key: 'max', label: 'At most', type: 'number', value: 50, step: 1 },
      { key: 'smooth', label: 'Smooth first (points)', type: 'number', value: 0, step: 1, help: 'Savitzky–Golay window; 0 = no smoothing' },
      { key: 'fit', label: 'Fit the peaks', type: 'select', options: [['', 'No, just find them'], ['gauss', 'Fit Gaussians'], ['lorentz', 'Fit Lorentzians'], ['pvoigt', 'Fit pseudo-Voigt profiles']] },
      { key: 'baseline', label: 'Baseline of the fit', type: 'select', options: [['constant', 'Constant'], ['linear', 'Straight line'], ['none', 'None (zero)']], show: v => !!v.fit },
      { key: 'out', label: 'Output', type: 'checks', value: ['marks', 'sheet'], options: [['marks', 'Mark the peaks on the graph'], ['labels', 'Label them with X'], ['sheet', 'Table of peaks in a new sheet']] }]);
    const prev = h('div.preview-svg');
    const info = h('div.dlg-note');
    let found = [];
    function run() {
      const v = f.values(), cv = list[+v.curve], d = xyOf(cv, rangeOf(v));
      let y = d.y;
      if (v.smooth > 2 && d.y.length > v.smooth) y = SG.savgol(d.y, v.smooth | 1, 2);
      const ext = U.extent(y), yr = ext[1] - ext[0];
      found = SG.findPeaks(d.x, y, { sign: +v.sign, minProminence: v.prom !== null ? v.prom : 0.05 * yr, minDistance: v.dist || 0, minWidth: v.width || 0, max: v.max || 0 });
      info.textContent = found.length + ' ' + (+v.sign < 0 ? 'valley' : 'peak') + (found.length === 1 ? '' : 's') + ' found.';
      setSvg(prev, previewSvg(d.x, d.y, null));
      // mark the found peaks in the preview
      const svg = prev.querySelector('svg');
      if (svg && found.length) {
        const info2 = previewMarks(d, found);
        svg.insertAdjacentHTML('beforeend', info2);
      }
      return { v, cv, d, y };
    }
    function previewMarks(d, pk) {
      // recompute the preview's axes to place markers: render once more and use the hit points of the data
      const p = D.newProject('p'), b = D.newBook(p, { ncols: 0 }), s = b.sheets[0];
      const cx = D.addColumn(s, { role: 'X', data: pk.map(q => q.x) }), cy = D.addColumn(s, { data: pk.map(q => q.y) });
      void cx; void cy;
      const g = G.newGraph(p, { width: 150, height: 78 });
      g.page.fontSize = 8; g.layers[0].legend.show = false;
      const b2 = D.newBook(p, { ncols: 0 }), s2 = b2.sheets[0], ax = D.addColumn(s2, { role: 'X', data: d.x }), ay = D.addColumn(s2, { data: d.y });
      g.layers[0].plots.push(G.newPlot('scatter', { x: { book: b2.id, sheet: s2.id, col: ax.id }, y: { book: b2.id, sheet: s2.id, col: ay.id } }, { visible: true, style: { symbolSize: 0.01, opacity: 0.01 } }));
      g.layers[0].plots.push(G.newPlot('scatter', { x: { book: b.id, sheet: s.id, col: cx.id }, y: { book: b.id, sheet: s.id, col: cy.id } }, { style: { symbol: 'triangle-down', symbolSize: 7, color: '#d62728' } }));
      const P = BP.draw.svgPainter(g.page.width * G.MM, g.page.height * G.MM), info2 = G.render(p, g, P);
      const pts = info2.layers[0].plots[1].points || [];
      return pts.map(q => '<path d="M' + (q.x - 4).toFixed(1) + ' ' + (q.y - 9).toFixed(1) + 'h8l-4 6z" fill="#d62728"/>').join('');
    }
    const body = h('div.twocol', f.el, h('div', { style: { display: 'grid', gap: '9px' } }, prev, info));
    f.onChange(() => { try { run(); } catch (e) { info.textContent = e.message; } });
    setTimeout(() => { try { run(); } catch (e) { info.textContent = e.message; } }, 0);
    const r = await dialog({ title: 'Find peaks', body, wide: true, buttons: [{ label: 'Cancel', value: null }, { label: 'OK', value: 'ok', primary: true }] });
    if (r !== 'ok') return;
    const { v, cv, d } = run();
    if (!found.length) { app.note('No peaks were found: lower the minimum prominence.'); return; }
    const sgn = +v.sign;
    app.commit('Find peaks', () => {
      log((sgn < 0 ? 'Valleys' : 'Peaks') + ' of ' + cv.name, [table(['#', 'X', 'Y', 'Height', 'Prominence', 'FWHM', 'Left', 'Right', 'Area'], found.map((p, i) => [String(i + 1), p.x, p.y, p.height, p.prominence, p.width, p.left, p.right, p.area]))], cv.name);
      const out = v.out || [];
      let pkBook = null, pkSheet = null, cx = null, cy = null;
      if (out.includes('sheet') || out.includes('marks')) {
        const loc = sheetOfCol(cv.yCol);
        pkSheet = D.newSheet((sgn < 0 ? 'Valleys' : 'Peaks') + ' ' + (cv.yCol.name || ''), 0);
        loc.book.sheets.push(pkSheet); pkBook = loc.book;
        cx = D.addColumn(pkSheet, { longName: 'Position', units: cv.xCol ? cv.xCol.units : '', role: 'X', data: found.map(p => p.x) });
        cy = D.addColumn(pkSheet, { longName: 'Value', units: cv.yCol.units, data: found.map(p => p.y) });
        addCols(pkSheet, [{ longName: 'Height above baseline', data: found.map(p => p.height) }, { longName: 'Prominence', data: found.map(p => p.prominence) }, { longName: 'FWHM', data: found.map(p => p.width) }, { longName: 'Area', data: found.map(p => p.area) }]);
      }
      if (cv.graph && out.includes('marks')) cv.layer.plots.push(G.newPlot('scatter', { x: refOf(pkBook, pkSheet, cx), y: refOf(pkBook, pkSheet, cy) }, { name: sgn < 0 ? 'Valleys' : 'Peaks', style: { symbol: sgn < 0 ? 'triangle' : 'triangle-down', symbolSize: 7, color: '#d62728' } }));
      if (cv.graph && out.includes('labels')) for (const p of found) cv.layer.annotations.push({ id: U.uid('a'), type: 'text', coords: 'data', x: p.x, y: p.y, text: U.fmt(p.x, 5), size: 7 });
    });
    if (v.fit) {
      const res = F.fitPeaks(d.x, d.y, found.map(p => ({ x: p.x, height: p.height * sgn, width: p.width })), { shape: v.fit, baseline: v.baseline });
      applyFit(res, cv, d, ['curve']);
    }
  }

  async function smoothDialog() {
    const list = curves();
    const f = form([curveField(list),
      { key: 'method', label: 'Method', type: 'select', value: app.prefs.smoothMethod || 'sg', options: [['sg', 'Savitzky–Golay'], ['avg', 'Adjacent averaging'], ['median', 'Median (removes spikes)'], ['gauss', 'Gaussian'], ['lowess', 'LOWESS'], ['fft', 'FFT low-pass']] },
      { key: 'win', label: 'Window (points)', type: 'number', value: 11, step: 1, show: v => ['sg', 'avg', 'median'].includes(v.method) },
      { key: 'order', label: 'Polynomial order', type: 'number', value: 2, step: 1, show: v => v.method === 'sg' },
      { key: 'sigma', label: 'Width σ (points)', type: 'number', value: 3, show: v => v.method === 'gauss' },
      { key: 'frac', label: 'Fraction of the points', type: 'number', value: 0.1, show: v => v.method === 'lowess' },
      { key: 'cut', label: 'Cut-off frequency', type: 'number', show: v => v.method === 'fft', help: 'In 1/X units; frequencies above are removed' }]);
    const prev = h('div.preview-svg'), msg = h('div.dlg-note');
    const run = () => {
      const v = f.values(), cv = list[+v.curve], d = xyOf(cv);
      let out;
      if (v.method === 'sg') out = SG.savgol(d.y, v.win | 0, v.order | 0);
      else if (v.method === 'avg') out = SG.movingAverage(d.y, v.win | 0);
      else if (v.method === 'median') out = SG.median(d.y, v.win | 0);
      else if (v.method === 'gauss') out = SG.gaussian(d.y, v.sigma === null || v.sigma === undefined ? 3 : v.sigma);
      else if (v.method === 'lowess') out = SG.lowess(d.x, d.y, v.frac || 0.1, 2);
      else { const dt = SG.interval(d.x); if (typeof dt !== 'number') throw new Error('The FFT filter needs evenly spaced X values.'); out = SG.fftFilter(d.y, dt, { type: 'low', f1: v.cut || 0.1 / dt, smooth: 0.1 }); }
      return { v, cv, d, out };
    };
    const show = () => { try { const r = run(); const p = D.newProject('p'); void p; setSvg(prev, previewTwo(r.d.x, r.d.y, r.out)); msg.textContent = ''; } catch (e) { msg.textContent = e.message; } };
    f.onChange(show); setTimeout(show, 0);
    const r = await dialog({ title: 'Smoothing', body: h('div.twocol', f.el, h('div', { style: { display: 'grid', gap: '9px' } }, prev, msg)), wide: true, buttons: [{ label: 'Cancel', value: null }, { label: 'Smooth', value: 'ok', primary: true }] });
    if (r !== 'ok') return;
    const { v, cv, d, out } = run();
    app.prefs.smoothMethod = v.method; app.savePrefs();
    const desc = { sg: 'Savitzky–Golay ' + v.win + ' points, order ' + v.order, avg: 'adjacent averaging ' + v.win + ' points', median: 'median ' + v.win + ' points', gauss: 'Gaussian σ = ' + v.sigma, lowess: 'LOWESS ' + v.frac, fft: 'FFT low-pass ' + v.cut }[v.method];
    resultColumn(cv, d, out, 'Smoothed ' + (cv.yCol.longName || cv.yCol.name), desc, 'Smooth');
  }
  /** Write a result (one value per data point, in the order of the sorted data) next to the Y column and plot it. */
  function resultColumn(cv, d, values, longName, comment, verb, style) {
    app.commit(verb, () => {
      const loc = sheetOfCol(cv.yCol), n = Math.max(...loc.sheet.columns.map(c => c.data.length)), arr = new Array(n).fill(NaN);
      d.rows.forEach((row, k) => { arr[row] = values[k]; });
      const at = loc.sheet.columns.indexOf(cv.yCol) + 1;
      const col = D.addColumn(loc.sheet, { longName, units: cv.yCol.units, comments: comment, data: arr }, at);
      if (cv.graph) cv.layer.plots.push(G.newPlot('line', { x: cv.plot.data.x, y: refOf(loc.book, loc.sheet, col) }, { name: longName, style: Object.assign({ color: '#d62728', lineWidth: 1.4 }, style || {}) }));
      log(verb + ': ' + cv.name, [txt(comment), txt('New column ' + col.name + ' in ' + loc.book.name + ' › ' + loc.sheet.name)], cv.name);
    });
  }
  function previewTwo(x, y, y2, label2) {
    const p = D.newProject('preview'), b = D.newBook(p, { ncols: 0 }), s = b.sheets[0];
    const step = Math.max(1, Math.floor(x.length / 2000)), keep = (_, i) => i % step === 0;
    const cx = D.addColumn(s, { role: 'X', data: x.filter(keep) }), c1 = D.addColumn(s, { data: Array.from(y).filter(keep) }), c2 = D.addColumn(s, { longName: label2 || 'Result', data: Array.from(y2).filter(keep) });
    const g = G.newGraph(p, { width: 150, height: 78 });
    g.page.fontSize = 8;
    const L = g.layers[0], R = c => ({ book: b.id, sheet: s.id, col: c.id });
    L.legend.show = false;
    L.plots.push(G.newPlot('line', { x: R(cx), y: R(c1) }, { style: { color: '#9aa9bd', lineWidth: 0.8 } }));
    L.plots.push(G.newPlot('line', { x: R(cx), y: R(c2) }, { style: { color: '#d62728', lineWidth: 1.4 } }));
    return G.toSVG(p, g);
  }

  async function fftDialog() {
    const list = curves();
    const f = form([curveField(list),
      { key: 'window', label: 'Window', type: 'select', value: 'hann', options: Object.entries(SG.WINDOW_NAMES) },
      { key: 'detrend', label: 'Remove', type: 'select', value: 'mean', options: [['mean', 'The mean'], ['linear', 'A straight line'], ['none', 'Nothing']] },
      { key: 'scaling', label: 'Y scale', type: 'select', value: 'amplitude', options: [['amplitude', 'Amplitude'], ['power', 'Power'], ['psd', 'Power spectral density'], ['db', 'Amplitude in dB']] },
      { key: 'plot', label: 'Plot the spectrum', type: 'check', value: true }]);
    const r = await dialog({ title: 'FFT (frequency spectrum)', body: f.el, buttons: [{ label: 'Cancel', value: null }, { label: 'Compute', value: 'ok', primary: true }] });
    if (r !== 'ok') return;
    const v = f.values(), cv = list[+v.curve], d = xyOf(cv), dt = SG.interval(d.x);
    if (typeof dt !== 'number') throw new Error('The FFT needs evenly spaced X values (resample the data first: Analysis › Interpolate).');
    const sp = SG.spectrum(d.y, dt, { window: v.window, detrend: v.detrend, scaling: v.scaling });
    app.commit('FFT', () => {
      const unit = cv.xCol && cv.xCol.units ? '1/' + cv.xCol.units : '';
      const b = newBook('FFT', [{ name: 'Spectrum', columns: [{ longName: 'Frequency', units: unit, role: 'X', data: sp.f }, { longName: { amplitude: 'Amplitude', power: 'Power', psd: 'PSD', db: 'Amplitude (dB)' }[v.scaling], data: sp.amp, comments: 'FFT of ' + cv.name }, { longName: 'Phase', units: '°', data: sp.phase }] }]);
      const kmax = sp.amp.slice(1).reduce((m, a, i) => (a > sp.amp[m] ? i + 1 : m), 1);
      log('FFT of ' + cv.name, [kv([['Points', sp.n], ['Sampling interval', dt], ['Nyquist frequency', 0.5 / dt], ['Frequency resolution', 1 / (sp.n * dt)], ['Strongest frequency', sp.f[kmax]], ['Its period', 1 / sp.f[kmax]], ['Window', SG.WINDOW_NAMES[v.window]]])], cv.name);
      if (v.plot) { const s = b.sheets[0]; const g = BP.make.plotColumns(app.project, { book: b.id, sheet: s.id, cols: [s.columns[0].id, s.columns[1].id] }, 'line'); g.name = D.nextName(app.project, 'FFT'); app.showWindow(g.id); }
    });
  }
  async function filterDialog() {
    const list = curves();
    const f = form([curveField(list),
      { key: 'type', label: 'Filter', type: 'select', options: [['low', 'Low-pass'], ['high', 'High-pass'], ['band', 'Band-pass'], ['stop', 'Band-stop (notch)']] },
      { key: 'f1', label: 'Cut-off frequency', type: 'number', help: 'In 1/X units' }, { key: 'f2', label: 'Upper frequency', type: 'number', show: v => v.type === 'band' || v.type === 'stop' },
      { key: 'smooth', label: 'Soft edges', type: 'check', value: true }]);
    const prev = h('div.preview-svg'), msg = h('div.dlg-note');
    const run = () => { const v = f.values(), cv = list[+v.curve], d = xyOf(cv), dt = SG.interval(d.x); if (typeof dt !== 'number') throw new Error('The FFT filter needs evenly spaced X values.'); if (!(v.f1 > 0)) throw new Error('Give the cut-off frequency (Nyquist = ' + U.fmt(0.5 / dt, 4) + ').'); return { v, cv, d, out: SG.fftFilter(d.y, dt, { type: v.type, f1: v.f1, f2: v.f2, smooth: v.smooth ? 0.1 : 0 }) }; };
    const show = () => { try { const r = run(); setSvg(prev, previewTwo(r.d.x, r.d.y, r.out)); msg.textContent = ''; } catch (e) { msg.textContent = e.message; } };
    f.onChange(show); setTimeout(show, 0);
    const r = await dialog({ title: 'FFT filter', body: h('div.twocol', f.el, h('div', { style: { display: 'grid', gap: '9px' } }, prev, msg)), wide: true, buttons: [{ label: 'Cancel', value: null }, { label: 'Filter', value: 'ok', primary: true }], validate: () => { try { run(); return ''; } catch (e) { return e.message; } } });
    if (r !== 'ok') return;
    const { v, cv, d, out } = run();
    resultColumn(cv, d, out, 'Filtered ' + (cv.yCol.longName || cv.yCol.name), v.type + '-pass FFT filter at ' + v.f1 + (v.f2 ? ' – ' + v.f2 : ''), 'Filter');
  }
  async function baselineDialog() {
    const list = curves();
    const f = form([curveField(list),
      { key: 'method', label: 'Method', type: 'select', options: [['als', 'Asymmetric least squares (automatic)'], ['poly', 'Polynomial under the data (automatic)'], ['anchors', 'Through points I give']] },
      { key: 'lambda', label: 'Smoothness λ', type: 'number', value: 1e5, show: v => v.method === 'als', help: '10² … 10⁹; larger = stiffer' }, { key: 'p', label: 'Asymmetry p', type: 'number', value: 0.01, show: v => v.method === 'als' },
      { key: 'order', label: 'Order', type: 'number', value: 2, step: 1, show: v => v.method === 'poly' },
      { key: 'anchors', label: 'X positions', type: 'text', placeholder: 'e.g. 400, 1200, 1800, 3200', show: v => v.method === 'anchors' }, { key: 'interp', label: 'Between them', type: 'select', options: [['linear', 'Straight lines'], ['spline', 'Spline'], ['pchip', 'Smooth, no overshoot (PCHIP)']], show: v => v.method === 'anchors' },
      { key: 'out', label: 'Output', type: 'checks', value: ['corrected', 'baseline'], options: [['corrected', 'Corrected data'], ['baseline', 'The baseline']] }]);
    const prev = h('div.preview-svg'), msg = h('div.dlg-note');
    const run = () => {
      const v = f.values(), cv = list[+v.curve], d = xyOf(cv);
      let base;
      if (v.method === 'als') base = SG.baselineALS(d.y, { lambda: v.lambda === null || v.lambda === undefined ? 1e5 : v.lambda, p: v.p === null ? 0.01 : v.p });
      else if (v.method === 'poly') base = SG.baselinePoly(d.x, d.y, v.order || 2);
      else { const xs = (v.anchors || '').split(/[,;\s]+/).filter(Boolean).map(t => U.parseNum(t)).filter(isFinite); if (!xs.length) throw new Error('Give one or more X positions where the data is only baseline.'); base = SG.baselineAnchors(d.x, d.y, xs, v.interp, 5); }
      return { v, cv, d, base };
    };
    const show = () => { try { const r = run(); setSvg(prev, previewTwo(r.d.x, r.d.y, r.base)); msg.textContent = ''; } catch (e) { msg.textContent = e.message; } };
    f.onChange(show); setTimeout(show, 0);
    const r = await dialog({ title: 'Baseline', body: h('div.twocol', f.el, h('div', { style: { display: 'grid', gap: '9px' } }, prev, msg)), wide: true, buttons: [{ label: 'Cancel', value: null }, { label: 'Subtract', value: 'ok', primary: true }], validate: () => { try { run(); return ''; } catch (e) { return e.message; } } });
    if (r !== 'ok') return;
    const { v, cv, d, base } = run(), out = v.out || [];
    const name = cv.yCol.longName || cv.yCol.name;
    if (out.includes('baseline')) resultColumn(cv, d, base, 'Baseline of ' + name, { als: 'ALS baseline, λ = ' + v.lambda + ', p = ' + v.p, poly: 'Polynomial baseline, order ' + v.order, anchors: 'Baseline through ' + v.anchors }[v.method], 'Baseline', { color: '#2ca02c', lineStyle: 'dash' });
    if (out.includes('corrected')) resultColumn(cv, d, d.y.map((y, i) => y - base[i]), name + ' − baseline', 'Baseline subtracted', 'Subtract baseline');
  }
  async function calculusDialog(what) {
    const list = curves();
    const f = form([curveField(list), ...(what === 'integrate' ? rangeFields() : []),
      what === 'derivative' ? { key: 'smooth', label: 'Smooth (Savitzky–Golay points)', type: 'number', value: 0, step: 1, help: '0 = plain differences' } : { key: 'note', type: 'note', text: 'The running integral is added as a column; the total area is written to the results.' }]);
    const r = await dialog({ title: what === 'derivative' ? 'Derivative' : 'Integrate', body: f.el, buttons: [{ label: 'Cancel', value: null }, { label: 'OK', value: 'ok', primary: true }] });
    if (r !== 'ok') return;
    const v = f.values(), cv = list[+v.curve], d = xyOf(cv, what === 'integrate' ? rangeOf(v) : null);
    if (d.x.length < 3) throw new Error('Not enough points.');
    if (what === 'derivative') {
      let out;
      if (v.smooth > 2) { const dt = SG.interval(d.x); if (typeof dt !== 'number') throw new Error('Savitzky–Golay derivatives need evenly spaced X values.'); out = SG.savgol(d.y, v.smooth | 1, 2, 1, dt); }
      else out = SG.derivative(d.x, d.y);
      resultColumn(cv, d, out, 'd(' + (cv.yCol.longName || cv.yCol.name) + ')/d' + (cv.xCol ? cv.xCol.longName || cv.xCol.name : 'x'), v.smooth > 2 ? 'Savitzky–Golay derivative, ' + v.smooth + ' points' : 'Central differences', 'Derivative');
    } else {
      const cum = SG.cumtrapz(d.x, d.y), absA = SG.area(d.x, d.y.map(Math.abs));
      resultColumn(cv, d, cum, 'Integral of ' + (cv.yCol.longName || cv.yCol.name), 'Trapezoid rule', 'Integrate');
      log('Area of ' + cv.name, [kv([['From X', d.x[0]], ['To X', d.x[d.x.length - 1]], ['Area', cum[cum.length - 1]], ['Area of |y|', absA], ['Mean value', cum[cum.length - 1] / (d.x[d.x.length - 1] - d.x[0])]])], cv.name);
    }
  }
  async function interpolateDialog() {
    const list = curves();
    const f = form([curveField(list), { key: 'method', label: 'Method', type: 'select', options: [['linear', 'Linear'], ['spline', 'Cubic spline (natural)'], ['akima', 'Akima spline'], ['pchip', 'PCHIP (no overshoot)']] },
      { key: 'n', label: 'Number of points', type: 'number', value: 200, step: 1 }, ...rangeFields(),
      { key: 'at', label: 'Or at these X values', type: 'select', options: [['', 'Evenly spaced'], ['col', 'The X column of another sheet…']], show: () => false }]);
    const r = await dialog({ title: 'Interpolate or resample', body: f.el, buttons: [{ label: 'Cancel', value: null }, { label: 'OK', value: 'ok', primary: true }] });
    if (r !== 'ok') return;
    const v = f.values(), cv = list[+v.curve], d = xyOf(cv), n = Math.max(2, Math.min(1e6, v.n | 0));
    const res = SG.resample(d.x, d.y, n, v.method, v.x0 === null ? undefined : v.x0, v.x1 === null ? undefined : v.x1);
    app.commit('Interpolate', () => {
      const loc = sheetOfCol(cv.yCol), sh = D.newSheet('Interpolated', 0);
      loc.book.sheets.push(sh); loc.book.activeSheet = loc.book.sheets.length - 1;
      D.addColumn(sh, { longName: cv.xCol ? cv.xCol.longName || cv.xCol.name : 'X', units: cv.xCol ? cv.xCol.units : '', role: 'X', data: res.x });
      D.addColumn(sh, { longName: cv.yCol.longName || cv.yCol.name, units: cv.yCol.units, comments: v.method + ' interpolation of ' + cv.name, data: res.y });
      log('Interpolation of ' + cv.name, [txt(n + ' points, ' + v.method + ', from ' + U.fmt(res.x[0], 6) + ' to ' + U.fmt(res.x[n - 1], 6) + ' → ' + loc.book.name + ' › Interpolated')], cv.name);
      app.showWindow(loc.book.id);
    });
  }
  async function normalizeDialog() {
    const c = sheetCtx(), cols = numCols(c, 1);
    const f = form([{ key: 'method', label: 'Normalise to', type: 'select', options: [['max', 'Largest absolute value = 1'], ['range', 'Range 0 … 1'], ['zscore', 'Mean 0, SD 1 (z-score)'], ['area', 'Area = 1'], ['first', 'First value = 1']] }]);
    const r = await dialog({ title: 'Normalise columns', body: f.el, buttons: [{ label: 'Cancel', value: null }, { label: 'OK', value: 'ok', primary: true }] });
    if (r !== 'ok') return;
    const m = f.values().method;
    app.commit('Normalise', () => {
      for (const col of cols) {
        const xc = D.xFor(c.sheet, col), xs = xc ? D.numbers(xc) : D.numbers(col).map((_, i) => i);
        const out = SG.normalize(Array.from(xs), Array.from(D.numbers(col)), m);
        D.addColumn(c.sheet, { longName: (col.longName || col.name) + ' (normalised)', comments: m, data: out }, c.sheet.columns.indexOf(col) + 1);
      }
    });
  }
  async function correlateDialog(what) {
    const c = sheetCtx(), cols = numCols(c, what === 'auto' || what === 'envelope' ? 1 : 2);
    app.commit(what, () => {
      if (what === 'auto') { for (const col of cols) { const a = SG.autocorrelation(Array.from(D.numbers(col))); const sh = c.sheet; D.addColumn(sh, { longName: 'Lag', role: 'X', data: a.map((_, i) => i) }); D.addColumn(sh, { longName: 'Autocorrelation of ' + (col.longName || col.name), data: a }); } return; }
      if (what === 'envelope') { for (const col of cols) D.addColumn(c.sheet, { longName: 'Envelope of ' + (col.longName || col.name), data: SG.envelope(Array.from(D.numbers(col)).map(v => (isFinite(v) ? v : 0))) }, c.sheet.columns.indexOf(col) + 1); return; }
      const a = Array.from(D.numbers(cols[0])).filter(isFinite), b = Array.from(D.numbers(cols[1])).filter(isFinite);
      const out = what === 'conv' ? SG.convolve(a, b) : SG.correlate(a, b), lag0 = what === 'conv' ? 0 : -(b.length - 1);
      D.addColumn(c.sheet, { longName: 'Lag', role: 'X', data: out.map((_, i) => i + lag0) });
      D.addColumn(c.sheet, { longName: (what === 'conv' ? 'Convolution' : 'Cross-correlation') + ' of ' + cols[0].name + ' and ' + cols[1].name, data: out });
    });
  }

  // ---------------------------------------------------------------- statistics
  function statsColumns() {
    const c = sheetCtx(), cols = numCols(c, 1);
    const ds = cols.map(col => S.describe(Array.from(D.numbers(col))));
    const rows = S.DESCRIBE_FIELDS.map(([k, l]) => [l].concat(ds.map(d => (k === 'ci95' ? (d.ci95 ? num(d.ci95[0], 5) + ' … ' + num(d.ci95[1], 5) : '—') : d[k]))));
    app.commit('Descriptive statistics', () => log('Descriptive statistics', [table(['Statistic'].concat(cols.map(label)), rows)], c.book.name + ' › ' + c.sheet.name));
  }
  async function statsRows() {
    const c = sheetCtx(), cols = numCols(c, 2, 'the columns to combine row by row');
    const f = form([{ key: 'what', label: 'Add', type: 'checks', value: ['mean', 'sd'], options: [['mean', 'Mean'], ['sd', 'Standard deviation'], ['se', 'Standard error'], ['n', 'Count'], ['sum', 'Sum'], ['min', 'Minimum'], ['max', 'Maximum'], ['median', 'Median']] }]);
    const r = await dialog({ title: 'Statistics on rows', body: f.el, buttons: [{ label: 'Cancel', value: null }, { label: 'OK', value: 'ok', primary: true }] });
    if (r !== 'ok') return;
    const what = f.values().what, data = cols.map(col => D.numbers(col)), n = Math.max(...data.map(d => d.length));
    app.commit('Statistics on rows', () => {
      const res = {};
      for (const k of what) res[k] = [];
      for (let i = 0; i < n; i++) {
        const v = data.map(d => d[i]).filter(isFinite), m = v.length ? v.reduce((a, b) => a + b, 0) / v.length : NaN, sdv = v.length > 1 ? Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length - 1)) : NaN;
        const o = { mean: m, sd: sdv, se: sdv / Math.sqrt(v.length), n: v.length, sum: v.reduce((a, b) => a + b, 0), min: v.length ? Math.min(...v) : NaN, max: v.length ? Math.max(...v) : NaN, median: S.median(v) };
        for (const k of what) res[k].push(o[k]);
      }
      const names = { mean: 'Mean', sd: 'SD', se: 'SE', n: 'N', sum: 'Sum', min: 'Min', max: 'Max', median: 'Median' };
      for (const k of what) D.addColumn(c.sheet, { longName: names[k] + ' of ' + cols.map(x => x.name).join(','), role: k === 'sd' || k === 'se' ? 'yErr' : 'Y', data: res[k] });
    });
  }
  async function frequencyDialog() {
    const c = sheetCtx(), cols = numCols(c, 1);
    const f = form([{ key: 'bins', label: 'Number of bins', type: 'number', placeholder: 'automatic' }, { key: 'width', label: 'Or bin width', type: 'number' }, { key: 'min', label: 'From', type: 'number', placeholder: 'minimum' }, { key: 'max', label: 'To', type: 'number', placeholder: 'maximum' }]);
    const r = await dialog({ title: 'Frequency counts', body: f.el, buttons: [{ label: 'Cancel', value: null }, { label: 'OK', value: 'ok', primary: true }] });
    if (r !== 'ok') return;
    const v = f.values();
    app.commit('Frequency counts', () => {
      const notes = [];
      for (const col of cols) {
        const hs = S.histogram(Array.from(D.numbers(col)), { bins: v.bins || undefined, width: v.width || undefined, min: v.min === null ? undefined : v.min, max: v.max === null ? undefined : v.max });
        if (hs.below || hs.above) notes.push(label(col) + ': ' + [hs.below ? hs.below + ' value' + (hs.below > 1 ? 's' : '') + ' below ' + v.min : '', hs.above ? hs.above + ' value' + (hs.above > 1 ? 's' : '') + ' above ' + v.max : ''].filter(Boolean).join(' and ') + ' left out (outside the range you chose); the percentages are of the values counted.');
        const n = hs.counts.reduce((a, b) => a + b, 0);
        let acc = 0;
        const sh = D.newSheet('Freq ' + col.name, 0);
        c.book.sheets.push(sh);
        D.addColumn(sh, { longName: 'Bin centre', units: col.units, role: 'X', data: hs.counts.map((_, i) => (hs.edges[i] + hs.edges[i + 1]) / 2) });
        D.addColumn(sh, { longName: 'Count', data: hs.counts });
        D.addColumn(sh, { longName: 'Bin start', units: col.units, role: 'none', data: hs.edges.slice(0, -1) });
        D.addColumn(sh, { longName: 'Bin end', units: col.units, role: 'none', data: hs.edges.slice(1) });
        D.addColumn(sh, { longName: 'Cumulative count', data: hs.counts.map(k => (acc += k)) });
        D.addColumn(sh, { longName: 'Percent', units: '%', data: hs.counts.map(k => 100 * k / n) });
        c.book.activeSheet = c.book.sheets.length - 1;
      }
      if (notes.length) log('Frequency counts', notes.map(t => txt(t, 'warn')), c.book.name);
    });
  }
  function normalityTests() {
    const c = sheetCtx(), cols = numCols(c, 1), rows = [];
    for (const col of cols) {
      const v = Array.from(D.numbers(col)).filter(isFinite);
      const t = (name, fn) => { try { const r = fn(v); return [label(col), name, r.n, r.w !== undefined ? r.w : r.d !== undefined ? r.d : r.a2 !== undefined ? r.a2 : r.k2, pval(r.p), r.p < 0.05 ? 'not normal' : 'normal']; } catch (e) { return [label(col), name, v.length, '—', '—', e.message]; } };
      rows.push(t('Shapiro–Wilk (W)', S.shapiroWilk), t('Lilliefors / Kolmogorov–Smirnov (D)', S.lilliefors), t('Anderson–Darling (A²)', S.andersonDarling), t("D'Agostino–Pearson (K²)", S.dagostino));
    }
    app.commit('Normality tests', () => log('Normality tests', [table(['Data', 'Test', 'N', 'Statistic', 'p', 'At α = 0.05'], rows), txt('A small p (below 0.05) means the data are unlikely to come from a normal distribution.')], c.book.name));
  }
  async function tTestDialog() {
    const c = sheetCtx(), cols = numCols(c, 1);
    const f = form([{ key: 'kind', label: 'Test', type: 'select', value: cols.length > 1 ? 'two' : 'one', options: [['one', 'One sample: is the mean equal to a value?'], ['two', 'Two samples: are the two means equal?'], ['paired', 'Paired samples: is the mean difference zero?']] },
      { key: 'mu', label: 'Value to compare with', type: 'number', value: 0, show: v => v.kind === 'one' },
      { key: 'welch', label: "Don't assume equal variances (Welch)", type: 'check', value: true, show: v => v.kind === 'two' },
      { key: 'tail', label: 'Alternative', type: 'select', options: [['two', 'Different (two-sided)'], ['greater', 'Greater'], ['less', 'Less']] },
      { key: 'alpha', label: 'Significance level α', type: 'number', value: 0.05 }]);
    const r = await dialog({ title: 't-test', body: f.el, buttons: [{ label: 'Cancel', value: null }, { label: 'Test', value: 'ok', primary: true }], validate: () => (f.values().kind !== 'one' && cols.length < 2 ? 'Select two columns for this test.' : '') });
    if (r !== 'ok') return;
    const v = f.values(), a = D.numbers(cols[0]), b = cols[1] ? D.numbers(cols[1]) : null, alpha = v.alpha || 0.05;
    let res, blocks;
    const pOf = x => (v.tail === 'greater' ? x.pGreater : v.tail === 'less' ? x.pLess : x.p);
    if (v.kind === 'one') {
      res = S.tOne(a, v.mu || 0);
      blocks = [kv([['Data', label(cols[0])], ['N', res.n], ['Mean', res.mean], ['SD', res.sd], ['SE of the mean', res.se], ['95 % CI of the mean', num(res.ci95[0]) + ' … ' + num(res.ci95[1])], ['t', res.t], ['DF', res.df], ['p', pval(pOf(res))]]), conclude(pOf(res), 'The mean differs from ' + (v.mu || 0), 'No evidence that the mean differs from ' + (v.mu || 0), alpha)];
    } else if (v.kind === 'two') {
      res = S.tTwo(a, b, v.welch);
      const ft = S.fTest(a, b);
      blocks = [table(['', 'N', 'Mean', 'SD'], [[label(cols[0]), res.n1, res.mean1, res.sd1], [label(cols[1]), res.n2, res.mean2, res.sd2]]), kv([['Difference of means', res.diff], ['95 % CI of the difference', num(res.ci95[0]) + ' … ' + num(res.ci95[1])], ['t', res.t], ['DF', res.df], ['p', pval(pOf(res))], ['F-test for equal variances', 'F = ' + num(ft.f) + ', p = ' + pval(ft.p)]]),
        conclude(pOf(res), 'The means differ', 'No evidence that the means differ', alpha)];
    } else {
      res = S.tPaired(a, b);
      blocks = [kv([['Pairs', res.n], ['Mean difference', res.meanDiff], ['SD of the differences', res.sd], ['95 % CI', num(res.ci95[0]) + ' … ' + num(res.ci95[1])], ['t', res.t], ['DF', res.df], ['p', pval(pOf(res))]]), conclude(pOf(res), 'The paired values differ', 'No evidence that the paired values differ', alpha)];
    }
    app.commit('t-test', () => log(res.test + (v.tail !== 'two' ? ' (one-sided: ' + v.tail + ')' : ''), blocks, c.book.name));
  }
  function groupsOf(c, cols) {
    // one group per selected column; or values + a text group column
    const textCol = c.cols.find(x => x.type === 'text');
    if (textCol && cols.length === 1) {
      const m = new Map(), v = D.numbers(cols[0]);
      textCol.data.forEach((gname, i) => { if (i >= v.length || !isFinite(v[i])) return; const k = String(gname); if (!m.has(k)) m.set(k, []); m.get(k).push(v[i]); });
      return [...m].map(([name, values]) => ({ name, values }));
    }
    return cols.map(col => ({ name: label(col), values: Array.from(D.numbers(col)) }));
  }
  async function anovaDialog() {
    const c = sheetCtx(), cols = numCols(c, 1);
    const f = form([{ key: 'kind', label: 'Design', type: 'select', options: [['one', 'One-way: one group per column (or values + a text group column)'], ['rm', 'Repeated measures: one column per condition, one row per subject'], ['two', 'Two-way: a value column and two factor columns']] },
      { key: 'rmPost', label: 'Compare the conditions in pairs (paired t-tests, Holm)', type: 'check', value: true, show: v => v.kind === 'rm' },
      { key: 'welch', label: "Also Welch's ANOVA (unequal variances)", type: 'check', value: true, show: v => v.kind === 'one' },
      { key: 'post', label: 'Compare the pairs (post hoc)', type: 'check', value: true, show: v => v.kind === 'one' },
      { key: 'val', label: 'Values', type: 'select', options: c.sheet.columns.filter(x => x.type !== 'text').map(x => [x.id, label(x)]), show: v => v.kind === 'two' },
      { key: 'fa', label: 'Factor A', type: 'select', options: c.sheet.columns.map(x => [x.id, label(x)]), show: v => v.kind === 'two' },
      { key: 'fb', label: 'Factor B', type: 'select', options: c.sheet.columns.map(x => [x.id, label(x)]), value: (c.sheet.columns[1] || {}).id, show: v => v.kind === 'two' },
      { key: 'inter', label: 'Include the interaction A × B', type: 'check', value: true, show: v => v.kind === 'two' },
      { key: 'alpha', label: 'Significance level α', type: 'number', value: 0.05 }]);
    const r = await dialog({ title: 'Analysis of variance (ANOVA)', body: f.el, buttons: [{ label: 'Cancel', value: null }, { label: 'Run', value: 'ok', primary: true }] });
    if (r !== 'ok') return;
    const v = f.values(), alpha = v.alpha || 0.05;
    if (v.kind === 'one') {
      const groups = groupsOf(c, cols);
      const res = S.anova1(groups), lev = S.levene(groups), blocks = [];
      blocks.push(table(['Group', 'N', 'Mean', 'SD'], res.groups.map(g => [g.name, g.n, g.mean, g.sd])));
      blocks.push(table(['Source', 'DF', 'Sum of squares', 'Mean square', 'F', 'p'], res.table.map(t => [t.source, t.df, t.ss, t.ms, t.f, t.p === undefined ? '' : pval(t.p)])));
      blocks.push(conclude(res.p, 'At least one group mean differs', 'No evidence that the group means differ', alpha));
      blocks.push(kv([['η² (effect size)', res.etaSquared], [lev.test + ' (equal variances)', 'F = ' + num(lev.f) + ', p = ' + pval(lev.p)]]));
      if (v.welch) { const w = S.welchAnova(groups); blocks.push(kv([["Welch's ANOVA", 'F = ' + num(w.f) + ' (' + num(w.df1) + ', ' + num(w.df2) + '), p = ' + pval(w.p)]])); }
      if (v.post && res.pairs.length) blocks.push(table(['Pair', 'Mean difference', 'Tukey q', 'p (Tukey)', 'p (Bonferroni)', 'Significant'], res.pairs.map(p => [p.a + ' − ' + p.b, p.diff, p.q, pval(p.pTukey), pval(p.pBonferroni), p.pTukey < alpha ? 'yes' : 'no'])));
      app.commit('ANOVA', () => log('One-way ANOVA', blocks, c.book.name));
    } else if (v.kind === 'rm') {
      if (cols.length < 2) throw new Error('Select one column per condition (at least two).');
      const res = S.rmAnova(cols.map(col => Array.from(D.numbers(col)))), blocks = [];
      blocks.push(table(['Condition', 'Mean'], cols.map((col, j) => [label(col), res.means[j]])));
      blocks.push(table(['Source', 'DF', 'Sum of squares', 'Mean square', 'F', 'p'], [['Conditions', res.df1, res.ssCond, res.ssCond / res.df1, res.F, pval(res.p)], ['Subjects', res.n - 1, res.ssSubj, res.ssSubj / (res.n - 1), '', ''], ['Error', res.df2, res.ssErr, res.ssErr / res.df2, '', '']]));
      const sph = [['Greenhouse–Geisser ε', res.gg], ['p (Greenhouse–Geisser)', pval(res.pGG)], ['Huynh–Feldt ε', res.hf], ['p (Huynh–Feldt)', pval(res.pHF)]];
      if (res.mauchly) sph.unshift(["Mauchly's W", res.mauchly.W], ['Sphericity test p', pval(res.mauchly.p)]);
      blocks.push(kv([['Subjects (complete rows)', res.n]].concat(sph)));
      const pUse = res.mauchly && res.mauchly.p < alpha ? res.pGG : res.p;
      if (res.mauchly && res.mauchly.p < alpha) blocks.push(txt('Sphericity is rejected (Mauchly p < ' + alpha + '): the Greenhouse–Geisser p is used.'));
      blocks.push(conclude(pUse, 'The conditions differ', 'No evidence that the conditions differ', alpha));
      if (v.rmPost && cols.length > 2) {
        const pairs = [];
        for (let a = 0; a < cols.length; a++) for (let b = a + 1; b < cols.length; b++) { const t = S.tPaired(Array.from(D.numbers(cols[a])), Array.from(D.numbers(cols[b]))); pairs.push({ a, b, t }); }
        const adj = S.adjustP(pairs.map(q => q.t.p), 'holm');
        blocks.push(table(['Pair', 'Mean difference', 't', 'p', 'p (Holm)', 'Significant'], pairs.map((q, i) => [label(cols[q.a]) + ' − ' + label(cols[q.b]), q.t.meanDiff !== undefined ? q.t.meanDiff : q.t.mean, q.t.t, pval(q.t.p), pval(adj[i]), adj[i] < alpha ? 'yes' : 'no'])));
      }
      app.commit('ANOVA', () => log('Repeated-measures ANOVA', blocks, c.book.name));
    } else {
      const col = id => c.sheet.columns.find(x => x.id === id);
      const res = S.anova2(Array.from(D.numbers(col(v.val))), col(v.fa).data.map(x => D.cellText(col(v.fa), x)), col(v.fb).data.map(x => D.cellText(col(v.fb), x)), v.inter);
      const blocks = [txt('Factor A: ' + label(col(v.fa)) + ' (' + res.levelsA.length + ' levels) · Factor B: ' + label(col(v.fb)) + ' (' + res.levelsB.length + ' levels) · N = ' + res.n + ' · Type III sums of squares'),
        table(['Source', 'DF', 'Sum of squares', 'Mean square', 'F', 'p'], res.table.map(t => [t.source, t.df, t.ss, t.ms, t.f, t.p === undefined ? '' : pval(t.p)]))];
      for (const t of res.table) if (t.p !== undefined) blocks.push(txt(t.source + ': ' + (t.p < alpha ? 'significant' : 'not significant') + ' (p = ' + pval(t.p) + ')', 'conc'));
      app.commit('ANOVA', () => log(res.test, blocks, c.book.name));
    }
  }
  async function nonparamDialog() {
    const c = sheetCtx(), cols = numCols(c, 1);
    const f = form([{ key: 'kind', label: 'Test', type: 'select', value: cols.length > 2 ? 'kruskal' : cols.length === 2 ? 'mw' : 'wilcox1', options: [['mw', 'Mann–Whitney U (two independent samples)'], ['wilcox', 'Wilcoxon signed-rank (paired samples)'], ['wilcox1', 'Wilcoxon signed-rank (one sample vs a median)'], ['sign', 'Sign test (paired)'], ['kruskal', 'Kruskal–Wallis (several groups)'], ['friedman', 'Friedman (repeated measures, one column per treatment)']] },
      { key: 'm0', label: 'Median to compare with', type: 'number', value: 0, show: v => v.kind === 'wilcox1' },
      { key: 'alpha', label: 'Significance level α', type: 'number', value: 0.05 }]);
    const r = await dialog({ title: 'Nonparametric tests', body: f.el, buttons: [{ label: 'Cancel', value: null }, { label: 'Test', value: 'ok', primary: true }], validate: () => { const k = f.values().kind; return (['mw', 'wilcox', 'sign'].includes(k) && cols.length < 2) || (k === 'friedman' && cols.length < 3) ? 'Select more columns for this test.' : ''; } });
    if (r !== 'ok') return;
    const v = f.values(), a = Array.from(D.numbers(cols[0])), b = cols[1] ? Array.from(D.numbers(cols[1])) : null, alpha = v.alpha || 0.05;
    let res, rows;
    if (v.kind === 'mw') { res = S.mannWhitney(a, b); rows = [['Samples', label(cols[0]) + ' (n = ' + res.n1 + ', median ' + num(res.median1) + ') vs ' + label(cols[1]) + ' (n = ' + res.n2 + ', median ' + num(res.median2) + ')'], ['U', res.U], ['z', res.z], ['Method', res.method], ['p', pval(res.p)]]; }
    else if (v.kind === 'wilcox') { res = S.wilcoxon(a, b); rows = [['Pairs (non-zero differences)', res.n], ['W+', res.wPlus], ['W−', res.wMinus], ['Method', res.method], ['p', pval(res.p)]]; }
    else if (v.kind === 'wilcox1') { res = S.wilcoxon(a, null, v.m0 || 0); rows = [['Values', res.n], ['W+', res.wPlus], ['W−', res.wMinus], ['Method', res.method], ['p', pval(res.p)]]; }
    else if (v.kind === 'sign') { res = S.signTest(a, b); rows = [['Pairs', res.n], ['Positive', res.positive], ['Negative', res.negative], ['p', pval(res.p)]]; }
    else if (v.kind === 'kruskal') { res = S.kruskal(groupsOf(c, cols)); rows = [['N', res.n], ['H', res.h], ['DF', res.df], ['p', pval(res.p)]]; }
    else { res = S.friedman(cols.map(col => Array.from(D.numbers(col)))); rows = [['Blocks', res.n], ['Q', res.q], ['DF', res.df], ['p', pval(res.p)]]; }
    const blocks = [kv(rows), conclude(res.p, 'The samples differ', 'No evidence that the samples differ', alpha)];
    if (v.kind === 'kruskal') {
      const gs = groupsOf(c, cols);
      if (gs.length > 2) {
        const dn = S.dunn(gs.map(g => g.values), 'holm');
        blocks.push(txt("Dunn's test (pairs of groups, Holm-adjusted p):"), table(['Pair', 'Mean rank difference', 'z', 'p', 'p (Holm)', 'Significant'], dn.pairs.map(q => [gs[q.a].name + ' − ' + gs[q.b].name, q.diff, q.z, pval(q.p), pval(q.pAdj), q.pAdj < alpha ? 'yes' : 'no'])));
      }
    }
    app.commit('Nonparametric test', () => log(res.test, blocks, c.book.name));
  }
  async function correlationDialog() {
    const c = sheetCtx(), cols = numCols(c, 2);
    const f = form([{ key: 'method', label: 'Coefficient', type: 'checks', value: ['pearson'], options: [['pearson', 'Pearson r'], ['spearman', 'Spearman ρ'], ['kendall', 'Kendall τ']] }]);
    const r = await dialog({ title: 'Correlation', body: f.el, buttons: [{ label: 'Cancel', value: null }, { label: 'OK', value: 'ok', primary: true }] });
    if (r !== 'ok') return;
    const methods = f.values().method, blocks = [];
    for (const m of methods) {
      const fn = { pearson: S.pearson, spearman: S.spearman, kendall: S.kendall }[m], key = { pearson: 'r', spearman: 'rho', kendall: 'tau' }[m];
      const head = [''].concat(cols.map(label)), rows = cols.map((ci, i) => [label(ci)].concat(cols.map((cj, j) => { if (i === j) return '1'; const t = fn(Array.from(D.numbers(ci)), Array.from(D.numbers(cj))); return num(t[key], 4) + ' (p ' + pval(t.p) + ')'; })));
      blocks.push(txt({ pearson: 'Pearson correlation r', spearman: 'Spearman rank correlation ρ', kendall: "Kendall's τ-b" }[m] + ' (p values in brackets)'), table(head, rows));
    }
    app.commit('Correlation', () => log('Correlation', blocks, c.book.name));
  }
  function chiSquare() {
    const c = sheetCtx(), cols = numCols(c, 1);
    let res;
    if (cols.length === 1) res = S.chiSquareGof(Array.from(D.numbers(cols[0])));
    else { const n = Math.min(...cols.map(x => D.numbers(x).length)), tab = []; for (let i = 0; i < n; i++) { const row = cols.map(x => D.numbers(x)[i]); if (row.every(isFinite)) tab.push(row); } res = S.chiSquare(tab); }
    const rows = [['χ²', res.chi2], ['DF', res.df], ['p', pval(res.p)]];
    if (res.cramersV !== undefined) rows.push(["Cramér's V", res.cramersV], ['Smallest expected count', res.minExpected]);
    const blocks = [txt(cols.length === 1 ? 'Observed counts against equal expected counts' : 'Contingency table: rows × the ' + cols.length + ' selected columns'), kv(rows), conclude(res.p, cols.length === 1 ? 'The counts are not equal' : 'The rows and columns are associated', cols.length === 1 ? 'No evidence that the counts differ' : 'No evidence of an association')];
    if (res.minExpected !== undefined && res.minExpected < 5) blocks.push(txt('Some expected counts are below 5: the test may not be accurate.', 'warn'));
    app.commit('Chi-square', () => log(res.test, blocks, c.book.name));
  }
  function grubbsTest() {
    const c = sheetCtx(), cols = numCols(c, 1), rows = [];
    for (const col of cols) {
      try { const r = S.grubbs(Array.from(D.numbers(col))); rows.push([label(col), r.n, r.suspect, r.g, r.critical05, pval(r.p), r.p < 0.05 ? 'outlier' : 'not an outlier']); }
      catch (e) { rows.push([label(col), D.numbers(col).filter(isFinite).length, '—', '—', '—', '—', e.message]); }
    }
    app.commit("Grubbs' test", () => log("Grubbs' outlier test", [table(['Data', 'N', 'Most extreme value', 'G', 'G critical (α = 0.05)', 'p', 'Verdict'], rows)], c.book.name));
  }
  async function distFitDialog() {
    const c = sheetCtx(), cols = numCols(c, 1);
    const f = form([{ key: 'dist', label: 'Distributions', type: 'checks', value: ['normal', 'lognormal', 'weibull', 'gamma'], options: Object.entries(S.DIST).map(([k, d]) => [k, d.name]) }]);
    const r = await dialog({ title: 'Fit a distribution', body: f.el, buttons: [{ label: 'Cancel', value: null }, { label: 'Fit', value: 'ok', primary: true }] });
    if (r !== 'ok') return;
    const blocks = [];
    for (const col of cols) {
      const x = Array.from(D.numbers(col)).filter(isFinite).sort((a, b) => a - b), n = x.length, rows = [];
      const failed = [];
      for (const k of f.values().dist) {
        const dd = S.DIST[k];
        let p;
        try { p = S.fitDistribution(k, x); } catch (e) { failed.push([dd.name, e.message, '—', '—', '—']); continue; }
        let ll = 0, dks = 0;
        for (let i = 0; i < n; i++) { ll += Math.log(Math.max(1e-300, dd.pdf(x[i], ...p))); const F0 = dd.cdf(x[i], ...p); dks = Math.max(dks, (i + 1) / n - F0, F0 - i / n); }
        rows.push([dd.name, dd.params.map((nm, j) => nm + ' = ' + num(p[j], 5)).join(', '), ll, -2 * ll + 2 * p.length, dks]);
      }
      rows.sort((a, b) => a[3] - b[3]);
      rows.push(...failed);
      blocks.push(txt(label(col) + ' (n = ' + n + '); best first, by AIC'), table(['Distribution', 'Parameters', 'Log-likelihood', 'AIC', 'KS distance D'], rows));
    }
    app.commit('Fit distribution', () => log('Distribution fits', blocks, c.book.name));
  }

  // ---------------------------------------------------------------- data tools
  async function setColumnValues(book, sheet, col) {
    if (!sheet) { const c = sheetCtx(); book = c.book; sheet = c.sheet; col = c.view.currentColumn(); }
    if (!col) col = D.addColumn(sheet, {});
    const names = sheet.columns.map(x => x.name).join(', ');
    const f = form([{ key: 'formula', label: col.name + ' =', type: 'textarea', value: col.formula || '', placeholder: 'e.g.  A^2   ·   sin(i/10)   ·   (B - mean(B)) / sd(B)   ·   col("Long name") * 2', rows: 3 },
      { key: 'keep', label: 'Keep the formula (recalculate when the data change)', type: 'check', value: true },
      { key: 'n', label: 'Rows', type: 'number', placeholder: 'as many as the other columns', step: 1 },
      { type: 'note', text: 'Columns: ' + names + ' (or col("long name")) · i = row number, n = rows · A[i-1] = the row above · functions: sin cos tan exp ln log sqrt abs round(x,d) min max mean sum sd median rand() randn() if(c,a,b) pi …' }]);
    const prev = h('div.dlg-note.mono');
    // the preview computes the whole column (so that mean(A) and the like are right) and shows its first values
    const showPrev = () => { try { const v = f.values(), n = v.n || Math.max(D.rowCount(sheet), 10); const vals = BP.formula.evalColumn(v.formula, n, D.formulaReader(findCol), { columns: nm => !!findCol(nm) }).slice(0, 6); prev.textContent = 'First values: ' + vals.map(x => U.fmt(x, 6)).join(', '); } catch (e) { prev.textContent = e.message; } };
    const findCol = D.columnFinder(sheet);
    f.onChange(showPrev);
    const r = await dialog({ title: 'Set column values: ' + col.name, body: h('div', { style: { display: 'grid', gap: '9px' } }, f.el, prev), buttons: [{ label: 'Help', value: 'help' }, { label: 'Cancel', value: null }, { label: 'OK', value: 'ok', primary: true }], onOpen: showPrev,
      validate: v => { if (v !== 'ok') return ''; try { BP.formula.compile(f.values().formula, { columns: nm => !!findCol(nm) }); return ''; } catch (e) { return e.message; } } });
    if (r === 'help') return app.formulaHelp();
    if (r !== 'ok') return;
    const v = f.values();
    app.commit('Set values of ' + col.name, () => {
      const n = v.n || Math.max(D.rowCount(sheet), 1);
      if (v.keep) { col.formula = v.formula.trim(); col.formulaRows = v.n || 0; const res = D.recalc(sheet); if (res.errors[col.name]) throw new Error(res.errors[col.name]); }
      else { col.formula = ''; col.data = BP.formula.evalColumn(v.formula, n, D.formulaReader(findCol), { columns: nm => !!findCol(nm) }); if (col.type === 'text') col.type = 'num'; D.trimTail(col); D.recalc(sheet); }
    });
    void book;
  }
  async function fillSeries() {
    const c = sheetCtx(), col = c.view.currentColumn();
    if (!col) return;
    const f = form([{ key: 'kind', label: 'Fill with', type: 'select', options: [['rows', 'Row numbers 1, 2, 3…'], ['linear', 'A series: start, step'], ['span', 'Evenly spaced from … to'], ['uniform', 'Random numbers, uniform'], ['normal', 'Random numbers, normal']] },
      { key: 'n', label: 'Rows', type: 'number', value: Math.max(D.rowCount(c.sheet), 10), step: 1 },
      { key: 'a', label: 'Start (or minimum, or mean)', type: 'number', value: 0, show: v => v.kind !== 'rows' }, { key: 'b', label: 'Step (or maximum, end, or SD)', type: 'number', value: 1, show: v => v.kind !== 'rows' }]);
    const r = await dialog({ title: 'Fill column ' + col.name, body: f.el, buttons: [{ label: 'Cancel', value: null }, { label: 'Fill', value: 'ok', primary: true }] });
    if (r !== 'ok') return;
    const v = f.values(), n = Math.max(1, Math.min(1e7, v.n | 0)), a = v.a || 0, b = v.b === null ? 1 : v.b;
    app.commit('Fill ' + col.name, () => {
      col.formula = ''; col.type = 'num';
      col.data = Array.from({ length: n }, (_, i) => v.kind === 'rows' ? i + 1 : v.kind === 'linear' ? a + i * b : v.kind === 'span' ? a + (b - a) * i / Math.max(1, n - 1) : v.kind === 'uniform' ? a + (b - a) * Math.random() : a + b * BP.formula.randn());
      D.recalc(c.sheet);
    });
  }
  async function sortDialog() {
    const c = sheetCtx(), opts = c.sheet.columns.map(x => [x.id, label(x)]);
    const f = form([{ key: 'k1', label: 'Sort by', type: 'select', options: opts, value: c.view.currentColumn() ? c.view.currentColumn().id : '' }, { key: 'd1', label: 'Descending', type: 'check' },
      { key: 'k2', label: 'Then by', type: 'select', options: [['', '(nothing)']].concat(opts) }, { key: 'd2', label: 'Descending', type: 'check', show: v => !!v.k2 }]);
    const r = await dialog({ title: 'Sort the sheet', body: f.el, buttons: [{ label: 'Cancel', value: null }, { label: 'Sort', value: 'ok', primary: true }] });
    if (r !== 'ok') return;
    const v = f.values(), col = id => c.sheet.columns.find(x => x.id === id), keys = [{ col: col(v.k1), desc: v.d1 }];
    if (v.k2) keys.push({ col: col(v.k2), desc: v.d2 });
    app.commit('Sort', () => D.sortSheet(c.sheet, keys));
  }
  async function filterRows() {
    const c = sheetCtx();
    const f = form([{ key: 'cond', label: 'Keep the rows where', type: 'text', mono: true, placeholder: 'e.g.  B > 0 and A < 100', help: 'A condition on the columns (and = and, or = or, == equal, <> not equal)' }, { key: 'where', label: 'Result', type: 'select', options: [['new', 'In a new sheet'], ['replace', 'Delete the other rows here']] }]);
    const r = await dialog({ title: 'Filter rows', body: f.el, buttons: [{ label: 'Cancel', value: null }, { label: 'OK', value: 'ok', primary: true }], validate: () => { try { D.filterRows(c.sheet, f.values().cond); return ''; } catch (e) { return e.message; } } });
    if (r !== 'ok') return;
    const v = f.values();
    app.commit('Filter rows', () => {
      const out = D.filterRows(c.sheet, v.cond);
      if (v.where === 'new') { out.name = c.sheet.name + ' (filtered)'; c.book.sheets.push(out); c.book.activeSheet = c.book.sheets.length - 1; }
      else { c.sheet.columns = out.columns; }
      app.note(D.rowCount(out) + ' rows kept.');
    });
  }
  function transpose() { const c = sheetCtx(); app.commit('Transpose', () => { const t = D.transposeSheet(c.sheet); t.name = c.sheet.name + ' (transposed)'; c.book.sheets.push(t); c.book.activeSheet = c.book.sheets.length - 1; }); }
  function stack() { const c = sheetCtx(), cols = numCols(c, 2); app.commit('Stack columns', () => { const t = D.stackColumns(cols); t.name = 'Stacked'; c.book.sheets.push(t); c.book.activeSheet = c.book.sheets.length - 1; }); }
  function unstack() {
    const c = sheetCtx(), g = c.cols.find(x => x.type === 'text') || c.cols.find(x => x.role === 'X'), v = c.cols.find(x => x !== g && x.type !== 'text');
    if (!g || !v) throw new Error('Select a group column (text) and a value column.');
    app.commit('Unstack', () => { const t = D.unstack(g, v); t.name = 'Unstacked'; c.book.sheets.push(t); c.book.activeSheet = c.book.sheets.length - 1; });
  }
  async function xyzToMatrix() {
    const c = sheetCtx(), cols = numCols(c, 3, 'X, Y and Z');
    const f = form([{ key: 'nx', label: 'Columns of the matrix', type: 'number', placeholder: 'automatic', step: 1 }, { key: 'ny', label: 'Rows of the matrix', type: 'number', placeholder: 'automatic', step: 1 },
      { key: 'method', label: 'Scattered points', type: 'select', value: 'plane', options: [['plane', 'Local plane fit (smooth, keeps slopes)'], ['idw', 'Inverse-distance weighting (Shepard)']] },
      { key: 'k', label: 'Nearest points used', type: 'number', placeholder: 'automatic', step: 1 },
      { type: 'note', text: 'A complete regular grid is kept as it is; scattered points are interpolated at each node from the nearest points.' }]);
    const r = await dialog({ title: 'XYZ to matrix', body: f.el, buttons: [{ label: 'Cancel', value: null }, { label: 'OK', value: 'ok', primary: true }] });
    if (r !== 'ok') return;
    const v = f.values(), xc = cols.find(x => x.role === 'X') || cols[0], yc = cols.find(x => x !== xc && x.role === 'Y') || cols.find(x => x !== xc), zc = cols.find(x => x.role === 'Z') || cols.find(x => x !== xc && x !== yc);
    const o = { method: v.method, neighbours: v.k >= 3 ? v.k | 0 : undefined };
    if (v.nx) { o.nx = v.nx | 0; o.ny = (v.ny || v.nx) | 0; }
    const g = D.xyzToMatrix(D.numbers(xc), D.numbers(yc), D.numbers(zc), o);
    app.commit('XYZ to matrix', () => { const m = D.newMatrix(app.project, { nx: g.nx, ny: g.ny, x0: g.x0, x1: g.x1, y0: g.y0, y1: g.y1, z: Array.from(g.z), zName: zc.longName || zc.name, zUnits: zc.units, xName: xc.longName || xc.name, yName: yc.longName || yc.name }); app.showWindow(m.id); app.note('Matrix ' + m.name + ': ' + g.nx + ' × ' + g.ny + (g.method === 'grid' ? ' (regular grid)' : g.method === 'idw' ? ' (inverse-distance weighting)' : ' (local plane fits)') + '.'); });
  }
  async function matrixSet() {
    const c = app.ctx(), m = c.matrix;
    if (!m) throw new Error('Open a matrix first.');
    const f = form([{ key: 'nx', label: 'Columns (X points)', type: 'number', value: m.nx, step: 1 }, { key: 'ny', label: 'Rows (Y points)', type: 'number', value: m.ny, step: 1 },
      { key: 'x0', label: 'X from', type: 'number', value: m.x0 }, { key: 'x1', label: 'X to', type: 'number', value: m.x1 }, { key: 'y0', label: 'Y from', type: 'number', value: m.y0 }, { key: 'y1', label: 'Y to', type: 'number', value: m.y1 },
      { key: 'formula', label: 'Z =', type: 'text', mono: true, value: m.formula || 'sin(x)*cos(y)', help: 'A formula of x and y (and i, j); empty keeps the values' }]);
    const r = await dialog({ title: 'Matrix size and values', body: f.el, buttons: [{ label: 'Cancel', value: null }, { label: 'OK', value: 'ok', primary: true }], validate: () => { const v = f.values(); if (!(v.nx >= 1 && v.ny >= 1 && v.nx * v.ny <= 4e6)) return 'The size must be between 1 × 1 and 2000 × 2000.'; if (v.formula.trim()) { try { BP.formula.makeFunction(v.formula, ['x', 'y', 'i', 'j']); } catch (e) { return e.message; } } return ''; } });
    if (r !== 'ok') return;
    const v = f.values();
    app.commit('Set matrix', () => {
      const nx = v.nx | 0, ny = v.ny | 0;
      if (nx !== m.nx || ny !== m.ny) { const z = new Array(nx * ny).fill(NaN); for (let j = 0; j < Math.min(ny, m.ny); j++) for (let i = 0; i < Math.min(nx, m.nx); i++) z[j * nx + i] = m.z[j * m.nx + i]; m.z = z; m.nx = nx; m.ny = ny; }
      Object.assign(m, { x0: v.x0, x1: v.x1, y0: v.y0, y1: v.y1 });
      if (v.formula.trim()) D.matrixFromFormula(m, v.formula.trim());
    });
  }
  function matrixToXYZ() {
    const c = app.ctx(), m = c.matrix;
    if (!m) throw new Error('Open a matrix first.');
    app.commit('Matrix to XYZ', () => { const t = D.matrixToXYZ(m); const b = newBook('XYZ', [{ name: m.name, columns: [{ longName: m.xName || 'X', role: 'X', data: t.x }, { longName: m.yName || 'Y', data: t.y }, { longName: m.zName || 'Z', units: m.zUnits, role: 'Z', data: t.z }] }]); app.showWindow(b.id); });
  }

  const ACTIONS = {
    fitLinear: () => fitDialog('linear'), fitPoly: () => fitDialog('poly'), fitNonlinear: () => fitDialog('nonlinear'), fitUser: () => fitDialog('user'), fitMLR: mlrDialog,
    peaks: peaksDialog, smooth: smoothDialog, fft: fftDialog, fftFilter: filterDialog, baseline: baselineDialog, derivative: () => calculusDialog('derivative'), integrate: () => calculusDialog('integrate'),
    interpolate: interpolateDialog, normalize: normalizeDialog, correlate: () => correlateDialog('corr'), convolve: () => correlateDialog('conv'), autocorrelation: () => correlateDialog('auto'), envelope: () => correlateDialog('envelope'),
    statsColumns, statsRows, frequency: frequencyDialog, normality: normalityTests, ttest: tTestDialog, anova: anovaDialog, nonparametric: nonparamDialog, correlation: correlationDialog, chiSquare, grubbs: grubbsTest, distFit: distFitDialog,
    setValues: () => setColumnValues(), fillSeries, sort: sortDialog, filterRows, transpose, stack, unstack, xyzToMatrix, matrixSet, matrixToXYZ
  };
  function run(name, a) {
    app = a;
    const fn = ACTIONS[name];
    if (!fn) throw new Error('Unknown action: ' + name);
    return fn();
  }
  /** The building blocks of the dialogs, for the dialogs of other files (analysis-more.js): they act on the app given to
   *  the last run(). */
  const helpers = { sheetCtx, numCols, curves, xyOf, sheetOfCol, newBook, addCols, refOf, refOfCol, addPlot, kv, table, txt, conclude, log, previewSvg, setSvg, groupsOf, label, fitBlocks, applyFit,
    curveField, rangeFields, rangeOf, dataHash, updateFitOutputs, lastOf, app: () => app };
  BP.analysis = { run, ACTIONS, helpers, refits, extend: actions => Object.assign(ACTIONS, actions), setColumnValues: (a, book, sheet, col) => { app = a; return setColumnValues(book, sheet, col); }, curves: a => { app = a; return curves(); } };
})(typeof window !== 'undefined' ? (window.BP = window.BP || {}) : (globalThis.BP = globalThis.BP || {}));
