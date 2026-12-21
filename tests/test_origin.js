/* BlueMolPlot tests: Origin projects (src/origin.js). The test writes its own small .opj and .opju files, record by record,
 * from the layout the reader expects, so that no third-party project files are needed. (The reader was also checked by
 * hand against real projects saved by Origin 7.5 to 2022b and Origin 2019.) */
'use strict';
const { load, check, near, throws, done } = require('./harness');
const BP = load('util', 'data', 'formula', 'draw', 'graph', 'plottypes', 'origin');
const O = BP.origin;

// ---------------------------------------------------------------- .opj writing helpers
const B = (...parts) => Buffer.concat(parts.map(p => (Buffer.isBuffer(p) ? p : Buffer.from(p))));
function block(bytes) {
  const n = bytes.length, head = Buffer.alloc(5);
  head.writeUInt32LE(n, 0); head[4] = 10;
  return n ? B(head, bytes, [10]) : head;
}
const END = block(Buffer.alloc(0));
/** A record of n bytes with fields: [offset, 'u8'|'u16'|'i16'|'i32'|'u32'|'f64'|'str'|'bytes', value]. */
function rec(n, fields) {
  const b = Buffer.alloc(n);
  for (const [o, t, v] of fields || []) {
    if (t === 'u8') b[o] = v;
    else if (t === 'u16') b.writeUInt16LE(v, o);
    else if (t === 'i16') b.writeInt16LE(v, o);
    else if (t === 'i32') b.writeInt32LE(v, o);
    else if (t === 'u32') b.writeUInt32LE(v, o);
    else if (t === 'f64') b.writeDoubleLE(v, o);
    else if (t === 'str') b.write(v, o, 'latin1');
    else if (t === 'bytes') Buffer.from(v).copy(b, o);
  }
  return b;
}
const doubles = vals => { const b = Buffer.alloc(vals.length * 8); vals.forEach((v, i) => b.writeDoubleLE(v, i * 8)); return b; };
/** Text & numeric cells (10-byte elements, or longer for text): flag 0 + double, or flag 1 + text. */
function mixed(vals, size) {
  const b = Buffer.alloc(vals.length * size);
  vals.forEach((v, i) => { if (typeof v === 'string') { b[i * size] = 1; b.write(v, i * size + 2, 'latin1'); } else b.writeDoubleLE(v, i * size + 2); });
  return b;
}
const MISSING = -1.23456789e-300;
function dataset(name, type, size, data, rows) {
  return B(block(rec(0x9A, [[0x16, 'u16', type], [0x19, 'i32', rows], [0x21, 'i32', rows], [0x3D, 'u8', size], [0x58, 'str', name]])), block(data), END);
}
function func(name, formula, points, from, step) {
  return B(block(rec(0x9A, [[0x16, 'u16', 0x60b1], [0x21, 'i32', points], [0x25, 'f64', from], [0x2D, 'f64', step], [0x3D, 'u8', 8], [0x58, 'str', name]])), block(Buffer.from(formula + '\0', 'latin1')), END);
}
function windowHeader(name, o) {
  o = o || {};
  const f = [[0x02, 'str', name], [0x1B, 'i16', o.l || 10], [0x1D, 'i16', o.t || 10], [0x1F, 'i16', o.r || 400], [0x21, 'i16', o.b || 300], [0x32, 'u8', o.state || 0], [0x69, 'u8', o.flags || 0]];
  if (o.width) f.push([0x23, 'i16', o.width], [0x25, 'i16', o.height]);
  if (o.template) f.push([0x45, 'str', o.template]);
  if (o.label) f.push([0xC3, 'str', o.label]);
  return block(rec(0xE0, f));
}
function annotation(name, kind, o) {
  o = o || {};
  const h = rec(0x70, [[0x02, 'u8', kind], [0x03, 'i16', o.l || 100], [0x05, 'i16', o.t || 100], [0x07, 'i16', o.r || 300], [0x09, 'i16', o.b || 150], [0x28, 'u8', o.attach === undefined ? 0x22 : o.attach], [0x33, 'bytes', o.color || [0, 0, 0, 0]], [0x46, 'str', name]]);
  const d1 = o.d1 || rec(0x3E, []);
  return B(block(h), block(d1), block(o.text !== undefined ? Buffer.from(o.text + '\0', 'latin1') : Buffer.alloc(0)), END);
}
function columnRecord(name, role, format, comment) {
  return B(block(rec(0x150, [[0x11, 'u8', role], [0x12, 'str', name], [0x1E, 'u8', format]])), block(Buffer.from(comment || '', 'latin1')));
}
function curveRecord(o) {
  const f = [[0x04, 'u16', o.y], [0x23, 'u16', o.x || 0], [0x4C, 'u8', o.type], [0x11, 'u8', o.connect === undefined ? 1 : o.connect], [0x12, 'u8', o.lineStyle || 0], [0x15, 'u16', (o.lineWidth || 1) * 500],
    [0x17, 'u8', o.symbol || 0], [0x18, 'u8', o.interior || 0], [0x19, 'u16', (o.symbolSize || 9) * 500]];
  if (o.lineColor) f.push([0x16A, 'bytes', o.lineColor]);
  if (o.symbolColor) f.push([0x132, 'bytes', o.symbolColor]);
  return B(block(rec(0x170, f)), END);
}
const axisParams = (minorGrid, majorGrid, labels1, line1, labels2, line2, tickSize) => B(...[minorGrid, majorGrid, labels1, line1, labels2, line2].map((v, k) => block(rec(0x30, [[0x26, 'u8', v]].concat(k === 2 && tickSize ? [[0x15, 'u16', tickSize]] : [])))), END);
function layer(header, annotations, curves, axes) {
  return B(block(header), ...annotations, END, ...curves, END, END /* axis breaks */, ...(axes || [END, END, END]));
}
const opjHead = version => B('CPYA 4.2673 552#\n', block(rec(0x30, [[0x1B, 'f64', version]])), END);
function tree(folders) {
  // root folder holding files [[type, id]] and sub-folders [{name, files, folders, active}]
  const folder = f => B(block(rec(0x20, [[0x02, 'u8', f.active ? 1 : 0]])), END, block(Buffer.from(f.name, 'latin1')), END /* no properties */,
    block(rec(4, [[0, 'u32', f.files.length]])), ...f.files.map(([type, id]) => B(END, block(rec(8, [[0, 'u32', type], [4, 'u32', id]])), END)),
    block(rec(4, [[0, 'u32', (f.folders || []).length]])), ...(f.folders || []).map(folder));
  return B(block(rec(4, [])), block(rec(16, [])), folder(folders), END);
}

