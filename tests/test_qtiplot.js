/* QtiPlot projects (.qti): a hand-made 0.9.8 project written after QtiPlot's own layout, with tables, a folder, a
 * matrix, notes with tabs, the results log and two graphs (curves, error bars, a function, a colour map, scales,
 * legends, texts and arrows); and a 0.7-style project. */
'use strict';
const { load, check, near, done, fixture } = require('./harness');
const BP = load('util', 'imagex', 'zip', 'formula', 'data', 'io', 'stats', 'draw', 'graph', 'plottypes', 'plot3d', 'make', 'qtiplot');
const Q = BP.qtiplot, D = BP.data, G = BP.graph;

check('recognised by its first line', Q.isQti('QtiPlot 0.9.8 project file\n') && !Q.isQti('Origin') && !Q.isQti('x,y\n1,2'));
check('version numbers as QtiPlot counts them', Q.versionOf('QtiPlot 0.9.8 project file') === 98 && Q.versionOf('QtiPlot 0.8.9 project file') === 89 && Q.versionOf('QtiPlot 1.2.8 project file') === 128);
check('rich text', Q.richText('A<sub>abs</sub> (cm<sup>-1</sup>) &lt;x&gt;<br>end') === 'A_{abs} (cm^{-1}) <x> end');

const p = Q.parse(fixture('qtiplot_098_sample.qti').toString('utf8'), 'qtiplot_098_sample.qti');
check('project name from the file', p.name === 'qtiplot_098_sample');
const byName = n => p.windows.find(w => w.name === n);
check('every window', ['Kinetics', 'Gauss', 'Groups', 'ReadMe', 'Graph1', 'Graph2'].every(byName), p.windows.map(w => w.name));
check('folders', p.folders.length === 2 && p.folders[1].name === 'Maps' && byName('Gauss').folder === p.folders[1].id && byName('Kinetics').folder === 'root');
// the table
const k = byName('Kinetics'), cols = k.sheets[0].columns;
check('table: label and roles', k.title === 'First-order decay' && cols.map(c => c.role).join() === 'X,Y,yErr,label,none', cols.map(c => c.role));
check('table: names and comments', cols[0].longName === 't' && cols[0].comments === 'time (s)' && cols[2].longName === 'sA');
check('table: values', near(cols[1].data[1], 2 * Math.exp(-1 / 3.2), 1e-12) && cols[0].data.length === 8 && isNaN(cols[0].data[5]) && cols[0].data[7] === 7);
check('table: text column', cols[3].type === 'text' && cols[3].data[2] === 's2' && cols[3].data[5] === '');
check('table: dates in their format', cols[4].type === 'date' && D.formatDate(cols[4].data[0]) === '2026-03-01');
check('table: formulas kept in the comments', /QtiPlot formula: 2\*exp\(-col\("t"\)\/3\.2\)/.test(cols[1].comments) && !cols[1].formula);
check('window places', k.geom.x === 10 && k.geom.w === 420 && k.geom.open && k.geom.state === 'normal' && p.active === k.id);
check('minimized and hidden windows', byName('Groups').geom.state === 'min' && byName('ReadMe').geom.open === false);
check('a maximized window that was not active opens at a normal size', byName('Graph2').geom.state === 'normal');
check('decimal commas of old files', near(byName('Groups').sheets[0].columns[1].data[1], 12.25));
// the matrix
const m = byName('Gauss');
check('matrix: size and coordinates', m.nx === 4 && m.ny === 3 && m.x0 === -1.5 && m.x1 === 1.5 && m.y0 === -1 && m.y1 === 1 && m.zName === 'Intensity');
check('matrix: values by row', near(m.z[1 * 4 + 1], Math.exp(-(0.25 + 0))) && near(m.z[0], Math.exp(-(2.25 + 1))));
// notes and log
check('notes with tabs', byName('ReadMe').text === '## About\nKinetics of the first run.\nSecond line.\n\n## Script\nprint("hello")', byName('ReadMe').text);
check('results log', p.log.length === 1 && /tau = 3\.2/.test(p.log[0].blocks[0].text));
// the graphs
const g1 = byName('Graph1'), [L1, L2] = g1.layers;
check('graph: two layers placed on the page', g1.layers.length === 2 && L1.box.w === 0.5 && L2.box.x === 0.5 && g1.label === 'The decay' && !g1.title);
check('graph: page shape of the canvas', g1.page.width === 160 && g1.page.height === 128);
check('layer title and axis titles', L1.title === 'Decay of A' && L1.axes.x.title === 't (s)' && L1.axes.y.title === 'A_{abs} (a.u.)');
const c1 = L1.plots[0];
check('curve: line and symbols from the table', c1.type === 'linesymbol' && c1.data.x.col === cols[0].id && c1.data.y.col === cols[1].id && c1.style.color === '#ff0000' && c1.style.symbol === 'square' && c1.style.symbolFill === 'hollow');
check('error bars on their curve', c1.data.yErr && c1.data.yErr.col === cols[2].id);
check('legend names the curves', L1.legend.show && c1.name === 'Absorbance');
const fn = L1.plots[1];
check('function curve with its constants', fn.type === 'function' && fn.data.fn === '(2)*exp(-x/(3.2))' && fn.data.range[1] === 8 && fn.name === 'fit', fn.data);
check('fixed axis ranges and grid', !L1.axes.x.auto && L1.axes.x.max === 8 && L1.axes.y.max === 2.2 && L1.axes.x.grid && L1.axes.y.grid);
check('text and arrow, in data coordinates', L1.annotations.some(a => a.type === 'arrow' && a.x === 4 && a.y2 === 0.8) && L1.annotations.some(a => a.type === 'text' && a.text === 'k = 1/3.2 s^{-1}' && a.color === '#0000ff'));
check('log scale, reversed axis, right axis', L2.axes.y.scale === 'log10' && L2.axes.x.reverse && L2.axes.y2.show && L2.plots[1].axis === 'y2' && L2.axes.y2.title === 'sA');
check('scatter with filled symbols', L2.plots[0].type === 'scatter' && L2.plots[0].style.symbol === 'diamond' && L2.plots[0].style.fill === '#00ff00');
check('dashed line', L2.plots[1].type === 'line' && L2.plots[1].style.lineStyle === 'dash');
const L3 = byName('Graph2').layers[0];
check('columns with their gap and colour', L3.plots[0].type === 'column' && near(L3.plots[0].style.barWidth, 0.7) && L3.plots[0].style.color === '#ff8000');
check('colour map and contour lines of a matrix', L3.plots[1].type === 'heatmap' && L3.plots[1].data.matrix === m.id && L3.plots[2].type === 'contour');
check('curves of missing tables are reported', p.importInfo.warnings.some(w => /1 curves whose data are not in the project/.test(w)) && L3.plots.length === 3);
// everything draws and saves
for (const g of p.windows.filter(w => w.kind === 'graph')) check('graph draws: ' + g.name, G.toSVG(p, g).length > 3000);
const back = D.parseProject(new TextEncoder().encode(D.serialize(p)));
check('saved as a BluePlot project and read back', back.windows.length === 6 && back.windows.find(w => w.name === 'Graph1').layers[0].plots.length === 2);

