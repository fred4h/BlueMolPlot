/* BlueMolPlot — more analysis dialogs (added to BP.analysis): global fits with shared parameters, surface fits, the list of
 * fits that update themselves, principal components, cluster analysis, ROC curves, Kaplan–Meier survival, and tools for
 * molecular dynamics (free-energy profiles and maps, block averaging, WHAM). Uses the building blocks of analysis-ui.js. */
(function (BP) {
  'use strict';
  const { h, form, dialog, num, pval } = BP.ui, D = BP.data, U = BP.util, S = BP.stats, F = BP.fit, G = BP.graph, M = BP.md;
  const H = () => BP.analysis.helpers;
  const app = () => H().app();
  const label = c => D.colLabel(c);
  const PALETTE = ['#1f77b4', '#d62728', '#2ca02c', '#ff7f0e', '#9467bd', '#8c564b', '#e377c2', '#7f7f7f', '#bcbd22', '#17becf'];
  const R = (book, sheet, col) => ({ book: book.id, sheet: sheet.id, col: col.id });

  /** A table of parameters: name, (shared), start value, fixed. Answers { el, state, fill(params) }. */
  function paramEditor(withShared) {
    const state = {}, el = h('table.ptable');
    function fill(params) {
      BP.ui.clear(el);
      el.appendChild(h('tr', h('th', 'Parameter'), withShared ? h('th', 'Shared') : null, h('th', 'Start value'), h('th', 'Fixed')));
      for (const p of params) {
        const st = state[p] || (state[p] = { init: '', fixed: false, shared: false });
        const inp = h('input', { type: 'text', value: st.init === '' ? '' : st.init, placeholder: 'guess' });
        inp.addEventListener('input', () => { st.init = inp.value.trim() === '' ? '' : U.parseNum(inp.value); });
        el.appendChild(h('tr', h('td.nm', p), withShared ? h('td', h('input', { type: 'checkbox', checked: st.shared, onchange: e => { st.shared = e.target.checked; } })) : null,
          h('td', inp), h('td', h('input', { type: 'checkbox', checked: st.fixed, onchange: e => { st.fixed = e.target.checked; } }))));
      }
    }
    return { el, state, fill };
  }
  const opts0 = (params, state) => {
    const p0 = {}, fixed = {}, shared = {};
    for (const p of params) { const st = state[p] || {}; if (st.init !== '' && isFinite(st.init)) p0[p] = st.init; if (st.fixed) fixed[p] = true; if (st.shared) shared[p] = true; }
    return { p0, fixed, shared };
  };
  const paramRows = res => F.paramTable(res).map(p => [p.name + (p.fixed ? ' (fixed)' : ''), p.value, p.fixed ? '—' : p.se, p.fixed ? '—' : p.t, p.fixed ? '—' : pval(p.p), p.fixed ? '—' : p.lo, p.fixed ? '—' : p.hi]);
  const PARAM_HEAD = ['Parameter', 'Value', 'Standard error', 't', 'p', '95 % CI low', '95 % CI high'];

  // ---------------------------------------------------------------- global fit
  async function globalFitDialog() {
    const { curves, txt } = H(), list = curves();
    if (list.length < 2) throw new Error('A global fit needs at least two curves: select two or more Y columns, or use a graph with several curves.');
    const models = F.MODELS.filter(m => m.id !== 'line');
    const ed = paramEditor(true);
    const f = form([{ key: 'sets', label: 'Datasets', type: 'checks', options: list.map((c, i) => [String(i), c.name]), value: list.map((_, i) => String(i)) },
      { key: 'kind', label: 'Model', type: 'select', options: [['builtin', 'Built-in function'], ['user', 'My own formula']] },
      { key: 'model', label: 'Function', type: 'select', options: models.map(m => [m.id, m.cat + ' — ' + m.name + ': ' + m.formula]), value: (models.find(m => m.id === app().prefs.lastGlobalModel) || models.find(m => m.id === 'exp1dec')).id, show: v => v.kind === 'builtin' },
      { key: 'formula', label: 'y =', type: 'text', mono: true, value: app().prefs.userFormula || 'A*exp(-x/t) + c', show: v => v.kind === 'user', help: 'Use x and parameter names' },
      { key: 'out', label: 'Output', type: 'checks', value: ['curve', 'table'], options: [['curve', 'Fitted curves on the graph'], ['table', 'Values for each dataset in a new sheet']] },
      { key: 'auto', label: 'Fit again when the data change', type: 'check', value: true },
      { type: 'note', text: 'Tick “Shared” for the parameters that are the same for every dataset (a common rate, say); the others are fitted for each dataset. Leave a start value empty to guess it from each dataset.' },
      { type: 'custom', el: ed.el }]);
    const curModel = () => { const v = f.values(); if (v.kind === 'user') { try { return F.userModel(v.formula); } catch (e) { return null; } } return F.modelById(v.model); };
    const refill = () => { const m = curModel(); if (m) ed.fill(m.params); };
    f.onChange(k => { if (k === 'kind' || k === 'model' || k === 'formula') refill(); });
    refill();
    const r = await dialog({ title: 'Global fit (shared parameters)', body: f.el, wide: true, buttons: [{ label: 'Cancel', value: null }, { label: 'Fit', value: 'fit', primary: true }],
      validate: () => { const v = f.values(); if ((v.sets || []).length < 2) return 'Choose at least two datasets.'; if (!curModel()) return 'The formula is not complete.'; return ''; } });
    if (r !== 'fit') return;
    const v = f.values(), m = curModel();
    if (v.kind === 'builtin') { app().prefs.lastGlobalModel = m.id; app().savePrefs(); }
    const chosen = v.sets.map(i => list[+i]), o = opts0(m.params, ed.state);
    if (!Object.keys(o.shared).length) BP.ui.toast('No parameter is shared: each dataset is fitted on its own.', 'info');
    const method = { modelId: v.kind === 'builtin' ? m.id : null, formula: v.kind === 'user' ? v.formula : null, p0: o.p0, fixed: o.fixed, shared: o.shared };
    const res = runGlobal(method, chosen.map(cv => H().xyOf(cv)), chosen.map(cv => cv.name));
    const recipe = v.auto ? { kind: 'global', method, src: chosen.map(cv => ({ y: cv.ref || H().refOfCol(cv.yCol), x: cv.xCol ? H().refOfCol(cv.xCol) : null, e: null, range: null })) } : null;
    app().commit('Global fit', () => {
      const out = { plots: [], table: null };
      H().log(res.name, globalBlocks(res).concat(recipe ? [txt('This fit is done again when its data change.')] : []), chosen.map(c => c.name).join(', '));
      let graph = chosen[0].graph, layer = chosen[0].layer;
      if ((v.out || []).includes('curve')) {
        if (!graph) {
          graph = G.newGraph(app().project, { name: D.nextName(app().project, 'Global fit') });
          layer = graph.layers[0];
          chosen.forEach((cv, i) => { const loc = H().sheetOfCol(cv.yCol); const data = { y: R(loc.book, loc.sheet, cv.yCol) }; if (cv.xCol) data.x = H().refOfCol(cv.xCol); layer.plots.push(G.newPlot('scatter', data, { name: cv.name, style: { color: PALETTE[i % PALETTE.length], symbolSize: 4 } })); });
          layer.axes.x.title = chosen[0].xCol ? label(chosen[0].xCol) : 'Row'; layer.axes.y.title = label(chosen[0].yCol);
        }
        res.sets.forEach((st, i) => {
          const [lo, hi] = U.extent(st.x), host = chosen[i].plot, color = host && host.style && host.style.color ? host.style.color : PALETTE[i % PALETTE.length];
          const pl = G.newPlot('function', { fn: st.formula, range: [lo, hi], n: 400 }, { name: 'Fit: ' + st.name, style: { color, lineWidth: 1.5 } });
          layer.plots.push(pl); out.plots.push({ graph: graph.id, plot: pl.id });
        });
      }
      if ((v.out || []).includes('table')) {
        const b = H().newBook('Global fit', [{ name: 'Values', columns: globalTableColumns(res) }]);
        out.table = { book: b.id, sheet: b.sheets[0].id };
      }
      if (recipe) {
        app().project.fits = Array.isArray(app().project.fits) ? app().project.fits : [];
        const rec = Object.assign({ id: U.uid('fit'), name: res.name, label: chosen.map(c => c.name).join(', '), out }, recipe);
        rec.hash = H().dataHash(rec);
        rec.last = H().lastOf(res);
        app().project.fits.push(rec);
        app().project.log[app().project.log.length - 1].fitId = rec.id;
      }
      if (graph) app().showWindow(graph.id);
    });
  }
  function runGlobal(method, data, names) {
    const m = method.formula ? F.userModel(method.formula) : F.modelById(method.modelId);
    if (!m) throw new Error('Unknown fit function.');
    return F.globalFit(m, data.map((d, i) => ({ x: d.x, y: d.y, name: names[i] })), { p0: method.p0, fixed: method.fixed, shared: method.shared });
  }
  function globalBlocks(res) {
    const { txt, table, kv } = H();
    const blocks = [txt('y = ' + res.formula + (res.shared.length ? ' · shared: ' + res.shared.join(', ') : ' · nothing shared')), txt(res.message, res.converged ? '' : 'warn'), table(PARAM_HEAD, paramRows(res)), kv(F.statsTable(res))];
    blocks.push(table(['Dataset', 'Points', 'R²'].concat(res.modelParams), res.sets.map(st => [st.name, st.n, st.r2].concat(st.values))));
    return blocks;
  }
  function globalTableColumns(res) {
    const cols = [{ longName: 'Dataset', type: 'text', role: 'X', data: res.sets.map(s => s.name) }];
    res.modelParams.forEach((p, j) => { cols.push({ longName: p, data: res.sets.map(s => s.values[j]) }, { longName: 'SE of ' + p, role: 'yErr', data: res.sets.map(s => s.se[j]) }); });
    cols.push({ longName: 'R²', data: res.sets.map(s => s.r2) });
    return cols;
  }
  /** A global fit kept with the project, done again (called by refits). */
  function refitGlobal(a, r) {
    void a;
    const data = r.src.map(s => H().xyOf({ yCol: D.colOf(app().project, s.y), xCol: s.x ? D.colOf(app().project, s.x) : null }, s.range));
    const names = r.src.map(s => label(D.colOf(app().project, s.y)));
    const res = runGlobal(r.method, data, names);
    r.last = H().lastOf(res);
    (r.out.plots || []).forEach((o, i) => {
      const g = D.win(app().project, o.graph), pl = g && [].concat(...g.layers.map(L => L.plots)).find(q => q.id === o.plot);
      if (pl && res.sets[i]) { pl.data.fn = res.sets[i].formula; pl.data.range = U.extent(res.sets[i].x); }
    });
    if (r.out.table) {
      const b = D.win(app().project, r.out.table.book), sh = b && b.sheets.find(x => x.id === r.out.table.sheet);
      if (sh) globalTableColumns(res).forEach((c, k) => { if (sh.columns[k]) sh.columns[k].data = c.data.slice(); });
    }
    return globalBlocks(res);
  }

  // ---------------------------------------------------------------- surface fit
  async function surfaceFitDialog() {
    const c = app().ctx(), mat = c.matrix || null;
    let xyz = null;
    if (!mat) {
      const s = H().sheetCtx('X, Y and Z columns, or open a matrix');
      const nums = s.sheet.columns.filter(x => x.type !== 'text');
      if (nums.length < 3) throw new Error('A surface fit needs a matrix, or X, Y and Z columns with numbers.');
      const pick = role => (s.cols.find(x => x.role === role && x.type !== 'text') || nums.find(x => x.role === role));
      xyz = { s, nums, x: pick('X') || nums[0], y: nums.find(x => x !== (pick('X') || nums[0]) && x.role !== 'Z') || nums[1], z: pick('Z') || nums[nums.length - 1] };
    }
    const ed = paramEditor(false);
    const opts = xyz ? xyz.nums.map(x => [x.id, label(x)]) : [];
    const f = form((xyz ? [{ key: 'x', label: 'X', type: 'select', options: opts, value: xyz.x.id }, { key: 'y', label: 'Y', type: 'select', options: opts, value: xyz.y.id }, { key: 'z', label: 'Z', type: 'select', options: opts, value: xyz.z.id }]
      : [{ type: 'note', text: 'Data: the matrix ' + mat.name + ' (' + mat.nx + ' × ' + mat.ny + ')' }]).concat([
      { key: 'model', label: 'Model', type: 'select', options: F.SURFACE_MODELS.map(m => [m.id, m.name + ': z = ' + m.formula]).concat([['user', 'My own formula']]), value: 'gauss2d' },
      { key: 'formula', label: 'z =', type: 'text', mono: true, value: 'a + b*x + c*y', show: v => v.model === 'user', help: 'Use x, y and parameter names' },
      { key: 'out', label: 'Output', type: 'checks', value: ['fitted', 'graph'], options: [['fitted', 'The fitted surface as a matrix'], ['resid', xyz ? 'Fitted values and residuals as columns' : 'The residuals as a matrix'], ['graph', 'A contour graph of the fitted surface']] },
      { type: 'custom', el: ed.el }]));
    const curModel = () => { const v = f.values(); if (v.model === 'user') { try { return F.userSurfaceModel(v.formula); } catch (e) { return null; } } return F.surfaceModelById(v.model); };
    const refill = () => { const m = curModel(); if (m) ed.fill(m.params); };
    f.onChange(k => { if (k === 'model' || k === 'formula') refill(); });
    refill();
    const r = await dialog({ title: 'Surface fit z = f(x, y)', body: f.el, wide: true, buttons: [{ label: 'Cancel', value: null }, { label: 'Fit', value: 'fit', primary: true }], validate: () => (curModel() ? '' : 'The formula is not complete.') });
    if (r !== 'fit') return;
    const v = f.values(), m = curModel(), o = opts0(m.params, ed.state);
    let X = [], Y = [], Z = [], name;
    if (mat) { for (let j = 0; j < mat.ny; j++) for (let i = 0; i < mat.nx; i++) { X.push(D.mx(mat, i)); Y.push(D.my(mat, j)); Z.push(mat.z[j * mat.nx + i]); } name = mat.name; }
    else { const col = id => xyz.nums.find(x => x.id === id); X = Array.from(D.numbers(col(v.x))); Y = Array.from(D.numbers(col(v.y))); Z = Array.from(D.numbers(col(v.z))); name = label(col(v.z)) + ' over ' + label(col(v.x)) + ', ' + label(col(v.y)); }
    const res = F.surfaceFit(m, X, Y, Z, { p0: o.p0, fixed: o.fixed });
    app().commit('Surface fit', () => {
      H().log('Surface fit: ' + res.name, H().fitBlocks(res, name), name);
      const out = v.out || [];
      let fm = null;
      if (out.includes('fitted') || out.includes('graph')) {
        const [xl, xh] = U.extent(res.x), [yl, yh] = U.extent(res.yv), nx = mat ? mat.nx : 60, ny = mat ? mat.ny : 60;
        const g = mat ? { x0: mat.x0, x1: mat.x1, y0: mat.y0, y1: mat.y1 } : { x0: xl, x1: xh, y0: yl, y1: yh };
        fm = D.newMatrix(app().project, Object.assign({ name: D.nextName(app().project, 'Fitted surface'), nx, ny, zName: 'Fitted ' + (mat ? mat.zName : 'Z'), xName: mat ? mat.xName : 'X', yName: mat ? mat.yName : 'Y' }, g));
        for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) fm.z[j * nx + i] = res.f2(D.mx(fm, i), D.my(fm, j));
        fm.comments = 'Surface fit: z = ' + res.formulaValues;
      }
      if (out.includes('resid')) {
        if (mat) {
          const rm = D.newMatrix(app().project, { name: D.nextName(app().project, 'Residuals'), nx: mat.nx, ny: mat.ny, x0: mat.x0, x1: mat.x1, y0: mat.y0, y1: mat.y1, zName: 'Residuals', xName: mat.xName, yName: mat.yName });
          for (let j = 0; j < mat.ny; j++) for (let i = 0; i < mat.nx; i++) { const z = mat.z[j * mat.nx + i]; rm.z[j * mat.nx + i] = isFinite(z) ? z - res.f2(D.mx(mat, i), D.my(mat, j)) : NaN; }
        } else {
          const col = id => xyz.nums.find(x => x.id === id), xs = D.numbers(col(v.x)), ys = D.numbers(col(v.y)), zs = D.numbers(col(v.z));
          const fit = Array.from(zs, (_, i) => (isFinite(xs[i]) && isFinite(ys[i]) ? res.f2(xs[i], ys[i]) : NaN));
          H().addCols(xyz.s.sheet, [{ longName: 'Fitted ' + label(col(v.z)), comments: res.name, data: fit }, { longName: 'Residuals of ' + label(col(v.z)), comments: res.name, data: Array.from(zs, (z, i) => (isFinite(z) && isFinite(fit[i]) ? z - fit[i] : NaN)) }]);
        }
      }
      if (out.includes('graph') && fm) { const gr = BP.make.plotMatrix(app().project, fm, 'contour'); app().showWindow(gr.id); }
      else if (fm) app().showWindow(fm.id);
    });
  }

  // ---------------------------------------------------------------- the fits that update themselves
  async function fitsDialog() {
    const fits = Array.isArray(app().project.fits) ? app().project.fits : [];
    if (!fits.length) { BP.ui.alertBox('Fits that update themselves', 'No fit of this project updates itself. Tick “Fit again when the data change” in a fit dialog to keep a fit up to date with its data.'); return; }
    const f = form([{ key: 'keep', label: 'Keep updating', type: 'checks', options: fits.map(r => [r.id, r.name + ' — ' + r.label]), value: fits.map(r => r.id) },
      { type: 'note', text: 'A fit that is no longer updated keeps its last curve, values and report.' }]);
    const r = await dialog({ title: 'Fits that update themselves', body: f.el, buttons: [{ label: 'Cancel', value: null }, { label: 'OK', value: 'ok', primary: true }] });
    if (r !== 'ok') return;
    const keep = new Set(f.values().keep);
    app().commit('Fits that update themselves', () => { app().project.fits = fits.filter(x => keep.has(x.id)); });
  }

  // ---------------------------------------------------------------- principal components
  async function pcaDialog() {
    const c = H().sheetCtx('two or more numeric columns'), cols = H().numCols(c, 2, 'the variables');
    const f = form([{ type: 'note', text: 'Variables: ' + cols.map(label).join(', ') + ' (rows with a missing value are left out)' },
      { key: 'std', label: 'Matrix', type: 'select', options: [['corr', 'Correlation (standardized variables)'], ['cov', 'Covariance (variables as they are)']] },
      { key: 'out', label: 'Output', type: 'checks', value: ['scores', 'scree', 'biplot'], options: [['scores', 'Scores and loadings in a new workbook'], ['scree', 'Scree plot'], ['biplot', 'Biplot of the first two components']] }]);
    const r = await dialog({ title: 'Principal component analysis', body: f.el, buttons: [{ label: 'Cancel', value: null }, { label: 'Run', value: 'ok', primary: true }] });
    if (r !== 'ok') return;
    const v = f.values(), p = S.pca(cols.map(x => Array.from(D.numbers(x))), { standardize: v.std === 'corr' }), k = p.eigenvalues.length, names = cols.map(label);
    const { table, txt, kv } = H(), PC = Array.from({ length: k }, (_, i) => 'PC' + (i + 1));
    const blocks = [kv([['Observations used', p.n], ['Variables', p.p], ['Matrix', p.standardized ? 'correlation' : 'covariance']]),
      table(['Component', 'Eigenvalue', '% of variance', 'Cumulative %'], PC.map((nm, i) => [nm, p.eigenvalues[i], 100 * p.explained[i], 100 * p.cumulative[i]])),
      txt('Eigenvectors (coefficients of each variable):'), table(['Variable'].concat(PC), names.map((nm, j) => [nm].concat(p.eigenvectors[j]))),
      txt('Loadings (correlations of the variables with the components' + (p.standardized ? '' : ', in the units of the covariance') + '):'), table(['Variable'].concat(PC), names.map((nm, j) => [nm].concat(p.loadings[j])))];
    const kaiser = p.eigenvalues.filter(e => e > 1).length;
    if (p.standardized) blocks.push(txt(kaiser + ' component' + (kaiser === 1 ? ' has' : 's have') + ' an eigenvalue above 1 (Kaiser’s rule).', 'conc'));
    app().commit('PCA', () => {
      H().log('Principal component analysis', blocks, c.book.name);
      const out = v.out || [];
      if (!out.length) return;
      const nRows = Math.max(...cols.map(x => x.data.length)), scoreCols = PC.map((nm, ci) => { const a = new Array(nRows).fill(NaN); p.rows.forEach((row, i) => { a[row] = p.scores[i][ci]; }); return { longName: nm, comments: 'Score', data: a }; });
      const b = H().newBook('PCA', [{ name: 'Eigenvalues', columns: [{ longName: 'Component', role: 'X', data: PC.map((_, i) => i + 1) }, { longName: 'Eigenvalue', data: p.eigenvalues }, { longName: '% of variance', data: p.explained.map(e => 100 * e) }, { longName: 'Cumulative %', data: p.cumulative.map(e => 100 * e) }] },
        { name: 'Loadings', columns: [{ longName: 'Variable', type: 'text', role: 'X', data: names }].concat(PC.map((nm, ci) => ({ longName: nm, data: p.loadings.map(row => row[ci]) }))) },
        { name: 'Scores', columns: [{ longName: 'Row', role: 'X', data: Array.from({ length: nRows }, (_, i) => i + 1) }].concat(scoreCols) }]);
      const sh = b.sheets;
      if (out.includes('scree')) {
        const g = BP.make.plotColumns(app().project, { book: b.id, sheet: sh[0].id, cols: [sh[0].columns[0].id, sh[0].columns[2].id] }, 'column', { name: D.nextName(app().project, 'Scree plot') });
        g.layers[0].axes.x.title = 'Component'; g.layers[0].axes.y.title = '% of variance';
        g.layers[0].plots.push(G.newPlot('linesymbol', { x: R(b, sh[0], sh[0].columns[0]), y: R(b, sh[0], sh[0].columns[3]) }, { name: 'Cumulative %', style: { color: '#d62728' } }));
        g.layers[0].legend.show = true;
      }
      if (out.includes('biplot') && k >= 2) {
        const g = G.newGraph(app().project, { name: D.nextName(app().project, 'Biplot') });
        const L = g.layers[0], ext = Math.max(...p.scores.map(s => Math.max(Math.abs(s[0]), Math.abs(s[1])))), lmax = Math.max(...p.eigenvectors.map(e => Math.hypot(e[0], e[1]))), sc = 0.85 * ext / (lmax || 1);
        L.plots.push(G.newPlot('scatter', { x: R(b, sh[2], sh[2].columns[1]), y: R(b, sh[2], sh[2].columns[2]) }, { name: 'Scores', style: { color: '#1f77b4', symbolSize: 4 } }));
        L.legend.show = false;
        L.axes.x.title = 'PC1 (' + (100 * p.explained[0]).toFixed(1) + ' %)'; L.axes.y.title = 'PC2 (' + (100 * p.explained[1]).toFixed(1) + ' %)';
        L.annotations.push({ id: U.uid('a'), type: 'hline', y: 0, color: '#999999', dash: 'dot' }, { id: U.uid('a'), type: 'vline', x: 0, color: '#999999', dash: 'dot' });
        names.forEach((nm, j) => {
          const ex = sc * p.eigenvectors[j][0], ey = sc * p.eigenvectors[j][1];
          L.annotations.push({ id: U.uid('a'), type: 'arrow', coords: 'data', x: 0, y: 0, x2: ex, y2: ey, color: '#d62728', width: 1 }, { id: U.uid('a'), type: 'text', coords: 'data', x: ex * 1.06, y: ey * 1.06, text: nm, color: '#d62728', size: 8 });
        });
        app().showWindow(g.id);
      }
    });
  }

  // ---------------------------------------------------------------- cluster analysis
  async function clusterDialog() {
    const c = H().sheetCtx('the variables to cluster on'), cols = H().numCols(c, 1, 'the variables');
    const f = form([{ type: 'note', text: 'Variables: ' + cols.map(label).join(', ') + ' (one observation per row; rows with a missing value are left out)' },
      { key: 'method', label: 'Method', type: 'select', options: [['kmeans', 'k-means'], ['ward', 'Hierarchical: Ward'], ['complete', 'Hierarchical: complete linkage'], ['average', 'Hierarchical: average linkage'], ['single', 'Hierarchical: single linkage']] },
      { key: 'k', label: 'Number of clusters', type: 'number', value: 3, min: 1, step: 1 },
      { key: 'std', label: 'Standardize the variables first (z-scores)', type: 'check', value: cols.length > 1 },
      { key: 'out', label: 'Output', type: 'checks', value: ['col', 'plot', 'dendro'], options: [['col', 'A column of cluster numbers in the sheet'], ['plot', 'Scatter plot coloured by cluster (first two variables)'], ['dendro', 'Dendrogram (hierarchical methods)']] }]);
    const r = await dialog({ title: 'Cluster analysis', body: f.el, buttons: [{ label: 'Cancel', value: null }, { label: 'Run', value: 'ok', primary: true }] });
    if (r !== 'ok') return;
    const v = f.values(), data = cols.map(x => D.numbers(x)), n = Math.min(...data.map(a => a.length)), used = [];
    for (let i = 0; i < n; i++) if (data.every(a => isFinite(a[i]))) used.push(i);
    if (used.length < 2) throw new Error('Clustering needs at least two complete rows.');
    let rows = used.map(i => data.map(a => a[i]));
    const means = cols.map((_, j) => rows.reduce((s, r2) => s + r2[j], 0) / rows.length), sds = cols.map((_, j) => Math.sqrt(rows.reduce((s, r2) => s + (r2[j] - means[j]) ** 2, 0) / Math.max(1, rows.length - 1)) || 1);
    const work = v.std ? rows.map(r2 => r2.map((x, j) => (x - means[j]) / sds[j])) : rows;
    const k = Math.max(1, Math.min(rows.length, Math.round(v.k || 3)));
    let labels, tree = null, extra = [];
    if (v.method === 'kmeans') { const km = S.kmeans(work, k); labels = km.labels.map(l => l + 1); extra.push(['Within-cluster sum of squares', km.inertia]); }
    else { tree = S.hclust(work, v.method); labels = S.cutTree(tree, k); }
    const { table, kv } = H(), names = cols.map(label);
    const centers = Array.from({ length: k }, (_, ci) => { const mem = rows.filter((_, i) => labels[i] === ci + 1); return { n: mem.length, mean: cols.map((_, j) => mem.reduce((s, r2) => s + r2[j], 0) / (mem.length || 1)) }; });
    const blocks = [kv([['Method', v.method === 'kmeans' ? 'k-means (k-means++ starts, best of 10)' : 'hierarchical, ' + v.method + ' linkage'], ['Observations', rows.length], ['Clusters', k], ['Standardized', v.std ? 'yes' : 'no']].concat(extra)),
      table(['Cluster', 'Size'].concat(names.map(nm => 'Mean ' + nm)), centers.map((cc, ci) => [String(ci + 1), cc.n].concat(cc.mean)))];
    app().commit('Cluster analysis', () => {
      H().log('Cluster analysis', blocks, c.book.name);
      const out = v.out || [];
      if (out.includes('col')) { const a = new Array(Math.max(...c.sheet.columns.map(x => x.data.length))).fill(NaN); used.forEach((row, i) => { a[row] = labels[i]; }); D.addColumn(c.sheet, { longName: 'Cluster', comments: blocks[0].rows[0][1], data: a }); }
      if (out.includes('plot') && cols.length >= 2) {
        const columns = [];
        for (let ci = 0; ci < k; ci++) { const mem = rows.filter((_, i) => labels[i] === ci + 1); columns.push({ longName: names[0], comments: 'Cluster ' + (ci + 1), role: 'X', data: mem.map(r2 => r2[0]) }, { longName: names[1], comments: 'Cluster ' + (ci + 1), data: mem.map(r2 => r2[1]) }); }
        const b = H().newBook('Clusters', [{ name: 'By cluster', columns }]), sh = b.sheets[0];
        const g = G.newGraph(app().project, { name: D.nextName(app().project, 'Clusters') }), L = g.layers[0];
        for (let ci = 0; ci < k; ci++) L.plots.push(G.newPlot('scatter', { x: R(b, sh, sh.columns[2 * ci]), y: R(b, sh, sh.columns[2 * ci + 1]) }, { name: 'Cluster ' + (ci + 1), style: { color: PALETTE[ci % PALETTE.length], symbolSize: 5 } }));
        L.axes.x.title = names[0]; L.axes.y.title = names[1]; L.legend.show = true;
        app().showWindow(g.id);
      }
      if (out.includes('dendro') && tree) {
        const pos = new Map(), height = new Map(), X = [], Y = [];
        tree.order.forEach((leaf, i) => { pos.set(leaf, i + 1); height.set(leaf, 0); });
        tree.merges.forEach(([a, b2, dist], s) => {
          const id = tree.n + s, xa = pos.get(a), xb = pos.get(b2);
          X.push(xa, xa, xb, xb, NaN); Y.push(height.get(a), dist, dist, height.get(b2), NaN);
          pos.set(id, (xa + xb) / 2); height.set(id, dist);
        });
        const b = H().newBook('Dendrogram', [{ name: 'Lines', columns: [{ longName: 'Leaf position', role: 'X', data: X }, { longName: 'Height', data: Y }] }]), sh = b.sheets[0];
        const g = G.newGraph(app().project, { name: D.nextName(app().project, 'Dendrogram') }), L = g.layers[0];
        L.plots.push(G.newPlot('line', { x: R(b, sh, sh.columns[0]), y: R(b, sh, sh.columns[1]) }, { name: 'Dendrogram', style: { color: '#1a1a1a', lineWidth: 1 } }));
        L.axes.x.title = 'Observation (row)'; L.axes.y.title = 'Distance (' + v.method + ')'; L.legend.show = false;
        if (tree.n <= 60) tree.order.forEach((leaf, i) => L.annotations.push({ id: U.uid('a'), type: 'text', coords: 'data', x: i + 0.8, y: 0, text: String(used[leaf] + 1), size: 6, rotate: -90 }));
        app().showWindow(g.id);
      }
    });
  }

  // ---------------------------------------------------------------- ROC curves
  async function rocDialog() {
    const c = H().sheetCtx('score columns and a column with the true classes'), all = c.sheet.columns;
    const nums = all.filter(x => x.type !== 'text' && D.numbers(x).some(isFinite));
    const levelsOf = col => [...new Set(col.data.map(x => D.cellText(col, x)).filter(t => t !== ''))];
    const binary = all.find(x => levelsOf(x).length === 2) || all[all.length - 1];
    const f = form([{ key: 'truth', label: 'True class', type: 'select', options: all.map(x => [x.id, label(x) + ' (' + levelsOf(x).slice(0, 4).join(', ') + (levelsOf(x).length > 4 ? '…' : '') + ')']), value: binary.id },
      { key: 'pos', label: 'Positive class', type: 'text', value: (levelsOf(binary).includes('1') ? '1' : levelsOf(binary).sort().slice(-1)[0]) || '', help: 'The value of the true class that marks a positive case' },
      { key: 'scores', label: 'Scores', type: 'checks', options: nums.map(x => [x.id, label(x)]), value: c.cols.filter(x => nums.includes(x) && x !== binary).map(x => x.id).slice(0, 4) },
      { key: 'lower', label: 'Lower scores mean positive', type: 'check' },
      { key: 'out', label: 'Output', type: 'checks', value: ['graph', 'sheet'], options: [['graph', 'ROC curve'], ['sheet', 'Curve points in a new workbook']] }]);
    const r = await dialog({ title: 'ROC curve', body: f.el, buttons: [{ label: 'Cancel', value: null }, { label: 'Run', value: 'ok', primary: true }], validate: () => (!(f.values().scores || []).length ? 'Choose at least one score column.' : '') });
    if (r !== 'ok') return;
    const v = f.values(), tcol = all.find(x => x.id === v.truth), truth = tcol.data.map(x => { const t = D.cellText(tcol, x); return t === '' ? null : t === String(v.pos).trim() ? 1 : 0; });
    const scoreCols = v.scores.map(id => all.find(x => x.id === id)), res = scoreCols.map(sc => S.roc(Array.from(D.numbers(sc)), truth, { lowerIsPositive: v.lower }));
    const { table, txt } = H();
    const blocks = [txt('True class: ' + label(tcol) + ' (positive: ' + v.pos + '; ' + res[0].nPos + ' positive and ' + res[0].nNeg + ' negative cases)'),
      table(['Score', 'AUC', 'SE', '95 % CI low', '95 % CI high', 'p (AUC = 0.5)', 'Best threshold (Youden)', 'Sensitivity', 'Specificity'], res.map((q, i) => [label(scoreCols[i]), q.auc, q.se, q.lo, q.hi, pval(q.p), q.best.threshold, q.best.sensitivity, q.best.specificity]))];
    app().commit('ROC curve', () => {
      H().log('ROC curve', blocks, c.book.name);
      const out = v.out || [];
      if (!out.includes('graph') && !out.includes('sheet')) return;
      const b = H().newBook('ROC', res.map((q, i) => ({ name: label(scoreCols[i]).slice(0, 28), columns: [{ longName: 'False positive rate', role: 'X', data: q.fpr }, { longName: 'True positive rate', data: q.tpr }, { longName: 'Threshold', data: q.thresholds.map(t => (isFinite(t) ? t : NaN)) }] })));
      if (out.includes('graph')) {
        const g = G.newGraph(app().project, { name: D.nextName(app().project, 'ROC curve') }), L = g.layers[0];
        b.sheets.forEach((sh, i) => L.plots.push(G.newPlot('line', { x: R(b, sh, sh.columns[0]), y: R(b, sh, sh.columns[1]) }, { name: label(scoreCols[i]) + ' (AUC ' + res[i].auc.toFixed(3) + ')', style: { color: PALETTE[i % PALETTE.length], lineWidth: 1.5 } })));
        L.plots.push(G.newPlot('function', { fn: 'x', range: [0, 1], n: 2 }, { name: 'Chance', legend: false, style: { color: '#999999', lineStyle: 'dash', lineWidth: 0.8 } }));
        Object.assign(L.axes.x, { auto: false, min: 0, max: 1, title: '1 − specificity (false positive rate)' });
        Object.assign(L.axes.y, { auto: false, min: 0, max: 1, title: 'Sensitivity (true positive rate)' });
        L.legend.show = true; L.legend.pos = 'br';
        app().showWindow(g.id);
      }
    });
  }

  // ---------------------------------------------------------------- survival
  async function survivalDialog() {
    const c = H().sheetCtx('a time column and an event column (1 = event, 0 = censored)'), all = c.sheet.columns, nums = all.filter(x => x.type !== 'text');
    if (nums.length < 2) throw new Error('Survival analysis needs a time column and an event column (1 = event, 0 = censored).');
    const isEvent = x => { const v = D.numbers(x).filter(isFinite); return v.length && v.every(t => t === 0 || t === 1); };
    const ev = c.cols.find(isEvent) || nums.find(isEvent) || nums[1], tm = c.cols.find(x => x !== ev && x.type !== 'text') || nums.find(x => x !== ev);
    const f = form([{ key: 't', label: 'Time', type: 'select', options: nums.map(x => [x.id, label(x)]), value: tm.id },
      { key: 'e', label: 'Event (1 = event, 0 = censored)', type: 'select', options: nums.map(x => [x.id, label(x)]), value: ev.id },
      { key: 'g', label: 'Groups', type: 'select', options: [['', '(one group)']].concat(all.filter(x => x !== tm && x !== ev).map(x => [x.id, label(x)])), value: (all.find(x => x.type === 'text') || {}).id || '' },
      { key: 'out', label: 'Output', type: 'checks', value: ['graph', 'censor', 'sheet'], options: [['graph', 'Survival curves'], ['censor', 'Mark the censored times'], ['ci', '95 % confidence bands'], ['sheet', 'Survival tables in a new workbook']] }]);
    const r = await dialog({ title: 'Survival analysis (Kaplan–Meier)', body: f.el, buttons: [{ label: 'Cancel', value: null }, { label: 'Run', value: 'ok', primary: true }], validate: () => (f.values().t === f.values().e ? 'The time and the event must be different columns.' : '') });
    if (r !== 'ok') return;
    const v = f.values(), col = id => all.find(x => x.id === id), t = D.numbers(col(v.t)), e = D.numbers(col(v.e));
    const groups = new Map();
    const gcol = v.g ? col(v.g) : null;
    for (let i = 0; i < Math.min(t.length, e.length); i++) { const k = gcol ? D.cellText(gcol, gcol.data[i]) : 'All'; if (gcol && k === '') continue; if (!groups.has(k)) groups.set(k, { time: [], event: [] }); groups.get(k).time.push(t[i]); groups.get(k).event.push(e[i]); }
    const names = [...groups.keys()], kms = names.map(k => S.kaplanMeier(groups.get(k).time, groups.get(k).event));
    const { table, kv, conclude } = H();
    const blocks = [table(['Group', 'N', 'Events', 'Censored', 'Median survival'], names.map((nm, i) => [nm, kms[i].n, kms[i].events, kms[i].n - kms[i].events, isFinite(kms[i].median) ? kms[i].median : 'not reached']))];
    if (names.length > 1) {
      const lr = S.logRank(names.map(k => groups.get(k)));
      blocks.push(table(['Group', 'Observed events', 'Expected'], names.map((nm, i) => [nm, lr.observed[i], lr.expected[i]])), kv([['Log-rank χ²', lr.chi2], ['DF', lr.df], ['p', pval(lr.p)]]), conclude(lr.p, 'The survival curves differ', 'No evidence that the survival curves differ'));
    }
    app().commit('Survival analysis', () => {
      H().log('Kaplan–Meier survival', blocks, c.book.name);
      const out = v.out || [];
      if (!out.includes('graph') && !out.includes('sheet')) return;
      const tMax = Math.max(...t.filter(isFinite));
      const b = H().newBook('Survival', kms.map((km, i) => {
        const T = [0], Sv = [1], lo = [1], hi = [1];
        for (const st of km.steps) { T.push(st.t); Sv.push(st.S); lo.push(st.lo); hi.push(st.hi); }
        T.push(tMax); Sv.push(Sv[Sv.length - 1]); lo.push(lo[lo.length - 1]); hi.push(hi[hi.length - 1]);
        const cens = km.steps.filter(st => st.censored), stepT = [], stepLo = [], stepHi = [];
        for (let j = 0; j < T.length; j++) { if (j) { stepT.push(T[j]); stepLo.push(lo[j - 1]); stepHi.push(hi[j - 1]); } stepT.push(T[j]); stepLo.push(lo[j]); stepHi.push(hi[j]); }
        return { name: String(names[i]).slice(0, 28), columns: [{ longName: 'Time', role: 'X', data: T }, { longName: 'Survival', data: Sv }, { longName: 'Censored at', role: 'X', data: cens.map(st => st.t) }, { longName: 'Survival when censored', data: cens.map(st => st.S) },
          { longName: 'Time (steps)', role: 'X', data: stepT }, { longName: 'Lower 95 %', data: stepLo.map(x => (isFinite(x) ? x : NaN)) }, { longName: 'Upper 95 %', data: stepHi.map(x => (isFinite(x) ? x : NaN)) }] };
      }));
      if (out.includes('graph')) {
        const g = G.newGraph(app().project, { name: D.nextName(app().project, 'Survival') }), L = g.layers[0];
        b.sheets.forEach((sh, i) => {
          const color = PALETTE[i % PALETTE.length], C = sh.columns;
          if (out.includes('ci')) L.plots.push(G.newPlot('band', { x: R(b, sh, C[4]), y: R(b, sh, C[6]), y2: R(b, sh, C[5]) }, { name: names[i] + ' 95 %', legend: false, style: { color, fillOpacity: 0.15, lineStyle: 'none' } }));
          L.plots.push(G.newPlot('step', { x: R(b, sh, C[0]), y: R(b, sh, C[1]) }, { name: names[i], style: { color, lineWidth: 1.5 } }));
          if (out.includes('censor') && C[2].data.length) L.plots.push(G.newPlot('scatter', { x: R(b, sh, C[2]), y: R(b, sh, C[3]) }, { name: names[i] + ' censored', legend: false, style: { color, symbol: 'plus', symbolSize: 6 } }));
        });
        Object.assign(L.axes.y, { auto: false, min: 0, max: 1.02, title: 'Survival probability' });
        L.axes.x.title = label(col(v.t)); L.legend.show = names.length > 1;
        app().showWindow(g.id);
      }
    });
  }

  // ---------------------------------------------------------------- molecular dynamics
  const UNITS = [['kcal/mol', 'kcal/mol'], ['kJ/mol', 'kJ/mol'], ['kT', 'kT'], ['eV', 'eV']];
  async function fes1Dialog() {
    const c = H().sheetCtx('a collective variable (a column)'), cols = H().numCols(c, 1);
    const f = form([{ key: 'col', label: 'Collective variable', type: 'select', options: cols.map(x => [x.id, label(x)]), value: cols[cols.length - 1].id },
      { key: 'bins', label: 'Bins', type: 'number', value: 50, min: 2, step: 1 }, { key: 'T', label: 'Temperature (K)', type: 'number', value: 300 },
      { key: 'units', label: 'Energy unit', type: 'select', options: UNITS, value: app().prefs.mdUnits || 'kcal/mol' },
      { key: 'lo', label: 'From', type: 'number', placeholder: 'smallest value' }, { key: 'hi', label: 'To', type: 'number', placeholder: 'largest value' }]);
    const r = await dialog({ title: 'Free-energy profile', body: f.el, buttons: [{ label: 'Cancel', value: null }, { label: 'Compute', value: 'ok', primary: true }] });
    if (r !== 'ok') return;
    const v = f.values(), cv = cols.find(x => x.id === v.col);
    app().prefs.mdUnits = v.units; app().savePrefs();
    const res = M.fes1d(Array.from(D.numbers(cv)), { bins: v.bins, T: v.T, units: v.units, range: v.lo !== null && v.hi !== null ? [v.lo, v.hi] : null });
    app().commit('Free-energy profile', () => {
      H().log('Free-energy profile of ' + label(cv), [H().kv([['Values', res.counts.reduce((a, b) => a + b, 0)], ['Bins', res.x.length], ['kT', num(res.kT) + ' ' + v.units], ['Lowest at', res.x[res.G.indexOf(0)]]])], c.book.name);
      const b = H().newBook('Free energy', [{ name: 'Profile', columns: [{ longName: label(cv), units: cv.units, role: 'X', data: res.x }, { longName: 'Free energy', units: v.units, data: res.G }, { longName: 'Probability density', data: res.P }, { longName: 'Counts', data: res.counts }] }]), sh = b.sheets[0];
      const g = BP.make.plotColumns(app().project, { book: b.id, sheet: sh.id, cols: [sh.columns[0].id, sh.columns[1].id] }, 'line', { name: D.nextName(app().project, 'Free energy') });
      g.layers[0].axes.x.title = label(cv) + (cv.units ? ' (' + cv.units + ')' : ''); g.layers[0].axes.y.title = 'Free energy (' + v.units + ')';
      app().showWindow(g.id);
    });
  }
  async function fes2Dialog() {
    const c = H().sheetCtx('two collective variables (columns)'), cols = H().numCols(c, 2);
    const f = form([{ key: 'x', label: 'CV along X', type: 'select', options: cols.map(x => [x.id, label(x)]), value: cols[cols.length - 2].id },
      { key: 'y', label: 'CV along Y', type: 'select', options: cols.map(x => [x.id, label(x)]), value: cols[cols.length - 1].id },
      { key: 'bx', label: 'Bins along X', type: 'number', value: 50, min: 2, step: 1 }, { key: 'by', label: 'Bins along Y', type: 'number', value: 50, min: 2, step: 1 },
      { key: 'T', label: 'Temperature (K)', type: 'number', value: 300 }, { key: 'units', label: 'Energy unit', type: 'select', options: UNITS, value: app().prefs.mdUnits || 'kcal/mol' },
      { key: 'type', label: 'Graph', type: 'select', options: [['contour', 'Filled contour'], ['heatmap', 'Heat map'], ['surface', '3D surface']] }]);
    const r = await dialog({ title: 'Free-energy map (two CVs)', body: f.el, buttons: [{ label: 'Cancel', value: null }, { label: 'Compute', value: 'ok', primary: true }], validate: () => (f.values().x === f.values().y ? 'Choose two different columns.' : '') });
    if (r !== 'ok') return;
    const v = f.values(), cx = cols.find(x => x.id === v.x), cy = cols.find(x => x.id === v.y);
    app().prefs.mdUnits = v.units; app().savePrefs();
    const res = M.fes2d(Array.from(D.numbers(cx)), Array.from(D.numbers(cy)), { binsX: v.bx, binsY: v.by, T: v.T, units: v.units });
    app().commit('Free-energy map', () => {
      const m = D.newMatrix(app().project, { name: D.nextName(app().project, 'FES'), nx: res.nx, ny: res.ny, x0: res.x0, x1: res.x1, y0: res.y0, y1: res.y1, z: res.z, zName: 'Free energy', zUnits: v.units, xName: label(cx), yName: label(cy) });
      m.comments = 'Free energy −kT ln P of ' + label(cx) + ' and ' + label(cy) + ' at ' + v.T + ' K; empty bins are left blank.';
      H().log('Free-energy map', [H().kv([['Pairs', res.counts.reduce((a, b) => a + b, 0)], ['Bins', res.nx + ' × ' + res.ny], ['kT', num(res.kT) + ' ' + v.units], ['Empty bins', res.z.filter(z => !isFinite(z)).length]])], c.book.name);
      const g = BP.make.plotMatrix(app().project, m, v.type);
      app().showWindow(g.id);
    });
  }
  async function blockDialog() {
    const c = H().sheetCtx('one or more time series (columns)'), cols = H().numCols(c, 1);
    const r = await dialog({ title: 'Block averaging', body: h('div.dlg-note', 'The standard error of the mean of ' + cols.map(label).join(', ') + ', by Flyvbjerg–Petersen blocking: the values are averaged in blocks of 1, 2, 4, 8 … and the error is read where it stops growing.'), buttons: [{ label: 'Cancel', value: null }, { label: 'Compute', value: 'ok', primary: true }] });
    if (r !== 'ok') return;
    const res = cols.map(x => M.blockAverage(Array.from(D.numbers(x))));
    const { table, txt } = H();
    const blocks = [table(['Column', 'N', 'Mean', 'SD', 'SE (naive)', 'SE (blocked)', 'Block size at the plateau', 'Correlation time (steps)'], res.map((q, i) => [label(cols[i]), q.n, q.mean, q.sd, q.seNaive, q.se, q.levels[q.plateau].blockSize, q.tau])),
      txt('When the error keeps growing up to the largest blocks, the series is too short for a reliable error: the value shown is then a lower bound.')];
    res.forEach((q, i) => { if (q.plateau >= q.levels.length - 2) blocks.push(txt(label(cols[i]) + ': no clear plateau (the error still grows at the largest blocks).', 'warn')); });
    app().commit('Block averaging', () => {
      H().log('Block averaging', blocks, c.book.name);
      const b = H().newBook('Blocking', [{ name: 'Errors', columns: [].concat(...res.map((q, i) => [{ longName: 'Block size', comments: label(cols[i]), role: 'X', data: q.levels.map(l => l.blockSize) }, { longName: 'SE of ' + label(cols[i]), data: q.levels.map(l => l.se) }, { longName: 'Error of the SE', role: 'yErr', data: q.levels.map(l => l.seErr) }])) }]), sh = b.sheets[0];
      const g = G.newGraph(app().project, { name: D.nextName(app().project, 'Blocking') }), L = g.layers[0];
      res.forEach((_, i) => L.plots.push(G.newPlot('linesymbol', { x: R(b, sh, sh.columns[3 * i]), y: R(b, sh, sh.columns[3 * i + 1]), yErr: R(b, sh, sh.columns[3 * i + 2]) }, { name: label(cols[i]), style: { color: PALETTE[i % PALETTE.length] } })));
      L.axes.x.scale = 'log2'; L.axes.x.title = 'Block size (values)'; L.axes.y.title = 'Standard error of the mean'; L.legend.show = cols.length > 1;
      app().showWindow(g.id);
    });
  }
  /** The window centre written in a column's name, long name or comments ("x0 = 3.5", "win_3.50", "3.5 Å"), or null. */
  function centreOf(col) {
    for (const s of [col.comments, col.longName, col.name].map(t => String(t || '').trim())) {
      if (!s) continue;
      const m = /(?:x0|x_0|center|centre|c0|r0|d0)\s*[=:]?\s*(-?\d+(?:\.\d+)?(?:[eE]-?\d+)?)/i.exec(s) || /(-?\d+(?:\.\d+)?(?:[eE]-?\d+)?)/.exec(s);
      if (m) return +m[1];
    }
    return null;
  }
  async function whamDialog() {
    const c = H().sheetCtx('one column per umbrella window (the CV of each frame)'), cols = H().numCols(c, 2, 'one per window');
    const rows = cols.map(col => { const v = Array.from(D.numbers(col)).filter(isFinite), sorted = v.slice().sort((a, b) => a - b), med = sorted[Math.floor(sorted.length / 2)], given = centreOf(col); return { col, centre: given !== null ? given : +med.toPrecision(6), k: '', given: given !== null }; });
    const tbl = h('table.ptable', h('tr', h('th', 'Window'), h('th', 'Centre'), h('th', 'Force constant')));
    for (const rw of rows) {
      const ci = h('input', { type: 'text', value: rw.centre }), ki = h('input', { type: 'text', value: '', placeholder: 'as below' });
      ci.addEventListener('input', () => { rw.centre = U.parseNum(ci.value); }); ki.addEventListener('input', () => { rw.k = ki.value.trim() === '' ? '' : U.parseNum(ki.value); });
      tbl.appendChild(h('tr', h('td.nm', label(rw.col)), h('td', ci), h('td', ki)));
    }
    const f = form([{ type: 'note', text: rows.every(x => x.given) ? 'The centres were read from the column names.' : 'Centres not written in the column names start at each column’s median: type the restraint centres of your windows.' },
      { type: 'custom', el: tbl },
      { key: 'k', label: 'Force constant', type: 'number', value: app().prefs.whamK || 10, help: 'In energy unit per CV unit squared, for windows without their own' },
      { key: 'conv', label: 'Bias', type: 'select', options: [['full', 'k (x − x₀)²  — Amber restraints (rk2)'], ['half', '½ k (x − x₀)²  — GROMACS, PLUMED, NAMD colvars']], value: app().prefs.whamConv || 'full' },
      { key: 'units', label: 'Energy unit', type: 'select', options: UNITS.filter(u => u[0] !== 'kT'), value: app().prefs.mdUnits || 'kcal/mol' },
      { key: 'T', label: 'Temperature (K)', type: 'number', value: 300 }, { key: 'bins', label: 'Bins', type: 'number', value: 100, min: 4, step: 1 },
      { key: 'period', label: 'Period (for angles)', type: 'number', placeholder: 'none; 360 for degrees' },
      { key: 'hist', label: 'Also the histograms of the windows (to check their overlap)', type: 'check', value: true }]);
    const r = await dialog({ title: 'WHAM (umbrella sampling)', body: f.el, wide: true, buttons: [{ label: 'Cancel', value: null }, { label: 'Compute', value: 'ok', primary: true }],
      validate: () => (rows.some(x => !isFinite(x.centre)) ? 'Every window needs a centre.' : !(f.values().k > 0) && rows.some(x => x.k === '') ? 'Give a force constant.' : '') });
    if (r !== 'ok') return;
    const v = f.values();
    Object.assign(app().prefs, { whamK: v.k, whamConv: v.conv, mdUnits: v.units }); app().savePrefs();
    const res = M.wham(rows.map(x => ({ data: Array.from(D.numbers(x.col)), center: x.centre, k: x.k === '' ? v.k : x.k })), { bins: v.bins, T: v.T, units: v.units, convention: v.conv, period: v.period || 0 });
    const { table, kv, txt } = H();
    const blocks = [kv([['Windows', rows.length], ['Bias', v.conv === 'full' ? 'k (x − x₀)²' : '½ k (x − x₀)²'], ['Temperature', v.T + ' K'], ['Iterations', res.iterations], ['Converged', res.converged ? 'yes' : 'no']]),
      table(['Window', 'Centre', 'k', 'Samples', 'Free energy f'], rows.map((x, i) => [label(x.col), x.centre, x.k === '' ? v.k : x.k, Array.from(D.numbers(x.col)).filter(isFinite).length, res.f[i]]))];
    if (!res.converged) blocks.push(txt('WHAM did not converge: check that neighbouring windows overlap.', 'warn'));
    const empty = res.F.filter(x => !isFinite(x)).length;
    if (empty) blocks.push(txt(empty + ' bin' + (empty === 1 ? ' was' : 's were') + ' not sampled by any window: the profile has gaps there.', 'warn'));
    app().commit('WHAM', () => {
      H().log('WHAM: potential of mean force', blocks, c.book.name);
      const sheets = [{ name: 'PMF', columns: [{ longName: 'CV', role: 'X', data: res.x }, { longName: 'PMF', units: v.units, data: res.F }, { longName: 'Probability density', data: res.P }] }];
      if (v.hist) {
        const hist = rows.map(x => { const hh = new Array(res.x.length).fill(0), dx = res.x[1] - res.x[0], lo = res.x[0] - dx / 2; for (const z of D.numbers(x.col)) { if (!isFinite(z)) continue; const b = Math.floor((z - lo) / dx); if (b >= 0 && b < hh.length) hh[b]++; } return hh; });
        sheets.push({ name: 'Histograms', columns: [{ longName: 'CV', role: 'X', data: res.x }].concat(hist.map((hh, i) => ({ longName: label(rows[i].col), comments: 'Counts', data: hh }))) });
      }
      const b = H().newBook('WHAM', sheets), sh = b.sheets;
      const g = BP.make.plotColumns(app().project, { book: b.id, sheet: sh[0].id, cols: [sh[0].columns[0].id, sh[0].columns[1].id] }, 'line', { name: D.nextName(app().project, 'PMF') });
      g.layers[0].axes.x.title = 'Collective variable'; g.layers[0].axes.y.title = 'PMF (' + v.units + ')';
      if (v.hist) {
        const gh = G.newGraph(app().project, { name: D.nextName(app().project, 'Window histograms') }), L = gh.layers[0];
        sh[1].columns.slice(1).forEach((col, i) => L.plots.push(G.newPlot('line', { x: R(b, sh[1], sh[1].columns[0]), y: R(b, sh[1], col) }, { name: col.longName, legend: false, style: { color: PALETTE[i % PALETTE.length], lineWidth: 1 } })));
        L.axes.x.title = 'Collective variable'; L.axes.y.title = 'Counts';
      }
      app().showWindow(g.id);
    });
  }

  BP.analysis.extend({ globalFit: globalFitDialog, surfaceFit: surfaceFitDialog, fitsList: fitsDialog, pca: pcaDialog, cluster: clusterDialog, roc: rocDialog, survival: survivalDialog,
    fes1: fes1Dialog, fes2: fes2Dialog, blockAverage: blockDialog, wham: whamDialog });
  BP.analysis.refitGlobal = refitGlobal;
  BP.analysis.centreOf = centreOf;
})(typeof window !== 'undefined' ? (window.BP = window.BP || {}) : (globalThis.BP = globalThis.BP || {}));