// ---------------------------------------------------------------- an .opj project
function sampleOpj() {
  const parts = [opjHead(9.2)];
  // datasets 1..6: Data_A (x), Data_B (y, with a missing value), Data_C (text & numeric), Data_D (y err), Book2 sheet 2, a function
  parts.push(dataset('Data_A', 0x5121, 10, mixed([1, 2, 3, 4, 5], 10), 5));
  parts.push(dataset('Data_B', 0x6121, 10, mixed([2.5, MISSING, 6.5, 8.5, 10.5], 10), 5));
  parts.push(dataset('Data_C', 0x6121, 14, mixed(['low', 'mid', 3, 'high', 'top'], 14), 5));
  parts.push(dataset('Data_D', 0x6001, 8, doubles([0.1, 0.2, 0.3, 0.2, 0.1]), 5));
  parts.push(dataset('Two_A@2', 0x6001, 8, doubles([9, 8]), 2));
  parts.push(func('F1', 'sin(x)', 50, MISSING, MISSING));
  parts.push(dataset('MBook1', 0x6001, 8, doubles([1, 2, 3, 4, 5, 6]), 6));
  parts.push(END);
  // windows: the workbook Data (with long names, units, a formula), the matrix, a graph
  parts.push(windowHeader('Data', { label: 'Measured data', l: 20, t: 30, r: 520, b: 330 }));
  parts.push(layer(rec(0x110, [[0xD2, 'str', 'Readings']]), [annotation('B', 0x00, { d1: rec(0x3E, [[0, 'str', 'col(A)*2']]) }), annotation('D', 0x00, { d1: rec(0x3E, [[0, 'str', '(3 - Abs(col(A) - 3)) / 10']]) })],
    [columnRecord('A', 3, 0x09, 'Time\r\ns\r\nstart of run'), columnRecord('B', 0, 0x09, 'Signal\r\nmV@${hidden}'), columnRecord('C', 0, 0x09, ''), columnRecord('D', 2, 0x00, '')]));
  parts.push(END);
  parts.push(windowHeader('Two', { label: '' }));
  parts.push(layer(rec(0x110, []), [], [columnRecord('A', 0, 0, '')]));
  parts.push(layer(rec(0x110, []), [], [columnRecord('A', 0, 0, '')]));
  parts.push(END);
  parts.push(windowHeader('MBook1', { state: 1 }));
  parts.push(layer(rec(0x110, [[0x2B, 'i16', 3], [0x52, 'i16', 2]]), [annotation('X1', 6, { d1: rec(0x3E, [[0, 'str', '0']]) }), annotation('X2', 6, { d1: rec(0x3E, [[0, 'str', '10']]) }), annotation('Y1', 6, { d1: rec(0x3E, [[0, 'str', '-1']]) }), annotation('Y2', 6, { d1: rec(0x3E, [[0, 'str', '1']]) })], []));
  parts.push(END);
  const lh = rec(0x110, [[0x0F, 'f64', 0], [0x17, 'f64', 6], [0x1F, 'f64', 1], [0x37, 'u8', 1], [0x38, 'u8', 0], [0x3A, 'f64', 1], [0x42, 'f64', 100], [0x4A, 'f64', 0], [0x62, 'u8', 1], [0x63, 'u8', 1],
    [0x71, 'i16', 600], [0x73, 'i16', 300], [0x75, 'i16', 2800], [0x77, 'i16', 2100]]);
  parts.push(windowHeader('Graph1', { width: 3300, height: 2550, template: 'LINESYMB', label: 'Calibration', state: 2, l: 300, t: 40, r: 900, b: 500 }));
  parts.push(layer(lh, [
    annotation('XB', 0x00, { text: '%(?X)' }), annotation('YL', 0x00, { text: '\\i(I) (\\g(m)A\\+(2))', d1: rec(0x3E, [[4, 'u8', 30]]) }), annotation('YR', 0x00, { text: 'hidden title', attach: 0x32 }),
    annotation('Legend', 0x00, { text: '\\l(1) %(1)\r\n\\l(3) My fit', d1: rec(0x3E, [[4, 'u8', 20]]) }),   // Origin counts the error bars (curve 2) too
    annotation('Text1', 0x00, { text: 'Run \\b(7)', l: 1650, t: 255, r: 2400, b: 400, color: [0, 0, 255, 1] }),
    annotation('Arrow', 0x22, { attach: 0x22, d1: rec(0x78, [[0, 'u8', 2], [0x11, 'u8', 2], [0x13, 'u16', 1000], [0x20, 'f64', 1], [0x28, 'f64', 3], [0x40, 'f64', 10], [0x48, 'f64', 50]]) })
  ], [
    curveRecord({ y: 2, x: 1, type: 202, lineWidth: 1.5, symbol: 2, symbolSize: 8, lineColor: [255, 0, 0, 1], symbolColor: [255, 0, 0, 1] }),
    curveRecord({ y: 4, x: 1, type: 231 }),
    curveRecord({ y: 6, type: 200, lineStyle: 1, lineColor: [0, 128, 0, 1] }),
    curveRecord({ y: 3, x: 1, type: 203 })
  ], [axisParams(0, 0x40, 0x40, 0x40, 0, 0x40, 18), axisParams(0, 0, 0x40, 0x40, 0, 0x40), END]));
  parts.push(END, END);   // the graph's layers end, then the windows end
  // parameters (none: an empty name, then an empty record), notes (one, and the results log), the project tree
  parts.push(Buffer.from([0, 0, 0, 0, 10]), END);
  parts.push(block(rec(0x40, [[0, 'i32', 50], [4, 'i32', 60], [8, 'i32', 450], [12, 'i32', 360], [0x18, 'u8', 0], [0x3C, 'u32', 0]])), block(Buffer.from('ReadMe', 'latin1')), block(Buffer.from('First line\r\nSecond line', 'latin1')));
  parts.push(block(rec(0x40, [])), block(Buffer.from('ResultsLog', 'latin1')), block(Buffer.from('[fit] chi^2 = 1.2', 'latin1')));
  parts.push(END);
  parts.push(tree({ name: 'proj', files: [[0x100000, 0]], folders: [{ name: 'Raw data', active: true, files: [[0, 0], [0, 1], [0, 2]] }, { name: 'Figures', files: [[0, 3]] }] }));
  return B(...parts);
}

