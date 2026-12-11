const { load, check, near, throws, done, fixture } = require('./harness');
const BP = load('util', 'imagex', 'zip', 'formula', 'data', 'io');
const IO = BP.io, D = BP.data;
const imp = (name, opts) => IO.importBytes(name, new Uint8Array(fixture(name)), opts);
const names = s => s.columns.map(c => c.longName).join('|');

// CSV with a units row and a text column
let r = imp('simple.csv'), s = r.sheets[0];
check('csv format', r.format === 'text', r.format);
check('csv names', names(s) === 'Time|Signal|Error|Sample', names(s));
check('csv units', s.columns.map(c => c.units).join('|') === 's|mV|mV|', s.columns.map(c => c.units));
check('csv rows', s.columns[0].data.length === 11 && near(s.columns[1].data[0], 2.6));
check('csv roles/types', s.columns[0].role === 'X' && s.columns[3].type === 'text' && s.columns[1].type === 'num');
// decimal comma with semicolons
r = imp('semicolon_comma.csv'); s = r.sheets[0];
check('semicolon delimiter', r.info.delimiter === ';' && r.info.decimalComma === true, r.info);
check('decimal comma values', near(s.columns[1].data[1], 1013.75), s.columns[1].data.slice(0, 3));
// cpptraj: names from the "#Frame" comment line
r = imp('rmsd.dat'); s = r.sheets[0];
check('cpptraj names', names(s) === 'Frame|RMSD_00001|RMSD_00002', names(s));
check('cpptraj rows', s.columns[0].data.length === 50 && s.columns[0].data[49] === 50);
r = imp('spaces.txt'); s = r.sheets[0];
check('spaces + comment header', names(s) === 'x|y' && s.columns[1].data.join() === '2.5,3.5,4.5', names(s));
// GROMACS xvg
r = imp('energy.xvg'); s = r.sheets[0];
check('xvg detected', r.format === 'xvg', r.format);
check('xvg x label and units', s.columns[0].longName === 'Time' && s.columns[0].units === 'ps', [s.columns[0].longName, s.columns[0].units]);
check('xvg legends', names(s) === 'Time|Potential|Temperature', names(s));
check('xvg title', r.title === 'GROMACS Energies');
r = imp('sets.xvg');
check('xvg sets and errors', r.sheets.length === 2 && r.sheets[0].columns[2].role === 'yErr' && r.sheets[1].columns[0].data.length === 3, r.sheets.map(q => q.columns.map(c => c.role)));
// Amber
r = imp('md.mdout'); s = r.sheets[0];
check('mdout detected', r.format === 'mdout', r.format);
check('mdout 3 steps (no averages)', s.columns[0].data.length === 3, s.columns[0].data);
check('mdout time first', s.columns[0].longName === 'Time' && s.columns[0].units === 'ps' && s.columns[0].role === 'X');
const etot = s.columns.find(c => c.longName === 'Etot');
check('mdout Etot', etot && near(etot.data[2], -73018.4429), etot && etot.data);
check('mdout names with spaces', !!s.columns.find(c => c.longName === '1-4 EEL') && !!s.columns.find(c => c.longName === 'Density'));
r = imp('min.mdout'); s = r.sheets[0];
check('min mdout', s.columns[0].longName === 'NSTEP' && s.columns[0].data.join() === '1,50' && near(s.columns.find(c => c.longName === 'ENERGY').data[1], -41532), names(s));
// NAMD
r = imp('namd.log'); s = r.sheets[0];
check('namd', r.format === 'namd' && s.columns[0].longName === 'TS' && s.columns.find(c => c.longName === 'TEMP').data[3] === 303, names(s));
// JSON
r = imp('rows.json'); s = r.sheets[0];
check('json rows', names(s) === 'x|y|name' && isNaN(s.columns[1].data[2]) && s.columns[2].type === 'text', names(s));
// Excel
r = imp('book.xlsx');
check('xlsx sheets', r.sheets.length === 2 && r.sheets[0].name === 'Kinetics', r.sheets.map(q => q.name));
s = r.sheets[0];
check('xlsx names/units', names(s) === 'Time|Absorbance|Label|Measured on' && s.columns[1].units === 'a.u.', [names(s), s.columns[1].units]);
check('xlsx values', s.columns[0].data.join() === '0,2.5,5,7.5,10,12.5' && near(s.columns[1].data[1], 0.72784), s.columns[1].data);
check('xlsx text', s.columns[2].type === 'text' && s.columns[2].data[1] === 'run1');
check('xlsx dates', s.columns[3].type === 'date' && D.formatDate(s.columns[3].data[0]) === '2024-05-01 13:30', D.formatDate(s.columns[3].data[0]));
check('xlsx second sheet no header', r.sheets[1].columns.length === 2 && r.sheets[1].columns[1].data.join() === '10,20,30');
// OpenDocument
try {
  r = imp('book.ods'); s = r.sheets[0];
  check('ods sheets', r.sheets.length === 2 && r.sheets[0].name === 'Kinetics', r.sheets.map(q => q.name));
  check('ods values', names(s) === 'Time|Absorbance|Label|Measured on' && s.columns[0].data.join() === '0,2.5,5,7.5,10,12.5' && s.columns[2].data[1] === 'run1', [names(s), s.columns[0].data]);
  check('ods dates', s.columns[3].type === 'date' && D.formatDate(s.columns[3].data[0]) === '2024-05-01 13:30', s.columns[3].data);
} catch (e) { check('ods read', false, e.message); }
// export round trips
const sheet = D.newSheet('Data', 0);
D.addColumn(sheet, { longName: 'x', units: 'nm', role: 'X', data: [1, 2, 3] });
D.addColumn(sheet, { longName: 'y, value', data: [0.5, NaN, 1e-7] });
D.addColumn(sheet, { longName: 'label', type: 'text', data: ['a', 'b "q"', 'c'] });
const csv = IO.toDelimited(sheet, { units: true });
r = IO.importBytes('rt.csv', new TextEncoder().encode(csv)); s = r.sheets[0];
check('csv round trip', names(s) === 'x|y, value|label' && s.columns[0].units === 'nm' && isNaN(s.columns[1].data[1]) && s.columns[1].data[2] === 1e-7 && s.columns[2].data[1] === 'b "q"', [csv, names(s)]);
const xl = IO.toXlsx([sheet, Object.assign({}, sheet, { name: 'Two' })]);
r = IO.importBytes('rt.xlsx', xl); s = r.sheets[0];
check('xlsx round trip', r.sheets.length === 2 && names(s) === 'x|y, value|label' && s.columns[0].units === 'nm' && s.columns[2].data[1] === 'b "q"' && s.columns[1].data[2] === 1e-7, names(s));
require('fs').writeFileSync('/tmp/rt.xlsx', xl);
check('latex', /\\toprule\nx \(nm\) & y, value & label \\\\/.test(IO.toLatex(sheet)), IO.toLatex(sheet));
check('clipboard', JSON.stringify(IO.parseClipboard('a\tb\n1\t2\n')) === '[["a","b"],["1","2"]]');
throws('binary refused', () => IO.importBytes('x.dat', new Uint8Array(5000)), /binary/);
done('io');
