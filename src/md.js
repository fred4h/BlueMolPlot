/* BlueMolPlot — tools for molecular dynamics data (BP.md): free-energy profiles and maps from collective variables,
 * block averaging of correlated time series, and WHAM for umbrella sampling. Pure functions on arrays. */
(function (BP) {
  'use strict';
  const fin = v => typeof v === 'number' && isFinite(v);
  /** Boltzmann's constant in each energy unit per kelvin. */
  const KB = { 'kJ/mol': 0.00831446261815324, 'kcal/mol': 0.0019872042586408316, 'kT': null, 'eV': 8.617333262e-5 };
  const kT = (T, units) => (units === 'kT' ? 1 : KB[units || 'kJ/mol'] * (T || 300));
  function checkUnits(units) { if (units && !(units in KB)) throw new Error('Unknown energy unit "' + units + '" (kJ/mol, kcal/mol, eV or kT).'); }

  function rangeOf(v, given) {
    if (given && fin(given[0]) && fin(given[1]) && given[1] > given[0]) return [given[0], given[1]];
    let lo = Infinity, hi = -Infinity;
    for (const x of v) if (fin(x)) { if (x < lo) lo = x; if (x > hi) hi = x; }
    if (!(hi > lo)) { lo -= 0.5; hi += 0.5; }
    return [lo, hi];
  }

  // ---------------------------------------------------------------- free energy from populations
  /** Free-energy profile of one collective variable: G = −kT ln P, its minimum at 0. opts: { bins (50), range, T (300),
   *  units ('kJ/mol'), weights }. Answers { x (bin centres), G (NaN where no sample), P (probability density), counts }. */
  function fes1d(v, opts) {
    opts = opts || {};
    checkUnits(opts.units);
    const bins = Math.max(2, Math.round(opts.bins || 50)), [lo, hi] = rangeOf(v, opts.range), dx = (hi - lo) / bins, w = opts.weights;
    const counts = new Array(bins).fill(0);
    let tot = 0;
    v.forEach((x, i) => { const wi = w ? +w[i] : 1; if (!fin(x) || !fin(wi) || x < lo || x > hi) return; counts[Math.min(bins - 1, Math.floor((x - lo) / dx))] += wi; tot += wi; });
    if (!(tot > 0)) throw new Error('No values in the range.');
    const e = kT(opts.T, opts.units), P = counts.map(c => c / (tot * dx));
    let G = P.map(p => (p > 0 ? -e * Math.log(p) : NaN));
    const min = Math.min(...G.filter(fin));
    G = G.map(g => g - min);
    return { x: counts.map((_, b) => lo + (b + 0.5) * dx), G, P, counts, kT: e };
  }
  /** Free-energy map of two collective variables, as a matrix: { nx, ny, x0, x1, y0, y1, z (G, row y, column x, NaN where
   *  no sample), counts, kT }. opts: { bins or binsX/binsY (50), rangeX, rangeY, T, units, weights }. */
  function fes2d(x, y, opts) {
    opts = opts || {};
    checkUnits(opts.units);
    const nx = Math.max(2, Math.round(opts.binsX || opts.bins || 50)), ny = Math.max(2, Math.round(opts.binsY || opts.bins || 50));
    const [x0, x1] = rangeOf(x, opts.rangeX), [y0, y1] = rangeOf(y, opts.rangeY), dx = (x1 - x0) / nx, dy = (y1 - y0) / ny, w = opts.weights;
    const counts = new Array(nx * ny).fill(0);
    let tot = 0;
    for (let i = 0; i < Math.min(x.length, y.length); i++) {
      const a = +x[i], b = +y[i], wi = w ? +w[i] : 1;
      if (!fin(a) || !fin(b) || !fin(wi) || a < x0 || a > x1 || b < y0 || b > y1) continue;
      counts[Math.min(ny - 1, Math.floor((b - y0) / dy)) * nx + Math.min(nx - 1, Math.floor((a - x0) / dx))] += wi;
      tot += wi;
    }
    if (!(tot > 0)) throw new Error('No pairs of values in the ranges.');
    const e = kT(opts.T, opts.units);
    let z = counts.map(c => (c > 0 ? -e * Math.log(c / (tot * dx * dy)) : NaN));
    const min = Math.min(...z.filter(fin));
    z = z.map(g => g - min);
    // the matrix spans the bin centres
    return { nx, ny, x0: x0 + dx / 2, x1: x1 - dx / 2, y0: y0 + dy / 2, y1: y1 - dy / 2, z, counts, kT: e };
  }

  // ---------------------------------------------------------------- block averaging
  /** Flyvbjerg–Petersen blocking of a correlated series: the standard error of the mean at each block size (by repeated
   *  halving). Answers { mean, n, sd, seNaive, levels: [{ blockSize, blocks, se, seErr }], se (the plateau: the first level
   *  whose error estimate agrees with all larger blocks), tau (integrated correlation time, in steps) }. */
  function blockAverage(series, opts) {
    opts = opts || {};
    let x = series.map(Number).filter(fin);
    const n = x.length;
    if (n < 8) throw new Error('Block averaging needs at least 8 values.');
    const mean = x.reduce((a, b) => a + b, 0) / n, sd = Math.sqrt(x.reduce((s, v) => s + (v - mean) ** 2, 0) / (n - 1));
    const levels = [];
    let size = 1;
    while (x.length >= (opts.minBlocks || 4)) {
      const m = x.length, mu = x.reduce((a, b) => a + b, 0) / m;
      const c0 = x.reduce((s, v) => s + (v - mu) ** 2, 0) / m;
      const se = Math.sqrt(c0 / (m - 1));
      levels.push({ blockSize: size, blocks: m, se, seErr: se / Math.sqrt(2 * (m - 1)) });
      const next = [];
      for (let i = 0; i + 1 < m; i += 2) next.push((x[i] + x[i + 1]) / 2);
      x = next; size *= 2;
    }
    // the plateau: the first level from which the estimates stay within their errors of each other
    let pick = levels.length - 1;
    for (let i = 0; i < levels.length; i++) {
      if (levels.slice(i + 1).every(l => Math.abs(l.se - levels[i].se) <= l.seErr + levels[i].seErr)) { pick = i; break; }
    }
    const seNaive = levels[0].se, se = levels[pick].se;
    return { mean, n, sd, seNaive, levels, plateau: pick, se, tau: 0.5 * (se / seNaive) ** 2 };
  }

  // ---------------------------------------------------------------- WHAM
  /** The weighted histogram analysis method for umbrella sampling. windows: [{ data (the CV of each frame), center, k }];
   *  the bias of a window is k·(x − center)² ('full', as Amber's restraints) or ½·k·(x − center)² ('half', as GROMACS and
   *  PLUMED). opts: { bins (100), range, T (300), units ('kcal/mol'), convention ('half'), period (for angles: e.g. 360),
   *  tol (1e-7 in kT), maxIter (100000) }. Answers { x, F (the PMF, minimum 0, NaN where no window sampled), P, f (window
   *  free energies), counts, iterations, converged, kT }. */
  function wham(windows, opts) {
    opts = opts || {};
    checkUnits(opts.units || 'kcal/mol');
    if (!Array.isArray(windows) || windows.length < 2) throw new Error('WHAM needs at least two windows.');
    const units = opts.units || 'kcal/mol', e = kT(opts.T, units), beta = 1 / e, half = (opts.convention || 'half') !== 'full', period = +opts.period || 0;
    windows.forEach((w, i) => { if (!fin(+w.center) || !fin(+w.k)) throw new Error('Window ' + (i + 1) + ' needs a centre and a force constant.'); });
    const allData = [].concat(...windows.map(w => w.data.map(Number).filter(fin)));
    const bins = Math.max(4, Math.round(opts.bins || 100)), [lo, hi] = period ? (opts.range || [-period / 2, period / 2]) : rangeOf(allData, opts.range), dx = (hi - lo) / bins;
    const x = Array.from({ length: bins }, (_, b) => lo + (b + 0.5) * dx);
    const wrap = d => (period ? d - period * Math.round(d / period) : d);
    const hist = windows.map(w => { const h = new Array(bins).fill(0); for (const v0 of w.data) { const v = +v0; if (!fin(v)) continue; let u = period ? lo + ((v - lo) % period + period) % period : v; if (u < lo || u > hi) continue; h[Math.min(bins - 1, Math.floor((u - lo) / dx))]++; } return h; });
    const N = hist.map(h => h.reduce((a, b) => a + b, 0));
    if (N.some(c => !c)) throw new Error('Window ' + (N.findIndex(c => !c) + 1) + ' has no samples in the range.');
    const counts = x.map((_, b) => hist.reduce((s, h) => s + h[b], 0));
    // bias factors exp(−β W_i(x_b))
    const bias = windows.map(w => x.map(xb => { const d = wrap(xb - +w.center); return Math.exp(-beta * (half ? 0.5 : 1) * +w.k * d * d); }));
    let f = new Array(windows.length).fill(0), P = new Array(bins).fill(0), it = 0, converged = false;
    const tol = opts.tol || 1e-7, maxIter = opts.maxIter || 100000;
    for (; it < maxIter; it++) {
      for (let b = 0; b < bins; b++) {
        let den = 0;
        for (let i = 0; i < windows.length; i++) den += N[i] * bias[i][b] * Math.exp(beta * f[i]);
        P[b] = den > 0 ? counts[b] / den : 0;
      }
      const fn = windows.map((_, i) => { let s = 0; for (let b = 0; b < bins; b++) s += P[b] * bias[i][b]; return -e * Math.log(s); });
      const shift = fn[0];
      let change = 0;
      fn.forEach((v, i) => { fn[i] = v - shift; change = Math.max(change, Math.abs(fn[i] - f[i])); });
      f = fn;
      if (change * beta < tol) { converged = true; it++; break; }
    }
    const tot = P.reduce((a, b) => a + b, 0) * dx;
    P = P.map(p => p / tot);
    let F = P.map(p => (p > 0 ? -e * Math.log(p) : NaN));
    const min = Math.min(...F.filter(fin));
    F = F.map(v => v - min);
    return { x, F, P, f, counts, iterations: it, converged, kT: e, units };
  }

  BP.md = { KB, fes1d, fes2d, blockAverage, wham };
})(typeof window !== 'undefined' ? (window.BP = window.BP || {}) : (globalThis.BP = globalThis.BP || {}));
