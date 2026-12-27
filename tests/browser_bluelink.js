/* A Blue link from BlueMolecule opened in the page (headless Chromium), as the desktop app opens it when BlueMolecule
 * sends a plot: through File → Open, it becomes a workbook and its graph, in front.
 * node tests/browser_bluelink.js   (PAGE=file:///…/dist/BlueMolPlot.html for the built file) */
const { chromium } = require('playwright');
const path = require('path');

const PAGE = process.env.PAGE || 'file://' + path.resolve(__dirname, '..', 'src', 'index.html');
let passed = 0, failed = 0;
const fails = [];
const check = (name, ok, detail) => { if (ok) passed++; else { failed++; fails.push(name + (detail !== undefined ? ' — ' + JSON.stringify(detail).slice(0, 300) : '')); } };

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.addInitScript(() => { try { localStorage.clear(); } catch (e) {} });
  await page.goto(PAGE);
  await page.waitForFunction(() => window.BP && BP.app && BP.app.project && window.BlueLink);
  const r = await page.evaluate(async () => {
    const link = BlueLink.make({ app: 'BlueMolecule', version: '2.8.0' }, 'bluemolplot', 'IR spectrum of water.log', [
      BlueLink.table('IR spectrum', [{ name: 'Wavenumber', units: 'cm⁻¹', role: 'X', values: [4000, 3000, 2000, 1000] }, { name: 'Absorbance', values: [0, 1, 0.2, 0.5] },
        { name: 'Wavenumber', units: 'cm⁻¹', role: 'X', values: [3756, 1595] }, { name: 'Sticks', units: 'km/mol', values: [56, 71] }],
      { title: 'IR spectrum of water.log', series: [{ x: 0, y: 1, type: 'line', name: 'Absorbance' }, { x: 2, y: 3, type: 'stem', name: 'Sticks' }], x: { title: 'Wavenumber (cm⁻¹)', reverse: true }, y: { title: 'Absorbance' } })]);
    BP.app.dirty = false;
    await BP.app.openFiles([new File([BlueLink.stringify(link)], 'IR_spectrum_of_water.log.bplotlink')]);
    await new Promise(res => setTimeout(res, 300));
    const ws = BP.app.project.windows;
    const book = ws.find(w => w.kind === 'book'), graph = ws.find(w => w.kind === 'graph');
    return { kinds: ws.map(w => w.kind), book: book && { name: book.name, title: book.title, comments: book.comments, cols: book.sheets[0].columns.map(c => [c.longName, c.units, c.role]) },
      graph: graph && { plots: graph.layers[0].plots.map(p => p.type), rev: graph.layers[0].axes.x.reverse, xt: graph.layers[0].axes.x.title },
      svg: document.querySelectorAll('.mdiwin svg').length, status: (document.getElementById('status') || {}).textContent || '' };
  });
  check('the link opens as a workbook and a graph', r.kinds.filter(k => k === 'book').length === 1 && r.kinds.filter(k => k === 'graph').length === 1, r.kinds);
  check('the workbook keeps the columns, units and roles', r.book && r.book.cols.length === 4 && r.book.cols[0][1] === 'cm⁻¹' && r.book.cols[2][2] === 'X' && /Sent from BlueMolecule 2\.8\.0/.test(r.book.comments), r.book);
  check('the graph keeps the line, the sticks and the reversed axis', r.graph && r.graph.plots.join() === 'line,stem' && r.graph.rev === true && r.graph.xt === 'Wavenumber (cm⁻¹)', r.graph);
  check('the graph is drawn in the workspace', r.svg >= 1, r.svg);
  check('no page errors', !errors.length, errors);
  await browser.close();
  for (const f of fails) console.log('  FAIL ' + f);
  console.log((failed ? '✗ ' : '✓ ') + 'Blue link in the page: ' + passed + ' passed' + (failed ? ', ' + failed + ' failed' : ''));
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