const p = O.parse(sampleOpj(), 'calibration.opj');
check('opj: isOrigin', O.isOrigin(sampleOpj()) && !O.isOrigin(Buffer.from('QtiPlot 0.9.8 project file')));
check('opj: version and source', /Origin 2015/.test(p.importInfo.version) && /\.opj/.test(p.importInfo.version), p.importInfo.version);
check('opj: project name', p.name === 'calibration');
const book = p.windows.find(w => w.kind === 'book' && w.name === 'Data');
check('opj: workbook', !!book && book.title === 'Measured data');
const sh = book && book.sheets[0];
check('opj: sheet name', sh && sh.name === 'Readings', sh && sh.name);
const [A, Bc, C, Dc] = sh ? sh.columns : [];
check('opj: column roles', A && A.role === 'X' && Bc.role === 'Y' && Dc.role === 'yErr', sh && sh.columns.map(c => c.role));
check('opj: long name, units, comments', A.longName === 'Time' && A.units === 's' && A.comments === 'start of run', [A.longName, A.units, A.comments]);
check('opj: hidden options are dropped', Bc.longName === 'Signal' && Bc.units === 'mV', [Bc.longName, Bc.units]);
check('opj: numbers and missing values', near(Bc.data[0], 2.5) && Number.isNaN(Bc.data[1]) && near(Bc.data[4], 10.5), Bc.data);
check('opj: a column formula that does not give the column\'s values stays in the comments', /Origin formula: col\(A\)\*2/.test(Bc.comments) && !Bc.formula, [Bc.comments, Bc.formula]);
check('opj: a column formula that gives Origin\'s values becomes a kept formula', Dc.formula === '(3 - abs(col(A) - 3)) / 10' && !/Origin formula/.test(Dc.comments), [Dc.formula, Dc.comments]);
check('opj: … and Origin formulas BlueMolPlot cannot use are counted', p.importInfo.warnings.some(w => /1 Origin column formula uses/.test(w)), p.importInfo.warnings);
check('opj: LabTalk to BlueMolPlot formulas', O.originFormula('Col(A)*2 + wcol(2)', ['A', 'B']) === 'col(A)*2 + B' && O.originFormula('max(col(B)) - Min(A)', ['A', 'B']) === 'maxof(col(B)) - minof(A)' && O.originFormula('nint(A)+int(B)', []) === 'round(A)+trunc(B)'
  && O.originFormula('col(A)*$(x)', []) === null && O.originFormula('[Book2]Sheet1!A', []) === null && O.originFormula('rnd()', []) === null && O.originFormula('A=1;B', []) === null && O.originFormula('wcol(9)', ['A']) === null);
