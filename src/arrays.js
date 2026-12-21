// BlueMolPlot — arrays of numbers from MATLAB (.mat v4, v5, v7, v7.3), netCDF (classic, 64-bit offsets, CDF-5,
// netCDF-4) and HDF5 files, as worksheets (vectors, tables) and matrices (arrays of two or more dimensions).
// Written from MathWorks' MAT-file format description, Unidata's netCDF file format specification and the HDF5 file
// format specification.
(function (BP) {
  'use strict';
  const MAX_SLICES = 16, MAX_INFO = 300;

  // ---------------------------------------------------------------- arrays to worksheets and matrices
  const prod = a => a.reduce((x, y) => x * y, 1);
  const isNumArr = v => v instanceof Float64Array || v instanceof Float32Array || (Array.isArray(v) && v.every(x => typeof x === 'number'));
  const numCol = (longName, data, extra) => Object.assign({ longName, units: '', comments: '', role: 'Y', type: 'num', data: Array.from(data, x => (typeof x === 'number' ? x : NaN)) }, extra || {});
  const textCol = (longName, data, extra) => Object.assign({ longName, units: '', comments: '', role: 'Y', type: 'text', data: Array.from(data, x => (x === null || x === undefined ? '' : String(x))) }, extra || {});
  const anyCol = (longName, data, extra) => (isNumArr(data) ? numCol(longName, data, extra) : textCol(longName, data, extra));
  const shapeText = s => (s.length ? s.join(' × ') : 'scalar');
  const evenSpaced = v => { if (!v || v.length < 2) return false; const d = (v[v.length - 1] - v[0]) / (v.length - 1); if (!(Math.abs(d) > 0)) return false; for (let i = 1; i < v.length; i++) if (Math.abs(v[i] - v[i - 1] - d) > 1e-6 * Math.abs(d) + 1e-12) return false; return true; };

  /** Turn variables into tables. vars: [{ name, group, shape (row-major), values, units, longName, comments, dims
   *  (dimension names, netCDF) }]; opts: { base (first index of matrices, 0 or 1), coords: { dim: values } (netCDF
   *  coordinate variables), source }. Vectors of the same group and length share a worksheet; arrays of two
   *  dimensions with a few columns become columns, other arrays matrices; scalars go to a "Scalars" sheet. */
  function toTables(vars, opts) {
    opts = opts || {};
    const base = opts.base || 0, coords = opts.coords || {}, warnings = [], sheets = [], matrices = [], scalars = [];
    const groups = new Map(), usedSheet = new Set(), usedMat = new Set();
    const uniq = (set, name, max) => { max = max || 48; name = String(name || 'Data').slice(0, max); let n = name, k = 2; while (set.has(n.toLowerCase())) n = name.slice(0, max - 5) + ' (' + k++ + ')'; set.add(n.toLowerCase()); return n; };
    const leaf = g => String(g || '').split('/').filter(Boolean).pop() || '';
    const addVector = (v, values, dim) => {
      const key = (v.group || '') + '|' + (dim || '') + '|' + values.length;
      if (!groups.has(key)) groups.set(key, { group: v.group || '', dim, n: values.length, cols: [] });
      groups.get(key).cols.push({ v, values, src: v.src || v.name });
    };
    const meta = v => ({ units: v.units || '', comments: v.comments || '' });
    for (const v of vars) {
      try {
        let vals = v.values, shape = (v.shape || [vals ? vals.length : 0]).slice(), dims = v.dims ? v.dims.slice() : null;
        if (vals && vals.compound) {   // a table (HDF5 compound): one column per field
          const cols = [];
          for (const f of vals.members) {
            const fv = vals.fields[f];
            if (Array.isArray(fv) && fv.length && Array.isArray(fv[0])) { const k = fv[0].length; for (let j = 0; j < Math.min(k, 64); j++) cols.push(anyCol(f + '_' + (j + 1), fv.map(r => r[j]))); }
            else cols.push(anyCol(f, fv));
          }
          if (cols.length) sheets.push({ name: uniq(usedSheet, v.name), columns: cols, comments: v.comments || '' });
          continue;
        }
        const n = prod(shape);
        if (!n || !vals || !vals.length) continue;
        if (vals.length && Array.isArray(vals[0])) {   // variable-length sequences: one column each
          vals.slice(0, 64).forEach((s, i) => addVector({ name: v.name + '_' + (i + base), src: v.name + ' ' + s.length, group: v.group, units: v.units }, s, ''));
          if (vals.length > 64) warnings.push(v.name + ': only the first 64 of its ' + vals.length + ' sequences were imported.');
          continue;
        }
        // squeeze dimensions of length 1
        const keep = shape.map((s, i) => s !== 1 || false);
        if (dims) dims = dims.filter((d, i) => keep[i]);
        shape = shape.filter(s => s !== 1);
        if (!shape.length) { scalars.push({ v, value: vals[0] }); continue; }
        if (shape.length === 1) { addVector(v, vals, dims ? dims[0] : ''); continue; }
        const num = isNumArr(vals);
        if (shape.length === 2) {
          const [r, c] = shape;
          const asCols = !num || (dims ? !coords[dims[1]] && c <= 32 : c <= 32 && r > c);
          const asRows = !dims && num && !asCols && r <= 32 && c >= 4 * r;
          if (asCols || asRows) {
            const nr = asCols ? r : c, nc = asCols ? c : r, cols = [];
            for (let j = 0; j < Math.min(nc, 256); j++) {
              const d = new Array(nr);
              for (let i = 0; i < nr; i++) d[i] = asCols ? vals[i * c + j] : vals[j * c + i];
              cols.push({ v: Object.assign({}, v, { name: v.name + '_' + (j + base) }), values: d, src: v.name });
            }
            const key = (v.group || '') + '|' + (dims && asCols ? dims[0] : '') + '|' + nr;
            if (!groups.has(key)) groups.set(key, { group: v.group || '', dim: dims && asCols ? dims[0] : '', n: nr, cols: [] });
            groups.get(key).cols.push(...cols);
            if (nc > 256) warnings.push(v.name + ': only the first 256 of its ' + nc + ' columns were imported.');
            continue;
          }
        }
        if (!num) { warnings.push(v.name + ' (' + shapeText(v.shape) + ', text) was left out: only numbers make a matrix.'); continue; }
        // matrices of the last two dimensions (or of the first two, for a short last one: colour channels)
        // the matrix spans the two longest dimensions (the last ones when lengths tie); one matrix for each index of the others
        const rank = shape.length, order = shape.map((n, k) => k).sort((p, q) => shape[q] - shape[p] || q - p);
        const ay = Math.min(order[0], order[1]), ax = Math.max(order[0], order[1]), rest = shape.map((n, k) => k).filter(k => k !== ax && k !== ay);
        const stride = new Array(rank); stride[rank - 1] = 1; for (let k = rank - 2; k >= 0; k--) stride[k] = stride[k + 1] * shape[k + 1];
        const ny = shape[ay], nx = shape[ax], slices = prod(rest.map(k => shape[k])), dy = dims && dims[ay], dx = dims && dims[ax];
        const sliceBase = s => { let o = 0; for (let q = rest.length - 1; q >= 0; q--) { const k = rest[q]; o += (s % shape[k]) * stride[k]; s = Math.floor(s / shape[k]); } return o; };
        const sliceAt = (o, j, i) => vals[o + j * stride[ay] + i * stride[ax]];
        const what = rest.length === 1 ? 'dimension ' + (rest[0] + 1) : 'dimensions ' + rest.map(k => k + 1).join(', ');
        const xs = dx && coords[dx], ys = dy && coords[dy];
        const xr = xs && xs.length === nx && evenSpaced(xs) ? [xs[0], xs[nx - 1]] : [base, base + nx - 1];
        const yr = ys && ys.length === ny && evenSpaced(ys) ? [ys[0], ys[ny - 1]] : [base, base + ny - 1];
        const ns = Math.min(slices, MAX_SLICES);
        for (let s = 0; s < ns; s++) {
          const z = new Array(nx * ny), o = sliceBase(s);
          for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const x = sliceAt(o, j, i); z[j * nx + i] = typeof x === 'number' ? x : NaN; }
          matrices.push({ name: uniq(usedMat, v.name.replace(/[\/\\]+/g, '_') + (slices > 1 ? '_' + (s + base) : ''), 40), nx, ny, x0: xr[0], x1: xr[1], y0: yr[0], y1: yr[1], z,
            zName: v.longName || v.name, zUnits: v.units || '', xName: dx || 'X', yName: dy || 'Y',
            comments: (v.group ? v.group.replace(/\/$/, '') + '/' : '') + v.name + ' (' + shapeText(v.shape) + ')' + (slices > 1 ? ', slice ' + (s + base) + ' along ' + what : '') + (v.comments ? '\n' + v.comments : '') });
        }
        if (slices > ns) warnings.push(v.name + ' (' + shapeText(v.shape) + '): only the first ' + ns + ' of its ' + slices + ' matrices were imported.');
      } catch (e) { warnings.push(v.name + ' could not be read (' + e.message + ').'); }
    }
    // worksheets of vectors: coordinate variable first, as X
    const multi = new Set();
    { const seen = new Map(); for (const g of groups.values()) seen.set(g.group, (seen.get(g.group) || 0) + 1); for (const [k, n] of seen) if (n > 1) multi.add(k); }
    for (const g of groups.values()) {
      const cols = [];
      let hasX = false;
      const cv = g.dim && g.cols.find(c => c.v.name === g.dim);
      if (cv) { cols.push(anyCol(cv.v.name, cv.values, Object.assign(meta(cv.v), { role: 'X' }))); hasX = true; }
      else if (g.dim && coords[g.dim] && coords[g.dim].length === g.n) { cols.push(numCol(g.dim, coords[g.dim], { role: 'X' })); hasX = true; }
      for (const c of g.cols) if (c !== cv) cols.push(anyCol(c.v.name, c.values, meta(c.v)));
      if (!hasX && cols.length > 1 && cols[0].type === 'num') cols[0].role = 'X';
      const one = g.cols.every(c => c.src === g.cols[0].src) ? g.cols[0].src : '';
      const nm = (leaf(g.group) && !multi.has(g.group) ? leaf(g.group) : g.dim || one || leaf(g.group)) || (groups.size > 1 ? 'Data ' + g.n : 'Data');
      sheets.push({ name: uniq(usedSheet, nm), columns: cols });
    }
    if (scalars.length) {
      const cols = [textCol('Name', scalars.map(s => (s.v.group && s.v.group !== '/' ? s.v.group.replace(/^\//, '').replace(/\/?$/, '/') : '') + s.v.name), { role: 'X' }), numCol('Value', scalars.map(s => s.value))];
      if (scalars.some(s => typeof s.value !== 'number')) cols.push(textCol('Text', scalars.map(s => (typeof s.value === 'number' ? '' : s.value))));
      if (scalars.some(s => s.v.units)) cols.push(textCol('Units', scalars.map(s => s.v.units || '')));
      sheets.push({ name: uniq(usedSheet, 'Scalars'), columns: cols });
    }
    return { sheets, matrices, warnings };
  }

  /** column-major (MATLAB, Fortran) values of the given shape → row-major */
  function fToC(vals, shape) {
    const n = vals.length;
    if (shape.length < 2 || shape.filter(s => s > 1).length < 2) return vals;
    const out = vals instanceof Float64Array ? new Float64Array(n) : new Array(n), r = shape.length;
    const idx = new Array(r).fill(0), cstride = new Array(r);
    cstride[r - 1] = 1; for (let k = r - 2; k >= 0; k--) cstride[k] = cstride[k + 1] * shape[k + 1];
    for (let f = 0; f < n; f++) {
      let c = 0; for (let k = 0; k < r; k++) c += idx[k] * cstride[k];
      out[c] = vals[f];
      for (let k = 0; k < r; k++) { if (++idx[k] < shape[k]) break; idx[k] = 0; }
    }
    return out;
  }

  // ---------------------------------------------------------------- MATLAB .mat
  const MX = { 1: 'cell', 2: 'struct', 3: 'object', 4: 'char', 5: 'sparse', 6: 'double', 7: 'single', 8: 'int8', 9: 'uint8', 10: 'int16', 11: 'uint16', 12: 'int32', 13: 'uint32', 14: 'int64', 15: 'uint64', 16: 'function handle', 17: 'object' };
  function isMat5(b) { return b.length >= 128 && /^MATLAB [57]\.\d MAT-file/.test(String.fromCharCode.apply(null, b.subarray(0, 20))); }
  /** MATLAB 7.3 files: a MAT-file header in the user block of an HDF5 file (the header may say 7.0). */
  function isMat73(b) { return b.length >= 1024 && /^MATLAB \d\.\d MAT-file/.test(String.fromCharCode.apply(null, b.subarray(0, 20))) && BP.hdf5.superblockAt(b) === 512; }
  /** A MATLAB v4 file: every matrix header plausible to the end of the file. */
  function v4Layout(b) {
    if (b.length < 20) return null;
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    for (const le of [true, false]) {
      let p = 0, ok = true, k = 0;
      while (p < b.length && ok && k < 100000) {
        if (p + 20 > b.length) { ok = false; break; }
        const type = dv.getInt32(p, le), m = dv.getInt32(p + 4, le), n = dv.getInt32(p + 8, le), im = dv.getInt32(p + 12, le), nl = dv.getInt32(p + 16, le);
        const M = Math.floor(type / 1000), P = Math.floor(type / 10) % 10, T = type % 10, O = Math.floor(type / 100) % 10;
        if (type < 0 || type > 4999 || M !== (le ? 0 : 1) || O || P > 5 || T > 2 || m < 0 || n < 0 || (im !== 0 && im !== 1) || nl < 1 || nl > 1024) { ok = false; break; }
        const es = [8, 4, 4, 2, 2, 1][P];
        p += 20 + nl + m * n * es * (im ? 2 : 1);
        k++;
      }
      if (ok && p === b.length && k) return { le };
    }
    return null;
  }
  function parseMat4(b, le) {
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength), vars = [];
    let p = 0;
    while (p + 20 <= b.length) {
      const type = dv.getInt32(p, le), m = dv.getInt32(p + 4, le), n = dv.getInt32(p + 8, le), im = dv.getInt32(p + 12, le), nl = dv.getInt32(p + 16, le);
      const P = Math.floor(type / 10) % 10, T = type % 10, es = [8, 4, 4, 2, 2, 1][P];
      const name = new TextDecoder('latin1').decode(b.subarray(p + 20, p + 20 + nl)).replace(/\0.*$/, '');
      p += 20 + nl;
      const rd = () => { const out = new Float64Array(m * n); for (let i = 0; i < m * n; i++, p += es) out[i] = [() => dv.getFloat64(p, le), () => dv.getFloat32(p, le), () => dv.getInt32(p, le), () => dv.getInt16(p, le), () => dv.getUint16(p, le), () => dv.getUint8(p)][P](); return out; };
      const re = rd(), imv = im ? rd() : null;
      if (T === 1) { const s = []; for (let i = 0; i < m; i++) { let t = ''; for (let j = 0; j < n; j++) t += String.fromCharCode(re[j * m + i]); s.push(t.replace(/\s+$/, '')); } vars.push({ name, shape: [m], values: s }); continue; }
      if (T === 2 && n >= 3) {   // sparse: rows of (i, j, value); the last row gives the size
        const rows = m, get = (r, c) => re[c * rows + r], sm = get(rows - 1, 0), sn = get(rows - 1, 1);
        if (sm * sn <= 1e7) { const full = new Float64Array(sm * sn); for (let r = 0; r < rows - 1; r++) full[(get(r, 1) - 1) * sm + get(r, 0) - 1] = get(r, 2); vars.push({ name, shape: [sm, sn], values: fToC(full, [sm, sn]) }); continue; }
      }
      vars.push({ name, shape: [m, n], values: fToC(re, [m, n]) });
      if (imv) vars.push({ name: name + ' (imaginary)', shape: [m, n], values: fToC(imv, [m, n]) });
    }
    return vars;
  }

  function parseMat5(b) {
    const le = b[126] === 0x49 && b[127] === 0x4d;   // 'IM'
    if (!le && !(b[126] === 0x4d && b[127] === 0x49)) throw new Error('Damaged MAT-file header.');
    const vars = [], warnings = [];
    const element = (buf, p) => {
      const d = new DataView(buf.buffer, buf.byteOffset, buf.byteLength), w = d.getUint32(p, le);
      if (w >> 16) return { type: w & 0xffff, n: w >>> 16, pos: p + 4, next: p + 8, d, buf };
      const type = w, n = d.getUint32(p + 4, le);
      return { type, n, pos: p + 8, next: type === 15 ? p + 8 + n : p + 8 + Math.ceil(n / 8) * 8, d, buf };
    };
    const numbers = e => {
      const { d, pos, n, type, buf } = e, es = { 1: 1, 2: 1, 3: 2, 4: 2, 5: 4, 6: 4, 7: 4, 9: 8, 12: 8, 13: 8, 16: 1, 17: 2, 18: 4 }[type];
      if (!es) throw new Error('MAT data type ' + type + ' is not supported.');
      const k = n / es, out = new Float64Array(k);
      for (let i = 0, p = pos; i < k; i++, p += es) {
        switch (type) {
          case 1: out[i] = d.getInt8(p); break;
          case 2: case 16: out[i] = buf[p]; break;
          case 3: out[i] = d.getInt16(p, le); break;
          case 4: case 17: out[i] = d.getUint16(p, le); break;
          case 5: out[i] = d.getInt32(p, le); break;
          case 6: case 18: out[i] = d.getUint32(p, le); break;
          case 7: out[i] = d.getFloat32(p, le); break;
          case 9: out[i] = d.getFloat64(p, le); break;
          case 12: out[i] = Number(d.getBigInt64(p, le)); break;
          case 13: out[i] = Number(d.getBigUint64(p, le)); break;
        }
      }
      return out;
    };
    const str = e => new TextDecoder('latin1').decode(e.buf.subarray(e.pos, e.pos + e.n)).replace(/\0.*$/s, '');
    /** a miMATRIX element → { name, cls, dims, re, im, fields, cells, … } */
    function matrix(e) {
      let p = e.pos;
      const end = e.pos + e.n;
      if (e.n === 0) return null;
      const sub = () => { const s = element(e.buf, p); p = s.next; return s; };
      const fl = sub(), flags = fl.d.getUint32(fl.pos, le), cls = flags & 0xff, complex = !!(flags & 0x800), logical = !!(flags & 0x200);
      if (cls === 17 || cls === 16) return { cls: MX[cls] || 'object', name: (() => { try { return str(sub()); } catch (x) { return ''; } })(), opaque: true };
      const dims = Array.from(numbers(sub()));
      if (dims.some(d => !(d >= 0)) || prod(dims) > 6e7) throw new Error('damaged dimensions');
      const name = str(sub());
      const out = { name, cls: MX[cls] || 'class ' + cls, dims, logical };
      if (cls >= 6 && cls <= 15) {
        out.re = numbers(sub());
        if (complex && p < end) out.im = numbers(sub());
      } else if (cls === 4) {
        const de = sub(), codes = de.type === 16 ? Array.from(new TextDecoder('utf-8').decode(de.buf.subarray(de.pos, de.pos + de.n)), ch => ch.codePointAt(0)) : Array.from(numbers(de));
        out.chars = codes;
      } else if (cls === 5) {
        out.ir = numbers(sub()); out.jc = numbers(sub()); out.re = numbers(sub());
        if (complex && p < end) out.im = numbers(sub());
      } else if (cls === 1) {
        const n = prod(dims); out.cells = [];
        for (let i = 0; i < n && p < end; i++) out.cells.push(matrix(sub()));
      } else if (cls === 2 || cls === 3) {
        if (cls === 3) out.className = str(sub());
        const fl2 = sub(), flen = fl2.d.getInt32(fl2.pos, le), fn = sub(), names = [];
        for (let k = 0; k * flen < fn.n; k++) names.push(new TextDecoder('latin1').decode(fn.buf.subarray(fn.pos + k * flen, fn.pos + (k + 1) * flen)).replace(/\0.*$/s, ''));
        const n = prod(dims);
        out.fields = names; out.elems = [];
        for (let i = 0; i < n; i++) { const el = {}; for (const f of names) { if (p >= end) break; el[f] = matrix(sub()); } out.elems.push(el); }
      }
      return out;
    }
    let p = 128;
    while (p + 8 <= b.length) {
      let e = element(b, p);
      p = e.next;
      try {
        if (e.type === 15) { const raw = BP.zip.unzlib(b.subarray(e.pos, e.pos + e.n)); e = element(raw, 0); }
        if (e.type !== 14) continue;
        const m = matrix(e);
        if (m && m.name) flatten(m, m.name, vars, warnings);   // the unnamed array at the end holds MATLAB's object data
      } catch (err) { warnings.push('A variable of the MAT-file could not be read (' + err.message + ').'); }
    }
    return { vars, warnings };
  }
  /** MATLAB values (from v5 or v7.3) → variables; structs and cells as name.field and name{i}. */
  function flatten(m, name, vars, warnings, group) {
    if (!m) return;
    const dims = m.dims || [];
    if (m.opaque) {
      const w = warnings.find(x => x.opaque) || Object.assign(new String(''), { opaque: [] });
      if (!warnings.includes(w)) warnings.push(w);
      if (/^[\x20-\x7e]+$/.test(name)) w.opaque.push(name);
      return;
    }
    if (m.cls === 'char') {
      const [r, c] = dims.length >= 2 ? [dims[0], prod(dims.slice(1))] : [1, m.chars.length], s = [];
      for (let i = 0; i < r; i++) { let t = ''; for (let j = 0; j < c; j++) t += String.fromCodePoint(m.chars[j * r + i] || 32); s.push(t.replace(/\s+$/, '')); }
      vars.push({ name, group, shape: [s.length], values: s, comments: 'MATLAB char' });
      return;
    }
    if (m.cls === 'sparse') {
      const [r, c] = dims;
      if (r * c > 2e7) { warnings.push(name + ': a sparse matrix of ' + r + ' × ' + c + ' is too large to open.'); return; }
      const full = new Float64Array(r * c), fim = m.im ? new Float64Array(r * c) : null;
      for (let j = 0; j < c; j++) for (let k = m.jc[j]; k < m.jc[j + 1]; k++) { full[j * r + m.ir[k]] = m.re[k] === undefined ? 1 : m.re[k]; if (fim) fim[j * r + m.ir[k]] = m.im[k]; }
      vars.push({ name, group, shape: [r, c], values: fToC(full, [r, c]), comments: 'MATLAB sparse' });
      if (fim) vars.push({ name: name + ' (imaginary)', src: name, group, shape: [r, c], values: fToC(fim, [r, c]) });
      return;
    }
    if (m.cls === 'cell') {
      const cells = m.cells || [];
      if (cells.length && cells.every(c => c && c.cls === 'char' && (!c.dims || c.dims[0] <= 1))) {   // a list of texts
        const s = cells.map(c => { const v = []; flatten(c, '', v, warnings); return v.length ? v[0].values[0] || '' : ''; });
        vars.push({ name, group, shape: [s.length], values: s, comments: 'MATLAB cell array of texts' });
        return;
      }
      cells.slice(0, 256).forEach((c, i) => flatten(c, name + '{' + (i + 1) + '}', vars, warnings, group));
      if (cells.length > 256) warnings.push(name + ': only the first 256 of its ' + cells.length + ' cells were imported.');
      return;
    }
    if (m.cls === 'struct' || m.cls === 'object') {
      const els = m.elems || [];
      const cell = v => v && ((v.re && !v.im && prod(v.dims || [1]) === 1) || (v.chars && (v.dims || [1])[0] <= 1));
      if (els.length > 1 && m.fields.every(f => els.every(e => cell(e[f])))) {   // a struct array of single numbers and texts: a table
        const cols = m.fields.map(f => ({ name: f, values: els.map(e => (e[f].re ? e[f].re[0] : String.fromCodePoint.apply(null, e[f].chars).replace(/\s+$/, ''))) }));
        vars.push({ name, group, table: true, shape: [els.length, cols.length], values: { compound: true, members: m.fields, fields: Object.fromEntries(cols.map(c => [c.name, c.values])) } });
        return;
      }
      els.slice(0, 64).forEach((e, i) => { for (const f of m.fields) flatten(e[f], (els.length > 1 ? name + '(' + (i + 1) + ')' : name) + '.' + f, vars, warnings, group); });
      return;
    }
    if (!m.re) return;
    const vals = fToC(m.re, dims);
    vars.push({ name, group, shape: dims.slice(), values: vals, comments: 'MATLAB ' + m.cls + (m.logical ? ' (logical)' : '') });
    if (m.im) vars.push({ name: name + ' (imaginary)', src: name, group, shape: dims.slice(), values: fToC(m.im, dims), comments: 'MATLAB ' + m.cls + ', imaginary part' });
  }
  /** MATLAB 7.3 files are HDF5: variables are datasets (dimensions reversed, MATLAB_class attributes). */
  function parseMat73(b) {
    const h = BP.hdf5.open(b), vars = [], warnings = [];
    const toM = (node, depth) => {
      if (depth > 20) return null;
      const at = h.attrs(node), cls = at.MATLAB_class || (node.kind === 'group' ? 'struct' : 'double');
      if (node.kind === 'group') {
        if (at.MATLAB_sparse !== undefined) {
          const kid = nm => h.children(node).find(k => k.name === nm), rd = nm => { const k = kid(nm); return k ? h.read(k).values : new Float64Array(0); };
          const jc = rd('jc'), ir = rd('ir'), data = kid('data') ? h.read(kid('data')).values : null;
          const re = data && data.compound ? data.fields.real : data, im = data && data.compound ? data.fields.imag : null;
          return { cls: 'sparse', dims: [at.MATLAB_sparse, jc.length - 1], jc, ir, re: re || new Float64Array(ir.length).fill(1), im };
        }
        if (/^(function_handle|table|string|datetime|duration|categorical|containers\.Map)$/.test(cls)) return { cls, opaque: true };
        const fields = [], el = {};
        for (const k of h.children(node)) { if (k.name.startsWith('#')) continue; fields.push(k.name); el[k.name] = toM(k, depth + 1); }
        return { cls: 'struct', dims: [1, 1], fields, elems: [el] };
      }
      if (at.MATLAB_empty) return null;
      const r = h.read(node), shape = r.shape.slice().reverse();
      let vals = r.values;
      if (cls === 'cell') {
        const cells = Array.from(vals, a => { try { return a ? toM(h.node(a), depth + 1) : null; } catch (e) { return null; } });
        return { cls: 'cell', dims: shape, cells };
      }
      if (cls === 'char') return { cls: 'char', dims: shape, chars: Array.from(vals) };
      if (vals && vals.compound) return { cls, dims: shape, re: vals.fields.real, im: vals.fields.imag };
      if (/^(struct|function_handle)$/.test(cls) || (Array.isArray(vals) && vals.length && typeof vals[0] !== 'number')) {
        if (r.type.cls === 7) {   // a struct array: each field's dataset holds references
          return { cls, opaque: true };
        }
      }
      return { cls, dims: shape, re: vals, logical: cls === 'logical' || at.MATLAB_int_decode === 1 };
    };
    for (const k of h.children(h.root)) {
      if (k.name.startsWith('#')) continue;
      try { const m = toM(k, 0); if (m) flatten(m, k.name, vars, warnings); } catch (e) { warnings.push(k.name + ' could not be read (' + e.message + ').'); }
    }
    return { vars, warnings };
  }
  function parseMat(bytes) {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    let r, kind;
    if (isMat73(b)) { r = parseMat73(b); kind = 'MATLAB 7.3'; }
    else if (isMat5(b)) { r = parseMat5(b); kind = 'MATLAB ' + String.fromCharCode.apply(null, b.subarray(7, 10)); }
    else { const l = v4Layout(b); if (!l) throw new Error('This is not a MATLAB MAT-file BlueMolPlot can read.'); r = { vars: parseMat4(b, l.le), warnings: [] }; kind = 'MATLAB 4'; }
    const t = toTables(r.vars, { base: 1, source: 'MATLAB' });
    return finishResult(t, r.vars, r.warnings, kind);
  }
  function finishResult(t, vars, warnings, kind) {
    const lines = vars.slice(0, MAX_INFO).map(v => (v.group && v.group !== '/' ? v.group.replace(/^\//, '') + '/' : '') + v.name + '  ' + (v.values && v.values.compound ? 'table of ' + v.values.members.length + ' fields' : shapeText(v.shape || [])) + (v.units ? '  [' + v.units + ']' : ''));
    if (vars.length > MAX_INFO) lines.push('… and ' + (vars.length - MAX_INFO) + ' more');
    warnings = (warnings || []).map(w => (w && w.opaque ? (w.opaque.length ? w.opaque.join(', ') + ': ' : '') + 'MATLAB objects (functions, tables, strings, datetimes…) cannot be read; save them as plain arrays (table2array, char, datenum).' : w));
    const res = { sheets: t.sheets, matrices: t.matrices, warnings: warnings.concat(t.warnings), info: kind + ' file with ' + vars.length + ' variable' + (vars.length === 1 ? '' : 's') + (lines.length ? ':\n' + lines.join('\n') : '') };
    if (!res.sheets.length && !res.matrices.length) throw new Error('The file has no numbers or texts BlueMolPlot can import.' + (res.warnings.length ? ' ' + res.warnings.join(' ') : ''));
    return res;
  }

  // ---------------------------------------------------------------- netCDF
  const isCdf = b => b.length >= 4 && b[0] === 0x43 && b[1] === 0x44 && b[2] === 0x46 && (b[3] === 1 || b[3] === 2 || b[3] === 5);
  /** CF conventions: missing values to NaN, scale_factor and add_offset applied. */
  function cfValues(vals, at) {
    if (!(vals instanceof Float64Array)) return vals;
    const fill = [at._FillValue, at.missing_value].flat().filter(x => typeof x === 'number');
    const sc = typeof at.scale_factor === 'number' ? at.scale_factor : 1, of = typeof at.add_offset === 'number' ? at.add_offset : 0;
    if (!fill.length && sc === 1 && of === 0) return vals;
    const out = new Float64Array(vals.length);
    for (let i = 0; i < vals.length; i++) { const v = vals[i]; out[i] = fill.some(f => v === f || (Math.abs(f) > 1e30 && Math.abs(v - f) <= 1e-6 * Math.abs(f))) ? NaN : v * sc + of; }
    return out;
  }
  const attText = v => (typeof v === 'string' ? v : Array.isArray(v) ? v.join(', ') : v instanceof Float64Array ? Array.from(v).join(', ') : String(v));
  function cdfVar(name, group, shape, dims, vals, at) {
    return { name, group, shape, dims, values: cfValues(vals, at), units: typeof at.units === 'string' ? at.units : typeof at.unit === 'string' ? at.unit : '', longName: typeof at.long_name === 'string' ? at.long_name : '',
      comments: [at.long_name, at.standard_name && 'standard name: ' + at.standard_name, at.description, at.comment].filter(x => typeof x === 'string' && x).join('\n') };
  }
  function parseCdfClassic(b) {
    const ver = b[3], dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    let p = 4;
    const u32 = () => { const v = dv.getUint32(p, false); p += 4; return v; };
    const u64 = () => { const v = Number(dv.getBigUint64(p, false)); p += 8; return v; };
    const nn = () => (ver === 5 ? u64() : u32());
    const name = () => { const n = nn(), s = new TextDecoder('utf-8').decode(b.subarray(p, p + n)); p += Math.ceil(n / 4) * 4; return s; };
    const SIZES = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 4, 6: 8, 7: 1, 8: 2, 9: 4, 10: 8, 11: 8 };
    const values = (type, at, n) => {
      if (type === 2) return new TextDecoder('utf-8').decode(b.subarray(at, at + n)).replace(/\0+$/, '');
      const out = new Float64Array(n), es = SIZES[type];
      if (!es) throw new Error('netCDF type ' + type + ' is not supported.');
      for (let i = 0, q = at; i < n; i++, q += es) {
        out[i] = type === 1 ? dv.getInt8(q) : type === 3 ? dv.getInt16(q, false) : type === 4 ? dv.getInt32(q, false) : type === 5 ? dv.getFloat32(q, false) : type === 6 ? dv.getFloat64(q, false)
          : type === 7 ? dv.getUint8(q) : type === 8 ? dv.getUint16(q, false) : type === 9 ? dv.getUint32(q, false) : type === 10 ? Number(dv.getBigInt64(q, false)) : Number(dv.getBigUint64(q, false));
      }
      return out;
    };
    const atts = () => {
      const tag = u32(), n = nn(), out = {};
      if (tag !== 12 && tag !== 0) throw new Error('Damaged netCDF file (attributes).');
      for (let i = 0; i < n; i++) {
        const nm = name(), type = u32(), cnt = nn(), sz = SIZES[type] * cnt;
        const v = values(type, p, cnt);
        out[nm] = typeof v === 'string' ? v : v.length === 1 ? v[0] : Array.from(v);
        p += Math.ceil(sz / 4) * 4;
      }
      return out;
    };
    let numrecs = ver === 5 ? u64() : u32();
    const dtag = u32(), nd = nn(), dims = [];
    if (dtag !== 10 && dtag !== 0) throw new Error('Damaged netCDF file (dimensions).');
    for (let i = 0; i < nd; i++) dims.push({ name: name(), len: nn() });
    const gatts = atts();
    const vtag = u32(), nv = nn(), vars = [];
    if (vtag !== 11 && vtag !== 0) throw new Error('Damaged netCDF file (variables).');
    for (let i = 0; i < nv; i++) {
      const nm = name(), k = nn(), ids = []; for (let j = 0; j < k; j++) ids.push(nn());
      const at = atts(), type = u32(), vsize = nn(), begin = ver === 1 ? u32() : u64();
      vars.push({ name: nm, ids, at, type, vsize, begin, rec: ids.length > 0 && dims[ids[0]] && dims[ids[0]].len === 0 });
    }
    const recVars = vars.filter(v => v.rec), recSize = recVars.length === 1 ? recVars[0].vsize : recVars.reduce((a, v) => a + v.vsize, 0);
    if (numrecs === 0xffffffff || (ver === 5 && numrecs === Number.MAX_SAFE_INTEGER)) numrecs = recVars.length && recSize ? Math.floor((b.length - Math.min(...recVars.map(v => v.begin))) / recSize) : 0;
    const out = [], coords = {};
    for (const v of vars) {
      const shape = v.ids.map(id => (dims[id].len === 0 ? numrecs : dims[id].len)), dn = v.ids.map(id => dims[id].name), es = SIZES[v.type];
      let vals;
      if (!v.rec) { const n = prod(shape); if (v.begin + n * es > b.length) throw new Error('The netCDF file ends too early (' + v.name + ' is cut).'); vals = v.type === 2 ? b.subarray(v.begin, v.begin + n) : values(v.type, v.begin, n); }
      else {
        const per = prod(shape.slice(1)), n = per * numrecs;
        if (v.type === 2) { vals = new Uint8Array(n); for (let r = 0; r < numrecs; r++) vals.set(b.subarray(v.begin + r * recSize, v.begin + r * recSize + per), r * per); }
        else { vals = new Float64Array(n); for (let r = 0; r < numrecs; r++) vals.set(values(v.type, v.begin + r * recSize, per), r * per); }
      }
      let sh = shape, dd = dn;
      if (v.type === 2) {   // characters: texts along the last dimension
        const len = shape.length ? shape[shape.length - 1] : vals.length, cnt = len ? vals.length / len : 0, s = [];
        for (let i = 0; i < cnt; i++) s.push(new TextDecoder('utf-8').decode(vals.subarray(i * len, (i + 1) * len)).replace(/\0.*$/s, '').replace(/\s+$/, ''));
        vals = s; sh = shape.slice(0, -1); dd = dn.slice(0, -1);
        if (!sh.length) sh = [1];
      }
      const cv = cdfVar(v.name, '', sh, dd, vals, v.at);
      if (dd.length === 1 && dd[0] === v.name && cv.values instanceof Float64Array) coords[v.name] = cv.values;
      out.push(cv);
    }
    return { vars: out, coords, gatts, kind: 'netCDF ' + { 1: 'classic', 2: '64-bit offset', 5: 'CDF-5' }[ver] };
  }
  /** netCDF-4 files are HDF5: variables are datasets; dimensions are dimension scales. */
  function hdf5Vars(b, netcdf) {
    const h = BP.hdf5.open(b), out = [], coords = {}, byAddr = new Map(), warnings = [];
    const nodes = [];
    h.walk(n => { if (n.kind === 'dataset') nodes.push(n); });
    for (const n of nodes) {
      const at = h.attrs(n);
      const dimName = at.CLASS === 'DIMENSION_SCALE' ? (typeof at.NAME === 'string' && !/^This is a netCDF dimension but not a netCDF variable/.test(at.NAME) ? at.NAME : n.name) : null;
      byAddr.set(n.addr, { n, at, dimName, pure: at.CLASS === 'DIMENSION_SCALE' && typeof at.NAME === 'string' && /^This is a netCDF dimension but not a netCDF variable/.test(at.NAME) });
    }
    for (const n of nodes) {
      const e = byAddr.get(n.addr), at = e.at;
      if (e.pure) continue;
      if (/^_nc|^_Netcdf/.test(n.name)) continue;
      const group = n.path.slice(0, n.path.length - n.name.length - 1) || '';
      let r;
      try { r = h.read(n); } catch (err) { warnings.push(n.path.replace(/^\//, '') + ' could not be read (' + err.message + ').'); continue; }
      if (r.type.cls === 7) continue;   // references
      let dims = null;
      if (at.DIMENSION_LIST) {
        const dl = Array.isArray(at.DIMENSION_LIST) ? at.DIMENSION_LIST : [at.DIMENSION_LIST];
        dims = dl.map(x => { const a = Array.isArray(x) ? x[0] : x, d = byAddr.get(a); return d ? (d.dimName || d.n.name) : ''; });
        if (dims.length !== r.shape.length) dims = null;
      } else if (e.dimName) dims = [e.dimName];
      const v = netcdf ? cdfVar(n.name, group, r.shape, dims, r.values, at) : { name: n.name, group, shape: r.shape, dims, values: r.values,
        units: [at.units, at.unit, at.UNITS, at.Units].find(x => typeof x === 'string') || '', longName: typeof at.long_name === 'string' ? at.long_name : '',
        comments: n.path + ([at.long_name, at.description, at.DESCRIPTION, at.title].filter(x => typeof x === 'string' && x).map(s => '\n' + s).join('')) };
      if (e.dimName && r.shape.length === 1 && v.values instanceof Float64Array) coords[e.dimName] = v.values;
      out.push(v);
    }
    const gatts = h.attrs(h.root);
    return { vars: out, coords, gatts, warnings, h };
  }
  function looksNetcdf4(h, name) {
    const ra = h.attrs(h.root);
    if (ra._NCProperties !== undefined || ra.Conventions !== undefined) return true;
    return /\.(nc|nc4|cdf|netcdf)$/i.test(name || '');
  }
  function parseNetcdf(bytes, name) {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    let r, warnings = [];
    if (isCdf(b)) r = parseCdfClassic(b);
    else if (BP.hdf5.isHdf5(b)) { r = hdf5Vars(b, true); r.kind = 'netCDF-4'; warnings = r.warnings; }
    else throw new Error('This is not a netCDF file.');
    const t = toTables(r.vars, { base: 0, coords: r.coords, source: 'netCDF' });
    const res = finishResult(t, r.vars, warnings, r.kind);
    const g = Object.keys(r.gatts || {}).filter(k => !/^_/.test(k)).slice(0, 40).map(k => k + ': ' + attText(r.gatts[k]).slice(0, 300));
    if (g.length) res.info += '\n\nGlobal attributes:\n' + g.join('\n');
    if (typeof r.gatts.title === 'string') res.title = r.gatts.title;
    return res;
  }
  function parseHdf5(bytes, name) {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (isMat73(b)) return parseMat(b);
    const h0 = BP.hdf5.open(b);
    if (looksNetcdf4(h0, name) && !/\.(h5|hdf5|he5)$/i.test(name || '')) return parseNetcdf(b, name);
    const r = hdf5Vars(b, false);
    const t = toTables(r.vars, { base: 0, coords: r.coords, source: 'HDF5' });
    const res = finishResult(t, r.vars, r.warnings, 'HDF5');
    const g = Object.keys(r.gatts || {}).slice(0, 40).map(k => k + ': ' + attText(r.gatts[k]).slice(0, 300));
    if (g.length) res.info += '\n\nAttributes of the file:\n' + g.join('\n');
    return res;
  }

  BP.arrays = { toTables, fToC, parseMat, parseMat5, parseMat4, parseMat73, parseNetcdf, parseCdfClassic, parseHdf5, isMat5, isMat73, isCdf, cfValues };
  if (BP.io) {
    BP.io.register({ id: 'mat', name: 'MATLAB MAT-file (.mat)', extensions: ['mat'], binary: true,
      sniff: (head, name, bytes) => (bytes && (isMat5(bytes) || isMat73(bytes)) ? 0.95 : bytes && /\.mat$/i.test(name) && v4Layout(bytes) ? 0.8 : 0), parse: input => parseMat(input.bytes) });
    BP.io.register({ id: 'netcdf', name: 'netCDF (.nc)', extensions: ['nc', 'nc4', 'cdf', 'netcdf'], binary: true,
      sniff: (head, name, bytes) => (bytes && isCdf(bytes) ? 0.95 : bytes && BP.hdf5.isHdf5(bytes) && /\.(nc|nc4|cdf|netcdf)$/i.test(name) ? 0.9 : 0), parse: input => parseNetcdf(input.bytes, input.name) });
    BP.io.register({ id: 'hdf5', name: 'HDF5 (.h5, .hdf5)', extensions: ['h5', 'hdf5', 'he5', 'hdf'], binary: true,
      sniff: (head, name, bytes) => (bytes && BP.hdf5.isHdf5(bytes) ? 0.85 : 0), parse: input => parseHdf5(input.bytes, input.name) });
  }
})(typeof window !== 'undefined' ? (window.BP = window.BP || {}) : (globalThis.BP = globalThis.BP || {}));