// an old project (QtiPlot 0.7.8: <widgets>, colour indexes, the old scale line)
const old = ['QtiPlot 0.7.8 project file', '<widgets>\t2', '<table>', 'table1\t3\t2\t26.02.2006 13:40:02', 'geometry\t10\t12\t460\t222\t',
  'header\t1[X]\t2[Y]\t', 'ColWidth\t100\t100\t', 'com\tcol(1)\t', 'ColType\t0;0/6\t0;0/6\t', 'Comments\t\t\t', 'WindowLabel\t\t2', '<data>', '0\t1\t4.2', '1\t2,5\t3.1', '2\t3\t1.7', '</data>', '</table>',
  '<multiLayer>', 'graph2\t1\t1\t26.02.2006 13:54:34', 'geometry\t370\t298\t504\t446\tactive', 'WindowLabel\t\t2', '<graph>', 'ggeometry\t5\t5\t489\t389',
  'AxesTitles\tX values\tY Values\t\t\t', 'curve\ttable1_1\ttable1_2\t1\t0\t2\t0\t1\t15\t2\t11\t2\t0\t0\t43\t2\t', 'scale\t0\t9\t1\t8\t5\t1\t0\t0\t-4\t5\t1\t8\t5\t\t\t', '</graph>', '</multiLayer>'].join('\n');
