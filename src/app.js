/* BlueMolPlot — the application (BP.app): project, the windows of the workspace, the project explorer, menus and
 * shortcuts, undo, opening, importing, saving and exporting, the results log, and the matrix and notes windows. */
(function (BP) {
  'use strict';
  const VERSION = '0.2.2';
  BP.version = VERSION;
  const { $, h, icon, clear, toast, dialog, form } = BP.ui, D = BP.data, G = BP.graph, U = BP.util;
  const PREFS_KEY = 'blueplot.prefs', AUTOSAVE_KEY = 'blueplot.autosave';
  const KIND_ICON = { book: 'i-book', graph: 'i-graph', matrix: 'i-matrix', note: 'i-note' };
  const KIND_NAME = { book: 'Worksheet', graph: 'Graph', matrix: 'Matrix', note: 'Notes' };

  const app = {
    version: VERSION, project: null, file: null, dirty: false, views: new Map(), active: null,
    undoStack: [], redoStack: [], prefs: {}, propsAxis: null
  };
  BP.app = app;
  let ws = null;   // the workspace: the open windows (BP.Workspace), made at start
  /** The open windows, from the bottom to the top. */
  Object.defineProperty(app, 'tabs', { get: () => (ws ? ws.order : []) });
  Object.defineProperty(app, 'workspace', { get: () => ws });

  // ---------------------------------------------------------------- preferences
  function loadPrefs() { try { return Object.assign({ theme: 'dark', sparklines: true, showProps: true, comma: false, logMin: true }, JSON.parse(localStorage.getItem(PREFS_KEY) || '{}')); } catch (e) { return { theme: 'dark', sparklines: true, showProps: true }; } }
  app.savePrefs = () => { try { localStorage.setItem(PREFS_KEY, JSON.stringify(app.prefs)); } catch (e) { /* private mode */ } };
  function applyTheme() { document.documentElement.dataset.theme = app.prefs.theme === 'light' ? 'light' : 'dark'; }

  // ---------------------------------------------------------------- project and windows
  app.snapshot = () => D.stringify(app.project);
  function setProject(p, file) {
    for (const v of app.views.values()) if (v.destroy) v.destroy();
    app.views.clear();
    ws.reset();
    app.project = p;
    p.log = Array.isArray(p.log) ? p.log : [];
    app.file = file || null;
    app.dirty = false;
    app.undoStack = []; app.redoStack = [];
    app.active = null;
    renderLog();
    // the windows open where they were left; a project without places opens its first windows, tiled or cascaded
    const wanted = p.active;
    const placed = p.windows.filter(w => w.geom && w.geom.open).sort((a, b) => (a.geom.z || 0) - (b.geom.z || 0));
    const fresh = !p.windows.some(w => w.geom);
    const open = placed.length ? placed : fresh ? p.windows.slice(0, 8) : [];
    for (const w of open) ws.open(w.id, 'load');
    if (fresh && open.length > 1) { if (open.length <= 4) ws.tile(); else ws.cascade(); }
    const first = wanted && ws.isOpen(wanted) ? wanted : open.length ? open[open.length - 1].id : null;
    if (first) app.showWindow(first); else renderAll();
    app.dirty = false; updateTitle();
    if (p.warnings && p.warnings.length) toast(p.warnings.join(' '));
  }
  app.setProject = setProject;
  app.newProject = async () => {
    if (!(await confirmDiscard())) return;
    setProject(D.newProject('Untitled'));
  };
  async function confirmDiscard() {
    if (!app.dirty || !app.project.windows.length) return true;
    const r = await dialog({ title: 'Unsaved changes', body: h('div', 'The project “' + app.project.name + '” has changes that are not saved.'), buttons: [{ label: 'Cancel', value: null }, { label: 'Discard them', value: 'discard', danger: true }, { label: 'Save first', value: 'save', primary: true }] });
    if (r === 'save') return await app.saveProject();
    return r === 'discard';
  }
  const win = id => app.project.windows.find(w => w.id === id) || null;
  function viewOf(w) {
    if (!w) return null;
    let v = app.views.get(w.id);
    if (v) return v;
    if (w.kind === 'book') v = BP.SheetView(app, w);
    else if (w.kind === 'graph') v = BP.GraphView(app, w);
    else if (w.kind === 'matrix') v = MatrixView(w);
    else v = NoteView(w);
    app.views.set(w.id, v);
    return v;
  }
  const activeView = () => (app.active ? app.views.get(app.active) || null : null);
  app.activeView = activeView;
  /** Show a window in the workspace: opened if hidden, restored if minimized, brought to the front and active. */
  app.showWindow = id => { if (win(id)) ws.open(id, 'frame'); };
  /** Hide a window: it leaves the workspace and stays in the project (the explorer opens it again). */
  function closeTab(id) { if (ws.isOpen(id)) ws.hide(id); }
  app.closeTab = closeTab;
  app.hideWindow = closeTab;
  const subtitle = w => w.label || w.title || '';
  const describe = w => ({ icon: KIND_ICON[w.kind], name: w.name, sub: subtitle(w), tip: KIND_NAME[w.kind] + ' ' + w.name + (subtitle(w) ? ' — ' + subtitle(w) : '') });
  function makeWorkspace() {
    ws = BP.Workspace($('view'), {
      win, view: viewOf, describe,
      activated: (id, how, same) => {
        app.active = id;
        if (app.project) app.project.active = id;
        const v = activeView();
        if (!same) { renderTree(); renderProps(); updateTitle(); updateSelStats(); welcomeState(); }
        // a click inside a window gives the focus to what was clicked; otherwise the window's view takes it
        if (v && v.focus && how !== 'body' && how !== 'load') setTimeout(() => { if (app.active === id) v.focus(); }, 0);
      },
      shown: id => { const v = app.views.get(id); if (v) { v.stale = false; if (v.onShow) v.onShow(); } },
      hidden: () => { renderTree(); welcomeState(); },
      menu: (e, id) => { const w = win(id); if (w) BP.ui.contextMenu(e.clientX, e.clientY, windowItems(w)); },
      changed: () => { if (app.project && app.project.windows.length) app.markDirty(); }
    });
  }
  /** The welcome card shows while no window is open. */
  let welcomeEl = null;
  function welcomeState() {
    const none = !ws || !ws.order.length;
    if (none && !welcomeEl) { welcomeEl = welcome(); $('view').prepend(welcomeEl); }
    else if (!none && welcomeEl) { welcomeEl.remove(); welcomeEl = null; }
  }
  async function deleteWindow(id) {
    const w = win(id);
    if (!w) return;
    const used = w.kind === 'book' || w.kind === 'matrix' ? app.project.windows.filter(g => g.kind === 'graph' && JSON.stringify(g.layers).includes(id)).map(g => g.name) : [];
    if (!(await BP.ui.confirmBox('Delete ' + w.name, 'Delete the ' + KIND_NAME[w.kind].toLowerCase() + ' “' + w.name + '”?' + (used.length ? '\nIt is used by ' + used.join(', ') + ', whose plots of it will be empty.' : '') + '\n(Undo brings it back.)', 'Delete', true))) return;
    app.commit('Delete ' + w.name, () => { app.project.windows = app.project.windows.filter(x => x.id !== id); const v = app.views.get(id); if (v && v.destroy) v.destroy(); app.views.delete(id); });
  }

  // ---------------------------------------------------------------- undo and refresh
  /** Run fn as one undoable change. opts.snapshotBefore: a snapshot taken before (for drags). */
  app.commit = (label, fn, opts) => {
    const snap = opts && opts.snapshotBefore !== undefined ? opts.snapshotBefore : app.snapshot();
    try { fn(); if (BP.analysis && BP.analysis.refits) BP.analysis.refits(app); }   // fits kept with the project follow their data
    catch (e) { report(e); restore(snap, true); toast(e.message || String(e), 'error'); return false; }
    app.undoStack.push({ label, snap });
    let total = 0;
    for (let i = app.undoStack.length - 1; i >= 0; i--) { total += app.undoStack[i].snap.length; if (total > 150e6 || app.undoStack.length - i > 50) { app.undoStack.splice(0, i + 1); break; } }
    app.redoStack = [];
    app.markDirty();
    refreshAfterChange();
    BP.ui.status(label);
    return true;
  };
  function restore(snap, quiet) {
    // windows keep their places: an undo brings back data, not the window positions of that moment
    const places = new Map(app.project.windows.map(w => [w.id, w.geom]));
    const p = D.revive(JSON.parse(snap));
    p.log = Array.isArray(p.log) ? p.log : [];
    for (const w of p.windows) if (places.get(w.id)) w.geom = places.get(w.id);
    for (const v of app.views.values()) if (v.destroy) v.destroy();
    app.views.clear();
    app.project = p;
    const order = p.windows.filter(w => w.geom && w.geom.open).sort((a, b) => (a.geom.z || 0) - (b.geom.z || 0)).map(w => w.id);
    ws.sync(order);
    if (!p.windows.some(w => w.id === app.active) || !ws.isOpen(app.active)) app.active = ws.order[ws.order.length - 1] || null;
    if (app.active) ws.activate(app.active, 'load');
    if (!quiet) refreshAfterChange(true);
  }
  app.undo = () => {
    const u = app.undoStack.pop();
    if (!u) { BP.ui.status('Nothing to undo'); return; }
    app.redoStack.push({ label: u.label, snap: app.snapshot() });
    restore(u.snap);
    app.markDirty();
    BP.ui.status('Undone: ' + u.label);
  };
  app.redo = () => {
    const r = app.redoStack.pop();
    if (!r) { BP.ui.status('Nothing to redo'); return; }
    app.undoStack.push({ label: r.label, snap: app.snapshot() });
    restore(r.snap);
    app.markDirty();
    BP.ui.status('Redone: ' + r.label);
  };
  function refreshAfterChange(rebuild) {
    // every window in sight follows the change (a graph next to its worksheet updates as you type); the others
    // are redrawn when they are shown again
    ws.sync();
    if (app.active && !win(app.active)) app.active = null;
    if (app.active && !ws.isOpen(app.active)) ws.open(app.active, 'frame');   // a window made by the change
    else if ((!app.active || !ws.active()) && ws.order.length) ws.activate(app.active && ws.isOpen(app.active) ? app.active : ws.order[ws.order.length - 1], 'frame');
    for (const [id, v] of app.views) {
      if (!ws.isVisible(id)) { v.stale = true; continue; }
      if (rebuild && v.onShow) v.onShow(); else if (v.render) v.render();
      v.stale = false;
    }
    ws.describeAll();
    renderTree(); renderProps(); renderLog(); updateTitle(); updateSelStats(); welcomeState();
  }
  app.refresh = refreshAfterChange;
  app.markDirty = () => { app.dirty = true; updateTitle(); scheduleAutosave(); };
  function updateTitle() { if (BP.native.setUnsaved) BP.native.setUnsaved(app.dirty && !!(app.project && app.project.windows.length)); document.title = (app.dirty ? '• ' : '') + (app.project ? app.project.name : '') + ' — BlueMolPlot'; }
  function renderAll() {
    renderTree(); renderProps(); updateTitle(); updateSelStats(); welcomeState();
  }

  // ---------------------------------------------------------------- explorer and window menus
  /** Duplicate a window: the copy opens a step lower and to the right of the original. */
  function duplicate(w) {
    let c;
    app.commit('Duplicate ' + w.name, () => { c = D.duplicateWindow(app.project, w); if (c.geom) c.geom = Object.assign({}, c.geom, { x: c.geom.x + 26, y: c.geom.y + 26, open: false, state: 'normal' }); });
    if (c) app.showWindow(c.id);
  }
  function windowItems(w) {
    const open = ws.isOpen(w.id), st = ws.stateOf(w.id);
    return [
      { label: open ? 'Show' : 'Open', act: () => app.showWindow(w.id) },
      { label: 'Rename…', act: () => renameWindow(w) },
      { label: 'Duplicate', act: () => duplicate(w) },
      { label: 'Move to folder', items: app.project.folders.map(f => ({ label: f.id === 'root' ? app.project.name : f.name, checked: () => w.folder === f.id, act: () => app.commit('Move to folder', () => { w.folder = f.id; }) })) },
      { sep: true },
      w.kind === 'graph' ? { label: 'Export…', act: () => app.exportGraph(w) } : w.kind === 'book' ? { label: 'Export sheet…', act: () => exportSheet(w) } : null,
      open ? { label: st === 'min' ? 'Restore' : 'Minimize', act: () => (st === 'min' ? ws.restore(w.id) : ws.minimize(w.id)) } : null,
      open ? { label: st === 'max' ? 'Restore size' : 'Maximize', act: () => ws.toggleMax(w.id) } : null,
      { label: 'Hide', act: () => closeTab(w.id), disabled: !open },
      { label: 'Delete…', act: () => deleteWindow(w.id) }
    ];
  }
  async function renameWindow(w) {
    const v = await BP.ui.promptBox('Rename', 'Name', w.name);
    if (v && v.trim()) app.commit('Rename', () => { const n = v.trim(); if (app.project.windows.some(x => x !== w && x.name === n)) throw new Error('Another window is already called “' + n + '”.'); w.name = n; });
  }
  const openFolders = new Set(['root']);
  function renderTree() {
    const tree = $('tree');
    clear(tree);
    const p = app.project;
    const folderNode = f => {
      const kids = p.folders.filter(x => x.parent === f.id), wins = p.windows.filter(w => w.folder === f.id), open = openFolders.has(f.id) || f.id === 'root';
      const node = h('div.node.folder', h('span.tw', open ? '▾' : '▸'), icon('i-folder'), h('span.nm', f.id === 'root' ? p.name : f.name, h('small', String(wins.length))));
      node.addEventListener('click', () => { if (f.id === 'root') return; if (openFolders.has(f.id)) openFolders.delete(f.id); else openFolders.add(f.id); renderTree(); });
      node.addEventListener('dblclick', () => { if (f.id === 'root') renameProject(); });
      node.addEventListener('contextmenu', e => { e.preventDefault(); BP.ui.contextMenu(e.clientX, e.clientY, [
        { label: 'New folder', act: () => newFolder(f.id) },
        f.id === 'root' ? { label: 'Rename the project…', act: renameProject } : { label: 'Rename…', act: async () => { const v = await BP.ui.promptBox('Rename folder', 'Name', f.name); if (v && v.trim()) app.commit('Rename folder', () => { f.name = v.trim(); }); } },
        f.id === 'root' ? null : { label: 'Delete folder (keep its windows)', act: () => app.commit('Delete folder', () => { for (const w of p.windows) if (w.folder === f.id) w.folder = f.parent || 'root'; for (const x of p.folders) if (x.parent === f.id) x.parent = f.parent || 'root'; p.folders = p.folders.filter(x => x !== f); }) }
      ]); });
      dropTarget(node, f.id);
      const box = h('div.kids' + (open ? '' : '.closed'));
      for (const k of kids) box.appendChild(folderNode(k));
      for (const w of wins) {
        const n = h('div.node.k-' + w.kind + (w.id === app.active ? '.active' : '') + (ws.isOpen(w.id) ? '' : '.hid'), { draggable: true, title: KIND_NAME[w.kind] + (subtitle(w) ? ': ' + subtitle(w) : '') + (ws.isOpen(w.id) ? '' : ' (hidden: click to open)') }, h('span.tw'), icon(KIND_ICON[w.kind]), h('span.nm', w.name, subtitle(w) ? h('small', subtitle(w)) : null));
        n.addEventListener('click', () => app.showWindow(w.id));
        n.addEventListener('dblclick', () => renameWindow(w));
        n.addEventListener('contextmenu', e => { e.preventDefault(); BP.ui.contextMenu(e.clientX, e.clientY, windowItems(w)); });
        n.addEventListener('dragstart', e => { e.dataTransfer.setData('text/x-blueplot-window', w.id); e.dataTransfer.effectAllowed = 'move'; });
        box.appendChild(n);
      }
      return h('div', node, box);
    };
    tree.appendChild(folderNode(p.folders.find(f => f.id === 'root')));
  }
  function dropTarget(node, folderId) {
    node.addEventListener('dragover', e => { if (e.dataTransfer.types.includes('text/x-blueplot-window')) { e.preventDefault(); node.classList.add('drop'); } });
    node.addEventListener('dragleave', () => node.classList.remove('drop'));
    node.addEventListener('drop', e => { node.classList.remove('drop'); const id = e.dataTransfer.getData('text/x-blueplot-window'); if (!id) return; e.preventDefault(); e.stopPropagation(); app.commit('Move to folder', () => { const w = win(id); if (w) w.folder = folderId; }); });
  }
  async function newFolder(parent) { const v = await BP.ui.promptBox('New folder', 'Name', 'Folder'); if (v && v.trim()) app.commit('New folder', () => { const f = D.newFolder(app.project, v.trim(), parent || 'root'); openFolders.add(f.id); }); }
  async function renameProject() { const v = await BP.ui.promptBox('Rename the project', 'Name', app.project.name); if (v && v.trim()) app.commit('Rename project', () => { app.project.name = v.trim(); }); }

  // ---------------------------------------------------------------- new windows
  const created = (label, make) => { let w; if (app.commit(label, () => { w = make(); })) app.showWindow(w.id); return w; };
  app.newBook = () => created('New worksheet', () => D.newBook(app.project, { ncols: 2 }));
  app.newMatrix = () => created('New matrix', () => { const m = D.newMatrix(app.project, { nx: 21, ny: 21, x0: -2, x1: 2, y0: -2, y1: 2 }); D.matrixFromFormula(m, 'exp(-(x^2 + y^2))'); return m; });
  app.newNote = () => created('New notes', () => D.newNote(app.project, {}));
  app.newGraph = () => created('New graph', () => G.newGraph(app.project, {}));

  // ---------------------------------------------------------------- selection, properties, status
  let propsTimer = 0;
  app.selectionChanged = () => { clearTimeout(propsTimer); propsTimer = setTimeout(renderProps, 60); updateSelStats(); };
  function renderProps() {
    const v = activeView();
    $('props-title').textContent = v ? (KIND_NAME[v.kind] + ' properties') : 'Properties';
    BP.props.render($('props-body'), v, app);
  }
  app.renderProps = renderProps;
  app.focusProps = key => { if (!app.prefs.showProps) toggleProps(true); renderProps(); setTimeout(() => BP.props.focus($('props-body'), key), 30); };
  function updateSelStats() {
    const v = activeView(), el = $('status-sel');
    clear(el);
    if (!v || v.kind !== 'book') return;
    const s = v.selectionStats();
    if (!s) return;
    const fmt = x => U.fmt(x, 6);
    el.append('N ', h('b', String(s.n)), '  Mean ', h('b', fmt(s.mean)), '  SD ', h('b', fmt(s.sd)), '  Sum ', h('b', fmt(s.sum)), '  Min ', h('b', fmt(s.min)), '  Max ', h('b', fmt(s.max)));
  }
  app.note = msg => { toast(msg); BP.ui.status(msg); };
  /** What the user is working on: { view, book, sheet, cols, rows } or { view, graph, layerIndex } or { view, matrix }. */
  app.ctx = () => {
    const v = activeView();
    if (!v) return {};
    if (v.kind === 'book') return { view: v, book: v.book, sheet: v.sheet(), cols: v.selectedColumns(), rows: v.selectedRows(), sel: v.selection() };
    if (v.kind === 'graph') return { view: v, graph: v.graph, layerIndex: v.graph.activeLayer || 0 };
    if (v.kind === 'matrix') return { view: v, matrix: v.matrix };
    return { view: v };
  };
  /** Programming errors go to the console as errors; messages for the user (wrong selection…) only as warnings. */
  function report(e) { if (e instanceof TypeError || e instanceof ReferenceError || e instanceof RangeError || e instanceof SyntaxError) console.error(e); else console.warn(e && e.message ? e.message : e); }
  app.run = name => {
    BP.ui.closeMenus();
    try { const r = BP.analysis.run(name, app); if (r && r.catch) r.catch(e => { report(e); toast(e.message || String(e), 'error'); }); }
    catch (e) { report(e); toast(e.message || String(e), 'error'); }
  };
  app.setColumnValues = (book, sheet, col) => { BP.analysis.setColumnValues(app, book, sheet, col).catch(e => toast(e.message, 'error')); };

  // ---------------------------------------------------------------- results log
  app.log = (title, blocks, source) => {
    app.project.log.push({ time: new Date().toISOString(), title, source: source || '', blocks });
    if (app.prefs.logMin) { app.prefs.logMin = false; app.savePrefs(); applyLayout(); }
    renderLog(true);
  };
  function renderLog(scroll) {
    const body = $('logbody'), entries = (app.project && app.project.log) || [];
    clear(body);
    $('log-count').textContent = entries.length ? '(' + entries.length + ')' : '';
    if (!entries.length) { body.appendChild(h('div.dim', 'Results of analyses and statistics appear here (and are saved with the project).')); return; }
    for (const e of entries) {
      const el = h('div.entry', h('h4', e.title, h('time', new Date(e.time).toLocaleString() + (e.source ? ' · ' + e.source : ''))));
      for (const b of e.blocks || []) {
        if (b.t === 'text') el.appendChild(h('div' + (b.cls === 'conc' ? '.conc' : '.txt' + (b.cls === 'warn' ? '.warn' : '')), b.text));
        else if (b.t === 'kv') el.appendChild(h('table.res', b.rows.map(r => h('tr', h('td', r[0]), h('td', r[1])))));
        else if (b.t === 'table') el.appendChild(h('table.res', h('tr', b.head.map(x => h('th', x))), b.rows.map(r => h('tr', r.map(x => h('td', x))))));
      }
      body.appendChild(el);
    }
    if (scroll && body.lastChild) body.scrollTop = body.lastChild.offsetTop - body.offsetTop - 4;
  }
  function logText() {
    return (app.project.log || []).map(e => '== ' + e.title + ' (' + e.time + (e.source ? ', ' + e.source : '') + ')\n' + (e.blocks || []).map(b => b.t === 'text' ? b.text : b.t === 'kv' ? b.rows.map(r => r.join('\t')).join('\n') : [b.head].concat(b.rows).map(r => r.join('\t')).join('\n')).join('\n')).join('\n\n');
  }

  // ---------------------------------------------------------------- plotting
  const PLOT_GROUPS = [
    ['Lines and symbols', [['line', 'pt-line'], ['scatter', 'pt-scatter'], ['linesymbol', 'pt-linesymbol'], ['spline', 'pt-spline'], ['step', 'pt-step'], ['stem', 'pt-stem'], ['band', 'pt-band'], ['bubble', 'pt-bubble'], ['cscatter', 'pt-cscatter'], ['vector', 'pt-vector']]],
    ['Bars, areas and pies', [['column', 'pt-column'], ['column:stack', 'pt-stack', 'Stacked columns'], ['column:percent', 'pt-stack', 'Stacked to 100 %'], ['bar', 'pt-bar'], ['floating', 'pt-floating'], ['area', 'pt-area'], ['area:stack', 'pt-area', 'Stacked areas'], ['pie', 'pt-pie'], ['doughnut', 'pt-doughnut']]],
    ['Statistics', [['histogram', 'pt-histogram'], ['box', 'pt-box'], ['violin', 'pt-violin'], ['interval', 'pt-interval'], ['kde', 'pt-kde'], ['ecdf', 'pt-ecdf'], ['qq', 'pt-qq']]],
    ['Contour, maps and 3D', [['heatmap', 'pt-heatmap'], ['contour', 'pt-contour'], ['surface', 'pt-surface'], ['bar3d', 'pt-column'], ['scatter3d', 'pt-scatter3d'], ['line3d', 'pt-line3d']]],
    ['Specialised', [['polar', 'pt-polar'], ['radar', 'pt-radar'], ['ternary', 'pt-ternary']]],
    ['Several panels', [['line:vertical', 'pt-panels', 'Stacked panels (shared X)'], ['line:grid', 'pt-grid4', 'Grid of panels'], ['line:doubleY', 'pt-doubley', 'Double Y axis'], ['linesymbol:inset', 'pt-inset', 'With an inset']]]
  ];
  const typeName = (id, label) => label || (BP.plottypes.TYPES[id.split(':')[0]] || { name: id }).name;
  app.plot = (spec, opts) => {
    BP.ui.closeMenus();
    const [type, mode] = spec.split(':');
    const c = app.ctx();
    try {
      if (c.matrix) { if (['heatmap', 'contour', 'surface', 'bar3d'].includes(type)) return app.plotMatrix(c.matrix, type); throw new Error('A matrix can be plotted as a heat map, contour, 3D surface or 3D bars.'); }
      if (!c.sheet) throw new Error('Select the columns to plot in a worksheet first.');
      const o = Object.assign({}, opts);
      if (mode === 'stack' || mode === 'percent') { if (type === 'area') o.areaMode = mode; else o.barMode = mode; }
      if (['vertical', 'grid', 'doubleY', 'inset'].includes(mode)) o.layout = mode;
      let g;
      app.commit('Plot ' + typeName(type), () => { g = BP.make.plotColumns(app.project, c.sel, type, o); });
      if (g) app.showWindow(g.id);
    } catch (e) { toast(e.message, 'error'); }
  };
  app.plotMatrix = (m, type) => { let g; app.commit('Plot ' + m.name, () => { g = BP.make.plotMatrix(app.project, m, type); }); if (g) app.showWindow(g.id); };
  app.plotItems = () => PLOT_GROUPS.map(([grp, list]) => ({ label: grp, items: list.map(([id, ic, label]) => ({ label: typeName(id, label), icon: ic, act: () => app.plot(id) })) })).concat([{ sep: true }, { label: 'Function y = f(x)…', icon: 'pt-function', act: plotFunction }, { label: 'Plot gallery…', act: plotGallery }]);
  app.plotMenu = anchor => { const r = anchor.getBoundingClientRect(); BP.ui.contextMenu(r.left, r.bottom + 4, app.plotItems()); };
  async function plotGallery() {
    const g = h('div.gallery');
    let chosen = null;
    for (const [grp, list] of PLOT_GROUPS) {
      g.appendChild(h('div.gh', grp));
      for (const [id, ic, label] of list) { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 32 22'); const u = document.createElementNS('http://www.w3.org/2000/svg', 'use'); u.setAttribute('href', '#' + ic); s.appendChild(u); g.appendChild(h('button', { type: 'button', onclick: () => { chosen = id; BP.ui.$('dlg').close(); } }, s, typeName(id, label))); }
    }
    await dialog({ title: 'Plot the selected columns', body: g, wide: true, buttons: [{ label: 'Cancel', value: null }] });
    if (chosen) app.plot(chosen);
  }
  async function plotFunction() {
    const f = form([{ key: 'fn', label: 'y =', type: 'text', mono: true, value: 'sin(x)*exp(-x/10)' }, { key: 'a', label: 'From x =', type: 'number', value: 0 }, { key: 'b', label: 'To x =', type: 'number', value: 20 }, { key: 'n', label: 'Points', type: 'number', value: 500, step: 1 },
      { key: 'into', label: 'Add to the active graph', type: 'check', value: !!(app.ctx().graph), show: () => !!app.ctx().graph }]);
    const r = await dialog({ title: 'Plot a function', body: f.el, buttons: [{ label: 'Cancel', value: null }, { label: 'Plot', value: 'ok', primary: true }], validate: () => { try { BP.formula.makeFunction(f.values().fn, ['x']); return ''; } catch (e) { return e.message; } } });
    if (r !== 'ok') return;
    const v = f.values(), c = app.ctx();
    let g;
    app.commit('Plot function', () => {
      if (v.into && c.graph) { c.graph.layers[c.layerIndex].plots.push(G.newPlot('function', { fn: v.fn, range: [v.a, v.b], n: v.n || 500 })); g = c.graph; }
      else g = BP.make.plotFunction(app.project, v.fn, v.a, v.b, { n: v.n || 500 });
    });
    if (g) app.showWindow(g.id);
  }
  /** Add columns to a graph layer. */
  app.addDataToGraph = async (g, li) => {
    li = li === undefined ? g.activeLayer || 0 : li;
    const books = app.project.windows.filter(w => w.kind === 'book');
    if (!books.length) { toast('There is no worksheet to take data from.', 'error'); return; }
    const sheets = books.flatMap(b => b.sheets.map(s => [b.id + '/' + s.id, b.name + ' › ' + s.name]));
    const colOpts = key => { const [bid, sid] = key.split('/'); const s = D.sheetOf(app.project, bid, sid); return s ? s.columns.map(c => [c.id, c.name + (c.longName ? ' — ' + c.longName : '') + ' (' + c.role + ')']) : []; };
    const L = g.layers[li], types = ['line', 'scatter', 'linesymbol', 'column', 'area', 'spline', 'step', 'stem', 'histogram', 'box', 'kde'];
    const f = form([{ key: 'sheet', label: 'From', type: 'select', options: sheets }, { key: 'cols', label: 'Columns', type: 'checks', options: colOpts(sheets[0][0]) },
      { key: 'type', label: 'As', type: 'select', options: types.map(t => [t, BP.plottypes.TYPES[t].name]), value: L.plots[0] && types.includes(L.plots[0].type) ? L.plots[0].type : 'line' },
      { key: 'axis', label: 'Axis', type: 'select', options: [['y', 'Left Y'], ['y2', 'Right Y']] },
      { type: 'note', text: 'Tick the Y columns (and an X column); the columns’ roles decide what is X, Y and error bars, as when plotting from the sheet.' }]);
    f.onChange(k => { if (k === 'sheet') { const el = f.field('cols'); clear(el); for (const [v, l] of colOpts(f.values().sheet)) el.appendChild(h('label', h('input', { type: 'checkbox', value: v }), l)); } });
    const r = await dialog({ title: 'Add data to layer ' + (li + 1), body: f.el, buttons: [{ label: 'Cancel', value: null }, { label: 'Add', value: 'ok', primary: true }], validate: () => (f.values().cols.length ? '' : 'Tick at least one column.') });
    if (r !== 'ok') return;
    const v = f.values(), [bid, sid] = v.sheet.split('/');
    app.commit('Add data', () => { const n = BP.make.addToGraph(app.project, g, li, { book: bid, sheet: sid, cols: v.cols }, v.type, v.axis); if (!n) throw new Error('Nothing to add: tick a Y column.'); for (const a of Object.values(L.axes)) a.auto = true; });
  };

  // ---------------------------------------------------------------- context menus
  app.columnMenu = (x, y, view) => {
    const cols = view.selectedColumns(), sheet = view.sheet();
    const setRole = r => app.commit('Set as ' + D.ROLE_NAMES[r], () => { for (const c of cols) c.role = r; });
    BP.ui.contextMenu(x, y, [
      { label: 'Set as', items: D.ROLES.map(r => ({ label: D.ROLE_NAMES[r], act: () => setRole(r) })) },
      { label: 'Set column values (formula)…', icon: 'i-fx', act: () => app.setColumnValues(view.book, sheet, cols[0]) },
      { label: 'Fill…', act: () => app.run('fillSeries') },
      { label: 'Properties…', act: () => app.columnProperties(view.book, sheet, cols[0]) },
      { sep: true },
      { label: 'Plot', items: app.plotItems() },
      { label: 'Statistics', act: () => app.run('statsColumns') },
      { label: 'Sort ascending', act: () => app.commit('Sort', () => D.sortSheet(sheet, [{ col: cols[0] }])) },
      { label: 'Sort descending', act: () => app.commit('Sort', () => D.sortSheet(sheet, [{ col: cols[0], desc: true }])) },
      { sep: true },
      { label: 'Insert a column before', act: () => app.commit('Insert column', () => D.addColumn(sheet, {}, sheet.columns.indexOf(cols[0]))) },
      { label: 'Add a column at the end', act: () => app.commit('Add column', () => D.addColumn(sheet, {})) },
      { label: 'Delete ' + (cols.length > 1 ? cols.length + ' columns' : 'column ' + cols[0].name), act: () => app.commit('Delete columns', () => { D.deleteColumns(sheet, cols.map(c => c.id)); D.recalc(sheet); }) },
      { label: 'Copy', kbd: 'Ctrl+C', act: () => view.copy() }
    ]);
  };
  app.columnProperties = async (book, sheet, c) => {
    const f = form([{ key: 'name', label: 'Short name', type: 'text', value: c.name }, { key: 'longName', label: 'Long name', type: 'text', value: c.longName }, { key: 'units', label: 'Units', type: 'text', value: c.units },
      { key: 'comments', label: 'Comments', type: 'text', value: c.comments }, { key: 'role', label: 'Role', type: 'select', options: D.ROLES.map(r => [r, D.ROLE_NAMES[r]]), value: c.role },
      { key: 'type', label: 'Type', type: 'select', options: [['num', 'Numbers'], ['text', 'Text'], ['date', 'Date and time']], value: c.type },
      { key: 'digits', label: 'Digits shown', type: 'number', value: c.digits || '', placeholder: 'automatic' }, { key: 'formula', label: 'Formula F(x)', type: 'text', mono: true, value: c.formula || '' }]);
    const r = await dialog({ title: 'Column ' + c.name, body: f.el, buttons: [{ label: 'Cancel', value: null }, { label: 'OK', value: 'ok', primary: true }],
      validate: () => { const v = f.values(); if (!/^[A-Za-z_]\w*$/.test(v.name)) return 'The short name must start with a letter and use letters, digits or _.'; if (sheet.columns.some(x => x !== c && x.name === v.name)) return 'Another column is called ' + v.name + '.'; return ''; } });
    if (r !== 'ok') return;
    const v = f.values();
    app.commit('Column properties', () => {
      Object.assign(c, { name: v.name, longName: v.longName, units: v.units, comments: v.comments, role: v.role, digits: v.digits > 0 ? v.digits | 0 : 0 });
      D.setType(c, v.type);
      c.formula = v.formula.trim();
      const res = D.recalc(sheet);
      if (res.errors[c.name]) app.note('Formula: ' + res.errors[c.name]);
    });
  };
  app.deleteSheet = (book, i) => app.commit('Delete sheet', () => { book.sheets.splice(i, 1); book.activeSheet = Math.min(book.activeSheet, book.sheets.length - 1); });
  app.graphMenu = (x, y, view, hit, p) => {
    const g = view.graph, items = [];
    if (hit.kind === 'point') {
      const L = g.layers[hit.layer], pl = L.plots[hit.plot];
      view.select({ kind: 'plot', layer: hit.layer, id: pl.id });
      items.push({ head: BP.plottypes.plotName(app.project, pl) },
        { label: 'Properties', act: () => app.focusProps('plot') },
        { label: 'Fit a curve…', icon: 'i-fit', act: () => app.run('fitNonlinear') }, { label: 'Linear fit', act: () => app.run('fitLinear') }, { label: 'Find peaks…', act: () => app.run('peaks') }, { label: 'Smooth…', act: () => app.run('smooth') },
        { label: 'Go to the data', act: () => goToData(pl, hit.index) },
        { label: 'Hide', act: () => app.commit('Hide plot', () => { pl.visible = false; }) },
        { label: 'Remove from the graph', act: () => app.commit('Remove plot', () => { L.plots.splice(hit.plot, 1); }) },
        { sep: true });
    } else if (hit.kind === 'annotation') {
      view.select({ kind: 'annotation', layer: hit.layer, page: !!hit.page, index: hit.index });
      items.push({ label: 'Edit…', act: () => { const a = hit.page ? g.annotations[hit.index] : g.layers[hit.layer].annotations[hit.index]; if (a.type === 'text') view.editText(a); else app.focusProps('annotation'); } }, { label: 'Delete', act: () => view.deleteSelected() }, { sep: true });
    } else if (hit.kind === 'axis') {
      view.select({ kind: 'axis', layer: hit.layer, axis: hit.axis });
      const a = g.layers[hit.layer].axes[hit.axis];
      items.push({ label: 'Axis properties', act: () => app.focusProps('axis') }, { label: 'Logarithmic', checked: () => a.scale === 'log10', act: () => app.commit('Axis scale', () => { a.scale = a.scale === 'log10' ? 'linear' : 'log10'; a.auto = true; }) }, { label: 'Reverse', checked: () => a.reverse, act: () => app.commit('Reverse axis', () => { a.reverse = !a.reverse; }) }, { label: 'Grid lines', checked: () => !!a.grid, act: () => app.commit('Grid', () => { a.grid = !a.grid; }) }, { sep: true });
    } else if (hit.kind === 'legend') items.push({ label: 'Legend settings', act: () => app.focusProps('legend') }, { label: 'Hide the legend', act: () => app.commit('Hide legend', () => { g.layers[hit.layer].legend.show = false; }) }, { sep: true });
    const li = hit.layer !== undefined ? hit.layer : g.activeLayer;
    const L = g.layers[li] || g.layers[0];
    items.push(
      { label: 'Rescale', kbd: 'Ctrl+R', act: () => view.rescale(li) },
      { label: 'Add data…', act: () => app.addDataToGraph(g, li) },
      { label: 'Add text here', act: () => { view.setTool('text'); toast('Click where the text goes.'); } },
      { label: 'Show the legend', checked: () => L.legend.show, act: () => app.commit('Legend', () => { L.legend.show = !L.legend.show; }) },
      { label: 'Theme', items: Object.entries(G.THEMES).map(([k, t]) => ({ label: t.name, checked: () => g.page.theme === k, act: () => app.commit('Theme', () => G.applyTheme(g, k)) })) },
      { sep: true },
      { label: 'Export…', kbd: 'Ctrl+E', act: () => app.exportGraph(g) },
      { label: 'Copy as a picture', act: () => app.copyGraph(g) },
      { label: 'Page settings', act: () => app.focusProps('page') });
    BP.ui.contextMenu(x, y, items);
    void p;
  };
  function goToData(pl, index) {
    const ref = pl.data && (pl.data.y || (pl.data.cols && pl.data.cols[0]));
    if (!ref) return;
    const b = win(ref.book);
    if (!b) return;
    const si = b.sheets.findIndex(s => s.id === ref.sheet);
    if (si >= 0) b.activeSheet = si;
    app.showWindow(b.id);
    const v = app.views.get(b.id), ci = b.sheets[b.activeSheet].columns.findIndex(c => c.id === ref.col);
    if (v && ci >= 0) v.goTo(Math.max(0, index || 0), ci);
  }

  // ---------------------------------------------------------------- files: open, import, save, export
  const PROJECT_EXT = 'bplot';
  async function readFile(fileOrHandle) {
    if (fileOrHandle.read) return { name: fileOrHandle.name, bytes: await fileOrHandle.read(), fileId: fileOrHandle.fileId };
    return { name: fileOrHandle.name, bytes: new Uint8Array(await fileOrHandle.arrayBuffer()) };
  }
  const isProject = (name, bytes) => /\.(bplot|blueplot)$/i.test(name) || (/\.json(\.gz)?$/i.test(name) && /"format"\s*:\s*"blueplot-project"/.test(new TextDecoder().decode((BP.zip.isGzip(bytes) ? BP.zip.gunzip(bytes) : bytes).subarray(0, 400))));
  /** Open files: a project replaces the current one; data files are imported as new worksheets. */
  app.openFiles = async (files, opts) => {
    const list = Array.from(files || []);
    for (const f of list) {
      let rd;
      try { rd = await readFile(f); } catch (e) { toast('Could not read ' + f.name + ': ' + e.message, 'error'); continue; }
      // an analysis template: a fresh copy of it joins the project
      if (BP.batch && BP.batch.isTemplate(rd.name, rd.bytes)) {
        try { BP.batch.openTemplate(app, rd.name, rd.bytes); } catch (e) { report(e); toast(rd.name + ': ' + (e.message || String(e)), 'error'); }
        continue;
      }
      if (isProject(rd.name, rd.bytes)) {
        if (!(await confirmDiscard())) return;
        try { setProject(D.parseProject(rd.bytes), { name: rd.name, fileId: rd.fileId || null, handle: f.handle || null }); toast('Opened ' + rd.name, 'ok'); }
        catch (e) { toast(rd.name + ': ' + e.message, 'error'); }
        continue;
      }
      const other = foreignProject(rd.name, rd.bytes);
      if (other) {
        if (!(await confirmDiscard())) return;
        try {
          const p = other.read();
          fitToView(p);
          setProject(p, null);
          app.dirty = true; updateTitle();
          reportImport(rd.name, p);
        } catch (e) {
          report(e);
          toast(rd.name + ': ' + (e.message || String(e)), 'error', 9000);
          app.log('Could not open ' + rd.name + ' (' + other.kind + ')', [{ t: 'text', text: e.message || String(e) }]);
        }
        continue;
      }
      // JPEG, GIF and WebP pictures: decoded by the browser
      if (BP.image && BP.image.needsBrowser(rd.bytes)) {
        try { const px = await decodeInBrowser(rd.bytes); importBytes(rd.name, rd.bytes, Object.assign({}, opts, { pixels: px, format: 'image' })); }
        catch (e) { toast(rd.name + ': ' + (e.message || 'the picture could not be decoded'), 'error'); }
        continue;
      }
      importBytes(rd.name, rd.bytes, opts);
    }
  };
  /** The pixels of a picture the browser can decode: { w, h, rgba }. */
  async function decodeInBrowser(bytes) {
    const bmp = await createImageBitmap(new Blob([bytes]));
    const cv = document.createElement('canvas');
    cv.width = bmp.width; cv.height = bmp.height;
    const g = cv.getContext('2d');
    g.drawImage(bmp, 0, 0);
    return { w: bmp.width, h: bmp.height, rgba: g.getImageData(0, 0, bmp.width, bmp.height).data };
  }
  app.readFile = f => readFile(f);
  app.decodeImage = async bytes => (BP.image.needsBrowser(bytes) ? (px => BP.image.fromSamples(px.w, px.h, 4, px.rgba, 255, 8))(await decodeInBrowser(bytes)) : BP.image.decode(bytes));
  /** Windows of another program's project keep their places, made for that program's screen: when they reach past this
   *  workspace, they move closer together and shrink (not below a usable size) so that they fit. */
  function fitToView(p) {
    const v = $('view');
    if (!v) return;
    const W = v.clientWidth - 6, H = v.clientHeight - 6;
    const open = p.windows.filter(w => w.geom && w.geom.open && w.geom.w > 0 && w.geom.state !== 'max');
    if (!open.length || W < 300 || H < 200) return;
    const right = Math.max(...open.map(w => w.geom.x + w.geom.w)), bottom = Math.max(...open.map(w => w.geom.y + w.geom.h));
    const k = Math.min(1, W / right, H / bottom);
    if (k >= 0.99) return;
    for (const w of p.windows) {
      const g = w.geom;
      if (!g || !(g.w > 0)) continue;
      g.x = Math.round(g.x * k); g.y = Math.round(g.y * k);
      // not below a size where the window's content still shows (a graph's toolbar takes two rows)
      const minW = w.kind === 'graph' ? 380 : 320, minH = w.kind === 'graph' ? 320 : 220;
      g.w = Math.min(W, Math.max(minW, Math.round(g.w * k))); g.h = Math.min(H, Math.max(minH, Math.round(g.h * k)));
      g.x = Math.max(0, Math.min(g.x, W - g.w)); g.y = Math.max(0, Math.min(g.y, H - g.h));
    }
  }
  /** Projects of other programs that open as a whole project: QtiPlot (.qti, .qti.gz) and Origin (.opj, .opju). */
  function foreignProject(name, bytes) {
    const unz = () => (BP.zip.isGzip(bytes) ? BP.zip.gunzip(bytes) : bytes);
    if (/\.qti(\.gz)?$/i.test(name) || (BP.qtiplot && BP.qtiplot.isQti(new TextDecoder().decode(unz().subarray(0, 80))))) return { kind: 'QtiPlot', read: () => BP.qtiplot.parse(new TextDecoder('utf-8').decode(unz()), name) };
    if (BP.origin && (/\.opju?$/i.test(name) || BP.origin.isOrigin(bytes))) return { kind: 'Origin', read: () => BP.origin.parse(bytes, name) };
    return null;
  }
  /** What came over from another program, and what did not: in the results, so that it can be read again. */
  function reportImport(name, p) {
    const info = p.importInfo || {};
    const count = k => p.windows.filter(w => w.kind === k).length;
    const parts = [['book', 'workbook', 'workbooks'], ['matrix', 'matrix', 'matrices'], ['graph', 'graph', 'graphs'], ['note', 'note', 'notes']].map(([k, one, more]) => [count(k), one, more]).filter(x => x[0]).map(([c, one, more]) => c + ' ' + (c > 1 ? more : one));
    const rows = [['Project', name], ['Made with', info.version || info.from || '?'], ['Opened', parts.join(', ') || 'nothing']];
    if (p.folders.length > 1) rows.push(['Folders', String(p.folders.length - 1)]);
    const blocks = [{ t: 'table', head: ['', ''], rows }];
    if (info.warnings && info.warnings.length) blocks.push({ t: 'text', text: info.warnings.join('\n') });
    blocks.push({ t: 'text', text: 'Saving keeps a BlueMolPlot project (.bplot); the ' + (info.from || 'original') + ' file is not changed.' });
    app.log('Opened ' + name + ' (' + (info.from || 'another program') + ')', blocks);
    toast('Opened ' + name + ' from ' + (info.from || 'another program') + (info.warnings && info.warnings.length ? ' (see the results for what was left out)' : ''), info.warnings && info.warnings.length ? undefined : 'ok', 7000);
  }
  function importBytes(name, bytes, opts) {
    let res;
    try { res = BP.io.importBytes(name, bytes, opts); }
    catch (e) { toast(name + ': ' + e.message, 'error'); return null; }
    let book, graphs = 0, mats = [];
    app.commit('Import ' + name, () => {
      const base = name.replace(/\.[^.]+$/, '').replace(/[^\w-]+/g, '_').slice(0, 24) || 'Data';
      // arrays of two dimensions (images, MATLAB and HDF5 matrices) become matrices
      for (const m of res.matrices || []) {
        const mm = D.newMatrix(app.project, Object.assign({}, m, { name: app.project.windows.some(w => w.name === (m.name || base)) ? D.nextName(app.project, m.name || base) : (m.name || base) }));
        if (m.comments) mm.comments = m.comments;
        if (m.picture) mm.picture = m.picture;
        mats.push(mm);
      }
      if (!res.sheets.length && mats.length) return;
      const sheets = res.sheets.map(s => { const sh = D.newSheet(s.name || 'Sheet1', 0); for (const c of s.columns) D.addColumn(sh, { name: undefined, longName: c.longName, units: c.units, comments: c.comments, role: c.role, type: c.type, data: c.data }); return sh; });
      book = D.newBook(app.project, { name: app.project.windows.some(w => w.name === base) ? D.nextName(app.project, base) : base, title: res.title || name, sheets: sheets.length ? sheets : [D.newSheet('Sheet1')] });
      book.comments = 'Imported from ' + name + ' (' + res.formatName + ')' + (res.info ? '\n' + res.info : '');
      // the graphs the file holds (spreadsheet charts) or describes (.xvg)
      for (const spec of res.graphs || []) { try { if (BP.make.fromSpec(app.project, book, spec)) graphs++; } catch (e) { (res.warnings = res.warnings || []).push('A graph of the file could not be made (' + e.message + ').'); } }
      if (app.project.windows.length === 1 + graphs && app.project.name === 'Untitled') app.project.name = base;
    });
    if (!book && mats.length) {
      for (const m of mats) app.showWindow(m.id);
      BP.ui.status('Imported ' + name + ': ' + mats.map(m => m.nx + ' × ' + m.ny).join(', ') + ' (' + res.formatName + ')');
      if (res.warnings && res.warnings.length) toast(res.warnings.slice(0, 3).join(' '), 'error');
      return mats[0];
    }
    if (book) {
      for (const m of mats) app.showWindow(m.id);
      app.showWindow(book.id);
      // the file's graphs come in front of their data
      const made = app.project.windows.filter(w => w.kind === 'graph').slice(-graphs);
      if (graphs) for (const g of made) app.showWindow(g.id);
      const n = book.sheets.reduce((s, x) => s + D.rowCount(x), 0); BP.ui.status('Imported ' + name + ': ' + book.sheets.length + ' sheet(s), ' + n + ' rows' + (graphs ? ', ' + graphs + ' graph' + (graphs > 1 ? 's' : '') : '') + ' (' + res.formatName + ')'); if (res.warnings && res.warnings.length) toast(res.warnings.slice(0, 3).join(' '), 'error'); }
    return book;
  }
  app.open = async () => {
    if (BP.native.openDialog) { try { const docs = await BP.native.openDialog({ multiple: true }); if (docs && docs.length) await app.openFiles(docs); } catch (e) { toast(e.message || String(e), 'error'); } return; }
    if (window.showOpenFilePicker) {
      try { const hs = await window.showOpenFilePicker({ multiple: true }); const files = []; for (const hd of hs) { const f = await hd.getFile(); f.handle = hd; files.push(f); } await app.openFiles(files); return; }
      catch (e) { if (e.name === 'AbortError') return; }
    }
    const inp = $('file-input');
    inp.value = '';
    inp.onchange = () => app.openFiles(inp.files);
    inp.click();
  };
  app.importWithOptions = async () => {
    const f = form([{ key: 'format', label: 'Read as', type: 'select', options: [['', 'Automatic']].concat(BP.io.FORMATS.map(x => [x.id, x.name])) },
      { key: 'delimiter', label: 'Delimiter', type: 'select', options: [['', 'Automatic'], [',', 'Comma'], ['\t', 'Tab'], [';', 'Semicolon'], ['|', 'Vertical bar'], ['ws', 'Spaces']] },
      { key: 'comma', label: 'Decimal separator', type: 'select', options: [['', 'Automatic'], ['dot', 'Point (1.5)'], ['comma', 'Comma (1,5)']] },
      { key: 'headerLines', label: 'Header lines', type: 'number', placeholder: 'automatic (names, units, comments)', step: 1 }, { key: 'skipRows', label: 'Skip lines at the top', type: 'number', value: 0, step: 1 }]);
    const r = await dialog({ title: 'Import with options', body: f.el, buttons: [{ label: 'Cancel', value: null }, { label: 'Choose files…', value: 'ok', primary: true }] });
    if (r !== 'ok') return;
    const v = f.values(), o = {};
    if (v.format) o.format = v.format;
    if (v.delimiter) o.delimiter = v.delimiter === 'ws' ? 'ws' : v.delimiter;
    if (v.comma) o.comma = v.comma === 'comma';
    if (v.headerLines !== null) o.headerLines = v.headerLines | 0;
    if (v.skipRows) o.skipRows = v.skipRows | 0;
    if (BP.native.openDialog) { const docs = await BP.native.openDialog({ multiple: true }); if (docs) for (const d of docs) { const rd = await readFile(d); importBytes(rd.name, rd.bytes, o); } return; }
    const inp = $('file-input');
    inp.value = '';
    inp.onchange = async () => { for (const fl of inp.files) { const rd = await readFile(fl); importBytes(rd.name, rd.bytes, o); } };
    inp.click();
  };
  /** Save bytes as a file: the system's Save dialog in the app, a file picker or a download in a browser.
   *  Resolves with {ok, fileId?, handle?, name}. */
  async function saveBytes(name, bytes, mime, reuse) {
    if (BP.native.kind === 'tauri-app') {
      if (reuse && reuse.fileId) { const r = await BP.native.write(reuse.fileId, bytes); if (r && r.ok) return { ok: true, fileId: reuse.fileId, name: reuse.name }; }
      const r = await BP.native.save(name, bytes);
      if (!r || !r.ok) { if (r && r.error) toast(r.error, 'error'); return { ok: false }; }
      return { ok: true, fileId: r.fileId, name: r.name || name };
    }
    if (reuse && reuse.handle && reuse.handle.createWritable) {
      try { const w = await reuse.handle.createWritable(); await w.write(bytes); await w.close(); return { ok: true, handle: reuse.handle, name: reuse.name }; } catch (e) { /* ask again */ }
    }
    if (window.showSaveFilePicker) {
      try {
        const ext = name.split('.').pop();
        const hd = await window.showSaveFilePicker({ suggestedName: name, types: [{ description: ext.toUpperCase() + ' file', accept: { [mime || 'application/octet-stream']: ['.' + ext] } }] });
        const w = await hd.createWritable(); await w.write(bytes); await w.close();
        return { ok: true, handle: hd, name: hd.name };
      } catch (e) { if (e.name === 'AbortError') return { ok: false }; }
    }
    const url = URL.createObjectURL(new Blob([bytes], { type: mime || 'application/octet-stream' }));
    const a = h('a', { href: url, download: name });
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    return { ok: true, name };
  }
  app.saveBytes = saveBytes;
  function projectBytes() { return BP.zip.gzip(new TextEncoder().encode(D.serialize(app.project))); }
  app.saveProject = async saveAs => {
    const name = (app.file && app.file.name) || (U.safeFile ? U.safeFile(app.project.name) : app.project.name) + '.' + PROJECT_EXT;
    const r = await saveBytes(name.endsWith('.' + PROJECT_EXT) ? name : name.replace(/\.[^.]*$/, '') + '.' + PROJECT_EXT, projectBytes(), 'application/gzip', saveAs ? null : app.file);
    if (!r.ok) return false;
    app.file = { name: r.name, fileId: r.fileId || null, handle: r.handle || null };
    app.dirty = false; updateTitle();
    try { localStorage.removeItem(AUTOSAVE_KEY); } catch (e) { /* ignore */ }
    toast('Saved ' + r.name, 'ok');
    return true;
  };
  async function exportSheet(book) {
    book = book || app.ctx().book;
    if (!book) { toast('Open a worksheet first.', 'error'); return; }
    const sheet = book.sheets[book.activeSheet];
    const f = form([{ key: 'fmt', label: 'Format', type: 'select', options: BP.io.EXPORTS.map(x => [x.id, x.name]), value: app.prefs.sheetFormat || 'csv' },
      { key: 'all', label: 'All sheets (Excel only)', type: 'check', show: v => v.fmt === 'xlsx' && book.sheets.length > 1 },
      { key: 'units', label: 'Units row', type: 'check', value: true, show: v => ['csv', 'tsv', 'txt'].includes(v.fmt) }, { key: 'comma', label: 'Decimal comma', type: 'check', show: v => ['csv', 'tsv', 'txt'].includes(v.fmt) }]);
    const r = await dialog({ title: 'Export ' + book.name + ' › ' + sheet.name, body: f.el, buttons: [{ label: 'Cancel', value: null }, { label: 'Export', value: 'ok', primary: true }] });
    if (r !== 'ok') return;
    const v = f.values(), ex = BP.io.EXPORTS.find(x => x.id === v.fmt);
    app.prefs.sheetFormat = v.fmt; app.savePrefs();
    let out = v.fmt === 'xlsx' && v.all ? BP.io.toXlsx(book.sheets) : ex.write(sheet, { units: v.units, comma: v.comma, delimiter: v.comma && v.fmt === 'csv' ? ';' : undefined });
    if (typeof out === 'string') out = new TextEncoder().encode(out);
    const r2 = await saveBytes(U.safeFile(book.name + (book.sheets.length > 1 ? '_' + sheet.name : '')) + '.' + ex.ext, out, ex.mime);
    if (r2.ok) toast('Exported ' + r2.name, 'ok');
  }
  app.exportSheet = exportSheet;
  app.exportGraph = async g => {
    g = g || app.ctx().graph;
    if (!g) { toast('Open a graph first.', 'error'); return; }
    const pw = g.page.width, ph = g.page.height;
    const f = form([{ key: 'fmt', label: 'Format', type: 'select', value: app.prefs.graphFormat || 'svg', options: [['svg', 'SVG (vector, for the web and editing)'], ['pdf', 'PDF (vector, for papers)'], ['eps', 'EPS (vector, for older journals)'], ['png', 'PNG (picture)'], ['tiff', 'TIFF (picture, for journals)'], ['jpeg', 'JPEG (picture)'], ['webp', 'WebP (picture)']] },
      { key: 'dpi', label: 'Resolution (dpi)', type: 'select', value: String(app.prefs.graphDpi || 300), options: ['96', '150', '300', '600', '1200'], show: v => !['svg', 'pdf', 'eps'].includes(v.fmt) },
      { key: 'transparent', label: 'Transparent background', type: 'check', show: v => ['png', 'tiff', 'webp'].includes(v.fmt) },
      { key: 'size', type: 'note', text: 'Page: ' + pw + ' × ' + ph + ' mm (change it in the page settings).' }]);
    const info = h('div.dlg-note');
    const upd = () => { const v = f.values(); if (['svg', 'pdf', 'eps'].includes(v.fmt)) info.textContent = 'Vector output: sharp at any size; text stays text.'; else { const d = +v.dpi; info.textContent = Math.round(pw / 25.4 * d) + ' × ' + Math.round(ph / 25.4 * d) + ' pixels'; } };
    f.onChange(upd); upd();
    const r = await dialog({ title: 'Export ' + g.name, body: h('div', { style: { display: 'grid', gap: '9px' } }, f.el, info), buttons: [{ label: 'Cancel', value: null }, { label: 'Export', value: 'ok', primary: true }] });
    if (r !== 'ok') return;
    const v = f.values();
    app.prefs.graphFormat = v.fmt; app.prefs.graphDpi = +v.dpi; app.savePrefs();
    let bytes, mime, ext;
    try {
      if (v.fmt === 'svg') { bytes = new TextEncoder().encode(G.toSVG(app.project, g)); mime = 'image/svg+xml'; ext = 'svg'; }
      else if (v.fmt === 'pdf') { bytes = G.toPDF(app.project, g); mime = 'application/pdf'; ext = 'pdf'; }
      else if (v.fmt === 'eps') { bytes = new TextEncoder().encode(G.toEPS(app.project, g)); mime = 'application/postscript'; ext = 'eps'; }
      else {
        const px = G.rasterize(app.project, g, +v.dpi, { transparent: v.transparent && v.fmt !== 'jpeg' }), F = BP.imagex.FORMATS.find(x => x.id === v.fmt);
        bytes = BP.imagex.encode(v.fmt, px, { dpi: +v.dpi, alpha: !!v.transparent }); mime = F.mime; ext = F.ext;
      }
    } catch (e) { toast(e.message, 'error'); return; }
    const res = await saveBytes(U.safeFile(g.name) + '.' + ext, bytes, mime);
    if (res.ok) toast('Exported ' + res.name, 'ok');
  };
  app.copyGraph = async g => {
    g = g || app.ctx().graph;
    if (!g) return;
    try {
      const png = BP.imagex.png(G.rasterize(app.project, g, 200), { dpi: 200 });
      if (window.ClipboardItem && navigator.clipboard && navigator.clipboard.write) { await navigator.clipboard.write([new ClipboardItem({ 'image/png': new Blob([png], { type: 'image/png' }) })]); toast('Copied the graph as a picture', 'ok'); return; }
      throw new Error('no clipboard');
    } catch (e) {
      const ok = await BP.native.copyText(G.toSVG(app.project, g));
      toast(ok ? 'Copied the graph as SVG text (pictures cannot be copied here)' : 'Copying pictures is not possible here: use Export.', ok ? 'ok' : 'error');
    }
  };

  // ---------------------------------------------------------------- autosave (crash recovery)
  let autosaveTimer = 0;
  function scheduleAutosave() {
    clearTimeout(autosaveTimer);
    autosaveTimer = setTimeout(() => {
      if (!app.dirty) return;
      try { const s = app.snapshot(); if (s.length < 4e6) localStorage.setItem(AUTOSAVE_KEY, JSON.stringify({ time: Date.now(), file: app.file ? app.file.name : '', project: s })); } catch (e) { /* full or private */ }
    }, 4000);
  }
  async function offerRestore() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(AUTOSAVE_KEY) || 'null'); } catch (e) { saved = null; }
    if (!saved || !saved.project) return false;
    const when = new Date(saved.time).toLocaleString();
    const r = await dialog({ title: 'Restore unsaved work?', body: h('div', 'BlueMolPlot was closed with unsaved changes (' + when + (saved.file ? ', ' + saved.file : '') + '). Restore them?'), buttons: [{ label: 'Discard', value: 'no' }, { label: 'Restore', value: 'yes', primary: true }] });
    try { localStorage.removeItem(AUTOSAVE_KEY); } catch (e) { /* ignore */ }
    if (r !== 'yes') return false;
    try { setProject(D.revive(JSON.parse(saved.project))); app.dirty = true; updateTitle(); return true; } catch (e) { toast('Could not restore: ' + e.message, 'error'); return false; }
  }

  // ---------------------------------------------------------------- matrix and notes windows
  function MatrixView(m) {
    const self = { kind: 'matrix', matrix: m };
    const tools = h('div.vtools');
    const grid = h('div.grid', { tabIndex: 0 });
    const prev = h('div.mprev');
    const el = h('div.mwin', tools, h('div.mbody', grid, prev));
    self.el = el;
    function render() {
      clear(tools);
      tools.append(h('button.mini', { onclick: () => app.run('matrixSet') }, icon('i-fx'), 'Size and values…'), h('button.mini', { onclick: () => app.run('matrixToXYZ') }, 'To XYZ columns'), h('span.sep'),
        h('button.mini', { onclick: () => app.plotMatrix(m, 'heatmap') }, icon('pt-heatmap'), 'Heat map'), h('button.mini', { onclick: () => app.plotMatrix(m, 'contour') }, icon('pt-contour'), 'Contour'), h('button.mini', { onclick: () => app.plotMatrix(m, 'surface') }, icon('pt-surface'), '3D surface'), h('button.mini', { onclick: () => app.plotMatrix(m, 'bar3d') }, icon('pt-column'), '3D bars'),
        h('span.lbl', m.nx + ' × ' + m.ny + (m.formula ? ' · z = ' + m.formula : '')));
      // the values (first 200 × 60)
      clear(grid);
      const nx = Math.min(m.nx, 60), ny = Math.min(m.ny, 300), tb = h('table.res', { style: { margin: '0' } });
      tb.appendChild(h('tr', h('th', 'y \\ x'), Array.from({ length: nx }, (_, i) => h('th', U.fmt(D.mx(m, i), 4)))));
      for (let j = ny - 1; j >= 0; j--) tb.appendChild(h('tr', h('th', U.fmt(D.my(m, j), 4)), Array.from({ length: nx }, (_, i) => h('td', U.fmt(m.z[j * m.nx + i], 5)))));
      grid.appendChild(tb);
      if (m.nx > nx || m.ny > ny) grid.appendChild(h('div.dim', { style: { padding: '8px' } }, 'Showing ' + nx + ' × ' + ny + ' of ' + m.nx + ' × ' + m.ny + ' values.'));
      // a picture
      clear(prev);
      const c = h('canvas', { width: m.nx, height: m.ny }), ctx = c.getContext('2d'), img = ctx.createImageData(m.nx, m.ny), [lo, hi] = U.extent(m.z), L = BP.draw.lut('viridis');
      for (let j = 0; j < m.ny; j++) for (let i = 0; i < m.nx; i++) { const v = m.z[j * m.nx + i], o = ((m.ny - 1 - j) * m.nx + i) * 4; if (!isFinite(v)) continue; const q = L[Math.round(hi > lo ? (v - lo) / (hi - lo) * 255 : 128)]; img.data[o] = q[0]; img.data[o + 1] = q[1]; img.data[o + 2] = q[2]; img.data[o + 3] = 255; }
      ctx.putImageData(img, 0, 0);
      prev.append(h('div.dim', m.zName + (m.zUnits ? ' (' + m.zUnits + ')' : '')), c, h('div.dim', 'z from ' + U.fmt(lo, 5) + ' to ' + U.fmt(hi, 5)));
    }
    self.render = render; self.onShow = render; self.focus = () => {};
    return self;
  }
  function NoteView(n) {
    const self = { kind: 'note', note: n };
    const ta = h('textarea', { spellcheck: true, placeholder: 'Notes about this project…' });
    ta.value = n.text || '';
    ta.addEventListener('input', () => { n.text = ta.value; app.markDirty(); });
    self.el = h('div.note-win', ta);
    self.render = () => { if (ta.value !== n.text) ta.value = n.text || ''; };
    self.onShow = self.render;
    self.focus = () => ta.focus();
    return self;
  }

  // ---------------------------------------------------------------- welcome screen
  function welcome() {
    return h('div.welcome', h('div.welcome-card',
      icon('i-logo', 'logo big'),
      h('h1', 'BlueMolPlot'),
      h('p', 'Worksheets, scientific graphs, curve fitting and statistics.'),
      h('div.actions',
        h('button.primary', { type: 'button', onclick: () => app.newBook() }, icon('i-book'), 'New worksheet'),
        h('button', { type: 'button', onclick: () => app.open() }, icon('i-import'), 'Open or import…'),
        h('button', { type: 'button', onclick: () => app.newMatrix() }, icon('i-matrix'), 'New matrix')),
      h('div.examples', h('div.lbl', 'Examples'), BP.examples.LIST.map(e => h('button', { type: 'button', onclick: () => openExample(e.id) }, e.name))),
      h('div.formats', 'Reads CSV, TSV, DAT and other text tables, Excel (.xlsx), OpenDocument (.ods), JSON, GROMACS .xvg, Amber mdout, NAMD logs and cpptraj output · Saves projects as .bplot · Exports SVG, PDF, EPS, PNG, TIFF, JPEG and WebP'),
      h('div.vibe', 'BlueMolPlot is a vibe-coded program: its code was written by an AI assistant (Claude, by Anthropic) from its author’s instructions. Check results that matter against another tool.')));
  }
  app.openExample = id => openExample(id);
  async function openExample(id) {
    if (!(await confirmDiscard())) return;
    try { setProject(BP.examples.build(id)); } catch (e) { toast(e.message, 'error'); }
  }

  // ---------------------------------------------------------------- help
  function shortcuts() {
    const k = (a, b) => [h('div', a.split('+').map((x, i) => [i ? '+' : '', h('kbd', x)])), h('div', b)];
    return dialog({ title: 'Keyboard and mouse', wide: true, body: h('div.keys',
      h('div.keys-h', 'Everywhere'), k('Ctrl+N', 'New worksheet'), k('Ctrl+O', 'Open a project or data files'), k('Ctrl+I', 'Import with options'), k('Ctrl+S', 'Save the project'), k('Ctrl+Shift+S', 'Save as'), k('Ctrl+Z', 'Undo'), k('Ctrl+Y', 'Redo (also Ctrl+Shift+Z)'), k('Ctrl+W', 'Hide the active window'), k('Ctrl+Tab', 'Next window (Ctrl+Shift+Tab: previous)'), k('F1', 'This help'),
      h('div.keys-h', 'Windows'), h('div', 'Title bar'), h('div', 'Drag to move; double-click to maximize or restore; right-click for more'), h('div', 'Edges and corners'), h('div', 'Drag to resize'), h('div', 'Window menu'), h('div', 'Cascade, Tile, and every open window'),
      h('div.keys-h', 'Worksheets'), k('Arrows', 'Move; Shift + arrows select'), k('Enter', 'Edit the cell (or type directly)'), k('Tab', 'Next column'), k('Delete', 'Clear the selection'), k('Ctrl+C', 'Copy (paste into Excel, LibreOffice…)'), k('Ctrl+V', 'Paste a table (with a header line, it becomes the long names)'), k('Ctrl+D', 'Fill down'), k('Ctrl+A', 'Select all'),
      h('div', 'Click a column name'), h('div', 'Select the column (Ctrl: add, Shift: range); double-click: properties; right-click: more'),
      h('div.keys-h', 'Graphs'), k('V', 'Select and move'), k('Z', 'Zoom: drag a rectangle'), k('H', 'Pan the axes (or turn a 3D layer)'), k('R', 'Data reader (Shift+click labels the point)'), k('T', 'Add text'), k('A', 'Draw an arrow'), k('L', 'Draw a line'), k('Delete', 'Delete the selected text, arrow or plot'), k('Ctrl+R', 'Rescale'), k('Ctrl+E', 'Export'),
      h('div', 'Mouse wheel'), h('div', 'Zoom the page view; Shift or Alt + wheel zooms the axes under the mouse'), h('div', 'Middle button'), h('div', 'Move the page view'), h('div', 'Double-click'), h('div', 'An axis, plot, legend or text opens its settings; outside the page: fit the page'),
      h('div.keys-h', 'Text in graphs'), h('div', 'x^{2}, CO_{2}'), h('div', 'Superscript and subscript'), h('div', '\\alpha \\beta \\Delta \\mu …'), h('div', 'Greek letters'), h('div', '\\circ \\pm \\times \\AA'), h('div', '°, ±, ×, Å'), h('div', '\\bf{…} \\it{…}'), h('div', 'Bold, italic')
    ) });
  }
  app.formulaHelp = () => dialog({ title: 'Formulas', wide: true, body: h('div', { style: { display: 'grid', gap: '8px' } },
    h('div.dlg-note', 'A column formula computes every row: e.g. B = A^2 + 1. Refer to columns by their short names (A, B, C…) or as col("long name"). It is kept with the column and recalculated when the data change.'),
    h('table.res', [['Rows', 'i (row number, from 1), n (number of rows), A[i-1] (the value one row up)'], ['Arithmetic', '+ − * / ^ (power) % (remainder), brackets'], ['Comparisons', '< <= > >= == (or =) != (or <>); they chain as in mathematics: 0 < A < 10 is 0 < A and A < 10. and, or, not (also &&, ||, !), if(condition, a, b), c ? a : b'],
      ['Functions', BP.formula.FUNCTIONS.filter(f => !['col'].includes(f)).join(', ')], ['Whole columns', 'sum(A), mean(A), median(A), sd(A), var(A), count(A), minof(A), maxof(A), rangeof(A), first(A), last(A)'],
      ['Random numbers', 'rand() between 0 and 1, randn() standard normal, normrnd(mean, sd)'], ['Constants', 'pi, e, inf, nan'], ['Examples', '(B - mean(B)) / sd(B)   ·   if(A > 0, ln(A), nan)   ·   round(A, 2)   ·   B - B[i-1]']].map(r => h('tr', h('td', r[0]), h('td', { style: { textAlign: 'left', whiteSpace: 'normal', fontFamily: 'var(--mono)' } }, r[1]))))), buttons: [{ label: 'Close', value: null, primary: true }] });
  async function about() {
    const info = await BP.native.info().catch(() => null);
    const T = window.BP_TAURI || {};
    const v = await dialog({ title: 'About BlueMolPlot', body: h('div.about',
      icon('i-logo', 'logo big'),
      h('h2', 'BlueMolPlot ' + VERSION),
      h('p', 'Data management, scientific graphs, curve fitting and statistics, in the spirit of Origin and QtiPlot.'),
      h('p', 'By Frederico Henrique Do. C. R. Ferreira · MIT License'),
      h('p', h('a', { href: 'https://github.com/fred4h/BlueMolPlot', target: '_blank', rel: 'noopener' }, 'github.com/fred4h/BlueMolPlot')),
      h('p.dim', 'Running as ' + (BP.native.kind === 'tauri-app' ? 'the desktop app' + (info ? ' on ' + info.os : '') + (T.appImage ? ' (AppImage)' : '') : 'a web page') + '.'),
      h('div.vibe', 'A vibe-coded project: the code was written by an AI assistant (Claude, by Anthropic) following the author’s instructions and checked with automated tests (statistics and fits against SciPy). As with any software, check results that matter.')),
      buttons: (BP.native.updates ? [{ label: 'Check for updates…', value: 'updates' }] : []).concat([{ label: 'Close', value: null, primary: true }]) });
    if (v === 'updates') checkUpdates(true);
  }
  // ---------------------------------------------------------------- updates (the desktop app, as in BlueMolecule)
  // Help → Check for updates asks GitHub for BlueMolPlot's latest release (its latest.json). A new version is installed
  // only after its signature is checked against BlueMolPlot's update key. The check at start-up is on unless unticked.
  const UPDATES_KEY = 'blueplot.updates.auto';
  function updatesAuto() { try { return localStorage.getItem(UPDATES_KEY) !== '0'; } catch (e) { return true; } }
  function setUpdatesAuto(on) { try { localStorage.setItem(UPDATES_KEY, on ? '1' : '0'); } catch (e) { /* ignore */ } }
  /** Release notes are the release's Markdown: shown as plain text, without its emphasis, code and link marks. */
  const plainNotes = s => String(s).replace(/\r\n?/g, '\n').replace(/^#{1,6}\s+/gm, '').replace(/\*\*([^*\n]+)\*\*/g, '$1')
    .replace(/`([^`\n]+)`/g, '$1').replace(/\[([^\]\n]+)\]\((?:https?:[^)\s]+)\)/g, '$1').replace(/^(\s*)[-*]\s+/gm, '$1• ').trim();
  /** Plain words for the updater's usual failures (its own messages are terse). */
  function updateErrorText(s) {
    s = String(s || '');
    if (/valid release JSON|\b404\b/i.test(s)) return 'GitHub did not give the update information. A new release is probably still being prepared (its files appear about ten minutes after it is published): try again in a few minutes.';
    if (/platform\b.*\bnot found|`platforms`/i.test(s)) return 'The newest release has no update for this system yet (its files may still be building): try again later.';
    if (/signature|minisign/i.test(s)) return 'The update did not carry a valid BlueMolPlot signature, so nothing was installed. Download the new version from the Releases page instead.';
    if (/error sending request|dns|resolve|connect|network|timed? ?out|unreachable|offline|tls|certificate/i.test(s)) return 'BlueMolPlot could not reach GitHub. Check the internet connection (and any proxy or firewall), then try again.';
    return 'The check did not succeed.';
  }
  /** Help → Check for updates (manual), or the check at start-up (on by default; quiet unless there is a new version). */
  async function checkUpdates(manual) {
    manual = manual !== false;
    const up = BP.native.updates;
    if (!up) { if (manual) toast('Updates come with the desktop app; this is the web page.'); return; }
    if (manual) BP.ui.status('Checking for updates…');
    let r;
    try { r = await up.check(); } catch (e) { r = { supported: up.supported, available: false, error: String((e && e.message) || e) }; }
    r = r || {};
    if (!manual) {
      if (r.available) toast('BlueMolPlot ' + r.version + ' is available: Help → Check for updates.', 'ok', 9000);
      return;
    }
    BP.ui.status(r.available ? 'An update is available' : '');
    // (a build without the update key says so as a plain note: nothing went wrong, and there is nothing to tick)
    const auto = h('input', { type: 'checkbox', checked: updatesAuto(), dataUpd: 'auto' });
    const box = r.supported === false ? [] : [
      h('label.upd-auto', auto, 'Check for updates when BlueMolPlot starts'),
      h('p.dlg-note', 'A check asks GitHub for the latest release and sends nothing else. Untick the box and BlueMolPlot checks only when you ask; it uses the network for nothing else.')];
    const keep = () => { if (r.supported !== false) setUpdatesAuto(auto.checked); };
    if (!r.available) {
      const body = [h('p', r.supported === false && r.error ? r.error : r.error ? updateErrorText(r.error) : 'BlueMolPlot ' + r.current + ' is the latest version.'),
        r.error && r.supported !== false ? h('p.dlg-note', 'The updater said: ' + r.error) : null, box];
      await dialog({ title: 'Updates', body: h('div.upd', body), buttons: [{ label: 'Close', value: null, primary: true }] });
      keep();
      return;
    }
    const self = up.selfInstall !== false;
    const v = await dialog({ title: 'BlueMolPlot ' + r.version + ' is available', body: h('div.upd',
      h('p', 'You have version ' + r.current + (r.date ? '; this one was released on ' + String(r.date).slice(0, 10) : '') + '.'),
      r.notes ? h('div.upd-notes', plainNotes(r.notes)) : null,
      self ? null : h('p.dlg-note', 'This is a .deb installation: install the new .deb package from the Releases page to update.'),
      box), buttons: [{ label: 'Later', value: null }, { label: self ? 'Install and restart' : 'Open the Releases page', value: 'go', primary: true }] });
    keep();
    if (v !== 'go') return;
    if (!self) { up.openReleases(); return; }
    // the program restarts after the update: unsaved work is saved (or let go) first
    if (!(await confirmDiscard())) return;
    BP.ui.status('Downloading and installing the update…');
    try { await up.install(); }
    catch (e) { const s = String((e && e.message) || e); BP.ui.status(''); toast('The update was not installed. ' + updateErrorText(s) + ' (' + s + ')', 'error', 12000); }
  }

  // ---------------------------------------------------------------- menus
  const need = what => () => !app.ctx()[what];
  function menus() {
    return [
      { label: 'File', items: () => [
        { label: 'New project', act: () => app.newProject() },
        { label: 'New worksheet', kbd: 'Ctrl+N', icon: 'i-book', act: () => app.newBook() },
        { label: 'New matrix', icon: 'i-matrix', act: () => app.newMatrix() },
        { label: 'New graph (empty)', icon: 'i-graph', act: () => app.newGraph() },
        { label: 'New notes', icon: 'i-note', act: () => app.newNote() },
        { sep: true },
        { label: 'Open…', kbd: 'Ctrl+O', icon: 'i-open', act: () => app.open() },
        { label: 'Import with options…', kbd: 'Ctrl+I', icon: 'i-import', act: () => app.importWithOptions() },
        { label: 'Examples', items: BP.examples.LIST.map(e => ({ label: e.name, act: () => openExample(e.id) })) },
        { sep: true },
        { label: 'Save project', kbd: 'Ctrl+S', icon: 'i-save', act: () => app.saveProject() },
        { label: 'Save project as…', kbd: 'Ctrl+Shift+S', act: () => app.saveProject(true) },
        { sep: true },
        { label: 'Save as analysis template…', disabled: need('book'), act: () => app.run('saveTemplate') },
        { label: 'New from analysis template…', act: () => app.run('newFromTemplate') },
        { sep: true },
        { label: 'Export worksheet…', disabled: need('book'), act: () => exportSheet() },
        { label: 'Export graph…', kbd: 'Ctrl+E', disabled: need('graph'), icon: 'i-export', act: () => app.exportGraph() },
        { label: 'Copy graph as a picture', disabled: need('graph'), act: () => app.copyGraph() }] },
      { label: 'Edit', items: () => [
        { label: 'Undo' + (app.undoStack.length ? ': ' + app.undoStack[app.undoStack.length - 1].label : ''), kbd: 'Ctrl+Z', icon: 'i-undo', disabled: () => !app.undoStack.length, act: app.undo },
        { label: 'Redo' + (app.redoStack.length ? ': ' + app.redoStack[app.redoStack.length - 1].label : ''), kbd: 'Ctrl+Y', icon: 'i-redo', disabled: () => !app.redoStack.length, act: app.redo },
        { sep: true },
        { label: 'Copy', kbd: 'Ctrl+C', disabled: need('book'), act: () => activeView().copy() },
        { label: 'Paste', kbd: 'Ctrl+V', disabled: need('book'), act: () => activeView().paste() },
        { label: 'Clear', kbd: 'Del', disabled: need('book'), act: () => activeView().clear() },
        { label: 'Select all', kbd: 'Ctrl+A', disabled: need('book'), act: () => activeView().selectAll() },
        { sep: true },
        { label: 'Rename the window…', disabled: () => !app.active, act: () => renameWindow(win(app.active)) },
        { label: 'Duplicate the window', disabled: () => !app.active, act: () => duplicate(win(app.active)) },
        { label: 'Delete the window…', disabled: () => !app.active, act: () => deleteWindow(app.active) },
        { sep: true },
        { label: 'Decimal comma when typing and pasting', checked: () => !!app.prefs.comma, act: () => { app.prefs.comma = !app.prefs.comma; app.savePrefs(); } }] },
      { label: 'Data', items: () => [
        { head: 'Columns' },
        { label: 'Set column values (formula)…', icon: 'i-fx', disabled: need('book'), act: () => app.run('setValues') },
        { label: 'Fill with a series or random numbers…', disabled: need('book'), act: () => app.run('fillSeries') },
        { label: 'Add column', disabled: need('book'), act: () => app.commit('Add column', () => D.addColumn(app.ctx().sheet, {})) },
        { label: 'Set as', disabled: need('book'), items: D.ROLES.map(r => ({ label: D.ROLE_NAMES[r], act: () => app.commit('Set role', () => { for (const c of app.ctx().cols) c.role = r; }) })) },
        { label: 'Normalise…', disabled: need('book'), act: () => app.run('normalize') },
        { head: 'Rows and sheets' },
        { label: 'Sort…', icon: 'i-sort', disabled: need('book'), act: () => app.run('sort') },
        { label: 'Filter rows…', disabled: need('book'), act: () => app.run('filterRows') },
        { label: 'Transpose', disabled: need('book'), act: () => app.run('transpose') },
        { label: 'Stack columns', disabled: need('book'), act: () => app.run('stack') },
        { label: 'Unstack by groups', disabled: need('book'), act: () => app.run('unstack') },
        { head: 'Matrices' },
        { label: 'XYZ columns to a matrix…', disabled: need('book'), act: () => app.run('xyzToMatrix') },
        { label: 'Matrix size and values…', disabled: need('matrix'), act: () => app.run('matrixSet') },
        { label: 'Matrix to XYZ columns', disabled: need('matrix'), act: () => app.run('matrixToXYZ') },
        { head: 'Pictures' },
        { label: 'Digitize a graph image…', act: () => app.run('digitize') }] },
      { label: 'Plot', items: () => app.plotItems() },
      { label: 'Analysis', items: () => [
        { head: 'Fitting' },
        { label: 'Linear fit…', icon: 'i-fit', act: () => app.run('fitLinear') },
        { label: 'Polynomial fit…', act: () => app.run('fitPoly') },
        { label: 'Nonlinear curve fit…', act: () => app.run('fitNonlinear') },
        { label: 'Fit my own formula…', act: () => app.run('fitUser') },
        { label: 'Multiple linear regression…', disabled: need('book'), act: () => app.run('fitMLR') },
        { label: 'Global fit (shared parameters)…', act: () => app.run('globalFit') },
        { label: 'Surface fit z = f(x, y)…', disabled: () => !(app.ctx().sheet || app.ctx().matrix), act: () => app.run('surfaceFit') },
        { label: 'Fits that update themselves…', act: () => app.run('fitsList') },
        { head: 'Peaks and baselines' },
        { label: 'Find peaks (and fit them)…', act: () => app.run('peaks') },
        { label: 'Baseline…', act: () => app.run('baseline') },
        { head: 'Signal processing' },
        { label: 'Smoothing…', act: () => app.run('smooth') },
        { label: 'FFT (spectrum)…', act: () => app.run('fft') },
        { label: 'FFT filter…', act: () => app.run('fftFilter') },
        { label: 'Interpolate or resample…', act: () => app.run('interpolate') },
        { label: 'Derivative…', act: () => app.run('derivative') },
        { label: 'Integrate (area)…', act: () => app.run('integrate') },
        { label: 'More', items: [{ label: 'Cross-correlation of two columns', act: () => app.run('correlate') }, { label: 'Convolution of two columns', act: () => app.run('convolve') }, { label: 'Autocorrelation', act: () => app.run('autocorrelation') }, { label: 'Envelope (Hilbert)', act: () => app.run('envelope') }] },
        { head: 'Images and matrices' },
        { label: 'Image operations (smooth, edges, threshold, rotate…)…', disabled: need('matrix'), act: () => app.run('imageOps') },
        { label: 'Line profile…', disabled: need('matrix'), act: () => app.run('profile') },
        { label: 'Count particles…', disabled: need('matrix'), act: () => app.run('particles') },
        { label: 'Split colour channels', disabled: () => !(app.ctx().matrix && app.ctx().matrix.picture), act: () => app.run('splitChannels') },
        { head: 'Molecular dynamics' },
        { label: 'Free-energy profile (one CV)…', disabled: need('book'), act: () => app.run('fes1') },
        { label: 'Free-energy map (two CVs)…', disabled: need('book'), act: () => app.run('fes2') },
        { label: 'Block averaging (error of the mean)…', disabled: need('book'), act: () => app.run('blockAverage') },
        { label: 'WHAM (umbrella sampling)…', disabled: need('book'), act: () => app.run('wham') },
        { head: 'Batch' },
        { label: 'Batch processing (one template, many files)…', act: () => app.run('batch') }] },
      { label: 'Statistics', items: () => [
        { label: 'Descriptive statistics', icon: 'i-stats', disabled: need('book'), act: () => app.run('statsColumns') },
        { label: 'Statistics on rows…', disabled: need('book'), act: () => app.run('statsRows') },
        { label: 'Frequency counts…', disabled: need('book'), act: () => app.run('frequency') },
        { label: 'Normality tests', disabled: need('book'), act: () => app.run('normality') },
        { label: 'Fit a distribution…', disabled: need('book'), act: () => app.run('distFit') },
        { sep: true },
        { label: 't-tests…', disabled: need('book'), act: () => app.run('ttest') },
        { label: 'ANOVA (one-way, repeated measures, two-way)…', disabled: need('book'), act: () => app.run('anova') },
        { label: 'Nonparametric tests…', disabled: need('book'), act: () => app.run('nonparametric') },
        { label: 'Correlation…', disabled: need('book'), act: () => app.run('correlation') },
        { label: 'Chi-square test', disabled: need('book'), act: () => app.run('chiSquare') },
        { label: "Grubbs' outlier test", disabled: need('book'), act: () => app.run('grubbs') },
        { sep: true },
        { label: 'Principal components (PCA)…', disabled: need('book'), act: () => app.run('pca') },
        { label: 'Cluster analysis…', disabled: need('book'), act: () => app.run('cluster') },
        { label: 'ROC curve…', disabled: need('book'), act: () => app.run('roc') },
        { label: 'Survival (Kaplan–Meier)…', disabled: need('book'), act: () => app.run('survival') }] },
      { label: 'View', items: () => [
        { label: 'Light interface', checked: () => app.prefs.theme === 'light', act: () => { app.prefs.theme = app.prefs.theme === 'light' ? 'dark' : 'light'; app.savePrefs(); applyTheme(); } },
        { label: 'Properties panel', checked: () => app.prefs.showProps !== false, act: () => toggleProps() },
        { label: 'Results', checked: () => !app.prefs.logMin, act: () => { app.prefs.logMin = !app.prefs.logMin; app.savePrefs(); applyLayout(); } },
        { label: 'Column previews in worksheets', checked: () => app.prefs.sparklines !== false, act: () => { app.prefs.sparklines = !(app.prefs.sparklines !== false); app.savePrefs(); for (const v of [...app.views.values()]) if (v.kind === 'book') app.views.delete(v.book.id); ws.sync(); } }] },
      { label: 'Window', items: () => [
        { label: 'Cascade', act: () => ws.cascade(), disabled: () => !ws.order.length },
        { label: 'Tile', act: () => ws.tile(), disabled: () => !ws.order.length },
        { label: 'Arrange minimized windows', act: () => ws.arrangeIcons(), disabled: () => !ws.order.length },
        { sep: true },
        { label: 'Minimize all', act: () => ws.minimizeAll(), disabled: () => !ws.order.length },
        { label: 'Hide all', act: () => ws.hideAll(), disabled: () => !ws.order.length },
        { label: 'Show all', act: () => { for (const w of app.project.windows) if (!ws.isOpen(w.id)) ws.open(w.id, 'load'); ws.cascade(); }, disabled: () => app.project.windows.every(w => ws.isOpen(w.id)) },
        { sep: true },
        { label: 'Next window', kbd: 'Ctrl+Tab', act: () => ws.next(1), disabled: () => ws.order.length < 2 },
        { label: 'Hide the active window', kbd: 'Ctrl+W', act: () => closeTab(app.active), disabled: () => !app.active },
        ws.order.length ? { sep: true } : null
      ].concat(ws.order.slice().sort((a, b) => (win(a).name > win(b).name ? 1 : -1)).map(id => { const w = win(id); return { label: w.name + (subtitle(w) ? ' — ' + subtitle(w) : '') + (ws.stateOf(id) === 'min' ? ' (minimized)' : ''), icon: KIND_ICON[w.kind], checked: () => app.active === id, act: () => app.showWindow(id) }; })).filter(Boolean) },
      { label: 'Help', items: () => [
        { label: 'Keyboard and mouse', kbd: 'F1', act: shortcuts },
        { label: 'Formulas', act: app.formulaHelp },
        { label: 'Examples', items: BP.examples.LIST.map(e => ({ label: e.name, act: () => openExample(e.id) })) },
        { sep: true },
        { label: 'Check for updates…', act: () => checkUpdates(true), visible: () => !!BP.native.updates },
        { label: 'Report a problem', act: () => BP.native.openUrl('https://github.com/fred4h/BlueMolPlot/issues') },
        { label: 'About BlueMolPlot', act: about }] }
    ];
  }
  function quickButtons() {
    const q = $('quick');
    clear(q);
    const b = (ic, tip, fn) => h('button.tb.icon', { type: 'button', title: tip, onclick: fn }, icon(ic));
    q.append(b('i-book', 'New worksheet (Ctrl+N)', () => app.newBook()), b('i-open', 'Open or import (Ctrl+O)', () => app.open()), b('i-save', 'Save the project (Ctrl+S)', () => app.saveProject()), b('i-undo', 'Undo (Ctrl+Z)', app.undo), b('i-redo', 'Redo (Ctrl+Y)', app.redo));
    const qp = $('quick-plot');
    clear(qp);
    for (const [id, ic, tip] of [['line', 'pt-line', 'Line plot of the selected columns'], ['scatter', 'pt-scatter', 'Scatter plot'], ['linesymbol', 'pt-linesymbol', 'Line and symbols'], ['column', 'pt-column', 'Columns'], ['histogram', 'pt-histogram', 'Histogram'], ['box', 'pt-box', 'Box plot'], ['contour', 'pt-contour', 'Contour (matrix or X, Y, Z)'], ['surface', 'pt-surface', '3D surface (matrix or X, Y, Z)']]) {
      const s = icon(ic); s.setAttribute('viewBox', '0 0 32 22'); s.style.width = '26px';
      qp.appendChild(h('button.tb.icon', { type: 'button', title: tip, onclick: () => app.plot(id) }, s));
    }
    qp.appendChild(h('button.tb.icon', { type: 'button', title: 'All plot types', onclick: e => app.plotMenu(e.currentTarget) }, icon('i-chev')));
  }

  // ---------------------------------------------------------------- layout
  function toggleProps(force) { app.prefs.showProps = force === undefined ? !(app.prefs.showProps !== false) : force; app.savePrefs(); applyLayout(); }
  function applyLayout() {
    const r = document.documentElement.style;
    r.setProperty('--left-w', (app.prefs.leftW || 250) + 'px');
    r.setProperty('--right-w', (app.prefs.rightW || 320) + 'px');
    r.setProperty('--log-h', (app.prefs.logH || 170) + 'px');
    $('main').classList.toggle('no-props', app.prefs.showProps === false);
    $('center').classList.toggle('log-min', !!app.prefs.logMin);
    const v = activeView();
    if (v && v.onResize) v.onResize();
  }
  function resizers() {
    BP.ui.dragger($('rz-left'), () => app.prefs.leftW || 250, (dx, dy, w0) => { app.prefs.leftW = Math.max(160, Math.min(500, w0 + dx)); applyLayout(); }, app.savePrefs);
    BP.ui.dragger($('rz-right'), () => app.prefs.rightW || 320, (dx, dy, w0) => { app.prefs.rightW = Math.max(240, Math.min(620, w0 - dx)); applyLayout(); }, app.savePrefs);
    BP.ui.dragger($('rz-log'), () => app.prefs.logH || 170, (dx, dy, h0) => { app.prefs.logMin = false; app.prefs.logH = Math.max(60, Math.min(window.innerHeight - 200, h0 - dy)); applyLayout(); }, app.savePrefs);
    let t = 0;
    window.addEventListener('resize', () => { clearTimeout(t); t = setTimeout(applyLayout, 60); });
  }

  // ---------------------------------------------------------------- keyboard, drop
  function keys() {
    document.addEventListener('keydown', e => {
      const ctrl = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
      if ($('dlg').open) return;
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && !e.target.classList.contains('grid');
      if (e.key === 'F1') { e.preventDefault(); shortcuts(); return; }
      if (!ctrl) {
        // single keys of the graph window (tools, Delete), unless typing somewhere
        const v = activeView();
        if (v && v.kind === 'graph' && !typing && !e.target.closest('.ctx, .menu, #props') && v.key(e)) e.preventDefault();
        return;
      }
      if (k === 's') { e.preventDefault(); app.saveProject(e.shiftKey); }
      else if (k === 'o') { e.preventDefault(); app.open(); }
      else if (k === 'i') { e.preventDefault(); app.importWithOptions(); }
      else if (k === 'n' && !e.shiftKey) { e.preventDefault(); app.newBook(); }
      else if (k === 'e') { e.preventDefault(); if (app.ctx().graph) app.exportGraph(); else if (app.ctx().book) exportSheet(); }
      else if (k === 'r') { e.preventDefault(); const v = activeView(); if (v && v.kind === 'graph') v.rescale(); }
      else if (k === 'w') { e.preventDefault(); if (app.active) closeTab(app.active); }
      else if (k === 'tab') { e.preventDefault(); ws.next(e.shiftKey ? -1 : 1); }
      else if (typing) return;
      else if (k === 'z' && !e.shiftKey) { e.preventDefault(); app.undo(); }
      else if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); app.redo(); }
    });
    let depth = 0;
    const drop = $('drop');
    window.addEventListener('dragenter', e => { if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')) { depth++; drop.classList.remove('hidden'); } });
    window.addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) drop.classList.add('hidden'); });
    window.addEventListener('dragover', e => { if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')) e.preventDefault(); });
    window.addEventListener('drop', e => { if (!e.dataTransfer || !e.dataTransfer.files.length) return; e.preventDefault(); depth = 0; drop.classList.add('hidden'); app.openFiles(e.dataTransfer.files); });
    window.addEventListener('beforeunload', e => { if (app.dirty && app.project.windows.length && BP.native.kind !== 'tauri-app') { e.preventDefault(); e.returnValue = ''; } });
  }

  // ---------------------------------------------------------------- start
  async function start() {
    app.prefs = loadPrefs();
    applyTheme();
    BP.ui.menuBar($('menubar'), menus());
    quickButtons();
    $('btn-theme').addEventListener('click', () => { app.prefs.theme = app.prefs.theme === 'light' ? 'dark' : 'light'; app.savePrefs(); applyTheme(); });
    $('btn-props').addEventListener('click', () => toggleProps());
    $('log-clear').addEventListener('click', () => { if (app.project.log.length) app.commit('Clear the results', () => { app.project.log = []; }); });
    $('log-copy').addEventListener('click', async () => { const t = logText(); const ok = await BP.native.copyText(t); if (ok === null) { try { await navigator.clipboard.writeText(t); toast('Copied the results', 'ok'); } catch (e) { toast('Could not copy.', 'error'); } } else toast(ok ? 'Copied the results' : 'Could not copy.', ok ? 'ok' : 'error'); });
    $('log-toggle').addEventListener('click', () => { app.prefs.logMin = !app.prefs.logMin; app.savePrefs(); applyLayout(); });
    for (const b of document.querySelectorAll('#explorer [data-act]')) b.addEventListener('click', () => { const a = b.dataset.act; if (a === 'newFolder') newFolder('root'); else app[a](); });
    resizers(); keys(); applyLayout();
    makeWorkspace();
    setProject(D.newProject('Untitled'));
    BP.native.onOpenFile(doc => app.openFiles([doc]));
    BP.native.onCloseRequest(confirmDiscard);
    if (!(window.BP_TAURI && window.BP_TAURI.selfTest)) await offerRestore();
    // the check for a new version, a little after start-up (on unless unticked in Help → Check for updates)
    if (BP.native.updates && BP.native.updates.supported && updatesAuto() && !(window.BP_TAURI && window.BP_TAURI.selfTest)) setTimeout(() => checkUpdates(false), 8000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})(typeof window !== 'undefined' ? (window.BP = window.BP || {}) : (globalThis.BP = globalThis.BP || {}));
