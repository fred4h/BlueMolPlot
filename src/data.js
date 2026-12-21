/* BlueMolPlot — the data model (BP.data): projects, folders, workbooks with worksheets and columns, matrices, notes,
 * and the operations on them. Graph windows are created by BP.graph; this module only keeps them in the project.
 *
 * project = { format: 'blueplot-project', version, name, folders: [{id, name, parent}], windows: [window], active }
 * window  = { id, kind: 'book' | 'matrix' | 'graph' | 'note', name, title, folder, comments, created }
 *   book:   sheets: [sheet], activeSheet
 *   matrix: nx, ny, x0, x1, y0, y1, z (row-major, ny rows of nx values), zName, zUnits, xName, yName
 *   note:   text
 * sheet   = { id, name, columns: [column], report? }
 * column  = { id, name (short: A, B…), longName, units, comments, role: X|Y|Z|xErr|yErr|label|none,
 *             type: 'num' | 'text' | 'date', data: [numbers (NaN = empty) or texts], formula, digits }
 * Dates are numbers: milliseconds since 1970-01-01 UTC. No DOM code (tested in Node). */
(function (BP) {
  'use strict';
  const U = BP.util;
  const ROLES = ['X', 'Y', 'Z', 'xErr', 'yErr', 'label', 'none'];
  const ROLE_NAMES = { X: 'X', Y: 'Y', Z: 'Z', xErr: 'X error', yErr: 'Y error', label: 'Label', none: 'Disregard' };

  // ---------------------------------------------------------------- creation
  function newProject(name) {
    return { format: 'blueplot-project', version: 1, name: name || 'Untitled', folders: [{ id: 'root', name: 'Project', parent: null }], windows: [], active: null, created: new Date().toISOString() };
  }
  /** A window name not yet used in the project: Book1, Book2… */
  function nextName(p, prefix) {
    const used = new Set(p.windows.map(w => w.name));
    for (let k = 1; ; k++) if (!used.has(prefix + k)) return prefix + k;
  }
  function addWindow(p, w, folder) {
    w.folder = folder || w.folder || 'root';
    if (!p.folders.some(f => f.id === w.folder)) w.folder = 'root';
    p.windows.push(w);
    p.active = w.id;
    return w;
  }
  function newColumn(name, opts) {
    return Object.assign({ id: U.uid('c'), name, longName: '', units: '', comments: '', role: 'Y', type: 'num', data: [], formula: '' }, opts || {});
  }
  function newSheet(name, ncols) {
    const s = { id: U.uid('s'), name: name || 'Sheet1', columns: [] };
    for (let k = 0; k < (ncols === undefined ? 2 : ncols); k++) s.columns.push(newColumn(U.colLetter(k), { role: k === 0 ? 'X' : 'Y' }));
    return s;
  }
  function newBook(p, opts) {
    opts = opts || {};
    const b = { id: U.uid('b'), kind: 'book', name: opts.name || nextName(p, 'Book'), title: opts.title || '', comments: '', created: new Date().toISOString(),
      sheets: opts.sheets || [newSheet('Sheet1', opts.ncols)], activeSheet: 0 };
    return addWindow(p, b, opts.folder);
  }
  function newMatrix(p, opts) {
    opts = opts || {};
    const nx = opts.nx || 32, ny = opts.ny || 32;
    const m = { id: U.uid('m'), kind: 'matrix', name: opts.name || nextName(p, 'MBook'), title: opts.title || '', comments: '', created: new Date().toISOString(),
      nx, ny, x0: opts.x0 === undefined ? 1 : opts.x0, x1: opts.x1 === undefined ? nx : opts.x1, y0: opts.y0 === undefined ? 1 : opts.y0, y1: opts.y1 === undefined ? ny : opts.y1,
      z: opts.z || new Array(nx * ny).fill(NaN), zName: opts.zName || 'Z', zUnits: opts.zUnits || '', xName: opts.xName || 'X', yName: opts.yName || 'Y', formula: opts.formula || '' };
    return addWindow(p, m, opts.folder);
  }
  function newNote(p, opts) {
    opts = opts || {};
    const n = { id: U.uid('n'), kind: 'note', name: opts.name || nextName(p, 'Notes'), title: opts.title || '', comments: '', created: new Date().toISOString(), text: opts.text || '' };
    return addWindow(p, n, opts.folder);
  }
  function newFolder(p, name, parent) {
    const f = { id: U.uid('f'), name: name || 'Folder', parent: parent || 'root' };
    p.folders.push(f);
    return f;
  }

  // ---------------------------------------------------------------- lookups
  const win = (p, id) => p.windows.find(w => w.id === id) || null;
  const byName = (p, name) => p.windows.find(w => w.name === name) || null;
  function sheetOf(p, bookId, sheetId) {
    const b = win(p, bookId);
    if (!b || b.kind !== 'book') return null;
    return b.sheets.find(s => s.id === sheetId) || null;
  }
  /** A column reference {book, sheet, col} (ids) to the column, or null when it no longer exists. */
  function colOf(p, ref) {
    if (!ref) return null;
    const s = sheetOf(p, ref.book, ref.sheet);
    return s ? s.columns.find(c => c.id === ref.col) || null : null;
  }
  const rowCount = sheet => sheet.columns.reduce((m, c) => Math.max(m, c.data.length), 0);
  /** A column label for users: "Long name (units)" or the short name. */
  const colLabel = (c, withUnits) => (c.longName || c.name) + (withUnits !== false && c.units ? ' (' + c.units + ')' : '');
  /** The column's values as numbers (NaN where empty or not a number). */
  function numbers(c) {
    const d = c.data, n = d.length, out = new Float64Array(n);
    for (let i = 0; i < n; i++) { const v = d[i]; out[i] = typeof v === 'number' ? v : v === null || v === undefined || v === '' ? NaN : U.parseNum(v); }
    return out;
  }
  /** The X column for a Y column: the nearest X to its left (Origin's convention), or null (then row numbers). */
  function xFor(sheet, col) {
    const i = sheet.columns.indexOf(col);
    for (let k = i - 1; k >= 0; k--) if (sheet.columns[k].role === 'X') return sheet.columns[k];
    for (let k = i + 1; k < sheet.columns.length; k++) if (sheet.columns[k].role === 'X') return sheet.columns[k];
    return null;
  }
  /** The error column attached to a Y column: the next yErr (or xErr) column to its right, before another Y. */
  function errFor(sheet, col, role) {
    const i = sheet.columns.indexOf(col);
    for (let k = i + 1; k < sheet.columns.length; k++) {
      const c = sheet.columns[k];
      if (c.role === (role || 'yErr')) return c;
      if (c.role === 'Y' || c.role === 'X') break;
    }
    return null;
  }

  // ---------------------------------------------------------------- columns and cells
  /** The next free short name in a sheet: A, B, … Z, AA… */
  function freeName(sheet) {
    const used = new Set(sheet.columns.map(c => c.name));
    for (let k = 0; ; k++) if (!used.has(U.colLetter(k))) return U.colLetter(k);
  }
  function addColumn(sheet, opts, at) {
    const c = newColumn((opts && opts.name) || freeName(sheet), Object.assign({}, opts));
    if (c.name !== (opts && opts.name) || !c.name) c.name = freeName(sheet);
    if (sheet.columns.some(x => x !== c && x.name === c.name)) c.name = freeName(sheet);
    if (at === undefined || at < 0 || at > sheet.columns.length) sheet.columns.push(c); else sheet.columns.splice(at, 0, c);
    return c;
  }
  function deleteColumns(sheet, ids) { const set = new Set(ids); sheet.columns = sheet.columns.filter(c => !set.has(c.id)); }
  /** A value typed in a cell: a number when it reads as one (a date for date columns), text otherwise. */
  function cellValue(c, text, comma) {
    if (typeof text === 'number') return text;
    const s = String(text === null || text === undefined ? '' : text);
    if (s.trim() === '') return c.type === 'text' ? '' : NaN;
    if (c.type === 'text') return s;
    if (c.type === 'date') { const t = parseDate(s); return isFinite(t) ? t : s; }
    const v = U.parseNum(s, comma);
    return isNaN(v) && !/^\s*nan\s*$/i.test(s) ? s : v;
  }
  function setCell(c, row, text, comma) {
    while (c.data.length <= row) c.data.push(c.type === 'text' ? '' : NaN);
    c.data[row] = cellValue(c, text, comma);
    trimTail(c);
  }
  /** Drop empty cells at the end of a column. */
  function trimTail(c) {
    let n = c.data.length;
    while (n > 0) { const v = c.data[n - 1]; if ((typeof v === 'number' && isNaN(v)) || v === '' || v === null || v === undefined) n--; else break; }
    if (n < c.data.length) c.data.length = n;
  }
  function insertRows(sheet, at, count) {
    for (const c of sheet.columns) if (c.data.length > at) c.data.splice(at, 0, ...new Array(count).fill(c.type === 'text' ? '' : NaN));
  }
  function deleteRows(sheet, at, count) {
    for (const c of sheet.columns) if (c.data.length > at) { c.data.splice(at, count); trimTail(c); }
  }
  /** Guess a column type from its values: 'num' when most non-empty values are numbers, 'date' for ISO dates. */
  function detectType(values) {
    let num = 0, date = 0, text = 0;
    for (const v of values) {
      if (v === '' || v === null || v === undefined || (typeof v === 'number' && isNaN(v)) || U.isMissing(v)) continue;   // NA, --, #N/A: empty cells
      if (typeof v === 'number') { num++; continue; }
      if (!isNaN(U.parseNum(v))) num++;
      else if (isFinite(parseDate(v))) date++;
      else text++;
    }
    const n = num + date + text;
    if (!n) return 'num';
    if (num / n >= 0.8) return 'num';
    if (date / n >= 0.8) return 'date';
    return 'text';
  }
  /** ISO-like dates and times ("2024-05-01", "2024-05-01 13:20:05", "2024-05-01T13:20:05Z") to milliseconds (UTC). */
  function parseDate(s) {
    const m = /^\s*(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2}(?:\.\d+)?))?)?\s*(Z|[+-]\d{2}:?\d{2})?\s*$/.exec(String(s));
    if (!m) return NaN;
    return utcTime(+m[1], +m[2], +m[3], +(m[4] || 0), +(m[5] || 0), parseFloat(m[6] || 0), m[7]);
  }
  /** Milliseconds (UTC) of a calendar date and time, or NaN when it does not exist (31 February, 25:00): no roll-over
   *  into the next month or day. Years 0–99 are those years, not 1900–1999. zone: 'Z', '+hh:mm' or '-hhmm'. */
  function utcTime(y, mo, d, h, mi, sec, zone) {
    const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0, days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1];
    if (!(mo >= 1 && mo <= 12 && d >= 1 && d <= days && h >= 0 && h <= 23 && mi >= 0 && mi <= 59 && sec >= 0 && sec < 60)) return NaN;
    const dt = new Date(0);
    dt.setUTCFullYear(y, mo - 1, d);
    dt.setUTCHours(h, mi, 0, 0);
    let t = dt.getTime() + Math.round(sec * 1000);
    if (zone && zone !== 'Z') { const sg = zone[0] === '-' ? -1 : 1, hh = +zone.substr(1, 2), mm = +zone.substr(-2); t -= sg * (hh * 60 + mm) * 60000; }
    return t;
  }
  function formatDate(t, withTime) {
    if (!isFinite(t)) return '';
    const d = new Date(t), p = v => String(v).padStart(2, '0'), y = d.getUTCFullYear();
    const day = (y >= 0 ? String(y).padStart(4, '0') : '-' + String(-y).padStart(4, '0')) + '-' + p(d.getUTCMonth() + 1) + '-' + p(d.getUTCDate());
    if (withTime === false) return day;
    const sec = d.getUTCSeconds() + d.getUTCMilliseconds() / 1000;
    return withTime || d.getUTCHours() || d.getUTCMinutes() || sec ? day + ' ' + p(d.getUTCHours()) + ':' + p(d.getUTCMinutes()) + (sec ? ':' + (sec < 10 ? '0' : '') + +sec.toFixed(3) : '') : day;
  }
  /** Text of a cell for display and copying. */
  function cellText(c, v) {
    if (v === null || v === undefined) return '';
    if (typeof v === 'number') {
      if (isNaN(v)) return '';
      if (c && c.type === 'date') return formatDate(v);
      return U.fmt(v, c && c.digits ? c.digits : 10);
    }
    return String(v);
  }
  /** Change a column's type, converting its values. */
  function setType(c, type) {
    if (c.type === type) return;
    c.data = c.data.map(v => {
      if (type === 'text') return cellText(c, v);
      if (type === 'date') return typeof v === 'number' ? v : parseDate(v);
      return typeof v === 'number' ? v : U.parseNum(v);
    });
    c.type = type;
    trimTail(c);
  }

  // ---------------------------------------------------------------- formulas (F(x) row)
  /** How formulas find columns by name, everywhere: the short name (A, B…) first, then the long name. A long name that
   *  several columns share is ambiguous: using it is an error (the short names tell them apart). */
  function columnFinder(sheet) {
    const byName = new Map(), byLong = new Map();
    for (const c of sheet.columns) {
      if (!byName.has(c.name)) byName.set(c.name, c);
      if (c.longName) byLong.set(c.longName, byLong.has(c.longName) && byLong.get(c.longName) !== c ? false : c);
    }
    return n => {
      if (byName.has(n)) return byName.get(n);
      const c = byLong.get(n);
      if (c === false) throw new Error('Several columns are called "' + n + '": use their short names (A, B…) in the formula.');
      return c || null;
    };
  }
  /** A column's values as formulas read them (texts as they are, other columns as numbers), converted once. */
  function formulaReader(find) {
    const cache = new Map();
    return name => { if (!cache.has(name)) { const d = find(name); cache.set(name, d ? (d.type === 'text' ? d.data : Array.from(numbers(d))) : null); } return cache.get(name); };
  }
  /** Recalculate the formula columns of a sheet in dependency order. Returns {done: [names], errors: {name: msg}}. */
  function recalc(sheet, only) {
    const F = BP.formula, find = columnFinder(sheet);
    const errors = {}, compiled = new Map();
    for (const c of sheet.columns) {
      if (!c.formula || (only && !only.includes(c.id))) continue;
      try {
        const fc = F.compile(c.formula, { columns: n => !!find(n) });
        if ([...fc.refs].some(r => find(r) === c)) errors[c.name] = 'A kept formula cannot use its own column (it would change every time); write the result to another column, or apply the formula once.';
        else compiled.set(c, fc);
      } catch (e) { errors[c.name] = e.message; }
    }
    // order: a formula after the formulas it uses. Every column of a loop is reported, and so is every formula that
    // uses a column whose formula cannot be computed (it would otherwise be computed from stale values)
    const order = [], state = new Map(), stack = [];   // state: 1 being visited, 2 can be computed, 3 cannot
    const visit = c => {
      const s = state.get(c);
      if (s === 2) return true;
      if (s === 3) return false;
      if (s === 1) {
        const loop = stack.slice(stack.indexOf(c));
        for (const m of loop) errors[m.name] = 'The formula refers to itself through other columns (' + loop.concat([c]).map(x => x.name).join(' → ') + ').';
        return false;
      }
      state.set(c, 1); stack.push(c);
      let ok = true;
      for (const r of compiled.get(c).refs) {
        const d = find(r);
        if (!d || d === c) continue;
        const bad = compiled.has(d) ? !visit(d) : !!(d.formula && errors[d.name]);
        if (bad) { ok = false; if (!errors[c.name]) errors[c.name] = 'It uses column ' + d.name + ', whose formula cannot be computed.'; break; }
      }
      stack.pop();
      state.set(c, ok ? 2 : 3);
      if (ok) order.push(c);
      return ok;
    };
    for (const c of compiled.keys()) visit(c);
    const done = [];
    for (const c of order) {
      if (errors[c.name]) continue;
      const fc = compiled.get(c), refs = [...fc.refs].map(find).filter(d => d && d !== c);
      const failed = refs.find(d => errors[d.name]);
      if (failed) { errors[c.name] = 'It uses column ' + failed.name + ', whose formula cannot be computed.'; continue; }
      // rows: as many as the longest column the formula uses; a formula of no column (5, n, rand()) fills the rows of
      // the sheet (or the number of rows it was given)
      let n = 0;
      if (refs.length) for (const d of refs) n = Math.max(n, d.data.length);
      else if (c.formulaRows > 0) n = c.formulaRows;
      else for (const d of sheet.columns) if (d !== c) n = Math.max(n, d.data.length);
      if (!refs.length) n = Math.max(1, n);
      try {
        const env = { i: 1, n, vars: {}, col: formulaReader(find), cache: {} }, out = new Array(n);
        for (let r = 1; r <= n; r++) { env.i = r; const v = fc.eval(env); out[r - 1] = typeof v === 'number' ? v : NaN; }
        c.data = out;
        if (c.type !== 'date') c.type = 'num';   // a date column keeps showing dates (its formula computes times)
        trimTail(c);
        done.push(c.name);
      } catch (e) { errors[c.name] = e instanceof RangeError ? 'The formula is too complex to compute.' : e.message; }
    }
    return { done, errors };
  }

  // ---------------------------------------------------------------- whole-sheet operations
  /** Sort the rows of a sheet by one or more columns (keys: [{col, desc}]); empty cells go last. */
  function sortSheet(sheet, keys) {
    const n = rowCount(sheet), idx = Array.from({ length: n }, (_, i) => i);
    const cmp = (a, b) => {
      for (const k of keys) {
        const va = k.col.data[a], vb = k.col.data[b];
        const ea = va === undefined || va === '' || (typeof va === 'number' && isNaN(va)), eb = vb === undefined || vb === '' || (typeof vb === 'number' && isNaN(vb));
        if (ea || eb) { if (ea && eb) continue; return ea ? 1 : -1; }
        let r = typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb), undefined, { numeric: true });
        if (r) return k.desc ? -r : r;
      }
      return a - b;
    };
    idx.sort(cmp);
    for (const c of sheet.columns) { const d = c.data, nd = idx.map(i => (i < d.length ? d[i] : c.type === 'text' ? '' : NaN)); c.data = nd; trimTail(c); }
  }
  /** A new sheet holding the rows of `sheet` for which the formula is true (e.g. "A > 5 and B < 2"). */
  function filterRows(sheet, formula) {
    const find = columnFinder(sheet), n = rowCount(sheet), keep = BP.formula.evalColumn(formula, n, formulaReader(find), { columns: name => !!find(name) });
    const out = { id: U.uid('s'), name: sheet.name + ' filtered', columns: sheet.columns.map(c => Object.assign(U.clone(Object.assign({}, c, { data: [] })), { id: U.uid('c'), formula: '' })) };
    for (let r = 0; r < n; r++) if (keep[r]) sheet.columns.forEach((c, k) => out.columns[k].data.push(r < c.data.length ? c.data[r] : (c.type === 'text' ? '' : NaN)));
    return out;
  }
  /** Rows become columns (numbers only; the first column's values become the new long names when they are text). */
  function transposeSheet(sheet) {
    const n = rowCount(sheet), first = sheet.columns[0], namesFromFirst = first && first.type === 'text';
    const src = namesFromFirst ? sheet.columns.slice(1) : sheet.columns;
    const out = { id: U.uid('s'), name: sheet.name + ' transposed', columns: [] };
    out.columns.push(newColumn('A', { role: 'X', type: 'text', longName: 'Column', data: src.map(c => colLabel(c)) }));
    // each new column holds one value of every old column: numbers or dates when all of them are, text otherwise
    const type = sameType(src);
    for (let r = 0; r < n; r++) {
      out.columns.push(newColumn(U.colLetter(r + 1), { role: 'Y', type, longName: namesFromFirst ? cellText(first, first.data[r]) : 'Row ' + (r + 1), data: src.map(c => valueAs(c, r < c.data.length ? c.data[r] : NaN, type)) }));
    }
    return out;
  }
  const isEmpty = v => v === undefined || v === null || v === '' || (typeof v === 'number' && isNaN(v));
  /** The type that values from these columns can share: theirs when they all have one, text otherwise. */
  function sameType(cols) { const t = new Set(cols.map(c => c.type || 'num')); return t.size === 1 ? [...t][0] : 'text'; }
  /** A value of column c for a column of the given type (as its text when that is text and c is not). */
  const valueAs = (c, v, type) => (type === 'text' && c.type !== 'text' ? cellText(c, v) : isEmpty(v) && type === 'text' ? '' : v);
  /** Stack columns into one value column plus a group column (for box plots and ANOVA). Empty cells are left out. */
  function stackColumns(cols) {
    const g = [], v = [], type = sameType(cols);
    for (const c of cols) for (const x of c.data) { if (isEmpty(x)) continue; g.push(colLabel(c, false)); v.push(valueAs(c, x, type)); }
    return { id: U.uid('s'), name: 'Stacked', columns: [newColumn('A', { role: 'X', type: 'text', longName: 'Group', data: g }), newColumn('B', { role: 'Y', type, longName: 'Value', data: v })] };
  }
  /** Split a value column by the groups of another column: one column per group (the inverse of stack). Groups are told
   *  apart by their values, not by how they are shown (1.0000000001 and 1.0000000002 are two groups); rows without a
   *  group are left out, and a missing value is an empty cell. */
  function unstack(groupCol, valueCol) {
    const map = new Map(), blank = valueCol.type === 'text' ? '' : NaN;
    for (let r = 0; r < groupCol.data.length; r++) {
      const g = groupCol.data[r];
      if (isEmpty(g)) continue;
      const key = (typeof g === 'number' ? 'n' : 's') + g;
      if (!map.has(key)) map.set(key, { g, vals: [] });
      map.get(key).vals.push(r < valueCol.data.length ? valueCol.data[r] : blank);
    }
    const groups = [...map.values()], label = groups.map(x => cellText(groupCol, x.g)), count = new Map();
    for (const l of label) count.set(l, (count.get(l) || 0) + 1);
    const s = { id: U.uid('s'), name: 'Unstacked', columns: [] };
    groups.forEach((x, k) => {
      const name = count.get(label[k]) > 1 && typeof x.g === 'number' ? String(x.g) : label[k];   // full precision where needed
      s.columns.push(newColumn(U.colLetter(k), { role: 'Y', type: valueCol.type || 'num', digits: valueCol.digits, longName: name, units: valueCol.units, data: x.vals }));
    });
    return s;
  }

  // ---------------------------------------------------------------- matrices
  const mx = (m, i) => (m.nx > 1 ? m.x0 + (m.x1 - m.x0) * i / (m.nx - 1) : m.x0);
  const my = (m, j) => (m.ny > 1 ? m.y0 + (m.y1 - m.y0) * j / (m.ny - 1) : m.y0);
  /** Fill a matrix from a formula of x, y, i, j (e.g. "sin(x)*cos(y)"). */
  function matrixFromFormula(m, src) {
    const f = BP.formula.makeFunction(src, ['x', 'y', 'i', 'j']);
    for (let j = 0; j < m.ny; j++) for (let i = 0; i < m.nx; i++) m.z[j * m.nx + i] = f({ x: mx(m, i), y: my(m, j), i: i + 1, j: j + 1 });
    m.formula = src;
  }
  /** Scattered or gridded X, Y, Z columns to a regular matrix. A complete regular grid is used as it is; otherwise
   *  each node gets a value from its nearest points: opts.method 'plane' (default) fits a plane to them by weighted
   *  least squares (weights 1/d², so planes are reproduced exactly and the data points are kept), 'idw' takes their
   *  inverse-distance weighted mean (Shepard). opts.nx, opts.ny: size; opts.neighbours: points used per node. */
  function xyzToMatrix(x, y, z, opts) {
    opts = opts || {};
    // repeated (x, y) points: the mean of their z (otherwise a repeat could fill in for a missing node of a grid)
    const acc = new Map();
    for (let i = 0; i < Math.min(x.length, y.length, z.length); i++) {
      if (!(isFinite(x[i]) && isFinite(y[i]) && isFinite(z[i]))) continue;
      const key = x[i] + ',' + y[i], a = acc.get(key);
      if (a) { a[2] += z[i]; a[3]++; } else acc.set(key, [x[i], y[i], z[i], 1]);
    }
    const pts = [...acc.values()].map(a => [a[0], a[1], a[2] / a[3]]);
    if (pts.length < 3) throw new Error('At least 3 points with X, Y and Z values are needed.');
    const ux = [...new Set(pts.map(p => p[0]))].sort((a, b) => a - b), uy = [...new Set(pts.map(p => p[1]))].sort((a, b) => a - b);
    if (!opts.nx && ux.length * uy.length === pts.length && ux.length > 1 && uy.length > 1) {
      const z2 = new Array(ux.length * uy.length).fill(NaN), ix = new Map(ux.map((v, k) => [v, k])), iy = new Map(uy.map((v, k) => [v, k]));
      for (const p of pts) z2[iy.get(p[1]) * ux.length + ix.get(p[0])] = p[2];
      const even = a => a.every((v, k) => k === 0 || Math.abs((v - a[k - 1]) - (a[1] - a[0])) <= 1e-6 * Math.abs(a[a.length - 1] - a[0]));
      if (even(ux) && even(uy)) return { nx: ux.length, ny: uy.length, x0: ux[0], x1: ux[ux.length - 1], y0: uy[0], y1: uy[uy.length - 1], z: z2, method: 'grid' };
    }
    const method = opts.method === 'idw' ? 'idw' : 'plane';
    const nx = opts.nx || Math.min(200, Math.max(20, Math.round(Math.sqrt(pts.length) * 2))), ny = opts.ny || nx;
    const [xa, xb] = U.extent(pts.map(p => p[0])), [ya, yb] = U.extent(pts.map(p => p[1]));
    const sx = (xb - xa) || 1, sy = (yb - ya) || 1, k = Math.min(opts.neighbours || (method === 'plane' ? 12 : 8), pts.length);
    // nearest points through a k-d tree on the scaled coordinates (fast also when the points lie on a few lines)
    const n = pts.length, PX = new Float64Array(n), PY = new Float64Array(n), order = new Int32Array(n);
    for (let i = 0; i < n; i++) { PX[i] = (pts[i][0] - xa) / sx; PY[i] = (pts[i][1] - ya) / sy; order[i] = i; }
    const build = (lo, hi, depth) => {
      if (hi - lo <= 8) return { lo, hi };
      const P = depth % 2 ? PY : PX, mid = (lo + hi) >> 1;
      order.subarray(lo, hi).sort((a, b) => P[a] - P[b]);
      return { axis: depth % 2, split: P[order[mid]], left: build(lo, mid, depth + 1), right: build(mid, hi, depth + 1) };
    };
    const root = build(0, n, 0), bestD = new Float64Array(k), bestI = new Int32Array(k);
    let found = 0, qx = 0, qy = 0;
    const search = node => {
      if (node.left === undefined) {
        for (let t = node.lo; t < node.hi; t++) {
          const i = order[t], dd = (PX[i] - qx) ** 2 + (PY[i] - qy) ** 2;
          if (found === k && dd >= bestD[k - 1]) continue;
          let m = found < k ? found++ : k - 1;
          while (m > 0 && bestD[m - 1] > dd) { bestD[m] = bestD[m - 1]; bestI[m] = bestI[m - 1]; m--; }
          bestD[m] = dd; bestI[m] = i;
        }
        return;
      }
      const diff = (node.axis ? qy : qx) - node.split;
      search(diff < 0 ? node.left : node.right);
      if (found < k || diff * diff < bestD[found - 1]) search(diff < 0 ? node.right : node.left);
    };
    const idw = d => { let ws = 0, s = 0; for (const [dd, p] of d) { const w = 1 / dd; ws += w; s += w * p[2]; } return s / ws; };
    const z2 = new Array(nx * ny);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const gx = xa + (xb - xa) * i / Math.max(1, nx - 1), gy = ya + (yb - ya) * j / Math.max(1, ny - 1);
      qx = (gx - xa) / sx; qy = (gy - ya) / sy; found = 0;
      search(root);
      const d = [];
      for (let t = 0; t < found; t++) d.push([bestD[t], pts[bestI[t]]]);
      if (d[0][0] < 1e-18) { z2[j * nx + i] = d[0][1][2]; continue; }
      if (method === 'idw' || d.length < 3) { z2[j * nx + i] = idw(d); continue; }
      // z ≈ a + b·u + c·v around the node (u, v scaled offsets): the value at the node is a
      const S = [0, 0, 0, 0, 0, 0], t = [0, 0, 0];
      for (const [dd, p] of d) {
        const w = 1 / dd, u = (p[0] - gx) / sx, v = (p[1] - gy) / sy;
        S[0] += w; S[1] += w * u; S[2] += w * v; S[3] += w * u * u; S[4] += w * u * v; S[5] += w * v * v;
        t[0] += w * p[2]; t[1] += w * u * p[2]; t[2] += w * v * p[2];
      }
      const [a, b, c, e, f, g] = S;
      const A = e * g - f * f, B = c * f - b * g, C = b * f - c * e, det = a * A + b * B + c * C;
      if (!(Math.abs(det) > 1e-12 * a * e * g)) { z2[j * nx + i] = idw(d); continue; } // points in a line
      z2[j * nx + i] = (A * t[0] + B * t[1] + C * t[2]) / det;
    }
    return { nx, ny, x0: xa, x1: xb, y0: ya, y1: yb, z: z2, method };
  }
  /** A matrix as three columns X, Y, Z. */
  function matrixToXYZ(m) {
    const x = [], y = [], z = [];
    for (let j = 0; j < m.ny; j++) for (let i = 0; i < m.nx; i++) { x.push(mx(m, i)); y.push(my(m, j)); z.push(m.z[j * m.nx + i]); }
    return { x, y, z };
  }

  // ---------------------------------------------------------------- project files
  /** ±Infinity in a numeric column or matrix (JSON has no infinity: they are written as {"$n": "Infinity"}). */
  function hasInfinity(p) {
    const any = a => { for (const v of a) if (v === Infinity || v === -Infinity) return true; return false; };
    for (const w of p.windows || []) {
      if (w.kind === 'book') { for (const s of w.sheets || []) for (const c of s.columns || []) if (c.type !== 'text' && Array.isArray(c.data) && any(c.data)) return true; }
      else if (w.kind === 'matrix' && Array.isArray(w.z) && any(w.z)) return true;
    }
    return false;
  }
  const infReplacer = (k, v) => (v === Infinity ? { $n: 'Infinity' } : v === -Infinity ? { $n: '-Infinity' } : v);
  /** A cell value read back from JSON: null is an empty cell (NaN), {"$n": "±Infinity"} the infinity. */
  const fromJSONValue = v => (v === null ? NaN : v !== null && typeof v === 'object' ? (v.$n === 'Infinity' ? Infinity : v.$n === '-Infinity' ? -Infinity : NaN) : v);
  /** The project (or a window) as JSON text, ±Infinity included (NaN is written as null and read back as NaN). */
  function stringify(p) { return JSON.stringify(p, (p.windows ? hasInfinity(p) : hasInfinity({ windows: [p] })) ? infReplacer : undefined); }
  function serialize(p) {
    p.modified = new Date().toISOString();
    p.app = 'BlueMolPlot ' + (BP.version || '');
    return stringify(p);
  }
  function revive(p) {
    if (!p || typeof p !== 'object' || p.format !== 'blueplot-project') throw new Error('This is not a BlueMolPlot project file.');
    if (!(p.version >= 1)) throw new Error('Unknown project version.');
    if (p.version > 1) p.warnings = ['This project was saved by a newer BlueMolPlot (format ' + p.version + '); some parts may be missing.'];
    p.folders = Array.isArray(p.folders) && p.folders.length ? p.folders : [{ id: 'root', name: 'Project', parent: null }];
    if (!p.folders.some(f => f.id === 'root')) p.folders.unshift({ id: 'root', name: 'Project', parent: null });
    // damaged or hand-edited files: entries that are not objects are dropped, ids that are missing or used twice where
    // they are looked up (windows in the project, sheets in a book, columns in a sheet) are replaced, and references keep
    // pointing to the first; cells hold numbers or texts only, and a matrix has nx·ny values
    const freshId = (o, prefix, ids) => { if (typeof o.id !== 'string' || !o.id || ids.has(o.id)) o.id = U.uid(prefix); ids.add(o.id); };
    const winIds = new Set();
    p.windows = Array.isArray(p.windows) ? p.windows.filter(w => w && typeof w === 'object' && typeof w.id === 'string' && ['book', 'matrix', 'graph', 'note'].includes(w.kind)) : [];
    for (const w of p.windows) {
      freshId(w, w.kind[0], winIds);
      if (typeof w.name !== 'string') w.name = w.kind;
      if (w.kind === 'book') {
        w.sheets = Array.isArray(w.sheets) ? w.sheets.filter(s => s && typeof s === 'object') : [];
        if (!w.sheets.length) w.sheets = [newSheet('Sheet1')];
        const sheetIds = new Set();
        for (const s of w.sheets) {
          freshId(s, 's', sheetIds);
          if (typeof s.name !== 'string') s.name = 'Sheet';
          s.columns = Array.isArray(s.columns) ? s.columns.filter(c => c && typeof c === 'object') : [];
          const names = new Set(), colIds = new Set();
          for (const c of s.columns) {
            freshId(c, 'c', colIds);
            if (typeof c.name !== 'string' || !c.name || names.has(c.name)) c.name = freeName(s);
            names.add(c.name);
            if (!['num', 'text', 'date'].includes(c.type)) c.type = 'num';
            c.data = Array.isArray(c.data) ? c.data : [];
            c.data = c.type === 'text' ? c.data.map(v => (typeof v === 'string' ? v : v === null || v === undefined ? '' : String(v))) : c.data.map(v => (typeof v === 'number' || typeof v === 'string' ? v : fromJSONValue(v)));
            if (!ROLES.includes(c.role)) c.role = 'Y';
            for (const k of ['longName', 'units', 'comments', 'formula']) if (typeof c[k] !== 'string') c[k] = '';
          }
        }
        w.activeSheet = Math.min(Math.max(0, w.activeSheet | 0), w.sheets.length - 1);
      } else if (w.kind === 'matrix') {
        w.nx = Math.max(1, Math.round(+w.nx) || 1); w.ny = Math.max(1, Math.round(+w.ny) || 1);
        const z = Array.isArray(w.z) ? w.z.map(v => (typeof v === 'number' ? v : fromJSONValue(v))) : [], size = w.nx * w.ny;
        w.z = z.length === size ? z : z.slice(0, size).concat(new Array(Math.max(0, size - z.length)).fill(NaN));
        for (const k of ['x0', 'x1', 'y0', 'y1']) if (typeof w[k] !== 'number' || !isFinite(w[k])) w[k] = k[1] === '0' ? 1 : k[0] === 'x' ? w.nx : w.ny;
      } else if (w.kind === 'note' && typeof w.text !== 'string') w.text = '';
      else if (w.kind === 'graph' && BP.graph) BP.graph.reviveGraph(w);
      if (!p.folders.some(f => f.id === w.folder)) w.folder = 'root';
    }
    if (!p.windows.some(w => w.id === p.active)) p.active = p.windows.length ? p.windows[0].id : null;
    return p;
  }
  /** A project from file bytes: JSON text, or gzip-compressed JSON. */
  function parseProject(bytes) {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const text = new TextDecoder('utf-8').decode(BP.zip.isGzip(b) ? BP.zip.gunzip(b) : b);
    let p;
    try { p = JSON.parse(text); } catch (e) { throw new Error('The project file is damaged (' + e.message + ').'); }
    return revive(p);
  }
  /** A copy of a window with new ids for it, its sheets and columns (or its layers and plots), and every value kept. */
  function duplicateWindow(p, w) {
    const c = JSON.parse(stringify(w));
    c.id = U.uid(w.kind[0]);
    c.name = nextName(p, w.name.replace(/\d+$/, ''));
    if (c.kind === 'book') for (const s of c.sheets) { s.id = U.uid('s'); for (const col of s.columns) { col.id = U.uid('c'); if (col.type !== 'text') col.data = col.data.map(fromJSONValue); } }
    if (c.kind === 'matrix') c.z = c.z.map(fromJSONValue);
    if (c.kind === 'graph') for (const L of c.layers || []) { L.id = U.uid('l'); for (const pl of L.plots || []) pl.id = U.uid('p'); }
    return addWindow(p, c, w.folder);
  }

  BP.data = { ROLES, ROLE_NAMES, newProject, nextName, addWindow, newColumn, newSheet, newBook, newMatrix, newNote, newFolder, win, byName, sheetOf, colOf, rowCount, colLabel,
    numbers, xFor, errFor, freeName, addColumn, deleteColumns, cellValue, setCell, trimTail, insertRows, deleteRows, detectType, parseDate, utcTime, formatDate, cellText, setType,
    columnFinder, formulaReader, recalc, sortSheet, filterRows, transposeSheet, stackColumns, unstack, mx, my, matrixFromFormula, xyzToMatrix, matrixToXYZ, stringify, serialize, revive, parseProject, duplicateWindow };
})(typeof window !== 'undefined' ? (window.BP = window.BP || {}) : (globalThis.BP = globalThis.BP || {}));
