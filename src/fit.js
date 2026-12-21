/* BlueMolPlot — curve fitting (BP.fit): linear regression (with intercept or through the origin), polynomials,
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
  /** A number from a cell: numbers and numeric text; null, true, '' and other values are missing (NaN), not 0 or 1. */
  const num = v => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? +v : NaN);
  /** Smallest and largest finite value, without spreading the array into Math.min (which fails on large arrays). */
  function ext(a) { let lo = Infinity, hi = -Infinity; for (const v of a) if (v === v && v !== Infinity && v !== -Infinity) { if (v < lo) lo = v; if (v > hi) hi = v; } return [lo, hi]; }
  /** Pairs with finite x, y (and positive finite weights), optionally inside an x range. */
  function clean(x, y, w, range) {
    const X = [], Y = [], W = [];
    const n = Math.min(x.length, y.length);
    for (let i = 0; i < n; i++) {
      const xi = num(x[i]), yi = num(y[i]), wi = w ? num(w[i]) : 1;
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
    const { y, w, fitted } = r, n = y.length, df = n - k, absolute = !!(r.absoluteSigma && w);
    let rss = 0, sst = 0;
    const m = hasIntercept === false ? 0 : wmean(y, w);
    r.resid = new Array(n);
    for (let i = 0; i < n; i++) { const wi = w ? w[i] : 1, e = y[i] - fitted[i]; r.resid[i] = e; rss += wi * e * e; sst += wi * (y[i] - m) * (y[i] - m); }
    const s2 = df > 0 ? rss / df : NaN;
    Object.assign(r, { n, df, rss, s2, rmse: Math.sqrt(s2), sst, r2: sst > 0 ? 1 - rss / sst : NaN });
    r.adjR2 = df > 0 ? 1 - (1 - r.r2) * (hasIntercept === false ? n : n - 1) / df : NaN;
    // AICc and BIC from the Gaussian log-likelihood. Weights enter through ½·Σ ln w (each point's variance is σ²/w), so
    // the values do not change when every weight is multiplied by the same factor; with known errors (absolute σ) there
    // is no variance to estimate. The constant n·(1 + ln 2π) is left out, as Origin and Prism do, so unweighted values
    // are the usual n·ln(RSS/n) + 2K.
    let lw = 0;
    if (w) for (const v of w) lw += Math.log(v);
    const K = absolute ? k : k + 1, m2ll = absolute ? rss - n - lw : n * Math.log(rss / n) - lw;
    r.aic = m2ll + 2 * K + (n - K - 1 > 0 ? 2 * K * (K + 1) / (n - K - 1) : 0);   // AICc
    r.bic = m2ll + K * Math.log(n);
    const kr = hasIntercept === false ? k : k - 1;   // regression degrees of freedom
    // no F test when the fit is worse than the mean (possible with bounds): F would be negative
    if (kr > 0 && df > 0 && s2 > 0 && sst >= rss) { r.F = ((sst - rss) / kr) / s2; r.pF = 1 - S().pf(r.F, kr, df); }
    return r;
  }
  function paramStats(r, covUnscaled, scale) {
    const k = r.p.length, tq = r.df > 0 ? S().qt(0.975, r.df) : NaN;
    r.cov = covUnscaled ? covUnscaled.map(row => row.map(v => v * scale)) : null;
    r.se = r.p.map((_, j) => (r.fixed && r.fixed[j] ? 0 : r.cov ? Math.sqrt(Math.max(0, r.cov[j][j])) : NaN));
    r.t = r.p.map((v, j) => (r.se[j] > 0 ? v / r.se[j] : NaN));
    r.pval = r.t.map(t => (isFinite(t) && r.df > 0 ? Math.min(1, 2 * S().pt(-Math.abs(t), r.df)) : NaN));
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
    // fitted on x − mean(x), so that the line is evaluated without cancellation far from x = 0
    const xm = opts.through0 ? 0 : d.x.reduce((a, b) => a + b, 0) / n;
    const X = d.x.map(v => (opts.through0 ? [v] : [1, v - xm])), L = S().lstsq(X, d.y, d.w);
    if (L.rank < X[0].length) throw new Error(opts.through0 ? 'All x values are zero, so no line through the origin can be fitted.' : 'All x values are equal, so the slope of a line is undefined.');
    const b = opts.through0 ? L.beta[0] : L.beta[1], c0 = opts.through0 ? 0 : L.beta[0];
    const p = opts.through0 ? [0, b] : [c0 - b * xm, b], f = v => c0 + b * (v - xm);
    const r = { kind: 'linear', name: opts.through0 ? 'Linear (through the origin)' : 'Linear', formula: 'a + b*x', params: ['a', 'b'], p, fixed: [!!opts.through0, false], x: d.x, y: d.y, w: d.w,
      absoluteSigma: !!(opts.absoluteSigma && d.w), fitted: d.x.map(f), iterations: 0, converged: true, message: 'Exact solution (least squares).' };
    finish(r, opts.through0 ? 1 : 2, !opts.through0);
    const C = L.cov, scale = r.absoluteSigma ? 1 : r.s2;
    // covariance of (a, b) from that of (c0, b), with a = c0 − b·xm
    const cov = opts.through0 ? [[0, 0], [0, C[0][0]]] : [[C[0][0] - 2 * xm * C[0][1] + xm * xm * C[1][1], C[0][1] - xm * C[1][1]], [C[0][1] - xm * C[1][1], C[1][1]]];
    paramStats(r, cov, scale);
    if (!opts.through0) { r.pearson = (b >= 0 ? 1 : -1) * Math.sqrt(Math.max(0, r.r2)); r.zb = { xm, xs: 1, beta: [c0, b], cov: C.map(row => row.map(v => v * scale)) }; }
    r.f = f;
    return r;
  }
  /** Polynomial y = a0 + a1·x + … + ak·x^k, fitted on centred and scaled x for accuracy. */
  function polynomial(x, y, order, opts) {
    opts = opts || {};
    const o = Number(order);
    if (!Number.isInteger(o) || o < 1 || o > 12) throw new Error('The polynomial order must be a whole number from 1 to 12 (not ' + order + ').');
    order = o;
    const d = clean(x, y, opts.w, opts.range), n = d.x.length;
    if (n < order + 2) throw new Error('A polynomial of order ' + order + ' needs at least ' + (order + 2) + ' points.');
    const xm = d.x.reduce((a, b) => a + b, 0) / n, [xlo, xhi] = ext(d.x), xs = Math.max(xhi - xm, xm - xlo) || 1;
    const Z = d.x.map(v => { const z = (v - xm) / xs, row = [1]; for (let k = 1; k <= order; k++) row.push(row[k - 1] * z); return row; });
    const L = S().lstsq(Z, d.y, d.w);
    if (L.rank < order + 1) throw new Error('A polynomial of order ' + order + ' needs at least ' + (order + 1) + ' different x values.');
    // back to powers of x: c = T·d with (x − xm)^j / xs^j expanded
    const T = Array.from({ length: order + 1 }, () => new Array(order + 1).fill(0));
    const binom = (a, b) => { let r = 1; for (let i = 1; i <= b; i++) r = r * (a - b + i) / i; return r; };
    for (let j = 0; j <= order; j++) for (let k = 0; k <= j; k++) T[k][j] += binom(j, k) * Math.pow(-xm, j - k) / Math.pow(xs, j);
    const p = T.map(row => row.reduce((s, v, j) => s + v * L.beta[j], 0));
    const cov = T.map(ri => T.map(rj => { let s = 0; for (let a = 0; a <= order; a++) for (let b = 0; b <= order; b++) s += ri[a] * L.cov[a][b] * rj[b]; return s; }));
    const params = p.map((_, k) => 'a' + k);
    const formula = params.map((nm, k) => (k === 0 ? nm : k === 1 ? nm + '*x' : nm + '*x^' + k)).join(' + ');
    // evaluated in the centred and scaled variable: the powers of x itself cancel badly far from x = 0 (x near 1e5)
    const f = v => { const z = (v - xm) / xs; let s = 0; for (let k = order; k >= 0; k--) s = s * z + L.beta[k]; return s; };
    const r = { kind: 'poly', name: 'Polynomial, order ' + order, order, formula, params, p, fixed: p.map(() => false), x: d.x, y: d.y, w: d.w, absoluteSigma: !!(opts.absoluteSigma && d.w), fitted: d.x.map(f), iterations: 0, converged: true, message: 'Exact solution (least squares).' };
    finish(r, order + 1, true);
    const scale = r.absoluteSigma ? 1 : r.s2;
    paramStats(r, cov, scale);
    r.zb = { xm, xs, beta: L.beta.slice(), cov: L.cov.map(row => row.map(v => v * scale)) };
    r.f = f;
    return r;
  }
  /** Multiple linear regression y = b0 + b1·x1 + … with an ANOVA table. Xcols: arrays; names: their names. */
  function multiple(Xcols, y, opts) {
    opts = opts || {};
    const names = opts.names || Xcols.map((_, k) => 'x' + (k + 1)), rows = [], Y = [], W = [];
    for (let i = 0; i < y.length; i++) {
      const row = Xcols.map(c => num(c[i])), wi = opts.w ? num(opts.w[i]) : 1, yi = num(y[i]);
      if (!isFinite(yi) || row.some(v => !isFinite(v)) || !(wi > 0 && wi < Infinity)) continue;
      rows.push(opts.through0 ? row : [1].concat(row)); Y.push(yi); W.push(wi);
    }
    const k = Xcols.length + (opts.through0 ? 0 : 1);
    if (rows.length < k + 1) throw new Error('Multiple regression needs more points than parameters (' + (k + 1) + ' at least).');
    const L = S().lstsq(rows, Y, opts.w ? W : null);
    if (L.rank < k) throw new Error('The independent variables are linearly dependent (collinear): remove one of them.');
    const params = (opts.through0 ? [] : ['Intercept']).concat(names);
    const r = { kind: 'mlr', name: 'Multiple linear regression', formula: params.map((nm, j) => (nm === 'Intercept' ? 'b0' : 'b' + (opts.through0 ? j + 1 : j) + '*' + nm)).join(' + '), params, p: L.beta, fixed: L.beta.map(() => false),
      x: rows.map(r0 => r0[opts.through0 ? 0 : 1]), y: Y, w: opts.w ? W : null, absoluteSigma: !!(opts.absoluteSigma && opts.w), fitted: L.fitted, iterations: 0, converged: true, message: 'Exact solution (least squares).' };
    finish(r, k, !opts.through0);
    paramStats(r, L.cov, r.absoluteSigma ? 1 : r.s2);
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
    // smoothed over 5 points when there are enough of them (on a handful of points smoothing flattens the peak)
    const d = sorted(x, y), n = d.x.length, hw = n >= 15 ? 2 : 0, sm = d.y.map((_, i) => { let s = 0, c = 0; for (let k = Math.max(0, i - hw); k <= Math.min(n - 1, i + hw); k++) { s += d.y[k]; c++; } return s / c; });
    const e0 = edge(sm, 0.1, false), e1 = edge(sm, 0.1, true), [mn, mx] = ext(sm);
    // a dip (negative peak) when the data reach further below the baseline than above it
    const sg = sign || (Math.max(e0, e1) - mn > mx - Math.min(e0, e1) ? -1 : 1), base = sg > 0 ? Math.min(e0, e1) : Math.max(e0, e1);
    let im = 0;
    for (let i = 1; i < n; i++) if (sg * sm[i] > sg * sm[im]) im = i;
    const A = sm[im] - base, half = base + A / 2;
    let l = im, r = im;
    while (l > 0 && sg * (sm[l] - half) > 0) l--;
    while (r < n - 1 && sg * (sm[r] - half) > 0) r++;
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
    const [lo, hi] = ext(d.y);
    return { y0: m, A: (hi - lo) / 2, T, xc: ups.length ? ups[0] : d.x[0] };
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
      guess: (x, y) => { const g = sigmoidGuess(x, y); return [g.A1, g.A2, g.x0 > 0 ? g.x0 : ext(x)[1] / 2, 1]; } },
    { id: 'doseresp', cat: 'Sigmoidal', name: 'Dose–response (log dose)', formula: 'A1 + (A2 - A1)/(1 + 10^((LOGx0 - x)*p))', params: ['A1', 'A2', 'LOGx0', 'p'], note: 'x is log10 of the dose; IC50/EC50 = 10^LOGx0',
      guess: (x, y) => { const g = sigmoidGuess(x, y); return [g.A1, g.A2, g.x0, 1]; } },
    { id: 'gompertz', cat: 'Sigmoidal', name: 'Gompertz growth', formula: 'a*exp(-exp(-k*(x - xc)))', params: ['a', 'k', 'xc'],
      guess: (x, y) => { const g = sigmoidGuess(x, y); return [g.A2, 4 / g.span, g.x0]; } },
    { id: 'hill', cat: 'Rational', name: 'Hill', formula: 'Vmax*x^h/(k^h + x^h)', params: ['Vmax', 'k', 'h'],
      guess: (x, y) => { const g = sigmoidGuess(x, y); return [ext(y)[1], g.x0 > 0 ? g.x0 : ext(x)[1] / 2, 1]; } },
    { id: 'mm', cat: 'Rational', name: 'Michaelis–Menten', formula: 'Vmax*x/(Km + x)', params: ['Vmax', 'Km'],
      guess: (x, y) => { const v = ext(y)[1] * 1.2, d = sorted(x, y); let km = d.x[Math.floor(d.x.length / 2)]; for (let i = 0; i < d.x.length; i++) if (d.y[i] >= v / 2) { km = d.x[i]; break; } return [v, Math.max(km, 1e-12)]; } },
    { id: 'langmuir', cat: 'Rational', name: 'Langmuir isotherm', formula: 'qm*K*x/(1 + K*x)', params: ['qm', 'K'],
      guess: (x, y) => { const v = ext(y)[1] * 1.2, d = sorted(x, y); let xh = d.x[Math.floor(d.x.length / 2)]; for (let i = 0; i < d.x.length; i++) if (d.y[i] >= v / 2) { xh = d.x[i]; break; } return [v, 1 / Math.max(xh, 1e-12)]; } },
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
      guess: (x, y) => { const g = periodGuess(x, y), [xlo, xhi] = ext(x), span = xhi - xlo || 1; return [g.y0, g.A * 1.5, span / 2, g.xc, g.T]; } }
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
    const d = clean(x, y, opts.w, opts.range), n = d.x.length, names = model.params;
    const f = compileModel(model.formula, names);
    let p;
    if (Array.isArray(opts.p0)) p = opts.p0.slice();
    else { let g; try { g = model.guess ? model.guess(d.x, d.y) : null; } catch (e) { g = null; } p = names.map((nm, j) => (opts.p0 && isFinite(opts.p0[nm]) ? +opts.p0[nm] : g && isFinite(g[j]) ? g[j] : 1)); }
    const fixed = names.map(nm => !!(opts.fixed && opts.fixed[nm]));
    const bounds = boundsOf(names, opts.bounds, model.bounds);
    const L = levenberg(q => d.x.map(v => f(v, q)), d.y, d.w || null, p, fixed, bounds, names, opts);
    const r = { kind: 'nonlinear', name: model.name, modelId: model.id, formula: model.formula, params: names.slice(), p: L.p, fixed, bounds, x: d.x, y: d.y, w: d.w || null, absoluteSigma: !!(opts.absoluteSigma && d.w), iterations: L.iterations, converged: L.converged, message: L.message, note: model.note || '' };
    r.fitted = L.pred(L.p);
    finish(r, L.k, true);
    covariance(r, L);
    r.f = v => f(v, r.p);
    void n;
    return r;
  }
  /** Parameter bounds [lo, hi] from {name: [lo, hi]} (the model's own, then the caller's). */
  function boundsOf(names, given, own) {
    const bounds = names.map(nm => { const b = (given && given[nm]) || (own && own[nm]); return b ? [b[0] !== null && b[0] !== '' && isFinite(b[0]) ? +b[0] : -Infinity, b[1] !== null && b[1] !== '' && isFinite(b[1]) ? +b[1] : Infinity] : [-Infinity, Infinity]; });
    return bounds;
  }
  /** Levenberg–Marquardt least squares of predictions pred(p) (one value per point) against y, with weights W (or null),
   *  some parameters fixed and others bounded. Answers { p, chi2, iterations, converged, message, k (free parameters),
   *  free, jac, pred }. Shared by curve, global and surface fits. */
  function levenberg(pred, y, W, p, fixed, bounds, names, opts) {
    opts = opts || {};
    const n = y.length;
    bounds.forEach((b, j) => { if (!fixed[j] && b[0] > b[1]) throw new Error('The lower bound of ' + names[j] + ' (' + b[0] + ') is above its upper bound (' + b[1] + ').'); });
    // a fixed parameter keeps the value it was given: bounds are for the parameters that are fitted
    const clampP = q => q.map((v, j) => (fixed[j] ? v : Math.min(bounds[j][1], Math.max(bounds[j][0], v))));
    p = clampP(p);
    const hasBounds = bounds.some((b, j) => !fixed[j] && (b[0] > -Infinity || b[1] < Infinity));
    const free = names.map((_, j) => j).filter(j => !fixed[j]), k = free.length;
    if (n <= k) throw new Error('The fit needs more points (' + n + ') than free parameters (' + k + ').');
    const sw = i => (W ? W[i] : 1);
    const chi = q => { const v = pred(q); let s = 0; for (let i = 0; i < n; i++) { const e = y[i] - v[i]; if (!isFinite(e)) return Infinity; s += sw(i) * e * e; } return s; };
    const jac = q => {
      const J = Array.from({ length: n }, () => new Array(k)), q2 = q.slice();
      free.forEach((j, c) => {
        // central differences, one-sided at a bound (the model may not be defined beyond it)
        const h = 6e-6 * Math.max(Math.abs(q[j]), 1e-3);
        let up = q[j] + h <= bounds[j][1], dn = q[j] - h >= bounds[j][0];
        if (!up && !dn) up = dn = true;
        q2[j] = up ? q[j] + h : q[j]; const fp = pred(q2);
        q2[j] = dn ? q[j] - h : q[j]; const fm = pred(q2);
        q2[j] = q[j];
        const span = (up ? h : 0) + (dn ? h : 0);
        for (let i = 0; i < n; i++) J[i][c] = (fp[i] - fm[i]) / span;
      });
      return J;
    };
    let chi2 = chi(p);
    if (!isFinite(chi2)) throw new Error('The model cannot be evaluated at the starting values: give other initial values.');
    let lambda = 1e-3, it = 0, converged = false, message = '', lastSet = null, wasSmall = false;
    const maxIter = opts.maxIter || 500, tol = opts.tol || 1e-10;
    for (; it < maxIter; it++) {
      const J = jac(p), A = Array.from({ length: k }, () => new Array(k).fill(0)), g = new Array(k).fill(0), cur = pred(p);
      for (let i = 0; i < n; i++) {
        const wi = sw(i), e = y[i] - cur[i], Ji = J[i];
        for (let a = 0; a < k; a++) { g[a] += wi * Ji[a] * e; for (let b = a; b < k; b++) A[a][b] += wi * Ji[a] * Ji[b]; }
      }
      for (let a = 0; a < k; a++) for (let b = 0; b < a; b++) A[a][b] = A[b][a];
      // a parameter at a bound whose downhill direction points out of the bounds is held there for this step, so that the
      // others can still move (clamping the full step instead can stall far from the optimum)
      const use = [];
      free.forEach((j, c) => { if (!((p[j] <= bounds[j][0] && g[c] < 0) || (p[j] >= bounds[j][1] && g[c] > 0))) use.push(c); });
      const set = use.join(',');
      if (wasSmall && set === lastSet) { converged = true; message = 'Converged: the change in χ² is below the tolerance.'; break; }
      lastSet = set; wasSmall = false;
      if (!use.length) { converged = true; message = 'Converged: every fitted parameter is at a bound.'; break; }
      const Au = use.map(a => use.map(b => A[a][b])), gu = use.map(a => g[a]);
      let improved = false, small = false;
      while (lambda < 1e16) {
        const M = Au.map((row, a) => row.map((v, b) => (a === b ? v + lambda * Math.max(v, 1e-12) : v)));
        const delta = solve(M, gu);
        if (!delta) { lambda *= 10; continue; }
        const q = p.slice();
        use.forEach((c, u) => { q[free[c]] = p[free[c]] + delta[u]; });
        const qc = clampP(q), c2 = chi(qc);
        if (c2 <= chi2) {
          small = free.every(j => Math.abs(qc[j] - p[j]) <= 1e-12 + 1e-9 * Math.abs(p[j])) || (chi2 - c2) <= tol * Math.max(chi2, 1e-300);
          p = qc; chi2 = c2; lambda = Math.max(lambda / 10, 1e-15); improved = true;
          break;
        }
        lambda *= 10;
      }
      if (!improved) { converged = true; message = 'Converged: no further improvement possible (λ = ' + lambda.toExponential(1) + ').'; break; }
      // with bounds, convergence is accepted once the set of parameters held at a bound has also settled
      if (small) { if (!hasBounds) { converged = true; message = 'Converged: the change in χ² is below the tolerance.'; it++; break; } wasSmall = true; }
    }
    if (!converged) message = 'Stopped after the maximum number of iterations (' + maxIter + '); the fit may not have converged.';
    return { p, chi2, iterations: it, converged, message, k, free, jac, pred, W, names, fixed, bounds };
  }
  /** Covariance of the parameters from the Jacobian at the solution, their statistics, and a note on bounds. */
  function covariance(r, L) {
    const { free, k, names, fixed, bounds } = L, m = names.length, n = r.y.length, J = L.jac(r.p), sw = i => (L.W ? L.W[i] : 1);
    const A = Array.from({ length: k }, () => new Array(k).fill(0));
    for (let i = 0; i < n; i++) for (let a = 0; a < k; a++) for (let b = 0; b < k; b++) A[a][b] += sw(i) * J[i][a] * J[i][b];
    const Ai = inverse(A);
    let cov = null;
    if (Ai) { cov = names.map(() => new Array(m).fill(0)); free.forEach((ja, a) => free.forEach((jb, b) => { cov[ja][jb] = Ai[a][b]; })); }
    else r.message += ' The parameters are not independent (singular matrix): standard errors are not available.';
    paramStats(r, cov, r.absoluteSigma ? 1 : r.s2);
    const atBound = names.filter((nm, j) => !fixed[j] && (r.p[j] === bounds[j][0] || r.p[j] === bounds[j][1]));
    if (atBound.length) r.message += ' At a bound: ' + atBound.join(', ') + '.';
  }

  // ---------------------------------------------------------------- after the fit
  /** Confidence and prediction bands (level 0.95) at xs, by the delta method: ŷ ± t·√(gᵀCg) and ± t·√(gᵀCg + s²). */
  function bands(r, xs, level) {
    if (r.kind === 'mlr') throw new Error('Confidence and prediction bands are for a fit of y against one x; a multiple regression has several.');
    const tq = r.df > 0 ? S().qt(1 - (1 - (level || 0.95)) / 2, r.df) : NaN, m = r.p.length;
    const f = r.kind === 'poly' || r.kind === 'linear' ? null : compileModel(r.formula, r.params);
    // the variance of a new observation: s² (1 with known errors) over its weight; for a weighted fit, the average of the
    // data's 1/w, as the weight of a point that has not been measured is not known
    const winv = r.w ? r.w.reduce((s, v) => s + 1 / v, 0) / r.w.length : 1, newVar = (r.absoluteSigma ? 1 : r.s2) * winv;
    const out = { x: [], y: [], confLo: [], confHi: [], predLo: [], predHi: [] };
    for (const x0 of xs) {
      const y0 = r.f(x0);
      let v = 0;
      if (r.zb) {   // lines and polynomials: in their centred basis, without the cancellation of powers of x
        const z = (x0 - r.zb.xm) / r.zb.xs, g = [1];
        for (let j = 1; j < r.zb.beta.length; j++) g.push(g[j - 1] * z);
        for (let a = 0; a < g.length; a++) for (let b = 0; b < g.length; b++) v += g[a] * r.zb.cov[a][b] * g[b];
      } else {
        const g = new Array(m).fill(0);
        if (r.kind === 'linear') { g[0] = 1; g[1] = x0; }
        else if (r.kind === 'poly') for (let j = 0; j < m; j++) g[j] = Math.pow(x0, j);
        else { const q = r.p.slice(); for (let j = 0; j < m; j++) { if (r.fixed[j]) continue; const h = 6e-6 * Math.max(Math.abs(r.p[j]), 1e-3); q[j] = r.p[j] + h; const a = f(x0, q); q[j] = r.p[j] - h; const b = f(x0, q); q[j] = r.p[j]; g[j] = (a - b) / (2 * h); } }
        if (r.cov) for (let a = 0; a < m; a++) for (let b = 0; b < m; b++) v += g[a] * r.cov[a][b] * g[b];
      }
      const c = tq * Math.sqrt(Math.max(0, v)), pr = tq * Math.sqrt(Math.max(0, v) + newVar);
      out.x.push(x0); out.y.push(y0); out.confLo.push(y0 - c); out.confHi.push(y0 + c); out.predLo.push(y0 - pr); out.predHi.push(y0 + pr);
    }
    return out;
  }
  /** The X values where the fitted curve equals y0 (inside [lo, hi], by default the data range). */
  function findX(r, y0, lo, hi) {
    const [xlo, xhi] = ext(r.x), a = lo !== undefined ? lo : xlo, b = hi !== undefined ? hi : xhi, N = 4000, roots = [];
    let xp = a, fp = r.f(a) - y0, zeros = fp === 0 ? 1 : 0;
    if (fp === 0) roots.push(a);
    for (let k = 1; k <= N; k++) {
      const xc = a + (b - a) * k / N, fc = r.f(xc) - y0;
      if (isFinite(fp) && isFinite(fc) && fp * fc < 0) {
        let l = xp, h = xc, fl = fp;
        for (let it = 0; it < 100; it++) { const mid = (l + h) / 2, fm = r.f(mid) - y0; if (fl * fm <= 0) h = mid; else { l = mid; fl = fm; } if (h - l < 1e-14 * Math.max(1, Math.abs(mid))) break; }
        roots.push((l + h) / 2);
      } else if (fc === 0) { zeros++; if (fp !== 0) roots.push(xc); }   // a stretch where the curve equals y0: its start only
      xp = xc; fp = fc;
    }
    if (zeros === N + 1) throw new Error('The fitted curve equals ' + y0 + ' everywhere in the range, so no single X belongs to it.');
    return roots;
  }
  /** The formula with the fitted values put in, for plotting the curve as a function. */
  function formulaWithValues(r) {
    if (r.kind === 'mlr' || r.kind === 'global') return '';   // a global fit has one formula per set (r.sets[i].formula)
    if (r.kind === 'surface') return r.formulaValues;
    if (r.zb) {   // the centred form, which evaluates without cancellation far from x = 0
      const z = r.zb.xs === 1 ? '(x - (' + r.zb.xm.toPrecision(17) + '))' : '((x - (' + r.zb.xm.toPrecision(17) + '))/(' + r.zb.xs.toPrecision(17) + '))';
      return r.zb.beta.map((b, k) => '(' + b.toPrecision(17) + ')' + (k ? '*' + z + (k > 1 ? '^' + k : '') : '')).join(' + ');
    }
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
    const same = (u, v) => u === v || (!!u && !!v && u.length === v.length && Array.prototype.every.call(u, (t, i) => t === v[i]));
    if (!same(r1.x, r2.x) || !same(r1.y, r2.y) || !same(r1.w, r2.w)) throw new Error('Only fits of the same data (the same points and weights) can be compared.');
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
    if (!PEAK_SHAPES[shape]) throw new Error('Unknown peak shape "' + shape + '" (gauss, lorentz or pvoigt).');
    if (baseline !== undefined && !['none', 'constant', 'linear'].includes(baseline)) throw new Error('Unknown baseline "' + baseline + '" (none, constant or linear).');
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
    const d = clean(x, y), [lo, hi] = ext(d.x), span = hi - lo || 1;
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
    const r = nonlinear(m, x, y, { p0, bounds, w: opts.w, absoluteSigma: opts.absoluteSigma, maxIter: opts.maxIter || 800 });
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

  // ---------------------------------------------------------------- global fits
  /** Fit one model to several datasets at once, some parameters shared by all of them and the others fitted for each.
   *  sets: [{ x, y, w (weights or null), name }]; opts: { shared: {name: true}, p0: {name: value} (else guessed from each
   *  set), fixed: {name: true}, bounds: {name: [lo, hi]}, absoluteSigma, maxIter, tol }. The parameters of the result are
   *  named as in the model when shared and name_1, name_2 … (one per set) when not. r.sets[i] gives each set's values. */
  function globalFit(model, sets, opts) {
    opts = opts || {};
    if (typeof model === 'string') model = modelById(model) || userModel(model);
    if (!Array.isArray(sets) || sets.length < 2) throw new Error('A global fit needs at least two datasets.');
    const names = model.params, f = compileModel(model.formula, names), shared = names.map(nm => !!(opts.shared && opts.shared[nm]));
    const data = sets.map((st, i) => { const d = clean(st.x, st.y, st.w || null); if (d.x.length < 2) throw new Error('Dataset ' + (st.name || i + 1) + ' has fewer than two points.'); return Object.assign(d, { name: st.name || 'Dataset ' + (i + 1) }); });
    const weighted = data.some(d => d.w);
    if (weighted && !data.every(d => d.w)) throw new Error('Either every dataset of a global fit is weighted or none is.');
    // the expanded parameter list, and for each set where its model parameters are in it
    const gnames = [], index = data.map(() => new Array(names.length));
    names.forEach((nm, j) => {
      if (shared[j]) { gnames.push(nm); data.forEach((_, s) => { index[s][j] = gnames.length - 1; }); }
      else data.forEach((_, s) => { gnames.push(nm + '_' + (s + 1)); index[s][j] = gnames.length - 1; });
    });
    // starting values: given, else each set's guess (shared ones: the mean of the guesses)
    const guesses = data.map(d => { try { return model.guess ? model.guess(d.x, d.y) : null; } catch (e) { return null; } });
    const p = new Array(gnames.length);
    names.forEach((nm, j) => {
      const given = opts.p0 && isFinite(opts.p0[nm]) ? +opts.p0[nm] : null;
      const per = guesses.map(g => (g && isFinite(g[j]) ? g[j] : 1));
      if (shared[j]) p[index[0][j]] = given !== null ? given : per.reduce((a, b) => a + b, 0) / per.length;
      else data.forEach((_, s) => { p[index[s][j]] = given !== null ? given : per[s]; });
    });
    const fixed = gnames.map((_, g) => names.some((nm, j) => !!(opts.fixed && opts.fixed[nm]) && index.some(ix => ix[j] === g)));
    const own = boundsOf(names, opts.bounds, model.bounds), bounds = gnames.map(() => [-Infinity, Infinity]);
    names.forEach((_, j) => data.forEach((__, s) => { bounds[index[s][j]] = own[j]; }));
    const y = [], w = weighted ? [] : null, offsets = [];
    for (const d of data) { offsets.push(y.length); y.push(...d.y); if (w) w.push(...d.w); }
    const local = (q, s) => index[s].map(g => q[g]);
    const pred = q => { const out = new Array(y.length); data.forEach((d, s) => { const ps = local(q, s); for (let i = 0; i < d.x.length; i++) out[offsets[s] + i] = f(d.x[i], ps); }); return out; };
    const L = levenberg(pred, y, w, p, fixed, bounds, gnames, opts);
    const r = { kind: 'global', name: 'Global fit: ' + model.name, modelName: model.name, modelId: model.id, formula: model.formula, modelParams: names.slice(), shared: names.filter((_, j) => shared[j]),
      params: gnames, p: L.p, fixed, bounds, y, w, absoluteSigma: !!(opts.absoluteSigma && w), iterations: L.iterations, converged: L.converged, message: L.message, note: model.note || '' };
    r.x = [].concat(...data.map(d => d.x));
    r.fitted = L.pred(L.p);
    finish(r, L.k, true);
    covariance(r, L);
    r.sets = data.map((d, s) => {
      const ps = local(r.p, s), fit = d.x.map(v => f(v, ps));
      let rss = 0, sst = 0; const my = d.y.reduce((a, b) => a + b, 0) / d.y.length;
      d.y.forEach((v, i) => { rss += (v - fit[i]) ** 2; sst += (v - my) ** 2; });
      let fw = model.formula;
      names.forEach((nm, j) => { fw = fw.replace(new RegExp('\\b' + nm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'g'), '(' + ps[j].toPrecision(15) + ')'); });
      return { name: d.name, n: d.x.length, x: d.x, y: d.y, fitted: fit, values: ps, se: index[s].map(g => r.se[g]), rss, r2: sst > 0 ? 1 - rss / sst : NaN, formula: fw, f: v => f(v, ps) };
    });
    /** 95 % (or level) confidence and prediction bands of set s at xs, from the covariance of all the parameters. */
    r.setBands = (s, xs, level) => {
      const tq = r.df > 0 ? S().qt(1 - (1 - (level || 0.95)) / 2, r.df) : NaN, m = r.p.length, newVar = r.absoluteSigma ? 1 : r.s2;
      const out = { x: [], y: [], confLo: [], confHi: [], predLo: [], predHi: [] };
      for (const x0 of xs) {
        const y0 = f(x0, local(r.p, s)), g = new Array(m).fill(0), q = r.p.slice();
        for (const j of index[s]) { if (r.fixed[j]) continue; const h = 6e-6 * Math.max(Math.abs(r.p[j]), 1e-3); q[j] = r.p[j] + h; const a = f(x0, local(q, s)); q[j] = r.p[j] - h; const b = f(x0, local(q, s)); q[j] = r.p[j]; g[j] = (a - b) / (2 * h); }
        let v = 0;
        if (r.cov) for (let a = 0; a < m; a++) if (g[a]) for (let b = 0; b < m; b++) v += g[a] * r.cov[a][b] * g[b];
        const c = tq * Math.sqrt(Math.max(0, v)), pr = tq * Math.sqrt(Math.max(0, v) + newVar);
        out.x.push(x0); out.y.push(y0); out.confLo.push(y0 - c); out.confHi.push(y0 + c); out.predLo.push(y0 - pr); out.predHi.push(y0 + pr);
      }
      return out;
    };
    return r;
  }

  // ---------------------------------------------------------------- surface fits z = f(x, y)
  /** Linear least squares of z on the columns of X (rows of basis values): the coefficients, or null. */
  function lsq(rows, z) {
    const m = rows[0].length, A = Array.from({ length: m }, () => new Array(m).fill(0)), b = new Array(m).fill(0);
    rows.forEach((r, i) => { for (let a = 0; a < m; a++) { b[a] += r[a] * z[i]; for (let c = 0; c < m; c++) A[a][c] += r[a] * r[c]; } });
    return solve(A, b);
  }
  /** Starting values of a peak-shaped surface: its baseline, height, centre and widths from the data's moments. */
  function surfacePeakGuess(x, y, z) {
    const zs = z.slice().sort((a, b) => a - b), z0 = zs[Math.floor(zs.length * 0.1)], top = zs[zs.length - 1], bot = zs[0];
    const up = top - z0 >= z0 - bot, A = up ? top - z0 : bot - z0;
    let k = 0;
    for (let i = 1; i < z.length; i++) if (up ? z[i] > z[k] : z[i] < z[k]) k = i;
    let sw = 0, sx = 0, sy = 0;
    for (let i = 0; i < z.length; i++) { const wgt = Math.max(0, (z[i] - z0) * Math.sign(A)); sw += wgt; sx += wgt * (x[i] - x[k]) ** 2; sy += wgt * (y[i] - y[k]) ** 2; }
    const [xl, xh] = ext(x), [yl, yh] = ext(y);
    const wx = sw > 0 && sx > 0 ? Math.sqrt(sx / sw) : (xh - xl) / 6 || 1, wy = sw > 0 && sy > 0 ? Math.sqrt(sy / sw) : (yh - yl) / 6 || 1;
    return { z0, A, xc: x[k], yc: y[k], wx, wy };
  }
  const SURFACE_MODELS = [
    { id: 'plane', name: 'Plane', formula: 'z0 + a*x + b*y', params: ['z0', 'a', 'b'], guess: (x, y, z) => lsq(x.map((v, i) => [1, v, y[i]]), z) },
    { id: 'quad', name: 'Quadratic surface', formula: 'z0 + a*x + b*y + c*x^2 + d*y^2 + e*x*y', params: ['z0', 'a', 'b', 'c', 'd', 'e'], guess: (x, y, z) => lsq(x.map((v, i) => [1, v, y[i], v * v, y[i] * y[i], v * y[i]]), z) },
    { id: 'gauss2d', name: 'Gaussian 2D', formula: 'z0 + A*exp(-((x - xc)^2/(2*wx^2) + (y - yc)^2/(2*wy^2)))', params: ['z0', 'A', 'xc', 'yc', 'wx', 'wy'],
      guess: (x, y, z) => { const g = surfacePeakGuess(x, y, z); return [g.z0, g.A, g.xc, g.yc, g.wx, g.wy]; } },
    { id: 'gauss2drot', name: 'Rotated Gaussian 2D', formula: 'z0 + A*exp(-(((x - xc)*cos(t) + (y - yc)*sin(t))^2/(2*wx^2) + ((y - yc)*cos(t) - (x - xc)*sin(t))^2/(2*wy^2)))', params: ['z0', 'A', 'xc', 'yc', 'wx', 'wy', 't'],
      note: 't is the angle of the wx axis, in radians', guess: (x, y, z) => { const g = surfacePeakGuess(x, y, z); return [g.z0, g.A, g.xc, g.yc, g.wx, g.wy, 0.1]; } },
    { id: 'lorentz2d', name: 'Lorentzian 2D', formula: 'z0 + A/(1 + ((x - xc)/wx)^2 + ((y - yc)/wy)^2)', params: ['z0', 'A', 'xc', 'yc', 'wx', 'wy'],
      guess: (x, y, z) => { const g = surfacePeakGuess(x, y, z); return [g.z0, g.A, g.xc, g.yc, g.wx, g.wy]; } },
    { id: 'expsurf', name: 'Exponential decay in x and y', formula: 'z0 + A*exp(-x/tx - y/ty)', params: ['z0', 'A', 'tx', 'ty'],
      guess: (x, y, z) => { const [xl, xh] = ext(x), [yl, yh] = ext(y), [zl, zh] = ext(z); return [zl, zh - zl, (xh - xl) / 3 || 1, (yh - yl) / 3 || 1]; } }
  ];
  const surfaceModelById = id => SURFACE_MODELS.find(m => m.id === id) || null;
  function compileSurface(formula, params) {
    const fn = BP.formula.makeFunction(formula, ['x', 'y'].concat(params)), vals = {};
    return (x, y, p) => { vals.x = x; vals.y = y; for (let j = 0; j < params.length; j++) vals[params[j]] = p[j]; const v = fn(vals); return typeof v === 'number' ? v : NaN; };
  }
  /** A surface model from a formula in x and y: its parameters are the other names. */
  function userSurfaceModel(formula, name) {
    const params = BP.formula.freeNames(formula, ['x', 'y']);
    if (!params.length) throw new Error('The formula has no parameters to fit (names other than x and y).');
    compileSurface(formula, params);
    return { id: 'user', name: name || 'User formula', formula, params, guess: () => params.map(() => 1) };
  }
  /** Fit z = f(x, y) to scattered points (or a matrix's cells given as x, y, z). opts as for nonlinear(). */
  function surfaceFit(model, x, y, z, opts) {
    opts = opts || {};
    if (typeof model === 'string') model = surfaceModelById(model) || userSurfaceModel(model);
    const idx = [];
    for (let i = 0; i < Math.min(x.length, y.length, z.length); i++) if (isFinite(num(x[i])) && isFinite(num(y[i])) && isFinite(num(z[i])) && (!opts.w || (isFinite(opts.w[i]) && opts.w[i] > 0))) idx.push(i);
    const X = idx.map(i => num(x[i])), Y = idx.map(i => num(y[i])), Z = idx.map(i => num(z[i])), W = opts.w ? idx.map(i => opts.w[i]) : null;
    const names = model.params, f = compileSurface(model.formula, names);
    let p;
    if (Array.isArray(opts.p0)) p = opts.p0.slice();
    else { let g; try { g = model.guess ? model.guess(X, Y, Z) : null; } catch (e) { g = null; } p = names.map((nm, j) => (opts.p0 && isFinite(opts.p0[nm]) ? +opts.p0[nm] : g && isFinite(g[j]) ? g[j] : 1)); }
    const fixed = names.map(nm => !!(opts.fixed && opts.fixed[nm])), bounds = boundsOf(names, opts.bounds, model.bounds);
    const L = levenberg(q => X.map((v, i) => f(v, Y[i], q)), Z, W, p, fixed, bounds, names, opts);
    const r = { kind: 'surface', name: model.name, modelId: model.id, formula: 'z = ' + model.formula, zFormula: model.formula, params: names.slice(), p: L.p, fixed, bounds, x: X, yv: Y, y: Z, w: W,
      absoluteSigma: !!(opts.absoluteSigma && W), iterations: L.iterations, converged: L.converged, message: L.message, note: model.note || '' };
    r.fitted = L.pred(L.p);
    finish(r, L.k, true);
    covariance(r, L);
    r.f2 = (u, v) => f(u, v, r.p);
    let fw = model.formula;
    names.forEach((nm, j) => { fw = fw.replace(new RegExp('\\b' + nm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'g'), '(' + r.p[j].toPrecision(15) + ')'); });
    r.formulaValues = fw;
    return r;
  }

  BP.fit = { solve, inverse, clean, PEAK_SHAPES, peakModel, fitPeaks, weightsFrom, linear, polynomial, multiple, MODELS, modelById, userModel, compileModel, nonlinear, bands, findX, formulaWithValues, paramTable, statsTable, compare, levenberg, globalFit, SURFACE_MODELS, surfaceModelById, userSurfaceModel, compileSurface, surfaceFit };
})(typeof window !== 'undefined' ? (window.BP = window.BP || {}) : (globalThis.BP = globalThis.BP || {}));
