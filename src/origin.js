/* BlueMolPlot — Origin projects (BP.origin): opens OriginLab Origin project files as BlueMolPlot projects.
 *
 * .opj  (Origin 4 to Origin 2022b): workbooks with all their sheets and columns (long names, units, comments, roles,
 *       formulas), matrices, notes, the results log, graphs (layers, curves, axes, titles, legends, text and lines),
 *       the project's folders and the window places.
 * .opju (Origin 2018 and later): the workbooks and matrices with their data, the columns' labels, the graphs, notes and
 *       folders (see ".opju" below).
 *
 * Origin's file format is not published. This reader is an independent implementation written from the descriptions
 * of the file layout gathered by the liborigin project (block framing, record offsets and codes) and, for .opju, from
 * looking at sample files; it shares no code with liborigin. Whatever the reader does not understand is skipped and
 * listed for the user, so that nothing goes missing silently. */
(function (BP) {
  'use strict';
  const D = BP.data, G = BP.graph, U = BP.util;
  const EMPTY = new Uint8Array(0);
  const MISSING = -1.23456789e-300;                     // Origin's "missing value"
  const clean = v => (v === MISSING || !isFinite(v) ? NaN : v);

  // ---------------------------------------------------------------- bytes and text
  let utf8 = null, cp1252 = null;
  /** The text in u8[start, end) up to the first NUL: ASCII, else UTF-8, else Windows-1252 (older Origin versions). */
  function decode(u8, start, end) {
    let e = start;
    while (e < end && u8[e] !== 0) e++;
    let ascii = true;
    for (let i = start; i < e; i++) if (u8[i] > 126) { ascii = false; break; }
    if (ascii) { let s = ''; for (let i = start; i < e; i += 4096) s += String.fromCharCode.apply(null, u8.subarray(i, Math.min(e, i + 4096))); return s; }
    const sub = u8.subarray(start, e);
    if (typeof TextDecoder !== 'undefined') {
      try { utf8 = utf8 || new TextDecoder('utf-8', { fatal: true }); return utf8.decode(sub); } catch (err) { /* not UTF-8 */ }
      try { cp1252 = cp1252 || new TextDecoder('windows-1252'); return cp1252.decode(sub); } catch (err) { /* no such decoder here */ }
    }
    let s = '';
    for (let i = 0; i < sub.length; i++) s += String.fromCharCode(sub[i]);
    return s;
  }
  /** Little-endian fields of a record; reads past its end give 0 (NaN for floating point). */
  function view(b) {
    const n = b.length, dv = new DataView(b.buffer, b.byteOffset, n);
    return {
      n, bytes: b,
      u8: o => (o >= 0 && o < n ? b[o] : 0),
      i16: o => (o >= 0 && o + 2 <= n ? dv.getInt16(o, true) : 0),
      u16: o => (o >= 0 && o + 2 <= n ? dv.getUint16(o, true) : 0),
      i32: o => (o >= 0 && o + 4 <= n ? dv.getInt32(o, true) : 0),
      u32: o => (o >= 0 && o + 4 <= n ? dv.getUint32(o, true) : 0),
      f32: o => (o >= 0 && o + 4 <= n ? dv.getFloat32(o, true) : NaN),
      f64: o => (o >= 0 && o + 8 <= n ? dv.getFloat64(o, true) : NaN),
      str: (o, len) => (o >= 0 && o < n ? decode(b, o, len ? Math.min(n, o + len) : n) : '')
    };
  }
  function headLine(u8) {
    let s = '';
    for (let i = 0; i < Math.min(u8.length, 80) && u8[i] !== 10; i++) s += String.fromCharCode(u8[i]);
    return s;
  }
  const asBytes = b => (b instanceof Uint8Array ? b : new Uint8Array(b));
  /** Is this an Origin project (.opj starts with "CPYA", .opju with "CPYUA")? */
  const isOrigin = bytes => /^CPYU?A /.test(headLine(asBytes(bytes)));

  /** .opj records: a 4-byte size and "\n", then that many bytes and "\n" (nothing more when the size is 0). */
  function opjReader(u8) {
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.length);
    const r = { pos: 0 };
    r.left = () => u8.length - r.pos;
    r.size = () => {
      if (r.pos + 5 > u8.length) throw new Error('the file ends unexpectedly');
      const n = dv.getUint32(r.pos, true);
      if (u8[r.pos + 4] !== 10) throw new Error('unexpected data at byte ' + r.pos);
      r.pos += 5;
      if (n > u8.length - r.pos) throw new Error('a record runs past the end of the file (byte ' + (r.pos - 5) + ')');
      return n;
    };
    r.data = n => { if (!n) return EMPTY; const s = u8.subarray(r.pos, r.pos + n); r.pos += n + 1; return s; };
    r.block = () => r.data(r.size());
    r.line = () => { let e = u8.indexOf(10, r.pos); if (e < 0) e = u8.length; const s = u8.subarray(r.pos, e); r.pos = e + 1; return s; };
    return r;
  }

  // ---------------------------------------------------------------- the file
  /** Read an Origin project (bytes) into a BlueMolPlot project. name: the file's name. */
  function parse(bytes, name) {
    const u8 = asBytes(bytes);
    const head = headLine(u8);
    if (!/^CPYU?A /.test(head)) throw new Error('This is not an Origin project file.');
    const ctx = { head, unicode: /^CPYUA/.test(head), version: 0, datasets: [], books: new Map(), matrices: new Map(), windows: [], notes: [], log: '', tree: null, warnings: [], skipped: {}, partial: '' };
    if (ctx.unicode) readOpju(ctx, u8); else readOpj(ctx, u8);
    if (!ctx.datasets.length && !ctx.windows.length && !ctx.notes.length) throw new Error(ctx.partial ? 'Nothing could be read from this Origin project (' + ctx.partial + ').' : 'This Origin project is empty.');
    // a file read only in part (cut short, damaged) always says so
    if (ctx.partial && !ctx.warnings.some(w => w.includes(ctx.partial))) ctx.warnings.push('Part of this project could not be read: ' + ctx.partial + '. What came before it was opened.');
    return build(ctx, name);
  }
  const skip = (ctx, what, n) => { ctx.skipped[what] = (ctx.skipped[what] || 0) + (n || 1); };
  /** The version of Origin that saved the file, from the global header (9.6 for Origin 2019…). */
  function versionOf(gh) {
    if (gh.n <= 0x1B + 8) return 0;
    const v = gh.f64(0x1B);
    if (!(v > 0 && v < 100)) return 0;
    return v > 8.5 ? Math.trunc(v * 100 + 1e-6) / 100 : Math.trunc(v * 10 + 1e-6) / 10;
  }
  const RELEASES = { 9.2: '2015', 9.3: '2016', 9.4: '2017', 9.5: '2018', 9.55: '2018b', 9.6: '2019', 9.65: '2019b', 9.7: '2020', 9.75: '2020b', 9.8: '2021', 9.85: '2021b', 9.9: '2022', 9.95: '2022b', 10: '2023', 10.05: '2023b', 10.1: '2024', 10.15: '2024b', 10.2: '2025', 10.25: '2025b' };
  const releaseName = v => (!v ? 'Origin' : RELEASES[v] ? 'Origin ' + RELEASES[v] + ' (' + v + ')' : 'Origin ' + v);

  function readOpj(ctx, u8) {
    const r = opjReader(u8);
    r.line();
    const gh = view(r.block());
    ctx.version = versionOf(gh);
    if (r.size() !== 0) throw new Error('This Origin project has a layout BlueMolPlot does not know.');
    // datasets: worksheet columns, matrix sheets and functions
    try {
      for (;;) {
        const hs = r.size();
        if (!hs) break;
        const h = view(r.data(hs)), d = r.block();
        r.block();   // the mask
        dataset(ctx, h, d);
      }
    } catch (e) { ctx.partial = 'the data could only be read in part: ' + e.message; return; }
    // windows (worksheets, matrices, graphs), then parameters, notes, the project tree
    const sections = [['windows', () => { readWindows(ctx, r); fixNames(ctx); }], ['parameters', () => readParameters(r)], ['notes', () => { if (r.left() > 0) readNotes(ctx, r); }], ['folders', () => { if (r.left() > 0) ctx.tree = readTree(r); }]];
    for (const [what, fn] of sections) {
      try { fn(); } catch (e) { ctx.partial = 'the ' + what + ' could not be read (' + e.message + ')'; ctx.warnings.push('Part of this project could not be read: ' + ctx.partial + '. What came before it was opened.'); return; }
    }
  }

  // ---------------------------------------------------------------- datasets
  function dataset(ctx, h, d, decoded) {
    const old = /^CPYA 3\./.test(ctx.head);
    const type = h.u16(0x16), typeU = h.u8(0x3F), size = h.u8(old ? 0x36 : 0x3D) || 8;
    const full = h.str(old ? 0x57 : 0x58, 25);
    const ds = { index: ctx.datasets.length, name: full, type, size, rows: h.i32(0x19) };
    ctx.datasets.push(ds);
    const at = full.lastIndexOf('_');
    if ((type & 0x80) && (type & 0xF000) === 0x6000) {
      // a function: its formula is the data; "from" and "step" are Origin's missing value for the graph's x range
      const points = h.i32(0x21), from = clean(h.f64(0x25)), step = clean(h.f64(0x2D));
      Object.assign(ds, { kind: 'function', formula: d ? decode(d, 0, d.length).trim() : '', points, from, to: from + step * (points - 1) });
    } else if (at > 0 && at < full.length - 1) {
      // a worksheet column: Book_Column, or Book_Column@sheet in books with several sheets
      let col = full.slice(at + 1), sheet = 1;
      const m = /^(.*)@(\d+)$/.exec(col);
      if (m) { col = m[1]; sheet = Math.max(1, +m[2]); }
      Object.assign(ds, { kind: 'column', book: full.slice(0, at), col, sheet, values: decoded || columnValues(d, type, typeU, size) });
      addToBook(ctx, ds);
    } else {
      let mname = full, sheet = 1;
      const m = /^(.*)@(\d+)$/.exec(full);
      if (m) { mname = m[1]; sheet = Math.max(1, +m[2]); }
      Object.assign(ds, { kind: 'matrix', matrix: mname, sheet, values: decoded ? decoded.map(v => (typeof v === 'number' ? v : NaN)) : numbers(d, type, typeU, size) });
      if (!ctx.matrices.has(mname)) ctx.matrices.set(mname, { name: mname, sheets: [] });
      ctx.matrices.get(mname).sheets.push(ds);
    }
  }
  /** Dataset names are Book_Column, split at the last "_" as liborigin does (Origin's short names have none). When the
   *  windows tell otherwise (a book "B_x", a column "my_col", a matrix "M_1"), the datasets move where they belong. */
  function fixNames(ctx) {
    const names = new Set(ctx.windows.map(w => w.name));
    const unlink = ds => {
      if (ds.kind === 'column') { const b = ctx.books.get(ds.book), a = b && b.sheets.get(ds.sheet); if (a) { a.splice(a.indexOf(ds), 1); if (!a.length) b.sheets.delete(ds.sheet); if (!b.sheets.size) ctx.books.delete(ds.book); } }
      else if (ds.kind === 'matrix') { const m = ctx.matrices.get(ds.matrix); if (m) { m.sheets.splice(m.sheets.indexOf(ds), 1); if (!m.sheets.length) ctx.matrices.delete(ds.matrix); } }
    };
    let moved = 0;
    for (const ds of ctx.datasets) {
      if (ds.kind !== 'column' && ds.kind !== 'matrix') continue;
      if ((ds.kind === 'column' && names.has(ds.book)) || (ds.kind === 'matrix' && names.has(ds.matrix))) continue;
      const at = /@(\d+)$/.exec(ds.name), base = at ? ds.name.slice(0, at.index) : ds.name, sheet = at ? Math.max(1, +at[1]) : 1;
      if (ds.kind === 'column' && names.has(base)) {   // a matrix window with "_" in its name
        unlink(ds);
        Object.assign(ds, { kind: 'matrix', matrix: base, sheet, values: ds.values.map(v => (typeof v === 'number' ? v : NaN)) });
        if (!ctx.matrices.has(base)) ctx.matrices.set(base, { name: base, sheets: [] });
        ctx.matrices.get(base).sheets.push(ds); moved++;
        continue;
      }
      let best = null;   // the longest window name followed by "_"
      for (const n of names) if (ds.name.startsWith(n + '_') && ds.name.length > n.length + 1 && (!best || n.length > best.length)) best = n;
      if (best) { unlink(ds); Object.assign(ds, { kind: 'column', book: best, col: base.slice(best.length + 1), sheet }); addToBook(ctx, ds); moved++; }
    }
    if (moved) for (const w of ctx.windows) if (w.kind !== 'book' || !ctx.books.has(w.name)) w.kind = ctx.books.has(w.name) ? 'book' : ctx.matrices.has(w.name) ? 'matrix' : 'graph';
  }
  function addToBook(ctx, ds) {
    if (!ctx.books.has(ds.book)) ctx.books.set(ds.book, { name: ds.book, sheets: new Map() });
    const b = ctx.books.get(ds.book);
    if (!b.sheets.has(ds.sheet)) b.sheets.set(ds.sheet, []);
    b.sheets.get(ds.sheet).push(ds);
  }
  /** Numbers of a numeric column or matrix: 8-byte doubles, or 4-byte floats/integers, 2- and 1-byte integers. */
  function numbers(d, type, typeU, size) {
    const t = type & 0x0FFF, uns = typeU === 8, dv = new DataView(d.buffer, d.byteOffset, d.length);
    const step = size === 4 || size === 2 || size === 1 ? size : 8;
    const n = Math.floor(d.length / step), out = new Array(n);
    for (let i = 0, o = 0; i < n; i++, o += step) {
      let v;
      if (step === 8) v = dv.getFloat64(o, true);
      else if (step === 4) v = t === 0x801 ? (uns ? dv.getUint32(o, true) : dv.getInt32(o, true)) : dv.getFloat32(o, true);
      else if (step === 2) v = uns ? dv.getUint16(o, true) : dv.getInt16(o, true);
      else v = uns ? dv.getUint8(o) : dv.getInt8(o);
      out[i] = clean(v);
    }
    return out;
  }
  /** Values of a worksheet column: numbers, text, or both ("text & numeric": a flag, then text or a double). */
  function columnValues(d, type, typeU, size) {
    if (size <= 8) return numbers(d, type, typeU, size);
    const n = Math.floor(d.length / size), out = new Array(n), mixed = (type & 0x100) !== 0;
    const dv = new DataView(d.buffer, d.byteOffset, d.length);
    for (let i = 0; i < n; i++) {
      const o = i * size;
      if (mixed && d[o] !== 1) out[i] = clean(dv.getFloat64(o + 2, true));
      else out[i] = decode(d, mixed ? o + 2 : o, o + size);
    }
    return out;
  }

  // ---------------------------------------------------------------- windows
  function readWindows(ctx, r) {
    for (;;) {
      const hs = r.size();
      if (!hs) break;
      const w = windowHeader(ctx, view(r.data(hs)));
      ctx.windows.push(w);
      for (;;) {
        const ls = r.size();
        if (!ls) break;
        const L = { h: view(r.data(ls)), annotations: [], curves: [], axes: [[], [], []] };
        w.layers.push(L);
        readAnnotations(r, L.annotations);
        for (;;) { const cs = r.size(); if (!cs) break; const ch = view(r.data(cs)); L.curves.push({ h: ch, d: r.block() }); }
        for (;;) { const s = r.size(); if (!s) break; r.data(s); }                       // axis breaks
        for (let a = 0; a < 3; a++) for (;;) { const s = r.size(); if (!s) break; L.axes[a].push(view(r.data(s))); }
      }
    }
  }
  function windowHeader(ctx, h) {
    const name = h.str(0x02, 25);
    const w = { name, index: ctx.windows.length, layers: [], kind: ctx.books.has(name) ? 'book' : ctx.matrices.has(name) ? 'matrix' : 'graph' };
    w.rect = { l: h.i16(0x1B), t: h.i16(0x1D), r: h.i16(0x1F), b: h.i16(0x21) };
    const st = h.u8(0x32);
    w.state = st & 1 ? 'min' : st & 2 ? 'max' : 'normal';
    w.hidden = (h.u8(0x69) & 0x08) !== 0;
    if (h.n > 0xC3) { let lab = h.str(0xC3); const k = lab.indexOf('@${'); if (k >= 0) lab = lab.slice(0, k); lab = lab.trim(); if (lab && lab !== name) w.label = lab; }
    if (w.kind === 'graph') { w.width = h.i16(0x23); w.height = h.i16(0x25); w.template = h.str(0x45, 20); }
    return w;
  }
  /** Annotations of a layer: a header, then three blocks; a group holds a list of annotations of its own. */
  function readAnnotations(r, out) {
    for (;;) {
      const hs = r.size();
      if (!hs) return;
      const a = { h: view(r.data(hs)), group: null };
      const s1 = r.size();
      a.d1 = view(r.data(s1));
      const s2 = r.size();
      if ((s1 === 0x5E || s1 === 0x0A) && s2 === 4) { a.group = []; readAnnotations(r, a.group); a.d2 = EMPTY; }
      else a.d2 = r.data(s2);
      r.block();
      a.name = a.h.str(0x46, 41);
      out.push(a);
    }
  }
  /** Parameters: "name\n", 8 bytes and "\n" each, until an empty name. */
  function readParameters(r) {
    for (;;) {
      if (r.left() <= 0) return;
      const line = r.line();
      if (!line.length || line[0] === 0) { if (r.left() >= 5) r.size(); return; }
      r.pos += 9;
    }
  }
  function readNotes(ctx, r) {
    let index = 0;
    for (;;) {
      const hs = r.size();
      if (!hs) return;
      const h = view(r.data(hs)), label = r.block(), content = r.block();
      const rect = { l: h.i32(0), t: h.i32(4), r: h.i32(8), b: h.i32(12) };
      const name = decode(label, 0, label.length), text = decode(content, 0, content.length);
      if (!rect.b || !rect.r) { ctx.log = text; continue; }   // the results log
      const st = h.u8(0x18), labelLen = h.n >= 0x40 ? h.u32(0x3C) : 0;
      const n = { name, index: index++, rect, state: st === 0x07 ? 'min' : st === 0x0b ? 'max' : 'normal', hidden: (st & 0x40) !== 0, text, label: '' };
      if (labelLen > 1 && labelLen < content.length) { n.label = decode(content, 0, labelLen); n.text = decode(content, labelLen, content.length); }
      ctx.notes.push(n);
    }
  }
  function readTree(r) {
    r.block(); r.block();
    const root = readFolder(r, 0);
    if (r.left() >= 5) r.size();
    return root;
  }
  function readFolder(r, depth) {
    if (depth > 64) throw new Error('folders nest too deeply');
    const h = view(r.block());
    r.size();
    const nb = r.block(), name = decode(nb, 0, nb.length);
    const props = r.size();
    for (let i = 0; i < props; i++) r.block();
    const f = { name, active: h.u8(2) === 1, files: [], folders: [] };
    const nf = view(r.block()).u32(0);
    for (let i = 0; i < nf; i++) { r.block(); const d = view(r.block()); r.size(); f.files.push({ type: d.u32(0), id: d.u32(4) }); }
    const ns = view(r.block()).u32(0);
    for (let i = 0; i < ns; i++) f.folders.push(readFolder(r, depth + 1));
    return f;
  }

  // ---------------------------------------------------------------- colours, lines, symbols
  const PALETTE = ['#000000', '#ff0000', '#00ff00', '#0000ff', '#00ffff', '#ff00ff', '#ffff00', '#808000', '#000080', '#800080', '#800000', '#008000', '#008080', '#0000a0', '#ff8000', '#8000ff', '#ff0080', '#ffffff', '#c0c0c0', '#808080', '#ffff80', '#80ffff', '#ff80ff', '#404040'];
  const hex2 = v => ('0' + (v & 255).toString(16)).slice(-2);
  /** A colour record (4 bytes): an index into Origin's 24 colours, an RGB colour, "automatic" or "none". */
  function colorAt(v, o) {
    const b0 = v.u8(o), b1 = v.u8(o + 1), b2 = v.u8(o + 2), b3 = v.u8(o + 3);
    if (o + 4 > v.n) return null;
    if (b3 === 1) return '#' + hex2(b0) + hex2(b1) + hex2(b2);
    if (b3 === 0 && b0 < 0x64) return PALETTE[b0] || null;
    if (b3 === 0xFF) return b0 === 0xFC || b0 === 0xF7 ? null : PALETTE[b0] || null;
    if (b3 === 0x20) return null;   // "increment": BlueMolPlot's palette does the same
    return null;
  }
  const LINE = ['solid', 'dash', 'dot', 'dashdot', 'dashdot', 'shortdash', 'dot', 'dashdot'];
  //  0 none, 1 square, 2 circle, 3 up triangle, 4 down triangle, 5 diamond, 6 +, 7 ×, 8 *, 9 −, 10 |, 15 left/16 right triangle, 17 hexagon, 18 star, 19 pentagon, 20 sphere
  const SYMBOL = { 0: 'none', 1: 'square', 2: 'circle', 3: 'triangle', 4: 'triangle-down', 5: 'diamond', 6: 'plus', 7: 'cross', 8: 'star', 9: 'plus', 10: 'plus', 11: 'circle', 12: 'circle', 15: 'triangle', 16: 'triangle', 17: 'hexagon', 18: 'star', 19: 'pentagon', 20: 'circle' };
  const SCALE = { 0: 'linear', 1: 'log10', 2: 'probit', 3: 'probit', 4: 'reciprocal', 5: 'reciprocal', 6: 'linear', 7: 'ln', 8: 'log2' };
  const ROLE = { 3: 'X', 0: 'Y', 5: 'Z', 6: 'xErr', 2: 'yErr', 4: 'label' };

  // ---------------------------------------------------------------- Origin's rich text
  const GREEK = { a: 'α', b: 'β', c: 'χ', d: 'δ', e: 'ε', f: 'φ', g: 'γ', h: 'η', i: 'ι', j: 'ϕ', k: 'κ', l: 'λ', m: 'μ', n: 'ν', o: 'ο', p: 'π', q: 'θ', r: 'ρ', s: 'σ', t: 'τ', u: 'υ', v: 'ϖ', w: 'ω', x: 'ξ', y: 'ψ', z: 'ζ',
    A: 'Α', B: 'Β', C: 'Χ', D: 'Δ', E: 'Ε', F: 'Φ', G: 'Γ', H: 'Η', I: 'Ι', J: 'ϑ', K: 'Κ', L: 'Λ', M: 'Μ', N: 'Ν', O: 'Ο', P: 'Π', Q: 'Θ', R: 'Ρ', S: 'Σ', T: 'Τ', U: 'Υ', V: 'ς', W: 'Ω', X: 'Ξ', Y: 'Ψ', Z: 'Ζ' };
  const escapeRich = s => String(s).replace(/[\\^_]/g, m => '\\' + m);
  const CP1252 = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ';
  /** \(197) and \(a197): a character of the Windows code page; \(x3C7): a Unicode code point. */
  function charCode(code) {
    if (code[0] === 'x') { const v = parseInt(code.slice(1), 16); return v > 0 && v <= 0x10FFFF ? String.fromCodePoint(v) : ''; }
    const v = parseInt(code.replace(/^a/, ''), 10);
    return v >= 128 && v < 160 ? CP1252[v - 128] : v > 0 && v <= 0x10FFFF ? String.fromCodePoint(v) : '';
  }
  /** Origin's text escapes (\b(…) bold, \i(…) italic, \+(…) superscript, \-(…) subscript, \g(…) Greek, \f:font(…),
   *  \c…(…) colour, \p…(…) size, %(…) substitutions) to BlueMolPlot's markup. subst(inner) answers a %(…) or null. */
  function originText(src, subst) {
    const s = String(src || '');
    let i = 0;
    function group(close) {
      let out = '';
      while (i < s.length) {
        const c = s[i];
        if (close && c === ')') { i++; return out; }
        if (c === '\\') {
          const cc = /^\\\((x[0-9A-Fa-f]{1,6}|a?\d{1,5})\)/.exec(s.slice(i, i + 12));
          if (cc) { out += escapeRich(charCode(cc[1])); i += cc[0].length; continue; }
          const m = /^\\([A-Za-z+\-][^(\\]*)\(/.exec(s.slice(i, i + 64));
          if (m) {
            const code = m[1];
            i += m[0].length;
            const inner = group(true);
            if (/^b$/i.test(code)) out += '\\bf{' + inner + '}';
            else if (/^i$/i.test(code)) out += '\\it{' + inner + '}';
            else if (code === '+') out += '^{' + inner + '}';
            else if (code === '-') out += '_{' + inner + '}';
            else if (/^g$/i.test(code)) out += inner.replace(/\\[a-z]+\{|[A-Za-z]/g, ch => (ch.length === 1 ? GREEK[ch] || ch : ch));
            else if (/^l$/i.test(code)) out += '';
            else out += inner;   // fonts, colours, sizes, underline: the text alone
            continue;
          }
          out += '\\\\'; i++; continue;
        }
        if (c === '%' && s[i + 1] === '(') {
          let depth = 0, j = i + 1;
          for (; j < s.length; j++) { if (s[j] === '(') depth++; else if (s[j] === ')' && --depth === 0) break; }
          const inner = s.slice(i + 2, j), rep = subst ? subst(inner) : null;
          out += rep === null || rep === undefined ? '' : escapeRich(rep);
          i = j + 1;
          continue;
        }
        if (c === '^' || c === '_') { out += '\\' + c; i++; continue; }
        if (c === '\r') { i++; continue; }
        out += c; i++;
      }
      return out;
    }
    return group(false).replace(/[ \t]+$/gm, '').trim();
  }

  // ---------------------------------------------------------------- building the BlueMolPlot project
  const uniqueName = (p, n, prefix) => { n = String(n || '').trim() || D.nextName(p, prefix); return p.windows.some(w => w.name === n) ? D.nextName(p, n.replace(/\d+$/, '') || prefix) : n; };
  const MAX_OPEN = 16;

  function build(ctx, fileName) {
    const p = D.newProject((fileName || 'Origin project').replace(/\.opju?$/i, '') || 'Origin project');
    const out = { p, ctx, winFolder: new Map(), noteFolder: new Map(), hiddenFolder: new Set(), refs: [], books: new Map(), mats: new Map(), legends: new Map(), opened: 0, active: null };
    buildFolders(out);
    const byName = new Map(ctx.windows.map(w => [w.kind + ':' + w.name, w]));
    // workbooks and matrices in the order of their windows; those without a window after them
    // (.opju: no windows are read, so the workbooks and matrices open as new windows)
    const loose = !ctx.unicode;
    const order = ctx.windows.filter(w => w.kind !== 'graph').concat([...ctx.books.keys()].filter(n => !byName.has('book:' + n)).map(n => ({ kind: 'book', name: n, layers: [], loose })),
      [...ctx.matrices.keys()].filter(n => !byName.has('matrix:' + n)).map(n => ({ kind: 'matrix', name: n, layers: [], loose })));
    for (const w of order) {
      try { if (w.kind === 'book') buildBook(out, ctx.books.get(w.name), w); else buildMatrix(out, ctx.matrices.get(w.name), w); }
      catch (e) { ctx.warnings.push('The ' + (w.kind === 'book' ? 'workbook ' : 'matrix ') + w.name + ' could not be read (' + e.message + ').'); }
    }
    for (const n of ctx.notes) buildNote(out, n);
    for (const w of ctx.windows) {
      if (w.kind !== 'graph') continue;
      if (/^LAYOUT$/i.test(w.template || '')) { skip(ctx, 'layout pages'); continue; }
      try { buildGraph(out, w); } catch (e) { ctx.warnings.push('The graph ' + w.name + ' could not be read (' + e.message + ').'); }
    }
    if (ctx.log.trim()) p.log = [{ id: U.uid('r'), title: 'Origin results log', time: new Date().toISOString(), blocks: [{ t: 'text', text: ctx.log.replace(/\r\n?/g, '\n').trim() }] }];
    for (const [what, n] of Object.entries(ctx.skipped)) ctx.warnings.push('Not imported: ' + n + ' ' + what + '.');
    if (ctx.opjuNote) ctx.warnings.unshift(ctx.opjuNote);
    if (out.formulasLeft) ctx.warnings.push(out.formulasLeft + ' Origin column formula' + (out.formulasLeft > 1 ? 's use' : ' uses') + ' what BlueMolPlot formulas do not have (or gave other values here); ' + (out.formulasLeft > 1 ? 'they are' : 'it is') + ' in the column comments.');
    if (out.closed) ctx.warnings.push(out.closed + ' window' + (out.closed > 1 ? 's start' : ' starts') + ' closed (they are in the project explorer): ' + (out.folderClosed ? 'Origin shows the windows of the active folder only' : 'opening every window of a large project at once would be slow') + '.');
    fitPlaces(p);
    const open = p.windows.filter(w => w.geom && w.geom.open);
    p.active = (out.active && open.some(w => w.id === out.active) ? out.active : null) || (open[open.length - 1] || p.windows[0] || {}).id || null;
    for (const w of p.windows) if (w.geom && w.geom.state === 'max' && w.id !== p.active) w.geom.state = 'normal';
    p.importInfo = { from: 'Origin', version: releaseName(ctx.version) + (ctx.unicode ? ', .opju' : ', .opj'), warnings: ctx.warnings };
    return p;
  }

  /** Origin's folders. Windows outside the active folder start closed, as Origin shows the active folder's windows. */
  function buildFolders(out) {
    const t = out.ctx.tree;
    if (!t) return;
    let active = null;
    const walk = (f, parent) => {
      if (f.active) active = parent;
      for (const file of f.files) (file.type === 0x100000 ? out.noteFolder : out.winFolder).set(file.id, parent);
      for (const sub of f.folders) { const fo = D.newFolder(out.p, sub.name || 'Folder', parent); walk(sub, fo.id); }
    };
    walk(t, 'root');
    out.activeFolder = active;
  }
  /** Origin's places were made for Origin's screen: when the open windows reach past about 1500 × 900 pixels, they move
   *  closer together (and shrink a little) so that they fit a laptop's workspace. */
  function fitPlaces(p) {
    const open = p.windows.filter(w => w.geom && w.geom.open && w.geom.w);
    if (!open.length) return;
    const right = Math.max(...open.map(w => w.geom.x + w.geom.w)), bottom = Math.max(...open.map(w => w.geom.y + w.geom.h));
    const k = Math.min(1, 1500 / right, 900 / bottom);
    if (k >= 0.98) return;
    const ks = Math.max(k, 0.7);
    for (const w of p.windows) {
      const g = w.geom;
      if (!g || !g.w) continue;
      g.x = Math.round(g.x * k); g.y = Math.round(g.y * k); g.w = Math.max(240, Math.round(g.w * ks)); g.h = Math.max(160, Math.round(g.h * ks));
    }
  }
  /** Where a window goes in BlueMolPlot's workspace: Origin's place, its state, closed when hidden. */
  function place(out, w, r, state, hidden, folder) {
    const g = { open: !hidden, state: state || 'normal' };
    if (r && r.r - r.l >= 80 && r.b - r.t >= 60 && r.l > -2000 && r.t > -2000) Object.assign(g, { x: Math.max(0, r.l), y: Math.max(0, r.t), w: Math.max(240, r.r - r.l), h: Math.max(160, r.b - r.t) });
    else Object.assign(g, { x: 20 + (out.opened % 8) * 26, y: 20 + (out.opened % 8) * 26, w: 640, h: 460 });
    if (g.open && out.activeFolder && folder !== out.activeFolder) { g.open = false; out.closed = (out.closed || 0) + 1; out.folderClosed = true; }
    else if (g.open && out.opened >= (out.ctx.unicode ? 8 : MAX_OPEN)) { g.open = false; out.closed = (out.closed || 0) + 1; }
    if (g.open) out.opened++;
    w.geom = g;
  }

  // ---------------------------------------------------------------- workbooks
  /** What the worksheet layer says about each column: role, display type, width and "long name\r\nunits\r\ncomments". */
  function columnInfo(L) {
    const info = new Map(), order = [];
    if (!L) return { info, order };
    for (const c of L.curves) {
      const name = c.h.str(0x12, 26);
      if (!name) continue;
      order.push(name);
      info.set(name, { role: ROLE[c.h.u8(0x11)] || 'none', format: c.h.u8(0x1E), comment: c.d && c.d.length ? decode(c.d, 0, c.d.length) : '' });
    }
    for (const a of L.annotations) if (a.name && info.has(a.name) && a.d1.n) { const f = a.d1.str(0).trim(); if (f) info.get(a.name).formula = f; }
    return { info, order };
  }
  /** "long name\r\nunits\r\ncomments", without Origin's hidden "@…" options. */
  function splitComment(s) {
    const t = String(s || '').replace(/@\$\{[\s\S]*$/, '');
    const parts = t.split(/\r\n|\r|\n/);
    return { longName: (parts[0] || '').trim(), units: (parts[1] || '').trim(), comments: parts.slice(2).join('\n').trim() };
  }
  /** An Origin column formula (LabTalk) as a BlueMolPlot formula, or null when it uses what BlueMolPlot's formulas do not have
   *  (scripts, substitutions, other workbooks). The caller keeps it only if it gives Origin's own values again. */
  const LABTALK = { nint: 'round', int: 'trunc', total: 'sum', stddev: 'sd', degrees: 'deg', radians: 'rad', sqr: null, rnd: null, ran: null, grnd: null };
  function originFormula(src, names) {
    let f = String(src || '').trim();
    if (!f || /[;$%{}#@\\\r\n]|::|!/.test(f.replace(/!=/g, '')) || /\[[^\]]*\]\s*[A-Za-z]/.test(f)) return null;
    let bad = false;
    f = f.replace(/\bwcol\(\s*(\d+)\s*\)/gi, (m, k) => { const n = names[+k - 1]; if (!n) bad = true; return n || ''; });
    // min and max of one dataset are its smallest and largest values
    f = f.replace(/\b(min|max)\(\s*(col\([^()]*\)|[A-Z]{1,3})\s*\)/gi, (m, fn, a) => (fn.toLowerCase() === 'min' ? 'minof(' : 'maxof(') + a + ')');
    f = f.replace(/\b([A-Za-z_]\w*)(?=\s*\()/g, (m, fn) => { const k = fn.toLowerCase(); if (k in LABTALK) { if (!LABTALK[k]) bad = true; return LABTALK[k] || fn; } return /^col$/i.test(fn) ? 'col' : BP.formula && BP.formula.FUNCTIONS.includes(k) ? k : fn; });
    return bad ? null : f;
  }
  /** Columns with Origin formulas get them as kept BlueMolPlot formulas when these give the same values as Origin. */
  function keepFormulas(out, sheet, list) {
    if (!list.length || !BP.formula) return;
    const names = sheet.columns.map(c => c.name);
    for (const { col, formula } of list) {
      const f = originFormula(formula, names);
      if (f === null) { out.formulasLeft = (out.formulasLeft || 0) + 1; continue; }
      // computed on a copy of the sheet: the formula must work and give back Origin's values
      const copy = { columns: sheet.columns.map(c => Object.assign({}, c, { data: c.data.slice(), formula: c === col ? f : '' })) };
      let ok = false;
      try {
        const res = D.recalc(copy, [col.id]);
        const got = copy.columns[sheet.columns.indexOf(col)].data, want = col.data;
        ok = res && res.done.includes(col.name) && !Object.keys(res.errors || {}).length && want.length > 0 && got.length >= want.length && want.every((v, i) => {
          const g = got[i];
          if (typeof v !== 'number' || !isFinite(v)) return typeof g !== 'number' || !isFinite(g) || v === g;
          return typeof g === 'number' && Math.abs(g - v) <= 1e-9 * Math.max(1, Math.abs(v));
        });
      } catch (e) { ok = false; }
      if (ok) { col.formula = f; col.comments = col.comments.split('\n').filter(l => !/^Origin formula: /.test(l)).join('\n'); out.formulasKept = (out.formulasKept || 0) + 1; }
      else out.formulasLeft = (out.formulasLeft || 0) + 1;
    }
  }
  const JULIAN_UNIX = 2440587.5;
  function buildBook(out, entry, w) {
    const { p, ctx } = out;
    if (!entry) return;
    const sheets = [], pending = [];
    const keys = [...entry.sheets.keys()].sort((a, b) => a - b);
    keys.forEach((si, k) => {
      const list = entry.sheets.get(si);
      const L = w.layers[keys.length === w.layers.length ? k : si - 1];
      const { info, order } = columnInfo(L);
      // the columns in the order of the sheet's records when these name every column, else in the file's order
      let cols = list.slice();
      if (order.length >= cols.length && cols.every(c => order.includes(c.col))) cols.sort((a, b) => order.indexOf(a.col) - order.indexOf(b.col));
      const sname = (L && L.h.n > 0xD2 && L.h.str(0xD2, 32)) || 'Sheet' + si;
      const sheet = D.newSheet(sname, 0), formulas = [];
      cols.forEach((ds, j) => {
        const ci = info.get(ds.col) || {};
        const { longName, units, comments } = splitComment(ci.comment);
        let data = ds.values.slice(), type = 'num';
        const f = ci.format;
        const strings = data.filter(v => typeof v === 'string' && v !== '').length, nums = data.filter(v => typeof v === 'number' && isFinite(v)).length;
        if ((f === 0x03 || f === 0x33) && nums && !strings) { type = 'date'; data = data.map(v => (isFinite(v) ? Math.round((v - JULIAN_UNIX) * 86400000) : NaN)); }
        else if (f === 0x31 || (strings && !nums)) { type = 'text'; data = data.map(v => (typeof v === 'string' ? v : isFinite(v) ? String(v) : '')); }
        else data = data.map(v => (typeof v === 'string' ? (v === '' ? NaN : v) : v));
        let end = data.length;
        while (end > 0 && (data[end - 1] === '' || (typeof data[end - 1] === 'number' && !isFinite(data[end - 1])))) end--;
        data.length = end;
        let com = comments;
        if (ci.formula) com = (com ? com + '\n' : '') + 'Origin formula: ' + ci.formula.replace(/\s*\r?\n\s*/g, ' ');
        if (f === 0x02 || f === 0x32) com = (com ? com + '\n' : '') + 'Origin time column: the values are fractions of a day.';
        const role = ci.role || (L ? 'none' : j === 0 ? 'X' : 'Y');
        const col = D.addColumn(sheet, { name: ds.col, longName, units, comments: com, role, type, data });
        if (ci.formula && type === 'num') formulas.push({ col, formula: ci.formula });
        if (comments) out.legends.set(col, comments.split('\n')[0].trim());
        pending.push({ ds, sheet, col });
      });
      keepFormulas(out, sheet, formulas);
      // Origin's analysis reports: their cells are links into a results tree that is not part of the data
      const cells = sheet.columns.flatMap(c => c.data.filter(v => typeof v === 'string' && v !== ''));
      if (cells.length >= 2 && cells.filter(v => /^cell:\/\//.test(v)).length >= cells.length / 2) { skip(ctx, 'report sheets (Origin\'s analysis reports; their links into Origin\'s results tree cannot be followed)'); pending.splice(pending.length - sheet.columns.length, sheet.columns.length); return; }
      sheets.push(sheet);
    });
    if (!sheets.length && keys.length) return;
    const book = D.newBook(p, { name: uniqueName(p, entry.name, 'Book'), title: w.label || '', sheets: sheets.length ? sheets : [D.newSheet('Sheet1')], folder: out.winFolder.get(w.index) });
    book.comments = 'From the Origin workbook ' + entry.name;
    for (const x of pending) out.refs[x.ds.index] = { ref: { book: book.id, sheet: x.sheet.id, col: x.col.id }, col: x.col, book, sheet: x.sheet };
    out.books.set(entry.name, book);
    place(out, book, w.rect, w.state, w.hidden || w.loose, out.winFolder.get(w.index) || 'root');
    if (w.state === 'max') out.active = book.id;
  }

  // ---------------------------------------------------------------- matrices
  function buildMatrix(out, entry, w) {
    const { p, ctx } = out;
    if (!entry) return;
    entry.sheets.forEach((ds, k) => {
      const L = w.layers[k] || w.layers[0];
      let nx = L ? L.h.i16(0x2B) : 0, ny = L ? L.h.i16(0x52) : 0;
      const vals = ds.values;
      if (!vals) { skip(ctx, 'matrices of a number type BlueMolPlot does not read'); return; }
      if (!(nx > 0 && ny > 0) || nx * ny > vals.length) { nx = Math.round(Math.sqrt(vals.length)) || 1; ny = Math.max(1, Math.floor(vals.length / nx)); }
      const co = {};
      if (L) for (const a of L.annotations) if (/^[XY][12]$/.test(a.name)) { const v = parseFloat(a.d1.str(0)); if (isFinite(v)) co[a.name] = v; }
      const ok = ['X1', 'X2', 'Y1', 'Y2'].every(k2 => isFinite(co[k2]));
      const z = vals.slice(0, nx * ny);
      const sname = entry.sheets.length > 1 ? entry.name + '_' + (k + 1) : entry.name;
      const m = D.newMatrix(p, { name: uniqueName(p, sname, 'MBook'), title: w.label || '', nx, ny, x0: ok ? co.X1 : 1, x1: ok ? co.X2 : nx, y0: ok ? co.Y1 : 1, y1: ok ? co.Y2 : ny, z, folder: out.winFolder.get(w.index) });
      if (L) for (const a of L.annotations) if (a.name === 'MV' && a.d1.n) { const f = a.d1.str(0).trim(); if (f) m.comments = 'Origin formula: ' + f; }
      if (k === 0) out.mats.set(entry.name, m);
      out.refs[ds.index] = { matrix: m };
      place(out, m, w.rect, k === 0 ? w.state : 'normal', w.hidden || w.loose || k > 0, out.winFolder.get(w.index) || 'root');
    });
  }

  // ---------------------------------------------------------------- notes
  function buildNote(out, n) {
    const note = D.newNote(out.p, { name: uniqueName(out.p, n.name, 'Notes'), title: n.label || '', text: n.text.replace(/\r\n?/g, '\n'), folder: out.noteFolder.get(n.index) });
    place(out, note, n.rect, n.state, n.hidden, out.noteFolder.get(n.index) || 'root');
  }

  // ---------------------------------------------------------------- graphs
  const TYPES = { 200: 'line', 201: 'scatter', 202: 'linesymbol', 203: 'column', 204: 'area', 206: 'box', 207: 'floating', 208: 'vector', 209: 'scatter', 213: 'column', 214: 'area', 215: 'bar', 216: 'bar', 218: 'vector', 219: 'histogram', 220: 'heatmap', 225: 'pie', 226: 'contour', 243: 'contour', 101: 'scatter3d', 103: 'surface', 240: 'line3d', 242: 'surface' };
  const ERRORS = { 231: 'yErr', 254: 'yErr', 233: 'xErr', 255: 'yErr' };
  const AXIS_TITLES = { XB: 'x', YL: 'y', YR: 'y2', XT: 'x2' };

  function buildGraph(out, w) {
    const { p, ctx } = out;
    const folder = out.winFolder.get(w.index);
    const g = G.newGraph(p, { name: uniqueName(p, w.name, 'Graph'), folder });
    if (w.label) g.label = w.label;
    const W = w.width > 0 ? w.width : 0, H = w.height > 0 ? w.height : 0;
    if (W && H) {
      // Origin's page (pixels at 300 or 600 dpi) keeps its shape; large pages come down to about 160 mm across, as
      // Origin's text sizes are meant for pages that are drawn smaller than they are
      const dpi = ctx.version >= 9.6 ? 600 : 300, mw = W / dpi * 25.4, mh = H / dpi * 25.4;
      const k = mw > 180 ? 160 / mw : 1;
      if (mw >= 30 && mw <= 1200 && mh >= 20 && mh <= 1200) { g.page.width = Math.round(mw * k); g.page.height = Math.round(Math.max(40, Math.min(400, mh * k))); out.textScale = g.page.width / mw; }
      else { g.page.width = 150; g.page.height = Math.round(Math.max(60, Math.min(260, 150 * H / W))); out.textScale = 0.6; }
    } else out.textScale = 0.6;
    g.layers = [];
    // every Origin layer, with the BlueMolPlot layer its curves went to (a layer drawn on top of the first one, with the
    // same place and x range, becomes the first layer's right y axis)
    const built = w.layers.map(L => buildLayer(out, L));
    for (const b of built) {
      const f = built.find(x => x.target === x.Ly && g.layers.length);
      const r0 = f && f.rect, rc = b.rect, Ly = b.Ly;
      if (f && W && H && Math.abs(rc.l - r0.l) < W * 0.03 && Math.abs(rc.r - r0.r) < W * 0.03 && Math.abs(rc.t - r0.t) < H * 0.03 && Math.abs(rc.b - r0.b) < H * 0.03 &&
          !f.Ly.plots.some(x => x.axis === 'y2') && sameRange(f.Ly.axes.x, Ly.axes.x) && Ly.type === 'xy' && f.Ly.type === 'xy' && Ly.plots.length) {
        for (const pl of Ly.plots) { pl.axis = 'y2'; f.Ly.plots.push(pl); }
        Object.assign(f.Ly.axes.y2, Ly.axes.y, { show: true, title: '', opposite: null });
        b.target = f.Ly; b.right = true;
        continue;
      }
      b.target = Ly;
      g.layers.push(Ly);
    }
    // text sizes: Origin's points on its page, at the scale the page came down to; the tick labels set the page's size
    const tick = built.map(b => b.tickSize).find(v => v >= 4 && v <= 300);
    if (tick) g.page.fontSize = Math.max(5, Math.min(30, Math.round(tick * out.textScale / 0.9 * 2) / 2));
    out.pageFont = g.page.fontSize || 10;
    // texts: titles, legends, labels and lines, now that every curve has its name
    const curveAt = (li, k) => { const b = built[li]; return b && b.curves[k - 1] ? b.curves[k - 1] : null; };
    built.forEach((b, li) => texts(out, w, b, (layer, k) => curveAt(layer === null ? li : layer - 1, k)));
    if (!g.layers.length) g.layers.push(G.newLayer('xy'));
    if (g.layers.length > 1 && W && H) {
      for (const b of built) {
        if (b.target !== b.Ly) continue;
        const rc = b.rect;
        const x0 = Math.max(0, rc.l / W - 0.08), y0 = Math.max(0, rc.t / H - 0.05), x1 = Math.min(1, rc.r / W + 0.04), y1 = Math.min(1, rc.b / H + 0.09);
        if (x1 - x0 > 0.05 && y1 - y0 > 0.05) b.Ly.box = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
      }
    }
    place(out, g, w.rect, w.state, w.hidden, folder || 'root');
    if (w.state === 'max') out.active = g.id;
  }
  const sameRange = (a, b) => a.auto === b.auto && (a.auto || (Math.abs(a.min - b.min) <= 1e-6 * (Math.abs(a.max - a.min) || 1) && Math.abs(a.max - b.max) <= 1e-6 * (Math.abs(a.max - a.min) || 1)));

  /** The column (or matrix, or function) behind a curve: datasets are numbered from 1 in the file's order. */
  const refOf = (out, k) => (k > 0 ? out.refs[k - 1] || null : null);
  const nameOf = r => (r && r.col ? r.col.longName || r.col.name : r && r.matrix ? r.matrix.name : '');
  /** A curve's name as Origin's legends show it: the first line of the column's comments, else its long name, else its name. */
  const legendOf = (out, r) => (r && r.col && out.legends.get(r.col)) || nameOf(r);
  const titleOf = r => (r && r.col ? (r.col.longName || r.col.name) + (r.col.units ? ' (' + r.col.units + ')' : '') : '');

  /** A graph layer: axes and curves (texts come later). Answers { Ly, curves (per Origin curve: its plot or null), rect }. */
  function buildLayer(out, L) {
    const h = L.h, Ly = G.newLayer('xy');
    Ly.legend.show = false;
    const ax = Ly.axes;
    const setAxis = (A, o, minor, scale) => {
      const lo = h.f64(o), hi = h.f64(o + 8), step = h.f64(o + 16);
      A.scale = SCALE[h.u8(scale)] || 'linear';
      if (isFinite(lo) && isFinite(hi) && hi !== lo && !(A.scale !== 'linear' && A.scale !== 'reciprocal' && Math.min(lo, hi) <= 0)) { A.auto = false; A.min = Math.min(lo, hi); A.max = Math.max(lo, hi); if (hi < lo) A.reverse = true; }
      // Origin's tick step, unless it makes more ticks than a layer drawn at BlueMolPlot's sizes can label
      if (isFinite(step) && step > 0 && A.scale === 'linear' && (A.auto || (A.max - A.min) / step <= 8)) A.step = step;
      const mn = h.u8(minor);
      if (mn > 0 && mn < 20) A.minor = Math.min(9, mn);
    };
    setAxis(ax.x, 0x0F, 0x37, 0x38);
    setAxis(ax.y, 0x3A, 0x62, 0x63);
    // grids and the sides that show an axis: [minor grid, major grid, ticks 1, line 1, ticks 2, line 2] for x, then y;
    // a tick record with labels has bit 0x40
    const ap = L.axes, shown = v => !!v && v.u8(0x26) !== 0, labels = v => !!v && (v.u8(0x26) & 0x40) !== 0;
    if (L.opju && !ap[0].length) { ax.x.grid = false; ax.y.grid = false; }   // .opju without axis records found: no grid (Origin draws none by default)
    if (ap[0].length >= 2) { ax.x.minorGrid = shown(ap[0][0]); ax.x.grid = shown(ap[0][1]); }
    if (ap[1].length >= 2) { ax.y.minorGrid = shown(ap[1][0]); ax.y.grid = shown(ap[1][1]); }
    if (ap[0].length >= 6 && !shown(ap[0][3]) && !labels(ap[0][2])) ax.x.show = false;
    if (ap[1].length >= 6 && !shown(ap[1][3]) && !labels(ap[1][2])) ax.y.show = false;
    const right = ap[1].length >= 6 && labels(ap[1][4]);
    if (ap[0].length >= 6 && ap[1].length >= 6) Ly.frame = shown(ap[0][5]) || shown(ap[1][5]);   // a box, or the axes only
    // curves; error bars join the curve before them
    const curves = [], pending = [];
    for (const c of L.curves) curves.push(curve(out, Ly, c, pending));
    for (const pl of Ly.plots) if (pl.type === 'function' && !pl.data.range) pl.data.range = ax.x.auto ? [0, 10] : [ax.x.min, ax.x.max];
    for (const e of pending) if (e.host && e.err) e.host.data[e.dir] = e.err;
    if (Ly.plots.length && Ly.plots.every(pl => pl.type === 'pie')) Ly.type = 'pie';
    if (Ly.plots.some(pl => pl.type === 'scatter3d' || pl.type === 'line3d' || pl.type === 'surface')) Ly.type = '3d';
    if (right && ax.y.show !== false) { ax.y2.show = true; Object.assign(ax.y2, { auto: ax.y.auto, min: ax.y.min, max: ax.y.max, scale: ax.y.scale, reverse: ax.y.reverse }); }
    else if (right) { ax.y.show = true; ax.y.opposite = true; }   // the y axis on the right side only
    const tickSize = ap[0].length >= 3 && ap[0][2].n > 0x16 ? ap[0][2].u16(0x15) : 0;
    return { Ly, curves, annotations: L.annotations, tickSize, rect: { l: h.i16(0x71), t: h.i16(0x73), r: h.i16(0x75), b: h.i16(0x77) } };
  }

  const SKIP_TEXT = /^(PL|PR|PB|PT|SL|SR|SB|ST|OL|OR|OB|OT|3D|ZF|ZB|X1|X2|Y1|Y2|__.*|_\d+|ZCOLORS|SPECTRUM1|&0|DelData|vline|hline|VLine|HLine|sLine|sline|Template.*)$/;
  /** Titles, the legend, text labels and lines of an Origin layer, on the BlueMolPlot layer its curves went to. */
  function texts(out, w, b, curveAt) {
    const { ctx } = out, Ly = b.target, ax = Ly.axes;
    const firstPlot = b.curves.find(pl => pl && pl.data && pl.data.y);
    const subst = inner => {
      const s = inner.trim();
      if (/^\?X/i.test(s)) return firstPlot ? titleOf(out.refByPlot.get(firstPlot.id + ':x')) : '';
      if (/^\?Y/i.test(s)) return firstPlot ? titleOf(out.refByPlot.get(firstPlot.id + ':y')) : '';
      const m = /^(\d+)(?:\.(\d+))?/.exec(s);
      if (m) { const pl = m[2] ? curveAt(+m[1], +m[2]) : curveAt(null, +m[1]); return pl ? pl.name : ''; }
      return null;
    };
    const W = w.width > 0 ? w.width : 1, H = w.height > 0 ? w.height : 1;
    /** a text's size (byte 4 of its second record, in points on Origin's page) at BlueMolPlot's scale, or null */
    const sizeOf = a => { const v = a.d1 && a.d1.n > 5 ? a.d1.u8(4) : 0; return v >= 4 && v <= 200 ? Math.round(v * (out.textScale || 0.6) * 2) / 2 : null; };
    const list = [];
    const walk = l => { for (const a of l) { if (a.group) walk(a.group); else list.push(a); } };
    walk(b.annotations);
    for (const a of list) {
      const kind = a.h.u8(0x02), name = a.name, flags = a.h.u8(0x28);
      if (flags & 0x10) continue;   // hidden
      if (AXIS_TITLES[name]) {
        const t = originText(decode(a.d2, 0, a.d2.length), subst), k = AXIS_TITLES[name];
        if (!t) continue;
        let A = null;
        if (b.right) { if (k === 'y' || k === 'y2') A = ax.y2; }
        else if (k === 'x2') { if (!ax.x.title) A = ax.x; }
        else if (k === 'y2') { if (ax.y2.show) A = ax.y2; else if (!ax.y.title) A = ax.y; }
        else A = ax[k];
        if (A) {
          A.title = t; const tc = textColor(a.h); if (tc) A.titleColor = tc;
          const sz = sizeOf(a);
          if (sz && Math.abs(sz - out.pageFont * 1.05) > 0.6) A.titleSize = sz;   // only when it differs from the page's own
        }
        continue;
      }
      const r = { l: a.h.i16(0x03), t: a.h.i16(0x05), r: a.h.i16(0x07), b: a.h.i16(0x09) };
      if (/^legend$/i.test(name)) {
        legend(Ly, decode(a.d2, 0, a.d2.length), subst, curveAt);
        { const sz = sizeOf(a); if (sz) Ly.legend.size = sz; }
        // where Origin put it: its corner inside the layer's frame (both in page units)
        const f = b.rect;
        const pw = w.width > 0 ? w.width : Infinity, ph = w.height > 0 ? w.height : Infinity;
        if (f && f.r > f.l && f.b > f.t && r.r > r.l && r.b > r.t && r.l >= 0 && r.t >= 0 && r.l < pw && r.t < ph) {
          Ly.legend.pos = 'custom';
          Ly.legend.x = Math.max(0, Math.min(0.95, (r.l - f.l) / (f.r - f.l)));
          Ly.legend.y = Math.max(0.05, Math.min(1, 1 - (r.t - f.t) / (f.b - f.t)));
        }
        continue;
      }
      if (SKIP_TEXT.test(name)) continue;
      const col = textColor(a.h);
      if (kind === 0x00) {
        const t = originText(decode(a.d2, 0, a.d2.length), subst);
        if (!t) continue;
        const lines = t.split('\n').filter(x => x.trim());
        const lh = lines.length ? (r.b - r.t) / lines.length : 0;
        const sz = sizeOf(a);
        lines.forEach((line, k) => Ly.annotations.push(Object.assign({ id: U.uid('a'), type: 'text', coords: 'page', x: Math.max(0, Math.min(1, r.l / W)), y: Math.max(0.02, Math.min(1, (r.t + lh * (k + 0.8)) / H)), text: line, color: col }, sz ? { size: sz } : {})));
      } else if (kind === 0x22) {
        const d1 = a.d1;
        const arrows = d1.u8(0x11), width = d1.n > 0x14 ? d1.u16(0x13) / 500 : 1;
        const ann = { id: U.uid('a'), type: arrows ? 'arrow' : 'line', width: Math.max(0.3, width || 1), color: col, dash: d1.u8(0x12) ? 'dash' : null };
        if ((flags & 0x0F) === 2 && d1.n > 0x5F && d1.u8(0) === 2) Object.assign(ann, { coords: 'data', x: d1.f64(0x20), x2: d1.f64(0x28), y: d1.f64(0x40), y2: d1.f64(0x48) }, b.right ? { axis: 'y2' } : {});
        else {
          const x1 = d1.i16(0x01), x2 = d1.i16(0x03), y1 = d1.i16(0x09), y2 = d1.i16(0x0B);
          const fx = v => (x1 === x2 ? (r.l + r.r) / 2 : r.l + (v - Math.min(x1, x2)) / Math.abs(x2 - x1) * (r.r - r.l)) / W;
          const fy = v => (y1 === y2 ? (r.t + r.b) / 2 : r.t + (v - Math.min(y1, y2)) / Math.abs(y2 - y1) * (r.b - r.t)) / H;
          Object.assign(ann, { coords: 'page', x: fx(x1), y: fy(y1), x2: fx(x2), y2: fy(y2) });
        }
        if (arrows === 1) { [ann.x, ann.x2] = [ann.x2, ann.x]; [ann.y, ann.y2] = [ann.y2, ann.y]; }
        if ([ann.x, ann.y, ann.x2, ann.y2].every(isFinite)) Ly.annotations.push(ann);
      } else if (kind === 0x21) skip(ctx, 'rectangles and circles drawn on graphs');
      else if (a.d1.n === 40 && a.d1.u8(0) === 4) skip(ctx, 'pictures on graphs');
    }
  }
  /** A text's colour, when not black: as a curve's colour, or a palette index with 7 in its last byte (.opju). */
  function textColor(h) {
    const c = colorAt(h, 0x33) || (h.u8(0x36) === 7 && h.u8(0x33) < 0x64 ? PALETTE[h.u8(0x33)] || null : null);
    return c && c !== '#000000' ? c : null;
  }
  /** The legend's text: "\l(1) %(1)" or "\l(2.1) %(2.1)" lines; a line with words of its own renames its curve. */
  function legend(Ly, text, subst, curveAt) {
    Ly.legend.show = true;
    Ly.legend.always = true;   // Origin shows a legend of one curve too
    for (const line of String(text).split(/\r\n|\r|\n/)) {
      const m = /\\l\((\d+)(?:\.(\d+))?\)(.*)$/.exec(line);
      if (!m) continue;
      const pl = m[2] ? curveAt(+m[1], +m[2]) : curveAt(null, +m[1]);
      if (!pl) continue;
      const own = m[3].trim();
      if (own && !/^%\([\d.]+[^)]*\)$/.test(own)) { const t = originText(own, subst); if (t) pl.name = t; }
    }
  }

  function curve(out, Ly, c, pending) {
    const { ctx } = out;
    const h = c.h, type = h.u8(0x4C);
    const yr = refOf(out, h.u16(0x04)), xr = refOf(out, h.u16(0x23));
    if (ERRORS[type]) {
      // error bars belong to a curve drawn before them: the one whose y data they name in place of an x (Origin 2018
      // and later), else the last one with the same x
      const before = [...Ly.plots].reverse().filter(pl => pl.data && pl.data.y);
      const host = (xr && xr.ref && before.find(pl => pl.data.y.col === xr.ref.col)) || before.find(pl => !xr || !xr.ref || !pl.data.x || pl.data.x.col === xr.ref.col) || null;
      pending.push({ dir: ERRORS[type], err: yr && yr.ref, host });
      return null;
    }
    const t = TYPES[type];
    if (!t) { skip(ctx, 'curves of a kind BlueMolPlot does not draw (Origin plot type ' + type + ')'); return null; }
    out.refByPlot = out.refByPlot || new Map();
    const ds = h.u16(0x04) > 0 ? ctx.datasets[h.u16(0x04) - 1] : null;
    let pl;
    if (ds && ds.kind === 'function') {
      ds.used = true;
      const expr = String(ds.formula || '');
      try { BP.formula.makeFunction(expr, ['x']); } catch (e) { skip(ctx, 'function curves with formulas BlueMolPlot cannot read'); return null; }
      // no range of its own: the graph's x range (filled in when the layer's axes are known)
      const auto = !(isFinite(ds.from) && isFinite(ds.to) && ds.to !== ds.from);
      pl = G.newPlot('function', { fn: expr, range: auto ? null : [Math.min(ds.from, ds.to), Math.max(ds.from, ds.to)], n: Math.max(10, Math.min(5000, ds.points || 200)) });
      pl.name = expr;
    } else if (t === 'heatmap' || (t === 'contour' && yr && yr.matrix) || (t === 'surface' && yr && yr.matrix)) {
      if (!yr || !yr.matrix) { skip(ctx, 'colour maps whose matrix is not in the project'); return null; }
      pl = G.newPlot(t, { matrix: yr.matrix.id });
      pl.name = yr.matrix.name;
    } else {
      if (!yr || !yr.ref) { skip(ctx, 'curves whose data are not in the project'); return null; }
      if (t === 'box') {
        const prev = Ly.plots.find(q => q.type === 'box' && q.data.cols);
        if (prev) { prev.data.cols.push(yr.ref); return prev; }
        pl = G.newPlot('box', { cols: [yr.ref] });
      } else if (t === 'contour' || t === 'surface' || t === 'scatter3d' || t === 'line3d') {
        // XYZ curves: z is the curve's own dataset, y the second, x the third
        const zr = yr, y2 = xr, x3 = refOf(out, h.u16(0x4D));
        if (!zr || !y2 || !x3 || !zr.ref || !y2.ref || !x3.ref) { skip(ctx, 'XYZ curves whose columns are not in the project'); return null; }
        pl = G.newPlot(t, { x: x3.ref, y: y2.ref, z: zr.ref });
      } else if (t === 'vector') {
        const base = h.u16(0x04);
        const col = k => refOf(out, base + k - 0x64);
        if (type === 218) { const e1 = col(h.u8(0x5E)), e2 = col(h.u8(0x62)); if (!e1 || !e2 || !e1.ref || !e2.ref) { skip(ctx, 'vector curves whose end columns are not in the project'); return null; } pl = G.newPlot('vector', { x: xr && xr.ref, y: yr.ref, x2: e1.ref, y2: e2.ref }); }
        else { const an = h.u8(0x18) >= 0x64 ? col(h.u8(0x18)) : null, mg = h.u8(0x19) >= 0x64 ? col(h.u8(0x19)) : null; if (!an || !mg || !an.ref || !mg.ref) { skip(ctx, 'vector curves with a fixed angle or length'); return null; } pl = G.newPlot('vector', { x: xr && xr.ref, y: yr.ref, angle: an.ref, mag: mg.ref }); }
      } else {
        const data = { y: yr.ref };
        if (xr && xr.ref && t !== 'histogram' && t !== 'pie') data.x = xr.ref;
        if (t === 'floating') { pl = G.newPlot('column', data); } else pl = G.newPlot(t, data);
      }
      pl.name = legendOf(out, yr);
      out.refByPlot.set(pl.id + ':y', yr);
      if (xr) out.refByPlot.set(pl.id + ':x', xr);
    }
    style(h, pl, type, ctx);
    // .opju: a line whose colour is "Auto" (and in no group that gives it one) is drawn in Origin's default colour
    if (c.opju && /^(line|linesymbol)$/.test(pl.type) && !pl.style.color && h.u8(0x16A) === 0xF7 && h.u8(0x16D) === 0xFF) pl.style.color = '#000000';
    if (h.u8(0x26) === 33) pl.visible = false;
    if (type === 213 || type === 216) Ly.barMode = 'stack';
    if (type === 214) Ly.areaMode = 'stack';
    if (pl.type === 'pie') Ly.type = 'pie';
    Ly.plots.push(pl);
    return pl;
  }
  function style(h, pl, type, ctx) {
    const st = pl.style, big = h.n > 0x143;
    const lc = big ? colorAt(h, 0x16A) : null, sc = big ? colorAt(h, 0x132) : null, sf = big ? colorAt(h, 0x12E) : null, fc = big ? colorAt(h, 0xC2) : null;
    const lw = h.u16(0x15) / 500, ls = h.u8(0x12), connect = h.u8(0x11);
    const t = pl.type;
    if (/^(line|linesymbol|area|function|line3d)$/.test(t)) {
      if (lc) st.color = lc;
      if (lw > 0) st.lineWidth = Math.max(0.3, Math.min(10, lw));
      st.lineStyle = LINE[ls] || 'solid';
      if (connect === 9 || connect === 8 || connect === 15) st.connect = 'spline';
      else if (connect === 11 || connect === 13) st.connect = 'stepH';
      else if (connect === 12 || connect === 14) st.connect = 'stepV';
      else if (connect === 0 && t === 'line') st.lineStyle = 'none';
    }
    if (t === 'scatter' || t === 'linesymbol' || t === 'scatter3d') {
      const shape = h.u8(0x17), size = h.u16(0x19) / 500, interior = h.u8(0x18);
      st.symbol = SYMBOL[shape] || 'circle';
      if (size > 0) st.symbolSize = Math.max(1.5, Math.min(30, size * 0.6));
      if (sc && (t !== 'linesymbol' || !lc)) st.color = sc;
      else if (sc && sc !== lc) st.symbolColor = sc;
      if (interior === 1 || interior === 3) st.symbolFill = 'hollow';
      else if (sf && sf !== (sc || lc) && interior !== 0) st.fill = sf;
    }
    if (/^(column|bar|histogram|floating)$/.test(t)) {
      const c = fc || lc;
      if (c) st.color = c;
      const bw = h.u8(0x14);
      if (bw > 0 && bw <= 100) st.barWidth = Math.max(0.05, bw / 100);
    }
    if (t === 'area' && (fc || lc)) st.fill = fc || lc;
    if (ctx.version >= 8.5 && h.n > 0x11E && (t === 'area' || h.u8(0x1C) === 2)) {
      const tr = h.u8(0x11E);
      if (tr > 0 && tr <= 100) st.fillOpacity = Math.max(0.05, 1 - tr / 100);
    }
    if (h.u8(0x1C) === 2 && /^(line|linesymbol)$/.test(t)) { st.fillArea = true; if (fc) st.fill = fc; }
  }

  // ---------------------------------------------------------------- .opju
  /* Origin 2018 and later write .opju: the same records as .opj, more compactly. What is read here: the global header
   * (as in .opj), then the datasets. Each dataset is
   *   0x80, a varint size and the header record, compressed by runs (see unruns);
   *   a varint size and a 24-byte descriptor (8 bytes of size, the payload's length, 8 bytes of checksum; the length is
   *     0x2222222222222222 when it must be found by reading the payload);
   *   "\n" and the payload: a kind byte, the row count (varint), then segments ("ff ff", their value count, 0 for numbers or
   *     1 for indexes into the dataset's string table) of runs (varint v: even, v/2 copies of one value; odd, (v+1)/2
   *     values). Doubles in a run of distinct values are FPC-compressed (Burtscher and Ratanaworabhan's FPC: a table-size
   *     byte, then per pair of values a byte of two 4-bit codes, predictor and residual length, and the residual bytes);
   *     floats and integers are stored as they are; text columns hold each cell as a varint length and its UTF-8 bytes;
   *   a varint size and the dataset's properties (with "\n" when not empty; the string table of text columns is here),
   *     then 3 bytes.
   * Every dataset is checked (row counts, lengths) and skipped with a warning when it does not decode exactly. The windows
   * that follow are read by readOpjuWindows; the notes and folders after them are not read yet. */
  /** The records of .opju are compressed by runs. Control bytes: 0x01 to 0x3F, that many bytes follow as they are;
   * 0x80 to 0xBF, (c & 0x3F) + 3 zero bytes; 0xC0 to 0xFF, the next byte (c & 0x3F) + 3 times. Answers the bytes, or null
   * when the data do not decode exactly (another control byte, a run past the end, more than max bytes). */
  let runsBuf = new Uint8Array(4096);
  function unruns(u8, from, end, max) {
    let q = from, o = 0, out = runsBuf;
    while (q < end) {
      const c = u8[q++];
      let k = c & 0x80 ? (c & 0x3F) + 3 : c;
      if (o + k > max) return null;
      if (o + k > out.length) { const b = new Uint8Array(Math.min(max, Math.max(out.length * 2, o + k))); b.set(out.subarray(0, o)); out = runsBuf = b; }
      if (c & 0x80) {
        if (c & 0x40) { if (q >= end) return null; out.fill(u8[q++], o, o + k); }
        else out.fill(0, o, o + k);
      } else {
        if (!c || c & 0x40 || q + c > end) return null;
        out.set(u8.subarray(q, q + c), o); q += c;
      }
      o += k;
    }
    return out.slice(0, o);
  }
  const OPJU_STREAMED_LO = 0x22222222;
  function readOpju(ctx, u8) {
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.length);
    let pos = u8.indexOf(10) + 1;
    // the global header, as in .opj (Origin 2018 writes an extra preview record before it in some files)
    const opjBlock = at => { if (at + 5 > u8.length || u8[at + 4] !== 10) return null; const n = dv.getUint32(at, true); return at + 5 + n + 1 <= u8.length ? { n, at: at + 5 } : null; };
    let gh = null;
    for (let at = pos; at < Math.min(u8.length - 5, pos + 4096); at++) {
      const b1 = opjBlock(at);
      if (!b1 || b1.n < 0x1B + 8 || b1.n > 4096) continue;
      const end = b1.at + b1.n + 1;
      if (end + 5 <= u8.length && dv.getUint32(end, true) === 0 && u8[end + 4] === 10) { gh = b1; pos = end + 5; break; }
    }
    if (!gh) throw new Error('This .opju project has a layout BlueMolPlot does not know.');
    ctx.version = versionOf(view(u8.subarray(gh.at, gh.at + gh.n)));
    const varint = () => { let v = 0, sh = 0, c; do { if (pos >= u8.length) throw new Error('the file ends unexpectedly'); c = u8[pos++]; v += (c & 0x7F) * Math.pow(2, sh); sh += 7; } while (c & 0x80 && sh < 50); return v; };
    const header = (at, named) => {
      if (u8[at] !== 0x80) return null;
      const save = pos;
      try {
        pos = at + 1;
        const n = varint();
        if (n < 8 || n > 65536 || pos + n > u8.length) return null;
        const end = pos + n, out = unruns(u8, pos, end, 4096);
        if (!out || out.length < 0x60) return null;
        const h = view(out), name = h.str(0x58, 25);
        if (named ? !/^[A-Za-z][\w.@]*$/.test(name) : !/^([A-Za-z][\w.@]*)?$/.test(name)) return null;
        return { h, name, end };
      } catch (e) { return null; } finally { pos = save; }
    };
    let count = 0, bad = 0;
    for (let guard = 0; guard < 100000; guard++) {
      const hd = header(pos);
      if (!hd) break;
      pos = hd.end;
      const dl = varint(), dstart = pos;
      if (dl !== 24 || u8[pos + 24] !== 10) { ctx.partial = 'unknown dataset record after ' + hd.name; break; }
      const lenLo = dv.getUint32(dstart + 8, true), lenHi = dv.getUint32(dstart + 12, true);
      const streamed = lenLo === OPJU_STREAMED_LO && lenHi === OPJU_STREAMED_LO;
      const plen = lenHi * 4294967296 + lenLo;
      pos = dstart + 25;
      const pstart = pos;
      let res = null, err = '';
      try { res = opjuPayload(u8, dv, pstart, hd.h); } catch (e) { err = e.message; }
      let pend;
      if (!streamed) {
        pend = pstart + plen;
        if (pend > u8.length) { ctx.partial = 'a dataset runs past the end of the file'; break; }
        if (res) { let e = res.end; if (u8[e] === 0xCE && u8[e + 1] === 0xFA) e += 2; if (e !== pend && !(res.partial && pend - e <= 12 && pend > e)) { err = 'its length does not match'; res = null; } }
      } else if (res) pend = res.end; else { ctx.partial = 'the dataset ' + hd.name + ' could not be read'; break; }
      // properties (the string table of text columns), then 3 bytes; where they do not lead to the next dataset, look ahead for it
      pos = pend;
      let props = null;
      try {
        const L = varint();
        if (L > 0) { props = u8.subarray(pos, pos + L); pos += L + 1; }
        pos += 3;
      } catch (e) { pos = u8.length; }
      if (!header(pos) && pos < u8.length) {
        let next = -1;
        for (let q = pend; q < Math.min(u8.length - 1, pend + 262144); q++) if (u8[q] === 0x80 && header(q, true)) { next = q; break; }
        if (next >= 0 && !opjuEnd(u8, pend, next)) pos = next;
      }
      count++;
      if (!res) { bad++; ctx.warnings.push('The dataset ' + hd.name + ' could not be read' + (err ? ' (' + err + ')' : '') + '.'); continue; }
      if (res.partial) ctx.warnings.push('Some cells at the end of ' + hd.name + ' could not be read; they are left empty.');
      if (res.indexes) res.values = res.values.map(v => (typeof v === 'object' && v ? stringAt(props, v.i) : v));
      if (hd.name) dataset(ctx, hd.h, null, res.values);
    }
    if (!count) throw new Error('No data could be found in this .opju project.');
    // the windows: workbooks (column names, long names, units, comments), matrices and graphs
    let graphs = 0;
    try { readOpjuWindows(ctx, u8, pos); graphs = ctx.windows.filter(w => w.kind === 'graph').length; }
    catch (e) { ctx.windows = []; ctx.warnings.push('The windows of this .opju project could not be read (' + e.message + '); the workbooks and matrices open with their data.'); }
    // the notes and the project's folders, after the windows
    let treeAt = -1;
    try { const t = readOpjuTree(u8, pos); if (t) { treeAt = t.at; ctx.tree = opjuTreeFiles(ctx, t.root); } } catch (e) { ctx.tree = null; }
    try { readOpjuNotes(ctx, u8, pos, treeAt > 0 ? treeAt : u8.length); } catch (e) { /* notes that cannot be read are left out */ }
    ctx.opjuNote = graphs ? 'From .opju files BlueMolPlot reads the workbooks, matrices, graphs (curves, axis ranges and titles, legends, text sizes), notes and folders; some styles of .opju graphs are not read yet: for those, save the project as .opj in Origin 2018 to 2022b (or the free Origin Viewer) and open that file.'
      : 'From .opju files BlueMolPlot reads the workbooks and matrices with their data. The graphs of this .opju file could not be read: for those, save the project as .opj in Origin 2018 to 2022b (or the free Origin Viewer) and open that file.';
  }
  /* The windows of an .opju file. Their records are those of .opj (the same fields at the same places, with more fields
   * after them), each written as 0x80, a varint size and the record compressed by runs (unruns), between entries
   * BlueMolPlot skips (properties, previews, styles). They are recognised by what they hold:
   *   a window header starts with two zero bytes and the window's name, and 01 00 0a follows it;
   *   a layer header comes after a window header (or another layer) and is followed by the layer's name (a varint
   *     size, the name, "\n");
   *   an annotation (axis titles, the legend, texts: a header of 159 bytes with its name at 0x46) is followed by a zero
   *     byte, its second record (compressed as the others, or a zero byte and a plain .opj block), then its text (a
   *     varint size, the text, "\n"; or an .opj block);
   *   a curve (data plot, or a workbook's column) names its dataset at 0x04 (and its x dataset at 0x23); a column is
   *     followed by its properties (01 00 0a when it has none) and its labels (a varint size, then the text's length
   *     and the text: long name, units and comments on lines of their own);
   *   after a layer's curves come the records of its x, y and z axes (grids, ticks, lines: records like a curve's that
   *     name no dataset), each list ended by 00 00 00 00 00 0a.
   * Windows in which nothing is recognised are left out. */
  function readOpjuWindows(ctx, u8, from) {
    const n = u8.length, nds = ctx.datasets.length;
    const varint = at => { let v = 0, sh = 0, c; do { if (at >= n) return null; c = u8[at++]; v += (c & 0x7F) * Math.pow(2, sh); sh += 7; } while (c & 0x80 && sh < 35); return c & 0x80 ? null : [v, at]; };
    /** A record at at (0x80, varint size, data compressed by runs): { d, end }, or null when it does not decode exactly. */
    const zrec = at => {
      if (u8[at] !== 0x80) return null;
      const vi = varint(at + 1);
      if (!vi || vi[0] < 4 || vi[0] > 1048576 || vi[1] + vi[0] > n) return null;
      const end = vi[1] + vi[0], d = unruns(u8, vi[1], end, 65536);
      return d ? { d, end } : null;
    };
    /** A plain .opj block at at (a 4-byte size, "\n", the bytes and "\n" unless empty): { d, end }, or null. */
    const block = at => {
      if (at + 5 > n || u8[at + 4] !== 10) return null;
      const k = u8[at] + u8[at + 1] * 256 + u8[at + 2] * 65536 + u8[at + 3] * 16777216;
      if (k > 65536 || at + 5 + k > n || (k && u8[at + 5 + k] !== 10)) return null;
      return { d: u8.subarray(at + 5, at + 5 + k), end: at + 5 + k + (k ? 1 : 0) };
    };
    /** A varint-sized entry ending with "\n" at at: { d, end }, or null. */
    const prec = (at, max) => { const vi = varint(at); if (!vi || vi[0] > (max || 1048576) || vi[1] + vi[0] >= n || u8[vi[1] + vi[0]] !== 10) return null; return { d: u8.subarray(vi[1], vi[1] + vi[0]), end: vi[1] + vi[0] + 1 }; };
    const ident = (d, at, len) => { let e = at; while (e < at + len && e < d.length && d[e]) e++; const s = String.fromCharCode.apply(null, d.subarray(at, e)); return s; };
    let w = null, L = null, found = 0, axisList = 0;
    for (let at = from; at < n - 4; at++) {
      if (u8[at] !== 0x80) continue;
      const r = zrec(at);
      if (!r || r.d.length < 24) continue;
      const d = r.d, len = d.length, h = view(d);
      // a window
      if (len >= 0x80 && d[0] === 0 && d[1] === 0 && u8[r.end] === 1 && u8[r.end + 1] === 0 && u8[r.end + 2] === 10 && /^[A-Za-z][\w]{0,24}$/.test(ident(d, 2, 25))) {
        w = windowHeader(ctx, h);
        w.opju = true;
        ctx.windows.push(w);
        L = null;
        at = r.end + 2;
        continue;
      }
      if (!w) continue;
      // a layer: its name follows
      const lname = len >= 0x100 && (!L || L.curves.length || L.annotations.length) ? prec(r.end, 64) : null;
      if (lname && lname.d.every(b => b >= 0x20) && isFinite(h.f64(0x0F)) && isFinite(h.f64(0x3A))) {
        L = { h, annotations: [], curves: [], axes: [[], [], []], opju: true };
        axisList = 0;
        w.layers.push(L);
        at = r.end - 1;
        continue;
      }
      if (!L) continue;
      // an annotation: 0, its second record (compressed, or 0 and a plain .opj block), its text
      if (len >= 120 && len <= 400 && u8[r.end] === 0) {
        const name = ident(d, 0x46, 41);
        if (/^[\x20-\x7e]*$/.test(name)) {
          const d1 = zrec(r.end + 1) || (u8[r.end + 1] === 0 ? block(r.end + 2) : null);
          if (d1) {
            const t = prec(d1.end, 65536) || block(d1.end);
            L.annotations.push({ h, d1: view(d1.d), d2: t ? t.d : EMPTY, group: null, name });
            at = d1.end - 1;   // the text is not skipped: an entry that only looks like one must not hide what follows
            continue;
          }
        }
      }
      // the axes of a graph layer: lists of records that name no dataset, one after the other
      const ds = h.u16(0x04), type = h.u8(0x4C);
      if (w.kind === 'graph' && L.curves.length && axisList < 3 && len >= 0x100 && ds === 0 && h.u16(0x23) === 0) {
        const list = [h];
        let end = r.end, next;
        while (list.length < 16 && (next = zrec(end)) && next.d.length === len) { list.push(view(next.d)); end = next.end; }
        if (list.length >= 6 && u8[end] === 0 && u8[end + 1] === 0 && u8[end + 5] === 10) { L.axes[axisList++] = list; at = end + 5; continue; }
      }
      // a curve, or a worksheet column (with its comments after it)
      if (len >= 0x100 && ds >= 1 && ds <= nds && h.u16(0x23) <= nds && ((type >= 200 && type <= 245) || (w.kind !== 'graph' && /^[A-Za-z][\w]{0,25}$/.test(h.str(0x12, 26))))) {
        let com = EMPTY, end = r.end;
        // a column: its properties (01 00 0a when it has none), then its labels as a length and the text
        const props = w.kind !== 'graph' ? prec(end, 65536) : null;
        if (props) {
          end = props.end;
          const t = prec(end, 65536), vi = t && t.d.length > 1 ? (() => { let v = 0, sh = 0, q = 0, c; do { c = t.d[q++]; v += (c & 0x7F) * Math.pow(2, sh); sh += 7; } while (c & 0x80 && q < 4); return [v, q]; })() : null;
          if (vi && vi[0] > 0 && vi[1] + vi[0] <= t.d.length) { com = t.d.subarray(vi[1], vi[1] + vi[0]); end = t.end; }
        }
        L.curves.push({ h, d: com, opju: true });
        found++;
        at = end - 1;
      }
    }
    // layers of worksheets whose window was not recognised (they hold the worksheet's own annotations and no curves)
    // are not layers of the graph before them; a "graph" in which nothing was recognised is something else (a note,
    // a report): left out
    for (const x of ctx.windows) if (x.kind === 'graph') x.layers = x.layers.filter(y => y.curves.length || !y.annotations.some(a => /^(_LGS2|SCT|__WIPR)$/.test(a.name)) || y.annotations.some(a => AXIS_TITLES[a.name]));
    ctx.windows.forEach((x, i) => { x.fileIndex = i; });   // the window's number in the project tree
    ctx.opjuWindows = ctx.windows.length;
    ctx.windows = ctx.windows.filter(x => x.kind !== 'graph' || x.layers.some(y => y.curves.length));
    ctx.windows.forEach((x, i) => { x.index = i; });
    fixNames(ctx);
    return found;
  }
  /* The project tree of an .opju file comes last. Each folder is: a header record (0x80, a varint size and 32 bytes
   * compressed by runs; byte 2 is 1 for the active folder), a zero byte and the name in a plain .opj block, a record
   * ended by "\n", its properties (a varint-sized entry: 0 when there are none), two short entries, the number of its
   * windows (a zigzag varint: 2 n) and for each a zero byte, a record of 8 bytes (type and number of the window) and a
   * zero byte, then the number of subfolders (2 n) and the subfolders. Answers { root, at } or null when the tree is
   * not found or does not read exactly. */
  function readOpjuTree(u8, from) {
    const n = u8.length;
    const varint = at => { let v = 0, sh = 0, c; do { if (at >= n) return null; c = u8[at++]; v += (c & 0x7F) * Math.pow(2, sh); sh += 7; } while (c & 0x80 && sh < 35); return c & 0x80 ? null : [v, at]; };
    const zrec = (at, max) => { if (u8[at] !== 0x80) return null; const vi = varint(at + 1); if (!vi || vi[0] < 1 || vi[0] > 256 || vi[1] + vi[0] > n) return null; const d = unruns(u8, vi[1], vi[1] + vi[0], max); return d ? { d, end: vi[1] + vi[0] } : null; };
    const block = at => { if (at + 5 > n || u8[at + 4] !== 10) return null; const k = u8[at] + u8[at + 1] * 256 + u8[at + 2] * 65536 + u8[at + 3] * 16777216; if (k < 1 || k > 1024 || at + 5 + k >= n || u8[at + 5 + k] !== 10) return null; return { d: u8.subarray(at + 5, at + 5 + k), end: at + 6 + k }; };
    const entry = at => { if (u8[at] === 0) return at + 1; const vi = varint(at); if (!vi || vi[0] > 65536 || vi[1] + vi[0] >= n || u8[vi[1] + vi[0]] !== 10) return -1; return vi[1] + vi[0] + 1; };
    let count = 0;
    const folder = (at, depth) => {
      if (depth > 64 || ++count > 10000) return null;
      const hd = zrec(at, 64);
      if (!hd || hd.d.length !== 32 || u8[hd.end] !== 0) return null;
      const nb = block(hd.end + 1);
      if (!nb || nb.d[nb.d.length - 1] !== 0) return null;
      const f = { name: decode(nb.d, 0, nb.d.length - 1), active: hd.d[2] === 1, files: [], folders: [] };
      let q = nb.end;
      const nl = u8.indexOf(10, q);
      if (nl < 0 || nl - q > 64) return null;
      q = nl + 1;
      for (let k = 0; k < 3; k++) { q = entry(q); if (q < 0) return null; }
      let vi = varint(q);
      if (!vi || vi[0] % 2 || vi[0] > 200000) return null;
      q = vi[1];
      for (let k = 0; k < vi[0] / 2; k++) {
        if (u8[q] !== 0) return null;
        const r = zrec(q + 1, 16);
        if (!r || r.d.length !== 8 || u8[r.end] !== 0) return null;
        const dv = new DataView(r.d.buffer, r.d.byteOffset, 8);
        f.files.push({ type: dv.getUint32(0, true), id: dv.getUint32(4, true) });
        q = r.end + 1;
      }
      vi = varint(q);
      if (!vi || vi[0] % 2 || vi[0] > 20000) return null;
      q = vi[1];
      for (let k = 0; k < vi[0] / 2; k++) { const sub = folder(q, depth + 1); if (!sub) return null; f.folders.push(sub.f); q = sub.end; }
      return { f, end: q };
    };
    for (let at = Math.max(from, 0); at < n - 40; at++) {
      if (u8[at] !== 0x80) continue;
      const r = folder(at, 0);
      if (r) return { root: r.f, at };
    }
    return null;
  }
  /** The tree's windows are numbered in the file's order: use them only when every window is in it once. */
  function opjuTreeFiles(ctx, root) {
    const files = [], walk = f => { files.push(...f.files); f.folders.forEach(walk); };
    walk(root);
    const wins = files.filter(x => x.type !== 0x100000), ids = new Set(wins.map(x => x.id));
    if (wins.length !== ctx.opjuWindows || ids.size !== wins.length || wins.some(x => x.id >= ctx.opjuWindows)) return null;
    const map = new Map(ctx.windows.map(w => [w.fileIndex, w.index]));
    const fix = f => { f.files = f.files.filter(x => x.type === 0x100000 || map.has(x.id)).map(x => (x.type === 0x100000 ? x : { type: x.type, id: map.get(x.id) })); f.folders.forEach(fix); };
    fix(root);
    return root;
  }
  /* Notes (and the results log, a note without a place) come after the windows: a header record (0x80, a varint size,
   * compressed by runs: the window's place at 0, its state at 0x18), the name (a varint size, the name, 0, "\n") and the
   * text (the same, or 0 when empty). They are found by the shape of the results log's header. */
  function readOpjuNotes(ctx, u8, from, to) {
    const n = Math.min(to, u8.length);
    const varint = at => { let v = 0, sh = 0, c; do { if (at >= n) return null; c = u8[at++]; v += (c & 0x7F) * Math.pow(2, sh); sh += 7; } while (c & 0x80 && sh < 35); return c & 0x80 ? null : [v, at]; };
    const prec = (at, max) => { if (u8[at] === 0) return { d: u8.subarray(at, at), end: at + 1 }; const vi = varint(at); if (!vi || vi[0] > max || vi[1] + vi[0] >= n || u8[vi[1] + vi[0]] !== 10) return null; return { d: u8.subarray(vi[1], vi[1] + vi[0]), end: vi[1] + vi[0] + 1 }; };
    const note = (at, len) => {
      if (u8[at] !== 0x80) return null;
      const vi = varint(at + 1);
      if (!vi || vi[0] < 4 || vi[0] > 2048 || vi[1] + vi[0] > n) return null;
      const end = vi[1] + vi[0], d = unruns(u8, vi[1], end, 4096);
      if (!d || d.length < 0x40 || (len && d.length !== len)) return null;
      const nm = prec(end, 512);
      if (!nm || nm.d.length < 2 || nm.d[nm.d.length - 1] !== 0) return null;
      const name = decode(nm.d, 0, nm.d.length - 1);
      if (!/^[^\x00-\x1f]{1,255}$/.test(name)) return null;
      const tx = prec(nm.end, 50000000);
      if (!tx) return null;
      return { h: view(d), len: d.length, name, text: tx.d.length ? decode(tx.d, 0, tx.d[tx.d.length - 1] === 0 ? tx.d.length - 1 : tx.d.length) : '', end: tx.end };
    };
    // the results log is in every project: its header's length is that of every note
    let len = 0;
    for (let at = from; at < n - 8 && !len; at++) { if (u8[at] !== 0x80) continue; const r = note(at, 0); if (r && r.name === 'ResultsLog' && !r.h.i32(8) && !r.h.i32(12)) len = r.len; }
    if (!len) return;
    let index = 0;
    for (let at = from; at < n - 8; at++) {
      if (u8[at] !== 0x80) continue;
      const r = note(at, len);
      if (!r) continue;
      const rect = { l: r.h.i32(0), t: r.h.i32(4), r: r.h.i32(8), b: r.h.i32(12) };
      const text = plainText(r.text);
      if (!rect.b || !rect.r) { if (text.trim()) ctx.log = text; }
      else { const st = r.h.u8(0x18); ctx.notes.push({ name: r.name, index: index++, rect, state: st === 0x07 ? 'min' : st === 0x0b ? 'max' : 'normal', hidden: (st & 0x40) !== 0, text, label: '' }); }
      at = r.end - 1;
    }
  }
  /** Rich text (RTF or HTML) of a note as plain text. */
  function plainText(t) {
    const s = String(t || '');
    if (/^\{\\rtf/.test(s)) {
      return s.replace(/\{\\\*[^{}]*\}/g, '').replace(/\\par[d]?\b ?/g, '\n').replace(/\\'([0-9a-f]{2})/gi, (m, x) => String.fromCharCode(parseInt(x, 16)))
        .replace(/\\u(-?\d+)\??/g, (m, x) => String.fromCharCode((+x + 65536) % 65536)).replace(/\\[a-z]+-?\d* ?/gi, '').replace(/[{}]/g, '').replace(/\n{3,}/g, '\n\n').trim();
    }
    if (/^\s*<(!doctype|html)/i.test(s)) return s.replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').trim();
    return s;
  }
  /** After the last dataset comes an .opj-style empty record (00 00 00 00 0a): the windows begin. */
  function opjuEnd(u8, from, to) { for (let q = from; q < to - 4; q++) if (u8[q] === 0 && u8[q + 1] === 0 && u8[q + 2] === 0 && u8[q + 3] === 0 && u8[q + 4] === 10) return true; return false; }

  /** The values of one dataset's payload: { values, end, indexes (text cells are {i} for the string table), partial }. */
  function opjuPayload(u8, dv, p, h) {
    const type = h.u16(0x16), base = type & 0x0FFF, size = h.u8(0x3D);
    const rd = () => { let v = 0, sh = 0, c; do { if (p >= u8.length) throw new Error('the data end early'); c = u8[p++]; v += (c & 0x7F) * Math.pow(2, sh); sh += 7; } while (c & 0x80 && sh < 50); return v; };
    const kind = u8[p++], rows = rd();
    if (rows > 50000000) throw new Error('too many rows');
    const values = [];
    // text columns: every cell as a length and its bytes
    if (size > 8 && !(type & 0x100) && base !== 0x003) {
      for (let r = 0; r < rows; r++) { const n = rd(); if (p + n > u8.length) throw new Error('a text runs past the end'); values.push(decode(u8, p, p + n)); p += n; }
      return { values, end: p };
    }
    const ints = { 0x801: 4, 0x803: 2, 0x821: 1 }[base] || 0, unsigned = h.u8(0x3F) === 8;
    const float = base === 0x003, mixed = u8[p] === 0xFF && u8[p + 1] === 0xFF;
    let indexes = false, partial = false;
    const runs = (n, text) => {
      const target = values.length + n;
      while (values.length < target) {
        const v = rd();
        if (v % 2 === 0) {
          const k = v / 2;
          if (!k || values.length + k > target) throw new Error('a run does not fit');
          let x;
          if (text) x = { i: rd() };
          else if (ints) { x = intAt(dv, p, ints, unsigned); p += ints; }
          else if (float) { x = clean(dv.getFloat32(p, true)); p += 4; }
          else {
            const d = u8[p++];
            if (d >> 4 === 6) x = NaN;   // missing values
            else { const nb = d & 7 || 8; let hi = 0, lo = 0; for (let j = 0; j < nb; j++) { const byte = u8[p + j], at = 8 - nb + j; if (at >= 4) hi += byte * Math.pow(2, 8 * (at - 4)); else lo += byte * Math.pow(2, 8 * at); } p += nb; x = clean(bitsToDouble(hi >>> 0, lo >>> 0)); }
          }
          for (let j = 0; j < k; j++) values.push(x);
        } else {
          const k = (v + 1) / 2;
          if (values.length + k > target) throw new Error('a run does not fit');
          if (text) for (let j = 0; j < k; j++) values.push({ i: rd() });
          else if (ints) for (let j = 0; j < k; j++) { values.push(intAt(dv, p, ints, unsigned)); p += ints; }
          else if (float) for (let j = 0; j < k; j++) { values.push(clean(dv.getFloat32(p, true))); p += 4; }
          else p = fpc(u8, p, k, values);
        }
      }
    };
    if (!mixed) { runs(rows, kind === 4); }
    else {
      while (values.length < rows) {
        if (u8[p] !== 0xFF || u8[p + 1] !== 0xFF) {
          // a few more bytes Origin keeps for empty cells at the end
          if (values.length) { partial = true; while (values.length < rows) values.push(NaN); break; }
          throw new Error('unknown segment');
        }
        p += 2;
        const n = rd(), flag = u8[p++];
        if (!n || values.length + n > rows || flag > 1) throw new Error('unknown segment');
        if (flag === 1) indexes = true;
        runs(n, flag === 1);
      }
    }
    if (p > u8.length) throw new Error('the data end early');
    return { values, end: p, indexes, partial };
  }
  const intAt = (dv, p, n, uns) => (n === 4 ? (uns ? dv.getUint32(p, true) : dv.getInt32(p, true)) : n === 2 ? (uns ? dv.getUint16(p, true) : dv.getInt16(p, true)) : uns ? dv.getUint8(p) : dv.getInt8(p));
  const F64 = new DataView(new ArrayBuffer(8));
  function bitsToDouble(hi, lo) { F64.setUint32(0, lo, true); F64.setUint32(4, hi, true); return F64.getFloat64(0, true); }
  /** FPC: two hash-table predictors (FCM: the value that followed the same context; DFCM: the last value plus the stride
   *  that followed the same stride context), each residual XORed with the chosen prediction. 64-bit values as 32-bit halves. */
  const FPC_BYTES = [0, 1, 2, 3, 5, 6, 7, 8];
  function fpc(u8, p, count, out) {
    const level = u8[p++];
    if (level < 1 || level > 24) throw new Error('unknown compression');
    const size = 1 << level, mask = size - 1;
    const fHi = new Uint32Array(size), fLo = new Uint32Array(size), dHi = new Uint32Array(size), dLo = new Uint32Array(size);
    let h = 0, dh = 0, lastHi = 0, lastLo = 0, k = 0;
    while (k < count) {
      if (p >= u8.length) throw new Error('the data end early');
      const codes = u8[p++];
      for (let half = 0; half < 2 && k < count; half++, k++) {
        const c = half ? codes >> 4 : codes & 15, nb = FPC_BYTES[c & 7];
        let rHi = 0, rLo = 0;
        for (let j = 0; j < nb; j++) { const byte = u8[p + j]; if (j < 4) rLo += byte * Math.pow(2, 8 * j); else rHi += byte * Math.pow(2, 8 * (j - 4)); }
        p += nb;
        let pHi, pLo;
        if (c & 8) { pLo = (dLo[dh] + lastLo) >>> 0; pHi = (dHi[dh] + lastHi + (pLo < lastLo ? 1 : 0)) >>> 0; }
        else { pHi = fHi[h]; pLo = fLo[h]; }
        const vHi = (rHi ^ pHi) >>> 0, vLo = (rLo ^ pLo) >>> 0;
        fHi[h] = vHi; fLo[h] = vLo;
        h = ((h << 6) ^ (vHi >>> 16)) & mask;
        const sLo = (vLo - lastLo) >>> 0, sHi = (vHi - lastHi - (vLo < lastLo ? 1 : 0)) >>> 0;
        dHi[dh] = sHi; dLo[dh] = sLo;
        dh = ((dh << 2) ^ (sHi >>> 8)) & mask;
        lastHi = vHi; lastLo = vLo;
        out.push(clean(bitsToDouble(vHi, vLo)));
      }
    }
    return p;
  }
  /** A text cell: an index into the string table of the dataset's properties. The "_MSER_STRINGS_PSET" property is
   *  LZ4-compressed (after its name: 2 bytes, the compressed size as a varint, a byte, the size once decompressed as 4
   *  bytes, then the LZ4 block); once decompressed it holds the number of bytes and of strings, then the NUL-terminated
   *  strings. Index 0 is an empty cell, index n the string at byte n − 1. */
  function stringAt(props, i) {
    if (!i || !props) return '';
    let tab = props._table;
    if (tab === undefined) {
      tab = null;
      try {
        const at = asciiIndex(props, '_MSER_STRINGS_PSET');
        if (at >= 0) {
          let p = at + 18 + 2, v = 0, sh = 0, c;
          do { c = props[p++]; v += (c & 0x7F) * Math.pow(2, sh); sh += 7; } while (c & 0x80 && sh < 35);
          p++;
          const usize = props[p] | (props[p + 1] << 8) | (props[p + 2] << 16) | (props[p + 3] << 24);
          p += 4;
          if (usize > 0 && usize < 1 << 28) {
            const raw = lz4(props, p, props.length, usize), dv = new DataView(raw.buffer, raw.byteOffset, raw.length);
            for (let q = 0; q + 8 <= raw.length; q++) {
              const S = dv.getUint32(q, true), C = dv.getUint32(q + 4, true);
              if (!S || !C || C > S || q + 8 + S > raw.length || raw[q + 8 + S - 1] !== 0) continue;
              let nul = 0;
              for (let j = q + 8; j < q + 8 + S; j++) if (raw[j] === 0) nul++;
              if (nul === C) { tab = raw.subarray(q + 8, q + 8 + S); break; }
            }
          }
        }
      } catch (e) { tab = null; }
      props._table = tab;
    }
    return tab && i - 1 < tab.length ? decode(tab, i - 1, tab.length) : '';
  }
  /** An LZ4 block (sequences of a token, literals and a back-reference) up to usize bytes. */
  function lz4(src, p, end, usize) {
    const out = new Uint8Array(usize);
    let op = 0;
    while (p < end && op < usize) {
      const token = src[p++];
      let lit = token >> 4;
      if (lit === 15) { let b; do { b = src[p++]; lit += b; } while (b === 255 && p < end); }
      for (let k = 0; k < lit && op < usize && p < end; k++) out[op++] = src[p++];
      if (p + 2 > end || op >= usize) break;
      const off = src[p] | (src[p + 1] << 8);
      p += 2;
      if (!off || off > op) throw new Error('damaged LZ4 data');
      let ml = (token & 15) + 4;
      if ((token & 15) === 15) { let b; do { b = src[p++]; ml += b; } while (b === 255 && p < end); }
      for (let k = 0; k < ml && op < usize; k++, op++) out[op] = out[op - off];
    }
    return out.subarray(0, op);
  }
  function asciiIndex(u8, s) {
    outer: for (let i = 0; i + s.length <= u8.length; i++) { for (let j = 0; j < s.length; j++) if (u8[i + j] !== s.charCodeAt(j)) continue outer; return i; }
    return -1;
  }

  BP.origin = { isOrigin, parse, originText, originFormula, versionOf: releaseName };
})(typeof window !== 'undefined' ? (window.BP = window.BP || {}) : (globalThis.BP = globalThis.BP || {}));
