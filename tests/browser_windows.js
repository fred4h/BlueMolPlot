/* The windowed workspace (as in Origin and QtiPlot), in headless Chromium: windows move by their title bar, resize
 * from edges and corners, minimize, maximize, hide and open again from the project explorer, Cascade and Tile, the
 * Window menu, Ctrl+Tab, places kept in the saved project and through undo, and a graph beside its worksheet that
 * follows each edit.  node tests/browser_windows.js   (PAGE=file:///…/dist/BlueMolPlot.html for the built file) */
const { chromium } = require('playwright');
const path = require('path');

const PAGE = process.env.PAGE || 'file://' + path.resolve(__dirname, '..', 'src', 'index.html');
let passed = 0, failed = 0;
const fails = [];
const check = (name, ok, detail) => { if (ok) passed++; else { failed++; fails.push(name + (detail !== undefined ? ' — ' + JSON.stringify(detail).slice(0, 300) : '')); } };
const log = t => { if (process.env.VERBOSE) console.log('· ' + t); };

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
  const geom = name => ev(n => { const w = BP.app.project.windows.find(x => x.name === n); return w && w.geom ? Object.assign({}, w.geom) : null; }, name);
  const frame = name => page.locator('.mdiwin', { has: page.locator('.mdi-title .nm', { hasText: new RegExp('^' + name + '$') }) });
  const activeName = () => ev(() => { const w = BP.app.project.windows.find(x => x.id === BP.app.active); return w ? w.name : null; });

  log('an empty workspace shows the welcome card; a new worksheet opens as a window');
  check('welcome without windows', await page.isVisible('#view .welcome'));
  await page.click('.welcome .actions button.primary');
  await page.waitForTimeout(200);
  check('a window, and no welcome card', (await page.locator('.mdiwin').count()) === 1 && !(await page.isVisible('#view .welcome')));
  check('no tab bar any more', (await page.locator('#wtabs').count()) === 0);

  log('the example opens its windows side by side');
  await ev(() => { BP.app.dirty = false; BP.app.openExample('kinetics'); });
  await page.waitForTimeout(500);
  const names = await ev(() => BP.app.tabs.map(id => BP.app.project.windows.find(w => w.id === id).name));
  check('every window of the example is open', names.length === (await ev(() => BP.app.project.windows.length)), names);
  const boxes = await page.$$eval('.mdiwin', els => els.map(e => e.getBoundingClientRect()).map(r => [r.left, r.top, r.width, r.height]));
  const overlap = (a, b) => Math.max(0, Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0]) - 1) * Math.max(0, Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]) - 1);
  check('tiled: the windows do not overlap', boxes.every((a, i) => boxes.every((b, j) => i === j || overlap(a, b) < 4)), boxes);

  log('move by the title bar');
  const gname = await ev(() => BP.app.project.windows.find(w => w.kind === 'graph').name);
  const bname = await ev(() => BP.app.project.windows.find(w => w.kind === 'book').name);
  await ev(() => BP.app.workspace.cascade());
  await page.waitForTimeout(200);
  const g0 = await geom(gname);
  const t = await frame(gname).locator('.mdi-title .nm').boundingBox();
  await page.mouse.move(t.x + 5, t.y + 5); await page.mouse.down(); await page.mouse.move(t.x + 65, t.y + 45, { steps: 6 }); await page.mouse.up();
  const g1 = await geom(gname);
  check('moved with the mouse', Math.abs(g1.x - g0.x - 60) <= 2 && Math.abs(g1.y - g0.y - 40) <= 2, [g0, g1]);
  check('moving makes it the active window', (await activeName()) === gname);
  check('moving marks the project as changed', await ev(() => BP.app.dirty));

  log('resize from the bottom right corner and the left edge');
  const se = await frame(gname).locator('.rz-se').boundingBox();
  await page.mouse.move(se.x + 6, se.y + 6); await page.mouse.down(); await page.mouse.move(se.x + 86, se.y + 56, { steps: 6 }); await page.mouse.up();
  const g2 = await geom(gname);
  check('resized from the corner', Math.abs(g2.w - g1.w - 80) <= 2 && Math.abs(g2.h - g1.h - 50) <= 2, [g1, g2]);
  const wE = await frame(gname).locator('.rz-w').boundingBox();
  await page.mouse.move(wE.x + 3, wE.y + 40); await page.mouse.down(); await page.mouse.move(wE.x + 43, wE.y + 40, { steps: 5 }); await page.mouse.up();
  const g3 = await geom(gname);
  check('the left edge moves the left side only', Math.abs(g3.x - g2.x - 40) <= 2 && Math.abs(g3.w - g2.w + 40) <= 2 && g3.y === g2.y, [g2, g3]);
  const cv = await frame(gname).locator('.gcanvas canvas').first().boundingBox();
  check('the graph follows the window size', cv && cv.width > g3.w - 40, cv);

  log('a click brings a window to the front');
  await frame(bname).locator('.mdi-title .nm').click();
  check('clicked window on top and active', (await activeName()) === bname && (await ev(n => BP.app.tabs[BP.app.tabs.length - 1] === BP.app.project.windows.find(w => w.name === n).id, bname)));
  check('only one active frame', (await page.locator('.mdiwin.active').count()) === 1);

  log('maximize, restore, minimize');
  await frame(gname).locator('.wb.max').click();
  const vb = await page.locator('#view').boundingBox(), fb = await frame(gname).boundingBox();
  check('maximized fills the workspace', Math.abs(fb.width - vb.width) <= 2 && Math.abs(fb.height - vb.height) <= 2, [vb, fb]);
  await frame(bname).locator('.mdi-title .nm').click({ force: true }).catch(() => {});
  await ev(n => BP.app.showWindow(BP.app.project.windows.find(w => w.name === n).id), bname);
  check('with a maximized window, the next active one is maximized', (await geom(bname)).state === 'max' && (await geom(gname)).state === 'normal');
  await frame(bname).locator('.mdi-title').dblclick({ position: { x: 60, y: 12 } });
  check('double-clicking the title restores', (await geom(bname)).state === 'normal');
  await frame(gname).locator('.wb.min').click();
  check('minimized: a bar at the bottom', (await geom(gname)).state === 'min' && (await frame(gname).boundingBox()).height <= 30 && (await frame(gname).boundingBox()).y > vb.y + vb.height - 70);
  check('minimizing passes the focus on', (await activeName()) !== gname);
  await frame(gname).locator('.mdi-title .nm').click();
  check('a click on the bar restores the window', (await geom(gname)).state === 'normal' && (await activeName()) === gname);

  log('hide and open again from the project explorer');
  await frame(gname).locator('.wb.close').click();
  check('hidden: no frame, still in the project', (await frame(gname).count()) === 0 && (await ev(n => !!BP.app.project.windows.find(w => w.name === n), gname)));
  check('the explorer shows it as hidden', await page.isVisible('#tree .node.hid'));
  await page.click('#tree .node.hid');
  await page.waitForTimeout(150);
  const g4 = await geom(gname);
  check('opened again where it was', (await frame(gname).count()) === 1 && Math.abs(g4.x - g3.x) <= 1 && Math.abs(g4.w - g3.w) <= 1, [g3, g4]);

  log('Cascade, Tile and the Window menu');
  await page.click('#menubar .dropdown > button.tb:has-text("Window")');
  const items = await page.$$eval('#menubar .dropdown.open .menu button .lbl', b => b.map(x => x.textContent));
  check('the Window menu', ['Cascade', 'Tile', 'Minimize all', 'Hide all', 'Next window'].every(x => items.includes(x)) && items.some(x => x.startsWith(gname)), items);
  await page.click('#menubar .dropdown.open .menu button:has-text("Tile")');
  const tb = await page.$$eval('.mdiwin', els => els.map(e => e.getBoundingClientRect()).map(r => [r.left, r.top, r.width, r.height]));
  check('Tile fills the workspace without overlaps', tb.every((a, i) => tb.every((b, j) => i === j || overlap(a, b) < 4)) && tb.reduce((s, r) => s + r[2] * r[3], 0) > 0.9 * vb.width * vb.height, tb);
  await ev(() => BP.app.workspace.cascade());
  const cb = await page.$$eval('.mdiwin', els => els.map(e => [e.offsetLeft, e.offsetTop]));
  check('Cascade steps the windows', new Set(cb.map(p => p.join(','))).size === cb.length, cb);

  log('Ctrl+Tab goes through the windows');
  const before = await activeName();
  await page.keyboard.press('Control+Tab');
  const after = await activeName();
  check('Ctrl+Tab', after && after !== before, [before, after]);

  log('a graph beside its worksheet follows each edit');
  await ev(() => BP.app.workspace.tile());
  const sig0 = await ev(n => { const g = BP.app.project.windows.find(w => w.name === n); const c = BP.app.workspace.frameOf(g.id).querySelector('.gcanvas canvas'); return c.toDataURL().length + ':' + c.toDataURL().slice(-200); }, gname);
  await ev(n => { const b = BP.app.project.windows.find(w => w.name === n); BP.app.showWindow(b.id); const s = b.sheets[0], y = s.columns.find(c => c.role === 'Y'); BP.app.commit('Edit', () => { y.data[3] = y.data[3] * 3 + 5; }); }, bname);
  await page.waitForTimeout(250);
  const sig1 = await ev(n => { const g = BP.app.project.windows.find(w => w.name === n); const c = BP.app.workspace.frameOf(g.id).querySelector('.gcanvas canvas'); return c.toDataURL().length + ':' + c.toDataURL().slice(-200); }, gname);
  check('the graph redrew without being activated', sig0 !== sig1);

  log('places survive saving and opening the project');
  await ev(() => BP.app.workspace.cascade());
  await ev(n => { const id = BP.app.project.windows.find(w => w.name === n).id; BP.app.workspace.minimize(id); }, bname);
  const saved = await ev(() => { const text = BP.data.serialize(BP.app.project); return { text, geoms: BP.app.project.windows.map(w => [w.name, w.geom]) }; });
  await ev(text => { const p = BP.data.parseProject(new TextEncoder().encode(text)); BP.app.dirty = false; BP.app.setProject(p); }, saved.text).catch(e => errors.push('reopen: ' + e.message));
  await page.waitForTimeout(300);
  const reopened = await ev(() => BP.app.project.windows.map(w => [w.name, w.geom]));
  const same = saved.geoms.every(([n, g]) => { const r = reopened.find(x => x[0] === n); return r && r[1] && Math.abs(r[1].x - g.x) <= 1 && Math.abs(r[1].y - g.y) <= 1 && Math.abs(r[1].w - g.w) <= 1 && r[1].state === g.state && r[1].open === g.open; });
  check('saved places and states come back', same, { saved: saved.geoms, reopened });
  check('the minimized window is minimized again', (await geom(bname)).state === 'min' && (await frame(bname).boundingBox()).height <= 30);

  log('undo changes data, not window places');
  await ev(n => BP.app.workspace.restore(BP.app.project.windows.find(w => w.name === n).id), bname);
  await ev(n => { const b = BP.app.project.windows.find(w => w.name === n); BP.app.commit('Edit', () => { b.sheets[0].columns[0].data[0] = 123; }); }, bname);
  const gx = await geom(gname);
  const tt = await frame(gname).locator('.mdi-title .nm').boundingBox();
  await page.mouse.move(tt.x + 5, tt.y + 5); await page.mouse.down(); await page.mouse.move(tt.x + 105, tt.y + 25, { steps: 5 }); await page.mouse.up();
  await ev(() => BP.app.undo());
  const gy = await geom(gname);
  check('undo keeps the moved window where it is', Math.abs(gy.x - gx.x - 100) <= 2 && (await ev(n => BP.app.project.windows.find(w => w.name === n).sheets[0].columns[0].data[0] !== 123, bname)), [gx, gy]);

  log('deleting a window, and undo brings it back open');
  await ev(n => { const g = BP.app.project.windows.find(w => w.name === n); BP.app.commit('Delete', () => { BP.app.project.windows = BP.app.project.windows.filter(w => w !== g); }); }, gname);
  check('deleted: its frame is gone', (await frame(gname).count()) === 0 && (await page.locator('.mdiwin.active').count()) === 1);
  await ev(() => BP.app.undo());
  await page.waitForTimeout(150);
  check('undo brings the window back, open', (await frame(gname).count()) === 1);

  log('the workspace scrolls both ways, as far as the windows reach');
  await ev(() => BP.app.workspace.tile());
  await page.waitForTimeout(200);
  const placed = await ev(() => BP.app.project.windows.filter(w => w.geom && w.geom.open).map(w => [w.name, w.geom.x, w.geom.y, w.geom.w, w.geom.h]));
  await page.setViewportSize({ width: 900, height: 600 });
  await page.waitForTimeout(300);
  const sc = await ev(() => { const v = document.getElementById('view'), wins = BP.app.project.windows.filter(w => w.geom && w.geom.open && w.geom.state === 'normal');
    return { sw: v.scrollWidth, sh: v.scrollHeight, cw: v.clientWidth, ch: v.clientHeight, right: Math.max(...wins.map(w => w.geom.x + w.geom.w)), bottom: Math.max(...wins.map(w => w.geom.y + w.geom.h)), places: wins.map(w => [w.name, w.geom.x, w.geom.y, w.geom.w, w.geom.h]) }; });
  check('a smaller workspace leaves the windows where they were', JSON.stringify(sc.places.slice().sort()) === JSON.stringify(placed.slice().sort()), [placed, sc.places]);
  check('… and scrolls to all of them', sc.sw >= sc.right && sc.sh >= sc.bottom && sc.sw > sc.cw && sc.sh > sc.ch, sc);
  // dragging a window past the right edge scrolls the workspace, and the window follows
  await ev(() => BP.app.workspace.cascade());
  await page.waitForTimeout(150);
  const vb2 = await page.locator('#view').boundingBox(), t2 = await frame(gname).locator('.mdi-title .nm').boundingBox();
  await page.mouse.move(t2.x + 5, t2.y + 5); await page.mouse.down();
  await page.mouse.move(vb2.x + vb2.width - 6, t2.y + 5, { steps: 8 });
  await page.waitForTimeout(700);
  await page.mouse.up();
  const dragged = await ev(n => ({ sl: document.getElementById('view').scrollLeft, cw: document.getElementById('view').clientWidth, x: BP.app.project.windows.find(w => w.name === n).geom.x }), gname);
  check('dragging past the edge scrolls, and the window goes on', dragged.sl > 50 && dragged.x > dragged.cw - 300, dragged);
  // a drag on the empty background moves the view back
  const emptyAt = await ev(() => { const v = document.getElementById('view'), r = v.getBoundingClientRect(); for (let y = r.top + 10; y < r.top + v.clientHeight - 10; y += 15) for (let x = r.left + 10; x < r.left + v.clientWidth - 10; x += 15) { const el = document.elementFromPoint(x, y); if (el === v || (el && el.classList.contains('mdi-extent'))) return { x, y }; } return null; });
  if (emptyAt) {
    const sl0 = await ev(() => document.getElementById('view').scrollLeft);
    await page.mouse.move(emptyAt.x, emptyAt.y); await page.mouse.down(); await page.mouse.move(emptyAt.x + 120, emptyAt.y, { steps: 5 }); await page.mouse.up();
    const sl1 = await ev(() => document.getElementById('view').scrollLeft);
    check('a drag on the empty background moves the view', sl1 < sl0 - 60, [sl0, sl1]);
  } else check('a drag on the empty background moves the view (empty spot found)', false);
  // a window far away, shown from the explorer, is scrolled into view
  await ev(n => { const v = document.getElementById('view'); v.scrollTo(0, 0); const w = BP.app.project.windows.find(x => x.name === n); BP.app.workspace.hide(w.id); Object.assign(w.geom, { x: 2400, y: 1500 }); BP.app.showWindow(w.id); }, bname);
  await page.waitForTimeout(200);
  const far = await ev(n => { const v = document.getElementById('view'), r = v.getBoundingClientRect(), f = [...document.querySelectorAll('.mdiwin')].find(e => e.querySelector('.nm').textContent === n).getBoundingClientRect(); return { inView: f.left >= r.left - 1 && f.top >= r.top - 1 && f.left < r.left + v.clientWidth - 40 && f.top < r.top + v.clientHeight - 20, sl: v.scrollLeft, st: v.scrollTop }; }, bname);
  check('a window shown from the explorer is scrolled into view', far.inView && far.sl > 1000 && far.st > 500, far);
  // a maximized window fills the view, without scroll bars; restored, the workspace scrolls again
  await frame(bname).locator('.wb.max').click();
  await page.waitForTimeout(150);
  const mx = await ev(() => { const v = document.getElementById('view'); return { ov: getComputedStyle(v).overflow, sl: v.scrollLeft, st: v.scrollTop }; });
  check('maximized: no scroll bars', /hidden/.test(mx.ov) && mx.sl === 0 && mx.st === 0, mx);
  await frame(bname).locator('.wb.max').click();
  await page.waitForTimeout(150);
  check('restored: the workspace scrolls again', await ev(() => /auto/.test(getComputedStyle(document.getElementById('view')).overflow) && document.getElementById('view').scrollWidth > 2400));
  // minimized windows stay along the bottom of the part in view
  await ev(() => { document.getElementById('view').scrollTo(800, 600); });
  await frame(gname).locator('.wb.min').click().catch(() => {});
  await page.waitForTimeout(150);
  const mb = await ev(n => { const v = document.getElementById('view').getBoundingClientRect(), f = [...document.querySelectorAll('.mdiwin')].find(e => e.querySelector('.nm').textContent === n); const r = f.getBoundingClientRect(); return { top: r.top, vb: v.bottom, left: r.left, vl: v.left }; }, gname);
  check('minimized bars sit at the bottom of the view, wherever it is scrolled', mb.top > mb.vb - 80 && mb.top < mb.vb && mb.left >= mb.vl - 1 && mb.left < mb.vl + 300, mb);

  await browser.close();
  const real = errors.filter(e => !/favicon/.test(e));
  check('no page errors', real.length === 0, real);
  if (failed) { console.log('✗ browser (windows): ' + failed + ' failed, ' + passed + ' passed'); fails.forEach(f => console.log('  FAIL: ' + f)); process.exit(1); }
  console.log('✓ browser (windows): ' + passed + ' passed');
})().catch(e => { console.error(e); process.exit(1); });
