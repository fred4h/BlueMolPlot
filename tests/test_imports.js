/* Old Excel (.xls), SQLite, MATLAB (.mat v4, v5, v7, v7.3), netCDF (classic, 64-bit offset, netCDF-4) and HDF5 files
 * made by tools/make_import_fixtures.py (LibreOffice, SQLite, SciPy, libhdf5 and matio wrote them).
 * node tests/test_imports.js */
const { load, check, near, throws, done, fixture } = require('./harness');
const BP = load('util', 'imagex', 'zip', 'data', 'io', 'xls', 'hdf5', 'arrays', 'sqlite');
const E = JSON.parse(fixture('imports/expected.json').toString('utf8'));
const imp = n => BP.io.importBytes(n, new Uint8Array(fixture('imports/' + n)));
const sheet = (r, name) => r.sheets.find(s => s.name === name);
const colOf = (s, name) => s && s.columns.find(c => c.longName === name);
const same = (a, b, tol) => a && a.length === b.length && b.every((v, i) => (v === null || (typeof v === 'number' && isNaN(v)) ? isNaN(a[i]) : typeof v === 'number' ? near(a[i], v, tol) : a[i] === v));
const day = (y, m, d, h) => Date.UTC(y, m - 1, d, h || 0);

// ------------------------------------------------------------ .xls
{
  const r = imp('sample.xls'), d = sheet(r, 'Data'), s2 = sheet(r, 'Second sheet');
  check('xls: detected', r.format === 'xls', r.format);
  check('xls: sheets with data (the empty one left out)', r.sheets.map(s => s.name).join() === 'Data,Second sheet', r.sheets.map(s => s.name));
  check('xls: header row → long names', d.columns.map(c => c.longName).join() === 'Time,Signal,Label,When,Flag,Double,Tag', d.columns.map(c => c.longName));
  check('xls: numbers', same(colOf(d, 'Time').data, E.t) && same(colOf(d, 'Signal').data, E.sig), colOf(d, 'Signal').data);
  check('xls: shared texts (Unicode)', same(colOf(d, 'Label').data, E.t.map((t, k) => E.labels[k % 5])), colOf(d, 'Label').data);
  check('xls: dates by their number format', colOf(d, 'When').type === 'date' && same(colOf(d, 'When').data, E.t.map((t, k) => day(2024, 3, k + 1))), colOf(d, 'When').data.slice(0, 3));
  check('xls: booleans as 1 and 0', same(colOf(d, 'Flag').data, E.t.map((t, k) => (k % 2 ? 0 : 1))));
  check('xls: cached results of formulas', same(colOf(d, 'Double').data, E.t.map(t => 2 * t)));
  check('xls: text results of formulas (STRING records)', same(colOf(d, 'Tag').data, E.t.map((t, k) => 'id' + k)), colOf(d, 'Tag').data);
  check('xls: integers (RK) and large ones', same(colOf(s2, 'Integer').data, [-7, 123456, 0, 536870911]), colOf(s2, 'Integer').data);
  check('xls: hundredths (RK ÷ 100) and decimals', same(colOf(s2, 'Hundredths').data, [0.25, -3.75, 12.34, 0.01]));
  check('xls: big and tiny numbers', same(colOf(s2, 'Big').data, [1.5e12, 6.02214076e23, -1e-9, 2.5], 1e-12));
  const long = colOf(s2, 'Notes').data[0];
  check('xls: a text across CONTINUE records', long.length === E.xls_long_text_length && /^Long text (abcdefghij)+$/.test(long), long.length);
  check('xls: quotes and tabs in texts', colOf(s2, 'Notes').data[2] === 'quote "inside"' && colOf(s2, 'Notes').data[3] === 'tab\tand more');
  const b5 = imp('biff5.xls'), s5 = b5.sheets[0];
  check('xls (Excel 95): sheet name in the code page', b5.sheets.length === 1 && s5.name === 'Café sheet', b5.sheets.map(s => s.name));
  check('xls (Excel 95): texts', same(colOf(s5, 'Name').data, ['café', 'naïve', 'größe', 'integer']), colOf(s5, 'Name').data);
  check('xls (Excel 95): numbers and RK', same(colOf(s5, 'Value').data, [1.5, -2, 1e6, 42]));
  check('xls (Excel 95): dates', colOf(s5, 'Day').type === 'date' && same(colOf(s5, 'Day').data.slice(0, 3), [day(2024, 1, 2), day(2024, 1, 3), day(2024, 1, 4)]), colOf(s5, 'Day').data);
  check('xls: date formats', ['yyyy-mm-dd', 'd/m/yy h:mm', '[h]:mm:ss', 'mmm yyyy'].every(BP.xls.isDateFormat) && !['0.00', '#,##0', 'General', '"m"0.0', '0%', '[Red]0.00'].some(BP.xls.isDateFormat));
  throws('xls: not a workbook', () => BP.xls.parseXls(new Uint8Array(600)), /not an Excel workbook/);
  const renamed = new Uint8Array(fixture('imports/biff5.xls'));
  for (let i = 0; i + 8 <= renamed.length; i++) if (String.fromCharCode(renamed[i], renamed[i + 2], renamed[i + 4], renamed[i + 6]) === 'Book' && !renamed[i + 1] && !renamed[i + 3]) { renamed[i + 2] = 0x61; break; }
  throws('xls: a compound file without a workbook', () => BP.xls.parseXls(renamed), /holds no Excel workbook/);
}