check('opj: text & numeric cells', C.data[0] === 'low' && C.data[2] === 3 && C.data[4] === 'top', C.data);
check('opj: plain doubles', near(Dc.data[2], 0.3) && Dc.data.length === 5);
const two = p.windows.find(w => w.name === 'Two');
check('opj: books with several sheets', two && two.sheets.length === 1 && two.sheets[0].name === 'Sheet2' && two.sheets[0].columns[0].data[1] === 8, two && two.sheets.map(s => s.name));
const m = p.windows.find(w => w.kind === 'matrix');
check('opj: matrix size and coordinates', m && m.nx === 3 && m.ny === 2 && m.x0 === 0 && m.x1 === 10 && m.y0 === -1 && m.y1 === 1 && m.z[5] === 6, m && [m.nx, m.ny, m.x0, m.x1, m.y0, m.y1]);
check('opj: minimized window state', m && m.geom.state === 'min');
const note = p.windows.find(w => w.kind === 'note');
check('opj: note', note && note.name === 'ReadMe' && note.text === 'First line\nSecond line', note && note.text);
check('opj: results log', p.log && /chi\^2 = 1\.2/.test(p.log[0].blocks[0].text));
// folders and the active one
const folder = name => p.folders.find(f => f.name === name);
check('opj: folders', !!folder('Raw data') && !!folder('Figures'));
check('opj: windows in their folders', book.folder === folder('Raw data').id && p.windows.find(w => w.kind === 'graph').folder === folder('Figures').id);
check('opj: windows outside the active folder start closed', p.windows.find(w => w.kind === 'graph').geom.open === false && book.geom.open === true);
check('opj: window places kept', book.geom.x === 20 && book.geom.y === 30 && book.geom.w === 500, book.geom);
// the graph
const g = p.windows.find(w => w.kind === 'graph');
check('opj: graph label', g && g.label === 'Calibration');
check('opj: page keeps the shape of Origin\'s page', g.page.width === 160 && Math.abs(g.page.height - 124) <= 1, g.page);
check('opj: text sizes: the tick labels set the page\'s size; a title and the legend keep their own', g.page.fontSize === 11.5 && g.layers[0].axes.y.titleSize === 17 && !g.layers[0].axes.x.titleSize && g.layers[0].legend.size === 11.5, [g.page.fontSize, g.layers[0].axes.y.titleSize, g.layers[0].axes.x.titleSize, g.layers[0].legend.size]);
const L = g.layers[0];
check('opj: axis ranges', !L.axes.x.auto && L.axes.x.min === 0 && L.axes.x.max === 6 && L.axes.x.step === 1, L.axes.x);
check('opj: log y axis', L.axes.y.scale === 'log10' && L.axes.y.min === 1 && L.axes.y.max === 100, L.axes.y);
check('opj: major grid on x only', L.axes.x.grid === true && !L.axes.y.grid);
check('opj: axis title from %(?X)', L.axes.x.title === 'Time (s)', L.axes.x.title);
check('opj: rich text title', L.axes.y.title === '\\it{I} (μA^{2})', L.axes.y.title);
check('opj: hidden titles are not used', !L.axes.y2.show && L.axes.y2.title !== 'hidden title', L.axes.y2);
const [pl1, pl2, pl3] = L.plots;
check('opj: line + symbol curve', pl1 && pl1.type === 'linesymbol' && pl1.data.y.col === Bc.id && pl1.data.x.col === A.id);
check('opj: curve style', pl1.style.color === '#ff0000' && near(pl1.style.lineWidth, 1.5) && pl1.style.symbol === 'circle', pl1.style);
check('opj: error bars join their curve', pl1.data.yErr && pl1.data.yErr.col === Dc.id);
check('opj: function curve over the x range', pl2 && pl2.type === 'function' && pl2.data.fn === 'sin(x)' && pl2.data.range[0] === 0 && pl2.data.range[1] === 6, pl2 && pl2.data);
check('opj: dashed green line', pl2.style.color === '#008000' && pl2.style.lineStyle === 'dash');
check('opj: column curve', pl3 && pl3.type === 'column');
check('opj: legend names', L.legend.show && pl1.name === 'Signal' && pl2.name === 'My fit', [pl1.name, pl2.name]);
const txt = L.annotations.find(a => a.type === 'text');
check('opj: text label in page coordinates', txt && txt.text === 'Run \\bf{7}' && txt.coords === 'page' && near(txt.x, 0.5) && txt.color === '#0000ff', txt);
const arr = L.annotations.find(a => a.type === 'arrow');
check('opj: arrow in data coordinates', arr && arr.coords === 'data' && arr.x === 1 && arr.x2 === 3 && arr.y === 10 && arr.y2 === 50 && near(arr.width, 2), arr);
check('opj: the maximized window is the active one', p.active === g.id || g.geom.open === false);
check('opj: nothing reported missing', !p.importInfo.warnings.some(w => /could not|Not imported/.test(w)), p.importInfo.warnings);
throws('opj: not an Origin file', () => O.parse(Buffer.from('hello world'), 'x.opj'), /not an Origin project/);
// a damaged file keeps what came before the damage
{
  const full = sampleOpj(), cut = full.subarray(0, Math.floor(full.length * 0.62));
  let q = null;
  try { q = O.parse(cut, 'cut.opj'); } catch (e) { q = e; }
  check('opj: a cut file opens what it can', q && q.windows && q.windows.some(w => w.kind === 'book') && q.importInfo.warnings.some(w => /could not be read/.test(w)), q && (q.message || q.importInfo.warnings));
}
// a graph whose second layer sits on the first: one layer with a right y axis
{
  const parts = [opjHead(9.95)];
  parts.push(dataset('Book1_A', 0x6001, 8, doubles([1, 2, 3]), 3), dataset('Book1_B', 0x6001, 8, doubles([4, 5, 6]), 3), dataset('Book1_C', 0x6001, 8, doubles([40, 50, 60]), 3), END);
  parts.push(windowHeader('Book1'), layer(rec(0x110, []), [], [columnRecord('A', 3, 0), columnRecord('B', 0, 0), columnRecord('C', 0, 0)]), END);
  const lay = (ylo, yhi) => rec(0x110, [[0x0F, 'f64', 0], [0x17, 'f64', 4], [0x3A, 'f64', ylo], [0x42, 'f64', yhi], [0x71, 'i16', 1000], [0x73, 'i16', 500], [0x75, 'i16', 5000], [0x77, 'i16', 4000]]);
  parts.push(windowHeader('Graph1', { width: 6600, height: 5100 }));
  parts.push(layer(lay(0, 10), [annotation('legend', 0x00, { text: '\\l(1.1) %(1.1)\r\n\\l(2.1) Second axis' }), annotation('YL', 0x00, { text: 'left' })], [curveRecord({ y: 2, x: 1, type: 200 })], [axisParams(0, 0, 0x40, 0x40, 0, 0x40), axisParams(0, 0, 0x40, 0x40, 0, 0x40), END]));
  parts.push(layer(lay(0, 100), [annotation('YR', 0x00, { text: 'right' })], [curveRecord({ y: 3, x: 1, type: 200 })], [axisParams(0, 0, 0, 0, 0, 0x40), axisParams(0, 0, 0, 0, 0x40, 0x40), END]));
  parts.push(END, END, Buffer.from([0, 0, 0, 0, 10]), END);
  const q = O.parse(B(...parts), 'twoaxes.opj');
  const qg = q.windows.find(w => w.kind === 'graph'), QL = qg.layers[0];
  check('opj: double-Y layers become one layer', qg.layers.length === 1 && QL.plots.length === 2 && QL.plots[1].axis === 'y2', qg.layers.map(l => l.plots.length));
  check('opj: right axis range and title', QL.axes.y2.show && QL.axes.y2.min === 0 && QL.axes.y2.max === 100 && QL.axes.y2.title === 'right' && QL.axes.y.title === 'left', QL.axes.y2);
  check('opj: legend across layers', QL.legend.show && QL.plots[1].name === 'Second axis', QL.plots.map(x => x.name));
  check('opj: Origin 2019+ pages are 600 dpi', qg.page.width === 160 && qg.page.height === 124, qg.page);
}

// ---------------------------------------------------------------- .opju writing helpers
function varint(v) { const out = []; do { let c = v % 128; v = Math.floor(v / 128); if (v) c |= 0x80; out.push(c); } while (v); return Buffer.from(out); }
/** The run compression of .opju records: c < 0x40, c bytes as they are; 0x80 | (n - 3), n zero bytes; 0xC0 | (n - 3) and a
 * byte, that byte n times (n from 3 to 66). */
