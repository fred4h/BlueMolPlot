/* BlueMolPlot desktop self-test (blueplot --self-test=report.json [files…]), run by the cloud builds on each system.
 * It checks what the desktop engine must do: the page starts, the files named on the command line arrive through the
 * native bridge and are imported, a graph is drawn and turned into a picture, statistics and a fit run, a save goes
 * through the host, and closing the window with unsaved work asks first. The host writes the report (and report.png)
 * and exits: 0 when every check passed. */
(function () {
  'use strict';
  if (!window.BP_TAURI || !window.BP_TAURI.selfTest || window.top !== window) return;
  const rep = { started: new Date().toISOString(), checks: {}, errors: [] };
  const invoke = (cmd, args) => window.__TAURI__.core.invoke(cmd, args);
  window.addEventListener('error', e => rep.errors.push(String((e && e.message) || e)));
  window.addEventListener('unhandledrejection', e => rep.errors.push('unhandled rejection: ' + String((e && e.reason && e.reason.message) || (e && e.reason))));
  const wait = (test, ms, what) => new Promise((resolve, reject) => {
    const t0 = Date.now();
    (function poll() {
      let v = null;
      try { v = test(); } catch (e) { v = null; }
      if (v) return resolve(v);
      if (Date.now() - t0 > ms) return reject(new Error('timed out waiting for ' + what));
      setTimeout(poll, 100);
    })();
  });
  const b64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
  async function run() {
    const t0 = performance.now();
    await wait(() => window.BP && window.BP.app && window.BP.app.project && window.BP.native, 60000, 'the app');
    const BP = window.BP, app = BP.app;
    rep.version = app.version;
    rep.userAgent = navigator.userAgent;
    rep.nativeKind = BP.native.kind;
    rep.checks.bridge = BP.native.kind === 'tauri-app';
    const want = (window.BP_TAURI.selfTestFiles || []).length;
    await wait(() => app.project.windows.filter(w => w.kind === 'book').length >= Math.max(1, want), 120000, 'the files');
    const books = app.project.windows.filter(w => w.kind === 'book');
    rep.files = books.map(b => ({ name: b.name, sheets: b.sheets.length, rows: b.sheets.map(s => BP.data.rowCount(s)) }));
    rep.checks.files = books.length >= Math.max(1, want) && books.every(b => b.sheets.some(s => BP.data.rowCount(s) > 0));
    // a graph of the first book, and a picture of it
    const b = books[0], s = b.sheets[0];
    const g = BP.make.plotColumns(app.project, { book: b.id, sheet: s.id, cols: s.columns.slice(0, 3).map(c => c.id) }, 'linesymbol');
    app.showWindow(g.id);
    await new Promise(r => setTimeout(r, 800));
    const px = BP.graph.rasterize(app.project, g, 150);
    const png = BP.imagex.png(px, { dpi: 150 });
    rep.checks.picture = png.length > 2000;
    rep.checks.vector = BP.graph.toSVG(app.project, g).length > 1000 && BP.graph.toPDF(app.project, g).length > 1000;
    // statistics and a fit
    const y = Array.from(BP.data.numbers(s.columns[1])).filter(isFinite);
    rep.checks.statistics = y.length > 2 && isFinite(BP.stats.describe(y).mean);
    const x = Array.from(BP.data.numbers(s.columns[0]));
    rep.checks.fit = isFinite(BP.fit.linear(x, Array.from(BP.data.numbers(s.columns[1]))).p[1]);
    // a save through the host (written next to the report in self-test mode)
    const saved = await BP.native.save('self-test.bplot', BP.zip.gzip(new TextEncoder().encode(BP.data.serialize(app.project))));
    rep.checks.save = !!(saved && saved.ok);
    if (saved && saved.fileId) rep.checks.write = !!(await BP.native.write(saved.fileId, new TextEncoder().encode('overwritten'))).ok;
    // the window's close button with unsaved work: the page asks, and the window stays when the answer is Cancel
    let asked = false;
    await window.__TAURI__.event.listen('bp-close', () => { asked = true; });
    app.markDirty();
    BP.native.setUnsaved(true);
    await new Promise(r => setTimeout(r, 300));
    await invoke('bp_self_test_close');
    const box = await wait(() => { const d = document.querySelector('dialog[open]'); return d && /not saved/i.test(d.textContent) && d; }, 8000, 'the question about unsaved work').catch(() => null);
    rep.checks.closeAsks = asked && !!box;
    const cancel = box && Array.from(box.querySelectorAll('button')).find(b => /^cancel$/i.test(b.textContent.trim()));
    if (cancel) cancel.click();
    await new Promise(r => setTimeout(r, 500));
    rep.checks.closeCancelled = !!cancel && !document.querySelector('dialog[open]');
    rep.seconds = +((performance.now() - t0) / 1000).toFixed(2);
    rep.ok = Object.values(rep.checks).every(Boolean) && rep.errors.length === 0;
    await invoke('bp_self_test_done', { report: rep, image: b64(png) });
  }
  const start = () => run().catch(e => {
    rep.error = String((e && e.stack) || e);
    rep.ok = false;
    invoke('bp_self_test_done', { report: rep, image: null });
  });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