// ------------------------------------------------------------ SQLite
{
  const r = imp('sample.sqlite'), m = sheet(r, 'measurements'), p = sheet(r, 'pairs "quoted"'), big = sheet(r, 'big');
  check('sqlite: detected', r.format === 'sqlite');
  check('sqlite: every table (views left out, and named in the info)', r.sheets.length === 3 && !!m && !!p && !!big && /Views \(not imported\): v/.test(r.info), [r.sheets.map(s => s.name), r.info]);
  check('sqlite: INTEGER PRIMARY KEY is the rowid and the X column', same(colOf(m, 'id').data, E.t.map((t, k) => k + 1)) && colOf(m, 'id').role === 'X');
  check('sqlite: REAL and DOUBLE, NULL as an empty cell', same(colOf(m, 'time').data, E.t) && same(colOf(m, 'value').data, E.sig.map((v, k) => (k === 3 ? null : v))), colOf(m, 'value').data);
  check('sqlite: texts (UTF-8)', same(colOf(m, 'label').data, E.t.map((t, k) => E.labels[k % 5])));
  check('sqlite: DATETIME texts → dates', colOf(m, 'taken').type === 'date' && same(colOf(m, 'taken').data, E.t.map((t, k) => day(2024, 3, k + 1, 12))), colOf(m, 'taken').data.slice(0, 2));
  check('sqlite: blobs named, not read', colOf(m, 'raw').data[0] === '(0 bytes of binary data)' && colOf(m, 'raw').data[4] === '(4 bytes of binary data)' && colOf(m, 'raw').data[1] === '');
  check('sqlite: WITHOUT ROWID table and quoted names', p.columns.map(c => c.longName).join('|') === 'key name|count|weight' && colOf(p, 'key name').data.length === 300, p.columns.map(c => c.longName));
  check('sqlite: … its values', colOf(p, 'key name').data[17] === 'k017' && colOf(p, 'count').data[17] === 289 && colOf(p, 'weight').data[17] === 17 / 8);
  check('sqlite: many pages (interior pages) and overflow pages', colOf(big, 'n').data.length === 2000 && colOf(big, 'n').data[1999] === 1999 && colOf(big, 'txt').data[7] === 'x7-'.repeat(300), colOf(big, 'txt').data[7].length);
  const t = BP.sqlite.tableColumns('CREATE TABLE t (a INTEGER PRIMARY KEY, "b c" REAL NOT NULL DEFAULT 0, [d] TEXT, e VARCHAR(20) COLLATE nocase, CONSTRAINT x UNIQUE (a, d))');
  check('sqlite: column definitions', t.cols.map(c => c.name).join('|') === 'a|b c|d|e' && t.alias === 0 && t.cols[3].type === 'VARCHAR(20)', t);
  check('sqlite: WITHOUT ROWID and composite keys', (x => x.withoutRowid && x.pk.join() === 'k,j' && x.alias === -1)(BP.sqlite.tableColumns('CREATE TABLE u (j INT, k TEXT, v, PRIMARY KEY (k, j)) WITHOUT ROWID')));
  const bad = new Uint8Array(fixture('imports/sample.sqlite')); bad[16] = 0; bad[17] = 3;
  throws('sqlite: damaged page size', () => BP.sqlite.parseSqlite(bad), /page size/);
}

