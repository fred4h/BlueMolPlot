/* Pictures in Chromium: images opened as matrices (PNG kept at 16 bits, JPEG decoded by the browser, its colours kept),
 * image operations with undo, line profiles, particle counting, colour channels, 3D bars, and the digitizer reading a
 * curve off a picture of a graph.   node tests/browser_images.js   (PAGE=file:///…/dist/BlueMolPlot.html for the build) */
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs');
const PAGE = process.env.PAGE || 'file://' + path.join(__dirname, '..', 'src', 'index.html');
const FIX = n => fs.readFileSync(path.join(__dirname, 'fixtures', 'images', n)).toString('base64');
let passed = 0, failed = 0;
const fails = [];
const check = (name, ok, detail) => { if (ok) passed++; else { failed++; fails.push(name + (detail !== undefined ? ' — ' + JSON.stringify(detail).slice(0, 400) : '')); } };

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1500, height: 940 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message + ' ' + (e.stack || '').split('\n').slice(1, 3).join(' ')));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.addInitScript(() => { try { localStorage.clear(); } catch (e) { /* ignore */ } });
  await page.goto(PAGE);
  await page.waitForFunction(() => window.BP && BP.app && BP.app.project);
  const ev = (fn, a) => page.evaluate(fn, a);
  const open = (name, b64) => ev(async ([n, b]) => { BP.app.dirty = false; const bin = atob(b), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i); await BP.app.openFiles([new File([u8], n)]); }, [name, b64]);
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
      if (await ev(() => document.getElementById('dlg').open)) { const msg = await ev(() => (document.querySelector('#dlg .dlg-err:not(.hidden)') || {}).textContent || 'still open'); await ev(() => document.getElementById('dlg').close()); return 'dialog: ' + msg; }
    }
    await page.waitForTimeout(100);
    const t = await toast();
    if (errors.length > before) return 'page error: ' + errors.slice(before).join(' | ');
    return /error/.test(t) ? t : '';
  }
  const showMatrix = name => ev(n => BP.app.showWindow(BP.app.project.windows.find(w => w.name === n).id), name);

  // ---- opening pictures
  await open('gray16.png', FIX('gray16.png'));
  await page.waitForTimeout(300);
  const g16 = await ev(() => { const m = BP.app.project.windows.find(w => w.name === 'gray16'); return m && { kind: m.kind, nx: m.nx, ny: m.ny, top: m.z[(m.ny - 1) * m.nx + 3], picture: !!m.picture, books: BP.app.project.windows.filter(w => w.kind === 'book').length }; });
  check('png: a 16-bit picture opens as a matrix, values kept, no empty workbook', g16 && g16.kind === 'matrix' && g16.nx === 37 && g16.ny === 23 && g16.top === 3000 && !g16.picture && g16.books === 0, g16);
  await open('halves.jpg', FIX('halves.jpg'));
  await page.waitForTimeout(500);
  const jp = await ev(() => { const m = BP.app.project.windows.find(w => w.name === 'halves'); return m && { nx: m.nx, picture: !!m.picture, left: m.z[5 * m.nx + 3], right: m.z[5 * m.nx + 33] }; });
  check('jpeg: decoded by the browser, intensity values, colours kept', jp && jp.nx === 37 && jp.picture && Math.abs(jp.left - (0.299 * 220 + 0.587 * 30 + 0.114 * 30)) < 12 && Math.abs(jp.right - (0.299 * 30 + 0.587 * 30 + 0.114 * 220)) < 12, jp);
  const hm = await ev(() => { const m = BP.app.project.windows.find(w => w.name === 'halves'); const g = BP.make.plotMatrix(BP.app.project, m, 'heatmap'); const info = BP.graph.render(BP.app.project, g, BP.draw.svgPainter(400, 300), {}); return { cb: !!info.layers[0].colorbar, err: info.layers[0].plots[0].error || null }; });
  check('jpeg: the heat map shows its own colours, without a colour bar', !hm.cb && !hm.err, hm);
  await showMatrix('halves');
  let r = await act('splitChannels');
  const ch = await ev(() => BP.app.project.windows.filter(w => /^halves_[RGB]/.test(w.name)).map(w => w.name + ':' + Math.round(w.z[5 * w.nx + 3])));
  check('split channels: three matrices', !r && ch.length === 3 && /halves_R\d*:2[12]\d/.test(ch[0]), [r, ch]);

  // ---- operations with undo
  await showMatrix('gray16');
  r = await act('imageOps', async () => { await page.selectOption('#dlg .ff:has(label:text("Operation")) select', 'gauss'); });
  const sm = await ev(() => { const m = BP.app.project.windows.find(w => w.name === 'gray16'); return [m.z[0], m.z[(m.ny - 1) * m.nx + 3]]; });
  check('image ops: Gaussian smoothing in place', !r && sm[1] !== 3000, [r, sm]);
  await ev(() => BP.app.undo());
  check('image ops: undo', (await ev(() => { const m = BP.app.project.windows.find(w => w.name === 'gray16'); return m.z[(m.ny - 1) * m.nx + 3]; })) === 3000);
  await showMatrix('gray16');
  r = await act('imageOps', async () => { await page.selectOption('#dlg .ff:has(label:text("Operation")) select', 'rotate'); await page.check('#dlg label:has-text("As a new matrix") input'); });
  const rot = await ev(() => BP.app.project.windows.filter(w => w.kind === 'matrix' && /^gray16/.test(w.name)).map(w => w.nx + 'x' + w.ny));
  check('image ops: rotated as a new matrix', !r && rot.includes('37x23') && rot.includes('23x37'), [r, rot]);
  await showMatrix('gray16');
  r = await act('imageOps', async () => { await page.selectOption('#dlg .ff:has(label:text("Operation")) select', 'threshold'); await page.check('#dlg label:has-text("As a new matrix") input'); });
  const th = await ev(() => { const m = BP.app.project.windows.filter(w => w.kind === 'matrix').pop(); return [...new Set(m.z)].sort().join(); });
  check('image ops: Otsu threshold gives 0 and 1', !r && th === '0,1', [r, th]);
  await showMatrix('gray16');
  r = await act('profile');
  check('line profile: a workbook and a graph', !r && (await ev(() => BP.app.project.windows.some(w => /^Profile/.test(w.name) && w.kind === 'graph'))), r);
  // particles: three discs
  await ev(() => { BP.app.commit('discs', () => { const m = BP.data.newMatrix(BP.app.project, { name: 'Discs', nx: 60, ny: 50, x0: 0, x1: 59, y0: 0, y1: 49 }); BP.data.matrixFromFormula(m, 'if(hypot(x-12, y-12) < 6, 100, 0) + if(hypot(x-40, y-30) < 8, 120, 0) + if(hypot(x-48, y-8) < 4, 90, 0) + 5'); }); BP.app.showWindow(BP.app.project.windows.find(w => w.name === 'Discs').id); });
  r = await act('particles');
  const pc = await ev(() => { const b = BP.app.project.windows.filter(w => w.kind === 'book' && /^Particles/.test(w.name)).pop(); return b ? b.sheets[0].columns[0].data.length : -1; });
  check('particles: three found and marked', !r && pc === 3, [r, pc]);
  // 3D bars of a matrix from the plot menu
  await ev(() => { BP.app.commit('m', () => { const m = BP.data.newMatrix(BP.app.project, { name: 'Small', nx: 4, ny: 3 }); BP.data.matrixFromFormula(m, 'x + y'); }); BP.app.showWindow(BP.app.project.windows.find(w => w.name === 'Small').id); });
  await ev(() => BP.app.plot('bar3d'));
  await page.waitForTimeout(300);
  check('3D bars: from the Plot menu on a matrix', (await ev(() => { const g = BP.app.project.windows.filter(w => w.kind === 'graph').pop(); return g.layers[0].type + ':' + g.layers[0].plots[0].type; })) === '3d:bar3d');

  // ---- the digitizer: a graph drawn in the page, y = x² for x from 0 to 10, axes at known pixels
  await ev(() => {
    const W = 500, Hh = 400, cv = document.createElement('canvas'); cv.width = W; cv.height = Hh;
    const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, W, Hh);
    g.strokeStyle = '#000'; g.lineWidth = 2; g.beginPath(); g.moveTo(50, 350); g.lineTo(450, 350); g.moveTo(50, 350); g.lineTo(50, 50); g.stroke();
    g.strokeStyle = 'rgb(220,20,30)'; g.lineWidth = 3; g.beginPath();
    for (let x = 0; x <= 10; x += 0.05) { const u = 50 + 40 * x, v = 350 - 3 * x * x; if (x === 0) g.moveTo(u, v); else g.lineTo(u, v); }
    g.stroke();
    const d = g.getImageData(0, 0, W, Hh).data;
    BP.imageUI.digitizeImage(BP.app, { w: W, h: Hh, rgba: d }, 'parabola.png');
  });
  await page.waitForTimeout(300);
  const box = await page.locator('#dlg canvas').boundingBox(), scale = +(await page.locator('#dlg canvas').getAttribute('data-scale'));
  const clickAt = (u, v, button) => page.mouse.click(box.x + u * scale, box.y + v * scale, { button: button || 'left' });
  await clickAt(50, 350); await clickAt(450, 350); await clickAt(50, 350); await clickAt(50, 50);
  await page.fill('#dlg input[data-cal="x1"]', '0'); await page.fill('#dlg input[data-cal="x2"]', '10');
  await page.fill('#dlg input[data-cal="y1"]', '0'); await page.fill('#dlg input[data-cal="y2"]', '100');
  await page.click('#dlg button[data-mode="color"]');
  await clickAt(50 + 40 * 5, 350 - 3 * 25);
  await page.click('#dlg button[data-role="trace"]');
  await page.waitForTimeout(200);
  const traced = await page.textContent('#dlg [data-role="count"]');
  await page.click('#dlg .dlg-foot .btn.primary');
  await page.waitForTimeout(300);
  const dg = await ev(() => { const b = BP.app.project.windows.filter(w => w.kind === 'book' && /^Digitized/.test(w.name)).pop(); if (!b) return null; const c = b.sheets[0].columns; return { n: c[0].data.length, err: Math.max(...c[0].data.map((x, i) => Math.abs(c[1].data[i] - x * x))), sorted: c[0].data.every((x, i) => !i || x >= c[0].data[i - 1]), x0: c[0].data[0], x1: c[0].data[c[0].data.length - 1] }; });
  check('digitizer: the traced curve reads as y = x² (within a pixel)', dg && dg.n > 60 && dg.err < 1.2 && dg.sorted && dg.x0 < 0.5 && dg.x1 > 9.5, [traced, dg]);
  // picking points by hand, right-click removes
  await ev(() => { const W = 200, Hh = 200, d = new Uint8ClampedArray(W * Hh * 4).fill(255); BP.imageUI.digitizeImage(BP.app, { w: W, h: Hh, rgba: d }, 'blank'); });
  await page.waitForTimeout(300);
  const box2 = await page.locator('#dlg canvas').boundingBox(), sc2 = +(await page.locator('#dlg canvas').getAttribute('data-scale'));
  const click2 = (u, v, button) => page.mouse.click(box2.x + u * sc2, box2.y + v * sc2, { button: button || 'left' });
  await click2(20, 180); await click2(180, 180); await click2(20, 180); await click2(20, 20);
  for (const [k, v] of [['x1', '1'], ['x2', '1000'], ['y1', '0'], ['y2', '8']]) await page.fill('#dlg input[data-cal="' + k + '"]', v);
  await page.check('#dlg label:has-text("X logarithmic") input');
  await click2(100, 100); await click2(140, 60); await click2(150, 150, 'right'); await click2(60, 140);
  await page.click('#dlg .dlg-foot .btn.primary');
  await page.waitForTimeout(300);
  const man = await ev(() => { const b = BP.app.project.windows.filter(w => w.kind === 'book' && /^Digitized/.test(w.name)).pop(); const c = b.sheets[0].columns; return c[0].data.map((x, i) => [+x.toFixed(3), +c[1].data[i].toFixed(3)]); });
  check('digitizer: points by hand on a log X axis, the last one removed with a right-click', man.length === 2 && Math.abs(man[1][0] - Math.pow(10, 1.5)) < 0.05 && Math.abs(man[1][1] - 4) < 0.01, man);

  check('no page errors', !errors.length, errors);
  await browser.close();
  for (const f of fails) console.log('  FAIL ' + f);
  console.log((failed ? '✗ ' : '✓ ') + 'browser (pictures): ' + passed + ' passed' + (failed ? ', ' + failed + ' failed' : ''));
  process.exitCode = failed ? 1 : 0;
})();
