// BlueMolPlot — SQLite database files (.db, .sqlite): every table as a worksheet. Reads the file directly (table and
// index b-trees, overflow pages, WITHOUT ROWID tables, UTF-8 and UTF-16 texts). Written from the SQLite database file
// format documentation.
(function (BP) {
  'use strict';
  const MAGIC = 'SQLite format 3\u0000';
  const isSqlite = b => b.length >= 100 && String.fromCharCode.apply(null, b.subarray(0, 16)) === MAGIC;
  const MAX_CELLS = 3e7;

  /** Column names, declared types and the rowid alias of a CREATE TABLE statement. */
  function tableColumns(sql) {
    const m = /\(([\s\S]*)\)\s*((?:WITHOUT\s+ROWID|STRICT|\s|,)*)$/i.exec(String(sql).trim().replace(/;$/, ''));
    if (!m) return null;
    const body = m[1], parts = [];
    let depth = 0, q = null, cur = '';
    for (let i = 0; i < body.length; i++) {
      const c = body[i];
      if (q) { cur += c; if (c === q) { if (body[i + 1] === q) { cur += body[++i]; } else q = null; } continue; }
      if (c === '"' || c === "'" || c === '`') { q = c; cur += c; continue; }
      if (c === '[') { const e = body.indexOf(']', i); cur += body.slice(i, e < 0 ? body.length : e + 1); i = e < 0 ? body.length : e; continue; }
      if (c === '-' && body[i + 1] === '-') { const e = body.indexOf('\n', i); i = e < 0 ? body.length : e; continue; }
      if (c === '/' && body[i + 1] === '*') { const e = body.indexOf('*/', i + 2); i = e < 0 ? body.length : e + 1; continue; }
      if (c === '(') depth++;
      if (c === ')') depth--;
      if (c === ',' && !depth) { parts.push(cur.trim()); cur = ''; continue; }
      cur += c;
    }
    if (cur.trim()) parts.push(cur.trim());
    const unq = s => { s = s.trim(); if (/^["`].*["`]$/.test(s) || /^'.*'$/.test(s)) return s.slice(1, -1).replace(/""/g, '"'); if (/^\[.*\]$/.test(s)) return s.slice(1, -1); return s; };
    const cols = [], pk = [];
    for (const p of parts) {
      if (/^(CONSTRAINT|PRIMARY\s+KEY|UNIQUE|CHECK|FOREIGN\s+KEY)\b/i.test(p)) {
        const k = /PRIMARY\s+KEY\s*\(([^)]*)\)/i.exec(p);
        if (k) for (const n of k[1].split(',')) pk.push(unq(n.replace(/\s+(ASC|DESC|COLLATE\s+\S+)\s*$/i, '')));
        continue;
      }
      const nm = /^("(?:[^"]|"")*"|`[^`]*`|\[[^\]]*\]|'[^']*'|\S+)\s*([\s\S]*)$/.exec(p);
      if (!nm) continue;
      const rest = nm[2], type = (/^((?:(?!\b(?:CONSTRAINT|PRIMARY|NOT|NULL|UNIQUE|CHECK|DEFAULT|COLLATE|REFERENCES|GENERATED|AS)\b)[^,])*)/i.exec(rest) || ['', ''])[1].trim();
      const col = { name: unq(nm[1]), type, pk: /\bPRIMARY\s+KEY\b/i.test(rest) };
      if (col.pk) pk.push(col.name);
      cols.push(col);
    }
    const withoutRowid = /WITHOUT\s+ROWID/i.test(m[2] || '');
    let alias = -1;
    if (!withoutRowid && pk.length === 1) { const i = cols.findIndex(c => c.name === pk[0]); if (i >= 0 && /^INTEGER$/i.test(cols[i].type) && !/PRIMARY\s+KEY\s+DESC/i.test(parts[i] || '')) alias = i; }
    return { cols, alias, withoutRowid, pk };
  }

  function parseSqlite(bytes) {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (!isSqlite(b)) throw new Error('This is not an SQLite database.');
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    let pageSize = dv.getUint16(16, false); if (pageSize === 1) pageSize = 65536;
    if (pageSize < 512 || (pageSize & (pageSize - 1))) throw new Error('Damaged SQLite database (page size).');
    const usable = pageSize - b[20], enc = dv.getUint32(56, false), warnings = [];
    const td = enc === 2 ? new TextDecoder('utf-16le') : enc === 3 ? new TextDecoder('utf-16be') : new TextDecoder('utf-8');
    if (b[18] === 2 || b[19] === 2) warnings.push('The database is in WAL mode: changes still kept in its -wal file (if any) are not included.');
    const npages = Math.floor(b.length / pageSize);
    const pageAt = n => { if (n < 1 || n > npages) throw new Error('Damaged SQLite database (page ' + n + ' is outside the file).'); return (n - 1) * pageSize; };
    const varint = p => { let v = 0; for (let i = 0; i < 8; i++) { const c = b[p + i]; v = v * 128 + (c & 0x7f); if (!(c & 0x80)) return [v, p + i + 1]; } return [v * 256 + b[p + 8], p + 9]; };
    /** the payload of a cell: local part plus overflow pages */
    const payload = (p, size, isTable) => {
      const X = isTable ? usable - 35 : Math.floor((usable - 12) * 64 / 255) - 23, M = Math.floor((usable - 12) * 32 / 255) - 23;
      if (size <= X) return b.subarray(p, p + size);
      let K = M + ((size - M) % (usable - 4)); if (K > X) K = M;
      const out = new Uint8Array(size);
      out.set(b.subarray(p, p + K));
      let o = K, next = dv.getUint32(p + K, false), guard = 0;
      while (o < size && next && guard++ < 1e7) { const q = pageAt(next), n = Math.min(usable - 4, size - o); out.set(b.subarray(q + 4, q + 4 + n), o); o += n; next = dv.getUint32(q, false); }
      return out;
    };
    const record = rec => {
      const rdv = new DataView(rec.buffer, rec.byteOffset, rec.byteLength), vals = [];
      const vi = p => { let v = 0; for (let i = 0; i < 8; i++) { const c = rec[p + i]; v = v * 128 + (c & 0x7f); if (!(c & 0x80)) return [v, p + i + 1]; } return [v * 256 + rec[p + 8], p + 9]; };
      let [hs, p] = vi(0);
      const types = [];
      while (p < hs) { const [t, q] = vi(p); types.push(t); p = q; }
      let d = hs;
      for (const t of types) {
        let v;
        switch (t) {
          case 0: v = null; break;
          case 1: v = rdv.getInt8(d); d += 1; break;
          case 2: v = rdv.getInt16(d, false); d += 2; break;
          case 3: v = (rec[d] << 16 | rec[d + 1] << 8 | rec[d + 2]); if (v & 0x800000) v -= 0x1000000; d += 3; break;
          case 4: v = rdv.getInt32(d, false); d += 4; break;
          case 5: v = rdv.getInt16(d, false) * 4294967296 + rdv.getUint32(d + 2, false); d += 6; break;
          case 6: v = Number(rdv.getBigInt64(d, false)); d += 8; break;
          case 7: v = rdv.getFloat64(d, false); d += 8; break;
          case 8: v = 0; break;
          case 9: v = 1; break;
          default:
            if (t >= 12 && t % 2 === 0) { const n = (t - 12) / 2; v = { blob: n }; d += n; }
            else if (t >= 13) { const n = (t - 13) / 2; v = td.decode(rec.subarray(d, d + n)); d += n; }
            else v = null;
        }
        vals.push(v);
      }
      return vals;
    };
    /** every row of a table b-tree (rowid tables) or of an index b-tree (WITHOUT ROWID) */
    function rows(root, cb) {
      const seen = new Set();
      const walk = n => {
        if (seen.has(n)) return;
        seen.add(n);
        const base = pageAt(n), h = n === 1 ? base + 100 : base, type = b[h], cells = dv.getUint16(h + 3, false);
        const interior = type === 2 || type === 5, ptrs = h + (interior ? 12 : 8);
        for (let i = 0; i < cells; i++) {
          const c = base + dv.getUint16(ptrs + 2 * i, false);
          if (type === 13) { const [size, p1] = varint(c), [rowid, p2] = varint(p1); cb(record(payload(p2, size, true)), rowid); }
          else if (type === 5) walk(dv.getUint32(c, false));
          else if (type === 10) { const [size, p1] = varint(c); cb(record(payload(p1, size, false))); }
          else if (type === 2) { walk(dv.getUint32(c, false)); const [size, p1] = varint(c + 4); cb(record(payload(p1, size, false))); }
          else throw new Error('Damaged SQLite database (page type ' + type + ').');
        }
        if (interior) walk(dv.getUint32(h + 8, false));
      };
      walk(root);
    }
    const schema = [];
    rows(1, r => schema.push({ type: r[0], name: r[1], tbl: r[2], root: r[3], sql: r[4] }));
    const tables = schema.filter(s => s.type === 'table' && !/^sqlite_/i.test(s.name) && s.root > 0 && !/^\s*CREATE\s+VIRTUAL/i.test(s.sql || ''));
    const views = schema.filter(s => s.type === 'view').map(s => s.name);
    const sheets = [];
    let cells = 0;
    for (const t of tables) {
      try {
        const def = tableColumns(t.sql || '') || { cols: [], alias: -1, withoutRowid: false, pk: [] };
        const data = [];
        let width = def.cols.length;
        // a WITHOUT ROWID table stores the primary key columns first
        const order = def.withoutRowid ? def.pk.map(n => def.cols.findIndex(c => c.name === n)).concat(def.cols.map((c, i) => i).filter(i => !def.pk.includes(def.cols[i].name))) : null;
        rows(t.root, (vals, rowid) => {
          let row;
          if (order) { row = new Array(def.cols.length).fill(null); order.forEach((ci, k) => { if (ci >= 0 && k < vals.length) row[ci] = vals[k]; }); }
          else { row = vals; if (def.alias >= 0) row[def.alias] = rowid; }
          if (row.length > width) width = row.length;
          data.push(row);
        });
        cells += data.length * width;
        if (cells > MAX_CELLS) { warnings.push('Table ' + t.name + ' and the tables after it were left out: the database is too large to open at once.'); break; }
        const columns = [];
        for (let ci = 0; ci < width; ci++) {
          const d = data.map(r => (ci < r.length ? r[ci] : null)), decl = def.cols[ci] ? def.cols[ci].type : '';
          const name = def.cols[ci] ? def.cols[ci].name : 'Column ' + (ci + 1);
          const nonNull = d.filter(v => v !== null);
          let col;
          if (nonNull.every(v => typeof v === 'number')) col = { longName: name, type: 'num', data: d.map(v => (v === null ? NaN : v)) };
          else if (/date|time/i.test(decl) && nonNull.every(v => typeof v === 'string' && isFinite(BP.data.parseDate(v)))) col = { longName: name, type: 'date', data: d.map(v => (v === null ? NaN : BP.data.parseDate(v))) };
          else col = { longName: name, type: 'text', data: d.map(v => (v === null ? '' : typeof v === 'object' ? '(' + v.blob + ' bytes of binary data)' : String(v))) };
          col.units = ''; col.comments = decl ? 'SQL type ' + decl : ''; col.role = 'Y';
          columns.push(col);
        }
        if (def.alias >= 0 && columns[def.alias]) columns[def.alias].role = 'X';
        else if (columns.length > 1 && columns[0].type === 'num') columns[0].role = 'X';
        sheets.push({ name: t.name, columns });
      } catch (e) { warnings.push('Table ' + t.name + ' could not be read (' + e.message + ').'); }
    }
    if (!sheets.length) throw new Error('The database has no tables BlueMolPlot can read.' + (warnings.length ? ' ' + warnings.join(' ') : ''));
    return { sheets, warnings, info: 'SQLite database with ' + tables.length + ' table' + (tables.length === 1 ? '' : 's') + ': ' + tables.map(t => t.name).join(', ') + (views.length ? '\nViews (not imported): ' + views.join(', ') : '') };
  }

  BP.sqlite = { parseSqlite, isSqlite, tableColumns };
  if (BP.io) BP.io.register({ id: 'sqlite', name: 'SQLite database (.db, .sqlite)', extensions: ['db', 'sqlite', 'sqlite3', 'db3'], binary: true,
    sniff: (head, name, bytes) => (bytes && isSqlite(bytes) ? 0.95 : 0), parse: input => parseSqlite(input.bytes) });
})(typeof window !== 'undefined' ? (window.BP = window.BP || {}) : (globalThis.BP = globalThis.BP || {}));