// ------------------------------------------------------------ MATLAB
const gridZ = E.grid.flat();
for (const f of ['v5.mat', 'v7.mat']) {
  const r = imp(f), mats = r.matrices;
  const all = {}; for (const s of r.sheets) for (const c of s.columns) all[c.longName] = c;
  check(f + ': detected', r.format === 'mat' && /MATLAB 5\.0/.test(r.info), r.info);
  check(f + ': a vector', same(all.t.data, E.t));
  const g = mats.find(m => m.name === 'grid');
  check(f + ': a matrix (rows of MATLAB → rows of the matrix)', g && g.nx === 5 && g.ny === 4 && same(g.z, gridZ) && g.x0 === 1 && g.x1 === 5, g && g.z);
  check(f + ': char arrays → texts', same(all.names.data, ['one', 'two', 'three']) && sheet(r, 'Scalars').columns[2].data[0] === 'BluePlot', all.names && all.names.data);
  check(f + ': integers and logicals', same(all.ints.data, [-3, -2, -1, 0, 1, 2, 3]) && same(all.flags.data, [1, 0, 1]));
  check(f + ': complex numbers: real and imaginary columns', same(all.z.data, [1, 3]) && same(all['z (imaginary)'].data, [2, -1]));
  const c1 = mats.find(m => m.name === 'cube_1'), c2 = mats.find(m => m.name === 'cube_2');
  check(f + ': 3-D arrays: one matrix per index of the shortest dimension', c1 && c2 && c1.nx === 4 && c1.ny === 3 && same(c1.z, Array.from({ length: 12 }, (x, i) => i)) && same(c2.z, Array.from({ length: 12 }, (x, i) => 12 + i)), c1 && c1.z);
  check(f + ': structs as name.field', same(all['s.b'].data, [0, 1, 2, 3]) && sheet(r, 'Scalars').columns[0].data.includes('s.a'));
  check(f + ': cell arrays of texts → a text column', same(all.cells.data, ['ab', 'cde', 'f']));
  const sp = mats.find(m => m.name === 'sp');
  check(f + ': sparse matrices filled in', sp && sp.nx === 3 && sp.ny === 2 && same(sp.z, [0, 2, 0, 1, 0, 0]), sp && sp.z);
}
{
  const r = imp('v4.mat'), g = r.matrices[0];
  check('v4.mat: MATLAB 4', r.format === 'mat' && /MATLAB 4/.test(r.info), r.info);
  check('v4.mat: vector, matrix and text', same(sheet(r, 't').columns[0].data, E.t) && g && same(g.z, gridZ) && sheet(r, 'Scalars').columns[2].data[0] === 'BluePlot');
}
{
  const r = imp('v73.mat'), all = {}; for (const s of r.sheets) for (const c of s.columns) all[c.longName] = c;
  const sc = sheet(r, 'Scalars'), val = n => sc.columns[1].data[sc.columns[0].data.indexOf(n)], txt = n => sc.columns[2].data[sc.columns[0].data.indexOf(n)];
  check('v73.mat: MATLAB 7.3 (HDF5) detected', r.format === 'mat' && /MATLAB 7\.3/.test(r.info) && BP.arrays.isMat73(new Uint8Array(fixture('imports/v73.mat'))), r.info);
  check('v73.mat: a vector and a matrix (dimensions reversed back)', same(all.t.data, E.t) && same(r.matrices.find(m => m.name === 'grid').z, gridZ), r.matrices.map(m => m.name));
  check('v73.mat: text, struct fields, cells', txt('name') === 'BluePlot' && val('s.a') === 1.5 && same(all['s.b'].data, [0, 1, 2, 3]) && same(all['cells{1}'].data, [7, 8]) && txt('cells{2}') === 'hi', sc.columns.map(c => c.data));
}
throws('mat: not a MAT-file', () => BP.arrays.parseMat(new Uint8Array(200).fill(7)), /not a MATLAB MAT-file/);
{
  const d = new Uint8Array(fixture('imports/v5.mat')); for (let i = 300; i < 340; i++) d[i] = 0xff;
  let r = null; try { r = BP.arrays.parseMat(d); } catch (e) { r = { error: e.message }; }
  check('mat: a damaged variable is reported, not a crash', r && (r.error || r.warnings.length), r);
}

