// BlueMolPlot — HDF5 reader. Reads the groups, datasets and attributes of HDF5 files written by HDF5 1.6 to 1.14
// (h5py, MATLAB 7.3, netCDF-4 and most instruments): old and new superblocks, object headers v1 and v2, groups with
// symbol tables, compact or dense links (fractal heaps, v2 B-trees), contiguous, compact and chunked data (v1 B-trees,
// single chunks, implicit, fixed arrays, v2 B-trees), deflate, shuffle, Fletcher-32 and LZF, numbers, strings
// (fixed and variable length), compounds, enums, arrays and references. Written from the HDF5 file format
// specification (version 3).
(function (BP) {
  'use strict';

  const SIG = [0x89, 0x48, 0x44, 0x46, 0x0d, 0x0a, 0x1a, 0x0a];
  /** Where the superblock is: at 0, 512, 1024, 2048… (after a user block), or -1. */
  function superblockAt(b) {
    for (let off = 0; off + 8 <= b.length; off = off ? off * 2 : 512) if (SIG.every((v, i) => b[off + i] === v)) return off;
    return -1;
  }
  const isHdf5 = b => superblockAt(b) >= 0;
  const log2 = n => Math.floor(Math.log2(n) + 1e-12);
  const encSize = n => Math.floor(log2(Math.max(1, n)) / 8) + 1;   // bytes to hold a number up to n
  const TD = new TextDecoder('utf-8');
  const text = (b, s, e) => TD.decode(b.subarray(s, e));

  /** half-precision float */
  function half(h) {
    const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, m = h & 1023;
    if (e === 0) return s * m * Math.pow(2, -24);
    if (e === 31) return m ? NaN : s * Infinity;
    return s * (1 + m / 1024) * Math.pow(2, e - 15);
  }

  /** LZF (h5py's compression filter 32000). */
  function unlzf(inp, outLen) {
    const out = new Uint8Array(outLen);
    let i = 0, o = 0;
    while (i < inp.length) {
      let ctrl = inp[i++];
      if (ctrl < 32) {
        ctrl++;
        if (o + ctrl > outLen) throw new Error('Damaged LZF data.');
        out.set(inp.subarray(i, i + ctrl), o); i += ctrl; o += ctrl;
      } else {
        let len = ctrl >> 5, ref = o - ((ctrl & 0x1f) << 8) - 1;
        if (len === 7) len += inp[i++];
        ref -= inp[i++]; len += 2;
        if (ref < 0 || o + len > outLen) throw new Error('Damaged LZF data.');
        while (len--) out[o++] = out[ref++];
      }
    }
    return o === outLen ? out : out.subarray(0, o);
  }

  function open(bytes) {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const sb = superblockAt(b);
    if (sb < 0) throw new Error('This is not an HDF5 file.');
    let O = 8, L = 8, base = 0, rootAddr = -1, rootStab = null;
    const UNDEF = -1;

    // ------------------------------------------------------------ a cursor over the file
    function cur(pos) {
      const c = {
        pos,
        u8() { if (c.pos >= b.length) throw new Error('The HDF5 file ends too early.'); return b[c.pos++]; },
        u16() { const v = dv.getUint16(c.pos, true); c.pos += 2; return v; },
        u32() { const v = dv.getUint32(c.pos, true); c.pos += 4; return v; },
        uN(n) { let v = 0, m = 1; for (let i = 0; i < n; i++) { v += b[c.pos + i] * m; m *= 256; } c.pos += n; return v; },
        undefN(n) { for (let i = 0; i < n; i++) if (b[c.pos + i] !== 0xff) return false; return true; },
        addr() { if (c.undefN(O)) { c.pos += O; return UNDEF; } return c.uN(O) + base; },
        len() { return c.uN(L); },
        skip(n) { c.pos += n; return c; },
        sig(s) { const t = String.fromCharCode(b[c.pos], b[c.pos + 1], b[c.pos + 2], b[c.pos + 3]); if (t !== s) throw new Error('Damaged HDF5 file (' + s + ' expected at ' + c.pos + ').'); c.pos += 4; },
        cstr() { let e = c.pos; while (e < b.length && b[e]) e++; const s = text(b, c.pos, e); c.pos = e + 1; return s; },
        cstr8() { const s0 = c.pos; const s = c.cstr(); c.pos = s0 + Math.ceil((c.pos - s0) / 8) * 8; return s; }
      };
      return c;
    }

    // ------------------------------------------------------------ superblock
    {
      const c = cur(sb + 8), ver = c.u8();
      if (ver <= 1) {
        c.skip(4); O = c.u8(); L = c.u8(); c.skip(1); c.skip(4); c.skip(4);
        if (ver === 1) c.skip(4);
        base = c.uN(O); c.skip(O * 3);   // base address; free space, end of file, driver block
        c.skip(O); rootAddr = c.addr(); const cache = c.u32(); c.skip(4);
        if (cache === 1) rootStab = { btree: c.addr(), heap: c.addr() };
      } else if (ver <= 3) {
        O = c.u8(); L = c.u8(); c.skip(1);
        base = c.uN(O); c.skip(O * 2); rootAddr = c.addr();
      } else throw new Error('HDF5 superblock version ' + ver + ' is not supported.');
      if (![2, 4, 8].includes(O) || ![2, 4, 8].includes(L)) throw new Error('Damaged HDF5 superblock.');
    }

    // ------------------------------------------------------------ object headers
    const headers = new Map();
    function header(addr) {
      if (headers.has(addr)) return headers.get(addr);
      if (addr < 0 || addr >= b.length) throw new Error('Damaged HDF5 file (an object lies outside the file).');
      const msgs = [], blocks = [];
      let v2 = false, crOrder = false;
      if (b[addr] === 0x4f && b[addr + 1] === 0x48 && b[addr + 2] === 0x44 && b[addr + 3] === 0x52) {   // OHDR
        v2 = true;
        const c = cur(addr + 4); c.u8(); const flags = c.u8();
        if (flags & 0x20) c.skip(16);
        if (flags & 0x10) c.skip(4);
        crOrder = !!(flags & 0x04);
        const size = c.uN(1 << (flags & 3));
        blocks.push([c.pos, c.pos + size]);
      } else {
        const c = cur(addr); const ver = c.u8();
        if (ver !== 1) throw new Error('Damaged HDF5 file (object header version ' + ver + ').');
        c.skip(1); c.u16(); c.u32(); const size = c.u32();
        blocks.push([addr + 16, addr + 16 + size]);
      }
      for (let k = 0; k < blocks.length && k < 10000; k++) {
        const [s, e] = blocks[k];
        const c = cur(s);
        if (v2 && k > 0) { c.sig('OCHK'); }
        const end = e;
        while (c.pos < end) {
          let type, size, flags;
          if (v2) {
            if (end - c.pos < 4 + (crOrder ? 2 : 0)) break;
            type = c.u8(); size = c.u16(); flags = c.u8(); if (crOrder) c.skip(2);
          } else {
            if (end - c.pos < 8) break;
            type = c.u16(); size = c.u16(); flags = c.u8(); c.skip(3);
          }
          const pos = c.pos;
          c.pos += size;
          if (type === 0x10) { const cc = cur(pos), a = cc.addr(), l = cc.len(); blocks.push([a, a + l - (v2 ? 4 : 0)]); continue; }
          if (type) msgs.push({ type, pos, size, flags });
        }
      }
      const h = { addr, msgs, v2 };
      headers.set(addr, h);
      return h;
    }
    const msg = (h, t) => h.msgs.find(m => m.type === t);
    const msgsOf = (h, t) => h.msgs.filter(m => m.type === t);

    // ------------------------------------------------------------ datatypes and dataspaces
    function parseType(c) {
      const cv = c.u8(), cls = cv & 15, ver = cv >> 4, b0 = c.u8(), b1 = c.u8(); c.u8();
      const size = c.u32(), t = { cls, size };
      if (cls === 0 || cls === 4) { t.be = !!(b0 & 1); t.signed = !!(b0 & 8); t.bitOff = c.u16(); t.prec = c.u16(); }
      else if (cls === 1) { t.be = !!(b0 & 1); c.skip(12); }
      else if (cls === 2) { t.be = !!(b0 & 1); c.skip(2); }
      else if (cls === 3) { t.pad = b0 & 15; t.cset = b0 >> 4; }
      else if (cls === 5) { c.skip(b0); }
      else if (cls === 6) {
        const n = b0 | (b1 << 8);
        t.members = [];
        for (let i = 0; i < n; i++) {
          const name = ver < 3 ? c.cstr8() : c.cstr();
          const offset = ver === 3 ? c.uN(encSize(size)) : c.u32();
          let dims = null;
          if (ver === 1) { const dn = c.u8(); c.skip(3); c.skip(4); c.skip(4); dims = [c.u32(), c.u32(), c.u32(), c.u32()].slice(0, dn); }
          let mt = parseType(c);
          if (dims && dims.length) mt = { cls: 10, size: mt.size * dims.reduce((a, x) => a * x, 1), dims, base: mt };
          t.members.push({ name, offset, type: mt });
        }
      } else if (cls === 7) { t.refType = b0 & 15; }
      else if (cls === 8) {
        const n = b0 | (b1 << 8);
        t.base = parseType(c);
        t.names = []; for (let i = 0; i < n; i++) t.names.push(ver < 3 ? c.cstr8() : c.cstr());
        t.values = []; for (let i = 0; i < n; i++) { t.values.push(decode(t.base, b, c.pos, 1)[0]); c.skip(t.base.size); }
      } else if (cls === 9) { t.vtype = b0 & 15; t.cset = b1 & 15; t.base = parseType(c); }
      else if (cls === 10) {
        const dn = c.u8(); if (ver < 3) c.skip(3);
        t.dims = []; for (let i = 0; i < dn; i++) t.dims.push(c.u32());
        if (ver < 3) c.skip(4 * dn);
        t.base = parseType(c);
      } else throw new Error('HDF5 datatype class ' + cls + ' is not supported.');
      return t;
    }
    function typeOf(h) {
      const m = msg(h, 3);
      if (!m) return null;
      if (m.flags & 2) return sharedType(m.pos);
      return parseType(cur(m.pos));
    }
    function sharedType(pos) {
      const c = cur(pos), ver = c.u8(), kind = c.u8();
      if (ver === 1) c.skip(6);
      if (ver === 3 && kind !== 2) throw new Error('Shared HDF5 datatypes kept in a shared-message heap are not supported.');
      const a = c.addr(), th = header(a), m = msg(th, 3);
      if (!m) throw new Error('Damaged HDF5 file (a shared datatype is missing).');
      return m.flags & 2 ? sharedType(m.pos) : parseType(cur(m.pos));
    }
    function parseSpace(c) {
      const ver = c.u8(), rank = c.u8(), flags = c.u8();
      let type = 1;
      if (ver === 1) c.skip(5); else type = c.u8();
      const dims = []; for (let i = 0; i < rank; i++) dims.push(c.len());
      if (flags & 1) c.skip(L * rank);
      return { dims, null: type === 2 || (ver === 1 && false) };
    }

    // ------------------------------------------------------------ global heap (variable-length data)
    const gheaps = new Map();
    function gheap(addr, index) {
      let col = gheaps.get(addr);
      if (!col) {
        col = new Map();
        const c = cur(addr); c.sig('GCOL'); c.skip(4); const size = c.len(), end = addr + size;
        while (c.pos + 8 + L <= end) {
          const idx = c.u16(); c.skip(6); const sz = c.len();
          if (!idx) break;
          col.set(idx, [c.pos, sz]);
          c.pos += Math.ceil(sz / 8) * 8;
        }
        gheaps.set(addr, col);
      }
      return col.get(index);
    }

    // ------------------------------------------------------------ decoding elements
    /** n elements of type t at buf[off…]: a Float64Array for numbers, else an array (strings, objects for compounds:
     *  { name: values }). */
    function decode(t, buf, off, n) {
      const d = buf === b ? dv : new DataView(buf.buffer, buf.byteOffset, buf.byteLength), sz = t.size;
      if (t.cls === 0 || t.cls === 4) {
        const out = new Float64Array(n), le = !t.be;
        for (let i = 0, p = off; i < n; i++, p += sz) {
          let v;
          if (sz === 1) v = t.signed ? d.getInt8(p) : d.getUint8(p);
          else if (sz === 2) v = t.signed ? d.getInt16(p, le) : d.getUint16(p, le);
          else if (sz === 4) v = t.signed ? d.getInt32(p, le) : d.getUint32(p, le);
          else if (sz === 8) v = Number(t.signed ? d.getBigInt64(p, le) : d.getBigUint64(p, le));
          else { v = 0; let m = 1; for (let k = 0; k < sz; k++) { v += buf[p + (le ? k : sz - 1 - k)] * m; m *= 256; } if (t.signed && v >= Math.pow(2, 8 * sz - 1)) v -= Math.pow(2, 8 * sz); }
          out[i] = v;
        }
        return out;
      }
      if (t.cls === 1) {
        const out = new Float64Array(n), le = !t.be;
        if (sz === 8) for (let i = 0, p = off; i < n; i++, p += 8) out[i] = d.getFloat64(p, le);
        else if (sz === 4) for (let i = 0, p = off; i < n; i++, p += 4) out[i] = d.getFloat32(p, le);
        else if (sz === 2) for (let i = 0, p = off; i < n; i++, p += 2) out[i] = half(d.getUint16(p, le));
        else throw new Error('HDF5 floating-point numbers of ' + sz + ' bytes are not supported.');
        return out;
      }
      if (t.cls === 3) {
        const out = new Array(n), dec = t.cset === 1 ? TD : new TextDecoder('windows-1252');
        for (let i = 0, p = off; i < n; i++, p += sz) {
          let e = p + sz;
          if (t.pad !== 2) { let z = p; while (z < e && buf[z]) z++; e = z; }
          let s = dec.decode(buf.subarray(p, e));
          if (t.pad === 2) s = s.replace(/ +$/, '');
          out[i] = s;
        }
        return out;
      }
      if (t.cls === 6) {
        const out = {}, order = [];
        const members = (ct, o, prefix) => {
          for (const m of ct.members) {
            if (m.type.cls === 6) members(m.type, o + m.offset, prefix + m.name + '.');
            else { out[prefix + m.name] = decodeStrided(m.type, buf, o + m.offset, n, sz); order.push(prefix + m.name); }
          }
        };
        members(t, off, '');
        return { compound: true, fields: out, members: order };
      }
      if (t.cls === 8) {
        const raw = decode(t.base, buf, off, n), names = t.names.map(s => s.toUpperCase());
        if (names.length === 2 && names.includes('FALSE') && names.includes('TRUE')) return raw;
        const map = new Map(t.values.map((v, i) => [v, t.names[i]]));
        return Array.from(raw, v => (map.has(v) ? map.get(v) : v));
      }
      if (t.cls === 7) {
        const out = new Array(n);
        for (let i = 0, p = off; i < n; i++, p += sz) {
          let all = true; for (let k = 0; k < O; k++) if (buf[p + k] !== 0xff) { all = false; break; }
          let v = 0, m = 1; for (let k = 0; k < O; k++) { v += buf[p + k] * m; m *= 256; }
          out[i] = all || v === 0 ? null : v + base;
        }
        return out;
      }
      if (t.cls === 9) {
        const out = new Array(n);
        for (let i = 0, p = off; i < n; i++, p += sz) {
          const cnt = d.getUint32(p, true);
          // the heap ID follows the length: collection address and object index (read from buf)
          let a = 0, m = 1, all = true; for (let k = 0; k < O; k++) { if (buf[p + 4 + k] !== 0xff) all = false; a += buf[p + 4 + k] * m; m *= 256; }
          const idx = d.getUint32(p + 4 + O, true);
          if (all || (!a && !idx)) { out[i] = t.vtype === 1 ? '' : []; continue; }
          const obj = gheap(a + base, idx);
          if (!obj) { out[i] = t.vtype === 1 ? '' : []; continue; }
          if (t.vtype === 1) { let e = obj[0] + Math.min(obj[1], cnt * (t.base.size || 1)); if (t.pad !== 2) { let z = obj[0]; while (z < e && b[z]) z++; e = z; } out[i] = (t.cset === 1 ? TD : new TextDecoder('windows-1252')).decode(b.subarray(obj[0], e)); }
          else { const v = decode(t.base, b, obj[0], cnt); out[i] = v instanceof Float64Array ? Array.from(v) : v; }
        }
        return out;
      }
      if (t.cls === 10) {
        const k = t.dims.reduce((a, x) => a * x, 1), v = decode(t.base, buf, off, n * k);
        return v;
      }
      if (t.cls === 2) { const out = new Float64Array(n); for (let i = 0, p = off; i < n; i++, p += sz) out[i] = sz === 8 ? Number(d.getBigInt64(p, !t.be)) : d.getInt32(p, !t.be); return out; }
      return new Array(n).fill(null);   // opaque
    }
    /** n values of type t spaced `stride` bytes apart (a member of a compound). */
    function decodeStrided(t, buf, off, n, stride) {
      if (stride === t.size) return decode(t, buf, off, n);
      const sz = t.size, tmp = new Uint8Array(n * sz);
      for (let i = 0; i < n; i++) tmp.set(buf.subarray(off + i * stride, off + i * stride + sz), i * sz);
      if (t.cls !== 10) return decode(t, tmp, 0, n);
      // an array member: one array of values per element
      const k = t.dims.reduce((a, x) => a * x, 1), v = decode(t.base, tmp, 0, n * k), out = new Array(n);
      for (let i = 0; i < n; i++) out[i] = Array.from(v.slice(i * k, (i + 1) * k));
      return out;
    }

    // ------------------------------------------------------------ v1 B-trees
    function btree1(addr, cb, ndims) {
      const seen = new Set(), walk = a => {
        if (a < 0 || seen.has(a)) return;
        seen.add(a);
        const c = cur(a); c.sig('TREE');
        const type = c.u8(), level = c.u8(), n = c.u16(); c.addr(); c.addr();
        for (let i = 0; i < n; i++) {
          let key = null;
          if (type === 0) c.len();
          else { const size = c.u32(), mask = c.u32(), offs = []; for (let k = 0; k < ndims; k++) offs.push(c.uN(8)); key = { size, mask, offs }; }
          const child = c.addr();
          if (level > 0) walk(child); else cb(child, key);
        }
      };
      walk(addr);
    }
    // ------------------------------------------------------------ v2 B-trees
    function btree2(addr, cb) {
      const c = cur(addr); c.sig('BTHD'); c.u8(); c.u8();
      const nodeSize = c.u32(), recSize = c.u16(), depth = c.u16(); c.skip(2);
      const root = c.addr(), rootN = c.u16();
      if (root < 0) return;
      const info = [{ max: Math.floor((nodeSize - 10) / recSize), cum: 0, cumSize: 0 }];
      info[0].cum = info[0].max;
      const maxNrecSize = encSize(info[0].max);
      for (let u = 1; u <= depth; u++) {
        const ptr = O + maxNrecSize + (u > 1 ? info[u - 1].cumSize : 0);
        const max = Math.floor((nodeSize - 10 - ptr) / (recSize + ptr));
        const cum = (max + 1) * info[u - 1].cum + max;
        info.push({ max, cum, cumSize: encSize(cum) });
      }
      const walk = (a, n, d) => {
        const cc = cur(a); cc.sig(d ? 'BTIN' : 'BTLF'); cc.skip(2);
        for (let i = 0; i < n; i++) { cb(cc.pos); cc.skip(recSize); }
        if (!d) return;
        const kids = [];
        for (let i = 0; i <= n; i++) { const ca = cc.addr(), cn = cc.uN(maxNrecSize); if (d > 1) cc.skip(info[d - 1].cumSize); kids.push([ca, cn]); }
        for (const [ca, cn] of kids) walk(ca, cn, d - 1);
      };
      walk(root, rootN, depth);
    }
    // ------------------------------------------------------------ fractal heaps
    const fheaps = new Map();
    function fheap(addr) {
      if (fheaps.has(addr)) return fheaps.get(addr);
      const c = cur(addr); c.sig('FRHP'); c.u8();
      const idLen = c.u16(), filterLen = c.u16(); c.u8();
      const maxMan = c.u32(); c.len(); c.addr(); c.len(); c.addr(); c.len(); c.len(); c.len(); c.len(); c.len(); c.len(); c.len(); c.len();
      const width = c.u16(), start = c.len(), maxDirect = c.len(), maxHeapBits = c.u16(); c.u16();
      const rootAddr = c.addr(), rows = c.u16();
      if (filterLen) throw new Error('Filtered HDF5 fractal heaps are not supported.');
      const offSize = Math.ceil(maxHeapBits / 8), lenSize = Math.min(encSize(maxDirect), encSize(maxMan));
      const blocks = [];   // [blockOffset, address, size]
      const rowSize = r => (r < 2 ? start : start * Math.pow(2, r - 1));
      const maxDirectRows = log2(maxDirect) - log2(start) + 2;
      const direct = (a, size) => { const cc = cur(a); cc.sig('FHDB'); cc.u8(); cc.addr(); blocks.push([cc.uN(offSize), a, size]); };
      const indirect = (a, nrows) => {
        const cc = cur(a); cc.sig('FHIB'); cc.u8(); cc.addr(); cc.uN(offSize);
        for (let r = 0; r < nrows; r++) for (let k = 0; k < width; k++) {
          const ca = cc.addr();
          if (r < maxDirectRows) { if (ca >= 0) direct(ca, rowSize(r)); }
          else if (ca >= 0) indirect(ca, log2(rowSize(r)) - log2(start * width) + 1);
        }
      };
      if (rootAddr >= 0) { if (rows === 0) direct(rootAddr, start); else indirect(rootAddr, rows); }
      const h = { idLen, offSize, lenSize, blocks,
        /** position and length of the object of the heap ID at `pos` */
        object(pos) {
          const f = b[pos], kind = (f >> 4) & 3;
          if (kind === 2) return [pos + 1, (f & 15) + 1];
          if (kind !== 0) throw new Error('Huge objects of HDF5 fractal heaps are not supported.');
          const cc = cur(pos + 1), off = cc.uN(offSize), len = cc.uN(lenSize);
          for (const [bo, a, size] of blocks) if (off >= bo && off < bo + size) return [a + off - bo, len];
          throw new Error('Damaged HDF5 file (an object of a fractal heap is missing).');
        } };
      fheaps.set(addr, h);
      return h;
    }

    // ------------------------------------------------------------ groups
    function parseLink(c) {
      c.u8(); const flags = c.u8();
      const type = flags & 8 ? c.u8() : 0;
      const co = flags & 4 ? c.uN(8) : undefined;
      if (flags & 0x10) c.u8();
      const nl = c.uN(1 << (flags & 3)), name = text(b, c.pos, c.pos + nl); c.skip(nl);
      if (type === 0) return { name, addr: c.addr(), co };
      if (type === 1) { const n = c.u16(); return { name, soft: text(b, c.pos, c.pos + n) }; }
      return { name, external: true };
    }
    function localHeap(addr) {
      const c = cur(addr); c.sig('HEAP'); c.skip(4); c.len(); c.len(); return c.addr();
    }
    /** The links of a group: [{ name, addr }] (soft and external links are left out). */
    function links(h, stab) {
      const out = [];
      const st = stab || (msg(h, 0x11) && (() => { const c = cur(msg(h, 0x11).pos); return { btree: c.addr(), heap: c.addr() }; })());
      if (st) {
        const data = localHeap(st.heap);
        btree1(st.btree, snod => {
          const c = cur(snod); c.sig('SNOD'); c.skip(2); const n = c.u16();
          for (let i = 0; i < n; i++) {
            const nameOff = c.len(), a = c.addr(); c.skip(8 + 16);
            out.push({ name: cur(data + nameOff).cstr(), addr: a });
          }
        }, 0);
        return out;
      }
      for (const m of msgsOf(h, 6)) { const l = parseLink(cur(m.pos)); if (l.addr !== undefined) out.push(l); }
      const li = msg(h, 2);
      if (li) {
        const c = cur(li.pos); c.u8(); const flags = c.u8(); if (flags & 1) c.skip(8);
        const heapA = c.addr(), nameBt = c.addr();
        if (heapA >= 0 && nameBt >= 0) {
          const hp = fheap(heapA);
          btree2(nameBt, rec => { const [p] = hp.object(rec + 4); const l = parseLink(cur(p)); if (l.addr !== undefined) out.push(l); });
        }
      }
      // in the order they were made when the file kept it (netCDF-4 variables), else by name (as h5py lists them)
      if (out.length && out.every(l => l.co !== undefined)) out.sort((p, q) => p.co - q.co);
      else out.sort((p, q) => (p.name < q.name ? -1 : p.name > q.name ? 1 : 0));
      return out;
    }

    // ------------------------------------------------------------ attributes
    function parseAttr(pos) {
      const c = cur(pos), ver = c.u8(), flags = ver === 1 ? (c.u8(), 0) : c.u8();
      const nameSize = c.u16(), dtSize = c.u16(), dsSize = c.u16();
      if (ver === 3) c.u8();
      const pad = n => (ver === 1 ? Math.ceil(n / 8) * 8 : n);
      let p = c.pos;
      const name = text(b, p, p + Math.max(0, nameSize - 1)).replace(/\0+$/, ''); p += pad(nameSize);
      const t = flags & 1 ? sharedType(p) : parseType(cur(p)); p += pad(dtSize);
      const sp = flags & 2 ? { dims: [] } : parseSpace(cur(p)); p += pad(dsSize);
      const n = sp.null ? 0 : sp.dims.reduce((a, x) => a * x, 1);
      let value;
      try { value = n ? decode(t, b, p, n) : []; } catch (e) { value = null; }
      return { name, type: t, dims: sp.dims, value };
    }
    /** Attributes of an object: { name: value } — a single number or text as itself, else an array. */
    function attrs(h) {
      const out = {}, put = a => {
        let v = a.value;
        if (v && v.compound) { out[a.name] = v; return; }
        if (v instanceof Float64Array) v = Array.from(v);
        out[a.name] = Array.isArray(v) && v.length === 1 && a.dims.length <= 1 ? v[0] : v;
      };
      for (const m of msgsOf(h, 0x0c)) { try { put(parseAttr(m.pos)); } catch (e) { /* an attribute that cannot be read is left out */ } }
      const ai = msg(h, 0x15);
      if (ai) {
        try {
          const c = cur(ai.pos); c.u8(); const flags = c.u8(); if (flags & 1) c.skip(2);
          const heapA = c.addr(), nameBt = c.addr();
          if (heapA >= 0 && nameBt >= 0) { const hp = fheap(heapA); btree2(nameBt, rec => { const [p] = hp.object(rec); try { put(parseAttr(p)); } catch (e) { /* left out */ } }); }
        } catch (e) { /* dense attributes that cannot be read are left out */ }
      }
      return out;
    }

    // ------------------------------------------------------------ datasets
    function layoutOf(h) {
      const m = msg(h, 8);
      if (!m) return null;
      const c = cur(m.pos), ver = c.u8();
      if (ver < 3) {
        const nd = c.u8(), cls = c.u8(); c.skip(5);
        const addr = cls !== 0 ? c.addr() : UNDEF, dims = []; for (let i = 0; i < nd; i++) dims.push(c.u32());
        if (cls === 2) return { cls, btree: addr, chunk: dims.slice(0, nd - 1), elem: c.u32(), index: 0 };
        if (cls === 0) { const n = c.u32(); return { cls, pos: c.pos, size: n }; }
        return { cls, addr };
      }
      const cls = c.u8();
      if (cls === 0) { const n = c.u16(); return { cls, pos: c.pos, size: n }; }
      if (cls === 1) return { cls, addr: c.addr(), size: c.len() };
      if (cls === 2) {
        if (ver === 3) { const nd = c.u8(), a = c.addr(), dims = []; for (let i = 0; i < nd; i++) dims.push(c.u32()); return { cls, btree: a, chunk: dims.slice(0, nd - 1), elem: dims[nd - 1], index: 0 }; }
        const flags = c.u8(), nd = c.u8(), es = c.u8(), dims = []; for (let i = 0; i < nd; i++) dims.push(c.uN(es));
        const index = c.u8(), lay = { cls, chunk: dims.slice(0, nd - 1), elem: dims[nd - 1], index, flags };
        if (index === 1 && flags & 2) { lay.fsize = c.len(); lay.fmask = c.u32(); }
        else if (index === 3) c.skip(1);
        else if (index === 4) c.skip(5);
        else if (index === 5) c.skip(6);
        lay.addr = c.addr();
        return lay;
      }
      if (cls === 3) throw new Error('Virtual HDF5 datasets are not supported.');
      throw new Error('HDF5 data layout ' + cls + ' is not supported.');
    }
    function filtersOf(h) {
      const m = msg(h, 0x0b);
      if (!m) return [];
      const c = cur(m.pos), ver = c.u8(), n = c.u8(), out = [];
      if (ver === 1) c.skip(6);
      for (let i = 0; i < n; i++) {
        const id = c.u16(), nl = ver === 1 || id >= 256 ? c.u16() : 0, flags = c.u16(), nv = c.u16();
        let name = '';
        if (nl) { name = text(b, c.pos, c.pos + nl).replace(/\0+$/, ''); c.skip(ver === 1 ? Math.ceil(nl / 8) * 8 : nl); }
        const vals = []; for (let k = 0; k < nv; k++) vals.push(c.u32());
        if (ver === 1 && nv % 2) c.skip(4);
        out.push({ id, name, flags, vals });
      }
      return out;
    }
    function fillOf(h, size) {
      const m = msg(h, 5);
      if (!m) return null;
      const c = cur(m.pos), ver = c.u8();
      if (ver < 3) { c.skip(2); const def = c.u8(); if (ver === 1 || def) { const n = c.u32(); if (n === size) return b.subarray(c.pos, c.pos + n); } return null; }
      const flags = c.u8();
      if (flags & 0x20) { const n = c.u32(); if (n === size) return b.subarray(c.pos, c.pos + n); }
      return null;
    }
    function unfilter(raw, filters, mask, outLen, elem) {
      let d = raw;
      for (let i = filters.length - 1; i >= 0; i--) {
        if (mask & (1 << i)) continue;
        const f = filters[i];
        if (f.id === 1) { try { d = BP.zip.unzlib(d); } catch (e) { d = BP.zip.inflate(d.subarray(2), outLen); } }
        else if (f.id === 2) {
          const es = f.vals[0] || elem, n = Math.floor(d.length / es), o = new Uint8Array(d.length);
          for (let k = 0; k < es; k++) for (let j = 0; j < n; j++) o[j * es + k] = d[k * n + j];
          o.set(d.subarray(n * es), n * es);
          d = o;
        } else if (f.id === 3) d = d.subarray(0, d.length - 4);
        else if (f.id === 32000) d = unlzf(d, f.vals.length >= 3 && f.vals[2] ? f.vals[2] : outLen);
        else if (f.flags & 1) continue;   // optional filters that were not applied
        else throw new Error('The HDF5 compression "' + (f.name || { 4: 'szip', 5: 'nbit', 6: 'scale-offset', 32001: 'Blosc', 32004: 'LZ4', 32008: 'bitshuffle', 32015: 'Zstandard' }[f.id] || 'filter ' + f.id) + '" is not supported.');
      }
      return d;
    }

    const MAXCELLS = 6e7;
    /** A dataset's shape, type and values ({ shape, type, values }); values as decode() gives them, row-major. */
    function read(h) {
      const t = typeOf(h), sm = msg(h, 1);
      if (!t) throw new Error('Damaged HDF5 dataset (no datatype).');
      const sp = sm ? parseSpace(cur(sm.pos)) : { dims: [] };
      let shape = sp.dims.slice();
      const n = sp.null ? 0 : shape.reduce((a, x) => a * x, 1), es = t.size;
      if (n > MAXCELLS) throw new Error('The dataset is too large to open (' + shape.join(' × ') + ').');
      const lay = layoutOf(h);
      if (!lay) throw new Error('Damaged HDF5 dataset (no data layout).');
      let buf;
      if (lay.cls === 0) buf = b.subarray(lay.pos, lay.pos + n * es);
      else if (lay.cls === 1) {
        if (lay.addr < 0) buf = filled(h, n, es);
        else { if (lay.addr + n * es > b.length) throw new Error('The HDF5 file ends too early (its data are cut).'); buf = b.subarray(lay.addr, lay.addr + n * es); }
      } else buf = chunked(h, lay, shape, n, es);
      let values = decode(t, buf, 0, n);
      if (t.cls === 10) shape = shape.concat(t.dims);
      return { shape, type: t, values };
    }
    function filled(h, n, es) {
      const out = new Uint8Array(n * es), f = fillOf(h, es);
      if (f) for (let i = 0; i < n; i++) out.set(f, i * es);
      return out;
    }
    function chunked(h, lay, shape, n, es) {
      const out = filled(h, n, es), filters = filtersOf(h), cd = lay.chunk, rank = shape.length;
      const cbytes = cd.reduce((a, x) => a * x, 1) * es;
      const nchunks = shape.map((s, k) => Math.ceil(s / cd[k]));
      const place = (data, offs) => {
        // copy rows of the last dimension, clipped to the dataset
        if (data.length < cbytes) { const p = new Uint8Array(cbytes); p.set(data); data = p; }
        if (!rank) { out.set(data.subarray(0, es)); return; }
        const last = rank - 1, rowLen = Math.min(cd[last], shape[last] - offs[last]);
        if (rowLen <= 0) return;
        const idx = new Array(last).fill(0);
        for (;;) {
          let ok = true, src = 0, dst = 0;
          for (let k = 0; k < last; k++) { const g = offs[k] + idx[k]; if (g >= shape[k]) { ok = false; break; } }
          if (ok) {
            for (let k = 0; k < last; k++) { src = src * cd[k] + idx[k]; dst = dst * shape[k] + offs[k] + idx[k]; }
            src = src * cd[last]; dst = dst * shape[last] + offs[last];
            out.set(data.subarray(src * es, (src + rowLen) * es), dst * es);
          }
          let k = last - 1;
          while (k >= 0) { idx[k]++; if (idx[k] < cd[k]) break; idx[k] = 0; k--; }
          if (k < 0) break;
        }
      };
      const load = (a, size, mask, offs) => {
        if (a < 0) return;
        if (a + size > b.length) throw new Error('The HDF5 file ends too early (its data are cut).');
        let d = b.subarray(a, a + size);
        if (filters.length) d = unfilter(d, filters, mask, cbytes, es);
        place(d, offs);
      };
      const scaled = i => { const o = new Array(rank); for (let k = rank - 1; k >= 0; k--) { o[k] = (i % nchunks[k]) * cd[k]; i = Math.floor(i / nchunks[k]); } return o; };
      const total = nchunks.reduce((a, x) => a * x, 1);
      if (lay.index === 0) btree1(lay.btree, (a, key) => load(a, key.size, key.mask, key.offs.slice(0, rank)), rank + 1);
      else if (lay.index === 1) load(lay.addr, lay.fsize || cbytes, lay.fmask || 0, new Array(rank).fill(0));
      else if (lay.index === 2) { if (lay.addr >= 0) for (let i = 0; i < total; i++) load(lay.addr + i * cbytes, cbytes, 0, scaled(i)); }
      else if (lay.index === 3) {
        if (lay.addr < 0) return out;
        const c = cur(lay.addr); c.sig('FAHD'); c.u8(); const client = c.u8(), esz = c.u8(), pageBits = c.u8(), nent = c.len(), dba = c.addr();
        if (dba < 0) return out;
        const d = cur(dba); d.sig('FADB'); d.skip(2); d.addr();
        const pageN = Math.pow(2, pageBits), paged = nent > pageN, npages = Math.ceil(nent / pageN);
        if (paged) d.skip(Math.ceil(npages / 8) + 4);
        for (let i = 0; i < nent; i++) {
          if (paged && i && i % pageN === 0) d.skip(4);
          const a = d.addr();
          if (client === 1) { const sz = d.uN(esz - O - 4), mask = d.u32(); load(a, sz, mask, scaled(i)); }
          else load(a, cbytes, 0, scaled(i));
        }
      } else if (lay.index === 5) {
        const filtered = filters.length > 0, szLen = Math.min(8, 1 + Math.floor((log2(Math.max(1, cbytes)) + 8) / 8));
        btree2(lay.addr, p => {
          const c = cur(p), a = c.addr();
          let size = cbytes, mask = 0;
          if (filtered) { size = c.uN(szLen); mask = c.u32(); }
          const offs = []; for (let k = 0; k < rank; k++) offs.push(c.uN(8) * cd[k]);
          load(a, size, mask, offs);
        });
      } else throw new Error('This HDF5 chunk index (extensible array) is not supported.');
      return out;
    }

    // ------------------------------------------------------------ objects and the tree
    const kindOf = h => (msg(h, 8) ? 'dataset' : msg(h, 3) && !msg(h, 0x11) && !msg(h, 2) && !msg(h, 6) ? 'datatype' : 'group');
    function node(addr, path, stab) {
      const h = header(addr);
      return { addr, path, name: path.split('/').pop() || '/', kind: kindOf(h), h, stab };
    }
    const root = node(rootAddr, '/', rootStab && !msg(header(rootAddr), 0x11) ? rootStab : null);
    function children(n) {
      if (n.kind !== 'group') return [];
      return links(n.h, n.stab).map(l => { try { return node(l.addr, (n.path === '/' ? '' : n.path) + '/' + l.name); } catch (e) { return { addr: l.addr, path: (n.path === '/' ? '' : n.path) + '/' + l.name, name: l.name, kind: 'broken', error: e.message }; } });
    }
    /** Every object below the root, depth first (each object once, even when linked twice). */
    function walk(cb) {
      const seen = new Set([root.addr]);
      const go = n => { for (const k of children(n)) { if (seen.has(k.addr)) continue; seen.add(k.addr); cb(k); if (k.kind === 'group') go(k); } };
      go(root);
    }
    function get(path) {
      let n = root;
      for (const part of String(path).split('/').filter(Boolean)) { n = children(n).find(k => k.name === part); if (!n) return null; }
      return n;
    }
    function shapeOf(n) { const sm = msg(n.h, 1); return sm ? parseSpace(cur(sm.pos)).dims : []; }
    return { root, children, walk, get, attrs: n => attrs(n.h), read: n => read(n.h), type: n => typeOf(n.h), shape: shapeOf, node: a => node(a, ''), userBlock: sb, bytes: b };
  }

  BP.hdf5 = { open, isHdf5, superblockAt, unlzf, half };
})(typeof window !== 'undefined' ? (window.BP = window.BP || {}) : (globalThis.BP = globalThis.BP || {}));