function zeroRuns(b) {
  const out = [], lit = [];
  const flush = () => { while (lit.length) { const k = Math.min(63, lit.length); out.push(k, ...lit.splice(0, k)); } };
  let i = 0;
  while (i < b.length) {
    let r = 1;
    while (i + r < b.length && b[i + r] === b[i] && r < 66) r++;
    if (r >= 3) { flush(); if (b[i] === 0) out.push(0x80 | (r - 3)); else out.push(0xC0 | (r - 3), b[i]); i += r; continue; }
    lit.push(b[i++]);
  }
  flush();
  return Buffer.from(out);
}
/** FPC compression (the encoder side of the reader's decoder), with 64-bit values as BigInt. */
function fpcEncode(vals, level) {
  const M = (1n << 64n) - 1n, size = 1 << level, mask = BigInt(size - 1);
  const fcm = new Array(size).fill(0n), dfcm = new Array(size).fill(0n);
  let h = 0n, dh = 0n, last = 0n;
  const bits = v => { const b = Buffer.alloc(8); b.writeDoubleLE(v); return b.readBigUInt64LE(); };
  const codes = [], residuals = [];
  for (const v of vals) {
    const val = bits(v);
    const x1 = val ^ fcm[Number(h)], x2 = val ^ ((dfcm[Number(dh)] + last) & M);
    fcm[Number(h)] = val; h = ((h << 6n) ^ (val >> 48n)) & mask;
    const st = (val - last) & M; dfcm[Number(dh)] = st; dh = ((dh << 2n) ^ (st >> 40n)) & mask; last = val;
    const useD = x2 < x1, x = useD ? x2 : x1;
    let nb = 0; while (nb < 8 && (x >> BigInt(8 * nb)) !== 0n) nb++;
    if (nb === 4) nb = 5;
    const code = nb <= 3 ? nb : nb - 1;
    codes.push((useD ? 8 : 0) | code);
    const r = Buffer.alloc(8); r.writeBigUInt64LE(x); residuals.push(r.subarray(0, nb));
  }
  const out = [Buffer.from([level])];
  for (let i = 0; i < vals.length; i += 2) {
    out.push(Buffer.from([codes[i] | ((codes[i + 1] || 0) << 4)]), residuals[i]);
    if (i + 1 < vals.length) out.push(residuals[i + 1]);
  }
  return Buffer.concat(out);
}
const odd = n => varint(2 * n - 1), even = n => varint(2 * n);
function opjuDataset(name, type, size, payload, props, opts) {
  const h = rec(147, [[0x16, 'u16', type], [0x19, 'i32', 0], [0x3D, 'u8', size], [0x58, 'str', name]]);
  const z = zeroRuns(h);
  const streamed = opts && opts.streamed;
  const desc = Buffer.alloc(24);
  desc.writeUInt32LE(24, 0);
  if (streamed) desc.fill(0x22, 8, 24); else desc.writeUInt32LE(payload.length, 8);
  return B([0x80], varint(z.length), z, varint(24), desc, [10], payload, props && props.length ? B(varint(props.length), props, [10]) : [0], [0, 0, 0]);
}
function stringTable(strings) {
  const s = Buffer.from(strings.map(x => x + '\0').join(''), 'utf8');
  const raw = B([0x77, 0x11, 0x11, 0x11, 2, 0, 1, 0, 4, 0, 0, 0], rec(12, [[0, 'u32', 0], [4, 'u32', s.length], [8, 'u32', strings.length]]), s);
  // LZ4: one sequence of literals only
  const n = raw.length, lit = [];
  if (n >= 15) { let r = n - 15; lit.push(0xF0); while (r >= 255) { lit.push(255); r -= 255; } lit.push(r); } else lit.push(n << 4);
  const lz = B(lit, raw);
  return B([1, 0x23], '_MSER_STRINGS_PSET', [5, 1], varint(lz.length + 5), [0], rec(4, [[0, 'u32', n]]), lz);
}
function sampleOpju() {
  const xs = Array.from({ length: 40 }, (_, i) => 0.25 * i), ys = xs.map(x => Math.round(1000 * Math.sin(x)) / 1000);
  const parts = [Buffer.from('CPYUA 4.3330 172\n'), block(rec(0x30, [[0x1B, 'f64', 9.6]])), END];
  // a numeric column: FPC-compressed values
  parts.push(opjuDataset('Book1_A', 0x5121, 10, B([5], varint(40), [0xFF, 0xFF], varint(40), [0], odd(40), fpcEncode(xs, 12), [0xCE, 0xFA])));
  parts.push(opjuDataset('Book1_B', 0x6121, 10, B([5], varint(40), [0xFF, 0xFF], varint(40), [0], odd(38), fpcEncode(ys.slice(0, 38), 12), even(2), [0x64], [0xCE, 0xFA])));
  // runs of one value: years 2001 ×3, 2002 ×2 (the value's top bytes)
  const top = (v, n) => { const b = Buffer.alloc(8); b.writeDoubleLE(v); return B([0x20 | n], b.subarray(8 - n)); };
  parts.push(opjuDataset('Book1_C', 0x5121, 10, B([5], varint(5), [0xFF, 0xFF], varint(5), [0], even(3), top(2001, 3), even(2), top(2002, 3), [0xCE, 0xFA])));
  // text cells: indexes into the string table (1 + byte offset), with a run
  parts.push(opjuDataset('Book1_D', 0x6121, 10, B([4], varint(4), [0xFF, 0xFF], varint(4), [1], odd(2), varint(1), varint(5), even(2), varint(1), [0xCE, 0xFA]), stringTable(['Ana', 'Bruno'])));
  // a float column whose length is found by reading it, and a text column
  const fl = Buffer.alloc(12); [1.5, 2.5, 3.5].forEach((v, i) => fl.writeFloatLE(v, i * 4));
  parts.push(opjuDataset('Book2_A', 0x7003, 4, B([5], varint(3), odd(3), fl), null, { streamed: true }));
  parts.push(opjuDataset('Book2_B', 0x6021, 30, B([5], varint(2), varint(4), 'Peak', varint(5), 'Ombro'), null, { streamed: true }));
  // a matrix: FPC without segments
  parts.push(opjuDataset('MBook1', 0x6001, 8, B([5], varint(6), odd(6), fpcEncode([1, 2, 3, 4, 5, 6], 12))));
  parts.push(Buffer.from([0, 0, 0, 0, 0, 0, 0, 0, 0, 10, 0, 0x80, 0x72, 7, 0, 0]), Buffer.from('Book1 (windows: not read)'));
  return B(...parts);
}
const u = O.parse(sampleOpju(), 'spectra.opju');
check('opju: version', /Origin 2019/.test(u.importInfo.version) && /\.opju/.test(u.importInfo.version), u.importInfo.version);
check('opju: says what is not read', /The graphs of this \.opju file could not be read/.test(u.importInfo.warnings[0] || ''), u.importInfo.warnings);
const ub = u.windows.find(w => w.name === 'Book1');
check('opju: workbook from the dataset names', ub && ub.sheets[0].columns.map(c => c.name).join() === 'A,B,C,D', ub && ub.sheets[0].columns.map(c => c.name));
const [ua, ubb, uc, ud] = ub.sheets[0].columns;
check('opju: FPC-compressed numbers', ua.data.length === 40 && ua.data.every((v, i) => v === 0.25 * i), ua.data.slice(0, 6));
check('opju: FPC values with both predictors', ubb.data.slice(0, 38).every((v, i) => v === Math.round(1000 * Math.sin(0.25 * i)) / 1000), ubb.data.slice(0, 6));
check('opju: missing values at the end', ubb.data.length === 38, ubb.data.length);
check('opju: runs of one value', uc.data.join() === '2001,2001,2001,2002,2002', uc.data);
check('opju: text from the string table', ud.type === 'text' && ud.data.join() === 'Ana,Bruno,Ana,Ana', ud.data);
check('opju: first column is X', ua.role === 'X' && ubb.role === 'Y');
const ub2 = u.windows.find(w => w.name === 'Book2');
check('opju: floats', ub2 && ub2.sheets[0].columns[0].data.join() === '1.5,2.5,3.5', ub2 && ub2.sheets[0].columns[0].data);
check('opju: text column', ub2 && ub2.sheets[0].columns[1].type === 'text' && ub2.sheets[0].columns[1].data.join() === 'Peak,Ombro', ub2 && ub2.sheets[0].columns[1].data);
const um = u.windows.find(w => w.kind === 'matrix');
check('opju: matrix', um && um.z.slice(0, 6).join() === '1,2,3,4,5,6');
check('opju: windows open', u.windows.filter(w => w.geom && w.geom.open).length >= 2);
// a damaged dataset is skipped, the rest still opens
{
  const bad = sampleOpju();
  const at = bad.indexOf(Buffer.from([0xCE, 0xFA])) - 6;   // inside the first column's FPC data
  bad[at] ^= 0xFF;
  let q = null;
  try { q = O.parse(bad, 'bad.opju'); } catch (e) { q = e; }
  check('opju: a damaged dataset does not stop the rest', q && q.windows && q.windows.some(w => w.name === 'Book2'), q && (q.message || q.importInfo.warnings));
}

