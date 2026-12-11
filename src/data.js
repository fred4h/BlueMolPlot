/* BluePlot — the data model (BP.data): projects, folders, workbooks with worksheets and columns, matrices, notes,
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
      if (v === '' || v === null || v === undefined || (typeof v === 'number' && isNaN(v))) continue;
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
    let t = Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), 0) + Math.round(parseFloat(m[6] || 0) * 1000);
    if (m[7] && m[7] !== 'Z') { const sg = m[7][0] === '-' ? -1 : 1, hh = +m[7].substr(1, 2), mm = +m[7].substr(-2); t -= sg * (hh * 60 + mm) * 60000; }
    return t;
  }
  function formatDate(t, withTime) {
    if (!isFinite(t)) return '';
    const d = new Date(t), p = v => String(v).padStart(2, '0');
    const day = d.getUTCFullYear() + '-' + p(d.getUTCMonth() + 1) + '-' + p(d.getUTCDate());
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
  /** Recalculate the formula columns of a sheet in dependency order. Returns {done: [names], errors: {name: msg}}. */
  function recalc(sheet, only) {
    const F = BP.formula, byName = new Map(), byLong = new Map();
    for (const c of sheet.columns) { byName.set(c.name, c); if (c.longName) byLong.set(c.longName, c); }
    const find = n => byName.get(n) || byLong.get(n) || null;
    const errors = {}, compiled = new Map();
    for (const c of sheet.columns) {
      if (!c.formula || (only && !only.includes(c.id))) continue;
      try {
        const fc = F.compile(c.formula, { columns: n => !!find(n) });
        if ([...fc.refs].some(r => find(r) === c)) errors[c.name] = 'A kept formula cannot use its own column (it would change every time); write the result to another column, or apply the formula once.';
        else compiled.set(c, fc);
      } catch (e) { errors[c.name] = e.message; }
    }
    // order: a formula after the formulas it uses; a loop is reported, not computed
    const order = [], state = new Map();
    const visit = c => {
      const s = state.get(c);
      if (s === 2) return true;
      if (s === 1) { errors[c.name] = 'The formula refers to itself through other columns.'; return false; }
      state.set(c, 1);
      for (const r of compiled.get(c).refs) { const d = find(r); if (d && compiled.has(d) && d !== c && !visit(d)) { state.set(c, 2); return false; } }
      state.set(c, 2); order.push(c);
      return true;
    };
    for (const c of compiled.keys()) visit(c);
    const done = [];
    for (const c of order) {
      if (errors[c.name]) continue;
      const fc = compiled.get(c);
      let n = 0;
      for (const r of fc.refs) { const d = find(r); if (d && d !== c) n = Math.max(n, d.data.length); }
      if (!fc.usesRow) n = Math.max(1, c.data.length);
      if (!fc.refs.size && fc.usesRow) n = Math.max(rowCount(sheet), 1);
      if (c.formulaRows > 0 && !fc.refs.size) n = c.formulaRows;
      const cache = new Map(), get = name => { if (!cache.has(name)) { const d = find(name); cache.set(name, d ? (d.type === 'text' ? d.data : Array.from(numbers(d))) : null); } return cache.get(name); };
      try {
        const env = { i: 1, n, vars: {}, col: get, cache: {} }, out = new Array(n);
        for (let r = 1; r <= n; r++) { env.i = r; const v = fc.eval(env); out[r - 1] = typeof v === 'number' ? v : NaN; }
        c.data = out; c.type = 'num'; trimTail(c);
        done.push(c.name);
      } catch (e) { errors[c.name] = e.message; }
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
    const n = rowCount(sheet), keep = BP.formula.evalColumn(formula, n, name => { const c = sheet.columns.find(x => x.name === name || x.longName === name); return c ? (c.type === 'text' ? c.data : Array.from(numbers(c))) : null; },
      { columns: name => sheet.columns.some(x => x.name === name || x.longName === name) });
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
    for (let r = 0; r < n; r++) {
      out.columns.push(newColumn(U.colLetter(r + 1), { role: 'Y', longName: namesFromFirst ? cellText(first, first.data[r]) : 'Row ' + (r + 1), data: src.map(c => (r < c.data.length ? c.data[r] : NaN)) }));
    }
    return out;
  }
  /** Stack columns into one value column plus a group column (for box plots and ANOVA). */
  function stackColumns(cols) {
    const g = [], v = [];
    for (const c of cols) for (const x of c.data) { if (typeof x === 'number' && isNaN(x)) continue; g.push(colLabel(c, false)); v.push(x); }
    return { id: U.uid('s'), name: 'Stacked', columns: [newColumn('A', { role: 'X', type: 'text', longName: 'Group', data: g }), newColumn('B', { role: 'Y', longName: 'Value', data: v })] };
  }
  /** Split a value column by the groups of another column: one column per group (the inverse of stack). */
  function unstack(groupCol, valueCol) {
    const map = new Map(), n = Math.max(groupCol.data.length, valueCol.data.length);
    for (let r = 0; r < n; r++) { const k = cellText(groupCol, groupCol.data[r]); if (!map.has(k)) map.set(k, []); map.get(k).push(valueCol.data[r]); }
    const s = { id: U.uid('s'), name: 'Unstacked', columns: [] };
    let k = 0;
    for (const [name, vals] of map) s.columns.push(newColumn(U.colLetter(k++), { role: 'Y', longName: name, units: valueCol.units, data: vals }));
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
    const pts = [];
    for (let i = 0; i < Math.min(x.length, y.length, z.length); i++) if (isFinite(x[i]) && isFinite(y[i]) && isFinite(z[i])) pts.push([x[i], y[i], z[i]]);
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
  /** The project as JSON text (NaN is written as null and read back as NaN in numeric columns). */
  function serialize(p) {
    p.modified = new Date().toISOString();
    p.app = 'BluePlot ' + (BP.version || '');
    return JSON.stringify(p);
  }
  function revive(p) {
    if (!p || typeof p !== 'object' || p.format !== 'blueplot-project') throw new Error('This is not a BluePlot project file.');
    if (!(p.version >= 1)) throw new Error('Unknown project version.');
    if (p.version > 1) p.warnings = ['This project was saved by a newer BluePlot (format ' + p.version + '); some parts may be missing.'];
    p.folders = Array.isArray(p.folders) && p.folders.length ? p.folders : [{ id: 'root', name: 'Project', parent: null }];
    if (!p.folders.some(f => f.id === 'root')) p.folders.unshift({ id: 'root', name: 'Project', parent: null });
    p.windows = Array.isArray(p.windows) ? p.windows.filter(w => w && typeof w === 'object' && typeof w.id === 'string' && ['book', 'matrix', 'graph', 'note'].includes(w.kind)) : [];
    for (const w of p.windows) {
      if (typeof w.name !== 'string') w.name = w.kind;
      if (w.kind === 'book') {
        w.sheets = Array.isArray(w.sheets) && w.sheets.length ? w.sheets : [newSheet('Sheet1')];
        for (const s of w.sheets) {
          s.columns = Array.isArray(s.columns) ? s.columns : [];
          for (const c of s.columns) {
            c.data = Array.isArray(c.data) ? c.data : [];
            if (c.type !== 'text') c.data = c.data.map(v => (v === null ? NaN : v));
            if (!ROLES.includes(c.role)) c.role = 'Y';
            for (const k of ['longName', 'units', 'comments', 'formula']) if (typeof c[k] !== 'string') c[k] = '';
          }
        }
        w.activeSheet = Math.min(Math.max(0, w.activeSheet | 0), w.sheets.length - 1);
      } else if (w.kind === 'matrix') {
        w.z = Array.isArray(w.z) ? w.z.map(v => (v === null ? NaN : v)) : new Array((w.nx | 0) * (w.ny | 0)).fill(NaN);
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
  /** A copy of a window with new ids (Duplicate). */
  function duplicateWindow(p, w) {
    const c = U.clone(w);
    c.id = U.uid(w.kind[0]);
    c.name = nextName(p, w.name.replace(/\d+$/, ''));
    if (c.kind === 'book') {
      const remap = {};
      for (const s of c.sheets) { const old = s.id; s.id = U.uid('s'); remap[old] = s.id; for (const col of s.columns) { if (col.type !== 'text') col.data = col.data.map(v => (v === null ? NaN : v)); } }
    }
    if (c.kind === 'matrix') c.z = c.z.map(v => (v === null ? NaN : v));
    return addWindow(p, c, w.folder);
  }

  BP.data = { ROLES, ROLE_NAMES, newProject, nextName, addWindow, newColumn, newSheet, newBook, newMatrix, newNote, newFolder, win, byName, sheetOf, colOf, rowCount, colLabel,
    numbers, xFor, errFor, freeName, addColumn, deleteColumns, cellValue, setCell, trimTail, insertRows, deleteRows, detectType, parseDate, formatDate, cellText, setType,
    recalc, sortSheet, filterRows, transposeSheet, stackColumns, unstack, mx, my, matrixFromFormula, xyzToMatrix, matrixToXYZ, serialize, revive, parseProject, duplicateWindow };
})(typeof window !== 'undefined' ? (window.BP = window.BP || {}) : (globalThis.BP = globalThis.BP || {}));
