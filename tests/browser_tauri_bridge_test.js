/* The desktop app's side of BP.native (kind 'tauri-app'), in headless Chromium with a stand-in for Tauri's
 * window.__TAURI__ (ported from BlueMolecule's test of the same name): documents from the command line and later
 * launches, the Open and Save dialogs, saving again without a dialog, the clipboard, web links, the built-in updater
 * (the dialog, release notes, the check at start-up (on by default), the AppImage, .deb and test-build cases, failures) and the
 * self-test script of the cloud builds (desktop/src-tauri/src/selftest.js). The Rust side is built and started on
 * each system by .github/workflows/desktop.yml.
 *   node tests/browser_tauri_bridge_test.js        (PAGE=file:///…/src/index.html to test the source page) */
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist', 'BlueMolPlot.html');
const PAGE = process.env.PAGE || 'file://' + DIST;
const FIX = path.join(ROOT, 'tests', 'fixtures');
let passed = 0, failed = 0;
const fails = [];
const check = (name, ok, detail) => { if (ok) passed++; else { failed++; fails.push(name + (detail !== undefined ? ' — ' + JSON.stringify(detail).slice(0, 400) : '')); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const log = t => { if (process.env.VERBOSE) console.log('· ' + t); };

/** window.__TAURI__ and window.BP_TAURI as the desktop app gives them, with its commands answered in the page. */
function mockTauri(files, opts) {
  return `(() => {
    const files = ${JSON.stringify(files)};
    const opts = ${JSON.stringify(opts || {})};
    const bytes = b64 => Uint8Array.from(atob(b64), c => c.charCodeAt(0));
    const store = {}; let next = 0;
    const doc = f => { const id = 'f' + (++next); store[id] = bytes(f.b64); return { name: f.name, size: store[id].length, fileId: id }; };
    const listeners = {};
    const emit = (name, payload) => (listeners[name] || []).slice().forEach(cb => cb({ payload }));
    window.__calls = [];
    window.__tauriMock = { later: f => emit('bp-open', doc(f)), close: () => { if (window.__unsaved) emit('bp-close', null); else window.__quit = true; } };
    window.BP_TAURI = Object.freeze({ version: '0.1.0', os: opts.os || 'linux', appImage: opts.appImage !== false, memTotal: 16e9, memAvailable: 8e9,
      updates: !!opts.updates, selfTest: !!opts.selfTest, selfTestFiles: files.map(f => f.name) });
    window.__TAURI__ = {
      core: { invoke: async (cmd, args) => {
        window.__calls.push([cmd, args]);
        switch (cmd) {
          case 'bp_ready': return files.map(doc);
          case 'bp_read': { const b = store[args.fileId]; if (!b) throw 'This file is not open in BlueMolPlot.'; return b.slice(args.offset, Math.min(b.length, args.offset + args.length)).buffer; }
          case 'bp_open_dialog': return opts.dialogCancel ? null : [doc(opts.dialogFile)];
          case 'bp_save': { if (opts.saveCancel) return { ok: false, cancelled: true }; const id = 'f' + (++next); store[id] = bytes(args.data); window.__saved = { name: args.name, size: store[id].length, fileId: id }; return { ok: true, cancelled: false, fileId: id, name: args.name, path: '/home/u/' + args.name }; }
          case 'bp_write': { if (!store[args.fileId]) return { ok: false, error: 'not open' }; store[args.fileId] = bytes(args.data); window.__written = { fileId: args.fileId, size: store[args.fileId].length }; return { ok: true }; }
          case 'bp_copy': window.__copied = args.text; return true;
          case 'bp_log': return null;
          case 'bp_open_url': window.__opened = args.url; return null;
          case 'bp_info': return { version: '0.1.0', os: opts.os || 'linux', memTotal: 16e9, memAvailable: 8e9, updates: !!opts.updates };
          case 'bp_unsaved': window.__unsaved = args.unsaved; return null;
          case 'bp_close_heard': return null;
          case 'bp_quit': window.__quit = true; return null;
          case 'bp_self_test_close': window.__tauriMock.close(); return null;
          case 'bp_update_check': if (opts.checkThrows) throw opts.checkThrows; return opts.update || { supported: true, available: false, current: '0.1.0' };
          case 'bp_update_install': if (opts.installThrows) throw opts.installThrows; window.__installed = true; return null;
          case 'bp_self_test_done': window.__report = args; return null;
          default: throw 'unknown command ' + cmd;
        }
      } },
      event: { listen: async (name, cb) => { (listeners[name] = listeners[name] || []).push(cb); return () => { listeners[name] = listeners[name].filter(f => f !== cb); }; } }
    };
  })();`;
}

(async () => {
  if (!process.env.PAGE && !fs.existsSync(DIST)) { console.error('dist/BlueMolPlot.html is missing: run python3 tools/build.py first'); process.exit(2); }
  const browser = await chromium.launch();
  const b64 = f => fs.readFileSync(path.join(FIX, f)).toString('base64');
  const files = [{ name: 'simple.csv', b64: b64('simple.csv') }, { name: 'energy.xvg', b64: b64('energy.xvg') }];
  const errors = [];
  const open = async (init, extra) => {
    const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
    await ctx.addInitScript(init);
    if (extra) await ctx.addInitScript(extra);
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push('pageerror: ' + e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
    await page.goto(PAGE);
    await page.waitForFunction(() => window.BP && BP.app && BP.app.project && BP.native);
    return page;
  };
  const dlgText = page => page.$eval('#dlg', e => e.textContent.replace(/\s+/g, ' '));
  const dlgButtons = page => page.$$eval('#dlg[open] .dlg-foot button', b => b.map(x => x.textContent));
  const clickDlg = async (page, label) => { await page.click(`#dlg[open] .dlg-foot button:has-text("${label}")`); await sleep(150); };
  const helpMenu = async (page, item) => {
    await page.click('#menubar .dropdown > button.tb:has-text("Help")');
    await page.click(`#menubar .dropdown.open .menu button:has-text("${item}")`);
  };
  const waitDlg = (page, re) => page.waitForFunction(r => { const d = document.getElementById('dlg'); return d.open && new RegExp(r).test(d.textContent); }, re.source, { timeout: 5000 });

  log('documents from the command line, a later launch, the Open dialog');
  let page = await open(mockTauri(files, { dialogFile: { name: 'rmsd.dat', b64: b64('rmsd.dat') } }));
  check('the desktop bridge', await page.evaluate(() => BP.native.kind === 'tauri-app' && !!BP.native.openDialog && !!BP.native.updates));
  await page.waitForFunction(() => BP.app.project.windows.filter(w => w.kind === 'book').length >= 2, null, { timeout: 10000 });
  const books = await page.evaluate(() => BP.app.project.windows.filter(w => w.kind === 'book').map(b => [b.name, BP.data.rowCount(b.sheets[0])]));
  check('files given at start-up are imported', books.length === 2 && books.every(b => b[1] > 0), books);
  await page.evaluate(b => window.__tauriMock.later({ name: 'sets.xvg', b64: b }), b64('sets.xvg'));
  await page.waitForFunction(() => BP.app.project.windows.filter(w => w.kind === 'book').length >= 3, null, { timeout: 10000 }).catch(() => {});
  check('a file from a later launch ("Open with") is imported', await page.evaluate(() => BP.app.project.windows.some(w => w.kind === 'book' && /sets/.test(w.name))));
  await page.evaluate(() => { BP.app.open(); });
  await page.waitForFunction(() => BP.app.project.windows.some(w => w.kind === 'book' && /rmsd/.test(w.name)), null, { timeout: 10000 }).catch(() => {});
  check('the Open dialog', await page.evaluate(() => window.__calls.some(c => c[0] === 'bp_open_dialog') && BP.app.project.windows.some(w => w.kind === 'book' && /rmsd/.test(w.name))));

  log('saving: the Save dialog once, then saving again without it');
  await page.keyboard.press('Control+s');
  await page.waitForFunction(() => !!window.__saved, null, { timeout: 10000 }).catch(() => {});
  const saved = await page.evaluate(() => window.__saved);
  check('Save project goes through the host Save dialog', !!saved && /\.bplot$/.test(saved.name) && saved.size > 100, saved);
  check('saved, the project is clean', await page.evaluate(() => !BP.app.dirty));
  await page.evaluate(() => BP.app.commit('Rename', () => { BP.app.project.windows.find(w => w.kind === 'book').name = 'Renamed'; }));
  const nSaves = await page.evaluate(() => window.__calls.filter(c => c[0] === 'bp_save').length);
  await page.keyboard.press('Control+s');
  await page.waitForFunction(() => !!window.__written, null, { timeout: 10000 }).catch(() => {});
  check('saving again writes the same file, without a dialog', await page.evaluate(n => !!window.__written && window.__written.fileId === window.__saved.fileId && window.__calls.filter(c => c[0] === 'bp_save').length === n, nSaves));
  const back = await page.evaluate(() => {
    const call = window.__calls.filter(c => c[0] === 'bp_write').pop();
    const u8 = Uint8Array.from(atob(call[1].data), c => c.charCodeAt(0));
    const p = BP.data.parseProject(u8);
    return p.windows.map(w => w.name);
  }).catch(e => 'error: ' + e.message);
  check('what was written is the project', Array.isArray(back) && back.includes('Renamed'), back);

  log('clipboard and web links');
  await page.evaluate(() => { BP.app.log('A result', [{ t: 'text', text: 'hello from the results' }]); });
  await page.click('#log-copy').catch(() => {});
  await sleep(200);
  check('copying the results goes through the host clipboard', await page.evaluate(() => typeof window.__copied === 'string' && window.__copied.includes('hello from the results')), await page.evaluate(() => window.__copied));
  await page.evaluate(() => { window.open('https://github.com/fred4h/BlueMolPlot/issues'); });
  check('window.open of a web address opens the default browser', await page.evaluate(() => window.__opened === 'https://github.com/fred4h/BlueMolPlot/issues'));
  await page.context().close();

  log('an update for the AppImage: the dialog, notes as text, the start-up box, unsaved work, install');
  const notes = 'Fixes <b>things</b>.\n- one\n- **two** in `x.csv`, see [the guide](https://example.org/g)';
  page = await open(mockTauri(files, { updates: true, update: { supported: true, available: true, current: '0.1.0', version: '0.1.1', date: '2026-12-01T00:00:00Z', notes } }));
  await page.waitForFunction(() => BP.app.project.windows.filter(w => w.kind === 'book').length >= 2, null, { timeout: 10000 });
  await page.click('#menubar .dropdown > button.tb:has-text("Help")');
  const helpItems = await page.$$eval('#menubar .dropdown.open .menu button .lbl', b => b.map(x => x.textContent));
  check('Help offers Check for updates', helpItems.includes('Check for updates…'), helpItems);
  await page.click('#menubar .dropdown.open .menu button:has-text("About BlueMolPlot")');
  await waitDlg(page, /About BlueMolPlot/);
  const aboutBtns = await dlgButtons(page);
  check('About offers Check for updates and says AppImage', aboutBtns.includes('Check for updates…') && /\(AppImage\)/.test(await dlgText(page)), aboutBtns);
  await clickDlg(page, 'Check for updates');
  await waitDlg(page, /0\.1\.1 is available/);
  const upd = await page.$eval('#dlg', e => ({ text: e.textContent.replace(/\s+/g, ' '), notesHtml: e.querySelector('.upd-notes').innerHTML, notesText: e.querySelector('.upd-notes').textContent }));
  check('the update dialog: versions, date, the start-up box', /You have version 0\.1\.0; this one was released on 2026-12-01/.test(upd.text) && /Check for updates when BlueMolPlot starts/.test(upd.text), upd.text);
  check('release notes are shown as text, never as markup', upd.notesHtml.includes('&lt;b&gt;things&lt;/b&gt;') && !upd.notesHtml.includes('<b>'), upd.notesHtml);
  check('release notes without their Markdown marks', /• one\n• two in x\.csv, see the guide$/.test(upd.notesText), upd.notesText);
  check('an AppImage installs by itself', (await dlgButtons(page)).includes('Install and restart'));
  check('the box is on at first (the check at start-up is on by default)', await page.$eval('#dlg [data-upd="auto"]', e => e.checked));
  await page.check('#dlg [data-upd="auto"]');
  await clickDlg(page, 'Install and restart');
  await waitDlg(page, /Unsaved changes/);
  check('unsaved work is asked about before the restart', /has changes that are not saved/.test(await dlgText(page)) && !(await page.evaluate(() => window.__installed)));
  await clickDlg(page, 'Discard them');
  await page.waitForFunction(() => window.__installed === true, null, { timeout: 5000 }).catch(() => {});
  check('Install and restart installs; the start-up check is now on', await page.evaluate(() => window.__installed === true && localStorage.getItem('blueplot.updates.auto') === '1'));
  await page.context().close();

  log('cancelling at the unsaved-work question installs nothing');
  page = await open(mockTauri(files, { updates: true, update: { supported: true, available: true, current: '0.1.0', version: '0.1.1' } }));
  await page.waitForFunction(() => BP.app.project.windows.filter(w => w.kind === 'book').length >= 2, null, { timeout: 10000 });
  await helpMenu(page, 'Check for updates');
  await waitDlg(page, /0\.1\.1 is available/);
  check('without notes or a date, the dialog still reads well', /You have version 0\.1\.0\./.test(await dlgText(page)) && !(await page.$('#dlg .upd-notes')));
  await clickDlg(page, 'Install and restart');
  await waitDlg(page, /Unsaved changes/);
  await clickDlg(page, 'Cancel');
  await sleep(200);
  check('Cancel keeps the program and the work', await page.evaluate(() => !window.__installed && BP.app.dirty));
  await page.context().close();

  log('a clean project installs at once; a failed install says why');
  page = await open(mockTauri([], { updates: true, update: { supported: true, available: true, current: '0.1.0', version: '0.1.1' }, installThrows: 'signature verification failed: the update was signed with another key' }));
  await helpMenu(page, 'Check for updates');
  await waitDlg(page, /0\.1\.1 is available/);
  await clickDlg(page, 'Install and restart');
  await page.waitForFunction(() => /was not installed/.test(document.getElementById('toast').textContent), null, { timeout: 5000 }).catch(() => {});
  const toastText = await page.$eval('#toast', e => e.textContent);
  check('no question for a clean project; a bad signature is explained', await page.evaluate(() => window.__calls.some(c => c[0] === 'bp_update_install')) && /valid BlueMolPlot signature/.test(toastText), toastText);
  await page.context().close();

  log('a .deb installation is updated from the Releases page');
  page = await open(mockTauri([], { updates: true, appImage: false, update: { supported: true, available: true, current: '0.1.0', version: '0.1.1' } }));
  await helpMenu(page, 'Check for updates');
  await waitDlg(page, /0\.1\.1 is available/);
  const debBtns = await dlgButtons(page);
  check('the .deb case', debBtns.includes('Open the Releases page') && !debBtns.includes('Install and restart') && /\.deb installation/.test(await dlgText(page)), debBtns);
  await clickDlg(page, 'Open the Releases page');
  check('which opens in the browser', await page.evaluate(() => window.__opened) === 'https://github.com/fred4h/BlueMolPlot/releases/latest');
  check('and installs nothing', !(await page.evaluate(() => window.__calls.some(c => c[0] === 'bp_update_install'))));
  await page.context().close();

  log('the latest version, a test build, an unreachable GitHub, a release still building');
  page = await open(mockTauri([], { updates: true, update: { supported: true, available: false, current: '0.1.0' } }));
  await helpMenu(page, 'Check for updates');
  await waitDlg(page, /Updates/);
  const latest = await dlgText(page);
  check('up to date', /BlueMolPlot 0\.1\.0 is the latest version/.test(latest) && /Check for updates when BlueMolPlot starts/.test(latest), latest);
  await page.check('#dlg [data-upd="auto"]');
  await clickDlg(page, 'Close');
  check('Close keeps the box', await page.evaluate(() => localStorage.getItem('blueplot.updates.auto') === '1'));
  await page.context().close();
  page = await open(mockTauri([], { updates: false, update: { supported: false, available: false, current: '0.1.0',
    error: 'This copy of BlueMolPlot was built without the update key (a test or source build), so it does not look for updates. The AppImage and installers on the Releases page do.' } }));
  await helpMenu(page, 'Check for updates');
  await waitDlg(page, /without the update key/);
  const tb = await dlgText(page);
  check('a build without the key says so as a note, not as a failed check, and offers no start-up check', !/did not succeed/.test(tb) && !/when BlueMolPlot starts/.test(tb) && !/updater said/.test(tb), tb);
  await page.context().close();
  page = await open(mockTauri([], { updates: true, update: { supported: true, available: false, current: '0.1.0', error: 'error sending request for url (https://github.com/fred4h/BlueMolPlot/releases/latest/download/latest.json): dns error' } }));
  await helpMenu(page, 'Check for updates');
  await waitDlg(page, /could not reach GitHub/);
  check('no network: plain words, and what the updater said', /The updater said: error sending request/.test(await dlgText(page)));
  await page.context().close();
  page = await open(mockTauri([], { updates: true, checkThrows: 'Could not fetch a valid release JSON from the remote' }));
  await helpMenu(page, 'Check for updates');
  await waitDlg(page, /still being prepared/);
  check('a release whose files are still building', true);
  await page.context().close();

  log('the start-up check: on unless unticked');
  page = await open(mockTauri([], { updates: true, update: { supported: true, available: true, current: '0.1.0', version: '0.2.0' } }));
  await page.waitForFunction(() => /0\.2\.0 is available/.test(document.getElementById('toast').textContent), null, { timeout: 15000 }).catch(() => {});
  check('by default, start-up tells about a new version', /0\.2\.0 is available: Help → Check for updates/.test(await page.$eval('#toast', e => e.textContent)) && !(await page.evaluate(() => document.getElementById('dlg').open)));
  await page.context().close();
  page = await open(mockTauri([], { updates: true, update: { supported: true, available: true, current: '0.1.0', version: '0.2.0' } }), `try { localStorage.setItem('blueplot.updates.auto', '1'); } catch (e) {}`);
  await page.waitForFunction(() => /0\.2\.0 is available/.test(document.getElementById('toast').textContent), null, { timeout: 15000 }).catch(() => {});
  check('with the box ticked, start-up tells about a new version', /0\.2\.0 is available: Help → Check for updates/.test(await page.$eval('#toast', e => e.textContent)));
  await page.context().close();
  page = await open(mockTauri([], { updates: true, update: { supported: true, available: false, current: '0.2.0' } }));
  await sleep(9000);
  check('up to date at start-up: nothing is shown', await page.evaluate(() => window.__calls.some(c => c[0] === 'bp_update_check') && !/available/.test(document.getElementById('toast').textContent) && !document.getElementById('dlg').open));
  await page.context().close();
  page = await open(mockTauri([], { updates: true, update: { supported: true, available: true, current: '0.1.0', version: '0.2.0' } }), `try { localStorage.setItem('blueplot.updates.auto', '0'); } catch (e) {}`);
  await sleep(9000);
  check('unticked, BlueMolPlot never checks by itself', !(await page.evaluate(() => window.__calls.some(c => c[0] === 'bp_update_check'))));
  await page.context().close();

  log('the web page has no updater');
  {
    const ctx = await browser.newContext();
    const p = await ctx.newPage();
    p.on('pageerror', e => errors.push('pageerror: ' + e.message));
    await p.goto(PAGE);
    await p.waitForFunction(() => window.BP && BP.app && BP.app.project);
    await p.click('#menubar .dropdown > button.tb:has-text("Help")');
    const items = await p.$$eval('#menubar .dropdown.open .menu button .lbl', b => b.map(x => x.textContent));
    check('no Check for updates in a browser', !items.includes('Check for updates…') && (await p.evaluate(() => BP.native.kind === 'browser' && BP.native.updates === null)), items);
    await ctx.close();
  }

  log('closing the window with unsaved work');
  {
    const p = await open(mockTauri([]));
    const close = async () => { await p.evaluate(() => window.__tauriMock.close()); await sleep(200); };
    const quit = () => p.evaluate(() => !!window.__quit);
    check('nothing unsaved: the app is not told otherwise', !(await p.evaluate(() => window.__unsaved)));
    await p.evaluate(() => { BP.app.newBook(); });
    await sleep(100);
    check('a change is reported as unsaved work', (await p.evaluate(() => window.__unsaved)) === true);
    await close();
    check('the close button asks about unsaved work', /not saved/.test(await dlgText(p)) && !(await quit()), await dlgText(p));
    check('the app hears that the page asks', await p.evaluate(() => window.__calls.some(c => c[0] === 'bp_close_heard')));
    await close();
    check('a second click does not ask twice', (await p.$$('dialog[open]')).length === 1 && (await dlgButtons(p)).length === 3);
    await clickDlg(p, 'Cancel');
    check('Cancel keeps the window', !(await quit()) && !(await p.$('dialog[open]')));
    await close();
    await clickDlg(p, 'Save first');
    check('Save first saves, then the program closes', (await quit()) && !!(await p.evaluate(() => window.__saved)));
    await p.context().close();
    const q = await open(mockTauri([], { saveCancel: true }));
    await q.evaluate(() => { BP.app.newBook(); });
    await sleep(100);
    await q.evaluate(() => window.__tauriMock.close());
    await sleep(200);
    await clickDlg(q, 'Save first');
    check('a cancelled Save keeps the window', !(await q.evaluate(() => !!window.__quit)));
    await q.evaluate(() => window.__tauriMock.close());
    await sleep(200);
    await clickDlg(q, 'Discard them');
    check('Discard closes the program', await q.evaluate(() => !!window.__quit));
    await q.context().close();
  }

  log('the self-test script of the cloud builds');
  const selfTest = fs.readFileSync(path.join(ROOT, 'desktop', 'src-tauri', 'src', 'selftest.js'), 'utf8');
  page = await open(mockTauri([{ name: 'simple.csv', b64: b64('simple.csv') }], { selfTest: true, updates: true }), selfTest);
  await page.waitForFunction(() => !!window.__report, null, { timeout: 60000 }).catch(() => {});
  const rep = await page.evaluate(() => window.__report && window.__report.report);
  check('the self-test passes and reports', !!rep && rep.ok === true && Object.values(rep.checks).every(Boolean), rep);
  check('the self-test sends a picture', await page.evaluate(() => !!(window.__report && window.__report.image && window.__report.image.length > 2000)));
  check('the self-test never checks for updates', !(await page.evaluate(() => window.__calls.some(c => c[0] === 'bp_update_check'))));
  await page.context().close();

  await browser.close();
  const real = errors.filter(e => !/favicon/.test(e));
  check('no page errors', real.length === 0, real);
  if (failed) { console.log('✗ browser (desktop bridge): ' + failed + ' failed, ' + passed + ' passed'); fails.forEach(f => console.log('  FAIL: ' + f)); process.exit(1); }
  console.log('✓ browser (desktop bridge): ' + passed + ' passed');
})().catch(e => { console.error(e); process.exit(1); });