// ------------------------------------------------------------ netCDF
// (the scale factor and offset are float32 in the file)
const temps = E.t.map((t, k) => (k === 2 ? null : Math.round((20 + Math.sin(t)) * 100) * 0.01 + 273.15));
for (const f of ['classic.nc', 'offset64.nc']) {
  const r = imp(f), ts = sheet(r, 'time'), g = r.matrices.find(m => m.name === 'grid');
  check(f + ': detected', r.format === 'netcdf' && (f === 'classic.nc' ? /classic/ : /64-bit offset/).test(r.info), r.info);
  check(f + ': the record dimension: coordinate first as X, then its variables', ts && ts.columns[0].longName === 'time' && ts.columns[0].role === 'X' && same(ts.columns[0].data, E.t) && ts.columns[0].units === 'hours since 2024-01-01', ts && ts.columns.map(c => c.longName));
  check(f + ': scale_factor, add_offset and _FillValue', same(colOf(ts, 'temp').data, temps, 1e-7) && colOf(ts, 'temp').units === 'K', colOf(ts, 'temp').data);
  check(f + ': record variables interleaved', same(colOf(ts, 'count').data, E.t.map((t, k) => 3 * k)));
  check(f + ': a matrix on its coordinates', g && g.nx === 5 && g.ny === 4 && g.x0 === 0 && g.x1 === 10 && g.y0 === -30 && g.y1 === 30 && g.xName === 'lon' && g.yName === 'lat' && same(g.z, gridZ) && g.zName === 'ten rows plus columns', g);
  check(f + ': character arrays → texts', same(sheet(r, 'station').columns[0].data, ['Paris', 'Lyon', 'Nice']));
  check(f + ': global attributes', r.title === 'BluePlot test' && /title: BluePlot test/.test(r.info));
}
{
  const r = imp('netcdf4.nc'), ts = sheet(r, 'time');
  check('netCDF-4: detected (HDF5 inside)', r.format === 'netcdf' && /netCDF-4/.test(r.info), r.info);
  check('netCDF-4: dimension scale as X, DIMENSION_LIST resolved', ts && ts.columns[0].longName === 'time' && ts.columns[0].role === 'X' && colOf(ts, 'temp') && near(colOf(ts, 'temp').data[1], 20 + Math.sin(0.5), 1e-6), ts && ts.columns.map(c => c.longName));
  check('netCDF-4: pure dimensions are not variables; a short second dimension → columns', !r.sheets.some(s => s.columns.some(c => c.longName === 'x')) && same(colOf(ts, 'field_4').data, E.t.map((t, k) => 10 * k + 4)), ts.columns.map(c => c.longName));
  check('netCDF-4: scalars with units', sheet(r, 'Scalars').columns[1].data[0] === 12.5 && sheet(r, 'Scalars').columns[2].data[0] === 'm');
  check('netCDF-4: title', r.title === 'BluePlot netCDF-4 test');
}
throws('netCDF: not netCDF', () => BP.arrays.parseNetcdf(new Uint8Array(64)), /not a netCDF file/);

