/* Edge cases, in Chromium: every plot type and every analysis on awkward data (empty, one value, constant, text mixed
 * with numbers, huge and tiny numbers, negatives on log axes), long undo/redo runs, save and reopen, files that are
 * not what their name says, and a workspace squeezed into a small window. Errors may be refused with a message, but
 * nothing may throw.   node tests/browser_edge.js   (PAGE=file:///…/dist/BlueMolPlot.html for the built file) */
const { chromium } = require('playwright');
const path = require('path');
const PAGE = process.env.PAGE || 'file://' + path.join(__dirname, '..', 'src', 'index.html');
let passed = 0, failed = 0;
const fails = [];
const check = (name, ok, detail) => { if (process.env.VERBOSE) console.log(name + (ok ? '' : ' FAIL')); if (ok) passed++; else { failed++; fails.push(name + (detail !== undefined ? ' — ' + JSON.stringify(detail).slice(0, 400) : '')); } };

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1400, height: 880 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message + ' ' + (e.stack || '').split('\n').slice(1, 3).join(' ')));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.addInitScript(() => { window.showSaveFilePicker = undefined; window.showOpenFilePicker = undefined; try { localStorage.clear(); } catch (e) { /* ignore */ } });
  await page.goto(PAGE);
  await page.waitForFunction(() => window.BP && BP.app && BP.app.project);
  const ev = (fn, a) => page.evaluate(fn, a);
  const clearToast = () => ev(() => document.getElementById('toast').classList.add('hidden'));
  const toast = () => ev(() => { const t = document.getElementById('toast'); return t.classList.contains('hidden') ? '' : t.className + ': ' + t.textContent; });
  const newErrors = (from) => errors.slice(from);

  // a worksheet of awkward columns
  await ev(() => {
    BP.app.dirty = false;
    BP.app.setProject(BP.data.newProject('Edge'), null);
    BP.app.commit('edge', () => {
      const D = BP.data, s = D.newSheet('Sheet1', 0);
      const add = (name, role, data, type) => D.addColumn(s, { name, role, data, type: type || 'num' });
      add('X', 'X', [1, 2, 3, 4, 5, 6]);
      add('Empty', 'Y', [NaN, NaN, NaN, NaN, NaN, NaN]);
      add('One', 'Y', [5]);
      add('Same', 'Y', [2, 2, 2, 2, 2, 2]);
      add('Mixed', 'Y', ['a', 1, 'b', 3, NaN, 4]);
      add('Huge', 'Y', [1e300, -1e300, 1e-300, 0, 5, 7]);
      add('Neg', 'Y', [-1, -2, -3, -4, -5, -6]);
      add('Words', 'label', ['p', 'q', 'r', 's', 't', 'u'], 'text');
      add('Z', 'Z', [1, 2, 3, 4, 5, 6]);
      D.newBook(BP.app.project, { name: 'Edge', sheets: [s] });
      const e = D.newSheet('Sheet1', 0);
      D.newBook(BP.app.project, { name: 'Blank', sheets: [e] });
      D.newMatrix(BP.app.project, { name: 'MOne', nx: 1, ny: 1, z: [3] });
      D.newMatrix(BP.app.project, { name: 'MNaN', nx: 3, ny: 2, z: [NaN, NaN, NaN, NaN, NaN, NaN] });
    });
  });
  const book = await ev(() => { const b = BP.app.project.windows.find(w => w.name === 'Edge'); return { id: b.id, sheet: b.sheets[0].id, cols: b.sheets[0].columns.map(c => c.id) }; });

  // ---- every plot type from every pair (X, one awkward column) and from the whole sheet
  const types = await ev(() => Object.keys(BP.plottypes.TYPES).filter(t => !BP.plottypes.TYPES[t].needs.includes('fn')));
  const bad = [];
  for (const t of types) {
    for (const cols of [[0, 1], [0, 2], [0, 3], [0, 4], [0, 5], [0, 6], null]) {
      const e0 = errors.length;
      const r = await ev(([t, sel]) => {
        try {
          let g = null;
          BP.app.commit('plot', () => { g = BP.make.plotColumns(BP.app.project, sel, t); });
          if (g) { BP.app.showWindow(g.id); BP.app.commit('remove', () => { BP.app.project.windows = BP.app.project.windows.filter(x => x.id !== g.id); }); }
          return '';
        } catch (e) { return e instanceof TypeError || e instanceof RangeError || e instanceof ReferenceError ? 'THROW ' + e.message + ' ' + (e.stack || '').split('\n')[1] : ''; }
      }, [t, { book: book.id, sheet: book.sheet, cols: cols ? cols.map(i => book.cols[i]) : null }]);
      await page.waitForTimeout(30);
      if (r || errors.length > e0) bad.push(t + ' ' + JSON.stringify(cols) + ': ' + (r || newErrors(e0).join(' | ')));
    }
  }
  check('every plot type on awkward data draws or refuses cleanly', bad.length === 0, bad.slice(0, 6));
  await ev(() => BP.app.commit('remove graphs', () => { BP.app.project.windows = BP.app.project.windows.filter(x => x.kind !== 'graph'); }));

  // ---- axes that cannot be drawn as asked: log of negatives, empty range, reversed, huge
  const axisBad = await ev(() => {
    const out = [], P = BP.app.project, b = P.windows.find(w => w.name === 'Edge');
    const ref = i => ({ book: b.id, sheet: b.sheets[0].id, col: b.sheets[0].columns[i].id });
    const cases = [{ scale: 'log10' }, { scale: 'ln', auto: false, min: -5, max: -1 }, { auto: false, min: 3, max: 3 }, { reverse: true }, { auto: false, min: -1e308, max: 1e308 }, { scale: 'reciprocal', auto: false, min: -1, max: 1 }, { scale: 'probit' }, { step: 1e-12, auto: false, min: 0, max: 1 }];
    for (const c of cases) {
      try {
        let g;
        BP.app.commit('axes', () => { g = BP.graph.newGraph(P, {}); g.layers[0].plots.push(BP.graph.newPlot('linesymbol', { x: ref(0), y: ref(6) })); Object.assign(g.layers[0].axes.y, c); Object.assign(g.layers[0].axes.x, c); });
        BP.app.showWindow(g.id);
        const svg = BP.graph.toSVG ? BP.graph.toSVG(P, g) : '';
        if (BP.graph.toSVG && !/<svg/.test(svg)) out.push(JSON.stringify(c) + ': no svg');
        BP.app.commit('remove', () => { P.windows = P.windows.filter(x => x.id !== g.id); });
      } catch (e) { out.push(JSON.stringify(c) + ': ' + e.message); }
    }
    return out;
  });
  check('axes with impossible settings still draw', axisBad.length === 0, axisBad);

  // ---- every analysis with the awkward sheet selected (and with an empty sheet): refusals must be messages
  const actions = await ev(() => Object.keys(BP.analysis.ACTIONS));
  const refusals = [], crashes = [];
  for (const sel of [[0, 1], [0, 2], [0, 4], [0, 5], null, 'blank']) {
    for (const name of actions) {
      const e0 = errors.length;
      await clearToast();
      await ev(([b, sel]) => {
        const w = sel === 'blank' ? BP.app.project.windows.find(x => x.name === 'Blank') : BP.app.project.windows.find(x => x.id === b.id);
        BP.app.showWindow(w.id);
        const v = BP.app.activeView();
        if (sel === 'blank') v.selectAll && v.selectAll(); else if (sel) v.selectColumns(sel.map(i => b.cols[i])); else v.selectAll();
      }, [book, sel]);
      await ev(n => { try { BP.app.run(n); } catch (e) { console.error('run ' + n + ': ' + e.message); } }, name);
      await page.waitForTimeout(80);
      if (await ev(() => document.getElementById('dlg').open)) {
        await page.click('#dlg .dlg-foot .btn.primary').catch(() => {});
        await page.waitForTimeout(150);
        if (await ev(() => document.getElementById('dlg').open)) await ev(() => document.getElementById('dlg').close());
      }
      await page.waitForTimeout(60);
      if (errors.length > e0) crashes.push(name + ' ' + JSON.stringify(sel) + ': ' + newErrors(e0).join(' | '));
      const t = await toast();
      if (/error/.test(t)) refusals.push(name);
    }
  }
  check('no analysis throws on awkward or empty data', crashes.length === 0, crashes.slice(0, 8));
  check('awkward data are refused with messages', refusals.length > 0, refusals.length);

  // ---- a long run of edits, then undo all and redo all
  const undoOk = await ev(async () => {
    const P = () => JSON.stringify(BP.app.project.windows.map(w => [w.name, w.kind, w.sheets ? w.sheets.map(s => s.columns.map(c => [c.name, c.data.length, c.data.slice(0, 3)])) : w.layers ? w.layers.map(l => l.plots.length) : 0]));
    const start = P();
    const b = BP.app.project.windows.find(w => w.name === 'Edge');
    const steps = [];
    for (let k = 0; k < 25; k++) {
      const op = k % 5;
      if (op === 0) BP.app.commit('cell', () => { b.sheets[0].columns[3].data[k % 6] = k; });
      else if (op === 1) BP.app.commit('col', () => { BP.data.addColumn(b.sheets[0], { role: 'Y', data: [k, k + 1] }); });
      else if (op === 2) BP.app.commit('graph', () => { const g = BP.graph.newGraph(BP.app.project, {}); g.layers[0].plots.push(BP.graph.newPlot('line', { x: { book: b.id, sheet: b.sheets[0].id, col: b.sheets[0].columns[0].id }, y: { book: b.id, sheet: b.sheets[0].id, col: b.sheets[0].columns[3].id } })); });
      else if (op === 3) BP.app.commit('rename', () => { b.title = 'T' + k; });
      else BP.app.commit('note', () => { BP.data.newNote(BP.app.project, { text: 'n' + k }); });
      steps.push(P());
    }
    const end = P();
    for (let k = 0; k < 25; k++) BP.app.undo();
    const back = P();
    for (let k = 0; k < 25; k++) BP.app.redo();
    const again = P();
    return { undo: back === start, redo: again === end };
  });
  check('25 edits undo back to the start', undoOk.undo);
  check('… and redo to the end', undoOk.redo);

  // ---- save and reopen: the same project
  const roundTrip = await ev(() => {
    const P = BP.app.project, bytes = BP.data.serialize(P);
    if (!bytes) return 'no serializer';
    const q = BP.data.parseProject(new TextEncoder().encode(bytes));
    const strip = p => JSON.stringify(p.windows.map(w => { const c = Object.assign({}, w); delete c.geom; return c; }), (k, v) => (typeof v === 'number' && !isFinite(v) ? String(v) : v));
    return strip(P) === strip(q) ? '' : 'differs';
  });
  check('save and reopen keep the project', roundTrip === '', roundTrip);

  // ---- files that are not what their names say
  const e0 = errors.length;
  for (const [name, bytes] of [['data.csv', [0, 1, 2, 255, 254, 0, 0, 7]], ['book.xlsx', [80, 75, 3, 4, 1, 2, 3]], ['empty.csv', []], ['project.bplot', [31, 139, 8, 0, 1, 2]], ['plot.qti', [81, 116, 105]], ['x.xvg', [64, 32, 116, 105]], ['ragged.csv', Array.from('a,b\n1\n2,3,4\n\n5,x\n', c => c.charCodeAt(0))]]) {
    await clearToast();
    await ev(async ([n, b]) => { BP.app.dirty = false; await BP.app.openFiles([new File([new Uint8Array(b)], n)]); }, [name, bytes]);
    await page.waitForTimeout(150);
  }
  check('odd files are refused or read without errors', errors.length === e0, newErrors(e0));
  check('the project survives odd files', await ev(() => BP.app.project.windows.some(w => w.name === 'Edge')));

  // ---- dialogs on data they can only partly use, and damaged files (fixes from the December 2026 bug hunt)
  async function runDialog(action, colName, fill) {
    await clearToast();
    await ev(n => { const b = BP.app.project.windows.find(w => w.name === 'Edge'); b.activeSheet = 0; BP.app.showWindow(b.id); const v = BP.app.activeView(); v.selectColumns([v.sheet().columns.find(c => c.name === n).id]); }, colName);
    await ev(n => { BP.app.run(n); }, action);
    await page.waitForTimeout(150);
    if (fill) await fill();
    if (await ev(() => document.getElementById('dlg').open)) { await page.click('#dlg .dlg-foot .btn.primary'); await page.waitForTimeout(250); }
    if (await ev(() => document.getElementById('dlg').open)) { const m = await ev(() => (document.querySelector('#dlg .dlg-err:not(.hidden)') || {}).textContent || 'still open'); await ev(() => document.getElementById('dlg').close()); return 'dialog: ' + m; }
    return '';
  }
  const lastLog = () => ev(() => JSON.stringify(BP.app.project.log[BP.app.project.log.length - 1] || null));
  {
    const e1 = errors.length;
    const r1 = await runDialog('distFit', 'Neg');   // no lognormal, Weibull or gamma fit is possible
    const l1 = await lastLog();
    check('distribution fits of negative values: each impossible fit says why', !r1 && /Normal/.test(l1) && /zero or below cannot come from the Lognormal/.test(l1) && /Gamma/.test(l1) && errors.length === e1, [r1, l1.slice(0, 300)]);
    const r2 = await runDialog('frequency', 'X', async () => {
      await page.fill('#dlg .ff:has(label:text("From")) input', '2');
      await page.fill('#dlg .ff:has(label:text("To")) input', '4');
    });
    const l2 = await lastLog();
    check('frequency counts note the values outside their range', !r2 && /1 value below 2/.test(l2) && /2 values above 4/.test(l2) && errors.length === e1, [r2, l2.slice(0, 300)]);
    // a damaged xlsx (a flipped byte) and a gzip project cut short are refused with a message
    const okX = await ev(() => { const z = BP.zip.writeZip([{ name: 'a.txt', data: 'abcdefgh', store: true }]); z[35] ^= 1; try { BP.zip.readZip(z).get('a.txt'); return 'read'; } catch (e) { return e.message; } });
    check('a damaged archive is refused', /checksum/.test(okX), okX);
    const gz = await ev(() => Array.from(BP.zip.gzip(new TextEncoder().encode(BP.data.serialize(BP.app.project)))));
    await clearToast();
    await ev(async b => { BP.app.dirty = false; await BP.app.openFiles([new File([new Uint8Array(b.slice(0, b.length - 6))], 'cut.bplot')]); }, gz);
    await page.waitForTimeout(200);
    check('a project file cut short is refused with a message', /error/.test(await toast()) && errors.length === e1 && await ev(() => BP.app.project.windows.some(w => w.name === 'Edge')), [await toast(), newErrors(e1)]);
  }

  // ---- a small window: the workspace keeps every title bar reachable
  await page.setViewportSize({ width: 760, height: 520 });
  await page.waitForTimeout(300);
  const reach = await ev(() => [...document.querySelectorAll('.mdiwin:not(.min)')].every(f => { const r = f.querySelector('.mdi-title').getBoundingClientRect(), v = document.getElementById('view').getBoundingClientRect(); return r.top >= v.top - 1 && r.left < v.right - 20 && r.right > v.left + 20; }));
  check('title bars stay reachable in a small window', reach);
  await page.setViewportSize({ width: 1400, height: 880 });

  check('no page errors', errors.length === 0, errors.slice(0, 6));
  await browser.close();
  for (const f of fails) console.log('  FAIL ' + f);
  console.log((failed ? '✗ ' : '✓ ') + 'browser (edge cases): ' + passed + ' passed' + (failed ? ', ' + failed + ' failed' : ''));
  process.exitCode = failed ? 1 : 0;
})().catch(e => { console.error(e); process.exitCode = 1; });
