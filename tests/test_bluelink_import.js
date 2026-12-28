/* BlueMolPlot tests: Blue links from BlueMolecule and BlueMolDraft (src/blue-link.js, the 'bluelink' importer of
 * io.js): each table becomes a sheet with its units and roles, its graph a graph with the sender's series, types and
 * axes; molecules are left to the other apps, with a note. */
'use strict';
const { load, check, done, throws } = require('./harness');
const BP = load('blue-link', 'util', 'imagex', 'zip', 'formula', 'data', 'io', 'stats', 'draw', 'graph', 'plottypes', 'plot3d', 'make');
const IO = BP.io, D = BP.data, G = BP.graph, M = BP.make, BL = globalThis.BlueLink;

function open(name, text) {
  const r = IO.importBytes(name, new TextEncoder().encode(text));
  const p = D.newProject('T');
  const sheets = r.sheets.map(s => { const sh = D.newSheet(s.name, 0); for (const c of s.columns) D.addColumn(sh, c); return sh; });
  const book = D.newBook(p, { name: 'B', sheets });
  const graphs = (r.graphs || []).map(spec => M.fromSpec(p, book, spec)).filter(Boolean);
  return { r, p, book, graphs };
}
const colName = (p, ref) => { const c = ref && D.colOf(p, ref); return c ? c.longName || c.name : ''; };

const ir = BL.make({ app: 'BlueMolecule', version: '2.8.0' }, 'bluemolplot', 'IR spectrum of water.log', [
  BL.table('IR spectrum', [
    { name: 'Wavenumber', units: 'cm⁻¹', role: 'X', values: [4000, 3500, 3000, 2500, 2000] }, { name: 'Absorbance', role: 'Y', values: [0, 0.2, 1, 0.3, 0] },
    { name: 'Wavenumber', units: 'cm⁻¹', role: 'X', values: [3756, 3657, 1595] }, { name: 'Sticks', units: 'km/mol', role: 'Y', values: [56.2, 2.1, 71.0] }],
  { title: 'IR spectrum of water.log', series: [{ x: 0, y: 1, name: 'Absorbance', type: 'line' }, { x: 2, y: 3, name: 'Sticks', type: 'stem' }], x: { title: 'Wavenumber (cm⁻¹)', reverse: true }, y: { title: 'Absorbance' } }, 'From water.log'),
  BL.molecule('water', { smiles: 'O' })]);
{
  const { r, p, book, graphs } = open('IR_spectrum.bplotlink', BL.stringify(ir));
  check('a link is recognised as one (by its content and extension)', r.format === 'bluelink' && /Blue link/.test(r.formatName), r.format);
  const sh = book.sheets[0];
  check('its table is a sheet named after it, with the columns, units and roles', sh.name === 'IR spectrum' && sh.columns.length === 4 && sh.columns[0].role === 'X' && sh.columns[2].role === 'X' && sh.columns[3].units === 'km/mol' && sh.columns[0].longName === 'Wavenumber',
    sh.columns.map(c => [c.longName, c.units, c.role]));
  check('columns of different lengths are kept', sh.columns[0].data.length === 5 && sh.columns[2].data.length === 3 && sh.columns[3].data[2] === 71);
  check('the book title and the note say where it came from', r.title === 'IR spectrum of water.log' && /Sent from BlueMolecule 2\.8\.0/.test(r.info), r.info);
  check('the molecule is left out, with a note', r.warnings.some(w => /molecule “water” is for BlueMolecule or BlueMolDraft/.test(w)), r.warnings);
  check('its graph is made', graphs.length === 1);
  const L = graphs[0].layers[0];
  check('with the sender\'s series and types', L.plots.length === 2 && L.plots[0].type === 'line' && L.plots[1].type === 'stem' && L.plots.map(pl => pl.name).join() === 'Absorbance,Sticks', L.plots.map(pl => [pl.type, pl.name]));
  check('each series on its own x column', colName(p, L.plots[1].data.x) === 'Wavenumber' && L.plots[1].data.x.col !== L.plots[0].data.x.col);
  check('the axes keep their titles and the reversed wavenumbers', L.axes.x.title === 'Wavenumber (cm⁻¹)' && L.axes.x.reverse === true && L.axes.y.title === 'Absorbance' && L.title === 'IR spectrum of water.log', [L.axes.x, L.axes.y.title]);
  check('the graph draws', (G.render(p, graphs[0], BP.draw.svgPainter(600, 400), {}).layers || []).every(x => !x.error));
}
{
  // a log axis, a second y axis, no graph for one of two tables
  const link = BL.make({ app: 'BlueMolecule' }, 'bluemolplot', 'Convergence', [
    BL.table('Criteria', [{ name: 'Step', role: 'X', values: [1, 2, 3] }, { name: 'RMS force', values: [10, 1, 0.1] }, { name: 'Energy', units: 'Eh', values: [-1, -1.1, -1.11] }],
      { series: [{ x: 0, y: 1, type: 'linesymbol' }, { x: 0, y: 2, type: 'line', axis: 'y2' }], x: { title: 'Step' }, y: { title: 'RMS force / threshold', scale: 'log10' } }),
    BL.table('Raw', [{ name: 'a', values: [1, 2] }])]);
  const { book, graphs } = open('conv.bplotlink', BL.stringify(link));
  const L = graphs[0].layers[0];
  check('two tables, two sheets; only the one with a graph gets one', book.sheets.length === 2 && graphs.length === 1);
  check('a log axis and a second y axis', L.axes.y.scale === 'log10' && L.plots[1].axis === 'y2' && L.axes.y2.show === true, [L.axes.y.scale, L.plots.map(p => p.axis)]);
}
throws('a link with molecules only is refused with a reason', () => IO.importBytes('m.bplotlink', new TextEncoder().encode(BL.stringify(BL.make({ app: 'BlueMolDraft' }, 'bluemolplot', 'm', [BL.molecule('x', { smiles: 'C' })])))), /no table for BlueMolPlot/);
throws('a link from a newer app asks for an update', () => IO.importBytes('n.bplotlink', new TextEncoder().encode('{"format":"blue-link","version":7,"items":[{"type":"table"}]}')), /newer app/);
check('ordinary JSON tables still read as JSON', IO.importBytes('t.json', new TextEncoder().encode('[{"a":1},{"a":2}]')).format === 'json');
done('Blue links');
