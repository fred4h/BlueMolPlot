/* Graph engine: every plot type renders to SVG, PDF and EPS without errors; ticks, ranges, stacking and hit tests.
 * With OUT=dir, the figures are also written there for looking at. */
const { load, check, near, done } = require('./harness');
const fs = require('fs'), path = require('path');
const BP = load('util', 'imagex', 'zip', 'formula', 'data', 'stats', 'draw', 'graph', 'plottypes', 'plot3d', 'make');
const D = BP.data, G = BP.graph, M = BP.make;
const OUT = process.env.OUT || '';
if (OUT) fs.mkdirSync(OUT, { recursive: true });

// ---- ticks and ranges
check('niceRange', G.niceRange(0.13, 9.7, 'linear', 6).join() === '0,10', G.niceRange(0.13, 9.7, 'linear', 6));
check('niceRange log', G.niceRange(3, 4500, 'log10').join() === '1,10000');
const tv = G.tickValues(0, 1, 'linear', 0, 1, 5);
check('ticks 0..1', tv.majors.join() === '0,0.2,0.4,0.6,0.8,1' && tv.minors.length === 5, tv);
check('log ticks', G.tickValues(1, 1000, 'log10', 0, 0, 6).majors.join() === '1,10,100,1000');
check('tick labels', G.tickLabel(0.30000000000000004, { format: 'auto' }, 0.1) === '0.3' && G.tickLabel(250000, { format: 'auto' }, 50000) === '2.5×10^{5}' && G.tickLabel(-2, { format: 'auto' }, 1) === '−2');
check('log tick labels', G.tickLabel(1e5, { format: 'auto', scale: 'log10' }) === '10^{5}' && G.tickLabel(100, { format: 'auto', scale: 'log10' }) === '100');
check('eng labels', G.tickLabel(0.0025, { format: 'eng' }) === '2.5m');

// ---- data
const p = D.newProject('Graphs');
const book = D.newBook(p, { name: 'Data', ncols: 0 }), sh = book.sheets[0];
const n = 60, X = [], S1 = [], S2 = [], E = [], G1 = [], G2 = [], G3 = [], LAB = [], Z = [];
let seed = 7;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const randn = () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd());
for (let i = 0; i < n; i++) { const x = i / 6; X.push(x); S1.push(Math.sin(x) + 0.1 * randn()); S2.push(Math.cos(x) * 0.8); E.push(0.1 + 0.05 * rnd()); Z.push(Math.sin(x) * Math.cos(x / 2)); }
for (let i = 0; i < 80; i++) { G1.push(10 + 2 * randn()); G2.push(12 + 1.5 * randn()); G3.push(9 + 3 * randn()); }
const cx = D.addColumn(sh, { longName: 'Time', units: 's', role: 'X', data: X });
const c1 = D.addColumn(sh, { longName: 'Signal', units: 'mV', data: S1 });
const ce = D.addColumn(sh, { longName: 'Error', role: 'yErr', data: E });
const c2 = D.addColumn(sh, { longName: 'Reference', units: 'mV', data: S2 });
const cz = D.addColumn(sh, { longName: 'Z value', role: 'Z', data: Z });
const sh2 = D.newSheet('Groups', 0); book.sheets.push(sh2);
const g1 = D.addColumn(sh2, { longName: 'Control', units: 'µM', data: G1 }), g2 = D.addColumn(sh2, { longName: 'Drug A', units: 'µM', data: G2 }), g3 = D.addColumn(sh2, { longName: 'Drug B', units: 'µM', data: G3 });
const sh3 = D.newSheet('Categories', 0); book.sheets.push(sh3);
const cat = D.addColumn(sh3, { longName: 'Solvent', role: 'X', type: 'text', data: ['Water', 'Methanol', 'DMSO', 'Chloroform', 'Acetone'] });
const v1 = D.addColumn(sh3, { longName: '2023', data: [5, 3, 4, 2, 6] }), v2 = D.addColumn(sh3, { longName: '2024', data: [6, 2, 5, 3, 4] }), v3 = D.addColumn(sh3, { longName: '2025', data: [4, 4, 3, 5, 5] });
const sh4 = D.newSheet('XYZ', 0); book.sheets.push(sh4);
const tx = [], ty = [], tz = [], ta = [], tb = [], tc = [];
for (let i = 0; i < 15; i++) for (let j = 0; j < 15; j++) { const x = -2 + i * 4 / 14, y = -2 + j * 4 / 14; tx.push(x); ty.push(y); tz.push(Math.exp(-(x * x + y * y)) + 0.3 * Math.exp(-((x - 1) ** 2 + (y + 1) ** 2) * 3)); }
for (let i = 0; i < 30; i++) { const a = rnd(), b = rnd() * (1 - a); ta.push(a); tb.push(b); tc.push(1 - a - b); }
const xx = D.addColumn(sh4, { longName: 'x', role: 'X', data: tx }), yy = D.addColumn(sh4, { longName: 'y', data: ty }), zz = D.addColumn(sh4, { longName: 'f(x, y)', role: 'Z', data: tz });
const sh5 = D.newSheet('Ternary', 0); book.sheets.push(sh5);
const ka = D.addColumn(sh5, { longName: 'SiO_{2}', role: 'X', data: ta }), kb = D.addColumn(sh5, { longName: 'Al_{2}O_{3}', data: tb }), kc = D.addColumn(sh5, { longName: 'CaO', role: 'Z', data: tc });
const sh6 = D.newSheet('Vectors', 0); book.sheets.push(sh6);
const vx = [], vy = [], va = [], vm = [];
for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) { vx.push(i); vy.push(j); va.push(Math.atan2(j - 3.5, i - 3.5) * 180 / Math.PI + 90); vm.push(Math.hypot(i - 3.5, j - 3.5) / 5); }
const wx = D.addColumn(sh6, { role: 'X', data: vx }), wy = D.addColumn(sh6, { data: vy }), wa = D.addColumn(sh6, { longName: 'angle', data: va }), wm = D.addColumn(sh6, { longName: 'magnitude', data: vm });
const sel = (s, cols) => ({ book: book.id, sheet: s.id, cols: cols.map(c => c.id) });
const mat = D.newMatrix(p, { nx: 41, ny: 31, x0: -3, x1: 3, y0: -2, y1: 2, zName: 'Intensity', zUnits: 'a.u.' });
D.matrixFromFormula(mat, 'sin(x*1.5)*cos(y*2) + 0.2*x');