// ---- .opju windows: a workbook with its column labels, and a graph
function sampleOpjuGraph() {
  const Z = bytes => { const z = zeroRuns(bytes); return B([0x80], varint(z.length), z); };
  const P = data => B(varint(data.length), data, [10]);
  const label = text => { const t = Buffer.from(text + '\0', 'utf8'); return P(B(varint(t.length), t)); };
  const parts = [Buffer.from('CPYUA 4.3330 172\n'), block(rec(0x30, [[0x1B, 'f64', 10.1]])), END];
  const fl = vals => { const b = Buffer.alloc(vals.length * 4); vals.forEach((v, i) => b.writeFloatLE(v, i * 4)); return b; };
  parts.push(opjuDataset('Book1_A', 0x7003, 4, B([5], varint(3), odd(3), fl([0, 5, 10])), null, { streamed: true }));
  parts.push(opjuDataset('Book1_B', 0x7003, 4, B([5], varint(3), odd(3), fl([-0.5, 0.25, 0.75])), null, { streamed: true }));
  parts.push(opjuDataset('Book1_C', 0x7003, 4, B([5], varint(3), odd(3), fl([0.5, 0, -0.25])), null, { streamed: true }));
  parts.push(opjuDataset('Book1_D', 0x7003, 4, B([5], varint(3), odd(3), fl([0.125, 0.125, 0.25])), null, { streamed: true }));
  parts.push(Buffer.from([0, 0, 0, 0, 0, 0, 0, 0, 0, 10]));
  // the workbook: window, sheet, columns (the second with a property list before its labels)
  parts.push(Z(rec(195, [[0x02, 'str', 'Book1'], [0x1B, 'i16', 10], [0x1D, 'i16', 10], [0x1F, 'i16', 400], [0x21, 'i16', 300]])), [1, 0, 10]);
  parts.push(Z(rec(405, [[0x0F, 'f64', 0], [0x3A, 'f64', 0]])), P(Buffer.from('Sheet1')), [0], P(Buffer.from([1, 2, 3])));
  // the formula of column B: a worksheet annotation named after it, its second record a plain .opj block after a 0
  const f = Buffer.from('col(A)^2\0', 'latin1');
  parts.push(Z(rec(159, [[0x02, 'u8', 6], [0x28, 'u8', 0x10], [0x46, 'str', 'B']])), [0, 0], block(f), END);
  const column = (name, ds, role) => Z(rec(519, [[0x04, 'u16', ds], [0x11, 'u8', role], [0x12, 'str', name]]));
  parts.push(column('A', 1, 3), [1, 0, 10], label('Time\r\nns'));
  parts.push(column('B', 2, 0), P(B([1, 0x13], 'ColComment', [4, 1])), label('Signal\r\nmV\r\nfirst run'));
  parts.push(column('C', 3, 0), [1, 0, 10], label('Signal\r\nmV\r\nsecond run\r\nmore notes'));
  // the graph: window, layer (x 0..10 step 2, y -1..1 step 0.5, its frame), annotations, curves, axes
  parts.push(Z(rec(195, [[0x02, 'str', 'Graph1'], [0x1B, 'i16', 20], [0x1D, 'i16', 20], [0x1F, 'i16', 500], [0x21, 'i16', 400], [0x23, 'i16', 6432], [0x25, 'i16', 4923], [0x45, 'str', 'Line']])), [1, 0, 10]);
  parts.push(Z(rec(405, [[0x0F, 'f64', 0], [0x17, 'f64', 10], [0x1F, 'f64', 2], [0x3A, 'f64', -1], [0x42, 'f64', 1], [0x4A, 'f64', 0.5], [0x71, 'i16', 1000], [0x73, 'i16', 500], [0x75, 'i16', 5000], [0x77, 'i16', 4500]])), [0, 10, 0], P(Buffer.from([7, 7, 7])));
  // 0.5392156862745098 is 41 41 41 41 41 41 e1 3f: a run of one byte inside the record
  const note = (name, text, o) => B(Z(rec(159, [[0x02, 'u8', 0], [0x03, 'i16', o.l], [0x05, 'i16', o.t], [0x07, 'i16', o.r], [0x09, 'i16', o.b], [0x13, 'f64', 0.5392156862745098], [0x28, 'u8', o.flags], [0x33, 'bytes', o.color || [0, 0, 0, 0]], [0x46, 'str', name]])),
    [0], Z(rec(64, [[0, 'u8', 1], [8, 'f64', 2.5]])), P(Buffer.from(text + '\0', 'latin1')));
  parts.push(note('YR', '%(?Y)', { l: 5100, t: 1000, r: 5300, b: 3000, flags: 0x32 }));
  parts.push(note('YL', '%(?Y)', { l: 500, t: 1000, r: 700, b: 3000, flags: 0x22, color: [1, 0, 0, 7] }));   // red (palette 1)
  parts.push(note('XB', 'Time (\\i(ns))', { l: 2000, t: 4600, r: 4000, b: 4800, flags: 0x22 }));
  parts.push(note('Legend', '\\l(1) %(1)\r\n\\l(2) %(2)', { l: 4000, t: 1500, r: 4900, b: 2000, flags: 0x20 }));
  const auto = [0xF7, 0xFF, 0xFF, 0xFF];
  const curve = (y, color, o) => { o = o || {}; return B(Z(rec(519, [[0x04, 'u16', y], [0x23, 'u16', o.x || 1], [0x4C, 'u8', o.type || 200], [0x11, 'u8', 1], [0x15, 'u16', 250], [0x17, 'u8', 2], [0x19, 'u16', 4500], [0x26, 'u8', 0x61], [0x12E, 'bytes', auto], [0x132, 'bytes', o.symbol || auto], [0x16A, 'bytes', color]])), [0], P(Buffer.from([9, 9]))); };
  // a line + symbol curve with blue symbols, a line in "Auto" colour, and error bars on the first (they name its y)
  parts.push(curve(2, [0xE6, 0xAF, 0x2D, 1], { type: 202, symbol: [3, 0, 0, 0] }), curve(3, auto), curve(4, auto, { type: 231, x: 2 }));
  const axisList = flags => B(...flags.map(v => Z(rec(519, [[0x26, 'u8', v], [0x16A, 'bytes', auto]]))), [0, 0, 0, 0, 0, 10]);
  parts.push(axisList([0, 0x40, 0x40, 0x40, 0, 0]), axisList([0, 0, 0x40, 0x40, 0, 0]), axisList([0, 0, 0, 0, 0, 0]));
  parts.push(Buffer.from([0, 0, 0, 0, 0, 10]));
  // the notes: the results log (no place) and a note, each a header of 104 bytes, its name and its text
  parts.push(Buffer.from([0, 0, 0, 0, 10, 0]));
  parts.push(Z(rec(104, [[16, 'f64', 45000.25]])), P(Buffer.from('ResultsLog\0')), P(Buffer.from('Fit report\0')));
  parts.push(Z(rec(104, [[0, 'i32', 40], [4, 'i32', 50], [8, 'i32', 400], [12, 'i32', 300], [16, 'f64', 45000.5]])), P(Buffer.from('ReadMe\0')), P(Buffer.from('Line one\r\nLine two\0')));
  parts.push(Buffer.from([0, 0, 0, 0, 0, 0, 10]));
  // the project tree: the root (the note), "Data" (active: the workbook and the graph), "Empty"
  const zig = n => varint(2 * n);
  const folder = (name, active, files, subs) => B(Z(rec(32, [[2, 'u8', active ? 1 : 0], [16, 'f64', 45000.75], [24, 'f64', 45000.875]])), [0], block(Buffer.from(name + '\0', 'latin1')),
    [4, 7, 1, 0x47, 0xC0, 0x11, 1, 1, 0x9C, 10], [0], P(Buffer.from([0xA1, 1, 0x64, 0x80])), P(Buffer.from([0x75, 0x62])),
    zig(files.length), ...files.map(([type, id]) => B([0], Z(rec(8, [[0, 'u32', type], [4, 'u32', id]])), [0])), zig(subs.length), ...subs);
  parts.push(Z(rec(16, [[0, 'u32', 7]])), folder('graph', false, [[0x100000, 0]], [folder('Data', true, [[0, 0], [0, 1]], []), folder('Empty', false, [], [])]));
  parts.push(Buffer.from([0, 3, 0, 0, 0, 10]));
  return B(...parts);
}
{
  const q = O.parse(sampleOpjuGraph(), 'graph.opju');
  const bk = q.windows.find(w => w.kind === 'book'), cols = bk ? bk.sheets[0].columns : [];
  check('opju windows: column labels and formulas', cols.map(c => [c.longName, c.units, c.comments].join('|')).join(';') === 'Time|ns|;Signal|mV|first run\nOrigin formula: col(A)^2;Signal|mV|second run\nmore notes;||', cols.map(c => [c.longName, c.units, c.comments]));
  const g = q.windows.find(w => w.kind === 'graph'), GL = g && g.layers[0];
  check('opju windows: the graph and its curves', g && g.name === 'Graph1' && GL.plots.length === 2 && GL.plots.map(pl => pl.type).join() === 'linesymbol,line', q.windows.map(w => w.kind + ':' + w.name));
  if (GL) {
    check('opju windows: curves named like Origin legends (first line of the comments)', GL.plots.map(pl => pl.name).join() === 'first run,second run', GL.plots.map(pl => pl.name));
    check('opju windows: curve colours ("Auto" is black)', GL.plots[0].style.color === '#e6af2d' && GL.plots[1].style.color === '#000000', GL.plots.map(pl => pl.style.color));
    check('opju windows: symbols in their own colour', GL.plots[0].style.symbol === 'circle' && GL.plots[0].style.symbolColor === '#0000ff', GL.plots[0].style);
    check('opju windows: error bars on the curve whose y they name', GL.plots[0].data.yErr && GL.plots[0].data.yErr.col === cols[3].id && !GL.plots[1].data.yErr, GL.plots.map(pl => pl.data));
    check('opju windows: axes only (no box) and a coloured axis title', GL.frame === false && GL.axes.y.titleColor === '#ff0000' && !GL.axes.x.titleColor, [GL.frame, GL.axes.y.titleColor]);
    check('opju windows: axis ranges and steps', !GL.axes.x.auto && GL.axes.x.min === 0 && GL.axes.x.max === 10 && GL.axes.x.step === 2 && GL.axes.y.min === -1 && GL.axes.y.max === 1 && GL.axes.y.step === 0.5, [GL.axes.x, GL.axes.y]);
    check('opju windows: axis titles (custom text and %(?Y))', GL.axes.x.title === 'Time (\\it{ns})' && GL.axes.y.title === 'Signal (mV)', [GL.axes.x.title, GL.axes.y.title]);
    check('opju windows: grids from the axis records', GL.axes.x.grid === true && GL.axes.y.grid === false && !GL.axes.x.minorGrid, [GL.axes.x.grid, GL.axes.y.grid]);
    check('opju windows: the legend where Origin put it', GL.legend.show && GL.legend.always && GL.legend.pos === 'custom' && near(GL.legend.x, 0.75, 1e-9) && near(GL.legend.y, 0.75, 1e-9), GL.legend);
  }
  check('opju: folders from the project tree', q.folders.map(f => f.name).join() === 'Project,Data,Empty' && q.windows.filter(w => w.kind !== 'note').every(w => (q.folders.find(f => f.id === w.folder) || {}).name === 'Data'), [q.folders.map(f => f.name), q.windows.map(w => w.name + '@' + w.folder)]);
  const nt = q.windows.find(w => w.kind === 'note');
  check('opju: notes, with their place in the tree', nt && nt.name === 'ReadMe' && nt.text === 'Line one\nLine two' && nt.folder === 'root', nt);
  check('opju: the results log', q.log && q.log[0] && /Fit report/.test(q.log[0].blocks[0].text), q.log);
  check('opju windows: says that graphs are read', /reads the workbooks, matrices, graphs/.test(q.importInfo.warnings[0] || ''), q.importInfo.warnings);
}

