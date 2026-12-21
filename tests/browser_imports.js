/* Opening QtiPlot and Origin projects in the page (headless Chromium): the files go through File → Open as they would
 * from the user's disk, open as whole projects in the windowed workspace, and leave a report in the results log.
 * node tests/browser_imports.js   (PAGE=file:///…/dist/BlueMolPlot.html for the built file) */
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs');

const PAGE = process.env.PAGE || 'file://' + path.resolve(__dirname, '..', 'src', 'index.html');
const FIX = n => fs.readFileSync(path.join(__dirname, 'fixtures', n)).toString('base64');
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
  await page.waitForFunction(() => window.BP && BP.app && BP.app.project);
  const ev = (fn, arg) => page.evaluate(fn, arg);
  const open = (name, b64) => ev(async ([n, b]) => {
    BP.app.dirty = false;
    const bin = atob(b), u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    await BP.app.openFiles([new File([u8], n)]);
  }, [name, b64]);
  const windows = () => ev(() => BP.app.project.windows.map(w => ({ name: w.name, kind: w.kind, open: !!(w.geom && w.geom.open), folder: (BP.app.project.folders.find(f => f.id === w.folder) || {}).name })));
  const lastLog = () => ev(() => { const l = BP.app.project.log || []; const e = l[l.length - 1]; return e ? e.title + ' | ' + e.blocks.map(b => b.text || (b.rows || []).map(r => r.join(': ')).join('; ')).join(' | ') : ''; });

  // QtiPlot
  await open('kinetics.qti', FIX('qtiplot_098_sample.qti'));
  await page.waitForTimeout(400);
  let ws = await windows();
  check('QtiPlot: the project opens', ws.some(w => w.name === 'Kinetics' && w.kind === 'book') && ws.some(w => w.kind === 'graph'), ws);
  check('QtiPlot: windows in the workspace', (await page.locator('.mdiwin').count()) >= 2);
  check('QtiPlot: report in the results log', /Opened kinetics\.qti \(QtiPlot\)/.test(await lastLog()), await lastLog());
  check('QtiPlot: the project is unsaved (it is not a .bplot yet)', await ev(() => BP.app.dirty === true));

  // Origin .opj
  await open('calibration.opj', FIX('origin_sample.opj'));
  await page.waitForTimeout(400);
  ws = await windows();
  check('Origin: workbook, matrix, note, graph', ['book', 'matrix', 'note', 'graph'].every(k => ws.some(w => w.kind === k)), ws);
  check('Origin: folders', await ev(() => BP.app.project.folders.map(f => f.name).join() === 'Project,Raw data,Figures'), await ev(() => BP.app.project.folders.map(f => f.name)));
  check('Origin: the active folder\'s windows are open', ws.find(w => w.name === 'Data').open && !ws.find(w => w.name === 'Graph1').open, ws);
  check('Origin: workbook window shows the sheet', await page.locator('.mdiwin .grid').count() >= 1);
  check('Origin: report', /Opened calibration\.opj \(Origin\)/.test(await lastLog()) && /Origin 2015/.test(await lastLog()), await lastLog());
  // the graph opens from the explorer and draws
  await ev(() => BP.app.showWindow(BP.app.project.windows.find(w => w.name === 'Graph1').id));
  await page.waitForTimeout(500);
  check('Origin: graph window', await page.locator('.mdiwin.active .gcanvas').count() === 1);
  const drawn = await page.evaluate(() => { const c = document.querySelector('.mdiwin.active .gcanvas canvas, .mdiwin.active canvas'); if (!c) return 0; const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 16) if (d[i] < 200 || d[i + 1] < 200 || d[i + 2] < 200) n++; return n; });
  check('Origin: the graph is drawn', drawn > 200, drawn);
  // the imported worksheet is a normal one: edit a cell, undo
  const before = await ev(() => BP.app.project.windows.find(w => w.name === 'Data').sheets[0].columns[1].data[0]);
  await ev(() => { const b = BP.app.project.windows.find(w => w.name === 'Data'); BP.app.commit('edit', () => { b.sheets[0].columns[1].data[0] = 42; }); });
  await ev(() => BP.app.undo());
  check('Origin: edits and undo work on imported data', (await ev(() => BP.app.project.windows.find(w => w.name === 'Data').sheets[0].columns[1].data[0])) === before);

  // Origin .opju
  await open('spectra.opju', FIX('origin_sample.opju'));
  await page.waitForTimeout(400);
  ws = await windows();
  check('Origin .opju: workbooks with data', ws.some(w => w.name === 'Book1' && w.open) && ws.some(w => w.kind === 'matrix'), ws);
  check('Origin .opju: data', await ev(() => BP.app.project.windows.find(w => w.name === 'Book1').sheets[0].columns[3].data.join() === 'Ana,Bruno,Ana,Ana'));
  check('Origin .opju: the report says what is not read', /graphs of this \.opju file could not be read/.test(await lastLog()), await lastLog());
  await open('graph.opju', FIX('origin_graph.opju'));
  await page.waitForTimeout(400);
  ws = await windows();
  check('Origin .opju: the graph opens', ws.some(w => w.name === 'Graph1' && w.kind === 'graph' && w.open), ws);
  check('Origin .opju: the graph is drawn with its curves', await page.locator('.mdiwin.active .gcanvas').count() === 1 && (await ev(() => BP.app.project.windows.find(w => w.name === 'Graph1' && w.kind === 'graph').layers[0].plots.map(p => p.name).join())) === 'first run,second run');
  check('Origin .opju: the report says the graphs were read', /reads the workbooks, matrices, graphs/.test(await lastLog()), await lastLog());
  check('Origin .opju: folders and notes', await ev(() => BP.app.project.folders.some(f => f.name === 'Data') && BP.app.project.windows.some(w => w.kind === 'note' && w.name === 'ReadMe')));

  // graphs that come with files: QtiPlot 1.x (XML), Excel charts, a GROMACS .xvg
  await open('rmsd127.qti', FIX('qtiplot_127_sample.qti'));
  await page.waitForTimeout(300);
  ws = await windows();
  check('QtiPlot 1.x (XML): tables, statistics and the graph open', ws.some(w => w.name === 'data' && w.kind === 'book') && ws.some(w => w.name === 'data-ColStats') && ws.some(w => w.name === 'rmsd_plot' && w.kind === 'graph'), ws);
  check('QtiPlot 1.x (XML): the graph is drawn', await page.locator('.mdiwin.active .gcanvas').count() === 1);
  const graphsBefore = (await windows()).filter(w => w.kind === 'graph').length;
  await open('charts.xlsx', FIX('charts.xlsx'));
  await page.waitForTimeout(400);
  ws = await windows();
  check('Excel charts become graphs', ws.filter(w => w.kind === 'graph').length === graphsBefore + 4 && ws.some(w => w.name === 'Signals over time'), ws.map(w => w.name));
  check('… shown in front of their data', await page.locator('.mdiwin.active .gcanvas').count() === 1);
  await open('rmsd.xvg', btoa('@ title "RMSD"\n@ xaxis label "Time (ns)"\n@ yaxis label "RMSD (nm)"\n@ s0 legend "Backbone"\n0 0.1\n1 0.2\n2 0.15\n'));
  await page.waitForTimeout(300);
  check('a .xvg file opens with its graph', (await windows()).filter(w => w.kind === 'graph').length === graphsBefore + 5);

  // old Excel, MATLAB, netCDF, HDF5 and SQLite files: worksheets and matrices
  const kinds = async () => (await windows()).reduce((o, w) => { o[w.kind] = (o[w.kind] || 0) + 1; return o; }, {});
  for (const [file, what] of [['sample.xls', 'Excel 97–2003'], ['v7.mat', 'MATLAB'], ['classic.nc', 'netCDF'], ['sample.h5', 'HDF5'], ['sample.sqlite', 'SQLite']]) {
    const k0 = await kinds();
    await open(file, FIX('imports/' + file));
    await page.waitForTimeout(250);
    const k1 = await kinds();
    check(what + ': the file opens as a workbook', (k1.book || 0) === (k0.book || 0) + 1, [k0, k1]);
    if (/mat|nc|h5/.test(file)) check(what + ': arrays become matrices', (k1.matrix || 0) > (k0.matrix || 0), [k0, k1]);
  }
  check('netCDF: the workbook names the file and its variables', await ev(() => BP.app.project.windows.some(w => w.kind === 'book' && /classic\.nc \(netCDF/.test(w.comments) && /temp/.test(w.comments))));
  check('netCDF: a coordinate variable is the X column', await ev(() => { const b = BP.app.project.windows.find(w => w.kind === 'book' && /classic\.nc/.test(w.comments)); const sh = b.sheets.find(s => s.name === 'time'); return sh && sh.columns[0].role === 'X' && sh.columns[1].longName === 'temp' && isNaN(sh.columns[1].data[2]); }));
  check('netCDF: the matrix spans its coordinates', await ev(() => { const m = BP.app.project.windows.find(w => w.kind === 'matrix' && /^grid/.test(w.name) && w.x1 === 10); return !!m && m.y0 === -30 && m.y1 === 30 && m.z[6] === 11 && m.xName === 'lon'; }));
  await ev(() => BP.app.showWindow(BP.app.project.windows.find(w => w.kind === 'matrix' && w.name === 'grid').id));
  await page.waitForTimeout(200);
  check('a matrix from a file shows in its window', await page.locator('.mdiwin.active').count() === 1);

  // a damaged file: an error, and the current project stays
  const count = (await windows()).length;
  await open('broken.opj', Buffer.from('CPYA 4.2673 552#\n\x01\x02\x03').toString('base64'));
  await page.waitForTimeout(300);
  check('a broken Origin file leaves the project as it was', (await windows()).length === count);
  check('a broken Origin file says so', await ev(() => { const t = document.getElementById('toast'); return t.classList.contains('error') && /broken\.opj/.test(t.textContent); }), await ev(() => document.getElementById('toast').textContent));
  check('… also in the results log', /Could not open broken\.opj \(Origin\)/.test(await lastLog()), await lastLog());

  check('no page errors', errors.length === 0, errors);
  await browser.close();
  for (const f of fails) console.log('  FAIL ' + f);
  console.log((failed ? '✗ ' : '✓ ') + 'browser imports: ' + passed + ' passed' + (failed ? ', ' + failed + ' failed' : ''));
  process.exitCode = failed ? 1 : 0;
})().catch(e => { console.error(e); process.exitCode = 1; });