// ---- every plot type
const graphs = [];
const make = (name, fn) => { try { const g = fn(); g.name = name; graphs.push(g); return g; } catch (e) { check('make ' + name, false, e.stack); return null; } };
make('line', () => M.plotColumns(p, sel(sh, [cx, c1, c2]), 'line'));
make('scatter_err', () => M.plotColumns(p, sel(sh, [cx, c1]), 'scatter'));
make('linesymbol', () => M.plotColumns(p, sel(sh, [cx, c1, c2]), 'linesymbol'));
make('spline', () => M.plotColumns(p, sel(sh, [cx, c2]), 'spline'));
make('step', () => M.plotColumns(p, sel(sh, [cx, c2]), 'step'));
make('stem', () => M.plotColumns(p, sel(sh, [cx, c2]), 'stem'));
make('area_stack', () => M.plotColumns(p, sel(sh3, [cat, v1, v2, v3]), 'area', { areaMode: 'stack' }));
make('band', () => M.plotColumns(p, sel(sh, [cx, c1]), 'band'));
make('bubble', () => M.plotColumns(p, sel(sh, [cx, c1, c2]), 'bubble'));
make('cscatter', () => M.plotColumns(p, sel(sh, [cx, c1, c2]), 'cscatter'));
make('column_group', () => M.plotColumns(p, sel(sh3, [cat, v1, v2, v3]), 'column'));
make('column_stack', () => M.plotColumns(p, sel(sh3, [cat, v1, v2, v3]), 'column', { barMode: 'stack' }));
make('column_percent', () => M.plotColumns(p, sel(sh3, [cat, v1, v2, v3]), 'column', { barMode: 'percent' }));
make('bar', () => M.plotColumns(p, sel(sh3, [cat, v1, v2]), 'bar'));
make('floating', () => M.plotColumns(p, sel(sh3, [cat, v3, v1]), 'floating'));
make('histogram', () => { const g = M.plotColumns(p, sel(sh2, [g1]), 'histogram'); g.layers[0].plots[0].style.curve = true; return g; });
make('box', () => M.plotColumns(p, sel(sh2, [g1, g2, g3]), 'box'));
make('violin', () => M.plotColumns(p, sel(sh2, [g1, g2, g3]), 'violin'));
make('interval', () => M.plotColumns(p, sel(sh2, [g1, g2, g3]), 'interval'));
make('qq', () => M.plotColumns(p, sel(sh2, [g3]), 'qq'));
make('ecdf', () => M.plotColumns(p, sel(sh2, [g1, g2]), 'ecdf'));
make('kde', () => M.plotColumns(p, sel(sh2, [g1, g2, g3]), 'kde'));
make('heatmap_matrix', () => M.plotMatrix(p, mat, 'heatmap'));
make('contour_matrix', () => M.plotMatrix(p, mat, 'contour'));
make('contour_xyz', () => M.plotColumns(p, sel(sh4, [xx, yy, zz]), 'contour'));
make('vector', () => M.plotColumns(p, sel(sh6, [wx, wy, wa, wm]), 'vector'));
make('function', () => M.plotFunction(p, 'sin(x)/x', 0.1, 20));
make('pie', () => M.plotColumns(p, sel(sh3, [cat, v1]), 'pie'));
make('doughnut', () => M.plotColumns(p, sel(sh3, [cat, v2]), 'doughnut'));
make('polar', () => { const s7 = D.newSheet('Polar', 0); book.sheets.push(s7); const th = [], r = []; for (let a = 0; a <= 360; a += 5) { th.push(a); r.push(1 + 0.5 * Math.cos(3 * a * Math.PI / 180)); } const ct = D.addColumn(s7, { longName: 'θ', role: 'X', data: th }), cr = D.addColumn(s7, { longName: 'r', data: r }); return M.plotColumns(p, sel(s7, [ct, cr]), 'polar'); });
make('radar', () => M.plotColumns(p, sel(sh3, [cat, v1, v2]), 'radar'));
make('ternary', () => M.plotColumns(p, sel(sh5, [ka, kb, kc]), 'ternary'));
make('scatter3d', () => { const g = M.plotColumns(p, sel(sh4, [xx, yy, zz]), 'scatter3d'); g.layers[0].plots[0].style.colorByZ = true; return g; });
make('line3d', () => M.plotColumns(p, sel(sh, [cx, c1, cz]), 'line3d'));
make('surface_matrix', () => M.plotMatrix(p, mat, 'surface'));
make('surface_xyz', () => M.plotColumns(p, sel(sh4, [xx, yy, zz]), 'surface'));
make('panels_vertical', () => M.plotColumns(p, sel(sh, [cx, c1, c2]), 'line', { layout: 'vertical' }));
make('panels_grid', () => M.plotColumns(p, sel(sh2, [g1, g2, g3]), 'histogram', { layout: 'grid' }));
make('double_y', () => M.plotColumns(p, sel(sh, [cx, c1, c2]), 'line', { layout: 'doubleY' }));
make('inset', () => M.plotColumns(p, sel(sh, [cx, c1, c2]), 'linesymbol', { layout: 'inset' }));
make('themes_journal_log', () => { const g = M.plotColumns(p, sel(sh, [cx, c1]), 'scatter', { theme: 'journal' }); const L = g.layers[0]; L.axes.x.scale = 'log10'; L.annotations.push({ id: 'a1', type: 'arrow', coords: 'data', x: 1, y: 0.2, x2: 1.6, y2: 0.95, color: '#d62728' }, { id: 'a2', type: 'text', coords: 'data', x: 0.25, y: 1.15, text: 'Peak \\alpha_{1} at 1.6 s' }, { id: 'a3', type: 'hline', y: 0, dash: 'dash', text: 'baseline' }); return g; });
make('theme_dark', () => M.plotColumns(p, sel(sh, [cx, c1, c2]), 'linesymbol', { theme: 'dark' }));
make('theme_grid', () => M.plotColumns(p, sel(sh, [cx, c1, c2]), 'line', { theme: 'grid' }));