// ------------------------------------------------------------ HDF5
{
  const r = imp('sample.h5'), d = sheet(r, 'data');
  check('h5: detected', r.format === 'hdf5' && /HDF5 file with 10 variables/.test(r.info), r.info);
  check('h5: datasets of a group share a worksheet', d && same(colOf(d, 'x').data, E.t) && same(colOf(d, 'n').data, E.t.map((t, k) => k - 5)), d && d.columns.map(c => c.longName));
  check('h5: float32 and attributes (units)', near(colOf(d, 'y').data[1], E.sig[1], 1e-6) && colOf(d, 'y').units === 'mV');
  const mtx = r.matrices.find(m => m.name === 'matrix');
  check('h5: chunked (partial edge chunks), deflate + shuffle, big-endian', mtx && mtx.nx === 8 && mtx.ny === 6 && mtx.z.every((v, i) => v === i + 0.5), mtx && mtx.z.slice(0, 10));
  check('h5: Fletcher-32 and big-endian integers', same(sheet(r, 'ints_be').columns[0].data, Array.from({ length: 10 }, (x, i) => -7 * i)));
  const im = [0, 1, 2].map(k => r.matrices.find(m => m.name === 'image_' + k));
  check('h5: a picture of 3 colours → 3 matrices', im.every(Boolean) && im[0].nx === 7 && im[0].ny === 5 && im[0].z[8] === 8 && im[1].z[8] === (1 + 3) % 256 && im[2].z[8] === 1, im.map(m => m && m.z.slice(0, 9)));
  const tb = sheet(r, 'table');
  check('h5: compound → a table', tb && tb.columns.map(c => c.longName).join() === 't,label,count' && same(colOf(tb, 't').data, [0, 1.25, 2.5, 3.75, 5]) && same(colOf(tb, 'label').data, ['r0', 'r1', 'r2', 'r3', 'r4']) && same(colOf(tb, 'count').data, [0, 1, 4, 9, 16]), tb && tb.columns);
  check('h5: variable-length and fixed texts', same(sheet(r, 'names').columns[0].data, ['first', 'second', 'trois', 'vier']) && same(sheet(r, 'fixed_names').columns[0].data, ['one', 'two', 'three']));
  check('h5: scalars', sheet(r, 'Scalars').columns[1].data[0] === 2.5);
  check('h5: attributes of the file in the info', /title: BluePlot HDF5 test/.test(r.info));
}
{
  const r = imp('latest.h5'), many = sheet(r, 'many');
  check('h5 (latest format): dense links of a group, by name', many && many.columns.map(c => c.longName).join() === Array.from({ length: 12 }, (x, i) => 'v' + String(i).padStart(2, '0')).join() && same(colOf(many, 'v07').data, E.t.map(t => 7 * t)), many && many.columns.map(c => c.longName));
  check('h5 (latest format): dense attributes', colOf(sheet(r, 'attrs'), 'attrs').units === 's');
  for (const n of ['fixed_array', 'single_chunk', 'implicit', 'btree2']) {
    const m = r.matrices.find(x => x.name === n);
    check('h5 (latest format): chunk index ' + n, m && m.nx === 8 && m.ny === 6 && m.z.every((v, i) => v === i + 0.5), m && m.z.slice(0, 10));
  }
  const h = BP.hdf5.open(new Uint8Array(fixture('imports/latest.h5'))), at = h.attrs(h.get('/attrs'));
  check('h5: the low-level reader: attributes', Object.keys(at).length === 13 && at.a11 === 16.5, Object.keys(at));
  const names = []; h.walk(n => names.push(n.path));
  check('h5: walking the tree', names.length === 18 && names.includes('/many/v11'), names.length);
}
{
  check('h5: LZF', String.fromCharCode(...BP.hdf5.unlzf(new Uint8Array([2, 97, 98, 99, 0x80, 2]), 9)) === 'abcabcabc');
  check('h5: half-precision floats', BP.hdf5.half(0x3c00) === 1 && BP.hdf5.half(0xc000) === -2 && BP.hdf5.half(0x7c00) === Infinity && isNaN(BP.hdf5.half(0x7e00)) && BP.hdf5.half(0x0001) === Math.pow(2, -24));
  check('h5: the superblock after a user block', BP.hdf5.superblockAt(new Uint8Array(fixture('imports/v73.mat'))) === 512 && BP.hdf5.superblockAt(new Uint8Array(fixture('imports/sample.h5'))) === 0);
  throws('h5: not HDF5', () => BP.hdf5.open(new Uint8Array(100)), /not an HDF5 file/);
  const cut = new Uint8Array(fixture('imports/sample.h5')).slice(0, 3000);
  let ok = false; try { BP.arrays.parseHdf5(cut, 'cut.h5'); ok = true; } catch (e) { ok = e instanceof Error && !/Maximum call stack|undefined/.test(e.message); }
  check('h5: a cut file fails with a message', ok);
}

