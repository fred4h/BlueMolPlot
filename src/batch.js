/* BlueMolPlot — analysis templates and batch processing. A template is a workbook with what depends on it: the graphs
 * that plot it, the fits kept on its data (Fits that update themselves) and its column formulas. Saved as a .bpt file,
 * it opens as a fresh copy to put new data into. Batch processing runs a template on many data files: each file's
 * columns go into the template's input columns, formulas and fits are done again, and the results (fit parameters, R²,
 * statistics of the data) are gathered in a summary worksheet, one row per file. */
(function (BP) {
  'use strict';
  const D = BP.data, U = BP.util;
  const FORMAT = 'blueplot-template';

  /** Calls cb(key, value, holder) for every value inside o (objects and arrays, depth first). */
  function walk(o, cb, seen) {
    if (!o || typeof o !== 'object') return;
    seen = seen || new Set();
    if (seen.has(o)) return;
    seen.add(o);
    for (const k of Object.keys(o)) { const v = o[k]; if (v && typeof v === 'object') walk(v, cb, seen); else cb(k, v, o); }
  }
  const mentions = (o, id) => { let hit = false; walk(o, (k, v) => { if (v === id) hit = true; }); return hit; };

  /** The windows and fits that belong to a workbook's analysis. */
  function dependents(p, bookId) {
    const fits = (p.fits || []).filter(r => mentions(r.src, bookId));
    const ids = new Set([bookId]);
    for (const r of fits) walk(r.out, (k, v) => { if ((k === 'graph' || k === 'book') && typeof v === 'string') ids.add(v); });
    for (const w of p.windows) if (w.kind === 'graph' && mentions(w.layers, bookId)) ids.add(w.id);
    return { windows: p.windows.filter(w => ids.has(w.id)), fits };
  }
  /** Columns that fits write (fitted values, residuals): not inputs. */
  function fitOutputCols(fits) {
    const out = new Set();
    for (const r of fits) if (r.out && r.out.cols) for (const k of ['fitted', 'resid']) if (r.out.cols[k]) out.add(r.out.cols[k].col);
    return out;
  }
  /** The columns that receive new data: those of the sheet without a formula that no fit writes. */
  function defaultInputs(sheet, fits) {
    const outs = fitOutputCols(fits);
    return sheet.columns.filter(c => !c.formula && !outs.has(c.id)).map(c => c.id);
  }
  /** A template of a workbook: { format, version, name, windows, fits, input: { book, sheet, cols } }. */
  function templateOf(p, bookId, opts) {
    opts = opts || {};
    const book = D.win(p, bookId);
    if (!book || book.kind !== 'book') throw new Error('A template is made from a workbook.');
    const dep = dependents(p, bookId), sheet = opts.sheet ? book.sheets.find(s => s.id === opts.sheet) : book.sheets[book.activeSheet || 0];
    const cols = opts.cols || defaultInputs(sheet, dep.fits);
    const t = JSON.parse(D.stringify({ windows: dep.windows, fits: dep.fits }));
    for (const w of t.windows) delete w.geom;
    return { format: FORMAT, version: 1, name: book.name, created: new Date().toISOString(), app: 'BlueMolPlot ' + (BP.version || ''), windows: t.windows, fits: t.fits, input: { book: bookId, sheet: sheet.id, cols } };
  }
  const fromJSON = v => (v === null ? NaN : v && typeof v === 'object' ? (v.$n === 'Infinity' ? Infinity : v.$n === '-Infinity' ? -Infinity : NaN) : v);
  /** Check and read a template file. */
  function parseTemplate(bytes) {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    let t;
    try { t = JSON.parse(new TextDecoder('utf-8').decode(BP.zip.isGzip(b) ? BP.zip.gunzip(b) : b)); } catch (e) { throw new Error('The template file is damaged (' + e.message + ').'); }
    if (!t || t.format !== FORMAT || !Array.isArray(t.windows) || !t.input) throw new Error('This is not a BlueMolPlot analysis template.');
    if (!t.windows.some(w => w && w.id === t.input.book && w.kind === 'book')) throw new Error('The template has no workbook for its data.');
    t.fits = Array.isArray(t.fits) ? t.fits : [];
    return t;
  }
  /** A template file: named .bpt, or JSON text (not a project) that says so at its start. */
  const isTemplate = (name, bytes) => /\.bpt$/i.test(name || '') || (!/\.(bplot|blueplot)$/i.test(name || '') && !!bytes && bytes.length > 20 && !BP.zip.isGzip(bytes) && /"format"\s*:\s*"blueplot-template"/.test(new TextDecoder().decode(bytes.subarray(0, 300))));

  /** A copy of a template in the project: new ids everywhere (references follow), names made unique, in `folder`.
   *  Answers { book, windows, fits, map }. */
  function instantiate(p, tpl, opts) {
    opts = opts || {};
    const c = JSON.parse(JSON.stringify({ windows: tpl.windows, fits: tpl.fits || [] }));
    const map = new Map(), fresh = (old, prefix) => { const id = U.uid(prefix); map.set(old, id); return id; };
    for (const w of c.windows) {
      fresh(w.id, w.kind[0]);
      if (w.kind === 'book') for (const s of w.sheets) { fresh(s.id, 's'); for (const col of s.columns) { fresh(col.id, 'c'); if (col.type !== 'text') col.data = col.data.map(fromJSON); } }
      if (w.kind === 'matrix') w.z = (w.z || []).map(fromJSON);
      if (w.kind === 'graph') for (const L of w.layers || []) { if (L.id) fresh(L.id, 'l'); for (const pl of L.plots || []) if (pl.id) fresh(pl.id, 'p'); }
    }
    for (const r of c.fits) fresh(r.id, 'fit');
    const remap = o => walk(o, (k, v, holder) => { if (typeof v === 'string' && map.has(v)) holder[k] = map.get(v); });
    remap(c.windows); remap(c.fits);
    const names = new Set(p.windows.map(w => w.name));
    for (const w of c.windows) {
      let base = w.id === map.get(tpl.input.book) && opts.name ? opts.name : w.name + (opts.suffix ? ' ' + opts.suffix : '');
      base = String(base).slice(0, 60);
      let n = base, k = 2;
      while (names.has(n)) n = base + ' (' + k++ + ')';
      names.add(n);
      w.name = n;
      if (w.kind === 'graph' && BP.graph && BP.graph.reviveGraph) BP.graph.reviveGraph(w);
      D.addWindow(p, w, opts.folder || 'root');   // closed until shown
    }
    p.fits = Array.isArray(p.fits) ? p.fits : [];
    for (const r of c.fits) { r.hash = -1; p.fits.push(r); }
    const book = D.win(p, map.get(tpl.input.book));
    return { book, windows: c.windows, fits: c.fits, map, sheet: book.sheets.find(s => s.id === map.get(tpl.input.sheet)) || book.sheets[0], inputs: tpl.input.cols.map(id => map.get(id)).filter(Boolean) };
  }

  /** Put a table's columns into the input columns of a copy (in order), and compute its formulas again. */
  function fill(copy, columns) {
    const sheet = copy.sheet;
    copy.inputs.forEach((id, k) => {
      const col = sheet.columns.find(c => c.id === id);
      if (!col) return;
      const src = columns[k];
      if (!src) { col.data = []; return; }
      col.type = src.type === 'text' ? 'text' : src.type === 'date' ? 'date' : col.type === 'text' ? 'num' : col.type;
      col.data = Array.from(src.data, v => (col.type === 'text' ? (v === null || v === undefined ? '' : String(v)) : typeof v === 'number' ? v : U.parseNum(String(v))));
      if (src.units && !col.units) col.units = src.units;
    });
    for (const w of copy.windows) if (w.kind === 'book') for (const s of w.sheets) if (s.columns.some(c => c.formula)) { try { D.recalc(s); } catch (e) { /* a formula that cannot be computed keeps its values */ } }
  }

  /** The table to use from an imported file: its first sheet with numbers. */
  function tableOf(res) {
    const s = res.sheets.find(x => x.columns.some(c => c.type !== 'text')) || res.sheets[0];
    if (!s) throw new Error('the file has no table');
    return s;
  }
  function colStats(col) {
    const v = Array.from(D.numbers(col)).filter(isFinite), n = v.length;
    if (!n) return { n: 0, mean: NaN, sd: NaN, min: NaN, max: NaN };
    const m = v.reduce((a, x) => a + x, 0) / n, sd = n > 1 ? Math.sqrt(v.reduce((a, x) => a + (x - m) * (x - m), 0) / (n - 1)) : NaN;
    return { n, mean: m, sd, min: Math.min(...v), max: Math.max(...v) };
  }
  const num = v => (typeof v === 'number' ? v : v === null || v === undefined ? NaN : +v);

  /** Run a template on files ([{ name, bytes }]) inside the project. opts: collect { params, r2, stats }, keep (copies
   *  stay, one folder per file), svg (an SVG of every graph of every copy), refits (function doing the fits of the
   *  project again: BP.analysis.refits). Answers { rows, columns (the summary), svgs, errors, folder }. */
  function run(p, tpl, files, opts) {
    opts = opts || {};
    const collect = Object.assign({ params: true, r2: true, stats: false }, opts.collect || {});
    const top = D.newFolder(p, 'Batch: ' + tpl.name);
    const rows = [], svgs = [], errors = [];
    const tplFits = tpl.fits || [];
    for (const f of files) {
      const base = String(f.name).replace(/\.[^.]*$/, '') || 'data';
      const row = { file: f.name, fits: [], stats: [], note: '' };
      let copy = null, folder = null;
      try {
        const res = BP.io.importBytes(f.name, f.bytes instanceof Uint8Array ? f.bytes : new Uint8Array(f.bytes), opts.importOptions);
        const table = tableOf(res);
        folder = opts.keep ? D.newFolder(p, base, top.id) : top;
        copy = instantiate(p, tpl, { folder: folder.id, name: base, suffix: base });
        copy.book.comments = 'Data from ' + f.name + ' (batch processing with the template ' + tpl.name + ')';
        fill(copy, table.columns);
        if (table.columns.length < copy.inputs.length) row.note = 'the file has ' + table.columns.length + ' column' + (table.columns.length === 1 ? '' : 's') + ', the template takes ' + copy.inputs.length;
        if (opts.refits) opts.refits();
        for (const r of copy.fits) {
          const last = r.last || {};
          if (last.error) row.note = (row.note ? row.note + '; ' : '') + r.name + ': ' + last.error;
          row.fits.push(last);
        }
        for (const id of copy.inputs) { const col = copy.sheet.columns.find(c => c.id === id); if (col && col.type !== 'text') row.stats.push(colStats(col)); else row.stats.push(null); }
        if (opts.svg && BP.graph) for (const w of copy.windows) if (w.kind === 'graph') { try { svgs.push({ name: U.safeFile(base) + '/' + U.safeFile(w.name) + '.svg', data: BP.graph.toSVG(p, w) }); } catch (e) { /* a graph that cannot be drawn is left out */ } }
      } catch (e) { row.note = e.message || String(e); errors.push(f.name + ': ' + row.note); }
      if (copy && !opts.keep) {
        const ids = new Set(copy.windows.map(w => w.id)), fids = new Set(copy.fits.map(r => r.id));
        p.windows = p.windows.filter(w => !ids.has(w.id));
        p.fits = p.fits.filter(r => !fids.has(r.id));
      }
      rows.push(row);
    }
    if (!opts.keep) p.folders = p.folders.filter(x => x.id !== top.id || p.windows.some(w => w.folder === top.id));
    // the summary: one row per file
    const inputCols = tpl.input.cols.map(id => { for (const w of tpl.windows) if (w.kind === 'book') for (const s of w.sheets) { const c = s.columns.find(x => x.id === id); if (c) return c; } return null; });
    const columns = [{ longName: 'File', type: 'text', role: 'X', data: rows.map(r => r.file) }];
    const multi = tplFits.length > 1;
    tplFits.forEach((fr, i) => {
      const pre = multi ? (fr.name || 'Fit ' + (i + 1)) + ': ' : '';
      const names = [];
      for (const r of rows) for (const pr of ((r.fits[i] || {}).params || [])) if (!names.includes(pr.name)) names.push(pr.name);
      if (collect.params) for (const nm of names) {
        const pv = r => ((r.fits[i] || {}).params || []).find(x => x.name === nm);
        columns.push({ longName: pre + nm, comments: fr.name || '', data: rows.map(r => num((pv(r) || {}).value)) });
        columns.push({ longName: pre + 'SE of ' + nm, role: 'yErr', comments: fr.name || '', data: rows.map(r => num((pv(r) || {}).se)) });
      }
      if (collect.r2) columns.push({ longName: pre + 'R²', comments: fr.name || '', data: rows.map(r => num((r.fits[i] || {}).r2)) });
    });
    if (collect.stats) inputCols.forEach((c, k) => {
      if (!c || c.type === 'text') return;
      const nm = D.colLabel(c);
      for (const [key, lab] of [['n', 'N'], ['mean', 'mean'], ['sd', 'SD'], ['min', 'min'], ['max', 'max']]) columns.push({ longName: nm + ' ' + lab, data: rows.map(r => (r.stats[k] ? r.stats[k][key] : NaN)) });
    });
    if (rows.some(r => r.note)) columns.push({ longName: 'Note', type: 'text', data: rows.map(r => r.note) });
    return { rows, columns, svgs, errors, folder: top };
  }

  // ---------------------------------------------------------------- the interface
  function ui() {
    const { h, form, dialog, toast } = BP.ui;
    let A = null;   // the app, when called from outside an analysis action
    const H = () => BP.analysis.helpers, app = () => A || H().app();
    let loaded = null;   // a template read from a file in the batch dialog

    async function pickFiles(multiple, accept) {
      const a = app();
      if (BP.native.openDialog) { const docs = await BP.native.openDialog({ multiple }); return docs ? Promise.all(docs.map(d => a.readFile(d))) : []; }
      return new Promise(res => {
        const inp = h('input', { type: 'file' });
        inp.multiple = !!multiple;
        if (accept) inp.accept = accept;
        inp.onchange = async () => res(await Promise.all(Array.from(inp.files).map(f => a.readFile(f))));
        inp.click();
      });
    }
    /** File › Save as analysis template */
    async function saveTemplate() {
      const a = app(), c = a.ctx();
      if (!c.book) throw new Error('Open the workbook to keep as a template (with its fits that update themselves and its graphs).');
      const dep = dependents(a.project, c.book.id), sheet = c.sheet || c.book.sheets[0];
      const inputs = defaultInputs(sheet, dep.fits);
      const f = form([{ type: 'note', text: 'The template keeps ' + c.book.name + ', ' + (dep.windows.length - 1) + ' graph' + (dep.windows.length === 2 ? '' : 's') + ' or table' + (dep.windows.length === 2 ? '' : 's') + ' made from it, ' + dep.fits.length + (dep.fits.length === 1 ? ' fit that updates itself' : ' fits that update themselves') + ', and its column formulas.' },
        { key: 'cols', label: 'New data go into', type: 'checks', options: sheet.columns.map(x => [x.id, x.name + (x.longName ? ' — ' + x.longName : '') + (x.formula ? ' (formula)' : '')]), value: inputs },
        { key: 'name', label: 'Name', type: 'text', value: c.book.name }]);
      const r = await dialog({ title: 'Save as analysis template', body: f.el, buttons: [{ label: 'Cancel', value: null }, { label: 'Save…', value: 'ok', primary: true }], validate: () => (!f.values().cols.length ? 'Choose the columns that receive new data.' : '') });
      if (r !== 'ok') return;
      const v = f.values(), t = templateOf(a.project, c.book.id, { sheet: sheet.id, cols: sheet.columns.filter(x => v.cols.includes(x.id)).map(x => x.id) });
      t.name = v.name || c.book.name;
      const out = await a.saveBytes(U.safeFile(t.name) + '.bpt', new TextEncoder().encode(JSON.stringify(t)), 'application/json');
      if (out.ok) toast('Saved the template ' + out.name, 'ok');
    }
    /** A template file opened (File › Open, or New from template): a fresh copy to put data into. */
    function openTemplate(name, bytes) {
      const a = app(), t = parseTemplate(bytes);
      let copy;
      a.commit('New from template ' + t.name, () => {
        const folder = D.newFolder(a.project, t.name);
        copy = instantiate(a.project, t, { folder: folder.id });
        copy.book.comments = 'From the analysis template ' + name + '. Put new data into ' + copy.inputs.map(id => (copy.sheet.columns.find(c => c.id === id) || {}).name).join(', ') + ': its fits, formulas and graphs follow.';
      });
      for (const w of copy.windows) if (w.kind === 'graph') a.showWindow(w.id);
      a.showWindow(copy.book.id);
      toast('Template ' + t.name + ': paste or type new data into ' + copy.book.name + '; its fits and graphs follow.', 'ok', 7000);
      return copy;
    }
    async function newFromTemplate() {
      const fl = await pickFiles(false, '.bpt,application/json');
      if (fl && fl[0]) openTemplate(fl[0].name, fl[0].bytes);
    }
    /** Analysis › Batch processing */
    async function batchDialog() {
      const a = app(), c = a.ctx();
      let tpl = c.book ? templateOf(a.project, c.book.id, { sheet: (c.sheet || c.book.sheets[0]).id }) : loaded;
      let files = [];
      const tplInfo = h('div.dim'), fileList = h('div.dim', 'No files chosen.');
      const describe = () => {
        if (!tpl) { tplInfo.textContent = 'No template: open a workbook set up with its fits and graphs, or load a template file.'; return; }
        const book = tpl.windows.find(w => w.id === tpl.input.book), sheet = book.sheets.find(s => s.id === tpl.input.sheet) || book.sheets[0];
        const ins = tpl.input.cols.map(id => sheet.columns.find(x => x.id === id)).filter(Boolean);
        tplInfo.textContent = 'Template: ' + tpl.name + ' — ' + tpl.fits.length + ' fit' + (tpl.fits.length === 1 ? '' : 's') + ', ' + tpl.windows.filter(w => w.kind === 'graph').length + ' graph(s). The columns of each file go into ' + ins.map(x => x.name + (x.longName ? ' (' + x.longName + ')' : '')).join(', ') + ', in this order.';
      };
      describe();
      const loadBtn = h('button.btn', { type: 'button', onclick: async () => { const fl = await pickFiles(false, '.bpt,application/json'); if (!fl || !fl[0]) return; try { tpl = loaded = parseTemplate(fl[0].bytes); describe(); } catch (e) { toast(e.message, 'error'); } } }, 'Load a template file…');
      const pickBtn = h('button.btn', { type: 'button', onclick: async () => { const fl = await pickFiles(true); if (!fl || !fl.length) return; files = fl; fileList.textContent = files.length + ' file' + (files.length === 1 ? '' : 's') + ': ' + files.slice(0, 8).map(x => x.name).join(', ') + (files.length > 8 ? '…' : ''); } }, 'Choose data files…');
      const f = form([{ type: 'custom', el: h('div', tplInfo, h('div', { style: { marginTop: '6px' } }, loadBtn)) },
        { type: 'custom', el: h('div', h('div', pickBtn), fileList) },
        { key: 'collect', label: 'Gather', type: 'checks', options: [['params', 'Fit parameters and their errors'], ['r2', 'R² of the fits'], ['stats', 'Statistics of the data (N, mean, SD, min, max)']], value: ['params', 'r2'] },
        { key: 'keep', label: 'Keep a workbook and its graphs for each file (in a folder)', type: 'check', value: true },
        { key: 'svg', label: 'Also save the graphs of every file (SVG files in a zip)', type: 'check' }]);
      const r = await dialog({ title: 'Batch processing', body: f.el, wide: true, buttons: [{ label: 'Cancel', value: null }, { label: 'Run', value: 'ok', primary: true }],
        validate: () => (!tpl ? 'Choose a template.' : !files.length ? 'Choose the data files.' : '') });
      if (r !== 'ok') return;
      const v = f.values();
      return runInApp(tpl, files, { collect: { params: v.collect.includes('params'), r2: v.collect.includes('r2'), stats: v.collect.includes('stats') }, keep: v.keep, svg: v.svg });
    }
    /** Run and report (also used by tests). */
    async function runInApp(tpl, files, opts) {
      const a = app();
      let out;
      a.commit('Batch processing (' + files.length + ' files)', () => {
        out = run(a.project, tpl, files, Object.assign({ refits: () => BP.analysis.refits(a) }, opts));
        const b = H().newBook('Batch summary', [{ name: 'Summary', columns: out.columns }]);
        b.comments = 'Batch processing with the template ' + tpl.name + ': ' + files.length + ' file(s).';
        out.summary = b;
        const { kv, table, txt } = H();
        const blocks = [kv([['Template', tpl.name], ['Files', files.length], ['Done', files.length - out.errors.length]])];
        if (out.columns.length > 1) blocks.push(table(out.columns.map(c => c.longName), out.rows.map((rw, i) => out.columns.map(c => c.data[i]))));
        if (out.errors.length) blocks.push(txt('Not processed: ' + out.errors.join('; '), 'warn'));
        H().log('Batch processing', blocks, tpl.name);
      });
      a.showWindow(out.summary.id);
      if (opts.svg && out.svgs.length) {
        const zip = BP.zip.writeZip(out.svgs.map(s => ({ name: s.name, data: s.data })));
        await a.saveBytes(U.safeFile(tpl.name) + '_graphs.zip', zip, 'application/zip');
      }
      toast('Batch processing: ' + (files.length - out.errors.length) + ' of ' + files.length + ' files done.', out.errors.length ? 'error' : 'ok');
      return out;
    }
    BP.analysis.extend({ batch: batchDialog, saveTemplate, newFromTemplate });
    Object.assign(BP.batch, { openTemplate: (a, name, bytes) => { A = a; return openTemplate(name, bytes); }, runInApp: (a, tpl, files, opts) => { A = a; return runInApp(tpl, files, opts || {}); } });
  }

  BP.batch = { FORMAT, dependents, templateOf, parseTemplate, isTemplate, instantiate, fill, run, defaultInputs };
  if (typeof document !== 'undefined' && BP.ui && BP.analysis) ui();
})(typeof window !== 'undefined' ? (window.BP = window.BP || {}) : (globalThis.BP = globalThis.BP || {}));