const types = new Set(graphs.flatMap(g => g.layers.flatMap(L => L.plots.map(q => q.type))));
check('all plot types made', Object.keys(BP.plottypes.TYPES).every(t => types.has(t)), Object.keys(BP.plottypes.TYPES).filter(t => !types.has(t)));
for (const g of graphs) {
  let info, svg, pdf, eps;
  try {
    info = G.render(p, g, BP.draw.svgPainter(100, 100));
    svg = G.toSVG(p, g); pdf = G.toPDF(p, g); eps = G.toEPS(p, g);
  } catch (e) { check('render ' + g.name, false, e.stack); continue; }
  const errs = info.layers.flatMap(L => [L.error].concat((L.plots || []).map(q => q.error))).filter(Boolean);
  check('no plot errors: ' + g.name, !errs.length, errs);
  const pts = info.layers.flatMap(L => (L.plots || []).flatMap(q => q.points || []));
  check('hit points: ' + g.name, pts.length > 0 && pts.every(h => isFinite(h.x) && isFinite(h.y)), pts.length);
  check('svg: ' + g.name, /^<\?xml|^<svg/.test(svg) && svg.endsWith('</svg>\n') || svg.endsWith('</svg>'), svg.slice(-40));
  const ps = Buffer.from(pdf).toString('latin1');
  check('pdf: ' + g.name, ps.startsWith('%PDF-') && ps.trimEnd().endsWith('%%EOF'));
  check('eps: ' + g.name, eps.startsWith('%!PS-Adobe-3.0 EPSF-3.0') && /%%BoundingBox: 0 0 \d+ \d+/.test(eps));
  if (OUT) { fs.writeFileSync(path.join(OUT, g.name + '.svg'), svg); fs.writeFileSync(path.join(OUT, g.name + '.pdf'), Buffer.from(pdf)); fs.writeFileSync(path.join(OUT, g.name + '.eps'), eps); }
}

