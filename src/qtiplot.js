/* BluePlot — QtiPlot projects (BP.qtiplot): reads QtiPlot project files (.qti, also gzip-compressed .qti.gz) into a
 * BluePlot project: tables (values, column names and roles, comments, types; their formulas are kept as notes in the
 * column comments), matrices, notes, folders, the results log, window places, and 2D graphs rebuilt as BluePlot
 * graphs (curves from the tables, with their type, colours, lines and symbols; error bars; function curves; colour
 * maps and contours of matrices; axis titles, ranges and log scales; grids; legends, texts and arrows).
 *
 * The .qti layout is the one written by QtiPlot 0.8 to 0.9.8 (the versions whose sources were published); files of
 * later versions open as far as they keep that layout. It is read from what the file holds, line by line, after the
 * structure QtiPlot's own sources write (no code was taken from them). */
(function (BP) {
  'use strict';
  const D = BP.data, G = BP.graph, U = BP.util;

  /** Is this text a QtiPlot project? (its first line: "QtiPlot 0.9.8 project file") */
  const isQti = text => /^QtiPlot\s+\d+(\.\d+)*\s+project file/i.test(String(text).slice(0, 80));
  /** QtiPlot's own version number: 0.9.8 → 98, 0.8.9 → 89, 1.2.8 → 128. */
  function versionOf(line) {
    const m = /^QtiPlot\s+(\d+)\.(\d+)(?:\.(\d+))?/i.exec(line || '');
    return m ? 100 * +m[1] + 10 * +m[2] + +(m[3] || 0) : 0;
  }

  // ---------------------------------------------------------------- small helpers
  const ROLE = { X: 'X', Y: 'Y', Z: 'Z', xEr: 'xErr', yEr: 'yErr', L: 'label' };
  const ENT = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'", nbsp: ' ' };
  /** QtiPlot's rich text (HTML-like tags) to BluePlot's: <sub>…</sub> → _{…}, <sup>…</sup> → ^{…}. */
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
  /** A date written in a Qt date format (dd.MM.yyyy, yyyy-MM-dd hh:mm:ss, M/d/yy…): milliseconds, as BluePlot's dates. */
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
  /** Read a .qti text into a BluePlot project. name: the file's name (for the project's name). */
  function parse(text, name) {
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
      else if (s.startsWith('<TableStatistics>')) { block('</TableStatistics>'); skip(ctx, 'table statistics windows (BluePlot computes statistics into results and new tables)'); }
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
  const skip = (ctx, what) => { ctx.skipped[what] = (ctx.skipped[what] || 0) + 1; };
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
  /** "Table1_2" → the BluePlot column (QtiPlot names a column by its table and its label). Table names and labels may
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
    if (!t) { skip(ctx, 'curves of a kind BluePlot does not draw (QtiPlot type ' + type + ')'); return; }
    const y = columnRef(ctx, c[2]);
    if (!y) { skip(ctx, 'curves whose data are not in the project'); return; }
    if (t === 'box') {
      // QtiPlot draws one box per curve; BluePlot draws the boxes of several columns as one plot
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
    catch (e) { skip(ctx, 'function curves with formulas BluePlot cannot read'); return; }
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

  BP.qtiplot = { isQti, versionOf, parse, richText };
})(typeof window !== 'undefined' ? (window.BP = window.BP || {}) : (globalThis.BP = globalThis.BP || {}));
