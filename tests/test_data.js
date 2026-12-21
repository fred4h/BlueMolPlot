const { load, check, near, throws, done } = require('./harness');
const BP = load('util', 'imagex', 'zip', 'formula', 'data');
const D = BP.data;
const p = D.newProject('Test');
const b = D.newBook(p);
check('book name', b.name === 'Book1' && D.newBook(p).name === 'Book2' && p.windows.length === 2);
const s = b.sheets[0];
check('default sheet', s.columns.map(c => c.name + c.role).join() === 'AX,BY');
[1, 2, 3, 4].forEach((v, r) => D.setCell(s.columns[0], r, String(v)));
['10', '20', 'abc', ''].forEach((v, r) => D.setCell(s.columns[1], r, v));
check('setCell numbers/text', s.columns[1].data.length === 3 && s.columns[1].data[2] === 'abc' && D.rowCount(s) === 4);
const c = D.addColumn(s, { formula: 'A^2 + B' });
check('addColumn name', c.name === 'C');
let r = D.recalc(s);
check('recalc', r.done.join() === 'C' && near(c.data[0], 11) && near(c.data[1], 24) && c.data.length === 2, c.data);
const d = D.addColumn(s, { formula: 'C*2' }), e = D.addColumn(s, { name: 'E', formula: 'D + 1' });
s.columns.unshift(s.columns.pop());   // E before D before C in the sheet: the order of computing must not matter
r = D.recalc(s);
check('dependency order', near(e.data[0], 23) && near(d.data[1], 48), [r, e.data]);
const loop = D.addColumn(s, { formula: 'F + 1', name: 'F' });
r = D.recalc(s);
check('self reference reported', !!r.errors.F, r);
loop.formula = 'nonsense(';
r = D.recalc(s);
check('syntax error reported', /Expected|ends/.test(r.errors.F), r.errors);
D.deleteColumns(s, [loop.id, c.id, d.id, e.id]);
check('delete columns', s.columns.length === 2);
// sorting rows keeps rows together, empties last
D.sortSheet(s, [{ col: s.columns[0], desc: true }]);
check('sort desc', s.columns[0].data.join() === '4,3,2,1' && s.columns[1].data[1] === 'abc', s.columns[1].data);
const sh = D.newSheet('T', 0);
D.addColumn(sh, { longName: 'g', type: 'text', role: 'X', data: ['a', 'b', 'a', 'b'] });
D.addColumn(sh, { longName: 'v', data: [1, 2, 3, 4] });
const f = D.filterRows(sh, 'B > 1 and B < 4');
check('filter', f.columns[1].data.join() === '2,3' && f.columns[0].data.join() === 'b,a');
const u = D.unstack(sh.columns[0], sh.columns[1]);
check('unstack', u.columns.length === 2 && u.columns[0].longName === 'a' && u.columns[0].data.join() === '1,3' && u.columns[1].data.join() === '2,4');
const st = D.stackColumns(u.columns);
check('stack', st.columns[0].data.join() === 'a,a,b,b' && st.columns[1].data.join() === '1,3,2,4');
const t = D.transposeSheet(sh);
check('transpose', t.columns.length === 5 && t.columns[1].longName === 'a' && t.columns[1].data.join() === '1' && t.columns[0].data.join() === 'v', t.columns.map(x => x.data));
// dates
check('parseDate', D.parseDate('2024-05-01') === Date.UTC(2024, 4, 1) && D.parseDate('2024-05-01T13:20:05.5+01:00') === Date.UTC(2024, 4, 1, 12, 20, 5, 500));
check('formatDate', D.formatDate(Date.UTC(2024, 4, 1, 13, 20)) === '2024-05-01 13:20' && D.formatDate(Date.UTC(2024, 4, 1)) === '2024-05-01');
check('detectType', D.detectType(['1', 'x', 'y', '3']) === 'text' && D.detectType(['1', '2', 'x', '3', '4', '5']) === 'num' && D.detectType([1, 2, '3', '', NaN]) === 'num' && D.detectType(['2024-01-01', '2024-02-01']) === 'date');
// matrices
const m = D.newMatrix(p, { nx: 5, ny: 4, x0: 0, x1: 4, y0: 0, y1: 3 });
D.matrixFromFormula(m, 'x + 10*y');
check('matrix formula', m.z[0] === 0 && m.z[4] === 4 && m.z[5] === 10 && m.z[19] === 34);
const xyz = D.matrixToXYZ(m), back = D.xyzToMatrix(xyz.x, xyz.y, xyz.z);
check('xyz regular grid', back.method === 'grid' && back.nx === 5 && back.ny === 4 && back.z.join() === m.z.join());
// scattered points (a fixed pseudo-random set) on the plane z = x + 10 y
const rnd = (a => () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; })(12345); // mulberry32
const xs = [], ys = [], zs = [];
for (let k = 0; k < 400; k++) { const x = rnd() * 4, y = rnd() * 3; xs.push(x); ys.push(y); zs.push(x + 10 * y); }
const plane = (gr, i, j) => gr.x0 + (gr.x1 - gr.x0) * i / (gr.nx - 1) + 10 * (gr.y0 + (gr.y1 - gr.y0) * j / (gr.ny - 1));
const gridErr = gr => { let mx = 0, sum = 0; for (let j = 0; j < gr.ny; j++) for (let i = 0; i < gr.nx; i++) { const e = Math.abs(gr.z[j * gr.nx + i] - plane(gr, i, j)); mx = Math.max(mx, e); sum += e; } return { max: mx, mean: sum / (gr.nx * gr.ny) }; };
const g = D.xyzToMatrix(xs, ys, zs, { nx: 9, ny: 7 }), ge = gridErr(g);
check('xyz scattered (plane fits reproduce a plane)', g.method === 'plane' && g.nx === 9 && g.ny === 7 && ge.max < 1e-9, ge);
const gi = D.xyzToMatrix(xs, ys, zs, { nx: 9, ny: 7, method: 'idw' }), gie = gridErr(gi);
check('xyz scattered (Shepard)', gi.method === 'idw' && gie.mean < 1 && gie.max < 4 && gi.z.every(v => v >= Math.min(...zs) && v <= Math.max(...zs)), gie);
// the nearest-point search (a k-d tree) against a plain search over all points
{
  const px = [], py = [], pz = [];
  for (let k = 0; k < 250; k++) { px.push(rnd() * 50); py.push(rnd() * 0.2); pz.push(rnd()); }
  for (let k = 0; k < 30; k++) { px.push(px[k]); py.push(py[k]); pz.push(pz[k]); } // repeated points
  const K = 5, gk = D.xyzToMatrix(px, py, pz, { nx: 23, ny: 17, method: 'idw', neighbours: K });
  const sx = Math.max(...px) - Math.min(...px), sy = Math.max(...py) - Math.min(...py);
  let worst = 0;
  for (let j = 0; j < gk.ny; j++) for (let i = 0; i < gk.nx; i++) {
    const gx = gk.x0 + (gk.x1 - gk.x0) * i / (gk.nx - 1), gy = gk.y0 + (gk.y1 - gk.y0) * j / (gk.ny - 1);
    // repeated points count once (their z values are averaged; here they are equal)
    const dd = px.map((x, q) => [((x - gx) / sx) ** 2 + ((py[q] - gy) / sy) ** 2, pz[q]]).filter((_, q) => q < 250).sort((a, b) => a[0] - b[0]).slice(0, K);
    const want = dd[0][0] < 1e-18 ? dd[0][1] : dd.reduce((s, [d2, v]) => s + v / d2, 0) / dd.reduce((s, [d2]) => s + 1 / d2, 0);
    worst = Math.max(worst, Math.abs(gk.z[j * gk.nx + i] - want));
  }
  check('nearest points (k-d tree)', worst < 1e-12, worst);
}
const gl = D.xyzToMatrix([0, 1, 2, 3], [0, 1, 2, 3], [0, 1, 2, 3], { nx: 4, ny: 4 });
check('xyz points in a line', gl.z.every(Number.isFinite) && gl.z[0] === 0 && gl.z[15] === 3, gl.z);
// project files
D.newNote(p, { text: 'hello' });
const text = D.serialize(p), p2 = D.parseProject(new TextEncoder().encode(text));
check('project round trip', p2.windows.length === 4 && p2.windows[3].text === 'hello' && isNaN(p2.windows[2].z[0]) === false);
const gz = BP.zip.gzip(new TextEncoder().encode(text)), p3 = D.parseProject(gz);
check('gzip project', p3.name === 'Test' && p3.windows[0].sheets[0].columns[1].data[1] === 'abc');
const nanCol = D.addColumn(p.windows[0].sheets[0], { data: [1, NaN, 3] });
const p4 = D.parseProject(new TextEncoder().encode(D.serialize(p)));
check('NaN survives', isNaN(p4.windows[0].sheets[0].columns.find(x => x.id === nanCol.id).data[1]));
throws('not a project', () => D.parseProject(new TextEncoder().encode('{"a":1}')), /not a BlueMolPlot project/);
const dup = D.duplicateWindow(p, p.windows[0]);
check('duplicate', dup.name === 'Book3' && dup.id !== p.windows[0].id && dup.sheets[0].id !== p.windows[0].sheets[0].id);
// ---- fixes from the December 2026 bug hunt
{
  const mk = cols => ({ id: 's', name: 'S', columns: cols.map(([name, data, extra]) => D.newColumn(name, Object.assign({ data }, extra || {}))) });
  // loops: every column of the loop is reported, and so is a formula that uses one (not computed from stale values)
  const lp = mk([['A', [1, 2], { formula: 'B+1' }], ['B', [5, 6], { formula: 'A+1' }], ['C', [], { formula: 'A+1' }], ['D', [], { formula: '2*E' }], ['E', [1, 2]]]);
  const lr = D.recalc(lp);
  check('a loop of formulas: A and B reported', /itself/.test(lr.errors.A) && /itself/.test(lr.errors.B), lr.errors);
  check('a formula using the loop is not computed', /uses column A/.test(lr.errors.C) && lp.columns[2].data.length === 0, lr.errors.C);
  check('other formulas still computed', lp.columns[3].data.join() === '2,4' && lr.done.includes('D'));
  const bad = mk([['A', [1, 2], { formula: 'B +' }], ['C', [], { formula: 'A*10' }]]);
  check('a formula using a column whose formula has an error', /uses column A/.test(D.recalc(bad).errors.C));
  // one way to find columns by name: a long name shared by two columns is an error, in formulas and in filters
  const dup = mk([['A', [1, 2], { longName: 'T' }], ['B', [10, 20], { longName: 'T' }], ['C', [], { formula: 'col("T")*1' }]]);
  check('an ambiguous long name in a formula', /Several columns are called "T"/.test(D.recalc(dup).errors.C));
  throws('an ambiguous long name in a filter', () => D.filterRows(dup, 'col("T") > 5'), /Several columns/);
  const sn = mk([['A', [1, 2], { longName: 'B' }], ['B', [10, 20]], ['C', [], { formula: 'B*1' }]]);
  D.recalc(sn);
  check('short names come before long names, in formulas and filters alike', sn.columns[2].data.join() === '10,20' && D.filterRows(sn, 'B > 15').columns[1].data.join() === '20');
  // rows of a formula of no column: the sheet's rows
  const nr = mk([['A', [1, 2, 3, 4]], ['B', [], { formula: 'n' }], ['C', [], { formula: '5' }]]);
  D.recalc(nr);
  check('B = n and C = 5 fill the rows of the sheet', nr.columns[1].data.join() === '4,4,4,4' && nr.columns[2].data.join() === '5,5,5,5', [nr.columns[1].data, nr.columns[2].data]);
  const fr = mk([['A', [1, 2, 3, 4]], ['B', [], { formula: 'i', formulaRows: 2 }]]);
  D.recalc(fr);
  check('a set number of rows is kept', fr.columns[1].data.join() === '1,2');
  // dates that do not exist are not dates; years below 100
  check('31 February is not a date', isNaN(D.parseDate('2024-02-31')) && isNaN(D.parseDate('2023-02-29')) && isFinite(D.parseDate('2024-02-29')));
  check('25:00 and 12:60 are not times', isNaN(D.parseDate('2024-01-01 25:00')) && isNaN(D.parseDate('2024-01-01 12:60')));
  check('the year 1 is the year 1', D.formatDate(D.parseDate('0001-01-01')) === '0001-01-01' && D.formatDate(D.parseDate('0099-12-31')) === '0099-12-31');
  check('ordinary dates unchanged', D.parseDate('2024-05-01T13:20:05Z') === Date.UTC(2024, 4, 1, 13, 20, 5) && D.parseDate('2024-05-01 12:00+02:00') === Date.UTC(2024, 4, 1, 10));
  // a date column with a formula keeps showing dates
  const dc = mk([['A', [D.parseDate('2024-01-01')], { type: 'date' }], ['B', [], { type: 'date', formula: 'A + 86400000' }]]);
  D.recalc(dc);
  check('a date formula column stays a date column', dc.columns[1].type === 'date' && D.cellText(dc.columns[1], dc.columns[1].data[0]) === '2024-01-02');
  // XYZ to a matrix: a repeated point does not stand in for a missing one
  const xr = D.xyzToMatrix([0, 1, 0, 0], [0, 0, 1, 1], [1, 2, 3, 4]);
  check('repeated point and a hole: not a complete grid', xr.method !== 'grid', xr.method);
  const xa = D.xyzToMatrix([0, 1, 0, 1, 1], [0, 0, 1, 1, 1], [1, 2, 3, 4, 6]);
  check('repeated points are averaged', xa.method === 'grid' && xa.z.join() === '1,2,3,5', xa.z);
  // unstack, stack and transpose keep values apart and keep their type
  const us = D.unstack(D.newColumn('G', { data: [1.0000000001, 1.0000000002, 1.0000000001] }), D.newColumn('V', { data: [1, 2, 3] }));
  check('groups told apart by value, not by how they are shown', us.columns.length === 2 && us.columns[0].data.join() === '1,3' && us.columns[0].longName !== us.columns[1].longName, us.columns.map(c => c.longName));
  const ut = D.unstack(D.newColumn('G', { data: ['a', 'b', 'a', 'b', ''], type: 'text' }), D.newColumn('V', { data: ['p', 'q'], type: 'text' }));
  check('unstack keeps text values, pads with empty cells, skips rows without a group', ut.columns.length === 2 && ut.columns.every(c => c.type === 'text') && ut.columns[0].data.join('|') === 'p|' && ut.columns[1].data.join('|') === 'q|', ut.columns.map(c => c.data));
  const st = D.stackColumns([D.newColumn('A', { data: ['x', '', null], type: 'text' }), D.newColumn('B', { data: [1, NaN] })]);
  check('stack leaves out empty cells; mixed types become text', st.columns[1].data.join('|') === 'x|1' && st.columns[1].type === 'text', st.columns[1].data);
  const sd = D.stackColumns([D.newColumn('A', { data: [D.parseDate('2024-01-01')], type: 'date' }), D.newColumn('B', { data: [D.parseDate('2024-02-01')], type: 'date' })]);
  check('stacking dates gives a date column', sd.columns[1].type === 'date');
  const ts = D.transposeSheet(mk([['A', [D.parseDate('2024-01-01')], { type: 'date' }], ['B', ['x'], { type: 'text' }]]));
  check('transposed mixed columns become text, dates shown as dates', ts.columns[1].type === 'text' && ts.columns[1].data.join('|') === '2024-01-01|x', ts.columns[1]);
  check('transposed numbers stay numbers', D.transposeSheet(mk([['A', [1, 2]], ['B', [3, 4]]])).columns[1].type === 'num');
  // ±Infinity survives saving, undo snapshots and Duplicate
  const ip = D.newProject('Inf'), ib = D.newBook(ip);
  ib.sheets[0].columns[1].data = [1, Infinity, -Infinity, NaN, 2];
  const im = D.newMatrix(ip, { nx: 2, ny: 1, z: [Infinity, 3] });
  const back = D.parseProject(new TextEncoder().encode(D.serialize(ip)));
  const bc = back.windows[0].sheets[0].columns[1].data;
  check('±Infinity saved and read back', bc[1] === Infinity && bc[2] === -Infinity && isNaN(bc[3]) && bc[4] === 2 && back.windows[1].z[0] === Infinity, bc);
  check('snapshots (undo) keep ±Infinity', D.revive(JSON.parse(D.stringify(ip))).windows[0].sheets[0].columns[1].data[1] === Infinity);
  const dw = D.duplicateWindow(ip, ib);
  check('Duplicate keeps ±Infinity and gives the columns new ids', dw.sheets[0].columns[1].data[2] === -Infinity && dw.sheets[0].columns[0].id !== ib.sheets[0].columns[0].id, dw.sheets[0].columns[1].data);
  const plain = D.newProject('Plain'); D.newBook(plain).sheets[0].columns[0].data = [1, NaN, 3];
  check('projects without infinities are written as before', D.stringify(plain) === JSON.stringify(plain));
  // damaged project files are repaired, not crashed on
  const rv = D.revive({ format: 'blueplot-project', version: 1, windows: [{ id: 'b1', kind: 'book', sheets: [null, { id: 's', columns: [null, { id: 'c', name: 'A', data: [1, { x: 1 }, 'a'] }, { id: 'c', name: 'A', data: [2] }] }] }, { id: 'b1', kind: 'note' }, { id: 'm', kind: 'matrix', nx: 2, ny: 2, z: [1, 2, 3] }] });
  const rs = rv.windows[0].sheets;
  check('null sheets and columns dropped, ids and names made unique', rs.length === 1 && rs[0].columns.length === 2 && rs[0].columns[0].id !== rs[0].columns[1].id && rs[0].columns[0].name !== rs[0].columns[1].name, rs[0].columns.map(c => [c.id, c.name]));
  check('cells that are neither numbers nor texts are empty', isNaN(rs[0].columns[0].data[1]) && rs[0].columns[0].data[2] === 'a');
  check('window ids made unique', rv.windows[0].id !== rv.windows[1].id);
  check('a matrix gets nx·ny values', rv.windows[2].z.length === 4 && isNaN(rv.windows[2].z[3]));
  // filtering is linear in the rows (it was quadratic: 25 s for 20 000 rows)
  const big = mk([['A', Array.from({ length: 50000 }, (_, i) => i)]]), t0 = Date.now();
  check('filter 50 000 rows quickly', D.filterRows(big, 'A >= 25000').columns[0].data.length === 25000 && Date.now() - t0 < 3000, Date.now() - t0);
}
done('data');
