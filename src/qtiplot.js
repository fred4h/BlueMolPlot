/* BlueMolPlot — QtiPlot projects (BP.qtiplot): reads QtiPlot project files (.qti, also gzip-compressed .qti.gz) into a
 * BlueMolPlot project: tables (values, column names and roles, comments, types; their formulas are kept as notes in the
 * column comments), matrices, notes, folders, the results log, window places, and 2D graphs rebuilt as BlueMolPlot
 * graphs (curves from the tables, with their type, colours, lines and symbols; error bars; function curves; colour
 * maps and contours of matrices; axis titles, ranges and log scales; grids; legends, texts and arrows).
 *
 * Two layouts: the text layout written by QtiPlot 0.8 to 0.9.8 (the versions whose sources were published) and kept
 * by later versions for a while, read line by line after the structure QtiPlot's own sources write (no code was taken
 * from them); and the XML layout of QtiPlot 1.x (<qti app="QtiPlot" version="1.2.7">: <window type="1"> tables with
 * their values in each <col data="…">, type 6 column statistics, type 3 graphs with a <tab> per layer holding
 * <curve>, <axis>, <grid> and legend <item>s), read from sample files, as no description of it is published. */
(function (BP) {
  'use strict';
  const D = BP.data, G = BP.graph, U = BP.util;

  /** Is this text a QtiPlot project? (its first line: "QtiPlot 0.9.8 project file") */
  const isQti = text => /^QtiPlot\s+\d+(\.\d+)*\s+project file/i.test(String(text).slice(0, 80)) || isQtiXml(text);
  /** The XML layout of QtiPlot 1.x: <?xml …?> <!DOCTYPE qti> <qti app="QtiPlot" …> */
  const isQtiXml = text => /^\uFEFF?\s*(<\?xml[^>]*\?>\s*)?(<!DOCTYPE\s+qti\s*>\s*)?<qti[\s>]/i.test(String(text).slice(0, 600));
  /** QtiPlot's own version number: 0.9.8 → 98, 0.8.9 → 89, 1.2.8 → 128. */
  function versionOf(line) {
    const m = /^QtiPlot\s+(\d+)\.(\d+)(?:\.(\d+))?/i.exec(line || '');
    return m ? 100 * +m[1] + 10 * +m[2] + +(m[3] || 0) : 0;
  }

  // ---------------------------------------------------------------- small helpers
  const ROLE = { X: 'X', Y: 'Y', Z: 'Z', xEr: 'xErr', yEr: 'yErr', L: 'label' };
  const ENT = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'", nbsp: ' ' };
  /** QtiPlot's rich text (HTML-like tags) to BlueMolPlot's: <sub>…</sub> → _{…}, <sup>…</sup> → ^{…}. */
  function richText(s) {
    if (!s) return '';
    return String(s).replace(/<br\s*\/?>/gi, ' ').replace(/<sub>([\s\S]*?)<\/sub>/gi, '_{$1}').replace(/<sup>([\s\S]*?)<\/sup>/gi, '^{$1}')
      .replace(/<[^>]*>/g, '').replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (m, e) => e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e.toLowerCase()] || m).trim();
  }
  /** A colour of the file: #rrggbb, #aarrggbb (QtiPlot's "rgba name") or an old palette index. */
  const OLD_COLORS = ['#000000', '#ff0000', '#00ff00', '#0000ff', '#00ffff', '#ff00ff', '#ffff00', '#808000', '#000080', '#800080', '#008080', '#800000', '#008000', '#808080', '#c0c0c0', '#ffffff', '#ff8000', '#8000ff', '#0080ff', '#ff0080', '#80ff00', '#00ff80', '#a0a0a4', '#404040'];
  function color(s) {
    if (s === undefined || s === null || s === '' || s === '-1') return null;
    s = String(s).trim();
    if (/^#[0-9a-f]{6}$/i.test(s)) return s.toLowerCase();
    if (/^#[0-9a-f]{8}$/i.test(s)) return '#' + s.slice(3).toLowerCase();
    if (/^\d+$/.test(s)) return OLD_COLORS[+s] || null;
    return /^[a-z]+$/i.test(s) ? s.toLowerCase() : null;
  }
  const alphaOf = s => (/^#[0-9a-f]{8}$/i.test(String(s || '')) ? parseInt(String(s).slice(1, 3), 16) / 255 : 1);
  function num(s, comma) {
    if (s === undefined || s === null) return NaN;
    s = String(s).trim();
    if (!s) return NaN;
    if (comma || (/^[-+]?\d+,\d+([eE][-+]?\d+)?$/.test(s))) s = s.replace(',', '.');   // old files wrote decimal commas
    const v = Number(s);
    return isFinite(v) ? v : (/^[-+]?inf/i.test(s) ? (s[0] === '-' ? -Infinity : Infinity) : NaN);
  }
  /** A date written in a Qt date format (dd.MM.yyyy, yyyy-MM-dd hh:mm:ss, M/d/yy…): milliseconds, as BlueMolPlot's dates. */
  const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  function qtDate(text, fmt) {
    if (!fmt) return D.parseDate(text);
    const parts = [];
    let re = '^\\s*';
    for (let i = 0; i < fmt.length;) {
      const rest = fmt.slice(i), m = /^(yyyy|yy|MMMM|MMM|MM|M|dddd|ddd|dd|d|hh|h|HH|H|mm|m|ss|s|zzz|z|AP|ap|A|a)/.exec(rest);
      if (m) {
        const t = m[1];
        parts.push(t);
        re += t === 'yyyy' ? '(\\d{4})' : t === 'yy' ? '(\\d{2})' : t === 'MMMM' || t === 'MMM' || t === 'dddd' || t === 'ddd' ? '([A-Za-z\\u00C0-\\u024F]+)\\.?' : t === 'zzz' || t === 'z' ? '(\\d{1,3})' : /^[aA]/.test(t) ? '([AaPp][Mm])' : '(\\d{1,2})';
        i += t.length;
      } else if (fmt[i] === "'") { const j = fmt.indexOf("'", i + 1); const lit = fmt.slice(i + 1, j < 0 ? fmt.length : j); re += lit.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); i = j < 0 ? fmt.length : j + 1; }
      else { re += fmt[i].replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); i++; }
    }
    const m = new RegExp(re + '\\s*$').exec(String(text));
    if (!m) return D.parseDate(text);
    let y = 1970, mo = 0, d = 1, hh = 0, mi = 0, se = 0, ms = 0, pm = null;
    parts.forEach((t, k) => {
      const v = m[k + 1];
      if (t === 'yyyy') y = +v; else if (t === 'yy') y = 2000 + +v - (+v > 69 ? 100 : 0);
      else if (t === 'MM' || t === 'M') mo = +v - 1;
      else if (t === 'MMM' || t === 'MMMM') { const q = MONTHS.indexOf(v.slice(0, 3).toLowerCase()); if (q >= 0) mo = q; }
      else if (t === 'dd' || t === 'd') d = +v;
      else if (/^[hH]/.test(t)) hh = +v; else if (t === 'mm' || t === 'm') mi = +v; else if (t === 'ss' || t === 's') se = +v;
      else if (t === 'zzz' || t === 'z') ms = +v.padEnd(3, '0');
      else if (/^[aA]/.test(t)) pm = /p/i.test(v);
    });
    if (pm !== null) hh = (hh % 12) + (pm ? 12 : 0);
    return D.utcTime(y, mo + 1, d, hh, mi, se + ms / 1000);   // NaN for a date that does not exist (31 February)
  }
  const LINE = ['solid', 'dash', 'dot', 'dashdot', 'dashdot', 'solid'];
  const SYMBOL = ['none', 'circle', 'square', 'diamond', 'triangle', 'triangle-down', 'triangle', 'triangle', 'triangle', 'plus', 'cross', 'dot', 'dot', 'star', 'star', 'hexagon'];
  const tag = (s, name) => { const m = new RegExp('<' + name + '>([\\s\\S]*?)</' + name + '>').exec(s); return m ? m[1] : null; };

  /** The window place of a "geometry" line: x y w h [minimized|maximized] [active|hidden]. */
  function geometryOf(line) {
    const f = String(line || '').split('\t');
    const g = { open: !/\bhidden\b/.test(line), state: /\bminimized\b/.test(line) ? 'min' : /\bmaximized\b/.test(line) ? 'max' : 'normal', active: /\bactive\b/.test(line) };
    if (g.state !== 'max' && f.length > 4 && isFinite(+f[1]) && +f[3] > 0) Object.assign(g, { x: Math.max(0, +f[1]), y: Math.max(0, +f[2]), w: +f[3], h: +f[4] });
    return g;
  }
  function place(w, geo) {
    if (!geo) return;
    const g = { open: geo.open, state: geo.state };
    if (geo.w > 0) Object.assign(g, { x: geo.x, y: geo.y, w: Math.max(240, geo.w), h: Math.max(160, geo.h) });
    else Object.assign(g, { x: 20, y: 20, w: 640, h: 460 });
    w.geom = g;
  }

  // ---------------------------------------------------------------- the file
  /** Read a .qti text into a BlueMolPlot project. name: the file's name (for the project's name). */
  function parse(text, name) {
    if (isQtiXml(text)) return parseXml(String(text), name);
    const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
    if (!isQti(lines[0])) throw new Error('This is not a QtiPlot project file.');
    const ver = versionOf(lines[0]);
    const p = D.newProject((name || 'QtiPlot project').replace(/\.qti(\.gz)?$/i, '') || 'QtiPlot project');
    const ctx = { p, ver, tables: new Map(), matrices: new Map(), warnings: [], skipped: {}, graphs: [], active: null, log: [] };
    let i = 1;
    if (ver < 73) i++;
    const folders = ['root'];
    // a block runs to its end tag; one that is not closed (a damaged or cut file) ends where the next window starts, so
    // that it does not swallow the rest of the file (a note's text could hold anything: it runs to its end tag)
    const START = /^(<table>(\t.*)?|<matrix>|<note>|<multiLayer>|<SurfacePlot>|<folder>.*|<\/folder>|<log>|<TableStatistics>.*)$/;
    const block = end => {
      const out = [], from = i, name = (lines[i + 1] || '').split('\t')[0];
      i++;
      while (i < lines.length && lines[i] !== end) {
        if (end !== '</note>' && START.test(lines[i])) { ctx.warnings.push('The ' + lines[from].replace(/[<>]/g, '').split('\t')[0] + ' ' + (name || '') + ' is not closed in the file; what follows it was read as the next window.'); i--; return out; }
        out.push(lines[i++]);
      }
      if (i >= lines.length) ctx.warnings.push('The file ends inside the ' + lines[from].replace(/[<>]/g, '').split('\t')[0] + ' ' + (name || '') + ': the file may be cut short.');
      return out;
    };
    for (; i < lines.length; i++) {
      const s = lines[i];
      if (s.startsWith('<folder>')) {
        const f = s.split('\t');
        const fo = D.newFolder(p, f[1] || 'Folder', folders[folders.length - 1]);
        folders.push(fo.id);
      } else if (s === '</folder>') { if (folders.length > 1) folders.pop(); }
      else if (s === '<table>' || s.startsWith('<table>\t')) table(ctx, block('</table>'), folders[folders.length - 1]);
      else if (s.startsWith('<TableStatistics>')) { block('</TableStatistics>'); skip(ctx, 'table statistics windows (BlueMolPlot computes statistics into results and new tables)'); }
      else if (s === '<matrix>') matrix(ctx, block('</matrix>'), folders[folders.length - 1]);
      else if (s === '<note>') note(ctx, block('</note>'), folders[folders.length - 1]);
      else if (s === '<multiLayer>') ctx.graphs.push({ lines: block('</multiLayer>'), folder: folders[folders.length - 1] });
      else if (s === '<SurfacePlot>') { ctx.graphs.push({ lines: block('</SurfacePlot>'), folder: folders[folders.length - 1], surface: true }); }
      else if (s === '<log>') { const l = block('</log>'); ctx.log.push(l.join('\n').replace('</log>', '').trim()); }
    }
    // graphs last: their curves refer to tables and matrices by name
    for (const gr of ctx.graphs) {
      try { if (gr.surface) surface(ctx, gr.lines, gr.folder); else graph(ctx, gr.lines, gr.folder); }
      catch (e) { ctx.warnings.push('A graph could not be read (' + e.message + ').'); }
    }
    const log = ctx.log.filter(Boolean).join('\n\n');
    if (log) p.log = [{ id: U.uid('r'), title: 'QtiPlot results log', time: new Date().toISOString(), blocks: [{ t: 'text', text: log }] }];
    for (const [what, n] of Object.entries(ctx.skipped)) ctx.warnings.push('Not imported: ' + n + ' ' + what + '.');
    p.active = ctx.active || (p.windows.find(w => w.geom && w.geom.open) || p.windows[0] || {}).id || null;
    p.importInfo = { from: 'QtiPlot', version: lines[0].replace(/\s*project file.*$/i, ''), warnings: ctx.warnings };
    // a maximized window that was not the active one opens at a normal size, so that it hides nothing
    for (const w of p.windows) if (w.geom && w.geom.state === 'max' && w.id !== p.active) w.geom.state = 'normal';
    return p;
  }
  const skip = (ctx, what, n) => { ctx.skipped[what] = (ctx.skipped[what] || 0) + (n || 1); };
  const uniqueName = (p, n, prefix) => { n = String(n || '').trim() || D.nextName(p, prefix); return p.windows.some(w => w.name === n) ? D.nextName(p, n.replace(/\d+$/, '') || prefix) : n; };

  // ---------------------------------------------------------------- tables
  function table(ctx, L, folder) {
    const { p, ver } = ctx;
    const head = (L[0] || '').split('\t');
    // the header's row and column counts are hints: memory follows the rows and columns that hold values (empty rows
    // at the end are left out anyway)
    const tname = head[0] || 'Table', ncols = Math.min(Math.max(0, parseInt(head[2], 10) || 0), 10000);
    let labels = [], roles = [], types = [], formats = [], comments = [], formulas = {}, label = '', geo = null, k = 1;
    for (; k < L.length; k++) {
      const s = L[k], f = s.split('\t');
      if (f[0] === 'geometry' || f[0] === 'tgeometry') geo = geometryOf(s);
      else if (f[0] === 'header') {
        // one field per column, in order (an empty field keeps its place); a tab at the end adds no column
        const hs = f.slice(1);
        while (hs.length && hs[hs.length - 1] === '') hs.pop();
        for (const h of hs) {
          const m = /^(.*?)\[(X|Y|Z|xEr|yEr|L)\]$/.exec(h);
          labels.push(m ? m[1] : h); roles.push(m ? ROLE[m[2]] : h === '' ? 'Y' : 'none');
        }
      } else if (f[0] === 'com') f.slice(1).forEach((c, j) => { if (c.trim()) formulas[j] = c.trim(); });
      else if (f[0] === '<com>') {
        for (k++; k < L.length && L[k] !== '</com>'; k++) {
          const m = /^<col nr="(\d+)">$/.exec(L[k]);
          if (!m) continue;
          const lines = [];
          for (k++; k < L.length && L[k] !== '</col>'; k++) lines.push(L[k]);
          if (lines.join('\n').trim()) formulas[+m[1]] = lines.join('\n').trim();
        }
      } else if (f[0] === 'ColType') { types = f.slice(1).map(t => parseInt(String(t).split(';')[0], 10) || 0); formats = f.slice(1).map(t => String(t).split(';').slice(1).join(';')); }
      else if (f[0] === 'Comments') comments = f.slice(1);
      else if (f[0] === 'WindowLabel') label = f[1] || '';
      else if (f[0] === '<data>') break;
    }
    const n = Math.max(ncols, labels.length);
    if (ver < 78 && !roles.includes('X') && n) roles[0] = 'X';
    const cols = Array.from({ length: n }, (_, j) => ({ label: labels[j] !== undefined && labels[j] !== '' ? labels[j] : String(j + 1), role: roles[j] || 'Y', type: types[j] || 0, format: formats[j] || '', values: [] }));
    let maxRow = -1, far = 0;
    for (k++; k < L.length && L[k] !== '</data>'; k++) {
      const f = L[k].split('\t'), r = parseInt(f[0], 10);
      if (!(r >= 0)) continue;
      if (r > 1e7) { far++; continue; }
      maxRow = Math.max(maxRow, r);
      for (let j = 0; j < n; j++) {
        const cell = f[j + 1];
        if (cell === undefined || cell === '') continue;
        if (cols[j].values.length <= r) cols[j].values.length = r + 1;
        cols[j].values[r] = cell;
      }
    }
    if (far) ctx.warnings.push(far + ' rows of table ' + tname + ' have row numbers above 10 million and were left out.');
    const sheet = D.newSheet(tname, 0);
    const byLabel = new Map();
    cols.forEach((c, j) => {
      const len = maxRow + 1, raw = Array.from({ length: len }, (_, r) => c.values[r]);
      let type = 'num', data;
      if (c.type === 0) data = raw.map(v => num(v, ver < 90));
      else if (c.type === 1) { type = 'text'; data = raw.map(v => (v === undefined ? '' : v)); }
      else {
        // dates, times, months and days of the week: dates become date columns, the rest stays as it was written
        const dates = raw.map(v => (v === undefined ? NaN : qtDate(v, c.type === 2 ? c.format : '')));
        const ok = raw.filter(v => v !== undefined).length;
        if (c.type === 2 && ok && dates.filter(isFinite).length === ok) { type = 'date'; data = dates; }
        else {
          type = 'text'; data = raw.map(v => (v === undefined ? '' : v));
          const bad = c.type === 2 ? raw.find((v, r) => v !== undefined && !isFinite(dates[r])) : undefined;
          if (bad !== undefined) ctx.warnings.push('Column ' + (c.label || j + 1) + ' of table ' + tname + ' holds "' + String(bad).slice(0, 40) + '", which is not a date in its format (' + (c.format || 'ISO') + '): the column was read as text.');
        }
      }
      // trailing empty cells go
      let end = data.length;
      while (end > 0 && (type === 'text' ? data[end - 1] === '' : !isFinite(data[end - 1]))) end--;
      data.length = end;
      let com = (comments[j] || '').trim();
      if (formulas[j]) com = (com ? com + '\n' : '') + 'QtiPlot formula: ' + formulas[j].replace(/\n/g, ' ');
      const col = D.addColumn(sheet, { longName: /^\d+$/.test(c.label) ? '' : c.label, comments: com, role: c.role, type, data });
      // curves name a column by its label; with two columns of one label, the first keeps it (QtiPlot's labels are unique)
      if (!byLabel.has(c.label)) byLabel.set(c.label, col);
      else ctx.warnings.push('Table ' + tname + ' has two columns called ' + c.label + '; curves use the first.');
      const dash = c.label.replace(/_/g, '-');   // QtiPlot writes an underscore of a label as a dash in curve names
      if (!byLabel.has(dash)) byLabel.set(dash, col);
    });
    const book = D.newBook(p, { name: uniqueName(p, tname, 'Book'), title: label, sheets: [sheet], folder });
    book.comments = 'From the QtiPlot table ' + tname;
    place(book, geo);
    if (geo && geo.active) ctx.active = book.id;
    ctx.tables.set(tname, { book, sheet, byLabel, labels: cols.map(c => c.label) });
    if (Object.keys(formulas).length) ctx.formulas = (ctx.formulas || 0) + Object.keys(formulas).length;
    return book;
  }
  /** The name QtiPlot gives a curve: the column's label, or table_label for numbered columns. */
  const curveName = y => y.col.longName || (y.table.sheet.name + '_' + (y.table.labels[y.table.sheet.columns.indexOf(y.col)] || y.col.name));
  /** "Table1_2" → the BlueMolPlot column (QtiPlot names a column by its table and its label). Table names and labels may
   *  both hold underscores: every split is tried, the last one first. */
  function columnRef(ctx, name) {
    const s = String(name || '');
    for (let at = s.lastIndexOf('_'); at > 0; at = s.lastIndexOf('_', at - 1)) {
      const t = ctx.tables.get(s.slice(0, at));
      if (!t) continue;
      const lab = s.slice(at + 1), c = t.byLabel.get(lab) || t.byLabel.get(lab.replace(/_/g, '-'));
      if (c) return { ref: { book: t.book.id, sheet: t.sheet.id, col: c.id }, col: c, table: t };
    }
    return null;
  }

  // ---------------------------------------------------------------- matrices
  function matrix(ctx, L, folder) {
    const { p, ver } = ctx;
    const head = (L[0] || '').split('\t');
    const mname = head[0] || 'Matrix', rows = Math.max(1, parseInt(head[1], 10) || 1), cols = Math.max(1, parseInt(head[2], 10) || 1);
    let geo = null, label = '', coords = null, formula = '', zName = '', zUnits = '', xName = '', yName = '', k = 1;
    for (; k < L.length; k++) {
      const s = L[k];
      if (s.startsWith('<zLabel>')) { zName = tag(s, 'zLabel') || ''; continue; }
      if (s.startsWith('<zUnit>')) { zUnits = tag(s, 'zUnit') || ''; continue; }
      if (s.startsWith('<xLabel>')) { xName = tag(s, 'xLabel') || ''; continue; }
      if (s.startsWith('<yLabel>')) { yName = tag(s, 'yLabel') || ''; continue; }
      if (/^<[xyz](Unit|Comment)>/.test(s)) continue;
      const f = s.split('\t');
      if (f[0] === 'geometry') geo = geometryOf(s);
      else if (f[0] === 'Formula') formula = f[1] || '';
      else if (f[0] === '<formula>') { const fl = []; for (k++; k < L.length && L[k] !== '</formula>'; k++) fl.push(L[k]); formula = fl.join(' ').trim(); }
      else if (f[0] === 'WindowLabel') label = f[1] || '';
      else if (f[0] === 'Coordinates') coords = f.slice(1, 5).map(Number);
      else if (f[0] === '<ColorMap>') { for (k++; k < L.length && L[k] !== '</ColorMap>'; k++); }
      else if (f[0] === '<data>') break;
      else if (/^(ColWidth|TextFormat|ViewType|HeaderViewType|ColorPolicy)$/.test(f[0])) continue;
      else if (/^\d+\t/.test(s)) { k--; break; }
    }
    if (rows * cols > 2e7) { ctx.warnings.push('Matrix ' + mname + ' was left out: its size (' + rows + ' × ' + cols + ') is too large.'); return null; }
    const z = new Array(rows * cols).fill(NaN);
    for (k++; k < L.length && L[k] !== '</data>'; k++) {
      const f = L[k].split('\t'), r = parseInt(f[0], 10);
      if (!(r >= 0 && r < rows)) continue;
      for (let c = 0; c < cols; c++) z[r * cols + c] = num(f[c + 1], ver < 90);
    }
    const ok = coords && coords.every(isFinite);
    const m = D.newMatrix(p, { name: uniqueName(p, mname, 'MBook'), title: label, nx: cols, ny: rows, x0: ok ? coords[0] : 1, x1: ok ? coords[1] : cols, y0: ok ? coords[2] : 1, y1: ok ? coords[3] : rows, z, zName: zName || 'Z', zUnits, xName: xName || 'X', yName: yName || 'Y', folder });
    if (formula) m.comments = 'QtiPlot formula: ' + formula;
    place(m, geo);
    if (geo && geo.active) ctx.active = m.id;
    ctx.matrices.set(mname, m);
    return m;
  }

  // ---------------------------------------------------------------- notes
  function note(ctx, L, folder) {
    const { p } = ctx;
    const head = (L[0] || '').split('\t');
    const geo = L[1] && L[1].startsWith('geometry') ? geometryOf(L[1]) : null;
    let label = '', k = 1;
    for (; k < L.length && k < 4; k++) {
      if (L[k].startsWith('geometry')) continue;
      if (L[k].startsWith('WindowLabel')) { label = L[k].split('\t')[1] || ''; continue; }
      break;
    }
    const tabs = [];
    let cur = null;
    for (; k < L.length; k++) {
      const s = L[k];
      if (s.startsWith('AutoExec\t') || s.startsWith('<LineNumbers>') || s.startsWith('<active>')) continue;
      if (s === '<tab>') { cur = { title: '', lines: [] }; tabs.push(cur); continue; }
      if (s === '</tab>') { cur = null; continue; }
      if (s.startsWith('<title>')) { if (cur) cur.title = tag(s, 'title') || ''; continue; }
      if (s === '<content>' || s === '</content>') { if (!cur) { cur = { title: '', lines: [] }; tabs.push(cur); } continue; }
      if (!cur) { cur = { title: '', lines: [] }; tabs.push(cur); }
      cur.lines.push(s);
    }
    const text = tabs.map(t => (tabs.length > 1 && t.title ? '## ' + t.title + '\n' : '') + t.lines.join('\n').trim()).filter(Boolean).join('\n\n');
    const n = D.newNote(p, { name: uniqueName(p, head[0], 'Notes'), title: label, text, folder });
    place(n, geo);
    if (geo && geo.active) ctx.active = n.id;
    return n;
  }

  // ---------------------------------------------------------------- graphs
  /** QtiPlot's axis numbers: 0 left, 1 right, 2 bottom, 3 top. */
  const AXIS = { 0: 'y', 1: 'y2', 2: 'x', 3: 'x' };
  const TYPE = { 0: 'line', 1: 'scatter', 2: 'linesymbol', 3: 'column', 4: 'area', 6: 'stem', 7: 'spline', 8: 'step', 9: 'histogram', 10: 'bar', 11: 'vector', 13: 'box', 14: 'vector', 15: 'step', 21: 'bar', 22: 'column' };
  const SCALE = { 0: 'linear', 1: 'log10', 2: 'ln', 3: 'log2', 4: 'reciprocal', 5: 'probit', 6: 'linear' };

  function graph(ctx, L, folder) {
    const { p, ver } = ctx;
    const head = (L[0] || '').split('\t');
    const gname = head[0] || 'Graph';
    let k = 1;
    const geo = L[k] && L[k].startsWith('geometry') ? geometryOf(L[k++]) : null;
    let label = '', canvas = null;
    for (; k < L.length && !L[k].startsWith('<graph>'); k++) {
      const f = L[k].split('\t');
      if (f[0] === 'WindowLabel') label = f[1] || '';
      else if (f[0] === 'LayerCanvasSize') canvas = [+f[1], +f[2]];
    }
    // the layers
    const layers = [];
    for (; k < L.length; k++) {
      if (!L[k].startsWith('<graph>')) continue;
      const b = [];
      for (k++; k < L.length && L[k] !== '</graph>'; k++) b.push(L[k]);
      layers.push(b);
    }
    const g = G.newGraph(p, { name: uniqueName(p, gname, 'Graph'), folder });
    if (label) g.label = label;   // QtiPlot's window label: shown with the window's name, not drawn on the page
    g.layers = [];
    const boxes = layers.map(b => { const s = b.find(x => x.startsWith('ggeometry')); const f = s ? s.split('\t').map(Number) : null; return f && f[3] > 0 ? { x: f[1], y: f[2], w: f[3], h: f[4] } : null; });
    const pageGeo = layers.map(b => { const s = b.find(x => x.startsWith('<PageGeometry>')); return s ? tag(s, 'PageGeometry').split('\t').map(Number) : null; });
    const W = canvas && canvas[0] > 0 ? canvas[0] : Math.max(1, ...boxes.filter(Boolean).map(r => r.x + r.w)), H = canvas && canvas[1] > 0 ? canvas[1] : Math.max(1, ...boxes.filter(Boolean).map(r => r.y + r.h));
    // the page keeps the shape of QtiPlot's canvas
    if (W > 1 && H > 1) { g.page.width = 160; g.page.height = Math.round(Math.max(60, Math.min(260, 160 * H / W))); }
    layers.forEach((b, li) => {
      const Ly = layer(ctx, b, g);
      if (!Ly) return;
      const pg = pageGeo[li], r = boxes[li];
      if (pg && pg.length === 4 && pg.every(isFinite) && pg[2] > 0) Ly.box = { x: pg[0], y: pg[1], w: pg[2], h: pg[3] };
      else if (r && layers.length > 1) Ly.box = { x: r.x / W, y: r.y / H, w: r.w / W, h: r.h / H };
      g.layers.push(Ly);
    });
    if (!g.layers.length) g.layers.push(G.newLayer('xy'));
    const pie = g.layers.some(Ly => Ly.type === 'pie');
    if (pie) for (const Ly of g.layers) if (Ly.plots.some(x => x.type === 'pie')) Ly.type = 'pie';
    place(g, geo);
    if (geo && geo.active) ctx.active = g.id;
    return g;
  }

  function layer(ctx, b, g) {
    const { ver } = ctx;
    const Ly = G.newLayer('xy');
    Ly.legend.show = false;
    const titles = { x: '', y: '', x2: '', y2: '' };
    const enabled = [1, 0, 1, 0];
    const scales = {};
    let legendText = null;
    const pending = [];   // error bars refer to curves by position
    Ly.axes.x.grid = false; Ly.axes.y.grid = false;   // QtiPlot draws no grid unless its "grid" line asks for one
    for (let j = 0; j < b.length; j++) {
      const s = b[j], f = s.split('\t');
      const key = f[0];
      if (key === 'PlotTitle') Ly.title = richText(f[1] || '');
      else if (key === 'AxesTitles') { titles.x = richText(f[1]); titles.y = richText(f[2]); titles.x2 = richText(f[3]); titles.y2 = richText(f[4]); }
      else if (key === 'EnabledAxes') f.slice(1, 5).forEach((v, a) => { enabled[a] = +v ? 1 : 0; });
      else if (key === 'grid') {
        // grid  majorX minorX majorY minorY …
        if (+f[1]) Ly.axes.x.grid = true;
        if (+f[2]) Ly.axes.x.minorGrid = true;
        if (+f[3]) Ly.axes.y.grid = true;
        if (+f[4]) Ly.axes.y.minorGrid = true;
      } else if (key === 'scale') {
        const v = f.slice(1);
        if (ver < 88 && v.length >= 16) { scales[2] = [0, +v[0], +v[1], +v[2], 0, 0, +v[6], +v[7]]; scales[0] = [0, +v[8], +v[9], +v[10], 0, 0, +v[14], +v[15]]; }
        else if (v.length >= 8) scales[+v[0]] = v.map(Number);
      } else if (key === 'curve') curve(ctx, Ly, s.split('\t').filter(x => x !== ''));
      else if (key === 'PieCurve') pieCurve(ctx, Ly, f);
      else if (key === 'ErrorBars') pending.push(f);
      else if (s === '<Function>') { const fl = []; for (j++; j < b.length && b[j] !== '</Function>'; j++) fl.push(b[j]); functionCurve(ctx, Ly, fl); }
      else if (key === 'FunctionCurve') oldFunctionCurve(ctx, Ly, f);
      else if (s.trim() === '<spectrogram>') { const fl = []; for (j++; j < b.length && b[j].trim() !== '</spectrogram>'; j++) fl.push(b[j]); spectrogram(ctx, Ly, fl.join('\n')); }
      else if (s === '<CurveLabels>') { for (j++; j < b.length && b[j] !== '</CurveLabels>'; j++); }
      else if (s.includes('<StackWhiteOut>')) { const last = Ly.plots[Ly.plots.length - 1]; if (last && (last.type === 'column' || last.type === 'bar')) Ly.barMode = 'stack'; }
      else if (key === 'Legend' && ver <= 89) legendText = oldLegend(f);
      else if (s.startsWith('<legend>')) legendText = oldLegend(s.replace('</legend>', '').split('\t'));
      else if (s === '<Legend>') { const fl = []; for (j++; j < b.length && b[j] !== '</Legend>'; j++) fl.push(b[j]); const t = frameText(fl); if (t.auto) { legendText = t.text; } else textAnnotation(Ly, t); }
      else if (key === 'textMarker' || s.startsWith('<text>')) { const t = oldText(s.replace('</text>', '').split('\t')); if (t) textAnnotation(Ly, t); }
      else if (s.startsWith('<line>') || key === 'lineMarker') arrow(Ly, s.replace('</line>', '').split('\t'));
      else if (s === '<TexFormula>' || s === '<Image>' || s === '<Rectangle>' || s === '<Ellipse>') { const end = '</' + s.slice(1); for (j++; j < b.length && b[j] !== end; j++); skip(ctx, 'pictures and LaTeX formulas in graphs'); }
    }
    // error bars: on the curve they belong to
    for (const f of pending) {
      const dir = +f[1], err = columnRef(ctx, f[4]);
      if (!err) continue;
      let host = f.length >= 12 && Ly.plots[+f[11]] ? Ly.plots[+f[11]] : null;
      if (!host) { const y = columnRef(ctx, f[3]); host = Ly.plots.find(x => y && x.data.y && x.data.y.col === y.ref.col) || null; }
      if (!host) continue;
      host.data[dir === 0 ? 'xErr' : 'yErr'] = err.ref;
      const c = color(f[7]);
      if (c) host.style.errColor = c;
      if (+f[6] >= 0) host.style.errCap = Math.round(+f[6] * 0.6);
    }
    // axes
    const ax = Ly.axes;
    ax.x.title = titles.x; ax.y.title = titles.y; ax.y2.title = titles.y2;
    ax.y2.show = !!enabled[1] || Ly.plots.some(x => x.axis === 'y2');
    if (!enabled[0]) ax.y.show = false;
    if (!enabled[2]) ax.x.show = false;
    if (enabled[3]) ax.x.opposite = true;
    for (const [a, v] of Object.entries(scales)) {
      const k = AXIS[a];
      if (!k || (+a === 3)) continue;
      const A = ax[k];
      const lo = v[1], hi = v[2];
      A.scale = SCALE[v[6]] || 'linear';
      A.reverse = !!v[7];
      if (isFinite(lo) && isFinite(hi) && hi > lo && !(A.scale !== 'linear' && lo <= 0)) { A.auto = false; A.min = lo; A.max = hi; }
      if (v[3] > 0 && isFinite(v[3])) A.step = v[3];
      if (v[5] >= 0 && isFinite(v[5])) A.minor = Math.min(9, v[5] | 0);
    }
    if (Ly.plots.length && Ly.plots.every(x => x.type === 'pie')) Ly.type = 'pie';
    // the legend: its lines \l(n)label name the curves
    if (legendText !== null) {
      Ly.legend.show = true;
      for (const line of String(legendText).split(/\n|\r/)) {
        const m = /\\l\((\d+)\)(.*)$/.exec(line);
        if (!m) continue;
        const pl = Ly.plots[+m[1] - 1], t = richText(m[2]).trim();
        if (pl && t && !/%\(\d+/.test(t)) pl.name = t;
      }
    }
    return Ly;
  }

  function curve(ctx, Ly, c) {
    // curve  xcol ycol type connect lineColor lineStyle lineWidth symSize symType symColor fillColor|-1 area areaColor
    //        areaStyle [symbolWidth] [gap offset] [histogram…|vectors…] xAxis yAxis startRow endRow visible
    if (c.length < 5) return;
    const type = +c[3], n = c.length;
    const t = TYPE[type];
    if (!t) { skip(ctx, 'curves of a kind BlueMolPlot does not draw (QtiPlot type ' + type + ')'); return; }
    const y = columnRef(ctx, c[2]);
    if (!y) { skip(ctx, 'curves whose data are not in the project'); return; }
    if (t === 'box') {
      // QtiPlot draws one box per curve; BlueMolPlot draws the boxes of several columns as one plot
      const prev = Ly.plots.find(q => q.type === 'box' && q.data.cols);
      if (prev) prev.data.cols.push(y.ref);
      else { const bp = G.newPlot('box', { cols: [y.ref] }); bp.name = curveName(y); Ly.plots.push(bp); }
      return;
    }
    const x = c[1] && c[1] !== '-' ? columnRef(ctx, c[1]) : null;
    const data = { y: y.ref };
    if (x && t !== 'box' && t !== 'histogram') data.x = x.ref;
    const pl = G.newPlot(t, data);
    const st = pl.style;
    const lc = color(c[5]), lw = +c[7], ss = +c[8], sc = color(c[10]), fill = c[11], area = +c[12], ac = color(c[13]);
    const sym = ctx.ver <= 78 ? (+c[9] <= 4 ? +c[9] + 1 : +c[9] + 2) : +c[9];   // files before 0.7.9 counted symbols differently
    if (t === 'line' || t === 'spline' || t === 'step' || t === 'linesymbol' || t === 'area' || t === 'stem') { if (lc) st.color = lc; if (lw > 0) st.lineWidth = Math.max(0.3, lw * 0.75); st.lineStyle = LINE[+c[6]] || 'solid'; }
    else if (lc) st.color = lc;
    if (t === 'scatter' || t === 'linesymbol' || (sym > 0 && t !== 'column' && t !== 'bar' && t !== 'histogram' && t !== 'box' && t !== 'area')) {
      st.symbol = SYMBOL[sym] || 'circle';
      if (ss > 0) st.symbolSize = Math.max(1.5, ss * 0.75);
      if (sc && (t === 'scatter' || !lc)) st.color = sc;
      if (fill === '-1') st.symbolFill = 'hollow';
      else if (color(fill) && color(fill) !== (st.color || sc)) st.fill = color(fill);
      if (t === 'line' || t === 'spline') pl.type = t === 'line' ? 'linesymbol' : t;
    } else if (t === 'line' || t === 'spline' || t === 'step') st.symbol = 'none';
    if (type === 8) st.connect = 'stepH';
    if (type === 15) st.connect = 'stepV';
    if (area > 0 && ac && (t === 'line' || t === 'spline' || t === 'linesymbol' || t === 'step')) { st.fillArea = true; st.fillOpacity = Math.min(1, area); st.fill = ac; }
    if (t === 'area' && ac) { st.fill = ac; if (area > 0) st.fillOpacity = Math.min(1, area); }
    if (t === 'column' || t === 'bar' || t === 'histogram') { const bc = ac && area > 0 ? ac : color(fill) || lc; if (bc) st.color = bc; }
    if ((t === 'column' || t === 'bar' || t === 'histogram')) {
      const gi = (type <= 2 || type === 13) ? 16 : 15;
      const gap = +c[gi];
      if (isFinite(gap) && gap >= 0 && gap < 100) st.barWidth = Math.max(0.05, 1 - gap / 100);
      if (type === 9 && n > 20) { const bin = +c[18], from = +c[19], to = +c[20]; if (!+c[17] && bin > 0 && to > from) st.bins = Math.max(1, Math.round((to - from) / bin)); }
    }
    if (type === 21 || type === 22) Ly.barMode = 'stack';
    if (t === 'vector') {
      const a = columnRef(ctx, c[n - 7 - (type === 14 ? 1 : 0)]), b2 = columnRef(ctx, c[n - 6 - (type === 14 ? 1 : 0)]);
      if (a && b2) { if (type === 11) { pl.data.x2 = a.ref; pl.data.y2 = b2.ref; } else { pl.data.angle = a.ref; pl.data.mag = b2.ref; } }
      else { skip(ctx, 'vector curves whose end columns are not in the project'); return; }
    }
    const yAxis = +c[n - 4];
    if (yAxis === 1) pl.axis = 'y2';
    if (n > 5 && c[n - 1] === '0') pl.visible = false;
    pl.name = curveName(y);
    Ly.plots.push(pl);
  }
  function pieCurve(ctx, Ly, f) {
    const y = columnRef(ctx, f[1]);
    if (!y) { skip(ctx, 'curves whose data are not in the project'); return; }
    const pl = G.newPlot('pie', { y: y.ref });
    pl.name = curveName(y);
    Ly.plots.push(pl);
    Ly.type = 'pie';
  }
  /** A function curve (QtiPlot 0.9.5 and later): <Type> <Expression> <Variable> <Range> <Points> <Constant>… */
  function functionCurve(ctx, Ly, fl) {
    const s = fl.join('\n');
    const type = +(tag(s, 'Type') || 0);
    if (type !== 0) { skip(ctx, 'parametric and polar function curves'); return; }
    let expr = (tag(s, 'Expression') || '').split('\t')[0];
    const v = (tag(s, 'Variable') || 'x').trim() || 'x';
    const range = (tag(s, 'Range') || '0\t1').split('\t').map(Number);
    const points = +(tag(s, 'Points') || 100);
    const consts = [...s.matchAll(/<Constant>([^\t<]+)\t([^<]+)<\/Constant>/g)].map(m => [m[1].trim(), m[2].trim()]);
    expr = renameVar(expr, v, 'x');
    for (const [name, val] of consts) expr = renameVar(expr, name, '(' + val + ')');
    addFunction(ctx, Ly, expr, range, points, richText(tag(s, 'Title') || ''), s);
    const pen = tag(s, 'Pen'), pl = Ly.plots[Ly.plots.length - 1];
    if (pen && pl && pl.type === 'function') {
      const c = color(tag(pen, 'Color')), w = +tag(pen, 'Width'), st = +tag(pen, 'Style');
      if (c) pl.style.color = c;
      if (w > 0) pl.style.lineWidth = Math.max(0.3, w * 0.75);
      if (st >= 0) pl.style.lineStyle = LINE[st] || 'solid';
    }
  }
  function oldFunctionCurve(ctx, Ly, f) {
    // FunctionCurve  type,formula,var,from,to  points  …  connect lineColor lineStyle lineWidth …
    const parts = String(f[1] || '').split(',');
    if (parts.length < 5 || +parts[0] !== 0) { skip(ctx, 'parametric and polar function curves'); return; }
    const expr = renameVar(parts.slice(1, parts.length - 3).join(','), parts[parts.length - 3], 'x');
    addFunction(ctx, Ly, expr, [+parts[parts.length - 2], +parts[parts.length - 1]], +f[2] || 100, '', '');
  }
  function addFunction(ctx, Ly, expr, range, points, title) {
    try { BP.formula.makeFunction(expr, ['x']); }
    catch (e) { skip(ctx, 'function curves with formulas BlueMolPlot cannot read'); return; }
    const pl = G.newPlot('function', { fn: expr, range: [isFinite(range[0]) ? range[0] : 0, isFinite(range[1]) ? range[1] : 1], n: Math.max(10, Math.min(5000, points || 200)) });
    pl.name = title || 'y = ' + expr;
    Ly.plots.push(pl);
  }
  /** Replace a variable name in a formula (whole words only). */
  const renameVar = (expr, from, to) => (from && from !== to ? String(expr).replace(new RegExp('(^|[^A-Za-z0-9_.])' + from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![A-Za-z0-9_])', 'g'), (m, pre) => pre + to) : String(expr));
  /** A colour map or contour of a matrix. */
  function spectrogram(ctx, Ly, s) {
    const name = (tag(s, 'matrix') || '').trim(), m = ctx.matrices.get(name);
    if (!m) { skip(ctx, 'colour maps of matrices that are not in the project'); return; }
    const image = tag(s, 'Image') !== '0', lines = tag(s, 'ContourLines') === '1';
    const pl = G.newPlot(image ? 'heatmap' : 'contour', { matrix: m.id });
    pl.name = m.name;
    if (image && lines) { const c = G.newPlot('contour', { matrix: m.id }); c.style.contourFill = false; c.legend = false; Ly.plots.push(pl, c); return; }
    if (!image) pl.style.contourFill = false;
    const levels = +(tag(s, 'Levels') || 0);
    if (levels > 0) pl.style.levels = Math.min(60, levels);
    Ly.plots.push(pl);
  }
  /** <Legend> blocks (QtiPlot 0.9.7 and later): the legend itself (AutoUpdate 1) or a text box. */
  function frameText(fl) {
    const s = fl.join('\n');
    const text = (/<Text>\n?([\s\S]*?)\n?<\/Text>/.exec(s) || [])[1] || '';
    return { text, auto: tag(s, 'AutoUpdate') === '1' || /\\l\(\d+\)/.test(text), x: +tag(s, 'x'), y: +tag(s, 'y'), color: color(tag(s, 'TextColor')), frame: +(tag(s, 'Frame') || 0) > 0 };
  }
  function oldLegend(f) { return f.length > 12 ? f.slice(12).join('\n') : (f[f.length - 1] || ''); }
  function oldText(f) {
    // textMarker / <text>  x y font… text   (older layouts: the text is the last field)
    const x = +f[1], y = +f[2];
    if (!isFinite(x) || !isFinite(y)) return null;
    return { text: f[f.length - 1] === '' ? f[f.length - 2] : f[f.length - 1], x, y, color: null };
  }
  function textAnnotation(Ly, t) {
    const text = richText(String(t.text || '').replace(/\\l\(\d+\)/g, ''));
    if (!text || !isFinite(t.x) || !isFinite(t.y)) return;
    Ly.annotations.push({ id: U.uid('a'), type: 'text', coords: 'data', x: t.x, y: t.y, text, color: t.color || null, box: !!t.frame });
  }
  function arrow(Ly, f) {
    const v = f.slice(1, 5).map(Number);
    if (!v.every(isFinite)) return;
    const end = f[8] === '1', start = f[9] === '1';
    Ly.annotations.push({ id: U.uid('a'), type: end || start ? 'arrow' : 'line', coords: 'data', x: v[0], y: v[1], x2: v[2], y2: v[3], width: Math.max(0.3, (+f[5] || 1) * 0.75), color: color(f[6]) || null, dash: /Dash|Dot/i.test(f[7] || '') ? 'dash' : null });
  }
  /** 3D plots: a surface of a matrix, or of a function of x and y, when the plot says which. */
  function surface(ctx, L, folder) {
    const { p } = ctx;
    const head = (L[0] || '').split('\t');
    const geo = L[1] && L[1].startsWith('geometry') ? geometryOf(L[1]) : null;
    const fl = L.find(s => s.startsWith('SurfaceFunction'));
    const f = fl ? fl.split('\t') : [];
    let m = null;
    for (const x of f) { const name = String(x).replace(/^matrix<|>$/g, ''); if (ctx.matrices.has(name)) { m = ctx.matrices.get(name); break; } }
    if (!m) { skip(ctx, '3D plots of functions or tables'); return; }
    const g = G.newGraph(p, { name: uniqueName(p, head[0], 'Graph'), folder, layerType: '3d' });
    g.layers[0].type = '3d';
    g.layers[0].plots.push(G.newPlot('surface', { matrix: m.id }));
    place(g, geo);
  }

  // ---------------------------------------------------------------- QtiPlot 1.x: the XML layout
  const XENT = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
  const unent = s => (s.indexOf('&') < 0 ? s : s.replace(/&(#x[0-9a-f]+|#\d+|lt|gt|amp|quot|apos);/gi, (m, e) => {
    if (e[0] !== '#') return XENT[e.toLowerCase()];
    const c = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1);
    return c > 0 && c <= 0x10FFFF ? String.fromCodePoint(c) : '�';
  }));
  /** A small XML reader: elements { name, a: attributes, kids, text }. */
  function xmlTree(text) {
    const root = { name: '#root', a: {}, kids: [], text: '' }, stack = [root];
    const re = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<\/([\w:.-]+)\s*>|<([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)|(<)/g;
    const attr = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    let m;
    while ((m = re.exec(text))) {
      const top = stack[stack.length - 1];
      if (m[1] !== undefined) top.text += m[1];
      else if (m[2]) {
        // an end tag closes the innermost element of its name (a stray one is ignored)
        for (let k = stack.length - 1; k > 0; k--) if (stack[k].name === m[2]) { stack.length = k; break; }
      } else if (m[3]) {
        const el = { name: m[3], a: {}, kids: [], text: '' };
        let q;
        attr.lastIndex = 0;
        while ((q = attr.exec(m[4] || ''))) el.a[q[1]] = unent(q[2] !== undefined ? q[2] : q[3]);
        top.kids.push(el);
        if (!m[5]) stack.push(el);
      } else if (m[6] !== undefined) { if (stack.length > 1) top.text += unent(m[6]); }
    }
    if (stack.length > 2) root.unclosed = stack[1] && stack[stack.length - 1].name;
    return root;
  }
  const kid = (el, name) => el.kids.find(e => e.name === name) || null;
  const kidsOf = (el, name) => el.kids.filter(e => e.name === name);
  /** "#rrggbb" or "#rrggbb,alpha" (0-255) → "#rrggbb" or "#rrggbbaa". */
  function xcolor(s) {
    const m = /^\s*(#[0-9a-f]{6})\s*(?:,\s*(\d+))?\s*$/i.exec(String(s || ''));
    if (!m) return color(s);
    const a = m[2] === undefined ? 255 : Math.max(0, Math.min(255, +m[2]));
    return m[1].toLowerCase() + (a < 255 ? a.toString(16).padStart(2, '0') : '');
  }
  /** QtiPlot 1.x window states: -1 hidden, 0 normal, 1 minimized, 2 maximized. */
  function xmlGeo(a) {
    const st = +(a.state || 0), g = { open: st !== -1, state: st === 1 ? 'min' : st === 2 ? 'max' : 'normal', active: a.active === '1' };
    if (isFinite(+a.x) && +a.w > 0 && +a.h > 0) Object.assign(g, { x: Math.max(0, +a.x), y: Math.max(0, +a.y), w: +a.w, h: +a.h });
    return g;
  }
  /** Column roles of QtiPlot 1.x ("plot"): 0 none, 1 X, 2 Y, 3 Z, 4 x error, 5 y error, 6 label. */
  const XROLE = { 0: 'none', 1: 'X', 2: 'Y', 3: 'Z', 4: 'xErr', 5: 'yErr', 6: 'label' };

  function parseXml(text, name) {
    const doc = xmlTree(text), q = doc.kids.find(e => e.name === 'qti');
    if (!q || (q.a.app && !/qtiplot/i.test(q.a.app))) throw new Error('This is not a QtiPlot project file.');
    const p = D.newProject((name || 'QtiPlot project').replace(/\.qti(\.gz)?$/i, '') || 'QtiPlot project');
    const ctx = { p, ver: versionOf('QtiPlot ' + (q.a.version || '1.0')), tables: new Map(), matrices: new Map(), warnings: [], skipped: {}, active: null, log: [], xml: true };
    const later = [];   // statistics and graphs need every table first
    const other = {};
    const walk = (els, folder) => {
      for (const el of els) {
        if (el.name === 'folder') { const fo = D.newFolder(p, el.a.name || 'Folder', folder); walk(el.kids, fo.id); continue; }
        if (el.name === 'log' || el.name === 'results') { const t = (el.text || '').trim(); if (t) ctx.log.push(t); continue; }
        if (el.name !== 'window') { if (el.name !== 'script' && el.name !== 'scripts') other['<' + el.name + '> parts'] = (other['<' + el.name + '> parts'] || 0) + 1; continue; }
        const type = +el.a.type, tab = kid(el, 'tab');
        try {
          if (tab && tab.a.stat === '1' && tab.a.base) later.push(() => xmlStatistics(ctx, el, folder));
          else if (type === 3 || kid(el, 'layout') || (tab && kid(tab, 'canvas'))) later.push(() => xmlGraph(ctx, el, folder));
          else if (tab && kidsOf(tab, 'col').length) xmlTable(ctx, el, folder);
          else if (kid(el, 'matrix') || (tab && tab.a.data !== undefined)) xmlMatrix(ctx, el, folder);
          else if (kid(el, 'text') || kid(el, 'content') || (el.text || '').trim()) xmlNote(ctx, el, folder);
          else other['windows of a kind BlueMolPlot does not read yet (QtiPlot window type ' + el.a.type + ')'] = (other['windows of a kind BlueMolPlot does not read yet (QtiPlot window type ' + el.a.type + ')'] || 0) + 1;
        } catch (e) { ctx.warnings.push('The window ' + (el.a.name || '') + ' could not be read (' + e.message + ').'); }
      }
    };
    walk(q.kids, 'root');
    for (const f of later) { try { f(); } catch (e) { ctx.warnings.push('A window could not be read (' + e.message + ').'); } }
    if (doc.unclosed) ctx.warnings.push('The file ends inside a <' + doc.unclosed + '> part: the file may be cut short.');
    const log = ctx.log.join('\n\n');
    if (log) p.log = [{ id: U.uid('r'), title: 'QtiPlot results log', time: new Date().toISOString(), blocks: [{ t: 'text', text: log }] }];
    for (const [what, n] of Object.entries(Object.assign(other, ctx.skipped))) ctx.warnings.push('Not imported: ' + n + ' ' + what + '.');
    p.active = ctx.active || (p.windows.find(w => w.geom && w.geom.open) || p.windows[0] || {}).id || null;
    p.importInfo = { from: 'QtiPlot', version: 'QtiPlot ' + (q.a.version || '1.x'), warnings: ctx.warnings };
    for (const w of p.windows) if (w.geom && w.geom.state === 'max' && w.id !== p.active) w.geom.state = 'normal';
    return p;
  }

  /** A table: <tab rows cols> with a <col name type plot data="v1;v2;…"> per column (an empty value is an empty cell). */
  function xmlTable(ctx, el, folder) {
    const { p } = ctx, a = el.a, tab = kid(el, 'tab'), tname = a.name || 'Table';
    const rows = Math.max(0, Math.min(1e7, parseInt(tab.a.rows, 10) || 0));
    const sheet = D.newSheet(tname, 0), byLabel = new Map(), labels = [];
    kidsOf(tab, 'col').forEach((c, j) => {
      const label = c.a.name !== undefined && c.a.name !== '' ? c.a.name : String(j + 1);
      let raw = c.a.data !== undefined ? c.a.data.split(';') : [];
      if (raw.length > rows && rows > 0 && raw.slice(rows).every(v => v === '')) raw = raw.slice(0, rows);
      const t = +c.a.type;
      let type = 'num', data;
      // 1 text; 2 dates; 3 times, 4 months, 5 days (kept as text); anything else numbers, unless the cells say otherwise
      if (t === 1) { type = 'text'; data = raw; }
      else if (t >= 2 && t <= 5) {
        const dates = raw.map(v => (v === '' ? NaN : qtDate(v, t === 2 ? c.a.format || '' : '')));
        const ok = raw.filter(v => v !== '').length;
        if (t === 2 && ok && dates.filter(isFinite).length === ok) { type = 'date'; data = dates; } else { type = 'text'; data = raw; }
      } else {
        data = raw.map(v => num(v));
        const bad = raw.findIndex((v, r) => v !== '' && !isFinite(data[r]) && !/^[-+]?inf|^nan$/i.test(v.trim()));
        if (bad >= 0) { type = 'text'; data = raw; }
      }
      let end = data.length;
      while (end > 0 && (type === 'text' ? data[end - 1] === '' : !isFinite(data[end - 1]))) end--;
      data.length = end;
      const col = D.addColumn(sheet, { longName: /^\d+$/.test(label) ? '' : label, comments: c.a.comment || '', role: XROLE[c.a.plot] || 'Y', type, data });
      if (+c.a.prec >= 0 && +c.a.prec <= 15 && type === 'num' && c.a.num === '1') col.digits = +c.a.prec;
      if (!byLabel.has(label)) byLabel.set(label, col);
      else ctx.warnings.push('Table ' + tname + ' has two columns called ' + label + '; curves use the first.');
      labels.push(label);
    });
    const book = D.newBook(p, { name: uniqueName(p, tname, 'Book'), title: a.label || '', sheets: [sheet], folder });
    book.comments = (a.comment ? a.comment + '\n' : '') + 'From the QtiPlot table ' + tname;
    const geo = xmlGeo(a);
    place(book, geo);
    if (geo.active) ctx.active = book.id;
    ctx.tables.set(tname, { book, sheet, byLabel, labels });
    return book;
  }

  /** Column statistics (QtiPlot computes them when they are shown; the file keeps only which): computed here. */
  const STAT = { 2: 'Col', 3: 'Rows', 5: 'Mean', 6: 'StandardDev', 7: 'StandardError', 8: 'Variance', 9: 'Sum', 10: 'iMax', 11: 'Max', 12: 'iMin', 13: 'Min', 14: 'N', 15: 'Median', 16: 'Q1', 17: 'Q3', 18: 'IQR', 19: 'Skewness', 20: 'Kurtosis', 22: 'MeanPlus95CI', 23: 'MeanMinus95CI' };
  function columnStats(vals, rowNums) {
    const v = [], at = [];
    vals.forEach((x, k) => { if (typeof x === 'number' && isFinite(x)) { v.push(x); at.push(rowNums[k]); } });
    const n = v.length, out = { N: n };
    if (!n) return out;
    let sum = 0, mi = 0, ma = 0;
    v.forEach((x, k) => { sum += x; if (x < v[mi]) mi = k; if (x > v[ma]) ma = k; });
    const mean = sum / n;
    let s2 = 0, s3 = 0, s4 = 0;
    for (const x of v) { const d = x - mean; s2 += d * d; }
    const variance = n > 1 ? s2 / (n - 1) : NaN, sd = Math.sqrt(variance);
    for (const x of v) { const z = (x - mean) / sd; s3 += z * z * z; s4 += z * z * z * z; }
    const sorted = v.slice().sort((x, y) => x - y), qt = f => { const h = (n - 1) * f, lo = Math.floor(h); return lo + 1 < n ? sorted[lo] + (h - lo) * (sorted[lo + 1] - sorted[lo]) : sorted[lo]; };
    const se = sd / Math.sqrt(n), S = BP.stats, t = n > 1 && S && S.qt ? S.qt(0.975, n - 1) : NaN;
    Object.assign(out, { Mean: mean, StandardDev: sd, StandardError: se, Variance: variance, Sum: sum, iMax: at[ma], Max: v[ma], iMin: at[mi], Min: v[mi], Median: qt(0.5), Q1: qt(0.25), Q3: qt(0.75), Skewness: n > 1 ? s3 / n : NaN, Kurtosis: n > 1 ? s4 / n - 3 : NaN, MeanPlus95CI: mean + t * se, MeanMinus95CI: mean - t * se });
    out.IQR = out.Q3 - out.Q1;
    return out;
  }
  function xmlStatistics(ctx, el, folder) {
    const { p } = ctx, a = el.a, tab = kid(el, 'tab'), base = ctx.tables.get(tab.a.base);
    if (!base) { skip(ctx, 'column statistics of tables that are not in the project'); return; }
    const targets = String(tab.a.targets || '').split(',').map(x => parseInt(x, 10)).filter(x => x >= 0 && x < base.sheet.columns.length);
    const from = Math.max(0, parseInt(tab.a.from, 10) || 0), toAttr = parseInt(tab.a.to, 10);
    const rowsOf = c => { const to = toAttr >= 0 ? Math.min(toAttr, c.data.length - 1) : c.data.length - 1; const r = []; for (let i = from; i <= to; i++) r.push(i); return r; };
    const stats = targets.map(j => { const c = base.sheet.columns[j], rs = rowsOf(c); return { c, rs, st: columnStats(rs.map(i => c.data[i]), rs.map(i => i + 1)) }; });
    const sheet = D.newSheet(a.name || 'Statistics', 0);
    for (const c of kidsOf(tab, 'col')) {
      const key = STAT[c.a.stat] || c.a.name, nameOf = x => tab.a.base + '_' + (base.labels[base.sheet.columns.indexOf(x.c)] || x.c.name);
      let type = 'num', data;
      if (key === 'Col') { type = 'text'; data = stats.map(nameOf); }
      else if (key === 'Rows') { type = 'text'; data = stats.map(x => x.rs.length ? '[' + (x.rs[0] + 1) + ':' + (x.rs[x.rs.length - 1] + 1) + ']' : ''); }
      else data = stats.map(x => (x.st[key] !== undefined ? x.st[key] : NaN));
      D.addColumn(sheet, { longName: c.a.name || key, comments: c.a.comment || '', role: XROLE[c.a.plot] || 'Y', type, data });
    }
    const book = D.newBook(p, { name: uniqueName(p, a.name, 'Book'), title: a.label || '', sheets: [sheet], folder });
    book.comments = 'Column statistics of the QtiPlot table ' + tab.a.base + ', computed again by BlueMolPlot when the project was opened.';
    const geo = xmlGeo(a);
    place(book, geo);
    if (geo.active) ctx.active = book.id;
  }

  /** A matrix: <matrix rows cols data="…"> or a <tab rows cols data="…"> (values by rows), with x/y ranges when given. */
  function xmlMatrix(ctx, el, folder) {
    const { p } = ctx, a = el.a, m0 = kid(el, 'matrix') || kid(el, 'tab'), mname = a.name || 'Matrix';
    const rows = Math.max(1, parseInt(m0.a.rows, 10) || 1), cols = Math.max(1, parseInt(m0.a.cols || m0.a.columns, 10) || 1);
    if (rows * cols > 2e7) { ctx.warnings.push('Matrix ' + mname + ' was left out: its size (' + rows + ' × ' + cols + ') is too large.'); return null; }
    const raw = String(m0.a.data || m0.text || '').split(/[;\s]+/), z = new Array(rows * cols).fill(NaN);
    for (let k = 0; k < z.length && k < raw.length; k++) z[k] = num(raw[k]);
    const r = ['x0', 'x1', 'y0', 'y1'].map(k => +(m0.a[k] !== undefined ? m0.a[k] : a[k]));
    const ok = r.every(isFinite) && r[1] !== r[0] && r[3] !== r[2];
    const m = D.newMatrix(p, { name: uniqueName(p, mname, 'MBook'), title: a.label || '', nx: cols, ny: rows, x0: ok ? r[0] : 1, x1: ok ? r[1] : cols, y0: ok ? r[2] : 1, y1: ok ? r[3] : rows, z, folder });
    if (m0.a.formula) m.comments = 'QtiPlot formula: ' + m0.a.formula;
    const geo = xmlGeo(a);
    place(m, geo);
    if (geo.active) ctx.active = m.id;
    ctx.matrices.set(mname, m);
    ctx.warnings.push('Matrix ' + mname + ' was read from a layout BlueMolPlot has not seen in a sample file yet: check its values.');
    return m;
  }
  function xmlNote(ctx, el, folder) {
    const { p } = ctx, a = el.a, t = kid(el, 'text') || kid(el, 'content');
    const n = D.newNote(p, { name: uniqueName(p, a.name, 'Notes'), title: a.label || '', text: ((t ? t.text : el.text) || '').trim(), folder });
    const geo = xmlGeo(a);
    place(n, geo);
    if (geo.active) ctx.active = n.id;
  }

  /** A graph: <layout> (the canvas and the grid of layers), then a <tab> per layer. */
  function xmlGraph(ctx, el, folder) {
    const { p } = ctx, a = el.a;
    const g = G.newGraph(p, { name: uniqueName(p, a.name, 'Graph'), folder });
    if (a.label) g.label = a.label;
    g.layers = [];
    const lay = kid(el, 'layout'), tabs = kidsOf(el, 'tab');
    const W = lay ? +lay.a.cw : NaN, H = lay ? +lay.a.ch : NaN;
    if (W > 1 && H > 1) { g.page.width = 160; g.page.height = Math.round(Math.max(60, Math.min(260, 160 * H / W))); }
    tabs.forEach(t => {
      const Ly = xmlLayer(ctx, t);
      const pg = kid(t, 'page');
      if (tabs.length > 1) {
        const b = pg ? ['x', 'y', 'w', 'h'].map(k => +pg.a[k]) : [+t.a.x / W, +t.a.y / H, +t.a.w / W, +t.a.h / H];
        if (b.every(isFinite) && b[2] > 0 && b[3] > 0) Ly.box = { x: Math.max(0, b[0]), y: Math.max(0, b[1]), w: Math.min(1, b[2]), h: Math.min(1, b[3]) };
      }
      g.layers.push(Ly);
    });
    if (!g.layers.length) g.layers.push(G.newLayer('xy'));
    if (g.layers.some(Ly => Ly.plots.some(x => x.type === 'pie'))) for (const Ly of g.layers) if (Ly.plots.length && Ly.plots.every(x => x.type === 'pie')) Ly.type = 'pie';
    const geo = xmlGeo(a);
    place(g, geo);
    if (geo.active) ctx.active = g.id;
    return g;
  }
  function xmlLayer(ctx, t) {
    const Ly = G.newLayer('xy');
    Ly.legend.show = false;
    const unknown = {};
    for (const c of t.kids) {
      if (c.name === 'curve') xmlCurve(ctx, Ly, c);
      else if (c.name === 'function') xmlFunction(ctx, Ly, c);
      else if (c.name === 'spectrogram') xmlSpectrogram(ctx, Ly, c);
      else if (!/^(title|axis|grid|item|canvas|page|speed|frame|filter|background|layer)$/.test(c.name)) unknown[c.name] = (unknown[c.name] || 0) + 1;
    }
    for (const [k, n] of Object.entries(unknown)) skip(ctx, 'parts of graphs BlueMolPlot does not read yet (<' + k + '>)', n);
    const title = kid(t, 'title');
    if (title && title.a.on !== '0') Ly.title = richText(title.a.text || '');
    // axes: 0 left, 1 right, 2 bottom, 3 top
    const fixed = t.a.autoscale !== '1', firstName = k => { const pl = Ly.plots.find(x => x.data[k]); return pl ? pl['_' + k] || '' : ''; };
    const ax = Ly.axes, seen = {};
    for (const A0 of kidsOf(t, 'axis')) {
      const id = +A0.a.id, on = A0.a.on !== '0', k = AXIS[id];
      seen[id] = on;
      if (!k) continue;
      if (id === 3) { if (on) ax.x.opposite = true; continue; }
      const A = ax[k];
      if (id === 1) A.show = on || Ly.plots.some(x => x.axis === 'y2');
      else if (!on) A.show = false;
      const div = kid(A0, 'div'), tt = kid(A0, 'title');
      if (tt && tt.a.on !== '0') {
        let s = String(tt.a.text || '');
        s = s.replace(/%\(\?X\)/g, firstName('x')).replace(/%\(\?Y\)/g, firstName('y'));
        A.title = richText(s);
      }
      if (div) {
        const lo = +div.a.from, hi = +div.a.to, step = +div.a.step, minor = +div.a.min;
        A.scale = SCALE[+div.a.type] || 'linear';
        if (div.a.inv === '1' || div.a.invert === '1') A.reverse = true;
        if (fixed && isFinite(lo) && isFinite(hi) && hi > lo && !(A.scale !== 'linear' && lo <= 0)) { A.auto = false; A.min = lo; A.max = hi; }
        if (step > 0 && isFinite(step)) A.step = step;
        if (minor >= 0 && isFinite(minor)) A.minor = Math.min(9, minor | 0);
      }
    }
    if (seen[0] === false && seen[1] === true) ax.y.show = false;
    // the grid: a line for each kind that is drawn (QtiPlot draws none unless asked, whatever BlueMolPlot's theme does)
    const grid = kid(t, 'grid');
    ax.x.grid = false; ax.y.grid = false;
    if (grid) { if (kid(grid, 'majx')) ax.x.grid = true; if (kid(grid, 'minx')) ax.x.minorGrid = true; if (kid(grid, 'majy')) ax.y.grid = true; if (kid(grid, 'miny')) ax.y.minorGrid = true; }
    // legends (type 2) and texts
    for (const it of kidsOf(t, 'item')) {
      const text = String(it.a.text || '');
      if (it.a.type === '2' || /\\l\(\d+\)/.test(text)) {
        Ly.legend.show = it.a.on !== '0';
        Ly.legend.frame = +it.a.frame > 0;
        const xa = ax.x, ya = ax.y, x = +it.a.x, y = +it.a.y;
        if (!xa.auto && !ya.auto && isFinite(x) && isFinite(y) && xa.scale === 'linear' && ya.scale === 'linear') {
          Ly.legend.pos = 'custom';
          Ly.legend.x = Math.max(0, Math.min(0.95, (x - xa.min) / (xa.max - xa.min)));
          Ly.legend.y = Math.max(0.05, Math.min(1, (y - ya.min) / (ya.max - ya.min)));
        }
        for (const line of text.split(/\n|\r/)) {
          const m = /\\l\((\d+)\)(.*)$/.exec(line);
          if (!m) continue;
          const pl = Ly.plots[+m[1] - 1], name = richText(m[2]).trim();
          if (pl && name && !/%\(\d+/.test(name)) pl.name = name;
        }
      } else if (text) textAnnotation(Ly, { text, x: +it.a.x, y: +it.a.y, color: xcolor(it.a.color || it.a.tc) || null, frame: +it.a.frame > 0 });
      else if (it.a.x1 !== undefined || it.a.endX !== undefined) {
        const v = [it.a.x1 || it.a.startX, it.a.y1 || it.a.startY, it.a.x2 || it.a.endX, it.a.y2 || it.a.endY].map(Number);
        if (v.every(isFinite)) Ly.annotations.push({ id: U.uid('a'), type: it.a.endArrow === '1' || it.a.ea === '1' ? 'arrow' : 'line', coords: 'data', x: v[0], y: v[1], x2: v[2], y2: v[3], color: xcolor(it.a.lc) || null, width: Math.max(0.3, (+it.a.lw || 1) * 0.75) });
      }
    }
    for (const pl of Ly.plots) { delete pl._x; delete pl._y; }
    if (Ly.plots.length && Ly.plots.every(x => x.type === 'pie')) Ly.type = 'pie';
    return Ly;
  }
  /** A column of a table, by the table's name and the column's name (curve attributes table, x, y). */
  function xmlColumn(ctx, table, name) {
    const t = ctx.tables.get(table);
    if (!t || name === undefined || name === '') return null;
    const c = t.byLabel.get(name) || (/^\d+$/.test(name) ? t.sheet.columns[+name - 1] : null);
    return c ? { ref: { book: t.book.id, sheet: t.sheet.id, col: c.id }, col: c, table: t } : null;
  }
  function xmlCurve(ctx, Ly, c) {
    const a = c.a, type = +a.type, tp = TYPE[type];
    if (!tp) { skip(ctx, 'curves of a kind BlueMolPlot does not draw (QtiPlot type ' + type + ')'); return; }
    const y = xmlColumn(ctx, a.table, a.y);
    if (!y) { skip(ctx, 'curves whose data are not in the project'); return; }
    if (tp === 'box') {
      const prev = Ly.plots.find(q => q.type === 'box' && q.data.cols);
      if (prev) prev.data.cols.push(y.ref); else { const bp = G.newPlot('box', { cols: [y.ref] }); bp.name = y.col.longName || y.col.name; Ly.plots.push(bp); }
      return;
    }
    const x = xmlColumn(ctx, a.table, a.x), data = { y: y.ref };
    if (x && tp !== 'histogram') data.x = x.ref;
    const pl = G.newPlot(tp, data), st = pl.style;
    // QtiPlot names a curve by its column's label, or table_label for numbered columns
    pl._x = x ? x.col.longName || a.table + '_' + a.x : ''; pl._y = y.col.longName || a.table + '_' + a.y;
    const lc = xcolor(a.lc), lw = +a.lw;
    if (lc) st.color = lc;
    if (lw > 0) st.lineWidth = Math.max(0.3, lw * 0.75);
    if (a.ls !== undefined) st.lineStyle = LINE[+a.ls] || 'solid';
    // symbols: <symbol> or symbol attributes (type, size, colours)
    const sy = kid(c, 'symbol'), symType = sy ? +(sy.a.type || sy.a.style) : +(a.sym !== undefined ? a.sym : a.st);
    if (symType > 0 || tp === 'scatter' || tp === 'linesymbol') {
      st.symbol = SYMBOL[symType] || 'circle';
      const size = sy ? +sy.a.size : +a.ss;
      if (size > 0) st.symbolSize = Math.max(1.5, size * 0.75);
      const sc = xcolor(sy ? sy.a.lc || sy.a.color : a.sc), fc = sy ? sy.a.fc || sy.a.fill : a.sfc;
      if (sc && (tp === 'scatter' || !lc)) st.color = sc;
      if (fc === '-1' || fc === 'none') st.symbolFill = 'hollow'; else if (xcolor(fc) && xcolor(fc) !== st.color) st.fill = xcolor(fc);
      if (tp === 'line') pl.type = 'linesymbol';
    } else if (tp === 'line' || tp === 'spline' || tp === 'step') st.symbol = 'none';
    if (a.line === '0' && tp === 'line') { pl.type = 'scatter'; if (!st.symbol || st.symbol === 'none') st.symbol = 'circle'; }
    if (type === 8) st.connect = 'stepH';
    if (type === 15) st.connect = 'stepV';
    // area and bars: the brush
    const brs = +a.brs, brc = xcolor(a.brc);
    if (brs > 0 && brc && (tp === 'line' || tp === 'spline' || tp === 'linesymbol' || tp === 'step')) { st.fillArea = true; st.fill = brc; }
    if ((tp === 'area' || tp === 'column' || tp === 'bar' || tp === 'histogram') && brc && brs > 0) { if (tp === 'area') st.fill = brc; else st.color = brc; }
    if ((tp === 'column' || tp === 'bar' || tp === 'histogram') && isFinite(+a.gap) && +a.gap >= 0 && +a.gap < 100) st.barWidth = Math.max(0.05, 1 - +a.gap / 100);
    if (type === 21 || type === 22) Ly.barMode = 'stack';
    if (+a.yAxis === 1) pl.axis = 'y2';
    if (a.on === '0') pl.visible = false;
    if ((+a.from > 0) || (a.to !== undefined && +a.to >= 0)) skip(ctx, 'row ranges of curves (the whole columns are drawn)');
    // error bars of this curve
    for (const e of kidsOf(c, 'errorBars').concat(kidsOf(c, 'errors'))) {
      const ec = xmlColumn(ctx, e.a.table || a.table, e.a.col || e.a.y);
      if (ec) { pl.data[+e.a.dir === 0 || e.a.dir === 'x' ? 'xErr' : 'yErr'] = ec.ref; const col = xcolor(e.a.lc || e.a.color); if (col) st.errColor = col; }
    }
    if (a.xErr) { const e = xmlColumn(ctx, a.table, a.xErr); if (e) pl.data.xErr = e.ref; }
    if (a.yErr) { const e = xmlColumn(ctx, a.table, a.yErr); if (e) pl.data.yErr = e.ref; }
    pl.name = pl._y;
    Ly.plots.push(pl);
  }
  function xmlFunction(ctx, Ly, f) {
    const a = f.a, expr = a.expr || a.formula || (kid(f, 'expression') || {}).text;
    const from = +(a.from !== undefined ? a.from : a.start), to = +(a.to !== undefined ? a.to : a.end);
    if (!expr || !isFinite(from) || !isFinite(to)) { skip(ctx, 'function curves BlueMolPlot could not read'); return; }
    addFunction(ctx, Ly, renameVar(expr, a.var || 'x', 'x'), [from, to], +a.points || 200, a.title || expr);
  }
  function xmlSpectrogram(ctx, Ly, s) {
    const m = ctx.matrices.get(s.a.matrix || '');
    if (!m) { skip(ctx, 'colour maps of matrices that are not in the project'); return; }
    const image = s.a.image !== '0', lines = s.a.contours === '1' || s.a.contourLines === '1';
    const pl = G.newPlot(image ? 'heatmap' : 'contour', { matrix: m.id });
    pl.name = m.name;
    if (!image) pl.style.contourFill = false;
    Ly.plots.push(pl);
    if (image && lines) { const c = G.newPlot('contour', { matrix: m.id }); c.style.contourFill = false; c.legend = false; Ly.plots.push(c); }
  }

  BP.qtiplot = { isQti, isQtiXml, versionOf, parse, richText };
})(typeof window !== 'undefined' ? (window.BP = window.BP || {}) : (globalThis.BP = globalThis.BP || {}));
