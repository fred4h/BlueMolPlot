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
    const dd = px.map((x, q) => [((x - gx) / sx) ** 2 + ((py[q] - gy) / sy) ** 2, pz[q]]).sort((a, b) => a[0] - b[0]).slice(0, K);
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
throws('not a project', () => D.parseProject(new TextEncoder().encode('{"a":1}')), /not a BluePlot project/);
const dup = D.duplicateWindow(p, p.windows[0]);
check('duplicate', dup.name === 'Book3' && dup.id !== p.windows[0].id && dup.sheets[0].id !== p.windows[0].sheets[0].id);
done('data');