const po = Q.parse(old, 'old.qti');
const t1 = po.windows[0].sheets[0].columns, pl = po.windows[1].layers[0].plots[0];
check('old: comma decimals', near(t1[0].data[1], 2.5));
check('old: curve with colour indexes and the old symbol numbers', pl && pl.type === 'scatter' && pl.style.color === '#800000' && pl.style.fill === '#00ff00' && pl.style.symbol === 'diamond', pl && pl.style);
check('old: axis titles and the old scale line', po.windows[1].layers[0].axes.x.title === 'X values' && po.windows[1].layers[0].axes.x.max === 9);
check('not a QtiPlot file', (() => { try { Q.parse('hello', 'x.qti'); return false; } catch (e) { return /not a QtiPlot/.test(e.message); } })());
// ---- fixes from the December 2026 bug hunt (small synthetic projects in QtiPlot's layout)
{
  const head = n => ['QtiPlot 0.9.8 project file', '<scripting-lang>\tmuParser', '<windows>\t' + n];
  const table = (name, nrows, hdr, types, rows, close = true) => ['<table>', name + '\t' + nrows + '\t' + hdr.length + '\t11.12.2026 10:00:00', 'geometry\t10\t12\t420\t300', 'header\t' + hdr.join('\t'), '<com>', '</com>', 'ColType\t' + types.join('\t'), 'Comments\t' + hdr.map(() => '').join('\t'), 'WindowLabel\t\t2', '<data>'].concat(rows, ['</data>'], close ? ['</table>'] : []);
  const graph = curves => ['<multiLayer>', 'Graph1\t1\t1\t11.12.2026 10:04:00', 'geometry\t450\t12\t520\t420', 'WindowLabel\t\t2', '<graph>', 'ggeometry\t0\t0\t250\t400'].concat(curves.map(([x, y]) => 'curve\t' + x + '\t' + y + '\t2\t1\t#ff0000\t0\t1.5\t7\t2\t#ff0000\t-1\t0\t#ffffff\t0\t1\t2\t0\t0\t7\t1'), ['</graph>', '</multiLayer>']);
  const parse = lines => Q.parse(lines.join('\n'), 't.qti');
  const colOf = (pr, ref) => { const b = ref && pr.windows.find(w => w.id === ref.book), sh = b && b.sheets.find(x => x.id === ref.sheet); return sh && sh.columns.find(x => x.id === ref.col); };
  const num = ['0;0/13', '0;0/13'];
  // underscores in column labels and table names
  const pu = parse(head(2).concat(table('T1', 2, ['my_col[X]', 'val[Y]'], num, ['0\t1\t10', '1\t2\t20']), graph([['T1_my_col', 'T1_val']])));
  const cu = pu.windows[1].layers[0].plots[0];
  check('a label with an underscore keeps it, and its curve finds it', pu.windows[0].sheets[0].columns[0].longName === 'my_col' && colOf(pu, cu.data.x) && colOf(pu, cu.data.x).longName === 'my_col', pu.windows[0].sheets[0].columns.map(c => c.longName));
  const pt = parse(head(2).concat(table('My_T', 2, ['a_b[X]', 'y[Y]'], num, ['0\t1\t10', '1\t2\t20']), graph([['My_T_a_b', 'My_T_y']])));
  check('underscores in the table name and the label', colOf(pt, pt.windows[1].layers[0].plots[0].data.x).longName === 'a_b');
  // an empty field in the middle of the header keeps its place
  const pe = parse(head(1).concat(table('T1', 2, ['a[X]', '', 'c[Y]'], ['0;0/13', '0;0/13', '0;0/13'], ['0\t1\t5\t10', '1\t2\t6\t20'])));
  check('an empty header field keeps the columns in place', pe.windows[0].sheets[0].columns.map(c => c.longName + ':' + c.data.join('|')).join() === 'a:1|2,:5|6,c:10|20', pe.windows[0].sheets[0].columns.map(c => c.longName + ':' + c.data.join('|')));
  // two columns of one label: curves use the first, and the import says so
  const pd = parse(head(2).concat(table('T1', 2, ['x[X]', 'y[Y]', 'y[Y]'], ['0;0/13', '0;0/13', '0;0/13'], ['0\t1\t10\t100', '1\t2\t20\t200']), graph([['T1_x', 'T1_y']])));
  check('duplicate labels: the curve uses the first column, with a warning', colOf(pd, pd.windows[1].layers[0].plots[0].data.y).data.join() === '10,20' && pd.importInfo.warnings.some(w => /two columns called y/.test(w)));
  // a table that is not closed does not swallow the next window; a file cut short says so
  const pc = parse(head(2).concat(table('T1', 2, ['x[X]', 'y[Y]'], num, ['0\t1\t10', '1\t2\t20'], false), table('T2', 2, ['x[X]', 'y[Y]'], num, ['0\t7\t70', '1\t8\t80'])));
  check('an unclosed table: the next table is read as its own window', pc.windows.map(w => w.name + ':' + w.sheets[0].columns[1].data.join('|')).join() === 'T1:10|20,T2:70|80' && pc.importInfo.warnings.some(w => /T1 is not closed/.test(w)), [pc.windows.map(w => w.name), pc.importInfo.warnings]);
  const pcut = parse(head(1).concat(table('T1', 2, ['x[X]', 'y[Y]'], num, ['0\t1\t10', '1\t2\t20'], false).slice(0, -1)));
  check('a file that ends inside a table says so', pcut.windows.length === 1 && pcut.importInfo.warnings.some(w => /ends inside the table T1/.test(w)), pcut.importInfo.warnings);
  // sizes in the headers are hints, not allocations
  const t0 = Date.now(), ph = parse(head(1).concat(table('T1', 500000000, ['x[X]', 'y[Y]'], num, ['0\t1\t10', '1\t2\t20'])));
  check('a row count of 500 million in the header', ph.windows[0].sheets[0].columns[0].data.length === 2 && Date.now() - t0 < 2000);
  const pf = parse(head(1).concat(table('T1', 2, ['x[X]', 'y[Y]'], num, ['0\t1\t10', '400000000\t2\t20'])));
  check('a row number of 400 million is left out with a warning', pf.windows[0].sheets[0].columns[0].data.length === 1 && pf.importInfo.warnings.some(w => /above 10 million/.test(w)));
  const pm = parse(head(2).concat(['<matrix>', 'M\t100000\t100000\t11.12.2026 10:01:00', 'geometry\t40\t40\t360\t260', 'Coordinates\t-1\t1\t-1\t1', '<data>', '0\t1\t2', '</data>', '</matrix>'], table('T1', 2, ['x[X]', 'y[Y]'], num, ['0\t1\t10', '1\t2\t20'])));
  check('a 100000 × 100000 matrix is left out with a warning, the rest opens', pm.windows.map(w => w.name).join() === 'T1' && pm.importInfo.warnings.some(w => /too large/.test(w)), [pm.windows.map(w => w.name), pm.importInfo.warnings]);
  // a date that does not exist does not roll over into the next month
  const pdt = parse(head(1).concat(table('T1', 2, ['x[X]', 'd[Y]'], ['0;0/13', '2;dd.MM.yyyy'], ['0\t1\t31.02.2026', '1\t2\t01.03.2026'])));
  const dc = pdt.windows[0].sheets[0].columns[1];
  check('31.02.2026 is not read as 3 March: the column keeps its text, with a warning', dc.type === 'text' && dc.data[0] === '31.02.2026' && pdt.importInfo.warnings.some(w => /31\.02\.2026/.test(w)), [dc.type, dc.data, pdt.importInfo.warnings]);
  const pok = parse(head(1).concat(table('T1', 2, ['x[X]', 'd[Y]'], ['0;0/13', '2;yyyy-MM-dd hh:mm:ss.zzz'], ['0\t1\t2026-02-28 23:59:59.500', '1\t2\t2024-02-29 00:00:00.000'])));
  check('valid dates with milliseconds and a leap day', pok.windows[0].sheets[0].columns[1].type === 'date' && pok.windows[0].sheets[0].columns[1].data[0] === Date.UTC(2026, 1, 28, 23, 59, 59, 500) && pok.windows[0].sheets[0].columns[1].data[1] === Date.UTC(2024, 1, 29));
}
done('qtiplot');
