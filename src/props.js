/* BlueMolPlot — the properties panel (BP.props): what the selection is, and its settings. Worksheet columns, sheets
 * and books; graph pages, layers, axes, plots and annotations; matrices. Every change is one undoable step. */
(function (BP) {
  'use strict';
  const { h, icon, clear } = BP.ui, D = BP.data, G = BP.graph, U = BP.util, PT = () => BP.plottypes;
  const XY_FAMILY = ['line', 'scatter', 'linesymbol', 'spline', 'step', 'stem', 'area', 'column', 'bar'];
  const DIST_FAMILY = ['histogram', 'kde', 'ecdf', 'qq'];
  const CAT_FAMILY = ['box', 'violin', 'interval'];
  const MAP_FAMILY = ['heatmap', 'contour'];

  let app = null;
  const commit = (label, fn) => app.commit(label, fn);

  // ---------------------------------------------------------------- field builders
  function sec(title, key, ...kids) {
    const folded = app.prefs.folded && app.prefs.folded[key];
    const s = h('div.psec' + (folded ? '.folded' : ''), { dataSec: key });
    const head = h('h3', title, icon('i-chev', 'chev'));
    head.addEventListener('click', () => { s.classList.toggle('folded'); app.prefs.folded = app.prefs.folded || {}; app.prefs.folded[key] = s.classList.contains('folded'); app.savePrefs(); });
    s.append(head, h('div.pbody', kids));
    return s;
  }
  const row = (label, ...ctl) => h('div.pf', h('label', { title: label }, label), ctl.length > 1 ? h('div.inl', ctl) : ctl[0]);
  function text(label, get, set, o) {
    o = o || {};
    const inp = h(o.area ? 'textarea' : 'input', { type: 'text', value: get() === undefined || get() === null ? '' : get(), placeholder: o.placeholder || '', spellcheck: false, title: o.title || '' });
    inp.addEventListener('change', () => commit(o.what || label, () => set(inp.value)));
    if (!o.area) inp.addEventListener('keydown', e => { if (e.key === 'Enter') inp.blur(); });
    return row(label, inp);
  }
  function numInput(get, set, what, o) {
    o = o || {};
    const v = get();
    const inp = h('input', { type: 'number', step: o.step || 'any', min: o.min, max: o.max, value: v === undefined || v === null || (typeof v === 'number' && !isFinite(v)) ? '' : +(+v).toPrecision(10), placeholder: o.placeholder || '', title: o.title || '' });
    inp.addEventListener('change', () => { const t = inp.value.trim(); const x = t === '' ? null : U.parseNum(t); if (t !== '' && !isFinite(x)) return; commit(what, () => set(x)); });
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') inp.blur(); });
    return inp;
  }
  const num = (label, get, set, o) => row(label, numInput(get, set, label, o));
  function sel(label, options, get, set, o) {
    const s = h('select', { title: (o && o.title) || '' }, options.map(x => { const [v, l] = Array.isArray(x) ? x : [x, x]; return h('option', { value: v }, l); }));
    s.value = get() === undefined || get() === null ? '' : String(get());
    s.addEventListener('change', () => commit(label, () => set(s.value)));
    return row(label, s);
  }
  function chk(label, get, set) {
    const c = h('input', { type: 'checkbox', checked: !!get() });
    c.addEventListener('change', () => commit(label, () => set(c.checked)));
    return h('label.pchk', c, label);
  }
  function inlineChk(label, get, set) {
    const c = h('input', { type: 'checkbox', checked: !!get() });
    c.addEventListener('change', () => commit(label, () => set(c.checked)));
    return h('label', c, label);
  }
  function color(label, get, set, autoColor) {
    const v = get(), inp = h('input', { type: 'color', value: /^#[0-9a-f]{6}$/i.test(v || '') ? v : (autoColor || '#1f77b4') });
    inp.addEventListener('change', () => commit(label, () => set(inp.value)));
    const kids = [inp];
    if (autoColor !== undefined) {
      const auto = h('input', { type: 'checkbox', checked: !v });
      auto.addEventListener('change', () => commit(label, () => set(auto.checked ? '' : inp.value)));
      kids.push(h('label', auto, 'Automatic'));
    }
    return row(label, ...kids);
  }
  const btn = (label, fn, title, cls) => h('button.btn.small' + (cls || ''), { type: 'button', title: title || '', onclick: fn }, label);
  const note = (t, err) => h('div.pnote' + (err ? '.err' : ''), t);

  // ---------------------------------------------------------------- worksheets
  function bookProps(view) {
    const book = view.book, sheet = view.sheet(), c = view.currentColumn(), out = [];
    if (c) {
      const st = c.type !== 'text' ? BP.stats.describe(Array.from(D.numbers(c))) : null;
      out.push(sec('Column ' + c.name, 'col',
        text('Short name', () => c.name, v => { const t = v.trim(); if (t && !sheet.columns.some(x => x !== c && x.name === t) && /^[A-Za-z_][\w]*$/.test(t)) c.name = t; else app.note('A short name must be unique and made of letters, digits and _ (starting with a letter).'); }, { what: 'Rename column' }),
        text('Long name', () => c.longName, v => { c.longName = v; }),
        text('Units', () => c.units, v => { c.units = v; }, { placeholder: 'e.g. mV, s, kJ/mol' }),
        text('Comments', () => c.comments, v => { c.comments = v; }),
        sel('Role', D.ROLES.map(r => [r, D.ROLE_NAMES[r]]), () => c.role, v => { c.role = v; }),
        sel('Type', [['num', 'Numbers'], ['text', 'Text'], ['date', 'Date and time']], () => c.type, v => { D.setType(c, v); }),
        num('Digits shown', () => c.digits || null, v => { c.digits = v > 0 ? Math.min(17, Math.round(v)) : 0; }, { min: 1, max: 17, step: 1, placeholder: 'auto' }),
        text('Formula F(x)', () => c.formula, v => { c.formula = v.trim(); const r = D.recalc(sheet); if (r.errors[c.name]) app.note('Formula of ' + c.name + ': ' + r.errors[c.name]); }, { area: true, what: 'Set formula', placeholder: 'e.g. sin(A) * 2, B/max(B), i' }),
        h('div.pbtns', btn('Formula help…', () => app.formulaHelp()), btn('Recalculate', () => commit('Recalculate', () => D.recalc(sheet)))),
        st && st.n ? h('div.pnote', 'N = ' + st.n + (st.missing ? ' (+' + st.missing + ' empty)' : '') + ' · mean ' + BP.ui.num(st.mean) + ' · SD ' + BP.ui.num(st.sd) + ' · min ' + BP.ui.num(st.min) + ' · max ' + BP.ui.num(st.max)) : null));
    }
    out.push(sec('Sheet', 'sheet',
      text('Name', () => sheet.name, v => { if (v.trim()) sheet.name = v.trim(); }),
      h('div.pnote', D.rowCount(sheet) + ' rows × ' + sheet.columns.length + ' columns'),
      h('div.pbtns', btn('Add column', () => commit('Add column', () => D.addColumn(sheet, {}))), btn('Transpose', () => app.run('transpose')), btn('Filter rows…', () => app.run('filterRows')))));
    out.push(sec('Workbook', 'book',
      text('Name', () => book.name, v => { if (v.trim()) book.name = v.trim(); }, { what: 'Rename book' }),
      text('Title', () => book.title, v => { book.title = v; }),
      text('Comments', () => book.comments, v => { book.comments = v; }, { area: true })));
    return out;
  }

  // ---------------------------------------------------------------- graphs
  function graphProps(view) {
    const g = view.graph, s = view.selected || {}, out = [];
    const li = s.layer !== undefined && s.layer >= 0 ? s.layer : g.activeLayer || 0, L = g.layers[li];
    const pg = g.page;
    // page
    out.push(sec('Page', 'page',
      text('Name', () => g.name, v => { if (v.trim()) g.name = v.trim(); }, { what: 'Rename graph' }),
      text('Title', () => g.title, v => { g.title = v; }, { title: 'A title over the whole page' }),
      sel('Size', [['', 'Custom']].concat(G.PAGE_PRESETS.map(p => [p.id, p.name])), () => (G.PAGE_PRESETS.find(p => p.w === pg.width && p.h === pg.height) || { id: '' }).id, v => { const p = G.PAGE_PRESETS.find(q => q.id === v); if (p) { pg.width = p.w; pg.height = p.h; } }),
      row('Width × height', numInput(() => pg.width, v => { if (v > 10) pg.width = Math.min(1000, v); }, 'Page width', { title: 'Width in mm' }), h('span.dim', '×'), numInput(() => pg.height, v => { if (v > 10) pg.height = Math.min(1000, v); }, 'Page height', { title: 'Height in mm' }), h('span.dim', 'mm')),
      sel('Theme', Object.entries(G.THEMES).map(([k, t]) => [k, t.name]), () => pg.theme, v => G.applyTheme(g, v)),
      sel('Colours', Object.entries(BP.draw.PALETTE_NAMES), () => pg.palette, v => { pg.palette = v; }),
      sel('Font', [['sans', 'Sans-serif (Helvetica)'], ['serif', 'Serif (Times)'], ['mono', 'Monospace (Courier)']], () => pg.font, v => { pg.font = v; }),
      num('Font size (pt)', () => pg.fontSize, v => { if (v >= 4 && v <= 72) pg.fontSize = v; }, { min: 4, max: 72, step: 0.5 }),
      num('Line scale', () => pg.lineScale, v => { if (v > 0.05 && v <= 10) pg.lineScale = v; }, { min: 0.1, max: 10, step: 0.1, title: 'Multiplies every line width' }),
      color('Background', () => pg.bg === 'none' ? '' : pg.bg, v => { pg.bg = v || 'none'; }, '#ffffff'),
      h('div.pnote', 'Background “Automatic” = transparent.')));
    if (!L) return out;
    // layer
    const lkids = [h('div.pnote', 'Layer ' + (li + 1) + ' of ' + g.layers.length + ' · ' + ({ xy: 'XY', polar: 'polar', ternary: 'ternary', pie: 'pie', radar: 'radar', '3d': '3D' }[L.type] || L.type))];
    lkids.push(text('Title', () => L.title, v => { L.title = v; }));
    lkids.push(chk('Show the legend', () => L.legend.show, v => { L.legend.show = v; }));
    if (L.legend.show) {
      lkids.push(sel('Legend position', [['auto', 'Best corner'], ['tr', 'Top right'], ['tl', 'Top left'], ['br', 'Bottom right'], ['bl', 'Bottom left'], ['top', 'Above the frame'], ['bottom', 'Below the frame'], ['right', 'Right, outside'], ['custom', 'Where it was dragged']], () => L.legend.pos, v => { L.legend.pos = v; }));
      lkids.push(row('Legend', numInput(() => L.legend.cols, v => { L.legend.cols = Math.max(1, Math.min(10, Math.round(v || 1))); }, 'Legend columns', { min: 1, max: 10, step: 1, title: 'Columns' }), h('span.dim', 'cols'), inlineChk('Frame', () => L.legend.frame, v => { L.legend.frame = v; }), inlineChk('Always', () => L.legend.always, v => { L.legend.always = v; })));
    }
    if (L.type === 'xy') {
      if (L.plots.some(p => p.type === 'column' || p.type === 'bar')) lkids.push(sel('Bars', [['group', 'Side by side'], ['stack', 'Stacked'], ['percent', 'Stacked to 100 %'], ['overlap', 'Overlapping']], () => L.barMode, v => { L.barMode = v; }));
      if (L.plots.some(p => p.type === 'area')) lkids.push(sel('Areas', [['overlap', 'Overlapping'], ['stack', 'Stacked'], ['percent', 'Stacked to 100 %']], () => L.areaMode, v => { L.areaMode = v; }));
      lkids.push(row('Offset per plot', numInput(() => L.offset.dx, v => { L.offset.dx = v || 0; }, 'X offset', { title: 'Horizontal shift of each plot (points), for waterfall plots' }), numInput(() => L.offset.dy, v => { L.offset.dy = v || 0; }, 'Y offset', { title: 'Vertical shift of each plot (points), for waterfall plots' }), h('span.dim', 'pt')));
      lkids.push(sel('Frame', [['', 'As the theme'], ['true', 'Box'], ['false', 'Axes only']], () => (L.frame === null || L.frame === undefined ? '' : String(L.frame)), v => { L.frame = v === '' ? null : v === 'true'; }));
      lkids.push(color('Plot area', () => L.bg || '', v => { L.bg = v || null; }, '#ffffff'));
      if (PT().needsColorbar(app.project, L)) lkids.push(row('Colour scale', inlineChk('Show', () => L.colorbar.show !== false, v => { L.colorbar.show = v; })), text('Scale title', () => L.colorbar.title, v => { L.colorbar.title = v; }));
    }
    if (L.type === '3d') {
      lkids.push(row('View (az, el)', numInput(() => L.view3d.az, v => { L.view3d.az = v || 0; }, 'Azimuth'), numInput(() => L.view3d.el, v => { L.view3d.el = Math.max(-90, Math.min(90, v || 0)); }, 'Elevation'), h('span.dim', '°')));
      lkids.push(row('Projection', inlineChk('Perspective', () => L.view3d.persp, v => { L.view3d.persp = v; }), numInput(() => L.view3d.zoom || 1, v => { L.view3d.zoom = Math.max(0.2, Math.min(5, v || 1)); }, 'Zoom', { title: 'Zoom' })));
      lkids.push(row('Colour scale', inlineChk('Show', () => L.colorbar.show !== false, v => { L.colorbar.show = v; })));
      lkids.push(note('Drag the box to turn it (pointer or pan tool); Shift + wheel zooms.'));
    }
    if (g.layers.length > 1 || L.frameRect) {
      const fr = k => numInput(() => (L.frameRect ? +L.frameRect[k].toFixed(3) : null), v => { L.frameRect = L.frameRect || { x: 0.13, y: 0.05, w: 0.82, h: 0.8 }; if (v !== null) L.frameRect[k] = Math.max(0, Math.min(1, v)); }, 'Frame ' + k, { step: 0.01, placeholder: 'auto', title: 'Frame ' + { x: 'left', y: 'top', w: 'width', h: 'height' }[k] + ' (fraction of the page)' });
      lkids.push(row('Frame left, top', fr('x'), fr('y')), row('Width, height', fr('w'), fr('h')));
    }
    lkids.push(h('div.pbtns', btn('Rescale', () => view.rescale(li), 'Fit the axes to the data'), btn('Add data…', () => app.addDataToGraph(g, li)), btn('Add text', () => commit('Add text', () => { L.annotations.push({ id: U.uid('a'), type: 'text', coords: 'frame', x: 0.05, y: 0.92, text: 'Text' }); })), g.layers.length > 1 ? btn('Delete layer', () => commit('Delete layer', () => { g.layers.splice(li, 1); g.activeLayer = 0; view.select(null); }), '', '.danger') : null));
    out.push(sec('Layer', 'layer', lkids));
    // axes
    if (['xy', '3d', 'polar', 'ternary'].includes(L.type)) out.push(axesSection(view, L, s));
    // plots
    out.push(plotsSection(view, g, L, li, s));
    // annotations
    const anns = L.annotations.map((a, i) => ({ a, i, page: false })).concat(g.annotations.map((a, i) => ({ a, i, page: true })));
    if (anns.length) out.push(annotationsSection(view, g, L, li, anns, s));
    return out;
  }

  function axesSection(view, L, s) {
    const keys = L.type === '3d' ? ['x', 'y', 'z'] : L.type === 'ternary' ? ['x', 'y', 'y2'] : L.type === 'polar' ? ['y'] : ['x', 'y', 'y2'];
    const names = L.type === 'ternary' ? { x: 'A (top)', y: 'B (left)', y2: 'C (right)' } : L.type === 'polar' ? { y: 'Radius' } : { x: 'X', y: 'Y', y2: 'Right Y', z: 'Z' };
    let cur = s.kind === 'axis' && keys.includes(s.axis) ? s.axis : app.propsAxis && keys.includes(app.propsAxis) ? app.propsAxis : keys[0];
    const wrap = h('div');
    const tabs = h('div.ptabs', keys.map(k => h('button' + (k === cur ? '.on' : ''), { type: 'button', onclick: () => { app.propsAxis = k; cur = k; fill(); } }, names[k])));
    function fill() {
      for (const b of tabs.children) b.classList.toggle('on', b.textContent === names[cur]);
      L.axes.z = L.axes.z || G.newAxis();
      const a = L.axes[cur];
      clear(wrap);
      if (L.type === 'ternary') { wrap.append(text('Title', () => a.title, v => { a.title = v; }, { what: 'Axis title' }), note('The corners are named after these titles (or the columns).')); return; }
      wrap.append(
        cur === 'y2' ? chk('Show the right Y axis', () => a.show !== false && (a.show || L.plots.some(p => p.axis === 'y2')), v => { a.show = v; }) : chk('Show the axis', () => a.show !== false, v => { a.show = v; }),
        text('Title', () => a.title, v => { a.title = v; }, { what: 'Axis title', title: 'Rich text: x^{2}, CO_{2}, \\alpha, \\Delta, \\circ' }),
        a.title ? color('Title colour', () => a.titleColor || '', v => { a.titleColor = v || null; }, a.color || '#1a1a1a') : null,
        a.title ? num('Title size (pt)', () => a.titleSize || null, v => { a.titleSize = v > 0 ? v : null; }, { placeholder: 'as the page' }) : null,
        row('Range', inlineChk('Automatic', () => a.auto, v => { a.auto = v; })),
        row('From … to', numInput(() => a.min, v => { if (v !== null) { a.min = v; a.auto = false; } }, 'Axis minimum'), numInput(() => a.max, v => { if (v !== null) { a.max = v; a.auto = false; } }, 'Axis maximum')),
        L.type === 'xy' || L.type === 'polar' ? sel('Scale', Object.entries(G.SCALE_NAMES), () => a.scale, v => { a.scale = v; a.auto = true; }) : null,
        row('Ticks every', numInput(() => a.step || null, v => { a.step = v > 0 ? v : 0; }, 'Major tick step', { placeholder: 'auto' }), h('span.dim', 'minor'), numInput(() => a.minor, v => { a.minor = Math.max(0, Math.min(9, Math.round(v || 0))); }, 'Minor ticks', { step: 1, min: 0, max: 9 })),
        L.type === 'xy' ? sel('Tick marks', [['', 'As the theme'], ['out', 'Outside'], ['in', 'Inside'], ['both', 'Across'], ['none', 'None']], () => a.ticks || '', v => { a.ticks = v || null; }) : null,
        L.type === 'xy' ? row('Break', numInput(() => (isFinite(a.breakFrom) ? a.breakFrom : null), v => { a.breakFrom = v; }, 'Break from', { placeholder: 'none', title: 'Values from here…' }), h('span.dim', 'to'),
          numInput(() => (isFinite(a.breakTo) ? a.breakTo : null), v => { a.breakTo = v; }, 'Break to', { placeholder: 'none', title: '…to here are left out' }), h('span.dim', 'at'),
          numInput(() => (isFinite(a.breakAt) ? Math.round(a.breakAt * 100) : null), v => { a.breakAt = v === null ? null : Math.max(10, Math.min(90, v)) / 100; }, 'Break position', { placeholder: '50', title: 'Where the break sits on the axis (%)', step: 5 })) : null,
        sel('Number format', [['auto', 'Automatic'], ['dec', 'Decimal'], ['sci', 'Scientific (1.5E3)'], ['pow10', 'Powers of ten (1.5×10³)'], ['eng', 'Engineering (1.5k)'], ['percent', 'Percent'], ['date', 'Date and time']], () => a.format, v => { a.format = v; }),
        a.format === 'dec' || a.format === 'sci' ? num('Decimals', () => a.digits, v => { a.digits = Math.max(0, Math.min(10, Math.round(v || 0))); }, { step: 1, min: 0, max: 10 }) : null,
        row('Grid', inlineChk('Major', () => (a.grid === null || a.grid === undefined ? G.themeOf(view.graph).grid : a.grid), v => { a.grid = v; }), inlineChk('Minor', () => a.minorGrid, v => { a.minorGrid = v; })),
        L.type === 'xy' ? row('Options', inlineChk('Reverse', () => a.reverse, v => { a.reverse = v; }), inlineChk('Labels', () => a.labels !== false, v => { a.labels = v; }), inlineChk('Include 0', () => a.zero, v => { a.zero = v; })) : null,
        L.type === 'xy' && cur !== 'y2' ? sel('Opposite side', [['', 'As the theme'], ['true', 'Ticks there too'], ['false', 'Nothing']], () => (a.opposite === null || a.opposite === undefined ? '' : String(a.opposite)), v => { a.opposite = v === '' ? null : v === 'true'; }) : null,
        L.type === 'xy' ? color('Axis colour', () => a.color || '', v => { a.color = v || null; }, '#1a1a1a') : null
      );
    }
    fill();
    return sec('Axes', 'axes', tabs, wrap);
  }

  function plotsSection(view, g, L, li, s) {
    const list = h('div.plist');
    const env = { palette: BP.draw.PALETTES[g.page.palette] || BP.draw.PALETTES.default };
    let curId = s.kind === 'plot' && s.layer === li ? s.id : (L.plots[0] && L.plots[0].id);
    L.plots.forEach((p, i) => {
      const colr = p.style.color || env.palette[i % env.palette.length];
      const item = h('div.pitem' + (p.id === curId ? '.on' : '') + (p.visible === false ? '.off' : ''),
        h('button.eye', { type: 'button', title: p.visible === false ? 'Show' : 'Hide', onclick: e => { e.stopPropagation(); commit(p.visible === false ? 'Show plot' : 'Hide plot', () => { p.visible = p.visible === false; }); } }, icon(p.visible === false ? 'i-eye-off' : 'i-eye')),
        h('span.sw', { style: { background: colr } }),
        h('span.nm', { title: PT().plotName(app.project, p) }, PT().plotName(app.project, p)),
        h('span.ty', (PT().TYPES[p.type] || { name: p.type }).name.replace(/ \(.*\)$/, '')));
      item.addEventListener('click', () => view.select({ kind: 'plot', layer: li, id: p.id }));
      list.appendChild(item);
    });
    const p = L.plots.find(q => q.id === curId);
    const kids = [list];
    if (!L.plots.length) kids.push(note('No plots in this layer yet: use “Add data…”.'));
    if (p) {
      const i = L.plots.indexOf(p);
      kids.push(h('div.pbtns',
        btn('↑', () => commit('Move plot', () => { if (i > 0) { L.plots.splice(i - 1, 0, L.plots.splice(i, 1)[0]); } }), 'Move up (drawn earlier)'),
        btn('↓', () => commit('Move plot', () => { if (i < L.plots.length - 1) L.plots.splice(i + 1, 0, L.plots.splice(i, 1)[0]); }), 'Move down (drawn later, on top)'),
        btn('Data…', () => editPlotData(g, L, p), 'Change the columns of this plot'),
        btn('Remove', () => commit('Remove plot', () => { L.plots.splice(i, 1); view.select({ kind: 'layer', layer: li }); }), '', '.danger')));
      kids.push(plotEditor(view, g, L, p, env.palette[i % env.palette.length]));
    }
    return sec('Plots', 'plots', kids);
  }

  /** The style settings of one plot. */
  function plotEditor(view, g, L, p, autoColor) {
    const T = PT().TYPES[p.type] || {}, st = p.style, d = p.data || {}, out = h('div');
    const S = (k, v) => { if (v === '' || v === null || v === undefined) delete st[k]; else st[k] = v; };
    const eff = PT().style(p, st.color || autoColor, { ls: 1 });
    const family = XY_FAMILY.includes(p.type) ? XY_FAMILY : DIST_FAMILY.includes(p.type) ? DIST_FAMILY : CAT_FAMILY.includes(p.type) ? CAT_FAMILY : MAP_FAMILY.includes(p.type) ? MAP_FAMILY : p.type === 'pie' || p.type === 'doughnut' ? ['pie', 'doughnut'] : p.type === 'scatter3d' || p.type === 'line3d' ? ['scatter3d', 'line3d'] : [p.type];
    out.append(
      text('Name', () => p.name, v => { p.name = v; }, { placeholder: PT().plotName(app.project, Object.assign({}, p, { name: '' })), what: 'Rename plot' }),
      family.length > 1 ? sel('Type', family.map(t => [t, PT().TYPES[t].name]), () => p.type, v => { p.type = v; }) : h('div.pnote', T.name || p.type),
      dataNote(p));
    if (L.type === 'xy' && !['heatmap', 'contour'].includes(p.type)) out.appendChild(sel('Axis', [['y', 'Left Y'], ['y2', 'Right Y']], () => p.axis || 'y', v => { p.axis = v; if (v === 'y2') L.axes.y2.show = true; }));
    const hasLine = ['line', 'linesymbol', 'spline', 'step', 'function', 'scatter', 'area', 'band', 'kde', 'ecdf', 'line3d', 'polar', 'radar', 'ternary'].includes(p.type);
    const hasSym = ['scatter', 'linesymbol', 'line', 'spline', 'step', 'stem', 'bubble', 'cscatter', 'qq', 'scatter3d', 'line3d', 'polar', 'radar', 'ternary', 'interval', 'box', 'violin'].includes(p.type);
    if (!['pie', 'doughnut', 'heatmap', 'contour', 'surface', 'bar3d'].includes(p.type)) out.appendChild(color('Colour', () => st.color || '', v => S('color', v), autoColor));
    if (hasLine) {
      out.append(
        row('Line', h('select', { onchange: e => commit('Line style', () => S('lineStyle', e.target.value)) }, ['solid', 'dash', 'dot', 'dashdot', 'longdash', 'shortdash', 'none'].map(v => h('option', { value: v, selected: eff.lineStyle === v }, v === 'none' ? 'no line' : v))),
          numInput(() => eff.lineWidth, v => S('lineWidth', v === null ? '' : Math.max(0, Math.min(20, v))), 'Line width', { step: 0.1, min: 0, title: 'Width (pt)' })));
      if (['line', 'linesymbol', 'scatter', 'spline', 'step'].includes(p.type)) out.appendChild(sel('Connect', [['straight', 'Straight'], ['spline', 'Spline (smooth)'], ['stepH', 'Steps, horizontal first'], ['stepV', 'Steps, vertical first'], ['stepMid', 'Steps, centred']], () => eff.connect, v => S('connect', v)));
      if (p.type === 'scatter') out.appendChild(chk('Connect the points', () => st.connectScatter, v => { S('connectScatter', v || ''); if (v && (!st.lineStyle || st.lineStyle === 'none')) st.lineStyle = 'solid'; }));
    }
    if (hasSym) {
      out.append(row('Symbol', h('select', { onchange: e => commit('Symbol', () => S('symbol', e.target.value)) }, [['none', 'none']].concat(BP.draw.SYMBOLS.map(k => [k, BP.draw.SYMBOL_NAMES[k]])).map(([v, l]) => h('option', { value: v, selected: eff.symbol === v }, l))),
        numInput(() => eff.symbolSize, v => S('symbolSize', v === null ? '' : Math.max(0.5, Math.min(60, v))), 'Symbol size', { step: 0.5, min: 0.5, title: 'Size (pt)' })),
        row('Symbol fill', h('select', { onchange: e => commit('Symbol fill', () => S('symbolFill', e.target.value)) }, [['solid', 'Solid'], ['hollow', 'Hollow']].map(([v, l]) => h('option', { value: v, selected: eff.symbolFill === v }, l))), inlineChk('Edge', () => eff.edge !== false, v => S('edge', v ? '' : false))),
        color('Symbol colour', () => st.symbolColor || '', v => S('symbolColor', v), st.color || autoColor || '#1f77b4'));
    }
    if (['line', 'linesymbol', 'spline', 'step', 'area', 'kde', 'function'].includes(p.type)) out.appendChild(row('Fill under', inlineChk('Fill', () => p.type === 'area' || st.fillArea, v => S('fillArea', v || '')), numInput(() => eff.fillOpacity, v => S('fillOpacity', v === null ? '' : Math.max(0, Math.min(1, v))), 'Fill opacity', { step: 0.05, min: 0, max: 1, title: 'Opacity of the fill (0–1)' })));
    if (['line', 'linesymbol', 'scatter', 'spline', 'step', 'stem', 'column', 'bar', 'bubble', 'cscatter', 'polar', 'scatter3d'].includes(p.type) || p.type === 'band')
      out.appendChild(row('Opacity', numInput(() => eff.opacity, v => S('opacity', v === null ? '' : Math.max(0.05, Math.min(1, v))), 'Opacity', { step: 0.05, min: 0.05, max: 1 })));
    if (d.yErr || d.xErr) out.appendChild(row('Error bars', numInput(() => eff.errCap, v => S('errCap', v === null ? '' : Math.max(0, v)), 'Cap width', { step: 0.5, min: 0, title: 'Cap half-width (pt)' }), inlineChk('Plus only', () => st.errPlusOnly, v => S('errPlusOnly', v || ''))));
    if (['column', 'bar', 'floating'].includes(p.type)) out.append(
      num('Bar width', () => eff.barWidth, v => S('barWidth', v === null ? '' : Math.max(0.05, Math.min(1, v))), { step: 0.05, min: 0.05, max: 1, title: 'Fraction of the space between categories' }),
      row('Bars', inlineChk('Outline', () => eff.edge !== false, v => S('edge', v ? '' : false)), inlineChk('Colour by point', () => st.colorByPoint, v => S('colorByPoint', v || ''))),
      num('Baseline', () => eff.baseline, v => S('baseline', v === null ? '' : v)));
    if (['line', 'linesymbol', 'scatter', 'column', 'bar', 'stem'].includes(p.type)) out.appendChild(row('Value labels', inlineChk('Show', () => st.labels, v => S('labels', v || '')), numInput(() => st.labelSize || null, v => S('labelSize', v === null ? '' : Math.max(3, Math.min(40, v))), 'Label size', { placeholder: 'auto', title: 'Size (pt)' })));
    if (p.type === 'histogram') out.append(
      row('Bins', numInput(() => st.bins || null, v => S('bins', v > 0 ? Math.round(v) : ''), 'Number of bins', { step: 1, min: 1, placeholder: 'auto', title: 'Number of bins' }), numInput(() => st.binWidth || null, v => S('binWidth', v > 0 ? v : ''), 'Bin width', { placeholder: 'width', title: 'Bin width (instead of a number of bins)' })),
      sel('Automatic bins', [['fd', 'Freedman–Diaconis'], ['sturges', 'Sturges'], ['scott', 'Scott'], ['sqrt', 'Square root']], () => st.binMethod || 'fd', v => S('binMethod', v)),
      sel('Heights', [['count', 'Counts'], ['percent', 'Percent'], ['probability', 'Probability'], ['density', 'Density']], () => eff.normalize, v => S('normalize', v)),
      row('Options', inlineChk('Cumulative', () => st.cumulative, v => S('cumulative', v || '')), inlineChk('Distribution curve', () => st.curve, v => S('curve', v || ''))),
      st.curve ? sel('Curve', Object.entries(BP.stats.DIST).map(([k, v]) => [k, v.name]), () => st.curveDist || 'normal', v => S('curveDist', v)) : null);
    if (p.type === 'box') out.append(sel('Whiskers', [['iqr', '1.5 × IQR (Tukey)'], ['minmax', 'Minimum to maximum'], ['p5', '5 % to 95 %'], ['p10', '10 % to 90 %'], ['sd', 'Mean ± SD']], () => eff.whisker, v => S('whisker', v)),
      row('Show', inlineChk('Mean', () => eff.mean, v => S('mean', v ? '' : false)), inlineChk('Outliers', () => eff.outliers, v => S('outliers', v ? '' : false)), inlineChk('Points', () => st.showPoints, v => S('showPoints', v || ''))));
    if (p.type === 'violin') out.appendChild(chk('Show the points', () => st.showPoints, v => S('showPoints', v || '')));
    if (p.type === 'interval') out.append(sel('Interval', [['sd', 'Mean ± SD'], ['se', 'Mean ± SE'], ['ci', 'Mean ± 95 % CI']], () => st.interval || 'sd', v => S('interval', v)), chk('Show the points', () => eff.showPoints, v => S('showPoints', v ? '' : false)));
    if (CAT_FAMILY.includes(p.type)) out.appendChild(num('Box width', () => st.boxWidth || 0.8, v => S('boxWidth', v === null ? '' : Math.max(0.1, Math.min(1, v))), { step: 0.05 }));
    if (p.type === 'kde') out.appendChild(num('Bandwidth', () => st.bandwidth || null, v => S('bandwidth', v > 0 ? v : ''), { placeholder: 'Silverman' }));
    if (p.type === 'bubble') out.appendChild(num('Size scale', () => eff.sizeScale, v => S('sizeScale', v > 0 ? v : ''), { step: 0.1 }));
    if (p.type === 'vector') out.appendChild(num('Length scale', () => st.vectorScale || 1, v => S('vectorScale', v > 0 ? v : ''), { step: 0.1 }));
    if (p.type === 'pie' || p.type === 'doughnut') out.append(sel('Slice labels', [['percent', 'Percent'], ['value', 'Value'], ['none', 'None']], () => st.pieLabels || 'percent', v => S('pieLabels', v)),
      num('Start angle (°)', () => st.startAngle || 0, v => S('startAngle', v || '')), p.type === 'doughnut' ? num('Hole', () => st.hole || 0.5, v => S('hole', v === null ? '' : Math.max(0, Math.min(0.95, v))), { step: 0.05 }) : null);
    if (T.colormapped || p.type === 'scatter3d') {
      const cm = h('div.cmap', { style: { background: 'linear-gradient(90deg,' + [0, 0.25, 0.5, 0.75, 1].map(t => BP.draw.mapColor(eff.colormap, t, 0, 1)).join(',') + ')' } });
      if (p.type === 'scatter3d') out.appendChild(row('Colour', inlineChk('By Z value', () => st.colorByZ, v => S('colorByZ', v || '')), inlineChk('Drop lines', () => st.drop, v => S('drop', v || ''))));
      out.append(sel('Colour map', Object.entries(BP.draw.MAP_NAMES).flatMap(([k, n]) => [[k, n], [k + '_r', n + ', reversed']]), () => eff.colormap, v => S('colormap', v)), cm,
        row('Colour range', numInput(() => st.zmin, v => S('zmin', v === null ? '' : v), 'Colour minimum', { placeholder: 'auto' }), numInput(() => st.zmax, v => S('zmax', v === null ? '' : v), 'Colour maximum', { placeholder: 'auto' })));
      if (p.type === 'contour') out.append(num('Levels', () => eff.levels, v => S('levels', v > 1 ? Math.min(100, Math.round(v)) : ''), { step: 1, min: 2 }),
        row('Draw', inlineChk('Filled', () => eff.contourFill !== false, v => S('contourFill', v ? '' : false)), inlineChk('Lines', () => eff.contourLines !== false, v => S('contourLines', v ? '' : false))),
        color('Line colour', () => st.lineColor || '', v => S('lineColor', v), '#000000'));
      if (p.type === 'heatmap') out.appendChild(row('Cells', inlineChk('Smooth', () => st.smooth, v => S('smooth', v || '')), inlineChk('Steps', () => st.levelsDiscrete, v => S('levelsDiscrete', v || '')), numInput(() => eff.levels, v => S('levels', v > 1 ? Math.round(v) : ''), 'Steps', { step: 1, min: 2, title: 'Number of colour steps' })));
      if (p.type === 'heatmap' && p.data.matrix && (D.win(app.project, p.data.matrix) || {}).picture) out.append(row('Picture', inlineChk('Its own colours', () => st.trueColor !== false, v => S('trueColor', v ? '' : false))));
      if (p.type === 'bar3d') out.append(num('Bar width', () => eff.barWidth, v => S('barWidth', v === null ? '' : Math.max(0.05, Math.min(1, v))), { step: 0.05, min: 0.05, max: 1, title: 'Fraction of the spacing of the bars' }), row('Bars', inlineChk('Edges', () => eff.mesh !== false, v => S('mesh', v ? '' : false))));
      if (p.type === 'surface') out.append(row('Surface', inlineChk('Mesh', () => eff.mesh !== false, v => S('mesh', v ? '' : false)), inlineChk('Shading', () => st.shade !== false, v => S('shade', v ? '' : false))), num('Resolution', () => st.resolution || 64, v => S('resolution', v > 4 ? Math.min(200, Math.round(v)) : ''), { step: 1, title: 'Largest number of cells along a side' }));
      if (d.x && d.y && d.z && (MAP_FAMILY.includes(p.type) || p.type === 'surface')) out.append(num('Grid points', () => st.gridN || null, v => S('gridN', v > 4 ? Math.min(400, Math.round(v)) : ''), { placeholder: 'auto', step: 1, title: 'For scattered X, Y, Z: points per side of the interpolated grid' }),
        sel('Gridding', [['plane', 'Local plane fits'], ['idw', 'Inverse-distance (Shepard)']], () => st.gridMethod || 'plane', v => S('gridMethod', v === 'plane' ? '' : v)));
    }
    if (p.data && p.data.fn) out.append(text('Function y =', () => p.data.fn, v => { BP.formula.makeFunction(v, ['x']); p.data.fn = v; }, { what: 'Function' }),
      row('From … to', numInput(() => p.data.range[0], v => { if (v !== null) p.data.range[0] = v; }, 'From'), numInput(() => p.data.range[1], v => { if (v !== null) p.data.range[1] = v; }, 'To')),
      num('Points', () => p.data.n || 400, v => { p.data.n = Math.max(2, Math.min(20000, Math.round(v || 400))); }, { step: 1 }));
    out.appendChild(chk('Show in the legend', () => p.legend !== false, v => { p.legend = v; }));
    void view; void g;
    return out;
  }
  function dataNote(p) {
    const d = p.data || {}, parts = [];
    const lab = (k, r) => { const c = D.colOf(app.project, r); if (c) { const b = app.project.windows.find(w => w.id === r.book); parts.push(k + ': ' + (b ? b.name + ' › ' : '') + c.name + (c.longName ? ' (' + c.longName + ')' : '')); } else parts.push(k + ': missing'); };
    for (const [k, n] of [['x', 'X'], ['y', 'Y'], ['y2', 'Y2'], ['z', 'Z'], ['xErr', 'X error'], ['yErr', 'Y error'], ['size', 'Size'], ['color', 'Colour'], ['angle', 'Angle'], ['mag', 'Magnitude'], ['label', 'Labels'], ['group', 'Groups']]) if (d[k]) lab(n, d[k]);
    if (d.cols) d.cols.forEach((r, i) => lab('Column ' + (i + 1), r));
    if (d.matrix) { const m = D.win(app.project, d.matrix); parts.push('Matrix: ' + (m ? m.name : 'missing')); }
    if (d.fn) parts.push('y = ' + d.fn);
    return h('div.pnote', { style: { whiteSpace: 'pre-wrap' } }, parts.join('\n'));
  }
  /** Change the columns of a plot. */
  async function editPlotData(g, L, p) {
    const d = p.data || {};
    if (d.matrix || d.fn) { app.note('This plot shows a ' + (d.matrix ? 'matrix' : 'function') + ': change it in its settings.'); return; }
    const first = d.y || d.x || (d.cols && d.cols[0]) || d.z;
    const books = app.project.windows.filter(w => w.kind === 'book');
    if (!books.length) return;
    const curBook = first ? first.book : books[0].id, curSheet = first ? first.sheet : books[0].sheets[0].id;
    const sheets = books.flatMap(b => b.sheets.map(s => [b.id + '/' + s.id, b.name + ' › ' + s.name]));
    const roles = ['x', 'y', 'y2', 'z', 'xErr', 'yErr', 'size', 'color', 'label', 'group'].filter(k => k in d || ['x', 'y', 'xErr', 'yErr', 'label'].includes(k));
    const fields = [{ key: 'sheet', label: 'Sheet', type: 'select', options: sheets, value: curBook + '/' + curSheet }];
    const colOpts = key => { const [bid, sid] = key.split('/'); const s = D.sheetOf(app.project, bid, sid); return [['', '(none)']].concat(s ? s.columns.map(c => [c.id, c.name + (c.longName ? ' — ' + c.longName : '')]) : []); };
    for (const k of roles) fields.push({ key: k, label: { x: 'X', y: 'Y', y2: 'Y2 / high', z: 'Z', xErr: 'X error', yErr: 'Y error', size: 'Size', color: 'Colour', label: 'Labels', group: 'Groups' }[k], type: 'select', options: colOpts(curBook + '/' + curSheet), value: d[k] ? d[k].col : '' });
    const f = BP.ui.form(fields);
    f.onChange(k => { if (k === 'sheet') for (const r of roles) f.setOptions(r, colOpts(f.values().sheet), ''); });
    const r = await BP.ui.dialog({ title: 'Data of the plot', body: f.el, buttons: [{ label: 'Cancel', value: null }, { label: 'Apply', value: 'ok', primary: true }] });
    if (r !== 'ok') return;
    const v = f.values(), [bid, sid] = v.sheet.split('/');
    commit('Change plot data', () => { for (const k of roles) { if (v[k]) d[k] = { book: bid, sheet: sid, col: v[k] }; else delete d[k]; } p.data = d; });
    void g; void L;
  }

  function annotationsSection(view, g, L, li, anns, s) {
    const kids = [];
    const cur = s.kind === 'annotation' ? anns.find(x => x.page === !!s.page && x.i === s.index) : null;
    const list = h('div.plist');
    for (const x of anns) {
      const it = h('div.pitem' + (cur === x ? '.on' : ''), h('span'), h('span.sw', { style: { background: x.a.color || '#1a1a1a' } }), h('span.nm', x.a.type === 'text' ? '“' + x.a.text + '”' : x.a.type), h('span.ty', x.page ? 'page' : x.a.coords || 'data'));
      it.addEventListener('click', () => view.select({ kind: 'annotation', layer: li, page: x.page, index: x.i }));
      list.appendChild(it);
    }
    kids.push(list);
    if (cur) {
      const a = cur.a, S = (k, v) => { if (v === '' || v === null) delete a[k]; else a[k] = v; };
      if (a.type === 'text') kids.push(text('Text', () => a.text, v => { a.text = v; }, { area: true }), row('Size', numInput(() => a.size || null, v => S('size', v > 0 ? v : ''), 'Text size', { placeholder: 'auto' }), inlineChk('Bold', () => a.bold, v => S('bold', v || '')), inlineChk('Box', () => a.box, v => S('box', v || ''))), num('Rotation (°)', () => a.rotate || 0, v => S('rotate', v || '')));
      else if (a.type === 'hline' || a.type === 'vline') kids.push(num(a.type === 'hline' ? 'At Y' : 'At X', () => (a.type === 'hline' ? a.y : a.x), v => { if (v !== null) { if (a.type === 'hline') a.y = v; else a.x = v; } }), text('Label', () => a.text, v => S('text', v)));
      kids.push(color('Colour', () => a.color || '', v => S('color', v), '#1a1a1a'));
      if (a.type !== 'text') kids.push(row('Line', numInput(() => a.width || 1, v => S('width', v > 0 ? v : ''), 'Line width', { step: 0.25 }), h('select', { onchange: e => commit('Dash', () => S('dash', e.target.value === 'solid' ? '' : e.target.value)) }, ['solid', 'dash', 'dot', 'dashdot'].map(v2 => h('option', { value: v2, selected: (a.dash || 'solid') === v2 }, v2)))));
      if (a.type === 'rect' || a.type === 'ellipse' || a.type === 'band') kids.push(color('Fill', () => a.fill || '', v => S('fill', v), '#4f8cff'), num('Fill opacity', () => (a.opacity === undefined ? 0.25 : a.opacity), v => S('opacity', v === null ? '' : Math.max(0, Math.min(1, v))), { step: 0.05 }));
      kids.push(h('div.pbtns', btn('Delete', () => view.deleteSelected(), '', '.danger')));
    }
    kids.push(h('div.pbtns',
      btn('+ Horizontal line', () => commit('Add line', () => { const ay = L.axes.y; L.annotations.push({ id: U.uid('a'), type: 'hline', y: (ay.min + ay.max) / 2, dash: 'dash', color: '#d62728' }); })),
      btn('+ Vertical line', () => commit('Add line', () => { const ax = L.axes.x; L.annotations.push({ id: U.uid('a'), type: 'vline', x: (ax.min + ax.max) / 2, dash: 'dash', color: '#d62728' }); }))));
    return sec('Annotations', 'annotations', kids);
  }

  // ---------------------------------------------------------------- matrices and notes
  function matrixProps(view) {
    const m = view.matrix;
    return [sec('Matrix', 'matrix',
      text('Name', () => m.name, v => { if (v.trim()) m.name = v.trim(); }, { what: 'Rename matrix' }),
      text('Z name', () => m.zName, v => { m.zName = v; }), text('Z units', () => m.zUnits, v => { m.zUnits = v; }),
      text('X name', () => m.xName, v => { m.xName = v; }), text('Y name', () => m.yName, v => { m.yName = v; }),
      row('Columns × rows', h('span', m.nx + ' × ' + m.ny)),
      row('X from … to', numInput(() => m.x0, v => { if (v !== null) m.x0 = v; }, 'X start'), numInput(() => m.x1, v => { if (v !== null) m.x1 = v; }, 'X end')),
      row('Y from … to', numInput(() => m.y0, v => { if (v !== null) m.y0 = v; }, 'Y start'), numInput(() => m.y1, v => { if (v !== null) m.y1 = v; }, 'Y end')),
      h('div.pbtns', btn('Set size and values…', () => app.run('matrixSet')), btn('To XYZ columns', () => app.run('matrixToXYZ'))),
      h('div.pbtns', btn('Heat map', () => app.plotMatrix(m, 'heatmap')), btn('Contour', () => app.plotMatrix(m, 'contour')), btn('3D surface', () => app.plotMatrix(m, 'surface')), btn('3D bars', () => app.plotMatrix(m, 'bar3d'))))];
  }

  function render(container, view, a) {
    app = a;
    const scroll = container.scrollTop;
    clear(container);
    let parts = [];
    try {
      if (!view) parts = [h('div.empty-props', 'Select a worksheet, graph or matrix to see its settings here.')];
      else if (view.kind === 'book') parts = bookProps(view);
      else if (view.kind === 'graph') parts = graphProps(view);
      else if (view.kind === 'matrix') parts = matrixProps(view);
      else if (view.kind === 'note') parts = [sec('Notes', 'note', text('Name', () => view.note.name, v => { if (v.trim()) view.note.name = v.trim(); }, { what: 'Rename' }))];
    } catch (e) { console.error(e); parts = [note('The settings could not be shown: ' + e.message, true)]; }
    parts.forEach(p => container.appendChild(p));
    container.scrollTop = scroll;
  }
  /** Open (unfold) and scroll to a section. */
  function focus(container, key) {
    const map = { axis: 'axes', plot: 'plots', legend: 'layer', layer: 'layer', page: 'page', annotation: 'annotations' };
    const s = container.querySelector('[data-sec="' + (map[key] || key) + '"]');
    if (!s) return;
    s.classList.remove('folded');
    s.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }

  BP.props = { render, focus, editPlotData: (g, L, p) => editPlotData(g, L, p) };
})(typeof window !== 'undefined' ? (window.BP = window.BP || {}) : (globalThis.BP = globalThis.BP || {}));
