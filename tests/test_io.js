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
// ---- fixes from the December 2026 bug hunt
{
  const enc = t => new TextEncoder().encode(t), im = (name, text, o) => IO.importBytes(name, typeof text === 'string' ? enc(text) : text, o);
  const C = r => r.sheets[0].columns;
  // missing-value words do not turn a numeric column into text
  const na = C(im('a.csv', 'x,y\n1,10\n2,NA\n3,NA\n4,12\n5,#N/A\n'));
  check('NA and #N/A are empty cells', na[1].type === 'num' && isNaN(na[1].data[1]) && na[1].data[3] === 12, na[1]);
  const nr = C(im('a.csv', 'x,y\nNA,NA\n1,2\n3,4\n'));
  check('a row of NA after the names is a data row, not units', nr[0].units === '' && nr[0].data.length === 3 && isNaN(nr[0].data[0]), nr[0]);
  // a preamble before the table is reported, and the real names are used
  const pr = im('a.csv', 'Instrument: XYZ\nDate: 2024-01-01\nOperator: me\nTime,Signal\n0,1\n1,2\n2,3\n');
  check('instrument preamble: names from the table', C(pr).map(c => c.longName).join() === 'Time,Signal' && /Instrument: XYZ/.test(pr.warnings.join()), [C(pr).map(c => c.longName), pr.warnings]);
  // decimal commas: thousands dots, comma decimals only after the first 200 lines
  const br = C(im('a.csv', 'x;y\n1;1.234,56\n2;2.345,67\n3;10,5\n'));
  check('1.234,56 is 1234.56', br[1].type === 'num' && near(br[1].data[0], 1234.56) && near(br[1].data[2], 10.5), br[1].data);
  const late = ['x;y']; for (let i = 0; i < 250; i++) late.push(i + ';' + i); for (let i = 0; i < 50; i++) late.push((250 + i) + ';' + i + ',5');
  const lr = im('a.csv', late.join('\n'));
  check('decimal commas that start late are read', lr.info.decimalComma && near(C(lr)[1].data[252], 2.5) && C(lr)[1].data.length === 300, C(lr)[1].data.slice(249, 253));
  check('decimal points stay points', near(C(im('a.csv', 'x;y\n1;1.5\n2;2.5\n3;0.25\n4;7.5\n'))[1].data[0], 1.5));
  // comment marks inside a table, semicolon tables, blank lines in one column, quotes
  check('"#tag,2" inside a table is a row', C(im('a.csv', 'name,v\nalpha,1\n#tag,2\nbeta,3\n'))[0].data.join() === 'alpha,#tag,beta');
  check('a ";x;y" table is not comments', C(im('a.csv', ';x;y\na;1;2\nb;3;4\n')).map(c => c.longName).join() === ',x,y');
  check('a blank line in one column is an empty cell', C(im('a.csv', 'v\n1\n\n3\n4\n'))[0].data.length === 4);
  const ql = C(im('a.csv', 'a,b\n"line1\nline2",1\nx,2\n'));
  check('a quoted cell with a line break stays one cell', ql[0].data[0] === 'line1\nline2' && ql[1].data.join() === '1,2', ql[0].data);
  check('spaces inside quotes are kept', C(im('a.csv', 'a,b\n"  pad  ",1\nx,2\n'))[0].data[0] === '  pad  ');
  check('quotes group words in space-separated text', C(im('r.txt', 'A B\n"hello world" 1\nx 2\n')).length === 2);
  check('Excel clipboard with a line break and a tab in cells', JSON.stringify(IO.parseClipboard('a\t"b\nc"\td\n"x\ty"\t2\t3\n')) === JSON.stringify([['a', 'b\nc', 'd'], ['x\ty', '2', '3']]));
  // a .tsv is split at tabs even when its notes hold commas
  const tsv = 'name\tnote, size, colour\nA\tred, big, round\nB\tblue, small, flat\nC\tgreen, tiny, square\n';
  check('.tsv with commas in its notes', C(im('a.tsv', tsv)).length === 2 && C(im('a.tsv', tsv))[1].data[1] === 'red, big, round', C(im('a.tsv', tsv)).map(c => c.data));
  // encodings
  check('Latin-1 text', C(im('a.csv', new Uint8Array([...enc('x,unit'), 0xe9, ...enc('\n1,2\n')])))[1].longName === 'unité');
  const u16 = (str, bom) => { const b = new Uint8Array((bom ? 2 : 0) + str.length * 2); if (bom) { b[0] = 0xff; b[1] = 0xfe; } for (let i = 0; i < str.length; i++) b[(bom ? 2 : 0) + 2 * i] = str.charCodeAt(i); return b; };
  check('UTF-16 text (Excel "Unicode text") with and without a byte-order mark', C(im('a.txt', u16('x\ty\n1\t2\n3\t4\n', true)))[1].data.join() === '2,4' && C(im('a.txt', u16('x\ty\n1\t2\n3\t4\n', false)))[1].data.join() === '2,4');
  // export: every digit, the format's delimiter, infinities, read back by the import
  const S1 = { name: 'S', columns: [D.newColumn('A', { data: [0.12345678901234567, 1234.5678, Infinity, NaN, -Infinity, 5], digits: 3 })] };
  const csv = IO.toDelimited(S1);
  check('CSV keeps every digit (not the display digits)', csv.split('\n')[1] === String(0.12345678901234567) && csv.split('\n')[2] === '1234.5678', csv);
  const rcsv = C(im('r.csv', csv))[0].data;
  check('CSV round trip: digits, infinities and the empty cell', rcsv[0] === 0.12345678901234567 && rcsv[2] === Infinity && isNaN(rcsv[3]) && rcsv[4] === -Infinity && rcsv.length === 6, rcsv);
  const rj = C(im('r.json', IO.toJson(S1)))[0];
  check('JSON export reads back', rj.longName === 'A' && rj.data[2] === Infinity && isNaN(rj.data[3]) && rj.data[0] === 0.12345678901234567, rj.data);
  const rx = C(im('r.xlsx', IO.toXlsx([S1])))[0].data;
  check('xlsx keeps ±Infinity', rx[2] === Infinity && rx[4] === -Infinity, rx);
  const two = { name: 'S', columns: [D.newColumn('A', { data: [1, 2] }), D.newColumn('B', { data: [3, 4] })] };
  check('TSV and TXT export use their delimiter with the dialog\'s options', IO.EXPORTS.find(e => e.id === 'tsv').write(two, { units: false, comma: false, delimiter: undefined }) === 'A\tB\n1\t3\n2\t4\n' && IO.EXPORTS.find(e => e.id === 'txt').write(two, { delimiter: undefined }) === 'A B\n1 3\n2 4\n');
  check('CSV with decimal commas uses semicolons', IO.EXPORTS.find(e => e.id === 'csv').write({ name: 'S', columns: [D.newColumn('A', { data: [1.5] })] }, { comma: true, delimiter: ';' }) === 'A\n1,5\n');
  const rt = C(im('r.csv', IO.toDelimited({ name: 'S', columns: [D.newColumn('A', { type: 'text', data: ['alpha', '#tag', ' pad '] }), D.newColumn('B', { data: [1, 2, 3] })] })));
  check('own CSV round trip with # and spaces', rt[0].data.join('|') === 'alpha|#tag| pad ', rt[0].data);
  check('the space-separated export reads back', C(im('r.txt', IO.toDelimited({ name: 'S', columns: [D.newColumn('A', { type: 'text', data: ['hello world', 'x'] }), D.newColumn('B', { data: [1, 2] })] }, { delimiter: ' ' })))[0].data[0] === 'hello world');
  const tex = IO.toLatex({ name: 'S', columns: [D.newColumn('A', { type: 'text', data: ['\\alpha & $x$', 'two\nlines'] })] });
  check('LaTeX escapes backslashes and line breaks', tex.includes('\\textbackslash{}alpha \\& \\$x\\$') && tex.includes('two lines'), tex);
  // xlsx: cells without r, lowercase references, ISO date cells, phonetic guides, bad entities, missing sheets
  const wb = (sheetXml, extra, two) => BP.zip.writeZip([{ name: 'xl/workbook.xml', data: '<workbook xmlns:r="r"><sheets><sheet name="S" r:id="rId1"/>' + (two ? '<sheet name="T" r:id="rId2"/>' : '') + '</sheets></workbook>' }, { name: 'xl/_rels/workbook.xml.rels', data: '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>' }, { name: 'xl/worksheets/sheet1.xml', data: sheetXml }].concat(extra || []));
  check('xlsx cells without r', C(im('a.xlsx', wb('<worksheet><sheetData><row><c><v>1</v></c><c><v>2</v></c></row><row><c><v>3</v></c><c><v>4</v></c></row></sheetData></worksheet>')))[1].data.join() === '2,4');
  check('xlsx lowercase references', C(im('a.xlsx', wb('<worksheet><sheetData><row r="1"><c r="a1"><v>1</v></c><c r="b1"><v>2</v></c></row><row r="2"><c r="a2"><v>3</v></c><c r="b2"><v>4</v></c></row></sheetData></worksheet>')))[1].data.join() === '2,4');
  const dd = C(im('a.xlsx', wb('<worksheet><sheetData><row r="1"><c r="A1" t="d"><v>2024-01-02T00:00:00</v></c><c r="B1"><v>2</v></c></row><row r="2"><c r="A2" t="d"><v>2024-01-03T12:00:00</v></c><c r="B2"><v>4</v></c></row></sheetData></worksheet>')))[0];
  check('xlsx ISO date cells', dd.type === 'date' && D.formatDate(dd.data[1]) === '2024-01-03 12:00', dd);
  check('xlsx phonetic guides left out', C(im('a.xlsx', wb('<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c></row><row r="2"><c r="A2"><v>3</v></c></row></sheetData></worksheet>', [{ name: 'xl/sharedStrings.xml', data: '<sst><si><t>漢字</t><rPh sb="0" eb="2"><t>かんじ</t></rPh></si></sst>' }])))[0].longName === '漢字');
  check('xlsx bad character reference', C(im('a.xlsx', wb('<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>a&#xFFFFFFF;b</t></is></c></row><row r="2"><c r="A2"><v>3</v></c></row></sheetData></worksheet>')))[0].longName === 'a�b');
  const ms = im('a.xlsx', wb('<worksheet><sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData></worksheet>', [], true));
  check('xlsx with a missing sheet part says so', ms.sheets.length === 1 && /Sheet T could not be read/.test(ms.warnings.join()), ms.warnings);
  const far = im('a.xlsx', wb('<worksheet><sheetData><row r="1"><c r="A1"><v>1</v></c><c r="ZZZ1048576"><v>2</v></c></row></sheetData></worksheet>'));
  check('xlsx cell beyond the sheet limits is left out (no huge allocation)', C(far).length === 1 && /outside the limits/.test(far.warnings.join()), far.warnings);
  let tooBig = '';
  try { im('a.xlsx', wb('<worksheet><sheetData><row r="1"><c r="A1"><v>1</v></c></row><row r="1048576"><c r="XFD1048576"><v>2</v></c></row></sheetData></worksheet>')); } catch (e) { tooBig = e.message; }
  check('xlsx spanning a whole sheet: a clear error', /too large to open/.test(tooBig), tooBig);
  check('xlsx export: sheet names made unique without looping', BP.zip.readZip(IO.toXlsx(['A'.repeat(28) + ' 3', 'B', 'A'.repeat(28) + ' 3', 'b'].map(n => ({ name: n, columns: [D.newColumn('A', { data: [1] })] })))).text('xl/workbook.xml').match(/name="[^"]*"/g).length === 4);
  // ODS dates with fractions of a second and a zone
  const ods = C(im('a.ods', BP.zip.writeZip([{ name: 'content.xml', data: '<office:document-content><table:table table:name="S"><table:table-row><table:table-cell office:value-type="date" office:date-value="2024-01-01T10:00:00.250"/></table:table-row><table:table-row><table:table-cell office:value-type="date" office:date-value="2024-01-01T10:00:00+02:00"/></table:table-row></table:table></office:document-content>' }])))[0];
  check('ODS date with a fraction of a second and a zone', ods.data.length === 2 && ods.data[0] === Date.UTC(2024, 0, 1, 10, 0, 0, 250) && ods.data[1] === Date.UTC(2024, 0, 1, 8), ods.data);
  // NAMD logs with a second ETITLE; XVG with decimal commas
  const nm = C(im('a.log', 'Info: NAMD\nETITLE: TS BOND TEMP\nENERGY: 0 1.0 300\nETITLE: TS BOND PRESS TEMP\nENERGY: 1 2.0 5.0 301\n'));
  check('NAMD: a later ETITLE does not relabel earlier rows', nm.find(c => c.longName === 'TEMP').data.join() === '300,301' && isNaN(nm.find(c => c.longName === 'PRESS').data[0]), nm.map(c => [c.longName, c.data]));
  check('XVG with decimal commas', C(im('a.xvg', '@ title "t"\n@ xaxis label "x"\n0 1,5\n1 2,5\n'))[1].data.join() === '1.5,2.5');
}
done('io');