// ------------------------------------------------------------ arrays → tables
{
  const T = BP.arrays.toTables;
  let r = T([{ name: 'a', shape: [100, 3], values: Float64Array.from({ length: 300 }, (x, i) => i) }]);
  check('arrays: N × 3 → three columns', r.sheets.length === 1 && r.sheets[0].columns.length === 3 && r.sheets[0].columns[1].data[2] === 7 && !r.matrices.length, r.sheets.map(s => s.columns.length));
  r = T([{ name: 'b', shape: [2, 50], values: Float64Array.from({ length: 100 }, (x, i) => i) }]);
  check('arrays: 2 × N → two columns', r.sheets[0].columns.length === 2 && r.sheets[0].columns[1].data[3] === 53, r.sheets[0].columns.length);
  r = T([{ name: 'c', shape: [20, 20], values: new Float64Array(400) }]);
  check('arrays: 20 × 20 → a matrix', r.matrices.length === 1 && !r.sheets.length);
  r = T([{ name: 'd', shape: [20, 30, 40], values: new Float64Array(24000) }]);
  check('arrays: at most 16 matrices per array, with a warning', r.matrices.length === 16 && r.warnings.length === 1 && r.matrices[0].nx === 40 && r.matrices[0].ny === 30, [r.matrices.length, r.warnings]);
  r = T([{ name: 'x', shape: [5], values: Float64Array.from([1, 2, 3, 4, 5]) }, { name: 'y', shape: [5], values: Float64Array.from([2, 4, 6, 8, 10]) }, { name: 'n', shape: [1], values: Float64Array.from([7]) }]);
  check('arrays: vectors of one length share a sheet; single numbers go to Scalars', r.sheets.length === 2 && r.sheets[0].columns.length === 2 && r.sheets[0].columns[0].role === 'X' && r.sheets[1].name === 'Scalars');
  check('arrays: column-major → row-major', Array.from(BP.arrays.fToC(Float64Array.from([1, 2, 3, 4, 5, 6]), [2, 3])).join() === '1,3,5,2,4,6');
  check('arrays: CF missing values and scaling', (v => isNaN(v[1]) && v[0] === 12 && v[2] === 32)(BP.arrays.cfValues(Float64Array.from([10, -1, 20]), { _FillValue: -1, scale_factor: 2, add_offset: -8 })) && BP.arrays.cfValues(Float64Array.from([1]), {})[0] === 1);
}

done('imports (xls, SQLite, MATLAB, netCDF, HDF5)');
