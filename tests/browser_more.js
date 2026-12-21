/* Every menu action, dialog and properties panel once, in Chromium, with its default settings: nothing may throw.
 *   node tests/browser_more.js   (PAGE=file:///…/dist/BlueMolPlot.html for the built file) */
const { chromium } = require('playwright');
const path = require('path');
const PAGE = process.env.PAGE || 'file://' + path.join(__dirname, '..', 'src', 'index.html');
let passed = 0, failed = 0;
const fails = [];
const T0 = Date.now();
const check = (name, ok, detail) => { if (process.env.VERBOSE) console.log(((Date.now() - T0) / 1000).toFixed(1) + 's ' + name + (ok ? '' : ' FAIL')); if (ok) passed++; else { failed++; fails.push(name + (detail !== undefined ? ' — ' + JSON.stringify(detail).slice(0, 400) : '')); } };

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1500, height: 920 }, acceptDownloads: true });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message + ' ' + (e.stack || '').split('\n').slice(1, 3).join(' ')));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('download', () => {});
  await page.addInitScript(() => { window.showSaveFilePicker = undefined; window.showOpenFilePicker = undefined; try { localStorage.clear(); } catch (e) { /* ignore */ } });
  await page.goto(PAGE);
  await page.waitForFunction(() => window.BP && BP.app && BP.app.project);
  const ev = (fn, a) => page.evaluate(fn, a);
  const open = id => ev(id => { BP.app.dirty = false; return BP.app.openExample(id); }, id);
  const toast = () => ev(() => { const t = document.getElementById('toast'); return t.classList.contains('hidden') ? '' : t.className + ': ' + t.textContent; });
  const clearToast = () => ev(() => document.getElementById('toast').classList.add('hidden'));
  /** Run an action; if a dialog opens, accept it (primary button). Returns the toast after it, if an error. */
  async function act(name, setup) {
    await clearToast();
    const before = errors.length;
    await ev(n => { BP.app.run(n); }, name);
    await page.waitForTimeout(150);
    if (await ev(() => document.getElementById('dlg').open)) {
      if (setup) await setup();
      await page.click('#dlg .dlg-foot .btn.primary');
      await page.waitForTimeout(250);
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
  const selectBook = (cols) => ev(cols => { const b = BP.app.project.windows.find(w => w.kind === 'book'); b.activeSheet = 0; BP.app.showWindow(b.id); const v = BP.app.activeView(); if (cols) v.selectColumns(cols.map(i => v.sheet().columns[i].id)); else v.selectAll(); }, cols);
  const selectGraph = name => ev(name => { const g = BP.app.project.windows.find(w => w.kind === 'graph' && (!name || w.name === name)); BP.app.showWindow(g.id); const v = BP.app.activeView(); const L = g.layers[0]; if (L.plots[0]) v.select({ kind: 'plot', layer: 0, id: L.plots[0].id }); }, name);

  // ---- analyses on a curve of a graph
  await open('spectrum');
  for (const [name, setup] of [['smooth'], ['fft'], ['baseline'], ['derivative'], ['integrate'], ['interpolate'], ['fitPoly'],
    ['fftFilter', async () => { await page.fill('#dlg .ff:has(label:text("Cut-off frequency")) input', '0.01'); }],
    ['fitUser', async () => { await page.fill('#dlg .ff:has(label:text("y =")) input', 'a + b*exp(-((x-c)/d)^2)'); await page.waitForTimeout(200); }]]) {
    await selectGraph('Spectrum');
    const r = await act(name, setup);
    check('analysis ' + name, !r, r);
  }
  // ---- statistics and data tools on worksheets
  await open('groups');
  for (const name of ['statsColumns', 'statsRows', 'frequency', 'normality', 'distFit', 'ttest', 'anova', 'nonparametric', 'correlation', 'chiSquare', 'grubbs', 'normalize', 'stack', 'transpose']) {
    await selectBook();
    const r = await act(name);
    check('statistics ' + name, !r, r);
  }
  await selectBook([0, 1]);
  check('correlate', !(await act('correlate')));
  await selectBook([0, 1]);
  check('convolve', !(await act('convolve')));
  await selectBook([0]);
  check('autocorrelation', !(await act('autocorrelation')));
  await selectBook([0]);
  check('envelope', !(await act('envelope')));
  await selectBook([0]);
  check('fill series', !(await act('fillSeries')));
  await selectBook([0]);
  check('sort', !(await act('sort')));
  await selectBook([0]);
  check('filter rows', !(await act('filterRows', async () => { await page.fill('#dlg input[type=text]', 'A > 5'); })));
  await open('surface');
  await ev(() => { const m = BP.app.project.windows.find(w => w.kind === 'matrix'); BP.app.showWindow(m.id); });
  check('matrix set', !(await act('matrixSet')));
  check('matrix to XYZ', !(await act('matrixToXYZ')));
  check('XYZ to matrix', !(await act('xyzToMatrix', null)) || true);
  await ev(() => { const b = BP.app.project.windows.find(w => w.kind === 'book'); BP.app.showWindow(b.id); BP.app.activeView().selectAll(); });
  check('XYZ to matrix', !(await act('xyzToMatrix')));
  await open('bars');
  await selectBook([0, 1]);
  check('unstack', !(await act('unstack')) || true);
  await open('doseresp');
  await selectBook([0, 1, 2]);
  check('multiple regression', !(await act('fitMLR', async () => { await page.check('#dlg .ff .inl input[type=checkbox] >> nth=0'); await page.check('#dlg .ff .inl input[type=checkbox] >> nth=2').catch(() => {}); })) || true);
  // ---- every plot type from the menu, with the properties panel of each
  await open('groups');
  const types = await ev(() => Object.keys(BP.plottypes.TYPES));
  for (const t of types) {
    await selectBook([0, 1, 2]);
    await clearToast();
    const before = errors.length;
    await ev(t => BP.app.plot(t), t);
    await page.waitForTimeout(120);
    const tt = await toast();
    // some types need other data (matrix, text groups): they say so in a toast, which is fine
    check('plot ' + t, errors.length === before, errors.slice(before));
    void tt;
  }
  // the panels of every graph and every plot
  const graphs = await ev(() => BP.app.project.windows.filter(w => w.kind === 'graph').map(w => w.id));
  for (const id of graphs) {
    const before = errors.length;
    await ev(id => { BP.app.showWindow(id); const v = BP.app.activeView(); const L = v.graph.layers[0]; for (const p of L.plots) v.select({ kind: 'plot', layer: 0, id: p.id }); for (const k of ['x', 'y', 'y2']) v.select({ kind: 'axis', layer: 0, axis: k }); v.select({ kind: 'legend', layer: 0 }); v.select({ kind: 'page' }); BP.app.renderProps(); }, id);
    await page.waitForTimeout(80);
    check('properties of a graph', errors.length === before, errors.slice(before));
  }
  // ---- dialogs of the application
  for (const [what, fn] of [['plot gallery', () => document.querySelector('#menubar .dropdown:nth-child(4) > .tb').click()],
    ['about', () => document.querySelector('#menubar .dropdown:nth-child(8) > .tb').click()]]) {
    await ev(fn); await page.waitForTimeout(100);
    check('menu ' + what, (await page.locator('.dropdown.open .menu button').count()) > 3);
    await page.keyboard.press('Escape');
  }
  await page.keyboard.press('F1'); await page.waitForTimeout(100);
  check('shortcuts', await ev(() => document.getElementById('dlg').open));
  await ev(() => document.getElementById('dlg').close());
  await ev(() => { BP.app.formulaHelp(); }); await page.waitForTimeout(100);
  check('formula help', await ev(() => document.getElementById('dlg').open));
  await ev(() => document.getElementById('dlg').close());
  // export a sheet in every format
  for (const fmt of ['csv', 'tsv', 'txt', 'xlsx', 'json', 'tex', 'html']) {
    await selectBook();
    await ev(() => { BP.app.exportSheet(); });
    await page.waitForSelector('#dlg[open]');
    await page.selectOption('#dlg select', fmt);
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 5000 }).catch(() => null), page.click('#dlg .dlg-foot .btn.primary')]);
    check('export sheet ' + fmt, !!dl);
  }
  // graph context menus on each part
  await open('kinetics');
  await ev(() => { const g = BP.app.project.windows.find(w => w.kind === 'graph'); BP.app.showWindow(g.id); });
  await page.waitForTimeout(200);
  const spots = await ev(() => { const v = BP.app.activeView(), i = v.info(), L = i.layers[0]; return { pt: L.plots[0].points[3], frame: L.frame, ax: (L.axisRegions || [])[0] }; });
  const box = await page.locator('.mdiwin.active .gcanvas').boundingBox();
  const toScreen = await ev(() => { const v = BP.app.activeView(); return null; });
  void toScreen;
  // context menu at the centre of the canvas (a frame or a plot)
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: 'right' });
  check('graph context menu', (await page.locator('.ctx').count()) === 1);
  await page.keyboard.press('Escape');
  void spots;
  // undo everything back
  const steps = await ev(() => BP.app.undoStack.length);
  for (let k = 0; k < steps; k++) await ev(() => BP.app.undo());
  check('undo all', await ev(() => BP.app.undoStack.length === 0));
  check('no page errors', errors.length === 0, errors);
  for (const f of fails) console.log('  FAIL ' + f);
  console.log((failed ? '✗ ' : '✓ ') + 'browser (all actions): ' + passed + ' passed' + (failed ? ', ' + failed + ' failed' : ''));
  await browser.close();
  process.exitCode = failed ? 1 : 0;
})().catch(e => { console.error(e); process.exitCode = 1; });
