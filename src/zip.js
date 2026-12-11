/* BluePlot — DEFLATE decoding (RFC 1951), gzip and zlib wrappers, and ZIP archives (read and write), BP.zip.
 * Written from the format descriptions (RFC 1950-1952, PKWARE APPNOTE). Used for Excel (.xlsx) and OpenDocument
 * (.ods) files, which are ZIP archives of XML, and for compressed project files. Writing uses BP.imagex.deflate.
 *   inflate(bytes)           raw DEFLATE stream -> Uint8Array
 *   gunzip(bytes), unzlib(bytes)
 *   gzip(bytes, level)
 *   readZip(bytes)           -> { names: [...], get(name) -> Uint8Array | null, text(name) -> string | null }
 *   writeZip(entries)        entries [{name, data: Uint8Array | string, store?}] -> Uint8Array */
(function (BP) {
  'use strict';

  // ---------------------------------------------------------------- inflate
  const LEN_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
  const LEN_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
  const DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
  const DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
  const CL_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

  /** A Huffman decoding table from code lengths: a lookup of 2^maxBits entries holding (symbol << 4) | length. */
  function table(lengths) {
    let max = 0;
    for (const l of lengths) if (l > max) max = l;
    const t = new Int32Array(1 << Math.max(1, max)).fill(-1);
    const count = new Int32Array(16), next = new Int32Array(16);
    for (const l of lengths) if (l) count[l]++;
    let code = 0;
    for (let b = 1; b <= 15; b++) { code = (code + count[b - 1]) << 1; next[b] = code; }
    for (let s = 0; s < lengths.length; s++) {
      const l = lengths[s];
      if (!l) continue;
      let c = next[l]++, r = 0;
      for (let k = 0; k < l; k++) { r = (r << 1) | (c & 1); c >>= 1; }   // codes are stored bit-reversed
      for (let i = r; i < t.length; i += 1 << l) t[i] = (s << 4) | l;
    }
    return { t, bits: max };
  }
  let FIXED = null;
  function fixedTables() {
    if (FIXED) return FIXED;
    const l = new Array(288);
    for (let i = 0; i < 288; i++) l[i] = i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8;
    return (FIXED = { lit: table(l), dist: table(new Array(30).fill(5)) });
  }

  function inflate(src, sizeHint) {
    let pos = 0, bit = 0, buf = 0;
    let out = new Uint8Array(Math.max(1024, sizeHint || src.length * 4)), op = 0;
    const need = n => {   // bytes past the end read as zeros (a last code may be shorter than the lookahead)
      while (bit < n) {
        if (pos >= src.length + 4) throw new Error('The compressed data ends too early.');
        buf |= (pos < src.length ? src[pos] : 0) << bit; pos++; bit += 8;
      }
    };
    const bits = n => { if (!n) return 0; need(n); const v = buf & ((1 << n) - 1); buf >>>= n; bit -= n; return v; };
    const grow = n => { if (op + n <= out.length) return; let m = out.length * 2; while (m < op + n) m *= 2; const o = new Uint8Array(m); o.set(out.subarray(0, op)); out = o; };
    const sym = h => {
      need(h.bits);
      const e = h.t[buf & ((1 << h.bits) - 1)];
      if (e < 0) throw new Error('Damaged compressed data (bad Huffman code).');
      const l = e & 15; buf >>>= l; bit -= l;
      return e >> 4;
    };
    let final = 0;
    while (!final) {
      final = bits(1);
      const type = bits(2);
      if (type === 0) {
        pos -= bit >> 3; buf = 0; bit = 0;                    // to the byte boundary; whole bytes read ahead go back
        if (pos + 4 > src.length) throw new Error('The compressed data ends too early.');
        const len = src[pos] | (src[pos + 1] << 8); pos += 4;
        if (pos + len > src.length) throw new Error('The compressed data ends too early.');
        grow(len); out.set(src.subarray(pos, pos + len), op); op += len; pos += len;
        continue;
      }
      let lit, dist;
      if (type === 1) ({ lit, dist } = fixedTables());
      else if (type === 2) {
        const hlit = bits(5) + 257, hdist = bits(5) + 1, hclen = bits(4) + 4;
        const cl = new Array(19).fill(0);
        for (let i = 0; i < hclen; i++) cl[CL_ORDER[i]] = bits(3);
        const clt = table(cl), lens = [];
        while (lens.length < hlit + hdist) {
          const s = sym(clt);
          if (s < 16) lens.push(s);
          else if (s === 16) { if (!lens.length) throw new Error('Damaged compressed data.'); const p = lens[lens.length - 1]; for (let r = 3 + bits(2); r > 0; r--) lens.push(p); }
          else if (s === 17) for (let r = 3 + bits(3); r > 0; r--) lens.push(0);
          else for (let r = 11 + bits(7); r > 0; r--) lens.push(0);
        }
        lit = table(lens.slice(0, hlit)); dist = table(lens.slice(hlit, hlit + hdist));
      } else throw new Error('Damaged compressed data (block type 3).');
      for (;;) {
        const s = sym(lit);
        if (s < 256) { grow(1); out[op++] = s; continue; }
        if (s === 256) break;
        const li = s - 257;
        if (li >= 29) throw new Error('Damaged compressed data (length code).');
        const len = LEN_BASE[li] + bits(LEN_EXTRA[li]);
        const di = sym(dist);
        if (di >= 30) throw new Error('Damaged compressed data (distance code).');
        const d = DIST_BASE[di] + bits(DIST_EXTRA[di]);
        if (d > op) throw new Error('Damaged compressed data (distance too far back).');
        grow(len);
        for (let k = 0; k < len; k++, op++) out[op] = out[op - d];
      }
    }
    return out.subarray(0, op);
  }

  const crc32 = b => BP.imagex.crc32(b);
  function gunzip(b) {
    if (b[0] !== 0x1f || b[1] !== 0x8b || b[2] !== 8) throw new Error('Not a gzip file.');
    const flg = b[3];
    let p = 10;
    if (flg & 4) p += 2 + (b[p] | (b[p + 1] << 8));
    if (flg & 8) { while (p < b.length && b[p]) p++; p++; }
    if (flg & 16) { while (p < b.length && b[p]) p++; p++; }
    if (flg & 2) p += 2;
    const isize = b.length >= 4 ? (b[b.length - 4] | (b[b.length - 3] << 8) | (b[b.length - 2] << 16) | (b[b.length - 1] << 24)) >>> 0 : 0;
    return inflate(b.subarray(p), isize || undefined);
  }
  function unzlib(b) { return inflate(b.subarray(2)); }
  function gzip(data, level) {
    const d = BP.imagex.deflate(data, level === undefined ? 6 : level), out = new Uint8Array(d.length + 18);
    out.set([0x1f, 0x8b, 8, 0, 0, 0, 0, 0, 0, 3]);
    out.set(d, 10);
    const c = crc32(data), n = data.length >>> 0, e = d.length + 10;
    out.set([c & 255, (c >>> 8) & 255, (c >>> 16) & 255, c >>> 24, n & 255, (n >>> 8) & 255, (n >>> 16) & 255, n >>> 24], e);
    return out;
  }
  const isGzip = b => b && b.length > 2 && b[0] === 0x1f && b[1] === 0x8b;

  // ---------------------------------------------------------------- ZIP
  const u16 = (b, p) => b[p] | (b[p + 1] << 8);
  const u32 = (b, p) => (b[p] | (b[p + 1] << 8) | (b[p + 2] << 16) | (b[p + 3] << 24)) >>> 0;
  const utf8 = new TextDecoder('utf-8');
  const isZip = b => b && b.length > 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 3 && b[3] === 4;

  function readZip(b) {
    let e = -1;
    for (let p = b.length - 22; p >= Math.max(0, b.length - 65558); p--) if (u32(b, p) === 0x06054b50) { e = p; break; }
    if (e < 0) throw new Error('Not a ZIP archive (or a damaged one): the end record is missing.');
    const count = u16(b, e + 10), cdOffset = u32(b, e + 16);
    if (cdOffset === 0xffffffff) throw new Error('ZIP64 archives are not supported.');
    const entries = new Map();
    let p = cdOffset;
    for (let i = 0; i < count; i++) {
      if (u32(b, p) !== 0x02014b50) throw new Error('Damaged ZIP archive (central directory).');
      const method = u16(b, p + 10), csize = u32(b, p + 20), usize = u32(b, p + 24);
      const nl = u16(b, p + 28), xl = u16(b, p + 30), cl = u16(b, p + 32), lho = u32(b, p + 42);
      const name = utf8.decode(b.subarray(p + 46, p + 46 + nl));
      entries.set(name, { method, csize, usize, lho });
      p += 46 + nl + xl + cl;
    }
    const cache = new Map();
    function get(name) {
      const en = entries.get(name);
      if (!en) return null;
      if (cache.has(name)) return cache.get(name);
      const lh = en.lho;
      if (u32(b, lh) !== 0x04034b50) throw new Error('Damaged ZIP archive (local header of ' + name + ').');
      const start = lh + 30 + u16(b, lh + 26) + u16(b, lh + 28), raw = b.subarray(start, start + en.csize);
      let data;
      if (en.method === 0) data = raw.slice();
      else if (en.method === 8) data = inflate(raw, en.usize);
      else throw new Error('Unsupported compression method ' + en.method + ' in ' + name + '.');
      cache.set(name, data);
      return data;
    }
    return { names: [...entries.keys()], get, text: name => { const d = get(name); return d ? utf8.decode(d) : null; } };
  }

  function writeZip(files) {
    const enc = new TextEncoder(), parts = [], central = [];
    let offset = 0;
    const le16 = v => [v & 255, (v >>> 8) & 255], le32 = v => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
    for (const f of files) {
      const name = enc.encode(f.name), data = typeof f.data === 'string' ? enc.encode(f.data) : f.data;
      const comp = f.store || data.length < 64 ? data : BP.imagex.deflate(data, 6), method = comp === data ? 0 : 8, crc = crc32(data);
      const head = [0x50, 0x4b, 3, 4, ...le16(20), ...le16(0x0800), ...le16(method), ...le16(0), ...le16(0x21), ...le32(crc), ...le32(comp.length), ...le32(data.length), ...le16(name.length), ...le16(0)];
      parts.push(Uint8Array.from(head), name, comp);
      central.push([[0x50, 0x4b, 1, 2, ...le16(20), ...le16(20), ...le16(0x0800), ...le16(method), ...le16(0), ...le16(0x21), ...le32(crc), ...le32(comp.length), ...le32(data.length),
        ...le16(name.length), ...le16(0), ...le16(0), ...le16(0), ...le16(0), ...le32(0), ...le32(offset)], name]);
      offset += head.length + name.length + comp.length;
    }
    let cdSize = 0;
    for (let i = 0; i < central.length; i++) { const h = Uint8Array.from(central[i][0]); parts.push(h, central[i][1]); cdSize += h.length + central[i][1].length; }
    parts.push(Uint8Array.from([0x50, 0x4b, 5, 6, 0, 0, 0, 0, ...le16(files.length), ...le16(files.length), ...le32(cdSize), ...le32(offset), 0, 0]));
    let n = 0;
    for (const p of parts) n += p.length;
    const out = new Uint8Array(n);
    let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  }

  BP.zip = { inflate, gunzip, unzlib, gzip, isGzip, isZip, readZip, writeZip };
})(typeof window !== 'undefined' ? (window.BP = window.BP || {}) : (globalThis.BP = globalThis.BP || {}));
