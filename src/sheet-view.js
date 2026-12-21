/* BlueMolPlot — the worksheet view (BP.SheetView): a grid with header rows (column name and role, long name, units,
 * comments, formula, a small preview of the values), only the visible rows and columns in the page, selection of
 * cells, rows and columns, editing in place, keyboard navigation, copy and paste, and sheet tabs. */
(function (BP) {
  'use strict';
  const { h, icon, clear } = BP.ui, D = BP.data, U = BP.util;
  const RH = 22, SPARK_H = 30, RN_W = 76, DEF_W = 104;
  const META = [['longName', 'Long Name'], ['units', 'Units'], ['comments', 'Comments']];

  function SheetView(app, book) {
    const self = { book, kind: 'book' };
    let sheet = book.sheets[book.activeSheet] || book.sheets[0];
    const sel = { type: 'cells', ar: 0, ac: 0, cr: 0, cc: 0, cols: null };
    let editor = null, lastRange = '', spark = app.prefs.sparklines !== false;

    // ---------------------------------------------------------------- elements
    const tools = h('div.vtools');
    const grid = h('div.grid', { tabIndex: 0 });
    const canvas = h('div.canvas');
    const hdr = h('div.hdr');
    const body = h('div.rows');
    canvas.append(hdr, body);
    grid.appendChild(canvas);
    const tabs = h('div.sheets');
    const el = h('div.book', tools, grid, tabs);
    self.el = el;

    const cols = () => sheet.columns;
    const width = c => c.width || DEF_W;
    const headerH = () => RH * (2 + META.length) + (spark ? SPARK_H : 0);
    const nRows = () => Math.max(D.rowCount(sheet) + 25, Math.ceil((grid.clientHeight || 600) / RH) + 2);
    const colX = () => { const xs = [RN_W]; for (const c of cols()) xs.push(xs[xs.length - 1] + width(c)); return xs; };

    // ---------------------------------------------------------------- toolbar
    function buildTools() {
      clear(tools);
      const roleSel = h('select', { title: 'Column designation (what the selected columns are used for when plotting)', onchange: () => {
        const ids = selectedCols().map(c => c.id);
        if (!ids.length) return;
        app.commit('Set column role', () => { for (const c of cols()) if (ids.includes(c.id)) c.role = roleSel.value; });
      } }, D.ROLES.map(r => h('option', { value: r }, D.ROLE_NAMES[r])));
      const cur = cols()[sel.cc];
      if (cur) roleSel.value = cur.role;
      tools.append(
        h('button.mini', { title: 'Add a column at the end', onclick: () => app.commit('Add column', () => { D.addColumn(sheet, {}); }) }, icon('i-plus'), 'Column'),
        h('button.mini', { title: 'Set the values of the current column from a formula (F(x))', onclick: () => app.setColumnValues(book, sheet, cols()[sel.cc]) }, icon('i-fx'), 'Set values'),
        h('span.lbl', 'Role'), roleSel,
        h('span.sep'),
        h('button.mini.icon', { title: 'Sort the sheet by the current column, ascending', onclick: () => sortBy(false) }, icon('i-sort')),
        h('button.mini', { title: 'Sort the sheet by the current column, descending', onclick: () => sortBy(true) }, '↓'),
        h('button.mini', { title: 'Descriptive statistics of the selected columns', onclick: () => app.run('statsColumns') }, icon('i-stats'), 'Stats'),
        h('button.mini', { title: 'Plot the selected columns', onclick: e => app.plotMenu(e.currentTarget) }, icon('i-graph'), 'Plot'),
        h('span.sep'),
        h('button.mini' + (spark ? '.on' : ''), { title: 'Show small previews of the column values', onclick: () => { spark = !spark; app.prefs.sparklines = spark; app.savePrefs(); render(); } }, 'Previews')
      );
    }
    function sortBy(desc) {
      const c = cols()[sel.cc];
      if (!c) return;
      app.commit('Sort by ' + c.name, () => { D.sortSheet(sheet, [{ col: c, desc }]); });
    }

    // ---------------------------------------------------------------- selection
    const rect = () => ({ r0: Math.min(sel.ar, sel.cr), r1: Math.max(sel.ar, sel.cr), c0: Math.min(sel.ac, sel.cc), c1: Math.max(sel.ac, sel.cc) });
    function isSelCol(ci) { if (sel.type === 'cols') return sel.cols ? sel.cols.includes(ci) : ci >= rect().c0 && ci <= rect().c1; if (sel.type === 'all') return true; return false; }
    function isSel(r, ci) {
      if (sel.type === 'all') return true;
      if (sel.type === 'cols') return isSelCol(ci);
      const R = rect();
      if (sel.type === 'rows') return r >= R.r0 && r <= R.r1;
      return r >= R.r0 && r <= R.r1 && ci >= R.c0 && ci <= R.c1;
    }
    /** The columns the selection covers (whole columns, or the columns of the selected cells). */
    function selectedCols() {
      if (sel.type === 'all' || sel.type === 'rows') return cols().slice();
      if (sel.type === 'cols' && sel.cols) return sel.cols.map(i => cols()[i]).filter(Boolean);
      const R = rect();
      return cols().slice(R.c0, R.c1 + 1);
    }
    /** Row range of the selection (null = all rows). */
    function selectedRows() {
      if (sel.type === 'cols' || sel.type === 'all') return null;
      const R = rect();
      return [R.r0, R.r1];
    }
    self.selection = () => ({ book: book.id, sheet: sheet.id, cols: selectedCols().map(c => c.id), rows: selectedRows(), type: sel.type, cur: cols()[sel.cc] ? cols()[sel.cc].id : null });
    self.sheet = () => sheet;
    self.currentColumn = () => cols()[sel.cc] || null;
    function setSel(type, ar, ac, cr, cc, list) {
      Object.assign(sel, { type, ar, ac, cr: cr === undefined ? ar : cr, cc: cc === undefined ? ac : cc, cols: list || null });
      paintSel();
      app.selectionChanged(self);
    }
    self.selectColumns = ids => { const idx = ids.map(id => cols().findIndex(c => c.id === id)).filter(i => i >= 0); if (idx.length) setSel('cols', 0, idx[0], 0, idx[idx.length - 1], idx); };

    // ---------------------------------------------------------------- rendering
    function cellEl(c, r, ci) {
      const v = c.data[r], txt = r < c.data.length ? D.cellText(c, v) : '';
      const cls = 'c' + (c.type === 'text' || typeof v === 'string' ? ' txt' : '') + (c.formula ? ' f' : '') + (isSel(r, ci) ? ' sel' : '') + (r === sel.cr && ci === sel.cc ? ' cur' : '');
      const d = document.createElement('div');
      d.className = cls; d.style.width = width(c) + 'px'; d.textContent = txt; d.dataset.r = r; d.dataset.c = ci;
      return d;
    }
    function sparkSvg(c) {
      const v = D.numbers(c), n = v.length;
      if (!n || c.type === 'text') return null;
      const step = Math.max(1, Math.floor(n / 160)), pts = [];
      let lo = Infinity, hi = -Infinity;
      for (let i = 0; i < n; i += step) if (isFinite(v[i])) { lo = Math.min(lo, v[i]); hi = Math.max(hi, v[i]); }
      if (!(hi >= lo)) return null;
      for (let i = 0, k = 0; i < n; i += step, k++) if (isFinite(v[i])) pts.push((k / Math.max(1, Math.ceil(n / step) - 1) * 100).toFixed(1) + ',' + (24 - (hi > lo ? (v[i] - lo) / (hi - lo) : 0.5) * 22).toFixed(1));
      const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      s.setAttribute('viewBox', '0 0 100 26'); s.setAttribute('preserveAspectRatio', 'none');
      const p = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
      p.setAttribute('points', pts.join(' ')); p.setAttribute('fill', 'none'); p.setAttribute('stroke', 'var(--accent)'); p.setAttribute('stroke-width', '1.2'); p.setAttribute('vector-effect', 'non-scaling-stroke');
      s.appendChild(p);
      return s;
    }
    function visibleCols() {
      const xs = colX(), L = grid.scrollLeft, R = L + (grid.clientWidth || 1200);
      let c0 = 0, c1 = cols().length - 1;
      while (c0 < cols().length - 1 && xs[c0 + 1] < L) c0++;
      while (c1 > c0 && xs[c1] > R) c1--;
      return { c0, c1, xs };
    }
    function renderHeader(vc) {
      clear(hdr);
      const C = cols(), spacer = w => { const d = document.createElement('div'); d.style.width = w + 'px'; d.style.flex = 'none'; return d; };
      const line = (cls, corner, fn, height) => {
        const row = h('div.hrow.' + cls);
        if (height) row.style.height = height + 'px';
        row.appendChild(h('div.c.corner', { style: { width: RN_W + 'px', height: (height || RH) + 'px' } }, corner));
        row.appendChild(spacer(vc.xs[vc.c0] - RN_W));
        for (let ci = vc.c0; ci <= vc.c1 && ci < C.length; ci++) {
          const c = C[ci], d = h('div.c', { style: { width: width(c) + 'px', height: (height || RH) + 'px' } });
          d.dataset.c = ci;
          fn(d, c, ci);
          row.appendChild(d);
        }
        hdr.appendChild(row);
      };
      line('names', '', (d, c, ci) => {
        d.append(c.name, h('span.role.r-' + c.role, '(' + (c.role === 'none' ? '–' : c.role === 'label' ? 'L' : c.role) + ')'));
        if (isSelCol(ci)) d.classList.add('sel');
        d.title = D.colLabel(c) + ' · ' + D.ROLE_NAMES[c.role] + (c.type !== 'num' ? ' · ' + c.type : '') + '\nClick to select, double-click for the column properties, drag the edge to resize';
        const rz = h('div.colrz');
        BP.ui.dragger(rz, () => width(c), (dx, dy, w0) => { c.width = Math.max(36, Math.round(w0 + dx)); render(); }, () => app.markDirty());
        rz.addEventListener('click', e => e.stopPropagation());
        d.appendChild(rz);
      });
      for (const [k, label] of META) line('meta', label, (d, c) => { d.textContent = c[k] || ''; d.dataset.meta = k; d.title = c[k] || ''; });
      line('fx', 'F(x)=', (d, c) => { d.textContent = c.formula || ''; d.dataset.meta = 'formula'; d.title = c.formula ? 'Formula: ' + c.formula + ' (double-click to change)' : 'Double-click to set the values from a formula'; });
      if (spark) line('spark', 'Preview', (d, c) => { const s = sparkSvg(c); if (s) d.appendChild(s); }, SPARK_H);
    }
    function renderRows(force) {
      const top = grid.scrollTop, hH = headerH(), first = Math.max(0, Math.floor((top) / RH) - 3), count = Math.ceil((grid.clientHeight || 600) / RH) + 6;
      const vc = visibleCols(), key = first + ':' + count + ':' + vc.c0 + ':' + vc.c1;
      if (!force && key === lastRange) return;
      lastRange = key;
      renderHeader(vc);
      clear(body);
      const C = cols(), n = Math.min(nRows(), first + count), frag = document.createDocumentFragment();
      for (let r = first; r < n; r++) {
        const row = document.createElement('div');
        row.className = 'row';
        row.style.top = (hH + r * RH) + 'px';
        const rn = document.createElement('div');
        rn.className = 'c rn' + (sel.type === 'rows' && r >= rect().r0 && r <= rect().r1 ? ' sel' : '') + (sel.type === 'all' ? ' sel' : '');
        rn.style.width = RN_W + 'px'; rn.textContent = r + 1; rn.dataset.r = r; rn.dataset.rn = '1';
        row.appendChild(rn);
        const sp = document.createElement('div'); sp.style.width = (vc.xs[vc.c0] - RN_W) + 'px'; sp.style.flex = 'none';
        row.appendChild(sp);
        for (let ci = vc.c0; ci <= vc.c1 && ci < C.length; ci++) row.appendChild(cellEl(C[ci], r, ci));
        frag.appendChild(row);
      }
      body.appendChild(frag);
    }
    function paintSel() {
      for (const d of body.querySelectorAll('.c')) {
        if (d.dataset.rn) { const r = +d.dataset.r; d.classList.toggle('sel', sel.type === 'all' || (sel.type === 'rows' && r >= rect().r0 && r <= rect().r1)); continue; }
        const r = +d.dataset.r, ci = +d.dataset.c;
        d.classList.toggle('sel', isSel(r, ci));
        d.classList.toggle('cur', r === sel.cr && ci === sel.cc);
      }
      for (const d of hdr.querySelectorAll('.hrow.names .c[data-c]')) d.classList.toggle('sel', isSelCol(+d.dataset.c));
      const roleSel = tools.querySelector('select');
      const c = cols()[sel.cc];
      if (roleSel && c) roleSel.value = c.role;
    }
    function render() {
      sheet = book.sheets[book.activeSheet] || book.sheets[0];
      canvas.style.height = (headerH() + nRows() * RH) + 'px';
      const xs = colX();
      canvas.style.width = (xs[xs.length - 1] + 60) + 'px';
      hdr.style.width = canvas.style.width;
      buildTools();
      renderRows(true);
      renderTabs();
      if (sel.cc >= cols().length) setSel('cells', sel.cr, Math.max(0, cols().length - 1));
    }
    self.render = render;
    grid.addEventListener('scroll', () => { if (editor) commitEdit(); renderRows(false); });
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => { if (grid.clientHeight) renderRows(false); }).observe(grid);

    // ---------------------------------------------------------------- sheet tabs
    function renderTabs() {
      clear(tabs);
      book.sheets.forEach((s, i) => {
        const b = h('button.sh' + (i === book.activeSheet ? '.on' : ''), { type: 'button', title: 'Double-click to rename; right-click for more' }, s.name);
        b.addEventListener('click', () => { if (book.activeSheet !== i) { book.activeSheet = i; resetSel(); render(); app.selectionChanged(self); } });
        b.addEventListener('dblclick', () => renameSheet(i));
        b.addEventListener('contextmenu', e => { e.preventDefault(); BP.ui.contextMenu(e.clientX, e.clientY, [
          { label: 'Rename…', act: () => renameSheet(i) },
          { label: 'Duplicate', act: () => app.commit('Duplicate sheet', () => { const c = JSON.parse(JSON.stringify(s)); c.id = U.uid('s'); c.name = s.name + ' copy'; c.columns.forEach(col => { col.id = U.uid('c'); }); book.sheets.splice(i + 1, 0, c); book.activeSheet = i + 1; }) },
          { label: 'Move left', disabled: i === 0, act: () => app.commit('Move sheet', () => { book.sheets.splice(i - 1, 0, book.sheets.splice(i, 1)[0]); book.activeSheet = i - 1; }) },
          { label: 'Move right', disabled: i === book.sheets.length - 1, act: () => app.commit('Move sheet', () => { book.sheets.splice(i + 1, 0, book.sheets.splice(i, 1)[0]); book.activeSheet = i + 1; }) },
          { sep: true },
          { label: 'Delete sheet', disabled: book.sheets.length < 2, act: () => app.deleteSheet(book, i) }
        ]); });
        tabs.appendChild(b);
      });
      tabs.appendChild(h('button.add', { type: 'button', title: 'Add a sheet', onclick: () => app.commit('Add sheet', () => { const names = new Set(book.sheets.map(s => s.name)); let k = book.sheets.length + 1; while (names.has('Sheet' + k)) k++; book.sheets.push(D.newSheet('Sheet' + k)); book.activeSheet = book.sheets.length - 1; }) }, '+'));
      tabs.appendChild(h('span.info', D.rowCount(sheet) + ' rows × ' + cols().length + ' columns'));
    }
    async function renameSheet(i) {
      const v = await BP.ui.promptBox('Rename sheet', 'Name', book.sheets[i].name);
      if (v && v.trim()) app.commit('Rename sheet', () => { book.sheets[i].name = v.trim(); });
    }
    function resetSel() { Object.assign(sel, { type: 'cells', ar: 0, ac: 0, cr: 0, cc: 0, cols: null }); }

    // ---------------------------------------------------------------- mouse
    let dragging = null;
    function hit(e) {
      const t = e.target.closest('.c');
      if (!t || !canvas.contains(t)) return null;
      if (t.dataset.rn) return { kind: 'rn', r: +t.dataset.r };
      if (t.closest('.hrow')) { if (t.dataset.c === undefined) return { kind: 'corner' }; return { kind: t.closest('.hrow.names') ? 'colhead' : 'meta', c: +t.dataset.c, meta: t.dataset.meta, el: t }; }
      return { kind: 'cell', r: +t.dataset.r, c: +t.dataset.c, el: t };
    }
    grid.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      const k = hit(e);
      if (!k || e.target.classList.contains('colrz')) return;
      if (editor && e.target === editor) return;
      if (editor) commitEdit();
      grid.focus({ preventScroll: true });
      if (k.kind === 'cell') {
        if (e.shiftKey) setSel(sel.type === 'cols' ? 'cells' : 'cells', sel.ar, sel.ac, k.r, k.c);
        else setSel('cells', k.r, k.c);
        dragging = 'cells';
      } else if (k.kind === 'colhead') {
        if (e.ctrlKey || e.metaKey) {
          const list = sel.type === 'cols' ? (sel.cols || range(rect().c0, rect().c1)).slice() : [];
          const at = list.indexOf(k.c);
          if (at >= 0) list.splice(at, 1); else list.push(k.c);
          list.sort((a, b) => a - b);
          if (list.length) setSel('cols', 0, list[0], 0, k.c, list);
        } else if (e.shiftKey && sel.type === 'cols') setSel('cols', 0, sel.ac, 0, k.c, range(Math.min(sel.ac, k.c), Math.max(sel.ac, k.c)));
        else setSel('cols', 0, k.c, 0, k.c, [k.c]);
        dragging = 'cols';
      } else if (k.kind === 'rn') {
        if (e.shiftKey && sel.type === 'rows') setSel('rows', sel.ar, 0, k.r, sel.cc);
        else setSel('rows', k.r, 0, k.r, sel.cc);
        dragging = 'rows';
      } else if (k.kind === 'corner') setSel('all', 0, 0, 0, 0);
      else if (k.kind === 'meta') { setSel('cols', 0, k.c, 0, k.c, [k.c]); }
    });
    const range = (a, b) => { const o = []; for (let i = a; i <= b; i++) o.push(i); return o; };
    grid.addEventListener('pointermove', e => {
      if (!dragging || !(e.buttons & 1)) { dragging = null; return; }
      const k = hit(e);
      if (!k) return;
      if (dragging === 'cells' && k.kind === 'cell' && (k.r !== sel.cr || k.c !== sel.cc)) { sel.cr = k.r; sel.cc = k.c; paintSel(); app.selectionChanged(self); }
      if (dragging === 'cols' && k.kind === 'colhead' && k.c !== sel.cc) { sel.cc = k.c; sel.cols = range(Math.min(sel.ac, k.c), Math.max(sel.ac, k.c)); paintSel(); app.selectionChanged(self); }
      if (dragging === 'rows' && k.kind === 'rn' && k.r !== sel.cr) { sel.cr = k.r; paintSel(); app.selectionChanged(self); }
    });
    window.addEventListener('pointerup', () => { dragging = null; });
    grid.addEventListener('dblclick', e => {
      const k = hit(e);
      if (!k) return;
      if (k.kind === 'cell') startEdit(k.r, k.c, null);
      else if (k.kind === 'colhead') app.columnProperties(book, sheet, cols()[k.c]);
      else if (k.kind === 'meta' && k.meta === 'formula') app.setColumnValues(book, sheet, cols()[k.c]);
      else if (k.kind === 'meta') startMetaEdit(k.c, k.meta, k.el);
    });
    grid.addEventListener('contextmenu', e => {
      const k = hit(e);
      if (!k) return;
      e.preventDefault();
      if (k.kind === 'colhead' || k.kind === 'meta') { if (!isSelCol(k.c)) setSel('cols', 0, k.c, 0, k.c, [k.c]); app.columnMenu(e.clientX, e.clientY, self); }
      else if (k.kind === 'rn') { if (!(sel.type === 'rows' && k.r >= rect().r0 && k.r <= rect().r1)) setSel('rows', k.r, 0); rowMenu(e.clientX, e.clientY); }
      else if (k.kind === 'cell') { if (!isSel(k.r, k.c)) setSel('cells', k.r, k.c); cellMenu(e.clientX, e.clientY); }
    });
    function rowMenu(x, y) {
      const R = rect();
      BP.ui.contextMenu(x, y, [
        { label: 'Insert ' + (R.r1 - R.r0 + 1) + ' row' + (R.r1 > R.r0 ? 's' : '') + ' above', act: () => app.commit('Insert rows', () => D.insertRows(sheet, R.r0, R.r1 - R.r0 + 1)) },
        { label: 'Delete row' + (R.r1 > R.r0 ? 's ' + (R.r0 + 1) + '–' + (R.r1 + 1) : ' ' + (R.r0 + 1)), act: () => app.commit('Delete rows', () => { D.deleteRows(sheet, R.r0, R.r1 - R.r0 + 1); D.recalc(sheet); }) },
        { sep: true },
        { label: 'Copy', kbd: 'Ctrl+C', act: () => copySel() }
      ]);
    }
    function cellMenu(x, y) {
      BP.ui.contextMenu(x, y, [
        { label: 'Copy', kbd: 'Ctrl+C', act: () => copySel() },
        { label: 'Cut', kbd: 'Ctrl+X', act: () => { copySel(); clearSel(); } },
        { label: 'Paste', kbd: 'Ctrl+V', act: () => pasteFromClipboard() },
        { label: 'Clear', kbd: 'Del', act: () => clearSel() },
        { sep: true },
        { label: 'Fill down (copy the first value)', act: () => fillDown() },
        { label: 'Fill with a series…', act: () => app.run('fillSeries') },
        { sep: true },
        { label: 'Plot the selection', items: app.plotItems() },
        { label: 'Statistics of the selection', act: () => app.run('statsColumns') }
      ]);
    }

    // ---------------------------------------------------------------- editing
    function cellPos(r, ci) { const xs = colX(); return { x: xs[ci], y: headerH() + r * RH, w: width(cols()[ci]) }; }
    function startEdit(r, ci, initial) {
      const c = cols()[ci];
      if (!c) return;
      ensureVisible(r, ci);
      const p = cellPos(r, ci);
      editor = h('input.editor', { type: 'text', spellcheck: false, value: initial !== null && initial !== undefined ? initial : D.cellText(c, c.data[r]) });
      Object.assign(editor.style, { left: p.x + 'px', top: p.y + 'px', width: Math.max(p.w, 120) + 'px' });
      editor.dataset.r = r; editor.dataset.c = ci;
      editor.addEventListener('keydown', e => {
        if (e.key === 'Enter') { e.preventDefault(); commitEdit(); move(1, 0); }
        else if (e.key === 'Tab') { e.preventDefault(); commitEdit(); move(0, e.shiftKey ? -1 : 1); }
        else if (e.key === 'Escape') { e.preventDefault(); cancelEdit(); }
        else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && initial !== null) { e.preventDefault(); commitEdit(); move(e.key === 'ArrowDown' ? 1 : -1, 0); }
        e.stopPropagation();
      });
      editor.addEventListener('blur', () => { if (editor) commitEdit(); });
      canvas.appendChild(editor);
      editor.focus();
      if (initial === null || initial === undefined) editor.select(); else editor.setSelectionRange(editor.value.length, editor.value.length);
    }
    function commitEdit() {
      if (!editor) return;
      const ed = editor, r = +ed.dataset.r, ci = +ed.dataset.c, meta = ed.dataset.meta, val = ed.value;
      editor = null;
      ed.remove();
      const c = cols()[ci];
      if (!c) return;
      if (meta) { if ((c[meta] || '') !== val) app.commit('Edit ' + meta, () => { c[meta] = val; }); grid.focus({ preventScroll: true }); return; }
      const old = D.cellText(c, c.data[r]);
      if (old === val) { grid.focus({ preventScroll: true }); return; }
      app.commit('Edit cell', () => {
        if (c.formula) { app.note('The formula of column ' + c.name + ' was removed, because a value was typed in it.'); c.formula = ''; }
        if (c.type === 'num' && val.trim() && isNaN(U.parseNum(val, app.prefs.comma)) && !/^nan$/i.test(val.trim()) && D.rowCount(sheet) === 0) D.setType(c, 'text');
        D.setCell(c, r, val, app.prefs.comma);
        D.recalc(sheet);
      });
      grid.focus({ preventScroll: true });
    }
    function cancelEdit() { if (!editor) return; const ed = editor; editor = null; ed.remove(); grid.focus({ preventScroll: true }); }
    function startMetaEdit(ci, meta, cellEl2) {
      const c = cols()[ci], xs = colX(), rowIdx = 1 + META.findIndex(m => m[0] === meta);
      editor = h('input.editor', { type: 'text', spellcheck: false, value: c[meta] || '' });
      Object.assign(editor.style, { left: xs[ci] + 'px', top: (grid.scrollTop + rowIdx * RH) + 'px', width: Math.max(width(c), 150) + 'px', zIndex: 20 });
      editor.dataset.c = ci; editor.dataset.meta = meta;
      editor.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); commitEdit(); } else if (e.key === 'Escape') { e.preventDefault(); cancelEdit(); } e.stopPropagation(); });
      editor.addEventListener('blur', () => { if (editor) commitEdit(); });
      canvas.appendChild(editor);
      editor.focus(); editor.select();
      void cellEl2;
    }
    function ensureVisible(r, ci) {
      const p = cellPos(r, ci), hH = headerH();
      if (p.y - hH < grid.scrollTop) grid.scrollTop = p.y - hH;
      else if (p.y + RH > grid.scrollTop + grid.clientHeight) grid.scrollTop = p.y + RH - grid.clientHeight;
      if (p.x - RN_W < grid.scrollLeft) grid.scrollLeft = p.x - RN_W;
      else if (p.x + p.w > grid.scrollLeft + grid.clientWidth) grid.scrollLeft = p.x + p.w - grid.clientWidth;
      renderRows(false);
    }
    function move(dr, dc, extend) {
      const nr = Math.max(0, sel.cr + dr), nc = Math.max(0, Math.min(cols().length - 1, sel.cc + dc));
      if (extend) { sel.type = sel.type === 'cols' ? 'cols' : 'cells'; sel.cr = nr; sel.cc = nc; if (sel.type === 'cols') sel.cols = range(Math.min(sel.ac, nc), Math.max(sel.ac, nc)); }
      else Object.assign(sel, { type: 'cells', ar: nr, ac: nc, cr: nr, cc: nc, cols: null });
      ensureVisible(nr, nc);
      paintSel();
      app.selectionChanged(self);
    }
    function clearSel() {
      const C = selectedCols(), rows = selectedRows();
      app.commit('Clear', () => {
        for (const c of C) {
          if (c.formula) c.formula = '';
          if (!rows) c.data = [];
          else for (let r = rows[0]; r <= Math.min(rows[1], c.data.length - 1); r++) c.data[r] = c.type === 'text' ? '' : NaN;
          D.trimTail(c);
        }
        D.recalc(sheet);
      });
    }
    function fillDown() {
      const R = rect(), C = cols().slice(R.c0, R.c1 + 1);
      app.commit('Fill down', () => { for (const c of C) { const v = c.data[R.r0]; for (let r = R.r0 + 1; r <= R.r1; r++) { while (c.data.length <= r) c.data.push(c.type === 'text' ? '' : NaN); c.data[r] = v; } } D.recalc(sheet); });
    }

    // ---------------------------------------------------------------- clipboard
    function selText() {
      const C = selectedCols(), rows = selectedRows(), n = rows ? rows[1] - rows[0] + 1 : C.reduce((m, c) => Math.max(m, c.data.length), 0), r0 = rows ? rows[0] : 0;
      const lines = [];
      if (!rows && C.some(c => c.longName || c.units)) { lines.push(C.map(c => c.longName || c.name).join('\t')); if (C.some(c => c.units)) lines.push(C.map(c => c.units || '').join('\t')); }
      for (let r = r0; r < r0 + n; r++) lines.push(C.map(c => (r < c.data.length ? (typeof c.data[r] === 'number' && c.type !== 'date' ? (isNaN(c.data[r]) ? '' : String(+c.data[r].toPrecision(15))) : D.cellText(c, c.data[r])) : '')).join('\t'));
      return lines.join('\n');
    }
    function copySel() {
      const t = selText();
      const nav = navigator.clipboard;
      if (nav && nav.writeText) nav.writeText(t).then(() => BP.ui.status('Copied ' + t.split('\n').length + ' rows'), () => fallbackCopy(t));
      else fallbackCopy(t);
    }
    function fallbackCopy(t) { const ta = h('textarea', { value: t, style: { position: 'fixed', left: '-9999px' } }); document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); } catch (e) { /* ignore */ } ta.remove(); grid.focus({ preventScroll: true }); }
    function pasteText(text) {
      const rowsIn = BP.io.parseClipboard(text);
      if (!rowsIn.length) return;
      const startR = sel.type === 'cols' || sel.type === 'all' ? 0 : rect().r0, startC = sel.type === 'rows' || sel.type === 'all' ? 0 : rect().c0;
      app.commit('Paste', () => {
        let rows = rowsIn;
        // a header line (text over numbers) pasted at the top of empty columns becomes the long names
        const isNumRow = r => r.every(s => s.trim() === '' || !isNaN(U.parseNum(s, app.prefs.comma)));
        let names = null;
        if (startR === 0 && rows.length > 1 && !isNumRow(rows[0]) && isNumRow(rows[1])) { names = rows[0]; rows = rows.slice(1); }
        const width2 = rows.reduce((m, r) => Math.max(m, r.length), 0);
        while (cols().length < startC + width2) D.addColumn(sheet, {});
        for (let k = 0; k < width2; k++) {
          const c = cols()[startC + k];
          if (c.formula) c.formula = '';
          if (names && names[k] && !c.longName) c.longName = names[k].trim();
          const vals = rows.map(r => r[k] === undefined ? '' : r[k]);
          if (c.type === 'num' && c.data.length === 0 && D.detectType(vals) !== 'num') D.setType(c, D.detectType(vals));
          vals.forEach((v, i) => D.setCell(c, startR + i, v, app.prefs.comma));
        }
        D.recalc(sheet);
      });
      BP.ui.status('Pasted ' + rowsIn.length + ' rows');
    }
    async function pasteFromClipboard() {
      try { const t = await navigator.clipboard.readText(); pasteText(t); }
      catch (e) { BP.ui.toast('Use Ctrl+V (⌘V) in the sheet to paste: the clipboard can only be read that way here.'); }
    }
    grid.addEventListener('copy', e => { if (editor) return; e.preventDefault(); e.clipboardData.setData('text/plain', selText()); BP.ui.status('Copied'); });
    grid.addEventListener('cut', e => { if (editor) return; e.preventDefault(); e.clipboardData.setData('text/plain', selText()); clearSel(); });
    grid.addEventListener('paste', e => { if (editor) return; e.preventDefault(); pasteText(e.clipboardData.getData('text/plain')); });

    // ---------------------------------------------------------------- keyboard
    grid.addEventListener('keydown', e => {
      if (editor) return;
      const ctrl = e.ctrlKey || e.metaKey, page = Math.max(1, Math.floor(grid.clientHeight / RH) - 2);
      const k = e.key;
      if (k === 'ArrowDown') { e.preventDefault(); move(ctrl ? Math.max(0, (cols()[sel.cc] ? cols()[sel.cc].data.length - 1 : 0) - sel.cr) : 1, 0, e.shiftKey); }
      else if (k === 'ArrowUp') { e.preventDefault(); move(ctrl ? -sel.cr : -1, 0, e.shiftKey); }
      else if (k === 'ArrowRight') { e.preventDefault(); move(0, ctrl ? cols().length : 1, e.shiftKey); }
      else if (k === 'ArrowLeft') { e.preventDefault(); move(0, ctrl ? -cols().length : -1, e.shiftKey); }
      else if (k === 'PageDown') { e.preventDefault(); move(page, 0, e.shiftKey); }
      else if (k === 'PageUp') { e.preventDefault(); move(-page, 0, e.shiftKey); }
      else if (k === 'Home') { e.preventDefault(); if (ctrl) move(-sel.cr, -sel.cc, e.shiftKey); else move(0, -sel.cc, e.shiftKey); }
      else if (k === 'End') { e.preventDefault(); move(ctrl ? D.rowCount(sheet) - 1 - sel.cr : 0, cols().length - 1 - sel.cc, e.shiftKey); }
      else if (k === 'Enter' || k === 'F2') { e.preventDefault(); if (k === 'Enter' && e.shiftKey) move(-1, 0); else if (k === 'Enter' && sel.type !== 'cells') move(1, 0); else startEdit(sel.cr, sel.cc, null); }
      else if (k === 'Tab') { e.preventDefault(); move(0, e.shiftKey ? -1 : 1); }
      else if (k === 'Delete' || k === 'Backspace') { e.preventDefault(); clearSel(); }
      else if (ctrl && (k === 'a' || k === 'A')) { e.preventDefault(); setSel('all', 0, 0, 0, 0); }
      else if (ctrl && k === 'd') { e.preventDefault(); fillDown(); }
      else if (!ctrl && !e.altKey && k.length === 1) { e.preventDefault(); if (sel.type !== 'cells') { Object.assign(sel, { type: 'cells', ar: sel.cr, ac: sel.cc, cols: null }); paintSel(); } startEdit(sel.cr, sel.cc, k); }
    });

    self.focus = () => grid.focus({ preventScroll: true });
    self.copy = copySel;
    self.paste = pasteFromClipboard;
    self.clear = clearSel;
    self.selectAll = () => setSel('all', 0, 0, 0, 0);
    self.onShow = () => { lastRange = ''; render(); };
    self.onResize = () => renderRows(true);
    self.selectedColumns = selectedCols;
    self.selectedRows = selectedRows;
    self.goTo = (r, ci) => { setSel('cells', r, ci); ensureVisible(r, ci); };
    self.destroy = () => {};
    // values under the selection, for the status bar
    self.selectionStats = () => {
      const C = selectedCols(), rows = selectedRows(), vals = [];
      for (const c of C) { if (c.type === 'text') continue; const v = D.numbers(c), a = rows ? rows[0] : 0, b = rows ? Math.min(rows[1], v.length - 1) : v.length - 1; for (let r = a; r <= b; r++) if (isFinite(v[r])) vals.push(v[r]); }
      if (vals.length < 2) return null;
      let s = 0, mn = Infinity, mx = -Infinity;
      for (const v of vals) { s += v; mn = Math.min(mn, v); mx = Math.max(mx, v); }
      const m = s / vals.length;
      let ss = 0; for (const v of vals) ss += (v - m) * (v - m);
      return { n: vals.length, sum: s, mean: m, sd: Math.sqrt(ss / (vals.length - 1)), min: mn, max: mx };
    };
    render();
    return self;
  }

  BP.SheetView = SheetView;
})(typeof window !== 'undefined' ? (window.BP = window.BP || {}) : (globalThis.BP = globalThis.BP || {}));
