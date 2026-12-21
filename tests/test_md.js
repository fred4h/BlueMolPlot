/* BlueMolPlot tests: free-energy profiles and maps, block averaging and WHAM (src/md.js), against independent NumPy
 * implementations (tools/make_md_reference.py). */
'use strict';
const { load, check, near, throws, done, fixture } = require('./harness');
const BP = load('util', 'md');
const M = BP.md, R = JSON.parse(String(fixture('md_reference.json')));
const same = (got, ref, tol) => got.length === ref.length && got.every((v, i) => (ref[i] === -1 ? !isFinite(v) : near(v, ref[i], tol)));

{
  const m = M.fes2d(R.fes2d.x, R.fes2d.y, { binsX: 20, binsY: 16, rangeX: [-3, 3], rangeY: [-2.5, 2.5], units: 'kcal/mol', T: 300 });
  check('fes2d: as NumPy histogram2d (−kT ln P, minimum 0)', same(m.z, R.fes2d.G, 1e-9), m.z.slice(0, 8));
  check('fes2d: the matrix spans the bin centres', m.nx === 20 && m.ny === 16 && near(m.x0, -2.85, 1e-12) && near(m.y1, 2.34375, 1e-12) && Math.min(...m.z.filter(isFinite)) === 0);
  const p = M.fes1d(R.fes2d.x, { bins: 30, range: [-3, 3], units: 'kcal/mol', T: 300 });
  check('fes1d: as NumPy', same(p.G, R.fes1d.G, 1e-9), p.G.slice(0, 5));
  const kj = M.fes1d(R.fes2d.x, { bins: 30, range: [-3, 3], units: 'kJ/mol', T: 300 }), kt = M.fes1d(R.fes2d.x, { bins: 30, range: [-3, 3], units: 'kT' });
  check('fes1d: units', near(kj.G[3] / p.G[3], 4.184, 1e-9) && near(kt.G[3] * p.kT, p.G[3], 1e-9), [kj.G[3], p.G[3]]);
  throws('fes: unknown units', () => M.fes1d([1, 2, 3], { units: 'Hz' }), /Unknown energy unit/);
}
{
  const b = M.blockAverage(R.block.series);
  check('blocking: every level as the reference', b.levels.length === R.block.levels.length && b.levels.every((l, i) => l.blocks === R.block.levels[i][0] && near(l.se, R.block.levels[i][1], 1e-10) && near(l.seErr, R.block.levels[i][2], 1e-10)), b.levels.slice(0, 3));
  // for an AR(1) series with φ = 0.9 the true standard error is about √((1 + φ)/(1 − φ)) ≈ 4.36 times the naive one
  check('blocking: the plateau is about √19 times the naive error', b.se / b.seNaive > 3 && b.se / b.seNaive < 6 && b.tau > 4, [b.se / b.seNaive, b.plateau]);
  throws('blocking: too short', () => M.blockAverage([1, 2, 3]), /at least 8/);
}
{
  const W = R.wham, r = M.wham(W.data.map((d, i) => ({ data: d, center: W.centers[i], k: W.k })), { bins: 80, range: [-2, 2], T: 300, units: 'kcal/mol', convention: 'full', tol: 1e-9 });
  check('wham: converged', r.converged && r.iterations > 1, r.iterations);
  check('wham: PMF as the reference implementation', same(r.F, W.F, 1e-6), r.F.slice(0, 6));
  check('wham: window free energies', r.f.every((v, i) => near(v, W.f[i], 1e-6)), r.f);
  // and close to the double well it was sampled from (within sampling noise, away from the edges)
  const mid = r.x.map((x, i) => i).filter(i => Math.abs(r.x[i]) < 1.5);
  check('wham: recovers the double well', mid.every(i => Math.abs(r.F[i] - W.true[i]) < 0.35), mid.map(i => +(r.F[i] - W.true[i]).toFixed(2)));
  const half = M.wham(W.data.map((d, i) => ({ data: d, center: W.centers[i], k: 2 * W.k })), { bins: 80, range: [-2, 2], T: 300, units: 'kcal/mol', convention: 'half', tol: 1e-9 });
  check('wham: ½k with twice the constant is the same bias', same(half.F, W.F, 1e-6));
  throws('wham: one window', () => M.wham([{ data: [1], center: 0, k: 1 }]), /at least two/);
}
done('md (free energy, blocking, WHAM)');
