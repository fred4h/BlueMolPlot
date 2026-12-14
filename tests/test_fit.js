/* Curve fitting against SciPy (curve_fit, linregress, polyfit) and known answers. */
const { load, check, near, throws, done, fixture } = require('./harness');
const BP = load('util', 'formula', 'stats', 'fit');
const F = BP.fit, R = JSON.parse(fixture('expected_stats.json'));

// straight line (scipy.stats.linregress)
const L = R.linreg, lr = F.linear(L.x, L.y);
check('linear slope', near(lr.p[1], L.slope, 1e-10) && near(lr.p[0], L.intercept, 1e-9), lr.p);
check('linear se', near(lr.se[1], L.se, 1e-9) && near(lr.se[0], L.ise, 1e-9), lr.se);
check('linear r and p', near(lr.pearson, L.r, 1e-10) && near(lr.pval[1], L.p, 1e-5), [lr.pearson, lr.pval[1]]);
check('linear R² and F', near(lr.r2, L.r * L.r, 1e-10) && near(lr.pF, L.p, 1e-5));
const l0 = F.linear([1, 2, 3, 4], [2.1, 3.9, 6.2, 7.8], { through0: true });
check('through origin', near(l0.p[1], (2.1 + 7.8 + 18.6 + 31.2) / 30, 1e-12) && l0.p[0] === 0 && l0.df === 3, l0.p);
// polynomial (numpy.polyfit)
const pf = F.polynomial(L.x, L.y, 2);
check('polynomial order 2', pf.p.every((v, k) => near(v, R.poly2[k], 1e-8)), [pf.p, R.poly2]);
const big = F.polynomial([1000, 1001, 1002, 1003, 1004, 1005], [1, 4, 9, 16, 25, 36].map((v, i) => v + 0 * i), 2);
check('polynomial on large x (scaling)', near(big.f(1006), 49, 1e-6), big.f(1006));
// nonlinear: exponential decay and Gaussian (scipy.optimize.curve_fit, errors scaled by reduced chi²)
const ex = R.fitExp, fe = F.nonlinear('exp1dec', ex.x, ex.y);
check('exp decay params', fe.converged && fe.p.every((v, k) => near(v, ex.p[k], 1e-6)), [fe.p, ex.p, fe.message]);
check('exp decay errors', fe.se.every((v, k) => near(v, ex.se[k], 1e-4)), [fe.se, ex.se]);
const ga = R.fitGauss, fg = F.nonlinear('gauss', ga.x, ga.y);
const want = [ga.p[0], ga.p[3], ga.p[1], Math.abs(ga.p[2])], wse = [ga.se[0], ga.se[3], ga.se[1], ga.se[2]];
check('gauss params', fg.converged && near(fg.p[0], want[0], 1e-6) && near(fg.p[1], want[1], 1e-6) && near(fg.p[2], want[2], 1e-6) && near(Math.abs(fg.p[3]), want[3], 1e-6), [fg.p, want]);
check('gauss errors', fg.se.every((v, k) => near(v, wse[k], 1e-4)), [fg.se, wse]);
// fixed parameters and bounds
const ff = F.nonlinear('exp1dec', ex.x, ex.y, { fixed: { y0: true }, p0: { y0: 0.5, A1: 2, t1: 2 } });
check('fixed parameter stays', ff.p[0] === 0.5 && ff.se[0] === 0 && ff.df === ex.x.length - 2);
const fb = F.nonlinear('exp1dec', ex.x, ex.y, { bounds: { t1: [0, 2.2] } });
check('bound respected', fb.p[2] <= 2.2 && /bound/.test(fb.message), [fb.p, fb.message]);
// user formula
const um = F.userModel('a*x^2 + b');
check('user model params', um.params.join() === 'a,b');
const xs = [0, 1, 2, 3, 4, 5], fu = F.nonlinear(um, xs, xs.map(v => 1.5 * v * v - 2));
check('user model exact', near(fu.p[0], 1.5, 1e-8) && near(fu.p[1], -2, 1e-7) && fu.r2 > 0.999999999, fu.p);
throws('formula without parameters', () => F.userModel('sin(x)'), /no parameters/);
// weights: instrumental with absolute sigma
const wx = [1, 2, 3, 4, 5], wy = [2, 4.1, 5.9, 8.2, 9.9], sig = [0.1, 0.1, 0.1, 0.5, 0.5];
const lw = F.linear(wx, wy, { w: F.weightsFrom('instrumental', sig, wy) });
check('weighted linear (numpy.polyfit with w = 1/σ)', near(lw.p[1], 1.9616038126813098, 1e-9) && near(lw.p[0], 0.08058433485287997, 1e-9) && lw.w.length === 5, lw.p);
// every library model fits its own curve
for (const m of F.MODELS) {
  const p = m.id === 'arrhenius' ? [1e7, 50000] : m.id === 'doseresp' ? [0, 100, 1, 1.2] : null;
  const x = m.id === 'arrhenius' ? [280, 290, 300, 310, 320, 330, 340, 350] : m.id === 'doseresp' ? [-2, -1.5, -1, -0.5, 0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5] : Array.from({ length: 40 }, (_, i) => 0.25 + i * 0.25);
  const truth = p || m.params.map((nm, j) => ({ y0: 1, A: 3, A1: 3, A2: m.id === 'exp2dec' ? 1.5 : 8, t1: 2, t2: 6, xc: 5, w: 1, g: 0.8, m: 0.4, x0: 5, dx: 0.8, p: 2.5, k: 0.6, Vmax: 10, h: 2, Km: 2, qm: 5, K: 0.5, KF: 2, nF: 2.5, a: 2, b: m.id === 'riseMax' ? 1.5 : 0.7, c: -0.3, d: 0.05, T: 3.3, LOGx0: 1 }[nm] ?? 1 + j));
  if (m.id === 'logistic') { truth[0] = 1; truth[1] = 9; }
  if (m.id === 'boltzmann') { truth[0] = 1; truth[1] = 9; }
  if (m.id === 'expgrow') { truth[2] = 4; }
  if (m.id === 'exp') { truth[1] = 0.3; }
  if (m.id === 'sine' || m.id === 'damped') { truth[m.params.indexOf('xc')] = 0.4; }
  if (m.id === 'gompertz') { truth[0] = 6; truth[1] = 0.9; truth[2] = 4; }
  const f = F.compileModel(m.formula, m.params), y = x.map(v => f(v, truth));
  let r;
  try { r = F.nonlinear(m, x, y); } catch (e) { check('library ' + m.id, false, e.message); continue; }
  check('library ' + m.id + ' recovers its parameters', r.r2 > 0.99999 && r.p.every((v, j) => near(v, truth[j], 1e-3) || (m.id === 'gauss' && j === 3 && near(Math.abs(v), truth[j], 1e-3))), [r.p, truth, r.r2, r.message]);
}
// bands, find X, formula with values
const b = F.bands(lr, [0, 5.5, 11]);
check('confidence band contains fit', b.confLo.every((v, k) => v < b.y[k] && b.confHi[k] > b.y[k] && b.predHi[k] > b.confHi[k]));
const nb = F.bands(fe, [1, 2]);
check('nonlinear band', nb.confHi[0] > nb.y[0] && nb.predHi[0] > nb.confHi[0]);
const fx = F.findX(lr, 10);
check('find X', fx.length === 1 && near(lr.f(fx[0]), 10, 1e-9), fx);
const fw = F.formulaWithValues(fe), fwf = BP.formula.makeFunction(fw, ['x']);
check('formula with values', near(fwf({ x: 3 }), fe.f(3), 1e-12), fw);
// multiple regression: y = 1 + 2 x1 - 3 x2 exactly, plus noise-free check of ANOVA
const x1 = [1, 2, 3, 4, 5, 6, 7], x2 = [2, 1, 4, 3, 6, 5, 8], ym = x1.map((v, i) => 1 + 2 * v - 3 * x2[i] + [0.1, -0.1, 0.05, 0, -0.05, 0.1, -0.1][i]);
const mr = F.multiple([x1, x2], ym, { names: ['x1', 'x2'] });
check('MLR coefficients', near(mr.p[0], 1, 0.1) && near(mr.p[1], 2, 0.05) && near(mr.p[2], -3, 0.05) && mr.anova.length === 3, mr.p);
throws('collinear', () => F.multiple([x1, x1.map(v => 2 * v)], ym), /collinear/);
// compare models
const c = F.compare(F.nonlinear('exp1dec', ex.x, ex.y), F.nonlinear('exp2dec', ex.x, ex.y));
check('model comparison', isFinite(c.F) && c.p > 0.01, c);
check('linear algebra', near(F.solve([[2, 1], [1, 3]], [3, 5])[1], 1.4, 1e-12) && F.solve([[1, 2], [2, 4]], [1, 2]) === null);
// several peaks at once
const px = Array.from({ length: 400 }, (_, i) => i / 4), pf2 = BP.fit.compileModel('0.5 + 3*exp(-(x-30)^2/(2*2^2)) + 2*exp(-(x-38)^2/(2*3^2))', []);
const py = px.map(v => pf2(v, [])), mp = F.fitPeaks(px, py, [{ x: 29, height: 2.5, width: 5 }, { x: 39, height: 1.5, width: 6 }], { shape: 'gauss' });
check('two Gaussian peaks', near(mp.peaks[0].center, 30, 1e-6) && near(mp.peaks[1].center, 38, 1e-6) && near(mp.peaks[0].height, 3, 1e-6) && near(mp.peaks[1].fwhm, 3 * 2.3548200450309493, 1e-6), mp.peaks);
check('peak areas', near(mp.peaks[0].area, 3 * 2 * Math.sqrt(2 * Math.PI), 1e-6), mp.peaks[0].area);
const lz = F.fitPeaks(px, px.map(v => 1 + 4 / (1 + ((v - 50) / 1.5) ** 2)), [{ x: 49.5, height: 3, width: 4 }], { shape: 'pvoigt' });
check('pseudo-Voigt on a Lorentzian', near(lz.peaks[0].center, 50, 1e-6) && near(lz.p[lz.params.indexOf('m1')], 1, 1e-4) && near(lz.peaks[0].area, 4 * Math.PI * 1.5, 1e-4), lz.peaks);
// ---- fixes from the December 2026 bug hunt (references: SciPy 1.18 curve_fit with bounds, method 'trf')
{
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
  const xs = Array.from({ length: 21 }, (_, i) => i * 0.5), ys = xs.map(x => 1 + 5 * Math.exp(-x / 2) + 0.3 * rnd());
  const xg = Array.from({ length: 41 }, (_, i) => i / 4 - 5), yg = xg.map(x => 0.5 + 3 * Math.exp(-x * x / 2) + 0.05 * rnd());
  // bounded Levenberg-Marquardt reaches the bounded optimum (it used to stop at rss 6.62 and 4.83)
  const b1 = F.nonlinear('exp1dec', xs, ys, { bounds: { t1: [-Infinity, 1] } });
  check('bounded exponential decay: the optimum', near(b1.rss, 3.8580246954067183, 1e-7) && near(b1.p[0], 1.45420196, 1e-6) && b1.p[2] === 1 && b1.converged, [b1.p, b1.rss]);
  const b2 = F.nonlinear('gauss', xg, yg, { bounds: { A: [-Infinity, 2] } });
  check('bounded Gaussian: the optimum', near(b2.rss, 4.421547962166058, 1e-7) && b2.p[1] === 2, [b2.p, b2.rss]);
  const b3 = F.nonlinear('line', [1, 2, 3, 4, 5], [5, 4, 3, 2, 1], { bounds: { b: [0, 10] } });
  check('bounded line: slope held at 0, intercept the mean', b3.p[1] === 0 && near(b3.p[0], 3, 1e-9) && near(b3.r2, 0, 1e-9), b3.p);
  // fixed parameters keep their value; inverted bounds are an error
  const fx = F.nonlinear('exp1dec', xs, ys, { p0: { y0: 0.5, A1: 5, t1: 2 }, fixed: { y0: true }, bounds: { y0: [2, 3] } });
  check('a fixed parameter is not moved by its bounds', fx.p[0] === 0.5, fx.p);
  throws('inverted bounds', () => F.nonlinear('exp1dec', xs, ys, { bounds: { t1: [5, 1] } }), /above its upper bound/);
  // polynomials far from x = 0
  const xp = Array.from({ length: 11 }, (_, i) => 1e5 + i), yp = xp.map(x => { const t = x - 1e5; return 1 + 2 * t - 0.5 * t * t + 0.1 * t * t * t; });
  const pp = F.polynomial(xp, yp, 3);
  check('cubic at x near 1e5 fits exactly', pp.rss < 1e-18 && pp.fitted.every((v, i) => Math.abs(v - yp[i]) < 1e-9) && near(pp.f(1e5 + 5.5), yp[5] + (yp[6] - yp[5]) * 0 + (1 + 2 * 5.5 - 0.5 * 30.25 + 0.1 * 166.375) - yp[5], 1e-9), pp.rss);
  const fwv = BP.formula.makeFunction(F.formulaWithValues(pp), ['x']);
  check('its formula with values evaluates exactly too', xp.every((x, i) => Math.abs(fwv({ x }) - yp[i]) < 1e-8), F.formulaWithValues(pp));
  const pn = F.polynomial(xp, yp.map(v => v + 0.01 * rnd()), 3), bn = F.bands(pn, [1e5 + 5]), bc = F.bands(F.polynomial(xp.map(v => v - 1e5), pn.y, 3), [5]);
  check('confidence band far from 0 = the same band near 0', near(bn.confHi[0] - bn.y[0], bc.confHi[0] - bc.y[0], 1e-6), [bn.confHi[0] - bn.y[0], bc.confHi[0] - bc.y[0]]);
  // rank-deficient lines and polynomials are errors (not a slope of 0 with no error)
  throws('line through equal x values', () => F.linear([2, 2, 2, 2], [1, 2, 3, 4]), /slope of a line is undefined/);
  throws('cubic through 3 distinct x values', () => F.polynomial([1, 1, 2, 2, 3, 3], [1, 2, 3, 4, 5, 6], 3), /4 different x values/);
  check('line with x in tiny units', near(F.linear([1e-13, 2e-13, 3e-13, 4e-13], [3, 5, 7, 9]).p[1], 2e13, 1e-9));
  // AICc and BIC do not depend on the scale of relative weights
  const xw = [1, 2, 3, 4, 5, 6], yw = [2.1, 3.9, 6.2, 7.8, 10.1, 12.2], ww = [1, 2, 1, 2, 1, 2];
  const w1 = F.linear(xw, yw, { w: ww }), w100 = F.linear(xw, yw, { w: ww.map(v => v * 100) });
  check('AICc and BIC unchanged when every weight is ×100', near(w1.aic, w100.aic, 1e-9) && near(w1.bic, w100.bic, 1e-9), [w1.aic, w100.aic]);
  check('unweighted AICc unchanged (n·ln(RSS/n) + 2K + correction)', near(F.linear(xw, yw).aic, 6 * Math.log(F.linear(xw, yw).rss / 6) + 6 + 2 * 3 * 4 / 2, 1e-12));
  // prediction band with known errors: the variance of a new point is σ², not the reduced χ²
  const ks = F.linear(xw, yw, { w: xw.map(() => 100), absoluteSigma: true }), kb = F.bands(ks, [3.5]), tq = BP.stats.qt(0.975, 4), cv = ((kb.confHi[0] - kb.y[0]) / tq) ** 2;
  check('prediction band with known σ = 0.1', near(kb.predHi[0] - kb.y[0], tq * Math.sqrt(cv + 0.01), 1e-9), kb.predHi[0] - kb.y[0]);
  // absolute σ reaches multiple regression and peak fits
  const x2 = xw.map(v => v * v % 7), ma = F.multiple([xw, x2], yw, { w: xw.map(() => 100), absoluteSigma: true }), mr = F.multiple([xw, x2], yw, { w: xw.map(() => 100) });
  check('multiple regression honours absolute σ', near(ma.se[1] / mr.se[1], Math.sqrt(1 / mr.s2), 1e-9), [ma.se, mr.se]);
  const pkx = Array.from({ length: 81 }, (_, i) => i / 4), pky = pkx.map(v => 1 + 5 * Math.exp(-((v - 10) ** 2) / 2) + 0.05 * rnd());
  const pa = F.fitPeaks(pkx, pky, [{ x: 10, height: 5, width: 2.4 }], { w: pkx.map(() => 400), absoluteSigma: true }), pr = F.fitPeaks(pkx, pky, [{ x: 10, height: 5, width: 2.4 }], { w: pkx.map(() => 400) });
  check('peak fits honour absolute σ', near(pa.peaks[0].seCenter / pr.peaks[0].seCenter, Math.sqrt(1 / pr.s2), 1e-6), [pa.peaks[0].seCenter, pr.peaks[0].seCenter]);
  // starting values for dips and for a few points
  const xl = Array.from({ length: 61 }, (_, i) => i / 6 - 5), yl = xl.map(x => 10 - 14 / (1 + (x / 0.8) ** 2) + 0.1 * rnd());
  const dip = F.nonlinear('lorentz', xl, yl);
  check('Lorentzian dip fits', dip.r2 > 0.999 && near(dip.p[1], -14, 0.01) && near(Math.abs(dip.p[3]), 0.8, 0.01), [dip.p, dip.r2]);
  const g5 = F.nonlinear('gauss', [-2, -1, 0, 1, 2], [-2, -1, 0, 1, 2].map(x => 1 + 4 * Math.exp(-x * x / (2 * 0.7 * 0.7))));
  check('Gaussian on 5 points fits', g5.r2 > 0.999999 && near(Math.abs(g5.p[3]), 0.7, 1e-6), g5.p);
  // F is not negative; finding X on a flat curve; comparing fits of different data; bands of a multiple regression
  const worse = F.nonlinear('line', [1, 2, 3, 4], [1, 2, 3, 4], { p0: { a: 100, b: 1 }, fixed: { a: true } });
  check('no F test for a fit worse than the mean', worse.r2 < 0 && worse.F === undefined, [worse.r2, worse.F]);
  const flat = F.nonlinear({ formula: 'a + 0*x', params: ['a'] }, [1, 2, 3, 4], [2, 2, 2, 2]);
  throws('finding X where the curve is flat at that Y', () => F.findX(flat, 2), /everywhere/);
  check('finding X still works', near(F.findX(F.linear([0, 1, 2, 3], [1, 3, 5, 7]), 4)[0], 1.5, 1e-9));
  throws('comparing fits of different data', () => F.compare(F.linear([1, 2, 3, 4], [1, 2, 3, 5]), F.polynomial([1, 2, 3, 4, 5, 6], [1, 4, 9, 16, 25, 37], 2)), /same data/);
  check('comparing fits of the same data', F.compare(F.linear(xw, yw), F.polynomial(xw, yw, 2)).simpler === 'Linear');
  throws('bands of a multiple regression', () => F.bands(F.multiple([xw, x2], yw), [1, 2]), /one x/);
  // missing cells are not 0 or 1
  check('null, true and empty text are missing values', F.linear([1, 2, 3, 4, null, true, ''], [3, 5, 7, 9, 400, 300, 200]).p.every((v, i) => near(v, [1, 2][i], 1e-12)));
  // invalid orders and shapes are errors
  throws('polynomial of order 20', () => F.polynomial(xs, ys, 20), /from 1 to 12/);
  throws('peak shape banana', () => F.fitPeaks(xg, yg, [{ x: 0, height: 3, width: 2 }], { shape: 'banana' }), /Unknown peak shape/);
  // large data: no spread into Math.max
  const big = Array.from({ length: 200000 }, (_, i) => i);
  check('polynomial of 200 000 points', near(F.polynomial(big, big, 1).p[1], 1, 1e-12));
}
done('fit');
