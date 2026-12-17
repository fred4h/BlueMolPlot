/* Graph engine, December 2026 additions: axis breaks and 3D bars. With OUT=dir, the figures are written there. */
const { load, check, near, done } = require('./harness');
const fs = require('fs'), path = require('path');
const BP = load('util', 'imagex', 'zip', 'formula', 'data', 'stats', 'draw', 'graph', 'plottypes', 'plot3d', 'make');
const D = BP.data, G = BP.graph, M = BP.make;
const OUT = process.env.OUT || '';
if (OUT) fs.mkdirSync(OUT, { recursive: true });
const p = D.newProject('More graphs');
const book = D.newBook(p, { name: 'Data', ncols: 0 }), sh = book.sheets[0];
const X = [1, 2, 3, 4, 5, 96, 97, 98, 99, 100], Y = [1, 4, 2, 5, 3, 1000, 1100, 1050, 1200, 1150];
const cx = D.addColumn(sh, { longName: 'x', role: 'X', data: X }), cy = D.addColumn(sh, { longName: 'y', data: Y });
const render = g => { const P = BP.draw.svgPainter(400, 300); const info = G.render(p, g, P, {}); return { info, svg: P.done('t') }; };
const save = (name, svg) => { if (OUT) fs.writeFileSync(path.join(OUT, name + '.svg'), svg); };

// ---- axis breaks
{
  const g = M.plotColumns(p, { book: book.id, sheet: sh.id, cols: [cx.id, cy.id] }, 'linesymbol');
  const L = g.layers[0];
  Object.assign(L.axes.x, { breakFrom: 10, breakTo: 90 });
  const { info, svg } = render(g);
  save('break_x', svg);
  const A = info.layers[0].axes.x, fr = info.layers[0].frame;
  check('break: both pieces fill the axis around a gap', A.brk && near(A.toPx(A.min), fr.x, 1e-9) && near(A.toPx(A.max), fr.x + fr.w, 1e-9) && A.toPx(10) < A.toPx(90) && A.brk.e0 < A.brk.e1 && near(A.toPx(10), A.brk.e0, 1e-9) && near(A.toPx(90), A.brk.e1, 1e-9), A.brk);
  check('break: in the middle by default', near((A.brk.e0 + A.brk.e1) / 2, fr.x + fr.w / 2, 1e-6));
  check('break: fromPx reverses toPx on both sides and across', [3, 50, 97].every(v => near(A.fromPx(A.toPx(v)), v, 1e-9)));
  const labels = [...svg.matchAll(/<text[^>]*>([\s\S]*?)<\/text>/g)].map(m => m[1].replace(/<[^>]+>/g, '').replace(/&#8722;|−/g, '-'));
  check('break: ticks on both sides, none inside or at the edges of the gap', labels.slice(0, 5).join() === '0,5,95,100,x', labels.slice(0, 16));
  check('break: the marks are drawn', (svg.match(/<line/g) || []).length > 10);
  Object.assign(L.axes.y, { breakFrom: 6, breakTo: 900, breakAt: 0.3 });
  const r2 = render(g), Ay = r2.info.layers[0].axes.y, fy = r2.info.layers[0].frame;
  save('break_xy', r2.svg);
  check('break: on y too, where asked', Ay.brk && near((Ay.brk.e0 + Ay.brk.e1) / 2, fy.y + fy.h - 0.3 * fy.h, 1e-6), Ay.brk);
  Object.assign(L.axes.x, { breakFrom: 200, breakTo: 300 });
  check('break: outside the range, none', !render(g).info.layers[0].axes.x.brk);
  Object.assign(L.axes.x, { breakFrom: null, breakTo: null });
  check('break: removed', !render(g).info.layers[0].axes.x.brk);
}
// ---- 3D bars
{
  const m = D.newMatrix(p, { name: 'Bars', nx: 5, ny: 4, x0: 1, x1: 5, y0: 1, y1: 4 });
  D.matrixFromFormula(m, 'x*y');
  const g = M.plotMatrix(p, m, 'bar3d');
  const { info, svg } = render(g);
  save('bars3d_matrix', svg);
  const L0 = info.layers[0];
  check('bar3d: a 3D layer with one bar per cell', g.layers[0].type === '3d' && L0.plots[0].points.length === 20 && !L0.plots[0].error, L0.plots[0]);
  check('bar3d: six faces per bar', (svg.match(/<path|<polygon|<polyline/g) || []).length >= 120);
  check('bar3d: the box spans the bars', g.layers[0].axes.x.min <= 0.65 && g.layers[0].axes.x.max >= 5.35 && g.layers[0].axes.z.min <= 0 && g.layers[0].axes.z.max >= 20, [g.layers[0].axes.x.min, g.layers[0].axes.z]);
  check('bar3d: a colour bar', !!L0.colorbar);
  // XYZ columns
  const b2 = D.newBook(p, { name: 'XYZ', ncols: 0 }), s2 = b2.sheets[0];
  const xs = [1, 2, 3, 1, 2, 3], ys = [1, 1, 1, 2, 2, 2], zs = [3, -1, 4, 1, 5, 9];
  const c = [D.addColumn(s2, { role: 'X', data: xs }), D.addColumn(s2, { role: 'Y', data: ys }), D.addColumn(s2, { role: 'Z', data: zs })];
  const g2 = M.plotColumns(p, { book: b2.id, sheet: s2.id, cols: c.map(q => q.id) }, 'bar3d');
  const r2 = render(g2);
  save('bars3d_xyz', r2.svg);
  check('bar3d: from X, Y, Z columns, negative bars down from zero', g2.layers[0].type === '3d' && r2.info.layers[0].plots[0].points.length === 6 && g2.layers[0].axes.z.min < 0, g2.layers[0].axes.z);
}
// an axis title with a size of its own
{
  const b = D.newBook(p, { name: 'Sizes', ncols: 0 }), s = b.sheets[0];
  const cx = D.addColumn(s, { role: 'X', data: [1, 2, 3] }), cy = D.addColumn(s, { data: [2, 4, 3] });
  const g = M.plotColumns(p, { book: b.id, sheet: s.id, cols: [cx.id, cy.id] }, 'line');
  g.layers[0].axes.x.title = 'Wide title'; g.layers[0].axes.y.title = 'Plain title';
  const before = render(g).info.layers[0].frame;
  g.layers[0].axes.x.titleSize = 24;
  const r = render(g), sz = t => { const m = new RegExp('font-size="([\\d.]+)"[^>]*>(?:<tspan[^>]*>)?' + t).exec(r.svg); return m ? +m[1] : NaN; };
  check('axis title size: drawn at its own size', Math.abs(sz('Wide title') - 24) < 0.5 && Math.abs(sz('Plain title') - p.windows.find(w => w.id === g.id).page.fontSize * 1.05) < 0.5, [sz('Wide title'), sz('Plain title')]);
  check('axis title size: the frame makes room for it', r.info.layers[0].frame.h < before.h - 5, [before.h, r.info.layers[0].frame.h]);
}
done('graph (breaks, 3D bars)');
