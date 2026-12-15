/* BluePlot — importing and exporting data (BP.io). Every importer turns a file into
 *   { sheets: [{ name, columns: [{ name?, longName, units, comments, role, type, data }] }], title, warnings }
 * which the app puts into a workbook. Formats are recognised by their content first, the extension second.
 *
 * Import: delimited text (CSV, TSV, spaces, semicolons; header, units and comment rows; decimal commas; quoted
 * fields), GROMACS .xvg, cpptraj and other "#"-headed tables, Amber mdout energies, NAMD log energies, Excel .xlsx,
 * OpenDocument .ods, JSON. Export: CSV/TSV/TXT, Excel .xlsx, JSON, LaTeX and HTML tables. No DOM code. */
(function (BP) {
  'use strict';
  const U = BP.util, D = BP.data;
  const FORMATS = [];
  function register(f) { FORMATS.push(f); return f; }
  const lines = t => String(t).split(/\r\n|\r|\n/);
  const col = (longName, data, extra) => Object.assign({ longName: longName || '', units: '', comments: '', role: 'Y', type: 'auto', data: data || [] }, extra || {});

  /** Finish columns: guess types, turn numeric texts into numbers, roles (first numeric column X when asked). */
  function finish(columns, opts) {
    opts = opts || {};
    for (const c of columns) {
      if (opts.comma && c.type !== 'text') c.data = c.data.map(v => { if (typeof v !== 'string') return v; const x = U.parseNum(v, true); return isNaN(x) ? v : x; });
      if (!c.type || c.type === 'auto') c.type = D.detectType(c.data);
      if (c.type === 'num') c.data = c.data.map(v => (typeof v === 'number' ? v : U.parseNum(v, opts.comma)));
      else if (c.type === 'date') c.data = c.data.map(v => (typeof v === 'number' ? v : D.parseDate(v)));
      else c.data = c.data.map(v => (v === null || v === undefined ? '' : String(v)));
      D.trimTail(c);
    }
    if (opts.firstX !== false && columns.length > 1 && !columns.some(c => c.role === 'X')) {
      const first = columns[0];
      first.role = 'X';
    }
    return columns;
  }

  // ---------------------------------------------------------------- delimited text
  /** Split one line by a delimiter ('ws' = runs of spaces or tabs), honouring double quotes (for spaces too, so that
   *  "hello world" is one field). Unquoted fields are trimmed; quoted ones are kept as they are. */
  function splitLine(line, delim) {
    const ws = delim === 'ws', isDelim = c => (ws ? c === ' ' || c === '\t' : c === delim);
    if (ws) { line = line.trim(); if (!line) return []; }
    const out = [];
    let cur = '', q = false, quoted = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (q) {
        if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; }
        else cur += c;
      } else if (c === '"' && !quoted && cur.trim() === '') { q = true; quoted = true; cur = ''; }
      else if (isDelim(c)) {
        out.push(quoted ? cur : cur.trim()); cur = ''; quoted = false;
        if (ws) while (i + 1 < line.length && isDelim(line[i + 1])) i++;
      } else if (!quoted || (c !== ' ' && c !== '\t')) cur += c;   // spaces after a closing quote are not part of the field
    }
    out.push(quoted ? cur : cur.trim());
    return out;
  }
  /** Records of a delimited text: lines, except that a line break inside a quoted field (one that starts with ")
   *  belongs to the field. */
  function records(text, delim) {
    if (text.indexOf('"') < 0) return lines(text);
    const ws = delim === 'ws', out = [];
    let cur = '', q = false, start = true;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { cur += c; if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } continue; }
      if (c === '\n' || c === '\r') { out.push(cur); cur = ''; start = true; if (c === '\r' && text[i + 1] === '\n') i++; continue; }
      cur += c;
      if (c === '"' && start) { q = true; start = false; }
      else if (ws ? c === ' ' || c === '\t' : c === delim) start = true;
      else if (c !== ' ' && c !== '\t') start = false;
    }
    out.push(cur);
    return out;
  }
  const COMMENT = /^\s*(#|!|%|\/\/|@|;)/;
  /** A comment line: one that starts with #, !, %, //, @ or ; (but ";x;y" is a row of a semicolon table). */
  const isComment = s => { const m = COMMENT.exec(s); return !!m && !(m[1] === ';' && s.indexOf(';', s.indexOf(';') + 1) >= 0); };
  /** Guess delimiter, decimal comma, header rows and the first data row from up to 200 lines. */
  function sniffText(L, opts) {
    opts = opts || {};
    const sample = [], comments = [];
    let firstContent = -1;
    for (let i = 0; i < L.length && sample.length < 200; i++) {
      const s = L[i];
      if (!s.trim()) continue;
      if (isComment(s) && (opts.commentChars !== '')) { if (firstContent < 0) comments.push(i); continue; }
      if (firstContent < 0) firstContent = i;
      sample.push(i);
    }
    // a .tsv file is split at tabs when they split it consistently (a .csv is not a hint: European ones use semicolons)
    const ext = (/\.([^.]+)$/.exec(opts.name || '') || [])[1], hint = ext && /^(tsv|tab)$/i.test(ext) ? '\t' : null;
    const cands = opts.delimiter ? [opts.delimiter] : ['\t', ',', ';', '|', 'ws'];
    let best = null;
    for (const d of cands) {
      const counts = sample.map(i => splitLine(L[i], d).length);
      if (!counts.length) continue;
      const freq = new Map();
      for (const c of counts.slice(Math.min(5, counts.length - 1))) freq.set(c, (freq.get(c) || 0) + 1);
      let mode = 1, mf = 0;
      for (const [c, f] of freq) if (f > mf || (f === mf && c > mode)) { mode = c; mf = f; }
      const consistency = counts.filter(c => c === mode).length / counts.length;
      // a consistent split wins; more columns break ties; for a .tsv, tabs are preferred when they split consistently, so
      // that commas in its notes do not make columns
      const score = (mode > 1 ? 1 : 0) * consistency + (mode > 1 ? 0.01 * Math.min(mode, 10) : 0) - (d === 'ws' ? 0.05 : 0) + (d === hint && mode > 1 && consistency >= 0.8 ? 0.5 : 0);
      if (!best || score > best.score) best = { d, score, mode };
    }
    const delim = best ? best.d : 'ws';
    // decimal comma, from every data line of the file (not only the first ones): numbers like 1,25 or 1.234,56 against
    // numbers like 1.25 or 1,234.5; 1.234 alone could be either and is not counted
    let comma = opts.comma;
    if (comma === undefined) {
      let cDec = 0, pDec = 0;
      for (let i = firstContent < 0 ? L.length : firstContent; i < L.length; i++) {
        const s = L[i];
        if (!s.trim() || isComment(s) || !/\d[.,]\d/.test(s)) continue;
        for (const x of splitLine(s, delim)) {
          if (/^[+-]?\d{1,3}(\.\d{3})+,\d+$/.test(x) || /^[+-]?\d+,\d+([eE][+-]?\d+)?$/.test(x)) cDec++;
          else if (/^[+-]?\d{1,3}(,\d{3})+\.\d+$/.test(x) || (/^[+-]?\d*\.\d+([eE][+-]?\d+)?$/.test(x) && !/^[+-]?\d{1,3}\.\d{3}$/.test(x))) pDec++;
        }
      }
      comma = cDec > pDec;
    }
    // the share of numbers among a row's values (missing-value words such as NA count as data)
    const numericRow = i => { let num = 0, miss = 0, all = 0; for (const x of splitLine(L[i], delim)) { if (x === '') continue; all++; if (U.isMissing(x)) miss++; else if (!isNaN(U.parseNum(x, comma))) num++; } return all - miss ? num / (all - miss) : miss ? 1 : 0; };
    // header rows: the rows before the first two numeric rows in a row (a preamble of several lines included)
    let header = 0;
    if (opts.headerLines !== undefined) header = opts.headerLines;
    else {
      const lim = Math.min(40, sample.length);
      let k = 0;
      while (k < lim && !(numericRow(sample[k]) >= 0.5 && (k + 1 >= sample.length || numericRow(sample[k + 1]) >= 0.5))) k++;
      if (k < lim) header = k;
      else if (sample.length === 1 && numericRow(sample[0]) < 0.5) header = 1;
    }
    return { delim, comma, header, sample, comments, mode: best ? best.mode : 1 };
  }
  function parseDelimited(text, opts) {
    opts = opts || {};
    // the delimiter from the lines; then the header and decimal comma from the records (a quoted cell may span lines)
    const d0 = sniffText(lines(text), opts).delim, L = records(text, d0), sn = sniffText(L, Object.assign({}, opts, { delimiter: d0 }));
    const { delim, comma } = sn;
    const warnings = [];
    let skip = opts.skipRows || 0;
    const headRows = [], dataRows = [];
    let seen = 0, lastComment = null;
    for (let i = 0; i < L.length; i++) {
      const s = L[i];
      // a blank line inside a table of one column is an empty cell (that is how such a column is written)
      if (!s.trim()) { if (dataRows.length && sn.mode === 1) dataRows.push(['']); continue; }
      // a comment line, unless the table has started and the line is a full row of it ("#tag,1")
      if (isComment(s) && !(dataRows.length && delim !== 'ws' && sn.mode > 1 && splitLine(s, delim).length === sn.mode)) { if (!dataRows.length && !headRows.length) lastComment = s; continue; }
      if (skip > 0) { skip--; continue; }
      const t = splitLine(s, delim);
      if (seen < sn.header) headRows.push(t); else dataRows.push(t);
      seen++;
    }
    let ncol = dataRows.reduce((m, r) => Math.max(m, r.length), 0);
    // header rows with another number of fields than the table, before the first that has as many, are a preamble
    // ("Instrument: …", "Date: …"): reported, not taken as names or units
    let first = headRows.findIndex(r => r.length === ncol);
    if (ncol > 1 && first > 0) { warnings.push('The lines before the table were left out: ' + headRows.slice(0, first).map(r => r.join(delim === 'ws' ? ' ' : delim)).join(' · ')); headRows.splice(0, first); }
    if (headRows.length > 3) warnings.push('Only the first three header rows were used (names, units, comments).');
    headRows.forEach(r => { ncol = Math.max(ncol, r.length); });
    void first;
    // "#Frame  RMSD" (cpptraj and similar): the last comment line names the columns when its count matches
    let names = headRows[0] || null;
    if (!names && lastComment) {
      const t = splitLine(lastComment.replace(/^\s*(#|!|%|\/\/|;)\s*/, ''), delim === ',' || delim === '\t' || delim === ';' ? delim : 'ws');
      if (t.length === ncol && t.some(x => isNaN(U.parseNum(x)))) names = t;
    }
    const units = headRows[1] || null, comments = headRows[2] || null;
    const columns = [];
    for (let k = 0; k < ncol; k++) columns.push(col(names ? names[k] || '' : '', new Array(dataRows.length)));
    dataRows.forEach((r, i) => { for (let k = 0; k < ncol; k++) columns[k].data[i] = k < r.length ? r[k] : ''; });
    columns.forEach((c, k) => {
      if (units && units[k]) c.units = units[k].replace(/^\((.*)\)$/, '$1').replace(/^\[(.*)\]$/, '$1');
      if (comments && comments[k]) c.comments = comments[k];
      // "Time (ps)" and "Energy [kJ/mol]": units in the name
      const m = /^(.*\S)\s*[([]\s*([^()[\]]+)\s*[)\]]$/.exec(c.longName);
      if (m && !c.units) { c.longName = m[1]; c.units = m[2]; }
    });
    const short = dataRows.filter(r => r.length !== ncol).length;
    if (short && dataRows.length) warnings.push(short + ' of ' + dataRows.length + ' rows have fewer values than the widest row; the missing cells are empty.');
    finish(columns, { comma });
    return { sheets: [{ name: 'Sheet1', columns }], warnings, info: { delimiter: delim === 'ws' ? 'spaces' : delim === '\t' ? 'tab' : delim, decimalComma: comma, headerRows: sn.header } };
  }
  register({ id: 'text', name: 'Text table (CSV, TSV, DAT, TXT)', extensions: ['csv', 'tsv', 'txt', 'dat', 'tab', 'prn', 'asc', 'xy', 'out'],
    sniff: (head, name) => (/\.(csv|tsv|txt|dat|tab|prn|asc|xy)$/i.test(name) ? 0.5 : 0.2), parse: (input, opts) => parseDelimited(input.text, Object.assign({ name: input.name }, opts)) });

  // ---------------------------------------------------------------- GROMACS .xvg
  function parseXvg(text) {
    const L = lines(text), legends = {}, sets = [[]];
    let title = '', xl = '', yl = '', type = 'xy';
    for (const s of L) {
      if (!s.trim() || s.startsWith('#')) continue;
      if (s.startsWith('@')) {
        let m;
        if ((m = /@\s*title\s+"(.*)"/.exec(s))) title = m[1];
        else if ((m = /@\s*xaxis\s+label\s+"(.*)"/.exec(s))) xl = m[1];
        else if ((m = /@\s*yaxis\s+label\s+"(.*)"/.exec(s))) yl = m[1];
        else if ((m = /@\s*s(\d+)\s+legend\s+"(.*)"/.exec(s))) legends[+m[1]] = m[2];
        else if ((m = /@\s*legend\s+string\s+(\d+)\s+"(.*)"/.exec(s))) legends[+m[1]] = m[2];
        else if ((m = /@\s*TYPE\s+(\w+)/i.exec(s))) type = m[1].toLowerCase();
        continue;
      }
      if (s.trim() === '&') { sets.push([]); continue; }
      // numbers; 1,5 is read as 1.5 (files written with a decimal comma)
      sets[sets.length - 1].push(s.trim().split(/\s+/).map(t => { const v = Number(t); return isNaN(v) && /^[+-]?\d*,\d+([eE][+-]?\d+)?$/.test(t) ? Number(t.replace(',', '.')) : v; }));
    }
    const clean = t => t.replace(/\\S(.*?)\\N/g, '^{$1}').replace(/\\s(.*?)\\N/g, '_{$1}').replace(/\\x(.)\\f\{\}/g, (m0, g) => ({ a: 'α', b: 'β', c: 'χ', d: 'δ', D: 'Δ', e: 'ε', f: 'φ', g: 'γ', l: 'λ', m: 'μ', p: 'π', r: 'ρ', s: 'σ', t: 'τ', w: 'ω', q: 'θ', A: 'Å' }[g] || g)).replace(/\\[A-Za-z]/g, '');
    const split = t => { const m = /^(.*\S)\s*\(([^()]*)\)\s*$/.exec(clean(t)); return m ? [m[1], m[2]] : [clean(t), '']; };
    const [xn, xu] = split(xl || 'x'), [yn, yu] = split(yl || 'y');
    const sheets = [];
    const nonEmpty = sets.filter(s => s.length);
    nonEmpty.forEach((rows, si) => {
      const n = rows.reduce((m, r) => Math.max(m, r.length), 0);
      const cols = [col(xn, rows.map(r => r[0]), { role: 'X', units: xu })];
      const perSet = nonEmpty.length > 1;
      for (let k = 1; k < n; k++) {
        const errCol = (type === 'xydy' && k === 2) || (type === 'xydxdy' && k >= 2);
        const li = perSet ? si : k - 1;
        cols.push(col(errCol ? 'Error of ' + (legends[li] || yn) : (legends[li] !== undefined ? clean(legends[li]) : (n > 2 ? yn + ' ' + k : yn)), rows.map(r => (k < r.length ? r[k] : NaN)), { role: errCol ? (type === 'xydxdy' && k === 2 ? 'xErr' : 'yErr') : 'Y', units: yu }));
      }
      sheets.push({ name: perSet ? 'Set ' + (si + 1) : 'Sheet1', columns: finish(cols) });
    });
    if (!sheets.length) throw new Error('No data rows in this .xvg file.');
    return { sheets, title: clean(title), warnings: [] };
  }
  register({ id: 'xvg', name: 'GROMACS / Grace .xvg', extensions: ['xvg', 'agr'],
    sniff: (head, name) => (/^@\s*(title|xaxis|yaxis|s\d+|TYPE|legend)/m.test(head) ? 0.95 : /\.xvg$/i.test(name) ? 0.6 : 0), parse: input => parseXvg(input.text) });

  // ---------------------------------------------------------------- Amber mdout
  function parseMdout(text) {
    const L = lines(text), recs = [];
    let cur = null, skip = false, minHeader = false;
    const pair = /([A-Za-z0-9][A-Za-z0-9()\-./ ]*?)\s*=\s*(-?(?:\d+\.?\d*|\.\d+)(?:[EeDd][+-]?\d+)?|\*{3,}|NaN)/g;
    for (let i = 0; i < L.length; i++) {
      const s = L[i];
      if (/A V E R A G E S|R M S  F L U C T U A T I O N S|F I N A L   R E S U L T S|5\.\s+TIMINGS/.test(s)) { skip = true; if (cur) { recs.push(cur); cur = null; } continue; }
      if (/^\s*NSTEP\s+ENERGY\s+RMS\s+GMAX/.test(s)) {   // minimisation: a header, then the numbers
        if (cur) recs.push(cur);
        const v = (L[i + 1] || '').trim().split(/\s+/);
        cur = { NSTEP: +v[0], ENERGY: +v[1], RMS: +v[2], GMAX: +v[3] };
        i++; minHeader = true; skip = false; continue;
      }
      if (/NSTEP\s*=/.test(s)) { if (cur) recs.push(cur); cur = skip ? null : {}; skip = false; }
      if (!cur) continue;
      if (/^\s*-{20,}/.test(s) || /^\s*$/.test(s)) { if (Object.keys(cur).length > 3 && !minHeader) { recs.push(cur); cur = null; } continue; }
      let m;
      pair.lastIndex = 0;
      while ((m = pair.exec(s))) {
        const k = m[1].trim().replace(/\s+/g, ' ');
        if (/^(Ewald error estimate|Etot|EKtot|EPtot|NSTEP|TIME\(PS\)|TEMP\(K\)|PRESS|BOND|ANGLE|DIHED|1-4 NB|1-4 EEL|VDWAALS|EELEC|EHBOND|RESTRAINT|EKCMPOT|VIRIAL|VOLUME|Density|EAMBER \(non-restraint\)|ESCF|EGB|ESURF|DV\/DL|EAMD_BOOST|CMAP|IMPROPER|UB|ENERGY|RMS|GMAX|NUMBER)$/.test(k) || /^[A-Z0-9()\-./ ]{2,24}$/.test(k)) cur[k] = /\*/.test(m[2]) ? NaN : parseFloat(m[2].replace(/[Dd]/, 'e'));
      }
    }
    if (cur) recs.push(cur);
    const keys = [];
    for (const r of recs) for (const k of Object.keys(r)) if (!keys.includes(k)) keys.push(k);
    if (!recs.length) throw new Error('No energy records (NSTEP = …) were found in this Amber output.');
    const unit = { 'TIME(PS)': ['Time', 'ps'], 'TEMP(K)': ['Temperature', 'K'], PRESS: ['Pressure', 'bar'], VOLUME: ['Volume', 'Å³'], Density: ['Density', 'g/cm³'] };
    const columns = keys.map(k => col(unit[k] ? unit[k][0] : k, recs.map(r => (k in r ? r[k] : NaN)), { units: unit[k] ? unit[k][1] : /^(E|BOND|ANGLE|DIHED|1-4|VDW|EEL|EHB|RESTR|ENERGY|CMAP|IMPROPER|UB)/.test(k) ? 'kcal/mol' : '' }));
    const xi = keys.indexOf('TIME(PS)') >= 0 ? keys.indexOf('TIME(PS)') : keys.indexOf('NSTEP');
    if (xi > 0) columns.unshift(columns.splice(xi, 1)[0]);
    columns.forEach((c, k) => { c.role = k === 0 ? 'X' : 'Y'; });
    return { sheets: [{ name: 'Energies', columns: finish(columns, { firstX: false }) }], title: 'Amber energies', warnings: [] };
  }
  register({ id: 'mdout', name: 'Amber output (mdout energies)', extensions: ['mdout', 'out'],
    sniff: head => (/Amber\s+\d+\s+(SANDER|PMEMD)|\bSANDER\b|\bPMEMD\b/.test(head) && /NSTEP|Etot|&cntrl/.test(head) ? 0.95 : /&cntrl/.test(head) ? 0.6 : 0), parse: input => parseMdout(input.text) });

  // ---------------------------------------------------------------- NAMD log
  function parseNamd(text) {
    const L = lines(text);
    let names = null;
    const rows = [], order = [];
    // each ENERGY line is read with the ETITLE before it (a later ETITLE may list other columns)
    for (const s of L) {
      if (s.startsWith('ETITLE:')) { names = s.slice(7).trim().split(/\s+/); for (const n of names) if (!order.includes(n)) order.push(n); }
      else if (s.startsWith('ENERGY:') && names) { const v = s.slice(7).trim().split(/\s+/).map(Number), o = {}; names.forEach((n, k) => { o[n] = k < v.length ? v[k] : NaN; }); rows.push(o); }
    }
    if (!names || !rows.length) throw new Error('No ETITLE/ENERGY lines were found in this NAMD log.');
    const columns = order.map(n => col(n, rows.map(r => (n in r ? r[n] : NaN)), { units: /^(BOND|ANGLE|DIHED|IMPRP|ELECT|VDW|BOUNDARY|MISC|KINETIC|TOTAL|POTENTIAL|TOTAL\d)$/.test(n) ? 'kcal/mol' : n === 'TEMP' || n === 'TEMPAVG' ? 'K' : n.startsWith('PRESS') ? 'bar' : n === 'VOLUME' ? 'Å³' : '' }));
    columns[0].role = 'X';
    return { sheets: [{ name: 'Energies', columns: finish(columns, { firstX: false }) }], title: 'NAMD energies', warnings: [] };
  }
  register({ id: 'namd', name: 'NAMD log (energies)', extensions: ['log'], sniff: head => (/^ETITLE:/m.test(head) || /Info: NAMD/.test(head) ? 0.9 : 0), parse: input => parseNamd(input.text) });

  // ---------------------------------------------------------------- minimal XML (for .xlsx and .ods)
  const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  const unxml = s => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => { if (e[0] !== '#') return ENT[e] !== undefined ? ENT[e] : m; const cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1); return cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '\ufffd'; });
  const attrs = s => { const o = {}, re = /([\w:.-]+)\s*=\s*("([^"]*)"|'([^']*)')/g; let m; while ((m = re.exec(s))) o[m[1]] = unxml(m[3] !== undefined ? m[3] : m[4]); return o; };
  /** Walk an XML text: cb(type: 'open'|'close'|'text', name, attrs|text, selfClosing). */
  function xmlWalk(xml, cb) {
    const re = /<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|<!\[CDATA\[([\s\S]*?)\]\]>|<[?!][\s\S]*?>|([^<]+)/g;
    let m;
    while ((m = re.exec(xml))) {
      if (m[2]) { if (m[1]) cb('close', m[2]); else { cb('open', m[2], attrs(m[3] || ''), !!m[4]); if (m[4]) cb('close', m[2]); } }
      else if (m[5] !== undefined) cb('text', null, m[5]);
      else if (m[6] !== undefined) cb('text', null, unxml(m[6]));
    }
  }
  /** Rows of values to columns, with header rows (names, units) detected as in text files. */
  function gridToColumns(grid) {
    const n = grid.reduce((m, r) => Math.max(m, r ? r.length : 0), 0);
    const rows = grid.map(r => r || []);
    while (rows.length && !rows[rows.length - 1].some(v => v !== '' && v !== undefined && v !== null)) rows.pop();
    const isNumRow = r => { const v = r.filter(x => x !== '' && x !== undefined && x !== null); return v.length ? v.filter(x => typeof x === 'number' || !isNaN(U.parseNum(x))).length / v.length : 0; };
    let header = 0;
    for (let k = 0; k < Math.min(3, rows.length - 1); k++) { if (isNumRow(rows[k]) < 0.5 && isNumRow(rows[k + 1]) >= 0.5) { header = k + 1; break; } if (isNumRow(rows[k]) >= 0.5) break; }
    const cols = [];
    for (let k = 0; k < n; k++) {
      const c = col(header >= 1 ? String(rows[0][k] === undefined ? '' : rows[0][k]) : '', rows.slice(header).map(r => (r[k] === undefined ? '' : r[k])));
      if (header >= 2 && rows[1][k] !== undefined && rows[1][k] !== '') c.units = String(rows[1][k]);
      if (header >= 3 && rows[2][k] !== undefined) c.comments = String(rows[2][k]);
      cols.push(c);
    }
    return finish(cols);
  }

  // ---------------------------------------------------------------- Excel .xlsx
  const cellRef = r => { const m = /^([A-Z]+)(\d+)$/.exec(String(r || '').toUpperCase()); return m && m[1].length <= 3 ? [U.letterIndex(m[1]), +m[2] - 1] : null; };
  function parseXlsx(bytes) {
    const z = BP.zip.readZip(bytes);
    const wb = z.text('xl/workbook.xml');
    if (!wb) throw new Error('This ZIP file is not an Excel workbook (xl/workbook.xml is missing).');
    const rels = {}, sheets = [], strings = [], dateStyles = new Set();
    xmlWalk(z.text('xl/_rels/workbook.xml.rels') || '', (t, n, a) => { if (t === 'open' && /Relationship$/.test(n)) rels[a.Id] = a.Target; });
    let date1904 = false;
    xmlWalk(wb, (t, n, a) => {
      if (t !== 'open') return;
      if (/(^|:)sheet$/.test(n)) sheets.push({ name: a.name, target: rels[a['r:id']] || rels[Object.keys(a).filter(k => /:id$/.test(k)).map(k => a[k])[0]] });
      if (/workbookPr$/.test(n) && /^(1|true)$/.test(a.date1904 || '')) date1904 = true;
    });
    const sst = z.text('xl/sharedStrings.xml');
    // shared strings, without the phonetic guides (<rPh>) of East Asian text
    if (sst) { let cur = null, inT = false, rph = 0; xmlWalk(sst, (t, n, x) => { if (t === 'open' && /(^|:)si$/.test(n)) cur = ''; else if (t === 'close' && /(^|:)si$/.test(n)) { strings.push(cur); cur = null; } else if (/(^|:)rPh$/.test(n || '')) rph += t === 'open' ? 1 : t === 'close' ? -1 : 0; else if (t === 'open' && /(^|:)t$/.test(n)) inT = true; else if (t === 'close' && /(^|:)t$/.test(n)) inT = false; else if (t === 'text' && inT && !rph && cur !== null) cur += x; }); }
    const styles = z.text('xl/styles.xml');
    if (styles) {
      const custom = {}, xfs = [];
      let inXfs = false;
      xmlWalk(styles, (t, n, a) => {
        if (t === 'open' && /numFmt$/.test(n)) custom[a.numFmtId] = a.formatCode || '';
        if (/cellXfs$/.test(n)) inXfs = t === 'open';
        if (t === 'open' && inXfs && /(^|:)xf$/.test(n)) xfs.push(+a.numFmtId || 0);
      });
      xfs.forEach((id, k) => { const code = custom[id]; if ((id >= 14 && id <= 22) || (id >= 45 && id <= 47) || (code && /[dmyhs]/i.test(code.replace(/"[^"]*"|\[[^\]]*\]/g, '')) && !/^[#0.,%E+-]+$/i.test(code))) dateStyles.add(k); });
    }
    const out = [], warnings = [];
    for (const sh of sheets) {
      const path = sh.target ? (sh.target.startsWith('/') ? sh.target.slice(1) : 'xl/' + sh.target.replace(/^\.\//, '')) : null;
      const xml = path ? z.text(path) : null;
      if (!xml) { warnings.push('Sheet ' + (sh.name || '?') + ' could not be read: its part of the file is missing.'); continue; }
      const grid = [], dateCols = new Set();
      let cell = null, inV = false, inIs = false, val = '', row = -1, colAt = -1, maxR = 0, maxC = 0, beyond = 0;
      xmlWalk(xml, (t, n, a) => {
        // positions: a cell's r ("B3"), or after the cell before it when r is left out (allowed by the format)
        if (t === 'open' && /(^|:)row$/.test(n)) { row = a.r && +a.r > 0 ? +a.r - 1 : row + 1; colAt = -1; }
        else if (t === 'open' && /(^|:)c$/.test(n)) { const ref = a.r ? cellRef(a.r) : [colAt + 1, Math.max(row, 0)]; if (ref) colAt = ref[0]; cell = { ref, t: a.t || 'n', s: +a.s || 0 }; val = ''; }
        else if (t === 'open' && (/(^|:)v$/.test(n))) inV = true;
        else if (t === 'close' && (/(^|:)v$/.test(n))) inV = false;
        else if (t === 'open' && /(^|:)is$/.test(n)) inIs = true;
        else if (t === 'close' && /(^|:)is$/.test(n)) inIs = false;
        else if (t === 'text' && (inV || inIs) && cell) val += a;
        else if (t === 'close' && /(^|:)c$/.test(n) && cell) {
          if (cell.ref) {
            let v;
            if (cell.t === 's') v = strings[+val] === undefined ? '' : strings[+val];
            else if (cell.t === 'str' || cell.t === 'inlineStr') v = val;
            else if (cell.t === 'b') v = val === '1' ? 1 : 0;
            else if (cell.t === 'e') v = '';
            else if (cell.t === 'd') { v = val === '' ? '' : D.parseDate(val); if (typeof v === 'number') dateCols.add(cell.ref[0]); }   // ISO 8601 date cell
            else { v = val === '' ? '' : +val; if (typeof v === 'number' && dateStyles.has(cell.s)) { v = Math.round(((date1904 ? v + 1462 : v) - 25569) * 86400000); dateCols.add(cell.ref[0]); } }
            const [ci, ri] = cell.ref;
            if (ci > 16383 || ri > 1048575) beyond++;   // outside any Excel sheet: ignored
            else if (v !== '') { (grid[ri] = grid[ri] || [])[ci] = v; if (ri + 1 > maxR) maxR = ri + 1; if (ci + 1 > maxC) maxC = ci + 1; }
          }
          cell = null;
        }
      });
      if (beyond) warnings.push(beyond + ' cell' + (beyond > 1 ? 's' : '') + ' of sheet ' + sh.name + ' lie outside the limits of a sheet and were left out.');
      if (maxR * maxC > 3e7) throw new Error('Sheet ' + sh.name + ' is too large to open (' + maxR + ' rows × ' + maxC + ' columns): save it as CSV, or delete the cells far from the data.');
      if (!grid.length) continue;
      const cols = gridToColumns(grid);
      for (const k of dateCols) if (cols[k] && cols[k].type === 'num') cols[k].type = 'date';
      out.push({ name: sh.name || 'Sheet' + (out.length + 1), columns: cols });
    }
    if (!out.length) throw new Error('The workbook has no sheet with data.' + (warnings.length ? ' ' + warnings.join(' ') : ''));
    return { sheets: out, warnings };
  }
  register({ id: 'xlsx', name: 'Excel workbook (.xlsx)', extensions: ['xlsx', 'xlsm'], binary: true,
    sniff: (head, name, bytes) => (bytes && BP.zip.isZip(bytes) && /\.xls[xm]$/i.test(name) ? 0.95 : bytes && BP.zip.isZip(bytes) && /xl\/workbook/.test(head) ? 0.9 : 0), parse: input => parseXlsx(input.bytes) });

  // ---------------------------------------------------------------- OpenDocument .ods
  function parseOds(bytes) {
    const z = BP.zip.readZip(bytes), xml = z.text('content.xml');
    if (!xml) throw new Error('This file is not an OpenDocument spreadsheet (content.xml is missing).');
    const out = [];
    let sheet = null, row = null, cell = null, rowRep = 1, inP = 0, text = '';
    const dateCols = new Map();
    xmlWalk(xml, (t, n, a, self) => {
      if (t === 'open' && n === 'table:table') sheet = { name: a['table:name'] || 'Sheet' + (out.length + 1), grid: [] };
      else if (t === 'close' && n === 'table:table') { if (sheet) out.push(sheet); sheet = null; }
      else if (t === 'open' && n === 'table:table-row' && sheet) { row = []; rowRep = Math.min(+a['table:number-rows-repeated'] || 1, 100000); }
      else if (t === 'close' && n === 'table:table-row' && sheet && row) { const filled = row.some(v => v !== ''); for (let r = 0; r < (filled ? rowRep : Math.min(rowRep, 1)); r++) sheet.grid.push(row.slice()); row = null; }
      else if (t === 'open' && (n === 'table:table-cell' || n === 'table:covered-table-cell') && row) {
        cell = { rep: Math.min(+a['table:number-columns-repeated'] || 1, 16384), type: a['office:value-type'], value: a['office:value'], date: a['office:date-value'] };
        text = '';
        if (self) { pushCell(); }
      } else if (t === 'close' && (n === 'table:table-cell' || n === 'table:covered-table-cell') && cell) pushCell();
      else if (t === 'open' && n === 'text:p' && cell) { if (inP++ && text) text += '\n'; }
      else if (t === 'close' && n === 'text:p') inP = Math.max(0, inP - 1);
      else if (t === 'text' && inP && cell) text += a;
    });
    function pushCell() {
      let v;
      if (cell.type === 'float' || cell.type === 'percentage' || cell.type === 'currency') v = +cell.value;
      else if (cell.type === 'date' && cell.date) { v = D.parseDate(cell.date); if (!dateCols.has(sheet)) dateCols.set(sheet, new Set()); dateCols.get(sheet).add(row.length); }   // fractions of a second and a zone kept; no zone: UTC
      else if (cell.type === 'boolean') v = /true/.test(cell.value || text) ? 1 : 0;
      else v = text;
      for (let k = 0; k < cell.rep; k++) row.push(v);
      cell = null;
    }
    const sheets = out.map(s => {
      // trailing empty cells repeated to the right edge of the sheet
      const grid = s.grid.map(r => { let n = r.length; while (n && r[n - 1] === '') n--; return r.slice(0, n); });
      const cols = gridToColumns(grid);
      for (const k of dateCols.get(s) || []) if (cols[k] && cols[k].type === 'num') cols[k].type = 'date';
      return { name: s.name, columns: cols };
    }).filter(s => s.columns.length);
    if (!sheets.length) throw new Error('The spreadsheet has no sheet with data.');
    return { sheets, warnings: [] };
  }
  register({ id: 'ods', name: 'OpenDocument spreadsheet (.ods)', extensions: ['ods'], binary: true,
    sniff: (head, name, bytes) => (bytes && BP.zip.isZip(bytes) && (/\.ods$/i.test(name) || /oasis\.opendocument\.spreadsheet/.test(head)) ? 0.95 : 0), parse: input => parseOds(input.bytes) });

  // ---------------------------------------------------------------- JSON
  function parseJson(text) {
    let j;
    try { j = JSON.parse(text); } catch (e) { throw new Error('This is not valid JSON (' + e.message + ').'); }
    if (j && j.format === 'blueplot-project') throw new Error('This is a BluePlot project: open it with Open project.');
    // BluePlot's own JSON export: { columns: [{ name, units, role, type, values }] }
    if (j && typeof j === 'object' && Array.isArray(j.columns) && j.columns.length && j.columns.every(c => c && typeof c === 'object' && Array.isArray(c.values))) {
      const cols = j.columns.map(c => col(String(c.name === undefined ? '' : c.name), c.values.map(v => (v === null ? '' : v)), { units: typeof c.units === 'string' ? c.units : '', role: D.ROLES.includes(c.role) ? c.role : 'Y', type: ['num', 'text', 'date'].includes(c.type) ? c.type : 'auto' }));
      return { sheets: [{ name: 'Sheet1', columns: finish(cols, { firstX: false }) }], warnings: [] };
    }
    const toCols = obj => finish(Object.keys(obj).map(k => col(k, Array.isArray(obj[k]) ? obj[k] : [obj[k]], { type: 'auto' })));
    if (Array.isArray(j)) {
      if (j.length && j.every(r => r && typeof r === 'object' && !Array.isArray(r))) {
        const keys = [];
        for (const r of j) for (const k of Object.keys(r)) if (!keys.includes(k)) keys.push(k);
        const o = {};
        for (const k of keys) o[k] = j.map(r => (r[k] === undefined || r[k] === null ? '' : r[k]));
        return { sheets: [{ name: 'Sheet1', columns: toCols(o) }], warnings: [] };
      }
      if (j.length && j.every(Array.isArray)) return { sheets: [{ name: 'Sheet1', columns: gridToColumns(j) }], warnings: [] };
      return { sheets: [{ name: 'Sheet1', columns: toCols({ value: j }) }], warnings: [] };
    }
    if (j && typeof j === 'object') {
      const arrays = Object.keys(j).filter(k => Array.isArray(j[k]));
      if (arrays.length) { const o = {}; for (const k of arrays) o[k] = j[k]; return { sheets: [{ name: 'Sheet1', columns: toCols(o) }], warnings: [] }; }
    }
    throw new Error('The JSON file holds no table: expected an array of rows or an object of columns.');
  }
  register({ id: 'json', name: 'JSON table', extensions: ['json'], sniff: (head, name) => (/^\s*[[{]/.test(head) ? (/\.json$/i.test(name) ? 0.9 : 0.4) : 0), parse: input => parseJson(input.text) });

  // ---------------------------------------------------------------- detection and import
  /** UTF-16 without a byte-order mark: zeros in every other byte of the start of the file. 'le', 'be' or ''. */
  function utf16(b) {
    const n = Math.min(b.length, 1024) & ~1;
    if (n < 8) return '';
    let even = 0, odd = 0;
    for (let i = 0; i < n; i += 2) { if (b[i] === 0) even++; if (b[i + 1] === 0) odd++; }
    return odd > 0.4 * n / 2 && even < 0.05 * n / 2 ? 'le' : even > 0.4 * n / 2 && odd < 0.05 * n / 2 ? 'be' : '';
  }
  /** Text of a file: UTF-8, UTF-16 (Excel's "Unicode text"), or Windows-1252 when the bytes are not valid UTF-8 (older
   *  files with é, µ, ° in one byte), so that no character turns into �. */
  function decodeText(b) {
    if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b.subarray(2));
    if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b.subarray(2));
    const u = utf16(b);
    if (u) return new TextDecoder('utf-16' + u).decode(b);
    if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) b = b.subarray(3);
    try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch (e) { return new TextDecoder('windows-1252').decode(b); }
  }
  const decoder = { decode: b => decodeText(b) };
  /** The format of a file: the importer with the highest sniff score (the extension adds 0.1). */
  function detect(name, bytes) {
    const head = decoder.decode(bytes.subarray(0, 65536));
    const ext = (/\.([^.]+)$/.exec(name || '') || [])[1];
    let best = null, bs = -1;
    for (const f of FORMATS) {
      let s = 0;
      try { s = f.sniff(head, name || '', bytes); } catch (e) { s = 0; }
      if (ext && f.extensions.includes(ext.toLowerCase())) s += 0.1;
      if (s > bs) { bs = s; best = f; }
    }
    return best;
  }
  /** Read a file into tables. opts.format forces a format; other options go to the importer (delimiter, comma,
   *  headerLines, skipRows). Gzip-compressed files are opened transparently. */
  function importBytes(name, bytes, opts) {
    opts = opts || {};
    let b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    if (BP.zip.isGzip(b)) { b = BP.zip.gunzip(b); name = String(name).replace(/\.gz$/i, ''); }
    const f = opts.format ? FORMATS.find(x => x.id === opts.format) : detect(name, b);
    if (!f) throw new Error('Unknown file type.');
    const input = { name, bytes: b, get text() { let t = decodeText(b); if (t.charCodeAt(0) === 0xfeff) t = t.slice(1); return t; } };
    const isUtf16 = (b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff) || !!utf16(b);
    if (!f.binary && !isUtf16 && b.length && b.subarray(0, Math.min(b.length, 4096)).filter(x => x === 0).length > 8 && !opts.format) throw new Error('This looks like a binary file that BluePlot cannot read.');
    const r = f.parse(input, opts);
    r.format = f.id; r.formatName = f.name;
    for (const s of r.sheets) if (!s.columns.length) r.warnings.push('Sheet ' + s.name + ' is empty.');
    return r;
  }

  // ---------------------------------------------------------------- export
  /** A sheet as delimited text. opts: delimiter (',' default), header: 'long' (long names, default) | 'short' |
   *  'none', units (true: a units row), comma (decimal comma), digits. */
  /** A number for export: every digit (the shortest text that reads back as the same number), not the column's display
   *  digits, unless `digits` is given; ±Infinity as text; dates as dates. */
  function exportText(c, v, digits) {
    if (typeof v !== 'number' || c.type === 'date') return D.cellText(c, v);
    if (isNaN(v)) return '';
    if (digits) return U.fmt(v, digits);
    return v === Infinity ? 'Infinity' : v === -Infinity ? '-Infinity' : String(v);
  }
  function toDelimited(sheet, opts) {
    opts = opts || {};
    const d = opts.delimiter || ',', n = D.rowCount(sheet), cols = opts.columns || sheet.columns;
    // quoted: the delimiter, quotes, line breaks, spaces at either end, and a first character that marks a comment
    const q = s => { s = String(s); return s.includes(d) || s.includes('"') || /[\r\n]/.test(s) || /^\s|\s$/.test(s) || /^\s*(#|!|%|\/\/|@|;)/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const num = (c, v) => { const t = exportText(c, v, opts.digits); return opts.comma && typeof v === 'number' && c.type !== 'date' ? t.replace('.', ',') : t; };
    const out = [];
    if (opts.header !== 'none') out.push(cols.map(c => q(opts.header === 'short' ? c.name : c.longName || c.name)).join(d));
    if (opts.units && cols.some(c => c.units)) out.push(cols.map(c => q(c.units || '')).join(d));
    for (let r = 0; r < n; r++) out.push(cols.map(c => q(r < c.data.length ? num(c, c.data[r]) : '')).join(d));
    return out.join('\n') + '\n';
  }
  const xesc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
  /** Sheets as an Excel workbook (.xlsx): row 1 long names, row 2 units when any column has units. */
  function toXlsx(sheets) {
    const files = [], names = [];
    sheets.forEach((s, k) => {
      const cols = s.columns, n = D.rowCount(s), units = cols.some(c => c.units), rows = [];
      const cell = (ci, ri, v, c) => {
        const r = U.colLetter(ci) + (ri + 1);
        if (typeof v === 'number') {
          if (isNaN(v)) return '';
          if (!isFinite(v)) return `<c r="${r}" t="inlineStr"><is><t>${v > 0 ? 'Infinity' : '-Infinity'}</t></is></c>`;   // a sheet has no infinity
          if (c && c.type === 'date') return `<c r="${r}" s="1"><v>${v / 86400000 + 25569}</v></c>`;
          return `<c r="${r}"><v>${v}</v></c>`;
        }
        if (v === '' || v === null || v === undefined) return '';
        return `<c r="${r}" t="inlineStr"><is><t xml:space="preserve">${xesc(v)}</t></is></c>`;
      };
      rows.push(`<row r="1">${cols.map((c, ci) => cell(ci, 0, c.longName || c.name)).join('')}</row>`);
      const off = units ? 2 : 1;
      if (units) rows.push(`<row r="2">${cols.map((c, ci) => cell(ci, 1, c.units || '')).join('')}</row>`);
      for (let r = 0; r < n; r++) rows.push(`<row r="${r + off + 1}">${cols.map((c, ci) => cell(ci, r + off, r < c.data.length ? c.data[r] : '', c)).join('')}</row>`);
      files.push({ name: `xl/worksheets/sheet${k + 1}.xml`, data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows.join('')}</sheetData></worksheet>` });
      // sheet names: at most 31 characters, unique regardless of case ("Data", "Data (2)"…)
      const base = String(s.name || 'Sheet' + (k + 1)).replace(/[[\]:*?/\\]/g, ' ').slice(0, 31) || 'Sheet' + (k + 1);
      let nm = base;
      for (let i = 2; names.some(x => x.toLowerCase() === nm.toLowerCase()); i++) { const suf = ' (' + i + ')'; nm = base.slice(0, 31 - suf.length) + suf; }
      names.push(nm);
    });
    files.unshift(
      { name: '[Content_Types].xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' + names.map((_, k) => `<Override PartName="/xl/worksheets/sheet${k + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') + '</Types>' },
      { name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
      { name: 'xl/workbook.xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' + names.map((nm, k) => `<sheet name="${xesc(nm)}" sheetId="${k + 1}" r:id="rId${k + 1}"/>`).join('') + '</sheets></workbook>' },
      { name: 'xl/_rels/workbook.xml.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + names.map((_, k) => `<Relationship Id="rId${k + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${k + 1}.xml"/>`).join('') + `<Relationship Id="rId${names.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
      { name: 'xl/styles.xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy-mm-dd hh:mm:ss"/></numFmts><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>' });
    return BP.zip.writeZip(files);
  }
  function toJson(sheet) {
    // empty cells are null, ±Infinity the texts "Infinity" and "-Infinity" (JSON has no infinity); reads back with Import
    const o = { columns: sheet.columns.map(c => ({ name: c.longName || c.name, units: c.units || undefined, role: c.role, type: c.type, values: c.data.map(v => (typeof v === 'number' && !isFinite(v) ? (isNaN(v) ? null : v > 0 ? 'Infinity' : '-Infinity') : v)) })) };
    return JSON.stringify(o, null, 1);
  }
  function toLatex(sheet, opts) {
    opts = opts || {};
    // backslashes first (the other escapes add backslashes of their own); a line break inside a cell becomes a space
    const cols = sheet.columns, n = D.rowCount(sheet), le = s => String(s).replace(/\\/g, '\u0000').replace(/([&%$#_{}])/g, '\\$1').replace(/~/g, '\\textasciitilde{}').replace(/\^/g, '\\textasciicircum{}').replace(/\u0000/g, '\\textbackslash{}').replace(/\r\n|\r|\n/g, ' ');
    const out = ['\\begin{tabular}{' + cols.map(c => (c.type === 'text' ? 'l' : 'r')).join('') + '}', '\\toprule',
      cols.map(c => le(c.longName || c.name) + (c.units ? ' (' + le(c.units) + ')' : '')).join(' & ') + ' \\\\', '\\midrule'];
    for (let r = 0; r < n; r++) out.push(cols.map(c => le(r < c.data.length ? exportText(c, c.data[r], opts.digits || c.digits) : '')).join(' & ') + ' \\\\');
    out.push('\\bottomrule', '\\end{tabular}');
    return out.join('\n') + '\n';
  }
  function toHtml(sheet) {
    const cols = sheet.columns, n = D.rowCount(sheet);
    const rows = ['<table>', '<thead><tr>' + cols.map(c => '<th>' + U.esc(D.colLabel(c)) + '</th>').join('') + '</tr></thead>', '<tbody>'];
    for (let r = 0; r < n; r++) rows.push('<tr>' + cols.map(c => '<td>' + U.esc(r < c.data.length ? exportText(c, c.data[r], c.digits) : '') + '</td>').join('') + '</tr>');
    rows.push('</tbody>', '</table>');
    return rows.join('\n');
  }
  /** Tab-separated text pasted from a spreadsheet program into rows of cell texts. A cell that holds a tab, a line break
   *  or a quote comes in quotes (as Excel and LibreOffice copy it): those are taken out, and the cell stays one cell. */
  function parseClipboard(text) {
    const t = String(text).replace(/\r\n?/g, '\n').replace(/\n$/, ''), rows = [];
    let row = [], cur = '', i = 0;
    while (i <= t.length) {
      if (t[i] === '"' && cur === '') {   // a quoted cell
        let j = i + 1;
        for (; j < t.length; j++) { if (t[j] === '"') { if (t[j + 1] === '"') { cur += '"'; j++; } else break; } else cur += t[j]; }
        if (j < t.length && (j + 1 === t.length || t[j + 1] === '\t' || t[j + 1] === '\n')) { i = j + 1; continue; }
        cur = '"' + t.slice(i + 1, j + 1); i = j + 1; continue;   // not a proper quoted cell: keep the text as it is
      }
      const c = t[i];
      if (c === undefined || c === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; i++; continue; }
      if (c === '\t') { row.push(cur); cur = ''; i++; continue; }
      cur += c; i++;
    }
    return rows;
  }

  const EXPORTS = [
    // the format sets the delimiter (an option with delimiter: undefined must not turn tabs into commas); CSV with a
    // decimal comma uses semicolons
    { id: 'csv', name: 'CSV (comma-separated)', ext: 'csv', mime: 'text/csv', write: (s, o) => toDelimited(s, Object.assign({}, o, { delimiter: (o && o.delimiter) || ',' })) },
    { id: 'tsv', name: 'Tab-separated text', ext: 'tsv', mime: 'text/tab-separated-values', write: (s, o) => toDelimited(s, Object.assign({}, o, { delimiter: '\t' })) },
    { id: 'txt', name: 'Text, space-separated', ext: 'txt', mime: 'text/plain', write: (s, o) => toDelimited(s, Object.assign({}, o, { delimiter: ' ' })) },
    { id: 'xlsx', name: 'Excel workbook (.xlsx)', ext: 'xlsx', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', binary: true, write: s => toXlsx([s]) },
    { id: 'json', name: 'JSON', ext: 'json', mime: 'application/json', write: s => toJson(s) },
    { id: 'tex', name: 'LaTeX table (booktabs)', ext: 'tex', mime: 'text/x-tex', write: (s, o) => toLatex(s, o) },
    { id: 'html', name: 'HTML table', ext: 'html', mime: 'text/html', write: s => toHtml(s) }
  ];

  BP.io = { FORMATS, register, detect, importBytes, decodeText, parseDelimited, parseXvg, parseMdout, parseNamd, parseXlsx, parseOds, parseJson, splitLine, records, sniffText, gridToColumns, xmlWalk,
    toDelimited, toXlsx, toJson, toLatex, toHtml, parseClipboard, EXPORTS };
})(typeof window !== 'undefined' ? (window.BP = window.BP || {}) : (globalThis.BP = globalThis.BP || {}));
