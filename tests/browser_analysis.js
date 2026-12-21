/* The analyses added in December 2026, in Chromium: global and surface fits, fits that update themselves, PCA, cluster
 * analysis, ROC, survival, repeated-measures ANOVA, Dunn's test and the molecular dynamics tools.
 *   node tests/browser_analysis.js   (PAGE=file:///…/dist/BlueMolPlot.html for the built file) */
const { chromium } = require('playwright');
const path = require('path');
const PAGE = process.env.PAGE || 'file://' + path.join(__dirname, '..', 'src', 'index.html');
let passed = 0, failed = 0;
const fails = [];
const check = (name, ok, detail) => { if (ok) passed++; else { failed++; fails.push(name + (detail !== undefined ? ' — ' + JSON.stringify(detail).slice(0, 500) : '')); } };

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1500, height: 920 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message + ' ' + (e.stack || '').split('\n').slice(1, 3).join(' ')));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.addInitScript(() => { try { localStorage.clear(); } catch (e) { /* ignore */ } });
  await page.goto(PAGE);
  await page.waitForFunction(() => window.BP && BP.app && BP.app.project);
  const ev = (fn, a) => page.evaluate(fn, a);
  const toast = () => ev(() => { const t = document.getElementById('toast'); return t.classList.contains('hidden') ? '' : t.className + ': ' + t.textContent; });
  async function act(name, setup) {
    await ev(() => document.getElementById('toast').classList.add('hidden'));
    const before = errors.length;
    await ev(n => { BP.app.run(n); }, name);
    await page.waitForTimeout(200);
    if (await ev(() => document.getElementById('dlg').open)) {
      if (setup) await setup();
      await page.click('#dlg .dlg-foot .btn.primary');
      await page.waitForTimeout(300);
      if (await ev(() => document.getElementById('dlg').open)) {
        const msg = await ev(() => (document.querySelector('#dlg .dlg-err:not(.hidden)') || {}).textContent || 'still open');
        await ev(() => document.getElementById('dlg').close());
        return 'dialog: ' + msg;
      }
    }
    await page.waitForTimeout(100);
    const t = await toast();
    if (errors.length > before) return 'page error: ' + errors.slice(before).join(' | ');
    return /error/.test(t) ? t : '';
  }
  /** A new workbook from columns [{longName, role, data, type}], shown, with the given columns selected. */
  const book = (name, cols, sel) => ev(([name, cols, sel]) => {
    let b;
    BP.app.commit('test data', () => { b = BP.data.newBook(BP.app.project, { name, ncols: 0 }); for (const c of cols) BP.data.addColumn(b.sheets[0], c); });
    BP.app.showWindow(b.id);
    const v = BP.app.activeView();
    v.selectColumns((sel || cols.map((_, i) => i)).map(i => b.sheets[0].columns[i].id));
    return b.id;
  }, [name, cols, sel]);
  const lastLog = () => ev(() => { const l = BP.app.project.log; const e = l[l.length - 1]; return e ? { title: e.title, text: JSON.stringify(e.blocks) } : null; });
  const windows = () => ev(() => BP.app.project.windows.map(w => w.kind + ':' + w.name));
  // reproducible noise
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };

  // ---- global fit, then the fit updates itself
  const x = Array.from({ length: 30 }, (_, i) => i * 0.4);
  const ys = [[5, 0.5], [3, 1], [8, -0.2]].map(([A, c]) => x.map(v => A * Math.exp(-v / 2.5) + c + 0.05 * rnd()));
  await book('Decays', [{ longName: 'Time', role: 'X', data: x }].concat(ys.map((y, i) => ({ longName: 'Signal ' + (i + 1), data: y }))), [1, 2, 3]);
  let r = await act('globalFit', async () => {
    await page.selectOption('#dlg .ff:has(label:text("Function")) select', 'exp1dec');
    await page.waitForTimeout(100);
    await page.check('#dlg table.ptable tr:has(td.nm:text-is("t1")) td:nth-child(2) input');
  });
  check('global fit: runs', !r, r);
  let L = await lastLog();
  check('global fit: report with the shared parameter', L && /^Global fit/.test(L.title) && /shared: t1/.test(L.text) && /A1_3/.test(L.text), L && L.title);
  const gfit = await ev(() => { const g = BP.app.project.windows.find(w => w.kind === 'graph'); const vals = BP.app.project.windows.find(w => w.name.startsWith('Global fit') && w.kind === 'book'); return { fns: g ? g.layers[0].plots.filter(p => p.type === 'function').length : 0, t: vals ? vals.sheets[0].columns.find(c => c.longName === 't1').data : null, fits: (BP.app.project.fits || []).length }; });
  check('global fit: curves, a table of values, kept to update', gfit.fns === 3 && gfit.t && gfit.t.every(v => Math.abs(v - gfit.t[0]) < 1e-12) && Math.abs(gfit.t[0] - 2.5) < 0.1 && gfit.fits === 1, gfit);
  const before = await ev(() => BP.app.project.windows.find(w => w.kind === 'graph').layers[0].plots.find(p => p.type === 'function').data.fn);
  await ev(() => { const b = BP.app.project.windows.find(w => w.name === 'Decays'); BP.app.commit('edit', () => { b.sheets[0].columns[1].data = b.sheets[0].columns[1].data.map(v => v * 2); }); });
  const after = await ev(() => BP.app.project.windows.find(w => w.kind === 'graph').layers[0].plots.find(p => p.type === 'function').data.fn);
  L = await lastLog();
  check('global fit: done again when the data change', L && /^Fit updated: Global fit/.test(L.title) && before !== after, [L && L.title, before === after]);
  await ev(() => { const b = BP.app.project.windows.find(w => w.name === 'Decays'); BP.app.commit('edit', () => { b.sheets[0].columns[1].data[0] += 0.5; }); });
  const nUpd = await ev(() => BP.app.project.log.filter(e => /^Fit updated/.test(e.title)).length);
  check('global fit: a second change replaces the last update in the Results', nUpd === 1, nUpd);
  await ev(() => BP.app.undo());
  check('global fit: undo brings back the earlier fit', (await ev(() => BP.app.project.log.filter(e => /^Fit updated/.test(e.title)).length)) === 1);

  // ---- a curve fit that updates itself, with fitted values in the sheet
  await book('Line', [{ longName: 'x', role: 'X', data: [1, 2, 3, 4, 5, 6] }, { longName: 'y', data: [2.1, 3.9, 6.2, 7.8, 10.1, 12.2] }], [1]);
  r = await act('fitLinear', async () => { await page.check('#dlg label:has-text("Fitted values and residuals in the sheet") input'); });
  check('linear fit: runs', !r, r);
  await ev(() => { const b = BP.app.project.windows.find(w => w.name === 'Line'); BP.app.commit('edit', () => { b.sheets[0].columns[1].data[5] = 20; }); });
  const lf = await ev(() => { const b = BP.app.project.windows.find(w => w.name === 'Line'), c = b.sheets[0].columns; return { title: BP.app.project.log[BP.app.project.log.length - 1].title, fitted: c[2] && c[2].data[5], resid: c[3] && c[3].data[5] }; });
  check('linear fit: its fitted values and residuals follow the data', /^Fit updated/.test(lf.title) && lf.fitted > 13 && Math.abs(lf.fitted + lf.resid - 20) < 1e-9, lf);
  r = await act('fitsList', async () => { await page.uncheck('#dlg .ff:has(label:text("Keep updating")) .inl label:first-child input'); });
  check('fits list: stop updating one', !r && (await ev(() => BP.app.project.fits.length)) === 1, r);

  // ---- surface fit of a matrix
  await ev(() => { BP.app.commit('matrix', () => { const m = BP.data.newMatrix(BP.app.project, { name: 'Peak2D', nx: 25, ny: 21, x0: -3, x1: 3, y0: -2, y1: 4 }); BP.data.matrixFromFormula(m, '0.5 + 3*exp(-((x-0.4)^2/(2*0.8^2) + (y-1.2)^2/(2*1.1^2)))'); }); BP.app.showWindow(BP.app.project.windows.find(w => w.name === 'Peak2D').id); });
  r = await act('surfaceFit', async () => { await page.check('#dlg label:has-text("residuals as a matrix") input'); });
  check('surface fit: runs on a matrix', !r, r);
  L = await lastLog();
  const sf = await ev(() => ({ w: BP.app.project.windows.map(w => w.name), g: BP.app.project.windows.filter(w => w.kind === 'graph').pop().layers[0].plots[0].type }));
  check('surface fit: report, fitted and residual matrices, contour graph', L && /Surface fit: Gaussian 2D/.test(L.title) && /"xc","0\.4/.test(L.text) && sf.w.some(n => /^Fitted surface/.test(n)) && sf.w.some(n => /^Residuals/.test(n)) && sf.g === 'contour', [L && L.title, sf]);

  // ---- PCA and clusters
  const n = 40, A = Array.from({ length: n }, () => rnd() * 2), Bv = A.map(v => 0.8 * v + 0.3 * rnd()), C = A.map(() => 5 + rnd() * 3), Dv = C.map((v, i) => -0.5 * v + 0.2 * A[i] + 0.2 * rnd());
  await book('Multi', [{ longName: 'a', data: A }, { longName: 'b', data: Bv }, { longName: 'c', data: C }, { longName: 'd', data: Dv }]);
  r = await act('pca');
  check('pca: runs', !r, r);
  L = await lastLog();
  const pw = await windows();
  check('pca: report, workbook, scree plot and biplot', L && /Principal component/.test(L.title) && pw.some(w => /^book:PCA/.test(w)) && pw.some(w => /Scree plot/.test(w)) && pw.some(w => /Biplot/.test(w)), pw);
  const blobs = [].concat(...[[0, 0], [3, 3], [0, 4]].map(([cx, cy]) => Array.from({ length: 12 }, () => [cx + rnd() * 0.6, cy + rnd() * 0.6])));
  await book('Blobs', [{ longName: 'x', data: blobs.map(p => p[0]) }, { longName: 'y', data: blobs.map(p => p[1]) }]);
  r = await act('cluster');
  const cl = await ev(() => { const b = BP.app.project.windows.find(w => w.name === 'Blobs'), col = b.sheets[0].columns.find(c => c.longName === 'Cluster'); return col ? [...new Set(col.data)].sort().join() : ''; });
  check('cluster: k-means writes cluster numbers', !r && cl === '1,2,3', [r, cl]);
  await ev(() => { const b = BP.app.project.windows.find(w => w.name === 'Blobs'); BP.app.showWindow(b.id); BP.app.activeView().selectColumns(b.sheets[0].columns.slice(0, 2).map(c => c.id)); });
  r = await act('cluster', async () => { await page.selectOption('#dlg .ff:has(label:text("Method")) select', 'ward'); });
  check('cluster: hierarchical with a dendrogram', !r && (await windows()).some(w => /Dendrogram/.test(w) && w.startsWith('graph')), r);

  // ---- ROC
  const pos = Array.from({ length: 25 }, () => 1.2 + rnd() * 2), neg = Array.from({ length: 30 }, () => rnd() * 2);
  await book('Diagnosis', [{ longName: 'Marker', data: pos.concat(neg) }, { longName: 'Disease', type: 'text', data: pos.map(() => 'yes').concat(neg.map(() => 'no')) }], [0]);
  r = await act('roc', async () => { await page.fill('#dlg .ff:has(label:text("Positive class")) input', 'yes'); });
  L = await lastLog();
  check('roc: AUC reported and the curve drawn', !r && L && /ROC/.test(L.title) && /AUC/.test(L.text) && (await windows()).some(w => /ROC curve/.test(w)), [r, L && L.title]);

  // ---- survival
  const t1 = [6, 6, 6, 7, 10, 13, 16, 22, 23, 6, 9, 10, 11, 17, 19, 20, 25, 32, 32, 34, 35], e1 = [1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  const t2 = [1, 1, 2, 2, 3, 4, 4, 5, 5, 8, 8, 8, 8, 11, 11, 12, 12, 15, 17, 22, 23];
  await book('Leukaemia', [{ longName: 'Weeks', data: t1.concat(t2) }, { longName: 'Relapse', data: e1.concat(t2.map(() => 1)) }, { longName: 'Treatment', type: 'text', data: t1.map(() => '6-MP').concat(t2.map(() => 'placebo')) }]);
  r = await act('survival', async () => { await page.check('#dlg label:has-text("confidence bands") input'); });
  L = await lastLog();
  check('survival: Kaplan–Meier with the log-rank test', !r && L && /Kaplan/.test(L.title) && /Log-rank/.test(L.text) && /16\.79|16\.8/.test(L.text), [r, L && L.text.slice(0, 300)]);
  const sv = await ev(() => { const g = BP.app.project.windows.filter(w => w.kind === 'graph').pop(); return g.layers[0].plots.map(p => p.type).join(); });
  check('survival: step curves, censor marks, bands', /step/.test(sv) && /scatter/.test(sv) && /band/.test(sv), sv);

  // ---- repeated measures and Dunn
  const subj = Array.from({ length: 10 }, () => rnd() * 4);
  await book('Repeated', [10, 11, 13, 12].map((m, j) => ({ longName: 'T' + (j + 1), data: subj.map(s => m + s + rnd()) })));
  r = await act('anova', async () => { await page.selectOption('#dlg .ff:has(label:text("Design")) select', 'rm'); });
  L = await lastLog();
  check('anova: repeated measures with sphericity', !r && L && /Repeated-measures/.test(L.title) && /Greenhouse/.test(L.text) && /Mauchly/.test(L.text) && /Holm/.test(L.text), [r, L && L.title]);
  await book('Groups', [0, 1, 2].map(m => ({ longName: 'G' + m, data: Array.from({ length: 9 }, () => m + rnd() * 2) })));
  r = await act('nonparametric', async () => { await page.selectOption('#dlg .ff:has(label:text("Test")) select', 'kruskal'); });
  L = await lastLog();
  check("nonparametric: Kruskal–Wallis with Dunn's test", !r && L && /Dunn/.test(L.text), [r, L && L.text.slice(0, 200)]);

  // ---- molecular dynamics
  const cv1 = Array.from({ length: 3000 }, () => rnd() * 2 + rnd() * 2), cv2 = cv1.map(v => 0.6 * v + rnd());
  await book('Trajectory', [{ longName: 'Frame', role: 'X', data: cv1.map((_, i) => i) }, { longName: 'Distance', units: 'Å', data: cv1 }, { longName: 'Angle', data: cv2 }], [1]);
  r = await act('fes1');
  check('md: free-energy profile', !r && (await windows()).some(w => /^graph:Free energy/.test(w)), r);
  await ev(() => { const b = BP.app.project.windows.find(w => w.name === 'Trajectory'); BP.app.showWindow(b.id); BP.app.activeView().selectColumns(b.sheets[0].columns.slice(1).map(c => c.id)); });
  r = await act('fes2');
  check('md: free-energy map as a matrix and a contour graph', !r && (await windows()).some(w => /^matrix:FES/.test(w)), r);
  await ev(() => { const b = BP.app.project.windows.find(w => w.name === 'Trajectory'); BP.app.showWindow(b.id); BP.app.activeView().selectColumns([b.sheets[0].columns[1].id]); });
  r = await act('blockAverage');
  L = await lastLog();
  check('md: block averaging', !r && L && /Block averaging/.test(L.title) && (await windows()).some(w => /Blocking/.test(w)), [r, L && L.title]);
  // umbrella windows: the centres in the column names
  const centres = [-1.5, -1, -0.5, 0, 0.5, 1, 1.5], kT = 0.596;
  const win = centres.map(c0 => Array.from({ length: 600 }, () => c0 + Math.sqrt(kT / (2 * 8)) * 2.2 * (rnd() + rnd() + rnd())));
  await book('Umbrella', centres.map((c0, i) => ({ longName: 'x0=' + c0, data: win[i] })));
  r = await act('wham', async () => { await page.fill('#dlg .ff:has(label:text("Force constant")) input', '8'); });
  L = await lastLog();
  check('md: WHAM from windows whose centres are in their names', !r && L && /WHAM/.test(L.title) && /Converged","yes|yes/.test(L.text) && (await windows()).some(w => /^graph:PMF/.test(w)) && (await windows()).some(w => /Window histograms/.test(w)), [r, L && L.text.slice(0, 300)]);

  if (process.env.SHOTS) {   // SHOTS=dir: every graph as SVG, to look at
    const svgs = await ev(() => BP.app.project.windows.filter(w => w.kind === 'graph').map(g => [g.name, BP.graph.toSVG(BP.app.project, g)]));
    const fs = require('fs');
    fs.mkdirSync(process.env.SHOTS, { recursive: true });
    for (const [nm, svg] of svgs) fs.writeFileSync(path.join(process.env.SHOTS, nm.replace(/\W+/g, '_') + '.svg'), svg);
  }
  check('no page errors', !errors.length, errors);
  await browser.close();
  for (const f of fails) console.log('  FAIL ' + f);
  console.log((failed ? '✗ ' : '✓ ') + 'browser (new analyses): ' + passed + ' passed' + (failed ? ', ' + failed + ' failed' : ''));
  process.exitCode = failed ? 1 : 0;
})();
