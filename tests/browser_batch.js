/* Analysis templates and batch processing in Chromium: a workbook with a column formula, a fit that updates itself and
 * its graph becomes a template; batch processing runs it on several files and gathers the fit parameters; a template
 * file opens as a fresh copy whose fit follows new data.
 *   node tests/browser_batch.js   (PAGE=file:///…/dist/BlueMolPlot.html for the built file) */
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

  // the template: X, Y, a formula column and a linear fit that updates itself (with fitted values and residuals)
  await ev(() => {
    let b;
    BP.app.commit('data', () => {
      b = BP.data.newBook(BP.app.project, { name: 'Calib', ncols: 0 });
      const s = b.sheets[0];
      BP.data.addColumn(s, { longName: 'Concentration', role: 'X', data: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] });
      BP.data.addColumn(s, { longName: 'Signal', data: [1.1, 2.9, 5.2, 6.8, 9.1, 11, 13.2, 14.9, 17.1, 19] });
      BP.data.addColumn(s, { longName: 'Signal × 10', formula: 'B * 10' });
      BP.data.recalc(s);
    });
    BP.app.showWindow(b.id);
    BP.app.activeView().selectColumns([b.sheets[0].columns[0].id, b.sheets[0].columns[1].id]);
  });
  await ev(() => BP.app.run('fitLinear'));
  await page.waitForTimeout(250);
  await page.check('#dlg label:has-text("Fitted values and residuals in the sheet") input');
  await page.click('#dlg .dlg-foot .btn.primary');
  await page.waitForTimeout(300);
  const setup = await ev(() => ({ fits: BP.app.project.fits.length, last: BP.app.project.fits[0] && BP.app.project.fits[0].last, cols: BP.app.project.windows.find(w => w.name === 'Calib').sheets[0].columns.map(c => c.longName) }));
  check('setup: a fit that updates itself, with its last result kept', setup.fits === 1 && setup.last && setup.last.params.length === 2 && setup.last.r2 > 0.99, setup);

  const tpl = await ev(() => { BP.app.showWindow(BP.app.project.windows.find(w => w.name === 'Calib').id); const b = BP.app.ctx().book; return BP.batch.templateOf(BP.app.project, b.id); });
  check('template: the workbook, its graph and its fit', tpl.windows.filter(w => w.kind === 'book').length === 1 && tpl.windows.filter(w => w.kind === 'graph').length >= 1 && tpl.fits.length === 1, tpl.windows.map(w => w.kind + ':' + w.name));
  check('template: inputs are the data columns (not formulas, not fit outputs)', tpl.input.cols.length === 2, tpl.input);
  const paramNames = setup.last.params.map(p => p.name);

  // batch: three files with exact lines, and a file that is not data
  const csv = (a, b) => 'Concentration,Signal\n' + [0, 1, 2, 3, 4, 5, 6].map(x => x + ',' + (a * x + b)).join('\n') + '\n';
  const files = [['line_a.csv', csv(3, 0.5)], ['line_b.csv', csv(-1, 4)], ['line_c.csv', csv(0.5, 2)]].map(([n, t]) => ({ name: n, bytes: Array.from(new TextEncoder().encode(t)) }));
  files.push({ name: 'broken.bin', bytes: [0, 1, 2, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 255, 254, 0] });
  const out = await ev(async ([tpl, files]) => {
    const fl = files.map(f => ({ name: f.name, bytes: new Uint8Array(f.bytes) }));
    const r = await BP.batch.runInApp(BP.app, tpl, fl, { collect: { params: true, r2: true, stats: true }, keep: true });
    const sum = r.summary.sheets[0].columns.map(c => ({ name: c.longName, data: c.data }));
    return { sum, errors: r.errors, folders: BP.app.project.folders.map(f => f.name), windows: BP.app.project.windows.map(w => w.kind + ':' + w.name), fits: BP.app.project.fits.length };
  }, [tpl, files]);
  const col = n => (out.sum.find(c => c.name === n) || {}).data;
  check('batch: one row per file', col('File') && col('File').join() === 'line_a.csv,line_b.csv,line_c.csv,broken.bin', out.sum.map(c => c.name));
  const slope = col(paramNames[1]) || [], icpt = col(paramNames[0]) || [];
  check('batch: the fit parameters of every file', Math.abs(slope[0] - 3) < 1e-9 && Math.abs(slope[1] + 1) < 1e-9 && Math.abs(slope[2] - 0.5) < 1e-9 && Math.abs(icpt[0] - 0.5) < 1e-9 && Math.abs(icpt[1] - 4) < 1e-9, [paramNames, slope, icpt]);
  check('batch: their errors and R²', col('SE of ' + paramNames[1]) && col('R²') && Math.abs(col('R²')[0] - 1) < 1e-12, out.sum.map(c => c.name));
  check('batch: statistics of the data', (c => c && c[0] === 7)(col('Signal N')) && Math.abs(col('Signal mean')[0] - (3 * 3 + 0.5)) < 1e-9, out.sum.map(c => c.name));
  check('batch: a file that cannot be read is noted, the others go on', out.errors.length === 1 && /broken\.bin/.test(out.errors[0]) && col('Note') && col('Note')[3] !== '' && isNaN(slope[3]), [out.errors, col('Note')]);
  check('batch: a folder per file, with the copies', out.folders.includes('Batch: Calib') && ['line_a', 'line_b', 'line_c'].every(n => out.folders.includes(n)) && out.windows.includes('book:line_a'), out.folders);
  check('batch: copies keep their fits (that update themselves)', out.fits === 4, out.fits);
  const copy = await ev(() => {
    const b = BP.app.project.windows.find(w => w.name === 'line_b'), s = b.sheets[0];
    const fit = BP.app.project.fits.find(r => r.src.y.book === b.id);
    const g = BP.app.project.windows.find(w => w.id === fit.out.plot.graph);
    const fn = [].concat(...g.layers.map(L => L.plots)).find(p => p.id === fit.out.plot.plot).data.fn;
    return { c: s.columns[2].data.slice(0, 3), fitted: s.columns.find(c => /^Fitted/.test(c.longName)).data.slice(0, 2), fn, graphFolder: g.folder === b.folder };
  });
  check('batch: formulas are computed on the new data', copy.c.join() === '40,30,20', copy.c);
  check('batch: fitted values and the fit curve follow the new data', Math.abs(copy.fitted[0] - 4) < 1e-9 && Math.abs(copy.fitted[1] - 3) < 1e-9 && /-1\.0000/.test(copy.fn) && copy.graphFolder, copy);
  check('batch: the template itself is unchanged', await ev(() => BP.app.project.windows.find(w => w.name === 'Calib').sheets[0].columns[1].data[1] === 2.9));
  check('batch: one undo step', await ev(() => /^Batch processing/.test(BP.app.undoStack[BP.app.undoStack.length - 1].label)));
  check('batch: reported in the results', await ev(() => { const l = BP.app.project.log; return l[l.length - 1].title === 'Batch processing'; }));

  // without copies: only the summary
  const lean = await ev(async ([tpl, files]) => {
    const n0 = BP.app.project.windows.length, f0 = BP.app.project.fits.length, d0 = BP.app.project.folders.length;
    const r = await BP.batch.runInApp(BP.app, tpl, files.slice(0, 2).map(f => ({ name: f.name, bytes: new Uint8Array(f.bytes) })), { keep: false });
    return { added: BP.app.project.windows.length - n0, fits: BP.app.project.fits.length - f0, folders: BP.app.project.folders.length - d0, rows: r.summary.sheets[0].columns[0].data.length };
  }, [tpl, files]);
  check('batch without copies: only the summary is added', lean.added === 1 && lean.fits === 0 && lean.folders === 0 && lean.rows === 2, lean);
  const svgs = await ev(([tpl, files]) => { const p = JSON.parse(JSON.stringify({ format: 'blueplot-project', version: 1, folders: [{ id: 'root', name: 'P', parent: null }], windows: [], fits: [], log: [] })); const r = BP.batch.run(p, tpl, files.slice(0, 2).map(f => ({ name: f.name, bytes: new Uint8Array(f.bytes) })), { svg: true, keep: false }); return r.svgs.map(s => [s.name, s.data.length]); }, [tpl, files]);
  check('batch: graphs as SVG files', svgs.length === 2 && svgs.every(s => /\.svg$/.test(s[0]) && s[1] > 500), svgs);

  // a template file: opens as a fresh copy; new data → the fit follows
  const fresh = await ev(tpl => {
    const bytes = new TextEncoder().encode(JSON.stringify(tpl));
    const isT = BP.batch.isTemplate('x.bpt', bytes) && BP.batch.isTemplate('x.json', bytes);
    const c = BP.batch.openTemplate(BP.app, 'calib.bpt', bytes);
    const fit = BP.app.project.fits.find(r => r.src.y.book === c.book.id);
    const before = fit.last.params[1].value;
    BP.app.commit('new data', () => { const s = c.sheet; s.columns[0].data = [0, 1, 2, 3]; s.columns[1].data = [10, 8, 6, 4]; });
    return { isT, name: c.book.name, before, after: BP.app.project.fits.find(r => r.src.y.book === c.book.id).last.params[1].value, folder: BP.app.project.folders.some(f => f.id === c.book.folder && f.name === tpl.name), open: !!(c.book.geom && c.book.geom.open) };
  }, tpl);
  check('template file: recognised', fresh.isT);
  check('template file: a fresh copy in its own folder, shown', fresh.folder && fresh.open && fresh.name !== 'Calib', fresh);
  check('template file: its fit follows new data', Math.abs(fresh.before - setup.last.params[1].value) < 1e-9 && Math.abs(fresh.after + 2) < 1e-9, fresh);
  const bad = await ev(() => { try { BP.batch.parseTemplate(new TextEncoder().encode('{"format":"blueplot-template"}')); return 'no error'; } catch (e) { return e.message; } });
  check('template file: a damaged one says so', /not a BlueMolPlot analysis template/.test(bad), bad);

  // the dialogs open from the menus
  await ev(() => BP.app.showWindow(BP.app.project.windows.find(w => w.name === 'Calib').id));
  await ev(() => BP.app.run('batch'));
  await page.waitForTimeout(250);
  check('batch dialog opens with the template described', await ev(() => document.getElementById('dlg').open && /Template: Calib/.test(document.getElementById('dlg').textContent)));
  await page.click('#dlg .dlg-foot .btn.primary');
  await page.waitForTimeout(150);
  check('batch dialog asks for files', await ev(() => document.getElementById('dlg').open && /Choose the data files/.test(document.getElementById('dlg').textContent)));
  await ev(() => document.getElementById('dlg').close());
  await ev(() => BP.app.run('saveTemplate'));
  await page.waitForTimeout(250);
  check('save-as-template dialog lists the input columns', await ev(() => document.getElementById('dlg').open && document.querySelectorAll('#dlg input[type=checkbox]:checked').length === 2));
  await ev(() => document.getElementById('dlg').close());

  check('no page errors', errors.length === 0, errors);
  await browser.close();
  for (const f of fails) console.log('  FAIL ' + f);
  console.log((failed ? '✗ ' : '✓ ') + 'browser (batch processing and templates): ' + passed + ' passed' + (failed ? ', ' + failed + ' failed' : ''));
  process.exitCode = failed ? 1 : 0;
})().catch(e => { console.error(e); process.exitCode = 1; });
