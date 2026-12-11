/* BluePlot — statistics (BP.stats): distributions, descriptive statistics, hypothesis tests, ANOVA, nonparametric
 * and normality tests, correlation, and the least-squares solver shared with fitting. Each method is written from
 * its published description (references in the comments). Missing values (NaN) are left out. No DOM code. */
(function (BP) {
  'use strict';
  const F = BP.formula, lgamma = F.lgamma;
  const fin = a => { const o = []; for (const v of a) if (typeof v === 'number' && isFinite(v)) o.push(v); return o; };
  const sum = a => { let s = 0; for (const v of a) s += v; return s; };
  const mean = a => sum(a) / a.length;
  const sortNum = a => a.slice().sort((p, q) => p - q);

  // ---------------------------------------------------------------- special functions
  /** Regularised incomplete beta I_x(a, b) (continued fraction, Numerical Recipes style Lentz algorithm). */
  function ibeta(x, a, b) {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    const bt = Math.exp(lgamma(a + b) - lgamma(a) - lgamma(b) + a * Math.log(x) + b * Math.log(1 - x));
    const cf = (x2, a2, b2) => {
      let c = 1, d = 1 - (a2 + b2) * x2 / (a2 + 1);
      if (Math.abs(d) < 1e-300) d = 1e-300;
      d = 1 / d;
      let h = d;
      for (let m = 1; m <= 500; m++) {
        const m2 = 2 * m;
        let aa = m * (b2 - m) * x2 / ((a2 + m2 - 1) * (a2 + m2));
        d = 1 + aa * d; if (Math.abs(d) < 1e-300) d = 1e-300; c = 1 + aa / c; if (Math.abs(c) < 1e-300) c = 1e-300; d = 1 / d; h *= d * c;
        aa = -(a2 + m) * (a2 + b2 + m) * x2 / ((a2 + m2) * (a2 + m2 + 1));
        d = 1 + aa * d; if (Math.abs(d) < 1e-300) d = 1e-300; c = 1 + aa / c; if (Math.abs(c) < 1e-300) c = 1e-300; d = 1 / d;
        const del = d * c; h *= del;
        if (Math.abs(del - 1) < 3e-16) break;
      }
      return h;
    };
    return x < (a + 1) / (a + b + 2) ? bt * cf(x, a, b) / a : 1 - bt * cf(1 - x, b, a) / b;
  }
  /** Regularised lower incomplete gamma P(a, x). */
  function igamma(a, x) {
    if (x <= 0) return 0;
    if (x < a + 1) {
      let ap = a, s = 1 / a, del = s;
      for (let n = 0; n < 1000; n++) { ap++; del *= x / ap; s += del; if (Math.abs(del) < Math.abs(s) * 1e-16) break; }
      return s * Math.exp(-x + a * Math.log(x) - lgamma(a));
    }
    let b = x + 1 - a, c = 1e300, d = 1 / b, h = d;
    for (let i = 1; i < 1000; i++) {
      const an = -i * (i - a); b += 2;
      d = an * d + b; if (Math.abs(d) < 1e-300) d = 1e-300; c = b + an / c; if (Math.abs(c) < 1e-300) c = 1e-300; d = 1 / d;
      const del = d * c; h *= del;
      if (Math.abs(del - 1) < 1e-16) break;
    }
    return 1 - Math.exp(-x + a * Math.log(x) - lgamma(a)) * h;
  }

  // ---------------------------------------------------------------- distributions
  const SQ2 = Math.SQRT2;
  const pnorm = z => (z < 0 ? 0.5 * F.erfc(-z / SQ2) : 1 - 0.5 * F.erfc(z / SQ2));
  const dnorm = z => Math.exp(-0.5 * z * z) / Math.sqrt(2 * Math.PI);
  /** Inverse normal CDF (Acklam's rational approximation, refined by one Halley step). */
  function qnorm(p) {
    if (!(p > 0 && p < 1)) return p === 0 ? -Infinity : p === 1 ? Infinity : NaN;
    const a = [-3.969683028665376e+01, 2.209460984245205e+02, -2.759285104469687e+02, 1.383577518672690e+02, -3.066479806614716e+01, 2.506628277459239e+00];
    const b = [-5.447609879822406e+01, 1.615858368580409e+02, -1.556989798598866e+02, 6.680131188771972e+01, -1.328068155288572e+01];
    const c = [-7.784894002430293e-03, -3.223964580411365e-01, -2.400758277161838e+00, -2.549732539343734e+00, 4.374664141464968e+00, 2.938163982698783e+00];
    const d = [7.784695709041462e-03, 3.224671290700398e-01, 2.445134137142996e+00, 3.754408661907416e+00];
    let x;
    if (p < 0.02425) { const q = Math.sqrt(-2 * Math.log(p)); x = (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
    else if (p <= 1 - 0.02425) { const q = p - 0.5, r = q * q; x = (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1); }
    else { const q = Math.sqrt(-2 * Math.log(1 - p)); x = -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
    const e = pnorm(x) - p, u = e * Math.sqrt(2 * Math.PI) * Math.exp(x * x / 2);
    return x - u / (1 + x * u / 2);
  }
  /** Student t: P(T <= t). */
  function pt(t, df) {
    if (!isFinite(t)) return t > 0 ? 1 : 0;
    const x = df / (df + t * t), tail = 0.5 * ibeta(x, df / 2, 0.5);
    return t > 0 ? 1 - tail : tail;
  }
  const pchisq = (x, df) => (x <= 0 ? 0 : igamma(df / 2, x / 2));
  const pf = (f, d1, d2) => (f <= 0 ? 0 : ibeta(d1 * f / (d1 * f + d2), d1 / 2, d2 / 2));
  /** Invert a monotone CDF by bisection on [lo, hi]. */
  function invert(cdf, p, lo, hi) {
    for (let k = 0; k < 200 && cdf(hi) < p; k++) hi *= 2;
    for (let k = 0; k < 200 && cdf(lo) > p; k++) lo = lo < 0 ? lo * 2 : lo - 1;
    for (let k = 0; k < 200; k++) { const m = (lo + hi) / 2; if (cdf(m) < p) lo = m; else hi = m; if (hi - lo < 1e-12 * Math.max(1, Math.abs(m))) break; }
    return (lo + hi) / 2;
  }
  const qt = (p, df) => invert(t => pt(t, df), p, -50, 50);
  const qchisq = (p, df) => invert(x => pchisq(x, df), p, 0, Math.max(10, df * 5));
  const qf = (p, d1, d2) => invert(f => pf(f, d1, d2), p, 0, 100);
  // Gauss-Legendre nodes and weights on [-1, 1] (computed once, n points, Newton iteration on P_n)
  const GL = {};
  function gauss(n) {
    if (GL[n]) return GL[n];
    const x = new Float64Array(n), w = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      let z = Math.cos(Math.PI * (i + 0.75) / (n + 0.5)), pp = 0;
      for (let it = 0; it < 100; it++) {
        let p1 = 1, p2 = 0;
        for (let j = 1; j <= n; j++) { const p3 = p2; p2 = p1; p1 = ((2 * j - 1) * z * p2 - (j - 1) * p3) / j; }
        pp = n * (z * p1 - p2) / (z * z - 1);
        const z1 = z; z = z1 - p1 / pp;
        if (Math.abs(z - z1) < 1e-15) break;
      }
      x[i] = -z; w[i] = 2 / ((1 - z * z) * pp * pp);
    }
    return (GL[n] = { x, w });
  }
  const integrate = (f, a, b, n) => { const g = gauss(n || 48); let s = 0; const h = (b - a) / 2, m = (a + b) / 2; for (let i = 0; i < g.x.length; i++) s += g.w[i] * f(m + h * g.x[i]); return s * h; };
  /** Studentized range distribution P(Q <= q) for k means and df degrees of freedom (Tukey's test), by
   *  numerical integration of its definition: the range of k standard normals, scaled by an independent chi/sqrt(df). */
  function ptukey(q, k, df) {
    if (!(q > 0)) return 0;
    const W = w => {   // P(range of k normals <= w)
      const f = z => dnorm(z) * Math.pow(Math.max(0, pnorm(z) - pnorm(z - w)), k - 1);
      let s = 0;
      for (let a = -8; a < 8 + w; a += 2) s += integrate(f, a, a + 2, 24);
      return Math.min(1, k * s);
    };
    if (!isFinite(df) || df > 5000) return W(q);
    const half = df / 2, lc = half * Math.log(df) - lgamma(half) - (half - 1) * Math.log(2);
    const fs = s => Math.exp(lc + (df - 1) * Math.log(s) - df * s * s / 2);
    const sd = 1 / Math.sqrt(2 * df), lo = Math.max(1e-6, 1 - 9 * sd), hi = 1 + 12 * sd + (df < 10 ? 3 : 0);
    let s = 0;
    const N = 16, step = (hi - lo) / N;
    for (let j = 0; j < N; j++) s += integrate(x => fs(x) * W(q * x), lo + j * step, lo + (j + 1) * step, 16);
    return Math.min(1, Math.max(0, s));
  }
  const DIST = {
    normal: { name: 'Normal', params: ['mu', 'sigma'], pdf: (x, m, s) => dnorm((x - m) / s) / s, cdf: (x, m, s) => pnorm((x - m) / s) },
    lognormal: { name: 'Lognormal', params: ['mu', 'sigma'], pdf: (x, m, s) => (x > 0 ? dnorm((Math.log(x) - m) / s) / (s * x) : 0), cdf: (x, m, s) => (x > 0 ? pnorm((Math.log(x) - m) / s) : 0) },
    exponential: { name: 'Exponential', params: ['lambda'], pdf: (x, l) => (x >= 0 ? l * Math.exp(-l * x) : 0), cdf: (x, l) => (x >= 0 ? 1 - Math.exp(-l * x) : 0) },
    weibull: { name: 'Weibull', params: ['k', 'lambda'], pdf: (x, k, l) => (x >= 0 ? (k / l) * Math.pow(x / l, k - 1) * Math.exp(-Math.pow(x / l, k)) : 0), cdf: (x, k, l) => (x >= 0 ? 1 - Math.exp(-Math.pow(x / l, k)) : 0) },
    gamma: { name: 'Gamma', params: ['k', 'theta'], pdf: (x, k, t) => (x > 0 ? Math.exp((k - 1) * Math.log(x) - x / t - lgamma(k) - k * Math.log(t)) : 0), cdf: (x, k, t) => igamma(k, x / t) },
    laplace: { name: 'Laplace', params: ['mu', 'b'], pdf: (x, m, b) => Math.exp(-Math.abs(x - m) / b) / (2 * b), cdf: (x, m, b) => (x < m ? 0.5 * Math.exp((x - m) / b) : 1 - 0.5 * Math.exp(-(x - m) / b)) },
    cauchy: { name: 'Cauchy (Lorentz)', params: ['x0', 'gamma'], pdf: (x, x0, g) => 1 / (Math.PI * g * (1 + ((x - x0) / g) ** 2)), cdf: (x, x0, g) => 0.5 + Math.atan((x - x0) / g) / Math.PI }
  };
  /** Distribution parameters estimated from data (method of moments / maximum likelihood where simple). */
  function fitDistribution(name, a) {
    const x = fin(a), m = mean(x), s = sd(x);
    switch (name) {
      case 'normal': return [m, s];
      case 'lognormal': { const l = x.filter(v => v > 0).map(Math.log); return [mean(l), sd(l)]; }
      case 'exponential': return [1 / m];
      case 'weibull': { let k = 1.2 / (s / m); for (let it = 0; it < 100; it++) { const lx = x.filter(v => v > 0).map(Math.log), xk = x.filter(v => v > 0).map(v => Math.pow(v, k)), A = sum(xk.map((v, i) => v * lx[i])) / sum(xk) - 1 / k - mean(lx); const k2 = k - A / (sum(xk.map((v, i) => v * lx[i] * lx[i])) / sum(xk) - (sum(xk.map((v, i) => v * lx[i])) / sum(xk)) ** 2 + 1 / (k * k)); if (!isFinite(k2) || k2 <= 0) break; if (Math.abs(k2 - k) < 1e-10) { k = k2; break; } k = k2; } return [k, Math.pow(mean(x.map(v => Math.pow(v, k))), 1 / k)]; }
      case 'gamma': return [m * m / (s * s), s * s / m];
      case 'laplace': { const md = median(x); return [md, mean(x.map(v => Math.abs(v - md)))]; }
      case 'cauchy': return [median(x), (quantile(sortNum(x), 0.75) - quantile(sortNum(x), 0.25)) / 2];
    }
    return [m, s];
  }

  // ---------------------------------------------------------------- descriptive
  /** Quantile of sorted data (linear interpolation between order statistics, as R type 7 and Excel). */
  function quantile(s, p) {
    if (!s.length) return NaN;
    const h = (s.length - 1) * p, lo = Math.floor(h), hi = Math.ceil(h);
    return s[lo] + (s[hi] - s[lo]) * (h - lo);
  }
  const median = a => quantile(sortNum(fin(a)), 0.5);
  function variance(a) { const x = fin(a), n = x.length; if (n < 2) return NaN; const m = mean(x); let s = 0; for (const v of x) s += (v - m) * (v - m); return s / (n - 1); }
  const sd = a => Math.sqrt(variance(a));
  /** Descriptive statistics of a column. */
  function describe(a) {
    const x = fin(a), n = x.length, s = sortNum(x);
    const out = { n, missing: a.length - n };
    if (!n) return out;
    const m = mean(x);
    let m2 = 0, m3 = 0, m4 = 0;
    for (const v of x) { const d = v - m; m2 += d * d; m3 += d * d * d; m4 += d * d * d * d; }
    const vr = n > 1 ? m2 / (n - 1) : NaN, sdv = Math.sqrt(vr), se = sdv / Math.sqrt(n);
    const g1 = m2 > 0 ? (m3 / n) / Math.pow(m2 / n, 1.5) : NaN, g2 = m2 > 0 ? (m4 / n) / Math.pow(m2 / n, 2) - 3 : NaN;
    // sample (bias-corrected) skewness and excess kurtosis, as in Excel's SKEW and KURT
    const skew = n > 2 ? g1 * Math.sqrt(n * (n - 1)) / (n - 2) : NaN;
    const kurt = n > 3 ? ((n + 1) * g2 + 6) * (n - 1) / ((n - 2) * (n - 3)) : NaN;
    const tq = n > 1 ? qt(0.975, n - 1) : NaN;
    Object.assign(out, { mean: m, sd: sdv, se, variance: vr, min: s[0], q1: quantile(s, 0.25), median: quantile(s, 0.5), q3: quantile(s, 0.75), max: s[n - 1], range: s[n - 1] - s[0],
      iqr: quantile(s, 0.75) - quantile(s, 0.25), sum: sum(x), skewness: skew, kurtosis: kurt, cv: sdv / m, ci95: [m - tq * se, m + tq * se], geomean: s[0] > 0 ? Math.exp(mean(x.map(Math.log))) : NaN, mad: median(x.map(v => Math.abs(v - quantile(s, 0.5)))) });
    return out;
  }
  const DESCRIBE_FIELDS = [['n', 'N'], ['missing', 'Missing'], ['mean', 'Mean'], ['sd', 'SD'], ['se', 'SE of mean'], ['ci95', '95% CI of mean'], ['variance', 'Variance'], ['min', 'Minimum'], ['q1', 'Q1 (25%)'], ['median', 'Median'], ['q3', 'Q3 (75%)'], ['max', 'Maximum'], ['range', 'Range'], ['iqr', 'IQR'], ['sum', 'Sum'], ['skewness', 'Skewness'], ['kurtosis', 'Kurtosis (excess)'], ['cv', 'Coefficient of variation'], ['geomean', 'Geometric mean'], ['mad', 'Median absolute deviation']];
  /** Histogram bins. opts: { bins (count) | width, method: 'sturges'|'scott'|'fd'|'sqrt', min, max } -> {edges, counts}. */
  function histogram(a, opts) {
    opts = opts || {};
    const x = fin(a), n = x.length;
    if (!n) return { edges: [0, 1], counts: [0] };
    let lo = opts.min !== undefined ? opts.min : Math.min(...x), hi = opts.max !== undefined ? opts.max : Math.max(...x);
    if (hi === lo) { lo -= 0.5; hi += 0.5; }
    let width = opts.width;
    if (!(width > 0)) {
      let k = opts.bins;
      if (!(k > 0)) {
        const s = sortNum(x), iqr = quantile(s, 0.75) - quantile(s, 0.25);
        const m = opts.method || 'fd';
        if (m === 'sturges') k = Math.ceil(Math.log2(n) + 1);
        else if (m === 'sqrt') k = Math.ceil(Math.sqrt(n));
        else if (m === 'scott') k = Math.ceil((hi - lo) / (3.49 * sd(x) * Math.pow(n, -1 / 3)));
        else k = iqr > 0 ? Math.ceil((hi - lo) / (2 * iqr * Math.pow(n, -1 / 3))) : Math.ceil(Math.log2(n) + 1);
        k = Math.max(1, Math.min(k || 10, 500));
        // nice bin width
        const raw = (hi - lo) / k, e = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / e;
        width = (f < 1.5 ? 1 : f < 2.25 ? 2 : f < 3.5 ? 2.5 : f < 7.5 ? 5 : 10) * e;
        lo = Math.floor(lo / width) * width;
      } else width = (hi - lo) / k;
    }
    const nb = Math.max(1, Math.min(100000, Math.ceil((hi - lo) / width - 1e-9)));
    const edges = [], counts = new Array(nb).fill(0);
    for (let k = 0; k <= nb; k++) edges.push(+(lo + k * width).toPrecision(14));
    for (const v of x) { let k = Math.floor((v - lo) / width); if (k >= nb) k = nb - 1; if (k < 0) k = 0; counts[k]++; }
    return { edges, counts, width };
  }
  /** Gaussian kernel density estimate on `points` x values (bandwidth: Silverman's rule unless given). */
  function kde(a, opts) {
    opts = opts || {};
    const x = fin(a), n = x.length, s = sortNum(x);
    if (n < 2) return { x: [], y: [], bw: 0 };
    const iqr = quantile(s, 0.75) - quantile(s, 0.25), sdv = sd(x);
    const bw = opts.bw > 0 ? opts.bw : 0.9 * Math.min(sdv, iqr > 0 ? iqr / 1.34 : sdv) * Math.pow(n, -0.2) || 1;
    const lo = opts.min !== undefined ? opts.min : s[0] - 3 * bw, hi = opts.max !== undefined ? opts.max : s[n - 1] + 3 * bw, m = opts.points || 200;
    const xs = [], ys = [];
    for (let k = 0; k < m; k++) {
      const t = lo + (hi - lo) * k / (m - 1);
      let acc = 0;
      for (const v of x) { const z = (t - v) / bw; if (z > -8 && z < 8) acc += Math.exp(-0.5 * z * z); }
      xs.push(t); ys.push(acc / (n * bw * Math.sqrt(2 * Math.PI)));
    }
    return { x: xs, y: ys, bw };
  }
  /** Ranks with ties averaged (1-based); also returns the tie correction sum of (t^3 - t). */
  function ranks(a) {
    const idx = a.map((v, i) => i).sort((p, q) => a[p] - a[q]), r = new Array(a.length);
    let ties = 0;
    for (let i = 0; i < idx.length;) {
      let j = i;
      while (j + 1 < idx.length && a[idx[j + 1]] === a[idx[i]]) j++;
      const rank = (i + j) / 2 + 1, t = j - i + 1;
      if (t > 1) ties += t * t * t - t;
      for (let k = i; k <= j; k++) r[idx[k]] = rank;
      i = j + 1;
    }
    return { r, ties };
  }

  // ---------------------------------------------------------------- linear algebra: least squares by Householder QR
  /** Solve min |X b - y| (X: array of rows). Returns { beta, rss, rank, cov (unscaled (X'X)^-1), fitted }. */
  function lstsq(X, y, w) {
    const n = X.length, p = n ? X[0].length : 0;
    const A = X.map((r, i) => r.map(v => v * (w ? Math.sqrt(w[i]) : 1))), b = y.map((v, i) => v * (w ? Math.sqrt(w[i]) : 1));
    const R = A.map(r => r.slice()), qb = b.slice(), piv = [];
    let rank = 0;
    for (let k = 0; k < p && k < n; k++) {
      let norm = 0;
      for (let i = k; i < n; i++) norm += R[i][k] * R[i][k];
      norm = Math.sqrt(norm);
      if (norm < 1e-12 * (1 + Math.abs(R[k][k]))) { piv.push(false); continue; }
      piv.push(true); rank++;
      const alpha = R[k][k] > 0 ? -norm : norm, v = new Array(n).fill(0);
      v[k] = R[k][k] - alpha;
      for (let i = k + 1; i < n; i++) v[i] = R[i][k];
      let vv = 0;
      for (let i = k; i < n; i++) vv += v[i] * v[i];
      if (vv === 0) continue;
      for (let j = k; j < p; j++) { let s = 0; for (let i = k; i < n; i++) s += v[i] * R[i][j]; s = 2 * s / vv; for (let i = k; i < n; i++) R[i][j] -= s * v[i]; }
      let s = 0; for (let i = k; i < n; i++) s += v[i] * qb[i]; s = 2 * s / vv; for (let i = k; i < n; i++) qb[i] -= s * v[i];
    }
    // back substitution; columns that were dependent get beta = 0
    const beta = new Array(p).fill(0);
    for (let k = Math.min(p, n) - 1; k >= 0; k--) {
      if (!piv[k]) continue;
      let s = qb[k];
      for (let j = k + 1; j < p; j++) s -= R[k][j] * beta[j];
      beta[k] = s / R[k][k];
    }
    // (R'R)^-1 = R^-1 R^-T for the covariance
    const Ri = Array.from({ length: p }, () => new Array(p).fill(0));
    for (let k = p - 1; k >= 0; k--) {
      if (k >= n || !piv[k]) continue;
      Ri[k][k] = 1 / R[k][k];
      for (let j = k + 1; j < p; j++) { if (!piv[j]) continue; let s = 0; for (let m = k + 1; m <= j; m++) s += R[k][m] * Ri[m][j]; Ri[k][j] = -s / R[k][k]; }
    }
    const cov = Array.from({ length: p }, (_, i) => Array.from({ length: p }, (_, j) => { let s = 0; for (let m = Math.max(i, j); m < p; m++) s += Ri[i][m] * Ri[j][m]; return s; }));
    const fitted = X.map(r => r.reduce((s, v, j) => s + v * beta[j], 0));
    let rss = 0;
    for (let i = 0; i < n; i++) { const e = y[i] - fitted[i]; rss += (w ? w[i] : 1) * e * e; }
    return { beta, rss, rank, cov, fitted };
  }

  // ---------------------------------------------------------------- tests
  const pTwo = (t, df) => 2 * (1 - pt(Math.abs(t), df));
  const tails = (t, df) => ({ p: pTwo(t, df), pLess: pt(t, df), pGreater: 1 - pt(t, df) });
  /** One-sample t-test of mean = mu0. */
  function tOne(a, mu0) {
    const x = fin(a), n = x.length, m = mean(x), s = sd(x), se = s / Math.sqrt(n), t = (m - (mu0 || 0)) / se, df = n - 1, q = qt(0.975, df);
    return Object.assign({ test: 'One-sample t-test', n, mean: m, sd: s, se, t, df, mu0: mu0 || 0, ci95: [m - q * se, m + q * se] }, tails(t, df));
  }
  /** Two-sample t-test (Student with pooled variance, or Welch). */
  function tTwo(a, b, welch) {
    const x = fin(a), y = fin(b), n1 = x.length, n2 = y.length, m1 = mean(x), m2 = mean(y), v1 = variance(x), v2 = variance(y);
    let se, df;
    if (welch) { se = Math.sqrt(v1 / n1 + v2 / n2); df = Math.pow(v1 / n1 + v2 / n2, 2) / (Math.pow(v1 / n1, 2) / (n1 - 1) + Math.pow(v2 / n2, 2) / (n2 - 1)); }
    else { const sp = ((n1 - 1) * v1 + (n2 - 1) * v2) / (n1 + n2 - 2); se = Math.sqrt(sp * (1 / n1 + 1 / n2)); df = n1 + n2 - 2; }
    const t = (m1 - m2) / se, q = qt(0.975, df);
    return Object.assign({ test: welch ? "Welch's t-test (unequal variances)" : "Student's t-test (equal variances)", n1, n2, mean1: m1, mean2: m2, sd1: Math.sqrt(v1), sd2: Math.sqrt(v2), diff: m1 - m2, se, t, df, ci95: [m1 - m2 - q * se, m1 - m2 + q * se] }, tails(t, df));
  }
  /** Paired t-test (pairs with a missing value are left out). */
  function tPaired(a, b) {
    const d = [];
    for (let i = 0; i < Math.min(a.length, b.length); i++) if (isFinite(a[i]) && isFinite(b[i])) d.push(a[i] - b[i]);
    const r = tOne(d, 0);
    return Object.assign(r, { test: 'Paired t-test', meanDiff: r.mean });
  }
  /** F-test for equal variances of two samples. */
  function fTest(a, b) {
    const x = fin(a), y = fin(b), v1 = variance(x), v2 = variance(y), f = v1 / v2, d1 = x.length - 1, d2 = y.length - 1, c = pf(f, d1, d2);
    return { test: 'F-test for equal variances', f, df1: d1, df2: d2, var1: v1, var2: v2, p: 2 * Math.min(c, 1 - c) };
  }
  /** One-way ANOVA with Tukey HSD and Bonferroni comparisons; groups: [{name, values}]. */
  function anova1(groups) {
    const G = groups.map(g => ({ name: g.name, x: fin(g.values) })).filter(g => g.x.length);
    const k = G.length, all = [].concat(...G.map(g => g.x)), N = all.length, gm = mean(all);
    if (k < 2) throw new Error('ANOVA needs at least two groups with data.');
    let ssb = 0, ssw = 0;
    for (const g of G) { g.n = g.x.length; g.mean = mean(g.x); g.sd = sd(g.x); ssb += g.n * (g.mean - gm) ** 2; for (const v of g.x) ssw += (v - g.mean) ** 2; }
    const dfb = k - 1, dfw = N - k, msb = ssb / dfb, msw = ssw / dfw, f = msb / msw, p = 1 - pf(f, dfb, dfw);
    const pairs = [];
    for (let i = 0; i < k; i++) for (let j = i + 1; j < k; j++) {
      const a = G[i], b = G[j], diff = a.mean - b.mean, se = Math.sqrt(msw / 2 * (1 / a.n + 1 / b.n)), q = Math.abs(diff) / se;
      const tse = Math.sqrt(msw * (1 / a.n + 1 / b.n)), t = diff / tse, pb = Math.min(1, pTwo(t, dfw) * k * (k - 1) / 2);
      pairs.push({ a: a.name, b: b.name, diff, q, pTukey: 1 - ptukey(q, k, dfw), t, pBonferroni: pb });
    }
    return { test: 'One-way ANOVA', groups: G.map(g => ({ name: g.name, n: g.n, mean: g.mean, sd: g.sd })), table: [
      { source: 'Between groups', df: dfb, ss: ssb, ms: msb, f, p }, { source: 'Within groups (error)', df: dfw, ss: ssw, ms: msw }, { source: 'Total', df: N - 1, ss: ssb + ssw }], f, p, pairs, etaSquared: ssb / (ssb + ssw) };
  }
  /** Welch's ANOVA for unequal variances. */
  function welchAnova(groups) {
    const G = groups.map(g => fin(g.values)).filter(x => x.length > 1), k = G.length;
    const w = G.map(x => x.length / variance(x)), W = sum(w), mw = sum(G.map((x, i) => w[i] * mean(x))) / W;
    const A = sum(G.map((x, i) => w[i] * (mean(x) - mw) ** 2)) / (k - 1);
    const lam = sum(G.map((x, i) => (1 - w[i] / W) ** 2 / (x.length - 1)));
    const f = A / (1 + 2 * (k - 2) / (k * k - 1) * lam), df2 = (k * k - 1) / (3 * lam);
    return { test: "Welch's ANOVA", f, df1: k - 1, df2, p: 1 - pf(f, k - 1, df2) };
  }
  /** Levene's test (Brown-Forsythe variant, deviations from the median) for equal variances. */
  function levene(groups, center) {
    const dev = groups.map(g => { const x = fin(g.values), c = center === 'mean' ? mean(x) : median(x); return { name: g.name, values: x.map(v => Math.abs(v - c)) }; });
    const r = anova1(dev);
    return { test: center === 'mean' ? "Levene's test" : 'Brown-Forsythe test', f: r.f, df1: r.table[0].df, df2: r.table[1].df, p: r.p };
  }
  /** Two-way ANOVA with interaction (Type III sums of squares, effect coding), for balanced or unbalanced data. */
  function anova2(values, fa, fb, interaction) {
    const rows = [];
    for (let i = 0; i < values.length; i++) if (isFinite(values[i]) && fa[i] !== undefined && fa[i] !== '' && fb[i] !== undefined && fb[i] !== '') rows.push([values[i], String(fa[i]), String(fb[i])]);
    const A = [...new Set(rows.map(r => r[1]))], B = [...new Set(rows.map(r => r[2]))];
    if (A.length < 2 || B.length < 2) throw new Error('Each factor needs at least two levels.');
    const code = (levels, v) => levels.slice(0, -1).map(l => (v === l ? 1 : v === levels[levels.length - 1] ? -1 : 0));
    const inter = interaction !== false;
    const terms = { A: r => code(A, r[1]), B: r => code(B, r[2]), AB: r => { const a = code(A, r[1]), b = code(B, r[2]), o = []; for (const x of a) for (const y of b) o.push(x * y); return o; } };
    const use = inter ? ['A', 'B', 'AB'] : ['A', 'B'];
    const design = skip => rows.map(r => [1].concat(...use.filter(t => t !== skip).map(t => terms[t](r))));
    const y = rows.map(r => r[0]), full = lstsq(design(null), y), N = rows.length, p = full.rank, dfe = N - p, mse = full.rss / dfe;
    const dfOf = { A: A.length - 1, B: B.length - 1, AB: (A.length - 1) * (B.length - 1) };
    const table = use.map(t => { const red = lstsq(design(t), y), ss = red.rss - full.rss, df = dfOf[t], f = (ss / df) / mse; return { source: t === 'A' ? 'Factor A' : t === 'B' ? 'Factor B' : 'A × B interaction', df, ss, ms: ss / df, f, p: 1 - pf(f, df, dfe) }; });
    const gm = mean(y);
    table.push({ source: 'Error', df: dfe, ss: full.rss, ms: mse }, { source: 'Total (corrected)', df: N - 1, ss: sum(y.map(v => (v - gm) ** 2)) });
    if (dfe <= 0) throw new Error('There are no degrees of freedom left for the error: two-way ANOVA with interaction needs replicates.');
    return { test: 'Two-way ANOVA' + (inter ? ' with interaction' : ''), levelsA: A, levelsB: B, table, n: N };
  }
  /** Exact distribution of the Mann-Whitney U (counts of U for m, n without ties). */
  function uCounts(m, n) {
    // f[k][u]: number of arrangements; recursion on the largest element
    let prev = [];
    for (let j = 0; j <= n; j++) prev.push([1]);
    for (let i = 1; i <= m; i++) {
      const cur = [[1]];
      for (let j = 1; j <= n; j++) {
        const a = cur[j - 1], b = prev[j], len = Math.max(a.length, b.length + j), c = new Array(len).fill(0);
        for (let u = 0; u < a.length; u++) c[u] += a[u];
        for (let u = 0; u < b.length; u++) c[u + j] += b[u];
        cur.push(c);
      }
      prev = cur;
    }
    return prev[n];
  }
  /** Mann-Whitney U test (Wilcoxon rank-sum): exact p for small samples without ties, normal approximation with
   *  tie and continuity corrections otherwise. */
  function mannWhitney(a, b) {
    const x = fin(a), y = fin(b), n1 = x.length, n2 = y.length, all = x.concat(y), { r, ties } = ranks(all);
    let r1 = 0;
    for (let i = 0; i < n1; i++) r1 += r[i];
    const u1 = r1 - n1 * (n1 + 1) / 2, u2 = n1 * n2 - u1, U = Math.min(u1, u2), mu = n1 * n2 / 2;
    const N = n1 + n2, sigma = Math.sqrt(n1 * n2 / 12 * ((N + 1) - ties / (N * (N - 1))));
    let p, method;
    if (!ties && n1 <= 30 && n2 <= 30) {
      const c = uCounts(n1, n2), tot = c.reduce((s, v) => s + v, 0);
      let cum = 0;
      for (let u = 0; u <= U && u < c.length; u++) cum += c[u];
      p = Math.min(1, 2 * cum / tot); method = 'exact';
    } else { const z = (Math.abs(u1 - mu) - 0.5) / sigma; p = Math.min(1, 2 * (1 - pnorm(z))); method = 'normal approximation'; }
    return { test: 'Mann-Whitney U test', n1, n2, u: u1, U, rankSum1: r1, z: (u1 - mu) / sigma, p, method, median1: median(x), median2: median(y) };
  }
  /** Wilcoxon signed-rank test of the median (one sample against m0, or paired samples). */
  function wilcoxon(a, b, m0) {
    const d = [];
    for (let i = 0; i < a.length; i++) { const v = b ? a[i] - b[i] : a[i] - (m0 || 0); if (isFinite(v) && v !== 0) d.push(v); }
    const n = d.length, { r, ties } = ranks(d.map(Math.abs));
    let wp = 0;
    for (let i = 0; i < n; i++) if (d[i] > 0) wp += r[i];
    const wm = n * (n + 1) / 2 - wp, W = Math.min(wp, wm);
    let p, method;
    if (!ties && n <= 30) {
      // exact: number of subsets of {1..n} with each rank sum
      const max = n * (n + 1) / 2, c = new Array(max + 1).fill(0);
      c[0] = 1;
      for (let k = 1; k <= n; k++) for (let s = max; s >= k; s--) c[s] += c[s - k];
      let cum = 0;
      for (let s = 0; s <= W; s++) cum += c[s];
      p = Math.min(1, 2 * cum / Math.pow(2, n)); method = 'exact';
    } else {
      const mu = n * (n + 1) / 4, sigma = Math.sqrt(n * (n + 1) * (2 * n + 1) / 24 - ties / 48);
      p = Math.min(1, 2 * (1 - pnorm((Math.abs(wp - mu) - 0.5) / sigma))); method = 'normal approximation';
    }
    return { test: b ? 'Wilcoxon signed-rank test (paired)' : 'Wilcoxon signed-rank test', n, wPlus: wp, wMinus: wm, W, p, method };
  }
  /** Sign test (exact binomial). */
  function signTest(a, b, m0) {
    let pos = 0, neg = 0;
    for (let i = 0; i < a.length; i++) { const v = b ? a[i] - b[i] : a[i] - (m0 || 0); if (!isFinite(v) || v === 0) continue; if (v > 0) pos++; else neg++; }
    const n = pos + neg, k = Math.min(pos, neg);
    let cum = 0;
    for (let i = 0; i <= k; i++) cum += Math.exp(lgamma(n + 1) - lgamma(i + 1) - lgamma(n - i + 1) - n * Math.LN2);
    return { test: 'Sign test', n, positive: pos, negative: neg, p: Math.min(1, 2 * cum) };
  }
  /** Kruskal-Wallis H test. */
  function kruskal(groups) {
    const G = groups.map(g => fin(g.values)).filter(x => x.length), all = [].concat(...G), N = all.length, { r, ties } = ranks(all);
    let H = 0, off = 0;
    for (const x of G) { let rs = 0; for (let i = 0; i < x.length; i++) rs += r[off + i]; off += x.length; H += rs * rs / x.length; }
    H = 12 / (N * (N + 1)) * H - 3 * (N + 1);
    H /= 1 - ties / (N * N * N - N);
    const df = G.length - 1;
    return { test: 'Kruskal-Wallis test', h: H, df, p: 1 - pchisq(H, df), n: N };
  }
  /** Friedman test (rows = blocks, columns = treatments). */
  function friedman(columns) {
    const k = columns.length, rowsN = Math.min(...columns.map(c => c.length)), blocks = [];
    for (let i = 0; i < rowsN; i++) { const row = columns.map(c => c[i]); if (row.every(v => isFinite(v))) blocks.push(row); }
    const n = blocks.length, R = new Array(k).fill(0);
    let tieSum = 0;
    for (const b of blocks) { const { r, ties } = ranks(b); r.forEach((v, j) => { R[j] += v; }); tieSum += ties; }
    const q = (12 / (n * k * (k + 1)) * sum(R.map(v => v * v)) - 3 * n * (k + 1)) / (1 - tieSum / (n * (k * k * k - k)));
    return { test: 'Friedman test', q, df: k - 1, p: 1 - pchisq(q, k - 1), n };
  }
  /** Shapiro-Wilk W test (Royston 1992, 1995 approximation; 3 <= n <= 5000). */
  function shapiroWilk(a) {
    const x = sortNum(fin(a)), n = x.length;
    if (n < 3) throw new Error('The Shapiro-Wilk test needs at least 3 values.');
    if (n > 5000) throw new Error('The Shapiro-Wilk test accepts at most 5000 values.');
    const m = [], aw = new Array(n);
    for (let i = 1; i <= n; i++) m.push(qnorm((i - 0.375) / (n + 0.25)));
    const msq = sum(m.map(v => v * v)), u = 1 / Math.sqrt(n);
    const poly = (c, z) => c.reduce((s, ci, i) => s + ci * Math.pow(z, i), 0);
    if (n === 3) { aw[0] = -Math.SQRT1_2; aw[1] = 0; aw[2] = Math.SQRT1_2; }
    else {
      const an = poly([m[n - 1] / Math.sqrt(msq), 0.221157, -0.147981, -2.071190, 4.434685, -2.706056], u);
      const an1 = poly([m[n - 2] / Math.sqrt(msq), 0.042981, -0.293762, -1.752461, 5.682633, -3.582633], u);
      let phi;
      if (n > 5) {
        phi = (msq - 2 * m[n - 1] ** 2 - 2 * m[n - 2] ** 2) / (1 - 2 * an * an - 2 * an1 * an1);
        for (let i = 2; i < n - 2; i++) aw[i] = m[i] / Math.sqrt(phi);
        aw[0] = -an; aw[1] = -an1; aw[n - 2] = an1; aw[n - 1] = an;
      } else {
        phi = (msq - 2 * m[n - 1] ** 2) / (1 - 2 * an * an);
        for (let i = 1; i < n - 1; i++) aw[i] = m[i] / Math.sqrt(phi);
        aw[0] = -an; aw[n - 1] = an;
      }
    }
    const xm = mean(x), ss = sum(x.map(v => (v - xm) ** 2));
    if (ss === 0) throw new Error('All values are equal.');
    let b = 0;
    for (let i = 0; i < n; i++) b += aw[i] * x[i];
    const W = Math.min(1, b * b / ss);
    let p;
    if (n === 3) p = Math.max(0, Math.min(1, 6 / Math.PI * (Math.asin(Math.sqrt(W)) - Math.asin(Math.sqrt(0.75)))));
    else if (n <= 11) {
      const g = 0.459 * n - 2.273, mu = poly([0.5440, -0.39978, 0.025054, -0.0006714], n), sg = Math.exp(poly([1.3822, -0.77857, 0.062767, -0.0020322], n));
      const w2 = -Math.log(g - Math.log(1 - W));
      p = 1 - pnorm((w2 - mu) / sg);
    } else {
      const ln = Math.log(n), mu = poly([-1.5861, -0.31082, -0.083751, 0.0038915], ln), sg = Math.exp(poly([-0.4803, -0.082676, 0.0030302], ln));
      p = 1 - pnorm((Math.log(1 - W) - mu) / sg);
    }
    return { test: 'Shapiro-Wilk', n, w: W, p };
  }
  /** Kolmogorov-Smirnov test against a normal distribution with the sample's mean and SD, with Lilliefors'
   *  p value (Dallal & Wilkinson 1986 for small p, Stephens' modified-statistic approximation otherwise). */
  function lilliefors(a) {
    const x = sortNum(fin(a)), n = x.length, m = mean(x), s = sd(x);
    let D = 0;
    for (let i = 0; i < n; i++) { const F0 = pnorm((x[i] - m) / s); D = Math.max(D, (i + 1) / n - F0, F0 - i / n); }
    let nn = n, Dd = D;
    if (n > 100) { Dd = D * Math.pow(n / 100, 0.49); nn = 100; }
    let p = Math.exp(-7.01256 * Dd * Dd * (nn + 2.78019) + 2.99587 * Dd * Math.sqrt(nn + 2.78019) - 0.122119 + 0.974598 / Math.sqrt(nn) + 1.67997 / nn);
    if (p > 0.1) {
      const Dm = D * (Math.sqrt(n) - 0.01 + 0.85 / Math.sqrt(n));
      if (Dm <= 0.302) p = 1;
      else if (Dm <= 0.5) p = 2.76773 - 19.828315 * Dm + 80.709644 * Dm ** 2 - 138.55152 * Dm ** 3 + 81.218052 * Dm ** 4;
      else if (Dm <= 0.9) p = -4.901232 + 40.662806 * Dm - 97.490286 * Dm ** 2 + 94.029866 * Dm ** 3 - 32.355711 * Dm ** 4;
      else if (Dm <= 1.31) p = 6.198765 - 19.558097 * Dm + 23.186922 * Dm ** 2 - 12.234627 * Dm ** 3 + 2.423045 * Dm ** 4;
      else p = 0;
    }
    return { test: 'Kolmogorov-Smirnov (Lilliefors)', n, d: D, p: Math.max(0, Math.min(1, p)) };
  }
  /** Anderson-Darling test for normality (estimated mean and SD; D'Agostino & Stephens 1986 p values). */
  function andersonDarling(a) {
    const x = sortNum(fin(a)), n = x.length, m = mean(x), s = sd(x);
    let A = 0;
    for (let i = 0; i < n; i++) { const f1 = Math.max(1e-300, pnorm((x[i] - m) / s)), f2 = Math.max(1e-300, 1 - pnorm((x[n - 1 - i] - m) / s)); A += (2 * i + 1) * (Math.log(f1) + Math.log(f2)); }
    A = -n - A / n;
    const As = A * (1 + 0.75 / n + 2.25 / (n * n));
    let p;
    if (As >= 0.6) p = Math.exp(1.2937 - 5.709 * As + 0.0186 * As * As);
    else if (As >= 0.34) p = Math.exp(0.9177 - 4.279 * As - 1.38 * As * As);
    else if (As >= 0.2) p = 1 - Math.exp(-8.318 + 42.796 * As - 59.938 * As * As);
    else p = 1 - Math.exp(-13.436 + 101.14 * As - 223.73 * As * As);
    return { test: 'Anderson-Darling', n, a2: A, a2adjusted: As, p: Math.max(0, Math.min(1, p)) };
  }
  /** D'Agostino-Pearson K² omnibus test (skewness and kurtosis; n >= 8). */
  function dagostino(a) {
    const x = fin(a), n = x.length;
    if (n < 8) throw new Error("D'Agostino's test needs at least 8 values.");
    const m = mean(x);
    let m2 = 0, m3 = 0, m4 = 0;
    for (const v of x) { const d = v - m; m2 += d * d; m3 += d * d * d; m4 += d * d * d * d; }
    m2 /= n; m3 /= n; m4 /= n;
    const b1 = m3 / Math.pow(m2, 1.5), b2 = m4 / (m2 * m2);
    const Y = b1 * Math.sqrt((n + 1) * (n + 3) / (6 * (n - 2)));
    const beta2 = 3 * (n * n + 27 * n - 70) * (n + 1) * (n + 3) / ((n - 2) * (n + 5) * (n + 7) * (n + 9));
    const W2 = -1 + Math.sqrt(2 * (beta2 - 1)), delta = 1 / Math.sqrt(Math.log(Math.sqrt(W2))), alpha = Math.sqrt(2 / (W2 - 1));
    const Z1 = delta * Math.log(Y / alpha + Math.sqrt((Y / alpha) ** 2 + 1));
    const E = 3 * (n - 1) / (n + 1), V = 24 * n * (n - 2) * (n - 3) / ((n + 1) ** 2 * (n + 3) * (n + 5)), xk = (b2 - E) / Math.sqrt(V);
    const sb = 6 * (n * n - 5 * n + 2) / ((n + 7) * (n + 9)) * Math.sqrt(6 * (n + 3) * (n + 5) / (n * (n - 2) * (n - 3)));
    const Aa = 6 + 8 / sb * (2 / sb + Math.sqrt(1 + 4 / (sb * sb)));
    const t = (1 - 2 / Aa) / (1 + xk * Math.sqrt(2 / (Aa - 4)));
    const Z2 = ((1 - 2 / (9 * Aa)) - Math.cbrt(t)) / Math.sqrt(2 / (9 * Aa));
    const K2 = Z1 * Z1 + Z2 * Z2;
    return { test: "D'Agostino-Pearson K²", n, k2: K2, zSkew: Z1, zKurt: Z2, p: 1 - pchisq(K2, 2) };
  }
  /** Pearson correlation with p value and Fisher-z 95% confidence interval. */
  function pearson(a, b) {
    const x = [], y = [];
    for (let i = 0; i < Math.min(a.length, b.length); i++) if (isFinite(a[i]) && isFinite(b[i])) { x.push(a[i]); y.push(b[i]); }
    const n = x.length, mx = mean(x), my = mean(y);
    let sxy = 0, sxx = 0, syy = 0;
    for (let i = 0; i < n; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; syy += (y[i] - my) ** 2; }
    const r = sxy / Math.sqrt(sxx * syy), t = r * Math.sqrt((n - 2) / (1 - r * r)), z = Math.atanh(r), se = 1 / Math.sqrt(n - 3);
    return { test: 'Pearson correlation', n, r, r2: r * r, t, df: n - 2, p: pTwo(t, n - 2), ci95: [Math.tanh(z - 1.959964 * se), Math.tanh(z + 1.959964 * se)] };
  }
  function spearman(a, b) {
    const x = [], y = [];
    for (let i = 0; i < Math.min(a.length, b.length); i++) if (isFinite(a[i]) && isFinite(b[i])) { x.push(a[i]); y.push(b[i]); }
    const r = pearson(ranks(x).r, ranks(y).r);
    return { test: 'Spearman rank correlation', n: r.n, rho: r.r, t: r.t, df: r.df, p: r.p };
  }
  /** Kendall's tau-b with the normal approximation (tie-corrected variance). */
  function kendall(a, b) {
    const x = [], y = [];
    for (let i = 0; i < Math.min(a.length, b.length); i++) if (isFinite(a[i]) && isFinite(b[i])) { x.push(a[i]); y.push(b[i]); }
    const n = x.length;
    let c = 0, d = 0, tx = 0, ty = 0;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const sx = Math.sign(x[i] - x[j]), sy = Math.sign(y[i] - y[j]);
      if (sx === 0 && sy === 0) continue;
      if (sx === 0) tx++; else if (sy === 0) ty++; else if (sx === sy) c++; else d++;
    }
    const tau = (c - d) / Math.sqrt((c + d + tx) * (c + d + ty));
    const tieSum = arr => { const m = new Map(); for (const v of arr) m.set(v, (m.get(v) || 0) + 1); let s1 = 0, s2 = 0, s3 = 0; for (const t of m.values()) { s1 += t * (t - 1) * (2 * t + 5); s2 += t * (t - 1); s3 += t * (t - 1) * (t - 2); } return [s1, s2, s3]; };
    const [vx, ux, wx] = tieSum(x), [vy, uy, wy] = tieSum(y);
    const v0 = n * (n - 1) * (2 * n + 5);
    const vr = (v0 - vx - vy) / 18 + ux * uy / (2 * n * (n - 1)) + wx * wy / (9 * n * (n - 1) * (n - 2));
    const z = (c - d) / Math.sqrt(vr);
    let p = 2 * (1 - pnorm(Math.abs(z))), method = 'normal approximation';
    if (!tx && !ty && n <= 50 && vx === 0 && vy === 0) {
      // exact: the number of permutations of n items with k inversions (discordant pairs)
      const max = n * (n - 1) / 2;
      let f = [1];
      for (let m = 2; m <= n; m++) {
        const g = new Array(f.length + m - 1).fill(0);
        for (let k = 0; k < f.length; k++) if (f[k]) for (let j = 0; j < m; j++) g[k + j] += f[k];
        f = g;
      }
      const tot = f.reduce((s, v) => s + v, 0), lo = Math.min(d, max - d);
      let cum = 0;
      for (let k = 0; k <= lo; k++) cum += f[k];
      p = Math.min(1, 2 * cum / tot); method = 'exact';
    }
    return { test: "Kendall's tau-b", n, tau, z, p, method };
  }
  /** Chi-square test of independence for a contingency table (rows of counts), with Cramér's V. */
  function chiSquare(table) {
    const R = table.length, C = table[0].length, rs = table.map(r => sum(r)), cs = table[0].map((_, j) => sum(table.map(r => r[j]))), N = sum(rs);
    let chi = 0;
    const expected = table.map((r, i) => r.map((_, j) => rs[i] * cs[j] / N));
    for (let i = 0; i < R; i++) for (let j = 0; j < C; j++) chi += (table[i][j] - expected[i][j]) ** 2 / expected[i][j];
    const df = (R - 1) * (C - 1);
    return { test: 'Chi-square test of independence', chi2: chi, df, p: 1 - pchisq(chi, df), n: N, cramersV: Math.sqrt(chi / (N * Math.min(R - 1, C - 1))), expected, minExpected: Math.min(...[].concat(...expected)) };
  }
  /** Chi-square goodness of fit (expected proportions or counts; equal by default). */
  function chiSquareGof(observed, expected) {
    const o = fin(observed), N = sum(o), e = expected ? fin(expected) : o.map(() => N / o.length), se = sum(e), ee = e.map(v => v * N / se);
    let chi = 0;
    for (let i = 0; i < o.length; i++) chi += (o[i] - ee[i]) ** 2 / ee[i];
    return { test: 'Chi-square goodness of fit', chi2: chi, df: o.length - 1, p: 1 - pchisq(chi, o.length - 1) };
  }
  /** Grubbs' test for one outlier (two-sided). */
  function grubbs(a) {
    const x = fin(a), n = x.length, m = mean(x), s = sd(x);
    let gi = 0, G = 0;
    x.forEach((v, i) => { const g = Math.abs(v - m) / s; if (g > G) { G = g; gi = i; } });
    const t2 = n => { const t = qt(1 - 0.05 / (2 * n), n - 2); return (n - 1) / Math.sqrt(n) * Math.sqrt(t * t / (n - 2 + t * t)); };
    // p value from the t distribution: G relates to t via the same formula
    const tval = Math.sqrt(n * (n - 2) * G * G / ((n - 1) ** 2 - n * G * G));
    const p = Math.min(1, 2 * n * (1 - pt(tval, n - 2)));
    return { test: "Grubbs' outlier test", n, g: G, critical05: t2(n), suspect: x[gi], index: gi, p: isFinite(p) ? p : 0 };
  }

  BP.stats = { ibeta, igamma, pnorm, dnorm, qnorm, pt, qt, pchisq, qchisq, pf, qf, ptukey, integrate, DIST, fitDistribution, quantile, median, variance, sd, mean: a => mean(fin(a)), describe, DESCRIBE_FIELDS,
    histogram, kde, ranks, lstsq, tOne, tTwo, tPaired, fTest, anova1, welchAnova, levene, anova2, mannWhitney, wilcoxon, signTest, kruskal, friedman, shapiroWilk, lilliefors,
    andersonDarling, dagostino, pearson, spearman, kendall, chiSquare, chiSquareGof, grubbs, finite: fin };
})(typeof window !== 'undefined' ? (window.BP = window.BP || {}) : (globalThis.BP = globalThis.BP || {}));