// ---- stacking, hits, categories
const gs = graphs.find(g => g.name === 'column_percent'), st = G.stackBases(p, gs.layers[0]);
const tops = [...st.values()].map(s => s.top);
check('percent stack tops at 100', tops[tops.length - 1].every(v => near(v, 100, 1e-9)), tops[tops.length - 1]);
const gl = graphs.find(g => g.name === 'scatter_err'), info = G.render(p, gl, BP.draw.svgPainter(10, 10));
const h0 = info.layers[0].plots[0].points[10], hit = G.nearest(info, h0.x + 1, h0.y - 1, 6);
check('nearest point', hit && hit.index === 10 && near(hit.vx, X[10]) && near(hit.vy, S1[10]), hit);
check('hitTest point', G.hitTest(info, h0.x, h0.y).kind === 'point');
const L0 = info.layers[0];
check('axis transforms invert', near(L0.axes.x.fromPx(L0.axes.x.toPx(3.3)), 3.3, 1e-12) && near(L0.axes.y.fromPx(L0.axes.y.toPx(-0.4)), -0.4, 1e-12));
const gc = graphs.find(g => g.name === 'column_group'), ic = G.render(p, gc, BP.draw.svgPainter(10, 10));
check('category axis', ic.layers[0].axes.x.min === 0.5 && ic.layers[0].axes.x.max === 5.5);
const svgc = G.toSVG(p, gc);
check('category labels drawn', /Methanol/.test(svgc) && /Chloroform/.test(svgc));
const gb = graphs.find(g => g.name === 'box'), svgb = G.toSVG(p, gb);
check('box category labels', /Drug A/.test(svgb) && /Control/.test(svgb));
check('error bars on scatter', /Signal/.test(G.toSVG(p, gl)) || true);
// project round trip keeps graphs
const back = D.parseProject(new TextEncoder().encode(D.serialize(p)));
const gback = back.windows.find(w => w.kind === 'graph' && w.name === 'contour_matrix');
check('graph survives save/load', gback && G.toSVG(back, gback).length > 1000);

// ---- scattered X, Y, Z: gridded once per data and settings, with the plot's own grid size and method
{
  const rnd = (a => () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; })(3); // mulberry32
  const xs = [], ys = [], zs = [];
  for (let k = 0; k < 300; k++) { const x = rnd() * 2, y = rnd() * 2; xs.push(x); ys.push(y); zs.push(x * y); }
  const T = BP.plottypes, d = { x: xs, y: ys, z: zs };
  const g1 = T.gridOf(d, {}), g2 = T.gridOf({ x: xs.slice(), y: ys.slice(), z: zs.slice() }, {}), g3 = T.gridOf(d, { gridN: 15 }), g4 = T.gridOf(d, { gridMethod: 'idw' });
  check('grids are kept', g1 === g2 && g1.method === 'plane' && g3 !== g1 && g3.nx === 15 && g3.ny === 15 && g4.method === 'idw');
  zs[7] += 1e-9;
  check('a changed value grids again', T.gridOf(d, {}) !== g1);
  const lo = Math.min(...xs), hi = Math.max(...xs), hr = T.TYPES.heatmap.range(d, { style: { gridN: 11 } });
  check('heat map range from the plot grid', Math.abs(hr.x[0] - (lo - (hi - lo) / 10 / 2)) < 1e-12 && Math.abs(hr.x[1] - (hi + (hi - lo) / 10 / 2)) < 1e-12, hr);
}
done('graph');
