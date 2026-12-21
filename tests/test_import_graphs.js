/* BlueMolPlot tests: graphs that come with imported files — charts of Excel and OpenDocument spreadsheets, and the plot
 * a GROMACS .xvg file describes. The spreadsheets are made by tests/fixtures/make_charts.py (openpyxl), the .ods by
 * converting that workbook with LibreOffice. */
'use strict';
const { load, check, done, fixture } = require('./harness');
const BP = load('util', 'imagex', 'zip', 'formula', 'data', 'io', 'stats', 'draw', 'graph', 'plottypes', 'plot3d', 'make');
const IO = BP.io, D = BP.data, G = BP.graph, M = BP.make;

/** Import like the app: a book of the file's sheets, then a graph for each description. */
function open(name, bytes) {
  const r = IO.importBytes(name, bytes || new Uint8Array(fixture(name)));
  const p = D.newProject('T');
  const sheets = r.sheets.map(s => { const sh = D.newSheet(s.name, 0); for (const c of s.columns) D.addColumn(sh, c); return sh; });
  const book = D.newBook(p, { name: 'B', sheets });
  const graphs = (r.graphs || []).map(spec => M.fromSpec(p, book, spec)).filter(Boolean);
  return { r, p, book, graphs };
}
const colName = (p, ref) => { const c = ref && D.colOf(p, ref); return c ? c.longName || c.name : ''; };
const drawsCleanly = (p, g) => { const info = G.render(p, g, BP.draw.svgPainter(600, 400), {}); return (info.layers || []).every(L => !L.error && (L.plots || []).every(q => !q || !q.error)); };

for (const file of ['charts.xlsx', 'charts.ods']) {
  const { r, p, graphs } = open(file);
  check(file + ': four charts become four graphs', graphs.length === 4, [graphs.length, r.warnings]);
  const [sc, st, lg, pie] = graphs;
  const L = sc.layers[0];
  check(file + ': the scatter chart: title, axis titles, two series against Time', sc.name === 'Signals over time' && L.title === 'Signals over time' && L.axes.x.title === 'Time (s)' && L.axes.y.title === 'Signal (mV)' && L.plots.length === 2 && L.plots.every(pl => colName(p, pl.data.x) === 'Time'), [L.axes.x.title, L.axes.y.title, L.plots.map(pl => colName(p, pl.data.x))]);
  check(file + ': series names, colour and error bars', L.plots.map(pl => pl.name).join() === 'Signal A,Signal B' && L.plots[0].style.color === '#ff0000' && colName(p, L.plots[0].data.yErr) === 'Error A', L.plots.map(pl => [pl.name, pl.style.color, colName(p, pl.data.yErr)]));
  check(file + ': the stacked column chart', st.layers[0].barMode === 'stack' && st.layers[0].plots.every(pl => pl.type === 'column' && colName(p, pl.data.x) === 'Group'), st.layers[0].plots.map(pl => pl.type));
  check(file + ': a log axis', lg.layers[0].axes.y.scale === 'log10');
  check(file + ': a pie on the second sheet, with its legend', pie.layers[0].type === 'pie' && colName(p, pie.layers[0].plots[0].data.y) === 'Share' && pie.layers[0].legend.show);
  check(file + ': every graph draws', graphs.every(g => drawsCleanly(p, g)));
}
{
  // a workbook without charts has no graphs, and a chart whose data are elsewhere is left out with a warning
  const plain = BP.zip.writeZip([{ name: 'xl/workbook.xml', data: '<workbook><sheets><sheet name="S" r:id="rId1"/></sheets></workbook>' }, { name: 'xl/_rels/workbook.xml.rels', data: '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>' }, { name: 'xl/worksheets/sheet1.xml', data: '<worksheet><sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData></worksheet>' }]);
  check('a workbook without charts: no graphs', open('plain.xlsx', plain).graphs.length === 0);
}
{
  const txt = '# GROMACS\n@    title "RMSD"\n@    xaxis  label "Time (ns)"\n@    yaxis  label "RMSD (nm)"\n@TYPE xy\n@ s0 legend "Backbone"\n@ s1 legend "Ligand"\n0 0.1 0.2\n1 0.15 0.25\n2 0.12 0.3\n';
  const { p, graphs } = open('rmsd.xvg', new TextEncoder().encode(txt));
  const L = graphs[0] && graphs[0].layers[0];
  check('.xvg: the graph it describes', graphs.length === 1 && L.title === 'RMSD' && L.axes.x.title === 'Time (ns)' && L.axes.y.title === 'RMSD (nm)' && L.plots.map(pl => pl.type + ':' + pl.name).join() === 'line:Backbone,line:Ligand' && L.legend.show, L && [L.title, L.axes.x.title, L.axes.y.title, L.plots.map(pl => pl.name)]);
  check('.xvg graph draws', drawsCleanly(p, graphs[0]));
  const one = open('one.xvg', new TextEncoder().encode('@ title "Energy"\n@ xaxis label "Time (ps)"\n@ yaxis label "E (kJ/mol)"\n@TYPE xydy\n0 1 0.1\n1 2 0.2\n')).graphs[0].layers[0];
  check('.xvg with error bars (xydy): one series with its errors, no legend', one.plots.length === 1 && !!one.plots[0].data.yErr && !one.legend.show && one.axes.y.title === 'E (kJ/mol)');
  const bars = open('bars.xvg', new TextEncoder().encode('@TYPE bar\n@ yaxes scale Logarithmic\n1 10\n2 100\n')).graphs[0].layers[0];
  check('.xvg bars on a log axis', bars.plots[0].type === 'column' && bars.axes.y.scale === 'log10');
}
done('import graphs');