// ---------------------------------------------------------------- Origin's text escapes
const T = O.originText;
check('text: bold, italic, sub, sup', T('\\b(B)\\i(i)H\\-(2)O\\+(+)') === '\\bf{B}\\it{i}H_{2}O^{+}', T('\\b(B)\\i(i)H\\-(2)O\\+(+)'));
check('text: Greek and character codes', T('\\g(D)E = 5 \\(197) \\(x3B1)') === 'ΔE = 5 Å α', T('\\g(D)E = 5 \\(197) \\(x3B1)'));
check('text: fonts and colours keep their text', T('\\f:Arial(x)\\c4(y)\\p150(z)') === 'xyz');
check('text: substitutions', T('%(1) vs %(2)', s => (s === '1' ? 'a_b' : null)) === 'a\\_b vs', T('%(1) vs %(2)', s => (s === '1' ? 'a_b' : null)));
check('text: BlueMolPlot markup characters are escaped', T('x^2_1') === 'x\\^2\\_1');
// the synthetic projects are also fixtures for the browser test (tests/browser_imports.js)
{
  const fs = require('fs'), path = require('path');
  const write = (name, bytes) => { const f = path.join(__dirname, 'fixtures', name); if (process.env.WRITE_FIXTURES || !fs.existsSync(f)) fs.writeFileSync(f, bytes); return fs.readFileSync(f); };
  check('fixture: origin_sample.opj is the one this test writes', Buffer.compare(write('origin_sample.opj', sampleOpj()), sampleOpj()) === 0);
  check('fixture: origin_sample.opju is the one this test writes', Buffer.compare(write('origin_sample.opju', sampleOpju()), sampleOpju()) === 0);
  check('fixture: origin_graph.opju is the one this test writes', Buffer.compare(write('origin_graph.opju', sampleOpjuGraph()), sampleOpjuGraph()) === 0);
}
// ---- fixes from the December 2026 bug hunt
{
  // names with underscores: the book "Book" with the column "my_col", and a matrix window called "My_Matrix"
  const parts = [opjHead(9.2)];
  parts.push(dataset('Book_A', 0x6001, 8, doubles([1, 2, 3]), 3), dataset('Book_my_col', 0x6001, 8, doubles([4, 5, 6]), 3), dataset('My_Matrix', 0x6001, 8, doubles([1, 2, 3, 4, 5, 6]), 6), END);
  parts.push(windowHeader('Book'), layer(rec(0x110, []), [], [columnRecord('A', 3, 0), columnRecord('my_col', 0, 0)]), END);
  parts.push(windowHeader('My_Matrix'), layer(rec(0x110, [[0x2B, 'i16', 3], [0x52, 'i16', 2]]), [], []), END, END);
  parts.push(Buffer.from([0, 0, 0, 0, 10]), END, END);
  const q = O.parse(B(...parts), 'names.opj');
  const bk = q.windows.find(w => w.name === 'Book'), mx = q.windows.find(w => w.name === 'My_Matrix');
  check('opj: a column name with an underscore stays in its book', q.windows.length === 2 && bk && bk.kind === 'book' && bk.sheets[0].columns.map(c => c.name + '=' + c.data.join('|')).join() === 'A=1|2|3,my_col=4|5|6', q.windows.map(w => w.kind + ':' + w.name));
  check('opj: a matrix window with an underscore in its name', mx && mx.kind === 'matrix' && mx.nx === 3 && mx.ny === 2 && mx.z[5] === 6, mx && [mx.kind, mx.nx, mx.ny]);
  // a file cut inside its data still says that it is incomplete
  const full = sampleOpj(), cut = O.parse(full.subarray(0, Math.floor(full.length * 0.1)), 'cut.opj');
  check('opj: a file cut inside its data says so', cut.importInfo.warnings.some(w => /could not be read/.test(w)), cut.importInfo.warnings);
}
done('origin');
