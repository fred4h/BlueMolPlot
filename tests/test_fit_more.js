/* BlueMolPlot tests: global fits (shared parameters) and surface fits z = f(x, y), against SciPy's curve_fit
 * (reference values from tools/make_fit_reference.py). */
'use strict';
const { load, check, near, throws, done, fixture } = require('./harness');
const BP = load('util', 'formula', 'stats', 'fit');
const F = BP.fit;
const ref = String(fixture('fit_reference.jsonl')).trim().split('\n').map(l => JSON.parse(l));

// ---- global fit: y = A·exp(−x/t) + c, t shared by three sets, A and c fitted for each
{
  const R = ref[0], model = F.userModel('A*exp(-x/t) + c', 'Exponential decay');
  const r = F.globalFit(model, R.ys.map((y, i) => ({ x: R.x, y, name: 'set ' + (i + 1) })), { shared: { t: true }, p0: { t: 2, A: 4, c: 0 } });
  const val = nm => r.p[r.params.indexOf(nm)], se = nm => r.se[r.params.indexOf(nm)];
  const order = ['t', 'A_1', 'c_1', 'A_2', 'c_2', 'A_3', 'c_3'];
  check('global: parameter names (shared once, the others per set)', r.params.slice().sort().join() === order.slice().sort().join(), r.params);
  check('global: values as SciPy', order.every((nm, j) => near(val(nm), R.p[j], 1e-6)), order.map(nm => val(nm)));
  check('global: standard errors as SciPy', order.every((nm, j) => near(se(nm), R.se[j], 1e-4)), order.map(nm => se(nm)));
  check('global: degrees of freedom', r.df === 75 - 7, r.df);
  check('global: per-set values and formulas', r.sets.length === 3 && near(r.sets[1].values[r.modelParams.indexOf('A')], R.p[3], 1e-6) && /exp/.test(r.sets[0].formula) && near(r.sets[2].f(0), R.p[5] + R.p[6], 1e-6), r.sets.map(s => s.values));
  const b = r.setBands(0, [0, 5, 10]);
  check('global: bands of one set', b.y.length === 3 && b.confLo.every((v, i) => v < b.y[i] && b.confHi[i] > b.y[i]) && b.predHi[1] - b.predLo[1] > b.confHi[1] - b.confLo[1], b);
  // nothing shared: the same as separate fits
  const sep = F.globalFit(model, R.ys.map(y => ({ x: R.x, y })), { p0: { t: 2, A: 4, c: 0 } });
  const one = F.nonlinear(model, R.x, R.ys[1], { p0: { t: 2, A: 4, c: 0 } });
  check('global: with nothing shared, each set as its own fit', near(sep.sets[1].values[0], one.p[0], 1e-6) && near(sep.sets[1].values[1], one.p[1], 1e-6), [sep.sets[1].values, one.p]);
  throws('global: needs two sets', () => F.globalFit(model, [{ x: R.x, y: R.ys[0] }]), /at least two/);
  check('global: no single formula with values', F.formulaWithValues(r) === '');
}

// ---- surface fits
{
  const R = ref[1];
  const r = F.surfaceFit('gauss2d', R.x, R.y, R.z, { p0: [0, 1, 0, 1, 1, 1] });
  check('surface: Gaussian 2D values as SciPy', r.p.every((v, j) => near(Math.abs(v), Math.abs(R.p[j]), 1e-5)), [r.p, R.p]);
  check('surface: standard errors as SciPy', r.se.every((v, j) => near(v, R.se[j], 1e-3)), [r.se, R.se]);
  const g = F.surfaceFit('gauss2d', R.x, R.y, R.z);
  check('surface: guessed start values reach the same fit', near(g.p[2], R.p[2], 1e-5) && near(g.p[3], R.p[3], 1e-5) && g.converged, g.p);
  check('surface: R² and the fitted function', r.r2 > 0.99 && near(r.f2(R.p[2], R.p[3]), R.p[0] + R.p[1], 1e-6), r.r2);
  check('surface: the formula with values', /exp/.test(F.formulaWithValues(r)) && near(BP.formula.makeFunction(F.formulaWithValues(r), ['x', 'y'])({ x: 0, y: 0 }), r.f2(0, 0), 1e-12));
  const P = ref[2], pl = F.surfaceFit('plane', R.x, R.y, P.z, { w: P.w });
  check('surface: weighted plane as SciPy (sigma = 1/√w)', pl.p.every((v, j) => near(v, P.p[j], 1e-8)) && pl.se.every((v, j) => near(v, P.se[j], 1e-5)), [pl.p, pl.se, P.p, P.se]);
  const u = F.surfaceFit('a + b*x*y', R.x, R.y, R.z.map((_, i) => 2 + 0.5 * R.x[i] * R.y[i]));
  check('surface: my own formula', near(u.p[u.params.indexOf('a')], 2, 1e-8) && near(u.p[u.params.indexOf('b')], 0.5, 1e-8), u.p);
  throws('surface: a formula without parameters', () => F.userSurfaceModel('x*y'), /no parameters/);
  check('surface: every built-in model has a guess', F.SURFACE_MODELS.every(m => m.guess(R.x, R.y, R.z).length === m.params.length));
}

done('fit (global and surface)');
