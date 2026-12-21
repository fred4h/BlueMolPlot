// BlueMolPlot — old Excel workbooks (.xls of Excel 5 to 2003: BIFF5 and BIFF8 in an OLE2 compound file). Numbers,
// texts (shared strings across CONTINUE records), cached results of formulas, booleans and dates (by the cell's number
// format, 1900 and 1904 date systems). Written from Microsoft's [MS-CFB] and [MS-XLS] specifications.
(function (BP) {
  'use strict';

  const CFB_SIG = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
  const isCfb = b => b.length >= 512 && CFB_SIG.every((v, i) => b[i] === v);
  const ENDCHAIN = 0xfffffffe, FREE = 0xffffffff;

  /** The streams of an OLE2 compound file: { name: bytes } (names of every storage level, flattened). */
  function readCfb(b) {
    if (!isCfb(b)) throw new Error('This is not an OLE2 compound file.');
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const u32 = p => dv.getUint32(p, true), u16 = p => dv.getUint16(p, true);
    const shift = u16(0x1e), ss = 1 << shift, mshift = u16(0x20), ms = 1 << mshift;
    if (shift !== 9 && shift !== 12) throw new Error('Damaged compound file (sector size).');
    const nFat = u32(0x2c), dirStart = u32(0x30), cutoff = u32(0x38), miniFatStart = u32(0x3c), nMiniFat = u32(0x40);
    let difat = u32(0x44), nDifat = u32(0x48);
    const sector = n => (n + 1) * ss;
    // the FAT: sector numbers from the header's DIFAT and the DIFAT chain
    const fatSectors = [];
    for (let i = 0; i < 109 && fatSectors.length < nFat; i++) { const s = u32(0x4c + 4 * i); if (s !== FREE) fatSectors.push(s); }
    const per = ss / 4;
    while (difat !== ENDCHAIN && difat !== FREE && nDifat-- > 0 && fatSectors.length < nFat) {
      const p = sector(difat);
      for (let i = 0; i < per - 1 && fatSectors.length < nFat; i++) { const s = u32(p + 4 * i); if (s !== FREE) fatSectors.push(s); }
      difat = u32(p + 4 * (per - 1));
    }
    const fat = new Uint32Array(fatSectors.length * per);
    fatSectors.forEach((s, k) => { const p = sector(s); for (let i = 0; i < per; i++) fat[k * per + i] = p + 4 * i + 4 <= b.length ? u32(p + 4 * i) : FREE; });
    const chain = (start, table) => { const out = []; let s = start; const seen = new Set(); while (s !== ENDCHAIN && s !== FREE && s < table.length && !seen.has(s)) { seen.add(s); out.push(s); s = table[s]; } return out; };
    const readChain = (start, size) => {
      const secs = chain(start, fat), out = new Uint8Array(size === undefined ? secs.length * ss : size);
      let o = 0;
      for (const s of secs) { const p = sector(s), n = Math.min(ss, out.length - o, b.length - p); if (n <= 0) break; out.set(b.subarray(p, p + n), o); o += n; }
      return out;
    };
    const dir = readChain(dirStart);
    const ddv = new DataView(dir.buffer, dir.byteOffset, dir.byteLength);
    const entries = [];
    for (let p = 0; p + 128 <= dir.length; p += 128) {
      const nl = ddv.getUint16(p + 64, true), type = dir[p + 66];
      if (!type) { entries.push(null); continue; }
      let name = ''; for (let i = 0; i < Math.max(0, nl - 2); i += 2) name += String.fromCharCode(ddv.getUint16(p + i, true));
      entries.push({ name, type, start: ddv.getUint32(p + 116, true), size: ddv.getUint32(p + 120, true) });
    }
    const root = entries[0];
    if (!root || root.type !== 5) throw new Error('Damaged compound file (no root entry).');
    const mini = readChain(root.start, root.size);
    const miniFat = new Uint32Array(nMiniFat * per);
    if (nMiniFat) { const mf = readChain(miniFatStart), mdv = new DataView(mf.buffer, mf.byteOffset, mf.byteLength); for (let i = 0; i < miniFat.length && 4 * i + 4 <= mf.length; i++) miniFat[i] = mdv.getUint32(4 * i, true); }
    const streams = {};
    for (const e of entries) {
      if (!e || e.type !== 2) continue;
      let data;
      if (e.size < cutoff) {
        data = new Uint8Array(e.size);
        let o = 0;
        for (const s of chain(e.start, miniFat)) { const p = s * ms, n = Math.min(ms, e.size - o); if (n <= 0) break; data.set(mini.subarray(p, p + n), o); o += n; }
      } else data = readChain(e.start, e.size);
      if (!(e.name in streams)) streams[e.name] = data;
    }
    return streams;
  }

  // ---------------------------------------------------------------- BIFF
  const BUILTIN_DATES = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 45, 46, 47, 50, 51, 52, 53, 54, 55, 56, 57, 58]);
  /** A number format that shows dates or times (d, m, y, h, s outside quotes, brackets and escapes; not [h] alone). */
  function isDateFormat(f) {
    const s = String(f).replace(/"[^"]*"/g, '').replace(/\\./g, '').replace(/\[(?!h\]|hh\]|m\]|mm\]|s\]|ss\])[^\]]*\]/gi, '').replace(/_.|\*./g, '');
    if (/^general$/i.test(s.trim())) return false;
    return /[dmyhs]/i.test(s) && !/^[#0.,%E+\-\s]*$/i.test(s);
  }
  const CODEPAGES = { 1200: 'utf-16le', 1250: 'windows-1250', 1251: 'windows-1251', 1252: 'windows-1252', 1253: 'windows-1253', 1254: 'windows-1254', 1255: 'windows-1255', 1256: 'windows-1256', 1257: 'windows-1257', 1258: 'windows-1258', 874: 'windows-874', 932: 'shift_jis', 936: 'gbk', 949: 'euc-kr', 950: 'big5', 10000: 'macintosh', 437: 'ibm866', 850: 'windows-1252', 65001: 'utf-8', 32768: 'macintosh', 367: 'windows-1252' };

  function parseXls(bytes) {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    let wb;
    if (isCfb(b)) {
      const st = readCfb(b);
      wb = st.Workbook || st.Book || st.WORKBOOK || st.BOOK;
      if (!wb) {
        if (st.EncryptedPackage) throw new Error('This workbook is protected with a password: open it in Excel or LibreOffice and save it without one.');
        throw new Error('This compound file holds no Excel workbook.');
      }
    } else if (b.length >= 4 && [0x09, 0x0209, 0x0409].includes(b[0] | (b[1] << 8))) {
      throw new Error('This is an Excel 2–4 worksheet, older than BlueMolPlot can read: save it as .xlsx (or .xls) in Excel or LibreOffice.');
    } else throw new Error('This is not an Excel workbook.');
    const dv = new DataView(wb.buffer, wb.byteOffset, wb.byteLength);
    const u16 = p => dv.getUint16(p, true), u32 = p => dv.getUint32(p, true);
    let biff = 8, codepage = 1252, date1904 = false;
    const sheets = [], formats = new Map(), xfs = [], sst = [], warnings = [];
    let dec = new TextDecoder('windows-1252');

    // records: [type, start, length], CONTINUE records kept apart
    const recs = [];
    for (let p = 0; p + 4 <= wb.length;) {
      const type = u16(p), len = u16(p + 2);
      if (p + 4 + len > wb.length) break;
      recs.push([type, p + 4, len]);
      p += 4 + len;
    }
    /** A reader over a record and the CONTINUE records after it (texts that cross a CONTINUE start with a new flags
     *  byte). */
    function reader(k) {
      const parts = [[recs[k][1], recs[k][2]]];
      for (let j = k + 1; j < recs.length && recs[j][0] === 0x3c; j++) parts.push([recs[j][1], recs[j][2]]);
      let part = 0, pos = parts[0][0];
      const left = () => parts[part][0] + parts[part][1] - pos;
      const next = () => { if (part + 1 >= parts.length) throw new Error('A text runs past the end of its record.'); part++; pos = parts[part][0]; };
      const r = {
        byte() { if (left() <= 0) next(); return wb[pos++]; },
        u16() { return r.byte() | (r.byte() << 8); },
        u32() { return (r.u16() | (r.u16() << 16)) >>> 0; },
        skip(n) { while (n > 0) { if (left() <= 0) next(); const k2 = Math.min(n, left()); pos += k2; n -= k2; } },
        /** an Unicode string of BIFF8 (cch already read) */
        chars(cch, flags) {
          let s = '', high = flags & 1;
          while (cch > 0) {
            if (left() <= 0) { next(); high = wb[pos++] & 1; }
            const n = Math.min(cch, high ? Math.floor(left() / 2) : left());
            if (n <= 0) { next(); high = wb[pos++] & 1; continue; }
            if (high) { for (let i = 0; i < n; i++) s += String.fromCharCode(dv.getUint16(pos + 2 * i, true)); pos += 2 * n; }
            else { for (let i = 0; i < n; i++) s += String.fromCharCode(wb[pos + i]); pos += n; }
            cch -= n;
          }
          return s;
        },
        /** XLUnicodeRichExtendedString (SST entries) */
        rich() {
          const cch = r.u16(), flags = r.byte();
          const runs = flags & 8 ? r.u16() : 0, ext = flags & 4 ? r.u32() : 0;
          const s = r.chars(cch, flags);
          r.skip(4 * runs + ext);
          return s;
        },
        get pos() { return pos; }
      };
      return r;
    }
    // a string inside one record (BIFF8: cch u16 or u8, flags; BIFF5: cch and bytes in the code page)
    function str(p, lenBytes, end) {
      const cch = lenBytes === 2 ? u16(p) : wb[p];
      p += lenBytes;
      if (biff < 8) return { s: dec.decode(wb.subarray(p, Math.min(p + cch, end))), next: p + cch };
      const flags = wb[p++];
      const runs = flags & 8 ? u16(p) : 0; if (flags & 8) p += 2;
      const ext = flags & 4 ? u32(p) : 0; if (flags & 4) p += 4;
      let s = '';
      if (flags & 1) { for (let i = 0; i < cch && p + 2 * i + 1 < end; i++) s += String.fromCharCode(u16(p + 2 * i)); p += 2 * cch; }
      else { for (let i = 0; i < cch && p + i < end; i++) s += String.fromCharCode(wb[p + i]); p += cch; }
      return { s, next: p + 4 * runs + ext };
    }

    // workbook globals: up to the first EOF
    let k = 0;
    if (!recs.length || (recs[0][0] !== 0x809 && recs[0][0] !== 0x409 && recs[0][0] !== 0x209)) throw new Error('Damaged Excel workbook (no BOF record).');
    { const v = u16(recs[0][1]); biff = v === 0x600 ? 8 : v === 0x500 ? 5 : u16(recs[0][1]) >= 0x600 ? 8 : 5; }
    const bounds = [];
    for (k = 1; k < recs.length; k++) {
      const [type, p, len] = recs[k];
      if (type === 0x0a) break;
      if (type === 0x2f) throw new Error('This workbook is protected with a password: open it in Excel or LibreOffice and save it without one.');
      if (type === 0x42) { codepage = u16(p); if (biff < 8) dec = new TextDecoder(CODEPAGES[codepage] || 'windows-1252'); }
      else if (type === 0x22) date1904 = u16(p) === 1;
      else if (type === 0x41e || type === 0x1e) { const id = u16(p), f = biff >= 8 ? str(p + 2, 2, p + len).s : str(p + 2, 1, p + len).s; formats.set(id, f); }
      else if (type === 0xe0) xfs.push(u16(p + 2));
      else if (type === 0xfc) { const r = reader(k); r.u32(); const n = r.u32(); try { for (let i = 0; i < n; i++) sst.push(r.rich()); } catch (e) { warnings.push('Some shared texts of the workbook could not be read.'); } }
      else if (type === 0x85) {
        const off = u32(p), vis = wb[p + 4], dt = wb[p + 5];
        const name = biff >= 8 ? str(p + 6, 1, p + len).s : str(p + 6, 1, p + len).s;
        bounds.push({ off, name, vis, dt });
      }
    }
    const isDateXf = ix => { const f = xfs[ix]; if (f === undefined) return false; if (BUILTIN_DATES.has(f)) return true; const s = formats.get(f); return s ? isDateFormat(s) : false; };
    const recAt = new Map(); recs.forEach((r, i) => recAt.set(r[1] - 4, i));
    const rk = v => { let x; if (v & 2) x = (v | 0) >> 2; else { const buf = new DataView(new ArrayBuffer(8)); buf.setUint32(4, v & 0xfffffffc, true); x = buf.getFloat64(0, true); } return v & 1 ? x / 100 : x; };
    const toDate = x => (date1904 ? (x + 1462 - 25569) * 86400000 : (x - 25569) * 86400000);
    for (const bs of bounds) {
      if (bs.dt !== 0) continue;   // charts, macro sheets and VBA modules
      const start = recAt.get(bs.off);
      if (start === undefined) { warnings.push('Sheet ' + bs.name + ' could not be found in the workbook.'); continue; }
      const grid = [], dateCols = new Set();
      let maxR = 0, maxC = 0, pendingFormula = null;
      const put = (r, c, v, xf) => {
        if (v === '' || v === null || v === undefined || (typeof v === 'number' && !isFinite(v))) return;
        if (typeof v === 'number' && xf !== undefined && isDateXf(xf)) { v = toDate(v); dateCols.add(c); }
        (grid[r] = grid[r] || [])[c] = v;
        if (r + 1 > maxR) maxR = r + 1;
        if (c + 1 > maxC) maxC = c + 1;
      };
      for (let j = start + 1; j < recs.length; j++) {
        const [type, p, len] = recs[j];
        if (type === 0x0a) break;
        if (type === 0x809 || type === 0x409 || type === 0x209) { while (j < recs.length && recs[j][0] !== 0x0a) j++; continue; }   // an embedded chart
        switch (type) {
          case 0x203: put(u16(p), u16(p + 2), dv.getFloat64(p + 6, true), u16(p + 4)); break;   // NUMBER
          case 0x27e: put(u16(p), u16(p + 2), rk(u32(p + 6)), u16(p + 4)); break;   // RK
          case 0xbd: { const r = u16(p), c0 = u16(p + 2), n = (len - 6) / 6; for (let i = 0; i < n; i++) put(r, c0 + i, rk(u32(p + 4 + 6 * i + 2)), u16(p + 4 + 6 * i)); break; }   // MULRK
          case 0xfd: put(u16(p), u16(p + 2), sst[u32(p + 6)] === undefined ? '' : sst[u32(p + 6)]); break;   // LABELSST
          case 0x204: case 0xd6: put(u16(p), u16(p + 2), str(p + 6, 2, p + len).s); break;   // LABEL, RSTRING
          case 0x205: { const v = wb[p + 6], err = wb[p + 7]; if (!err) put(u16(p), u16(p + 2), v ? 1 : 0); break; }   // BOOLERR
          case 0x06: {   // FORMULA: the cached result
            const r = u16(p), c = u16(p + 2), xf = u16(p + 4);
            if (u16(p + 12) === 0xffff) {
              const kind = wb[p + 6];
              if (kind === 0) pendingFormula = [r, c];
              else if (kind === 1) put(r, c, wb[p + 8] ? 1 : 0);
            } else put(r, c, dv.getFloat64(p + 6, true), xf);
            break;
          }
          case 0x207: if (pendingFormula) { const rr = reader(j), cch = rr.u16(); put(pendingFormula[0], pendingFormula[1], biff >= 8 ? rr.chars(cch, rr.byte()) : dec.decode(wb.subarray(p + 2, p + 2 + cch))); pendingFormula = null; } break;   // STRING
          default: break;
        }
        if (type !== 0x06 && type !== 0x207 && type !== 0x3c && type !== 0x4bc && type !== 0x221) pendingFormula = null;
      }
      if (maxR * maxC > 3e7) { warnings.push('Sheet ' + bs.name + ' is too large to open.'); continue; }
      if (!grid.length) continue;
      for (let r = 0; r < maxR; r++) grid[r] = grid[r] || [];
      const cols = BP.io.gridToColumns(grid);
      for (const c of dateCols) if (cols[c] && cols[c].type === 'num') cols[c].type = 'date';
      sheets.push({ name: bs.name || 'Sheet' + (sheets.length + 1), columns: cols });
    }
    if (!sheets.length) throw new Error('The workbook has no sheet with data.' + (warnings.length ? ' ' + warnings.join(' ') : ''));
    return { sheets, warnings, info: 'Excel ' + (biff >= 8 ? '97–2003' : '5.0/95') + ' workbook' };
  }

  BP.xls = { readCfb, parseXls, isCfb, isDateFormat };
  if (BP.io) BP.io.register({ id: 'xls', name: 'Excel 97–2003 workbook (.xls)', extensions: ['xls', 'xlt'], binary: true,
    sniff: (head, name, bytes) => (bytes && isCfb(bytes) ? (/\.xl[st]$/i.test(name) ? 0.95 : 0.6) : 0), parse: input => parseXls(input.bytes) });
})(typeof window !== 'undefined' ? (window.BP = window.BP || {}) : (globalThis.BP = globalThis.BP || {}));
