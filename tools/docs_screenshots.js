// Pictures for the documentation (docs/images), taken from the page in Chromium (Playwright).
// Usage: python3 tools/build.py && node tools/docs_screenshots.js
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs');
const OUT = path.join(__dirname, '..', 'docs', 'images');
(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 860 }, deviceScaleFactor: 1 });
  await page.addInitScript(() => { try { localStorage.clear(); } catch (e) { /* ignore */ } });
  await page.goto('file://' + path.join(__dirname, '..', 'dist', 'BlueMolPlot.html'));
  await page.waitForFunction(() => window.BP && BP.app && BP.app.project);
  const ev = (fn, a) => page.evaluate(fn, a);
  const shot = async n => { await page.waitForTimeout(500); await page.screenshot({ path: path.join(OUT, n + '.png') }); console.log('docs/images/' + n + '.png'); };
  const primary = async () => { await page.click('#dlg .dlg-foot .btn.primary'); await page.waitForTimeout(400); };
  await shot('welcome');
  // statistics on the groups example
  await ev(() => { BP.app.dirty = false; return BP.app.openExample('groups'); });
  await ev(() => { const b = BP.app.project.windows.find(w => w.kind === 'book'); BP.app.showWindow(b.id); BP.app.activeView().selectAll(); });
  await ev(() => BP.app.run('anova')); await page.waitForSelector('#dlg[open]'); await primary();
  await ev(() => { BP.app.prefs.logH = 260; BP.app.savePrefs(); const g = BP.app.project.windows.find(w => w.name === 'Boxes'); BP.app.showWindow(g.id); window.dispatchEvent(new Event('resize')); });
  await page.waitForTimeout(300);
  await ev(() => { document.getElementById('logbody').scrollTop = 0; });
  await shot('statistics');
  // the worksheet
  await ev(() => { BP.app.dirty = false; return BP.app.openExample('kinetics'); });
  await ev(() => { const b = BP.app.project.windows.find(w => w.kind === 'book'); BP.app.showWindow(b.id); });
  await shot('worksheet');
  // a nonlinear fit, its dialog and its result
  await ev(() => { const g = BP.app.project.windows.find(w => w.kind === 'graph'); BP.app.showWindow(g.id); BP.app.run('fitNonlinear'); });
  await page.waitForSelector('#dlg[open] .model-list');
  await page.click('#dlg .model-list button:has-text("Exponential decay")');
  await page.selectOption('#dlg .ff:has(label:text("Weighting")) select', 'instrumental');
  await page.waitForTimeout(400);
  await shot('fit-dialog');
  await primary();
  await shot('fit');
  // peaks fitted on the spectrum
  await ev(() => { BP.app.dirty = false; return BP.app.openExample('spectrum'); });
  await ev(() => BP.app.run('peaks')); await page.waitForSelector('#dlg[open] .preview-svg svg');
  await page.selectOption('#dlg .ff:has(label:text("Fit the peaks")) select', 'gauss');
  await page.selectOption('#dlg .ff:has(label:text("Baseline of the fit")) select', 'linear');
  await primary(); await page.waitForTimeout(600);
  await shot('peaks');
  // 3D and panels
  await ev(() => { BP.app.dirty = false; return BP.app.openExample('surface'); });
  await shot('surface');
  await ev(() => { BP.app.dirty = false; return BP.app.openExample('md'); });
  await shot('panels');
  // light theme
  await page.click('#btn-theme');
  await ev(() => { BP.app.dirty = false; return BP.app.openExample('bars'); });
  await shot('light');
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
