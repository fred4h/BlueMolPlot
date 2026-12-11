/* BluePlot — curve fitting (BP.fit): linear regression (with intercept or through the origin), polynomials,
 * multiple linear regression, and nonlinear least squares by Levenberg–Marquardt for a library of built-in models
 * or any user formula. Weights, fixed parameters and bounds; standard errors, t and p values, confidence intervals,
 * R², adjusted R², reduced χ², AIC/BIC; confidence and prediction bands; finding X from Y.
 *
 * Every fit returns the same kind of result: { kind, name, formula, params: [names], p: [values], se, t, pval, ci,
 * fixed, cov (scaled), corr, n, df, rss, s2 (reduced χ²), r2, adjR2, rmse, aic, bic, F, pF, x, y, w, fitted, resid,
 * iterations, converged, message, f(x) } and BP.fit.bands(result, xs) gives the bands for it. */
(function (BP) {
  'use strict';
  const S = () => BP.stats;

  // ---------------------------------------------------------------- small dense linear algebra
  /** Solve A x = b by Gaussian elimination with partial pivoting; null when A is singular. */
  function solve(A, b) {
    const n = b.length, M = A.map((r, i) => r.slice().concat([b[i]]));
    for (let k = 0; k < n; k++) {
      let piv = k, best = Math.abs(M[k][k]);
      for (let i = k + 1; i < n; i++) if (Math.abs(M[i][k]) > best) { best = Math.abs(M[i][k]); piv = i; }
      if (!(best > 1e-300)) return null;
      if (piv !== k) { const t = M[k]; M[k] = M[piv]; M[piv] = t; }
      for (let i = k + 1; i < n; i++) { const f = M[i][k] / M[k][k]; if (f) for (let j = k; j <= n; j++) M[i][j] -= f * M[k][j]; }
    }
    const x = new Array(n);
    for (let i = n - 1; i >= 0; i--) { let s = M[i][n]; for (let j = i + 1; j < n; j++) s -= M[i][j] * x[j]; x[i] = s / M[i][i]; }
    return x.every(isFinite) ? x : null;
  }
  /** Inverse of a symmetric positive (semi-)definite matrix by Gauss–Jordan; null when singular. */
  function inverse(A) {
    const n = A.length, M = A.map((r, i) => r.slice().concat(Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))));
    for (let k = 0; k < n; k++) {
      let piv = k, best = Math.abs(M[k][k]);
      for (let i = k + 1; i < n; i++) if (Math.abs(M[i][k]) > best) { best = Math.abs(M[i][k]); piv = i; }
      if (!(best > 1e-300)) return null;
      if (piv !== k) { const t = M[k]; M[k] = M[piv]; M[piv] = t; }
      const d = M[k][k];
      for (let j = 0; j < 2 * n; j++) M[k][j] /= d;
      for (let i = 0; i < n; i++) if (i !== k) { const f = M[i][k]; if (f) for (let j = 0; j < 2 * n; j++) M[i][j] -= f * M[k][j]; }
    }
    return M.map(r => r.slice(n));
  }

  // ---------------------------------------------------------------- data preparation
  /** Pairs with finite x, y (and positive finite weights), optionally inside an x range. */
  function clean(x, y, w, range) {
    const X = [], Y = [], W = [];
    const n = Math.min(x.length, y.length);
    for (let i = 0; i < n; i++) {
      const xi = +x[i], yi = +y[i], wi = w ? +w[i] : 1;
      if (!isFinite(xi) || !isFinite(yi) || !(wi > 0) || !isFinite(wi)) continue;
      if (range && (xi < range[0] || xi > range[1])) continue;
      X.push(xi); Y.push(yi); W.push(wi);
    }
    return { x: X, y: Y, w: w ? W : null };
  }
  /** Weights from an error column: 'instrumental' 1/σ², 'statistical' 1/y, 'direct' w. */
  function weightsFrom(kind, err, y) {
    if (!kind || kind === 'none') return null;
    const n = y.length, w = new Array(n);
    for (let i = 0; i < n; i++) {
      if (kind === 'instrumental') w[i] = err && err[i] > 0 ? 1 / (err[i] * err[i]) : NaN;
      else if (kind === 'statistical') w[i] = y[i] > 0 ? 1 / y[i] : NaN;
      else w[i] = err ? err[i] : NaN;
    }
    return w;
  }
  const wmean = (y, w) => { let s = 0, sw = 0; for (let i = 0; i < y.length; i++) { const wi = w ? w[i] : 1; s += wi * y[i]; sw += wi; } return s / sw; };

  /** Statistics shared by all fits, from the residual sum of squares. */
  function finish(r, k, hasIntercept) {
    const { y, w, fitted } = r, n = y.length, df = n - k;
    let rss = 0, sst = 0;
    const m = hasIntercept === false ? 0 : wmean(y, w);
    r.resid = new Array(n);
    for (let i = 0; i < n; i++) { const wi = w ? w[i] : 1, e = y[i] - fitted[i]; r.resid[i] = e; rss += wi * e * e; sst += wi * (y[i] - m) * (y[i] - m); }
    const s2 = df > 0 ? rss / df : NaN;
    Object.assign(r, { n, df, rss, s2, rmse: Math.sqrt(s2), sst, r2: sst > 0 ? 1 - rss / sst : NaN });
    r.adjR2 = df > 0 ? 1 - (1 - r.r2) * (hasIntercept === false ? n : n - 1) / df : NaN;
    const K = k + 1;
    r.aic = n * Math.log(rss / n) + 2 * K + (n - K - 1 > 0 ? 2 * K * (K + 1) / (n - K - 1) : 0);   // AICc
    r.bic = n * Math.log(rss / n) + K * Math.log(n);
    const kr = hasIntercept === false ? k : k - 1;   // regression degrees of freedom
    if (kr > 0 && df > 0 && s2 > 0) { r.F = ((sst - rss) / kr) / s2; r.pF = 1 - S().pf(r.F, kr, df); }
    return r;
  }
  function paramStats(r, covUnscaled, scale) {
    const k = r.p.length, tq = r.df > 0 ? S().qt(0.975, r.df) : NaN;
    r.cov = covUnscaled ? covUnscaled.map(row => row.map(v => v * scale)) : null;
    r.se = r.p.map((_, j) => (r.fixed && r.fixed[j] ? 0 : r.cov ? Math.sqrt(Math.max(0, r.cov[j][j])) : NaN));
    r.t = r.p.map((v, j) => (r.se[j] > 0 ? v / r.se[j] : NaN));
    r.pval = r.t.map(t => (isFinite(t) && r.df > 0 ? 2 * (1 - S().pt(Math.abs(t), r.df)) : NaN));
    r.ci = r.p.map((v, j) => (r.se[j] > 0 ? [v - tq * r.se[j], v + tq * r.se[j]] : [v, v]));
    r.corr = r.cov ? r.cov.map((row, i) => row.map((v, j) => (r.se[i] > 0 && r.se[j] > 0 ? v / (r.se[i] * r.se[j]) : i === j ? 1 : 0))) : null;
    void k;
    return r;
  }

  // ---------------------------------------------------------------- linear models
  /** Straight line y = a + b·x (or b·x through the origin). opts: { w, through0, range }. */
  function linear(x, y, opts) {
    opts = opts || {};
    const d = clean(x, y, opts.w, opts.range), n = d.x.length;
    if (n < (opts.through0 ? 2 : 3)) throw new Error('A linear fit needs at least ' + (opts.through0 ? 2 : 3) + ' points.');
    const X = d.x.map(v => (opts.through0 ? [v] : [1, v])), L = S().lstsq(X, d.y, d.w);
    const p = opts.through0 ? [0, L.beta[0]] : L.beta;
    const r = { kind: 'linear', name: opts.through0 ? 'Linear (through the origin)' : 'Linear', formula: 'a + b*x', params: ['a', 'b'], p, fixed: [!!opts.through0, false], x: d.x, y: d.y, w: d.w,
      fitted: d.x.map(v => p[0] + p[1] * v), iterations: 0, converged: true, message: 'Exact solution (least squares).' };
    finish(r, opts.through0 ? 1 : 2, !opts.through0);
    const cov = opts.through0 ? [[0, 0], [0, L.cov[0][0]]] : L.cov;
    paramStats(r, cov, opts.absoluteSigma && d.w ? 1 : r.s2);
    if (!opts.through0) r.pearson = (p[1] >= 0 ? 1 : -1) * Math.sqrt(Math.max(0, r.r2));
    r.f = v => p[0] + p[1] * v;
    return r;
  }
  /** Polynomial y = a0 + a1·x + … + ak·x^k, fitted on centred and scaled x for accuracy. */
  function polynomial(x, y, order, opts) {
    opts = opts || {};
    order = Math.max(1, Math.min(12, order | 0));
    const d = clean(x, y, opts.w, opts.range), n = d.x.length;
    if (n < order + 2) throw new Error('A polynomial of order ' + order + ' needs at least ' + (order + 2) + ' points.');
    const xm = d.x.reduce((a, b) => a + b, 0) / n, xs = Math.max(...d.x.map(v => Math.abs(v - xm))) || 1;
    const Z = d.x.map(v => { const z = (v - xm) / xs, row = [1]; for (let k = 1; k <= order; k++) row.push(row[k - 1] * z); return row; });
    const L = S().lstsq(Z, d.y, d.w);
    // back to powers of x: c = T·d with (x − xm)^j / xs^j expanded
    const T = Array.from({ length: order + 1 }, () => new Array(order + 1).fill(0));
    const binom = (a, b) => { let r = 1; for (let i = 1; i <= b; i++) r = r * (a - b + i) / i; return r; };
    for (let j = 0; j <= order; j++) for (let k = 0; k <= j; k++) T[k][j] += binom(j, k) * Math.pow(-xm, j - k) / Math.pow(xs, j);
    const p = T.map(row => row.reduce((s, v, j) => s + v * L.beta[j], 0));
    const cov = T.map(ri => T.map(rj => { let s = 0; for (let a = 0; a <= order; a++) for (let b = 0; b <= order; b++) s += ri[a] * L.cov[a][b] * rj[b]; return s; }));
    const params = p.map((_, k) => 'a' + k);
    const formula = params.map((nm, k) => (k === 0 ? nm : k === 1 ? nm + '*x' : nm + '*x^' + k)).join(' + ');
    const f = v => { let s = 0; for (let k = order; k >= 0; k--) s = s * v + p[k]; return s; };
    const r = { kind: 'poly', name: 'Polynomial, order ' + order, order, formula, params, p, fixed: p.map(() => false), x: d.x, y: d.y, w: d.w, fitted: d.x.map(f), iterations: 0, converged: true, message: 'Exact solution (least squares).' };
    finish(r, order + 1, true);
    paramStats(r, cov, opts.absoluteSigma && d.w ? 1 : r.s2);
    r.f = f;
    return r;
  }
  /** Multiple linear regression y = b0 + b1·x1 + … with an ANOVA table. Xcols: arrays; names: their names. */
  function multiple(Xcols, y, opts) {
    opts = opts || {};
    const names = opts.names || Xcols.map((_, k) => 'x' + (k + 1)), rows = [], Y = [], W = [];
    for (let i = 0; i < y.length; i++) {
      const row = Xcols.map(c => +c[i]), wi = opts.w ? +opts.w[i] : 1;
      if (!isFinite(y[i]) || row.some(v => !isFinite(v)) || !(wi > 0)) continue;
      rows.push(opts.through0 ? row : [1].concat(row)); Y.push(+y[i]); W.push(wi);
    }
    const k = Xcols.length + (opts.through0 ? 0 : 1);
    if (rows.length < k + 1) throw new Error('Multiple regression needs more points than parameters (' + (k + 1) + ' at least).');
    const L = S().lstsq(rows, Y, opts.w ? W : null);
    if (L.rank < k) throw new Error('The independent variables are linearly dependent (collinear): remove one of them.');
    const params = (opts.through0 ? [] : ['Intercept']).concat(names);
    const r = { kind: 'mlr', name: 'Multiple linear regression', formula: params.map((nm, j) => (nm === 'Intercept' ? 'b0' : 'b' + (opts.through0 ? j + 1 : j) + '*' + nm)).join(' + '), params, p: L.beta, fixed: L.beta.map(() => false),
      x: rows.map(r0 => r0[opts.through0 ? 0 : 1]), y: Y, w: opts.w ? W : null, fitted: L.fitted, iterations: 0, converged: true, message: 'Exact solution (least squares).' };
    finish(r, k, !opts.through0);
    paramStats(r, L.cov, r.s2);
    const kr = opts.through0 ? k : k - 1;
    r.anova = [{ source: 'Regression', df: kr, ss: r.sst - r.rss, ms: (r.sst - r.rss) / kr, F: r.F, p: r.pF }, { source: 'Residual', df: r.df, ss: r.rss, ms: r.s2 }, { source: 'Total', df: r.df + kr, ss: r.sst }];
    r.predict = row => (opts.through0 ? 0 : L.beta[0]) + row.reduce((s, v, j) => s + v * L.beta[j + (opts.through0 ? 0 : 1)], 0);
    r.f = null;
    return r;
  }

  // ---------------------------------------------------------------- the model library
  // initial guesses from the data (sorted by x)
  function sorted(x, y) { const idx = x.map((_, i) => i).sort((a, b) => x[a] - x[b]); return { x: idx.map(i => x[i]), y: idx.map(i => y[i]) }; }
  const edge = (a, frac, end) => { const k = Math.max(1, Math.round(a.length * frac)), part = end ? a.slice(-k) : a.slice(0, k); return part.reduce((s, v) => s + v, 0) / part.length; };
  function peakGuess(x, y, sign) {
    const d = sorted(x, y), n = d.x.length, sm = d.y.map((_, i) => { let s = 0, c = 0; for (let k = Math.max(0, i - 2); k <= Math.min(n - 1, i + 2); k++) { s += d.y[k]; c++; } return s / c; });
    const base = Math.min(edge(sm, 0.1, false), edge(sm, 0.1, true));
    let im = 0;
    for (let i = 1; i < n; i++) if ((sign || 1) * sm[i] > (sign || 1) * sm[im]) im = i;
    const A = sm[im] - base, half = base + A / 2;
    let l = im, r = im;
    while (l > 0 && (sign || 1) * (sm[l] - half) > 0) l--;
    while (r < n - 1 && (sign || 1) * (sm[r] - half) > 0) r++;
    const fwhm = Math.max(d.x[r] - d.x[l], (d.x[n - 1] - d.x[0]) / Math.max(10, n));
    return { y0: base, A, xc: d.x[im], fwhm };
  }
  function lineGuess(x, y) { const n = x.length, mx = x.reduce((a, b) => a + b, 0) / n, my = y.reduce((a, b) => a + b, 0) / n; let sxy = 0, sxx = 0; for (let i = 0; i < n; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; } const b = sxx ? sxy / sxx : 0; return [my - b * mx, b]; }
  function sigmoidGuess(x, y) {
    const d = sorted(x, y), A1 = edge(d.y, 0.1, false), A2 = edge(d.y, 0.1, true), half = (A1 + A2) / 2;
    let x0 = d.x[Math.floor(d.x.length / 2)];
    for (let i = 1; i < d.x.length; i++) if ((d.y[i - 1] - half) * (d.y[i] - half) <= 0) { x0 = d.x[i - 1] + (d.x[i] - d.x[i - 1]) * (half - d.y[i - 1]) / ((d.y[i] - d.y[i - 1]) || 1); break; }
    return { A1, A2, x0, span: d.x[d.x.length - 1] - d.x[0] || 1 };
  }
  function periodGuess(x, y) {
    const d = sorted(x, y), m = d.y.reduce((a, b) => a + b, 0) / d.y.length, ups = [];
    for (let i = 1; i < d.y.length; i++) if (d.y[i - 1] < m && d.y[i] >= m) ups.push(d.x[i - 1] + (d.x[i] - d.x[i - 1]) * (m - d.y[i - 1]) / ((d.y[i] - d.y[i - 1]) || 1));
    const T = ups.length > 1 ? (ups[ups.length - 1] - ups[0]) / (ups.length - 1) : (d.x[d.x.length - 1] - d.x[0]);
    return { y0: m, A: (Math.max(...d.y) - Math.min(...d.y)) / 2, T, xc: ups.length ? ups[0] : d.x[0] };
  }
  const R_GAS = 8.314462618;
  const MODELS = [
    { id: 'line', cat: 'Basic', name: 'Straight line', formula: 'a + b*x', params: ['a', 'b'], guess: lineGuess },
    { id: 'poly2', cat: 'Basic', name: 'Quadratic', formula: 'a + b*x + c*x^2', params: ['a', 'b', 'c'], guess: (x, y) => polynomial(x, y, 2).p },
    { id: 'poly3', cat: 'Basic', name: 'Cubic', formula: 'a + b*x + c*x^2 + d*x^3', params: ['a', 'b', 'c', 'd'], guess: (x, y) => polynomial(x, y, 3).p },
    { id: 'exp1dec', cat: 'Exponential', name: 'Exponential decay', formula: 'y0 + A1*exp(-x/t1)', params: ['y0', 'A1', 't1'],
      guess: (x, y) => { const d = sorted(x, y), y0 = edge(d.y, 0.1, true), span = d.x[d.x.length - 1] - d.x[0] || 1; return [y0, (edge(d.y, 0.05, false) - y0) * Math.exp(d.x[0] / (span / 3)), span / 3]; } },
    { id: 'exp2dec', cat: 'Exponential', name: 'Exponential decay, two phases', formula: 'y0 + A1*exp(-x/t1) + A2*exp(-x/t2)', params: ['y0', 'A1', 't1', 'A2', 't2'],
      guess: (x, y) => { const d = sorted(x, y), y0 = edge(d.y, 0.1, true), span = d.x[d.x.length - 1] - d.x[0] || 1, A = edge(d.y, 0.05, false) - y0; return [y0, A / 2, span / 12, A / 2, span / 3]; } },
    { id: 'expgrow', cat: 'Exponential', name: 'Exponential growth', formula: 'y0 + A1*exp(x/t1)', params: ['y0', 'A1', 't1'],
      guess: (x, y) => { const d = sorted(x, y), y0 = edge(d.y, 0.1, false), span = d.x[d.x.length - 1] - d.x[0] || 1, t1 = span / 3; return [y0 - (edge(d.y, 0.05, true) - y0) * 0.05, (edge(d.y, 0.05, true) - y0) / Math.exp(d.x[d.x.length - 1] / t1), t1]; } },
    { id: 'exp', cat: 'Exponential', name: 'Exponential y = a·exp(b·x)', formula: 'a*exp(b*x)', params: ['a', 'b'],
      guess: (x, y) => { const px = [], py = []; x.forEach((v, i) => { if (y[i] > 0) { px.push(v); py.push(Math.log(y[i])); } }); if (px.length < 2) return [1, 0.1]; const g = lineGuess(px, py); return [Math.exp(g[0]), g[1]]; } },
    { id: 'riseMax', cat: 'Exponential', name: 'Rise to a maximum', formula: 'a - b*exp(-k*x)', params: ['a', 'b', 'k'],
      guess: (x, y) => { const d = sorted(x, y), a = edge(d.y, 0.1, true), span = d.x[d.x.length - 1] - d.x[0] || 1; return [a, a - edge(d.y, 0.05, false), 3 / span]; } },
    { id: 'gauss', cat: 'Peak', name: 'Gaussian', formula: 'y0 + A*exp(-(x - xc)^2/(2*w^2))', params: ['y0', 'A', 'xc', 'w'], note: 'w is the standard deviation; FWHM = 2.3548·w',
      guess: (x, y) => { const g = peakGuess(x, y); return [g.y0, g.A, g.xc, g.fwhm / 2.3548]; } },
    { id: 'gaussArea', cat: 'Peak', name: 'Gaussian (area form, as in Origin)', formula: 'y0 + A/(w*sqrt(pi/2))*exp(-2*((x - xc)/w)^2)', params: ['y0', 'A', 'xc', 'w'], note: 'A is the area, w = 2σ',
      guess: (x, y) => { const g = peakGuess(x, y), w = g.fwhm / 1.1774; return [g.y0, g.A * w * Math.sqrt(Math.PI / 2), g.xc, w]; } },
    { id: 'lorentz', cat: 'Peak', name: 'Lorentzian', formula: 'y0 + A/(1 + ((x - xc)/g)^2)', params: ['y0', 'A', 'xc', 'g'], note: 'g is the half width at half maximum',
      guess: (x, y) => { const g = peakGuess(x, y); return [g.y0, g.A, g.xc, g.fwhm / 2]; } },
    { id: 'pvoigt', cat: 'Peak', name: 'Pseudo-Voigt', formula: 'y0 + A*(m/(1 + ((x - xc)/g)^2) + (1 - m)*exp(-ln(2)*((x - xc)/g)^2))', params: ['y0', 'A', 'xc', 'g', 'm'], note: 'g is the half width at half maximum, m the Lorentzian fraction', bounds: { m: [0, 1] },
      guess: (x, y) => { const g = peakGuess(x, y); return [g.y0, g.A, g.xc, g.fwhm / 2, 0.5]; } },
    { id: 'boltzmann', cat: 'Sigmoidal', name: 'Boltzmann', formula: 'A2 + (A1 - A2)/(1 + exp((x - x0)/dx))', params: ['A1', 'A2', 'x0', 'dx'],
      guess: (x, y) => { const g = sigmoidGuess(x, y); return [g.A1, g.A2, g.x0, g.span / 10]; } },
    { id: 'logistic', cat: 'Sigmoidal', name: 'Logistic (4 parameters)', formula: 'A2 + (A1 - A2)/(1 + (x/x0)^p)', params: ['A1', 'A2', 'x0', 'p'], note: 'for x > 0 (concentrations)',
      guess: (x, y) => { const g = sigmoidGuess(x, y); return [g.A1, g.A2, g.x0 > 0 ? g.x0 : Math.max(...x) / 2, 1]; } },
    { id: 'doseresp', cat: 'Sigmoidal', name: 'Dose–response (log dose)', formula: 'A1 + (A2 - A1)/(1 + 10^((LOGx0 - x)*p))', params: ['A1', 'A2', 'LOGx0', 'p'], note: 'x is log10 of the dose; IC50/EC50 = 10^LOGx0',
      guess: (x, y) => { const g = sigmoidGuess(x, y); return [g.A1, g.A2, g.x0, 1]; } },
    { id: 'gompertz', cat: 'Sigmoidal', name: 'Gompertz growth', formula: 'a*exp(-exp(-k*(x - xc)))', params: ['a', 'k', 'xc'],
      guess: (x, y) => { const g = sigmoidGuess(x, y); return [g.A2, 4 / g.span, g.x0]; } },
    { id: 'hill', cat: 'Rational', name: 'Hill', formula: 'Vmax*x^h/(k^h + x^h)', params: ['Vmax', 'k', 'h'],
      guess: (x, y) => { const g = sigmoidGuess(x, y); return [Math.max(...y), g.x0 > 0 ? g.x0 : Math.max(...x) / 2, 1]; } },
    { id: 'mm', cat: 'Rational', name: 'Michaelis–Menten', formula: 'Vmax*x/(Km + x)', params: ['Vmax', 'Km'],
      guess: (x, y) => { const v = Math.max(...y) * 1.2, d = sorted(x, y); let km = d.x[Math.floor(d.x.length / 2)]; for (let i = 0; i < d.x.length; i++) if (d.y[i] >= v / 2) { km = d.x[i]; break; } return [v, Math.max(km, 1e-12)]; } },
    { id: 'langmuir', cat: 'Rational', name: 'Langmuir isotherm', formula: 'qm*K*x/(1 + K*x)', params: ['qm', 'K'],
      guess: (x, y) => { const v = Math.max(...y) * 1.2, d = sorted(x, y); let xh = d.x[Math.floor(d.x.length / 2)]; for (let i = 0; i < d.x.length; i++) if (d.y[i] >= v / 2) { xh = d.x[i]; break; } return [v, 1 / Math.max(xh, 1e-12)]; } },
    { id: 'freundlich', cat: 'Power', name: 'Freundlich isotherm', formula: 'KF*x^(1/nF)', params: ['KF', 'nF'],
      guess: (x, y) => { const px = [], py = []; x.forEach((v, i) => { if (v > 0 && y[i] > 0) { px.push(Math.log(v)); py.push(Math.log(y[i])); } }); const g = px.length > 1 ? lineGuess(px, py) : [0, 1]; return [Math.exp(g[0]), g[1] ? 1 / g[1] : 1]; } },
    { id: 'power', cat: 'Power', name: 'Power y = a·x^b', formula: 'a*x^b', params: ['a', 'b'],
      guess: (x, y) => { const px = [], py = []; x.forEach((v, i) => { if (v > 0 && y[i] > 0) { px.push(Math.log(v)); py.push(Math.log(y[i])); } }); const g = px.length > 1 ? lineGuess(px, py) : [0, 1]; return [Math.exp(g[0]), g[1]]; } },
    { id: 'log', cat: 'Power', name: 'Logarithm y = a + b·ln(x)', formula: 'a + b*ln(x)', params: ['a', 'b'],
      guess: (x, y) => { const px = [], py = []; x.forEach((v, i) => { if (v > 0) { px.push(Math.log(v)); py.push(y[i]); } }); return px.length > 1 ? lineGuess(px, py) : [0, 1]; } },
    { id: 'arrhenius', cat: 'Physics and chemistry', name: 'Arrhenius k = A·exp(−Ea/RT)', formula: 'A*exp(-Ea/(' + R_GAS + '*x))', params: ['A', 'Ea'], note: 'x is the temperature in K, Ea in J/mol',
      guess: (x, y) => { const px = [], py = []; x.forEach((v, i) => { if (v > 0 && y[i] > 0) { px.push(1 / v); py.push(Math.log(y[i])); } }); const g = px.length > 1 ? lineGuess(px, py) : [0, -1000]; return [Math.exp(g[0]), -g[1] * R_GAS]; } },
    { id: 'sine', cat: 'Periodic', name: 'Sine', formula: 'y0 + A*sin(2*pi*(x - xc)/T)', params: ['y0', 'A', 'xc', 'T'],
      guess: (x, y) => { const g = periodGuess(x, y); return [g.y0, g.A, g.xc, g.T]; } },
    { id: 'damped', cat: 'Periodic', name: 'Damped sine', formula: 'y0 + A*exp(-x/t1)*sin(2*pi*(x - xc)/T)', params: ['y0', 'A', 't1', 'xc', 'T'],
      guess: (x, y) => { const g = periodGuess(x, y), span = Math.max(...x) - Math.min(...x) || 1; return [g.y0, g.A * 1.5, span / 2, g.xc, g.T]; } }
  ];
  const modelById = id => MODELS.find(m => m.id === id) || null;

  // ---------------------------------------------------------------- nonlinear least squares
  /** A model function f(x, p) from a formula and parameter names. */
  function compileModel(formula, params) {
    const fn = BP.formula.makeFunction(formula, ['x'].concat(params)), vals = {};
    return (x, p) => { vals.x = x; for (let j = 0; j < params.length; j++) vals[params[j]] = p[j]; const v = fn(vals); return typeof v === 'number' ? v : NaN; };
  }
  /** A user-defined model from a formula: its parameters are the names other than x, functions and constants. */
  function userModel(formula, name) {
    const params = BP.formula.freeNames(formula, ['x']);
    if (!params.length) throw new Error('The formula has no parameters to fit (names other than x).');
    compileModel(formula, params);
    return { id: 'user', cat: 'User', name: name || 'User formula', formula, params, guess: () => params.map(() => 1) };
  }
  /** Levenberg–Marquardt fit of model (a library model, or {formula, params}) to x, y.
   *  opts: { p0 (array or {name: value}), w (weights), fixed: {name: true}, bounds: {name: [lo, hi]}, range,
   *  maxIter (500), tol (1e-10), absoluteSigma (false: errors scaled by √reduced χ², as Origin and SciPy do) }. */
  function nonlinear(model, x, y, opts) {
    opts = opts || {};
    if (typeof model === 'string') model = modelById(model) || userModel(model);
    const d = clean(x, y, opts.w, opts.range), n = d.x.length, names = model.params, m = names.length;
    const f = compileModel(model.formula, names);
    let p;
    if (Array.isArray(opts.p0)) p = opts.p0.slice();
    else { let g; try { g = model.guess ? model.guess(d.x, d.y) : null; } catch (e) { g = null; } p = names.map((nm, j) => (opts.p0 && isFinite(opts.p0[nm]) ? +opts.p0[nm] : g && isFinite(g[j]) ? g[j] : 1)); }
    const fixed = names.map(nm => !!(opts.fixed && opts.fixed[nm]));
    const bounds = names.map(nm => { const b = (opts.bounds && opts.bounds[nm]) || (model.bounds && model.bounds[nm]); return b ? [isFinite(b[0]) ? +b[0] : -Infinity, isFinite(b[1]) ? +b[1] : Infinity] : [-Infinity, Infinity]; });
    const clampP = q => q.map((v, j) => Math.min(bounds[j][1], Math.max(bounds[j][0], v)));
    p = clampP(p);
    const free = names.map((_, j) => j).filter(j => !fixed[j]), k = free.length;
    if (n <= k) throw new Error('The fit needs more points (' + n + ') than free parameters (' + k + ').');
    const W = d.w || null, sw = i => (W ? W[i] : 1);
    const chi = q => { let s = 0; for (let i = 0; i < n; i++) { const e = d.y[i] - f(d.x[i], q); if (!isFinite(e)) return Infinity; s += sw(i) * e * e; } return s; };
    const jac = q => {
      const J = Array.from({ length: n }, () => new Array(k)), q2 = q.slice();
      free.forEach((j, c) => {
        const h = 6e-6 * Math.max(Math.abs(q[j]), 1e-3);
        q2[j] = q[j] + h; const fp = d.x.map(v => f(v, q2));
        q2[j] = q[j] - h; const fm = d.x.map(v => f(v, q2));
        q2[j] = q[j];
        for (let i = 0; i < n; i++) J[i][c] = (fp[i] - fm[i]) / (2 * h);
      });
      return J;
    };
    let chi2 = chi(p);
    if (!isFinite(chi2)) throw new Error('The model cannot be evaluated at the starting values: give other initial values.');
    let lambda = 1e-3, it = 0, converged = false, message = '';
    const maxIter = opts.maxIter || 500, tol = opts.tol || 1e-10;
    for (; it < maxIter; it++) {
      const J = jac(p), A = Array.from({ length: k }, () => new Array(k).fill(0)), g = new Array(k).fill(0);
      for (let i = 0; i < n; i++) {
        const wi = sw(i), e = d.y[i] - f(d.x[i], p), Ji = J[i];
        for (let a = 0; a < k; a++) { g[a] += wi * Ji[a] * e; for (let b = a; b < k; b++) A[a][b] += wi * Ji[a] * Ji[b]; }
      }
      for (let a = 0; a < k; a++) for (let b = 0; b < a; b++) A[a][b] = A[b][a];
      let improved = false, small = false;
      while (lambda < 1e16) {
        const M = A.map((row, a) => row.map((v, b) => (a === b ? v + lambda * Math.max(v, 1e-12) : v)));
        const delta = solve(M, g);
        if (!delta) { lambda *= 10; continue; }
        const q = p.slice();
        free.forEach((j, c) => { q[j] = p[j] + delta[c]; });
        const qc = clampP(q), c2 = chi(qc);
        if (c2 <= chi2) {
          small = free.every((j, c) => Math.abs(qc[j] - p[j]) <= 1e-12 + 1e-9 * Math.abs(p[j])) || (chi2 - c2) <= tol * Math.max(chi2, 1e-300);
          p = qc; chi2 = c2; lambda = Math.max(lambda / 10, 1e-15); improved = true;
          break;
        }
        lambda *= 10;
      }
      if (!improved) { converged = true; message = 'Converged: no further improvement possible (λ = ' + lambda.toExponential(1) + ').'; break; }
      if (small) { converged = true; message = 'Converged: the change in χ² is below the tolerance.'; it++; break; }
    }
    if (!converged) message = 'Stopped after the maximum number of iterations (' + maxIter + '); the fit may not have converged.';
    const r = { kind: 'nonlinear', name: model.name, modelId: model.id, formula: model.formula, params: names.slice(), p, fixed, bounds, x: d.x, y: d.y, w: W, iterations: it, converged, message, note: model.note || '' };
    r.fitted = d.x.map(v => f(v, p));
    finish(r, k, true);
    // covariance from the Jacobian at the solution
    const J = jac(p), A = Array.from({ length: k }, () => new Array(k).fill(0));
    for (let i = 0; i < n; i++) for (let a = 0; a < k; a++) for (let b = 0; b < k; b++) A[a][b] += sw(i) * J[i][a] * J[i][b];
    const Ai = inverse(A);
    let cov = null;
    if (Ai) { cov = names.map(() => new Array(m).fill(0)); free.forEach((ja, a) => free.forEach((jb, b) => { cov[ja][jb] = Ai[a][b]; })); }
    else r.message += ' The parameters are not independent (singular matrix): standard errors are not available.';
    paramStats(r, cov, opts.absoluteSigma && W ? 1 : r.s2);
    // parameters at a bound
    const atBound = names.filter((nm, j) => !fixed[j] && (p[j] === bounds[j][0] || p[j] === bounds[j][1]));
    if (atBound.length) r.message += ' At a bound: ' + atBound.join(', ') + '.';
    r.f = v => f(v, p);
    return r;
  }

  // ---------------------------------------------------------------- after the fit
  /** Confidence and prediction bands (level 0.95) at xs, by the delta method: ŷ ± t·√(gᵀCg) and ± t·√(gᵀCg + s²). */
  function bands(r, xs, level) {
    const tq = r.df > 0 ? S().qt(1 - (1 - (level || 0.95)) / 2, r.df) : NaN, m = r.p.length;
    const f = r.kind === 'poly' || r.kind === 'linear' ? null : compileModel(r.formula, r.params);
    const out = { x: [], y: [], confLo: [], confHi: [], predLo: [], predHi: [] };
    for (const x0 of xs) {
      const y0 = r.f(x0), g = new Array(m).fill(0);
      if (r.kind === 'linear') { g[0] = 1; g[1] = x0; }
      else if (r.kind === 'poly') for (let j = 0; j < m; j++) g[j] = Math.pow(x0, j);
      else { const q = r.p.slice(); for (let j = 0; j < m; j++) { if (r.fixed[j]) continue; const h = 6e-6 * Math.max(Math.abs(r.p[j]), 1e-3); q[j] = r.p[j] + h; const a = f(x0, q); q[j] = r.p[j] - h; const b = f(x0, q); q[j] = r.p[j]; g[j] = (a - b) / (2 * h); } }
      let v = 0;
      if (r.cov) for (let a = 0; a < m; a++) for (let b = 0; b < m; b++) v += g[a] * r.cov[a][b] * g[b];
      const c = tq * Math.sqrt(Math.max(0, v)), pr = tq * Math.sqrt(Math.max(0, v) + r.s2);
      out.x.push(x0); out.y.push(y0); out.confLo.push(y0 - c); out.confHi.push(y0 + c); out.predLo.push(y0 - pr); out.predHi.push(y0 + pr);
    }
    return out;
  }
  /** The X values where the fitted curve equals y0 (inside [lo, hi], by default the data range). */
  function findX(r, y0, lo, hi) {
    const a = lo !== undefined ? lo : Math.min(...r.x), b = hi !== undefined ? hi : Math.max(...r.x), N = 4000, roots = [];
    let xp = a, fp = r.f(a) - y0;
    if (fp === 0) roots.push(a);
    for (let k = 1; k <= N; k++) {
      const xc = a + (b - a) * k / N, fc = r.f(xc) - y0;
      if (isFinite(fp) && isFinite(fc) && fp * fc < 0) {
        let l = xp, h = xc, fl = fp;
        for (let it = 0; it < 100; it++) { const mid = (l + h) / 2, fm = r.f(mid) - y0; if (fl * fm <= 0) h = mid; else { l = mid; fl = fm; } if (h - l < 1e-14 * Math.max(1, Math.abs(mid))) break; }
        roots.push((l + h) / 2);
      } else if (fc === 0) roots.push(xc);
      xp = xc; fp = fc;
    }
    return roots;
  }
  /** The formula with the fitted values put in, for plotting the curve as a function. */
  function formulaWithValues(r) {
    if (r.kind === 'mlr') return '';
    let s = r.formula;
    r.params.forEach((nm, j) => { s = s.replace(new RegExp('\\b' + nm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'g'), '(' + r.p[j].toPrecision(15) + ')'); });
    return s;
  }
  /** Rows for reports: parameters and statistics. */
  function paramTable(r) { return r.params.map((nm, j) => ({ name: nm, value: r.p[j], se: r.se[j], t: r.t[j], p: r.pval[j], lo: r.ci[j][0], hi: r.ci[j][1], fixed: !!r.fixed[j] })); }
  function statsTable(r) {
    const rows = [['Number of points', r.n], ['Degrees of freedom', r.df], ['Residual sum of squares', r.rss], ['Reduced χ²', r.s2], ['Root mean square error', r.rmse], ['R²', r.r2], ['Adjusted R²', r.adjR2]];
    if (r.pearson !== undefined) rows.push(['Pearson r', r.pearson]);
    if (r.F !== undefined) rows.push(['F', r.F], ['Prob > F', r.pF]);
    rows.push(['AICc', r.aic], ['BIC', r.bic]);
    if (r.kind === 'nonlinear') rows.push(['Iterations', r.iterations], ['Converged', r.converged ? 'yes' : 'no']);
    return rows;
  }
  /** Compare two fits of the same data: F test for nested models and the AICc difference. */
  function compare(r1, r2) {
    const [a, b] = r1.df >= r2.df ? [r1, r2] : [r2, r1];   // a: fewer parameters
    const out = { simpler: a.name, complex: b.name, dAIC: a.aic - b.aic };
    if (a.df > b.df && b.rss > 0) { out.F = ((a.rss - b.rss) / (a.df - b.df)) / (b.rss / b.df); out.p = 1 - S().pf(out.F, a.df - b.df, b.df); }
    out.akaikeWeight = 1 / (1 + Math.exp(-out.dAIC / 2));   // probability that the more complex model is better
    return out;
  }

  // ---------------------------------------------------------------- several peaks at once
  const PEAK_SHAPES = { gauss: 'Gaussian', lorentz: 'Lorentzian', pvoigt: 'pseudo-Voigt' };
  /** A model of n peaks of one shape on a baseline ('none', 'constant' or 'linear'). */
  function peakModel(shape, n, baseline) {
    const params = [], terms = [];
    if (baseline === 'linear') { params.push('b0', 'b1'); terms.push('b0 + b1*x'); }
    else if (baseline !== 'none') { params.push('y0'); terms.push('y0'); }
    for (let k = 1; k <= n; k++) {
      if (shape === 'gauss') { params.push('A' + k, 'xc' + k, 'w' + k); terms.push('A' + k + '*exp(-(x - xc' + k + ')^2/(2*w' + k + '^2))'); }
      else if (shape === 'lorentz') { params.push('A' + k, 'xc' + k, 'g' + k); terms.push('A' + k + '/(1 + ((x - xc' + k + ')/g' + k + ')^2)'); }
      else { params.push('A' + k, 'xc' + k, 'g' + k, 'm' + k); terms.push('A' + k + '*(m' + k + '/(1 + ((x - xc' + k + ')/g' + k + ')^2) + (1 - m' + k + ')*exp(-ln(2)*((x - xc' + k + ')/g' + k + ')^2))'); }
    }
    return { id: 'peaks', cat: 'Peak', name: n + ' ' + PEAK_SHAPES[shape] + (n > 1 ? ' peaks' : ' peak') + (baseline === 'linear' ? ' on a line' : ''), formula: terms.join(' + '), params };
  }
  /** Fit peaks found by BP.signal.findPeaks (or given as [{x, height, width}]) together. Returns the fit result with
   *  r.peaks = [{ center, height, fwhm, area, seCenter, seHeight, formula (this peak alone) }]. */
  function fitPeaks(x, y, peaks, opts) {
    opts = opts || {};
    const shape = opts.shape || 'gauss', baseline = opts.baseline || 'constant', n = peaks.length;
    if (!n) throw new Error('No peaks to fit.');
    const m = peakModel(shape, n, baseline), p0 = {}, bounds = {};
    const d = clean(x, y), lo = Math.min(...d.x), hi = Math.max(...d.x), span = hi - lo || 1;
    const sx = sorted(d.x, d.y), base0 = Math.min(edge(sx.y, 0.05, false), edge(sx.y, 0.05, true));
    if (baseline === 'linear') { const a = edge(sx.y, 0.05, false), b = edge(sx.y, 0.05, true); p0.b1 = (b - a) / span; p0.b0 = a - p0.b1 * sx.x[0]; }
    else if (baseline !== 'none') p0.y0 = base0;
    peaks.forEach((pk, i) => {
      const k = i + 1, w = Math.max(pk.width || span / 20, span / 1000), hgt = pk.height !== undefined ? pk.height : pk.y - (baseline === 'none' ? 0 : base0);
      p0['A' + k] = hgt; p0['xc' + k] = pk.x;
      bounds['xc' + k] = [lo, hi];
      if (shape === 'gauss') { p0['w' + k] = w / 2.3548; bounds['w' + k] = [span / 1e5, span]; }
      else { p0['g' + k] = w / 2; bounds['g' + k] = [span / 1e5, span]; }
      if (shape === 'pvoigt') { p0['m' + k] = 0.5; bounds['m' + k] = [0, 1]; }
    });
    const r = nonlinear(m, x, y, { p0, bounds, w: opts.w, maxIter: opts.maxIter || 800 });
    const P = nm => r.p[r.params.indexOf(nm)], SE = nm => r.se[r.params.indexOf(nm)];
    r.peaks = peaks.map((_, i) => {
      const k = i + 1, A = P('A' + k), xc = P('xc' + k);
      let fwhm, area, f;
      if (shape === 'gauss') { const w = Math.abs(P('w' + k)); fwhm = 2.3548200450309493 * w; area = A * w * Math.sqrt(2 * Math.PI); f = '(' + A + ')*exp(-(x - (' + xc + '))^2/(2*(' + w + ')^2))'; }
      else if (shape === 'lorentz') { const g = Math.abs(P('g' + k)); fwhm = 2 * g; area = A * Math.PI * g; f = '(' + A + ')/(1 + ((x - (' + xc + '))/(' + g + '))^2)'; }
      else { const g = Math.abs(P('g' + k)), mm = P('m' + k); fwhm = 2 * g; area = A * (mm * Math.PI * g + (1 - mm) * g * Math.sqrt(Math.PI / Math.LN2)); f = '(' + A + ')*((' + mm + ')/(1 + ((x - (' + xc + '))/(' + g + '))^2) + (1 - (' + mm + '))*exp(-ln(2)*((x - (' + xc + '))/(' + g + '))^2))'; }
      return { center: xc, height: A, fwhm, area, seCenter: SE('xc' + k), seHeight: SE('A' + k), formula: f };
    });
    r.baselineFormula = baseline === 'linear' ? '(' + P('b0') + ') + (' + P('b1') + ')*x' : baseline === 'none' ? '0' : '(' + P('y0') + ')';
    return r;
  }

  BP.fit = { solve, inverse, clean, PEAK_SHAPES, peakModel, fitPeaks, weightsFrom, linear, polynomial, multiple, MODELS, modelById, userModel, compileModel, nonlinear, bands, findX, formulaWithValues, paramTable, statsTable, compare };
})(typeof window !== 'undefined' ? (window.BP = window.BP || {}) : (globalThis.BP = globalThis.BP || {}));
