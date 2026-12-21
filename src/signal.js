/* BlueMolPlot — signal processing (BP.signal): FFT of any length (radix 2 and Bluestein), spectra with windows, FFT
 * filters, smoothing (adjacent averaging, Savitzky–Golay, median, Gaussian, LOWESS), derivatives and integrals,
 * interpolation (linear, natural cubic spline, Akima, PCHIP), baselines (asymmetric least squares, iterative
 * polynomial, anchor points), peak finding with prominences, widths and areas (as scipy.signal.find_peaks),
 * correlation, convolution, Hilbert envelope and normalisation. All functions take and return plain arrays. */
(function (BP) {
  'use strict';
  const fin = v => typeof v === 'number' && isFinite(v);

  // ---------------------------------------------------------------- FFT
  /** In-place radix-2 FFT (length a power of 2). inverse: no 1/n scaling here. */
  function fft2(re, im, inverse) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const ang = (inverse ? 2 : -2) * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang);
      for (let i = 0; i < n; i += len) {
        let cr = 1, ci = 0;
        for (let k = 0; k < len / 2; k++) {
          const a = i + k, b = a + len / 2, tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
          re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
          const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
        }
      }
    }
  }
  const isPow2 = n => n > 0 && (n & (n - 1)) === 0;
  /** FFT of any length: { re, im } (new arrays). Bluestein's algorithm when n is not a power of 2. */
  function fft(reIn, imIn, inverse) {
    const n = reIn.length;
    if (imIn && imIn.length !== n) throw new Error('The real and imaginary parts have different lengths (' + n + ' and ' + imIn.length + ').');
    const re = Float64Array.from(reIn), im = imIn ? Float64Array.from(imIn) : new Float64Array(n);
    if (n <= 1) return { re, im };
    if (isPow2(n)) { fft2(re, im, inverse); return { re, im }; }
    let m = 1;
    while (m < 2 * n - 1) m <<= 1;
    const s = inverse ? 1 : -1, cr = new Float64Array(n), ci = new Float64Array(n);
    for (let k = 0; k < n; k++) { const a = s * Math.PI * ((k * k) % (2 * n)) / n; cr[k] = Math.cos(a); ci[k] = Math.sin(a); }
    const ar = new Float64Array(m), ai = new Float64Array(m), br = new Float64Array(m), bi = new Float64Array(m);
    for (let k = 0; k < n; k++) { ar[k] = re[k] * cr[k] - im[k] * ci[k]; ai[k] = re[k] * ci[k] + im[k] * cr[k]; }
    br[0] = cr[0]; bi[0] = -ci[0];
    for (let k = 1; k < n; k++) { br[k] = br[m - k] = cr[k]; bi[k] = bi[m - k] = -ci[k]; }
    fft2(ar, ai, false); fft2(br, bi, false);
    for (let k = 0; k < m; k++) { const r = ar[k] * br[k] - ai[k] * bi[k], i = ar[k] * bi[k] + ai[k] * br[k]; ar[k] = r; ai[k] = i; }
    fft2(ar, ai, true);
    for (let k = 0; k < n; k++) { const r = ar[k] / m, i = ai[k] / m; re[k] = r * cr[k] - i * ci[k]; im[k] = r * ci[k] + i * cr[k]; }
    return { re, im };
  }
  /** Inverse FFT with 1/n scaling. */
  function ifft(re, im) { const r = fft(re, im, true), n = re.length; for (let k = 0; k < n; k++) { r.re[k] /= n; r.im[k] /= n; } return r; }

  const WINDOWS = {
    rect: () => 1,
    hann: (k, n) => 0.5 - 0.5 * Math.cos(2 * Math.PI * k / (n - 1)),
    hamming: (k, n) => 0.54 - 0.46 * Math.cos(2 * Math.PI * k / (n - 1)),
    blackman: (k, n) => 0.42 - 0.5 * Math.cos(2 * Math.PI * k / (n - 1)) + 0.08 * Math.cos(4 * Math.PI * k / (n - 1)),
    bartlett: (k, n) => 1 - Math.abs((k - (n - 1) / 2) / ((n - 1) / 2)),
    welch: (k, n) => 1 - Math.pow((k - (n - 1) / 2) / ((n - 1) / 2), 2),
    flattop: (k, n) => { const a = 2 * Math.PI * k / (n - 1); return 0.21557895 - 0.41663158 * Math.cos(a) + 0.277263158 * Math.cos(2 * a) - 0.083578947 * Math.cos(3 * a) + 0.006947368 * Math.cos(4 * a); }
  };
  for (const k of Object.keys(WINDOWS)) { const w = WINDOWS[k]; WINDOWS[k] = (i, n) => (n > 1 ? w(i, n) : 1); }   // a window of one point is 1
  const WINDOW_NAMES = { rect: 'Rectangle (none)', hann: 'Hann', hamming: 'Hamming', blackman: 'Blackman', bartlett: 'Bartlett (triangle)', welch: 'Welch', flattop: 'Flat top' };
  /** Check an option against its allowed values (an unknown value is an error, not silently something else). */
  function oneOf(value, allowed, what) {
    if (!allowed.includes(value)) throw new Error('Unknown ' + what + ' "' + value + '" (' + allowed.join(', ') + ').');
    return value;
  }
  /** Missing values (non-finite) inside a series filled by linear interpolation between their neighbours, so that every
   *  sample keeps its place in time; with `edges`, those before the first and after the last value take the nearest value,
   *  otherwise they are cut off. Returns { v, filled, start }. */
  function fillGaps(y, edges) {
    const a = Array.from(y, t => (fin(t) ? t : NaN));
    let s = 0, e = a.length - 1;
    while (s <= e && isNaN(a[s])) s++;
    while (e >= s && isNaN(a[e])) e--;
    if (s > e) return { v: edges ? a : [], filled: 0, start: 0 };
    let filled = 0;
    for (let i = s + 1; i < e; i++) {
      if (!isNaN(a[i])) continue;
      let j = i;
      while (isNaN(a[j])) j++;
      for (let k = i; k < j; k++) { a[k] = a[i - 1] + (a[j] - a[i - 1]) * (k - i + 1) / (j - i + 1); filled++; }
      i = j;
    }
    if (!edges) return { v: a.slice(s, e + 1), filled, start: s };
    for (let i = 0; i < s; i++) a[i] = a[s];
    for (let i = e + 1; i < a.length; i++) a[i] = a[e];
    return { v: a, filled: filled + s + (a.length - 1 - e), start: 0 };
  }
  /** The sampling interval of x (must be nearly uniform). */
  function interval(x) {
    const n = x.length;
    if (n < 2) return 1;
    const dt = (x[n - 1] - x[0]) / (n - 1);
    for (let i = 1; i < n; i++) if (Math.abs(x[i] - x[i - 1] - dt) > 0.05 * Math.abs(dt) + 1e-12) return { dt, uneven: true };
    return dt;
  }
  /** Amplitude spectrum of a real signal. opts: { window, detrend ('none'|'mean'|'linear'), scaling: 'amplitude'|'power'|'psd'|'db' }.
   *  Returns { f, amp, phase (deg), re, im, dt } for frequencies 0 … Nyquist. */
  function spectrum(y, dt, opts) {
    opts = opts || {};
    // missing values are filled from their neighbours (dropping them would shift every later sample in time)
    const gaps = fillGaps(y, false), v = gaps.v, n = v.length;
    if (n < 4) throw new Error('The FFT needs at least 4 points.');
    if (!(dt > 0 && dt < Infinity)) throw new Error('The sampling interval must be a positive number.');
    oneOf(opts.window || 'hann', Object.keys(WINDOWS), 'window');
    oneOf(opts.detrend || 'mean', ['none', 'mean', 'linear'], 'detrending');
    oneOf(opts.scaling || 'amplitude', ['amplitude', 'power', 'psd', 'db'], 'scaling');
    if (opts.detrend === 'linear') { const xs = v.map((_, i) => i), mx = (n - 1) / 2, my = v.reduce((a, b) => a + b, 0) / n; let sxy = 0, sxx = 0; xs.forEach((xi, i) => { sxy += (xi - mx) * (v[i] - my); sxx += (xi - mx) ** 2; }); const b = sxy / sxx; for (let i = 0; i < n; i++) v[i] -= my + b * (i - mx); }
    else if (opts.detrend !== 'none') { const m = v.reduce((a, b) => a + b, 0) / n; for (let i = 0; i < n; i++) v[i] -= m; }
    const W = WINDOWS[opts.window || 'hann'];
    let wsum = 0, w2 = 0;
    for (let k = 0; k < n; k++) { const w = W(k, n); v[k] *= w; wsum += w; w2 += w * w; }
    const F = fft(v), half = Math.floor(n / 2) + 1, f = [], amp = [], phase = [];
    for (let k = 0; k < half; k++) {
      const mag = Math.hypot(F.re[k], F.im[k]), one = k === 0 || (n % 2 === 0 && k === n / 2) ? 1 : 2;
      let a = one * mag / wsum;   // amplitude of a sine at this frequency
      if (opts.scaling === 'power') a = a * a / (one === 2 ? 2 : 1);
      else if (opts.scaling === 'psd') a = one * mag * mag / (w2 / dt);
      else if (opts.scaling === 'db') a = 20 * Math.log10(Math.max(a, 1e-300));
      f.push(k / (n * dt)); amp.push(a); phase.push(Math.atan2(F.im[k], F.re[k]) * 180 / Math.PI);
    }
    return { f, amp, phase, re: F.re, im: F.im, dt, n, filled: gaps.filled };
  }
  /** Zero-phase FFT filter. opts: { type: 'low'|'high'|'band'|'stop', f1, f2 (cut-offs, 1/x units), smooth (taper width as a
   *  fraction of the cut-off; 0: ideal brick wall) }. */
  function fftFilter(y, dt, opts) {
    opts = opts || {};
    const t = oneOf(opts.type || 'low', ['low', 'high', 'band', 'stop'], 'filter type'), two = t === 'band' || t === 'stop';
    const f1 = +opts.f1, f2 = +opts.f2, tw = opts.smooth === undefined ? 0 : +opts.smooth;
    if (!(f1 >= 0 && f1 < Infinity) || (two && !(f2 >= 0 && f2 < Infinity))) throw new Error(two ? 'Both cut-off frequencies must be numbers of zero or more.' : 'The cut-off frequency must be a number of zero or more.');
    if (!(dt > 0 && dt < Infinity)) throw new Error('The sampling interval must be a positive number.');
    // missing values: filled for the filter (from their neighbours) and missing again in the result
    const miss = Array.from(y, v => !fin(v));
    if (miss.every(Boolean)) return Array.from(y, () => NaN);
    const v = fillGaps(y, true).v, n = v.length, m = v.reduce((a, b) => a + b, 0) / n, F = fft(v.map(u => u - m));
    const lo = Math.min(f1, f2), hi = Math.max(f1, f2);
    const step = (f, c, up) => { if (!(tw > 0) || c === 0) return up ? (f >= c ? 1 : 0) : (f <= c ? 1 : 0); const w = c * tw, z = (f - c) / w; const s = z <= -1 ? 0 : z >= 1 ? 1 : 0.5 + 0.5 * Math.sin(z * Math.PI / 2); return up ? s : 1 - s; };
    const gain = f => (t === 'low' ? step(f, f1, false) : t === 'high' ? step(f, f1, true) : t === 'band' ? step(f, lo, true) * step(f, hi, false) : 1 - step(f, lo, true) * step(f, hi, false));
    for (let k = 0; k < n; k++) { const g = gain(Math.min(k, n - k) / (n * dt)); F.re[k] *= g; F.im[k] *= g; }
    // the mean is frequency 0: it passes exactly as the filter passes frequency 0 (kept by a band from 0, removed by a
    // stop band from 0)
    const g0 = gain(0), r = ifft(F.re, F.im);
    return Array.from(r.re, (u, i) => (miss[i] ? NaN : u + g0 * m));
  }

  // ---------------------------------------------------------------- smoothing
  /** Adjacent averaging over `win` points (centred; an even window has one point more before than after; the window
   *  shrinks at the ends). Missing values are skipped. */
  function movingAverage(y, win) {
    const w = Number(win);
    if (!Number.isInteger(w) || w < 1) throw new Error('The averaging window must be a whole number of points, at least 1 (not ' + win + ').');
    const before = Math.floor(w / 2), after = w - 1 - before, n = y.length, out = new Array(n);
    for (let i = 0; i < n; i++) { let s = 0, c = 0; for (let k = Math.max(0, i - before); k <= Math.min(n - 1, i + after); k++) if (fin(y[k])) { s += y[k]; c++; } out[i] = c ? s / c : NaN; }
    return out;
  }
  /** Savitzky–Golay coefficients (as scipy.signal.savgol_coeffs with use='dot'). */
  function savgolCoeffs(win, order, deriv, delta) {
    const h = (win - 1) / 2, A = [];
    for (let i = 0; i < win; i++) { const row = []; for (let j = 0; j <= order; j++) row.push(Math.pow(i - h, j)); A.push(row); }
    const AtA = Array.from({ length: order + 1 }, (_, a) => Array.from({ length: order + 1 }, (_, b) => A.reduce((s, r) => s + r[a] * r[b], 0)));
    const inv = BP.fit.inverse(AtA), d = deriv || 0;
    let fact = 1;
    for (let k = 2; k <= d; k++) fact *= k;
    return A.map(r => fact * inv[d].reduce((s, v, j) => s + v * r[j], 0) / Math.pow(delta || 1, d));
  }
  /** Savitzky–Golay smoothing (or derivative) with polynomial fits at the ends (scipy's mode='interp'). */
  function savgol(y, win, order, deriv, delta) {
    win = Number(win); order = Number(order); deriv = deriv === undefined || deriv === null ? 0 : Number(deriv); delta = delta === undefined || delta === null ? 1 : Number(delta);
    if (!Number.isInteger(win) || win < 3 || win % 2 === 0) throw new Error('The Savitzky–Golay window must be an odd number of points, at least 3 (not ' + win + ').');
    if (!Number.isInteger(order) || order < 0 || order >= win) throw new Error('The polynomial order must be a whole number smaller than the window (' + win + ').');
    if (!Number.isInteger(deriv) || deriv < 0 || deriv > order) throw new Error('The derivative order must be a whole number no larger than the polynomial order (' + order + ').');
    if (!(delta !== 0 && isFinite(delta))) throw new Error('The point spacing must be a number other than zero.');
    const n = y.length;
    if (n < win) throw new Error('Savitzky–Golay needs at least ' + win + ' points (the window).');
    const c = savgolCoeffs(win, order, deriv, delta), h = (win - 1) / 2, out = new Array(n);
    for (let i = h; i < n - h; i++) { let s = 0; for (let k = 0; k < win; k++) s += c[k] * y[i - h + k]; out[i] = s; }
    // the ends: a polynomial fitted to the first (last) window, and its derivative
    const edgeFit = (start, idx) => {
      const xs = [], ys = [];
      for (let k = 0; k < win; k++) { xs.push(k); ys.push(y[start + k]); }
      const p = BP.stats.lstsq(xs.map(v => { const r = [1]; for (let j = 1; j <= order; j++) r.push(r[j - 1] * v); return r; }), ys).beta;
      for (const i of idx) {
        const t = i - start;
        let s = 0;
        for (let j = deriv || 0; j <= order; j++) { let f = 1; for (let q = 0; q < (deriv || 0); q++) f *= j - q; s += p[j] * f * Math.pow(t, j - (deriv || 0)); }
        out[i] = s / Math.pow(delta || 1, deriv || 0);
      }
    };
    edgeFit(0, Array.from({ length: h }, (_, k) => k));
    edgeFit(n - win, Array.from({ length: h }, (_, k) => n - h + k));
    return out;
  }
  /** Median filter over `win` points (scipy.signal.medfilt: zero padding at the ends). */
  function median(y, win) {
    win = Math.max(1, win | 0); if (win % 2 === 0) win++;
    const h = (win - 1) / 2, n = y.length, out = new Array(n);
    for (let i = 0; i < n; i++) { const w = []; for (let k = i - h; k <= i + h; k++) w.push(k < 0 || k >= n ? 0 : y[k]); w.sort((a, b) => a - b); out[i] = w[h]; }
    return out;
  }
  /** Gaussian smoothing with a standard deviation of `sigma` points. */
  function gaussian(y, sigma) {
    sigma = Number(sigma);
    if (!(sigma > 0 && sigma < Infinity)) throw new Error('The Gaussian width σ must be a positive number of points.');
    const n = y.length, h = Math.max(1, Math.min(n, Math.ceil(3 * sigma))), out = new Array(n), w = [];   // no wider than the data
    for (let k = -h; k <= h; k++) w.push(Math.exp(-0.5 * (k / sigma) ** 2));
    for (let i = 0; i < n; i++) { let s = 0, c = 0; for (let k = -h; k <= h; k++) { const j = i + k; if (j >= 0 && j < n && fin(y[j])) { s += w[k + h] * y[j]; c += w[k + h]; } } out[i] = c ? s / c : NaN; }
    return out;
  }
  /** LOWESS: locally weighted linear regression with tricube weights over a fraction `frac` of the points, with
   *  `iters` robustness iterations (bisquare). */
  function lowess(x, y, frac, iters) {
    const n = x.length, r = Math.max(2, Math.min(n, Math.ceil((frac || 0.3) * n))), out = new Array(n);
    const idx = x.map((_, i) => i).sort((a, b) => x[a] - x[b]), xs = idx.map(i => x[i]), ys = idx.map(i => y[i]);
    let rw = new Array(n).fill(1);
    for (let it = 0; it <= (iters === undefined ? 2 : iters); it++) {
      const fit = new Array(n);
      for (let i = 0; i < n; i++) {
        let lo = Math.max(0, i - r + 1), hi = lo + r - 1;
        if (hi >= n) { hi = n - 1; lo = n - r; }
        while (lo > 0 && xs[i] - xs[lo - 1] < xs[hi] - xs[i]) { lo--; hi--; }
        while (hi < n - 1 && xs[hi + 1] - xs[i] < xs[i] - xs[lo]) { lo++; hi++; }
        const dmax = Math.max(xs[i] - xs[lo], xs[hi] - xs[i]) * 1.000001 || 1;
        let sw = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
        for (let k = lo; k <= hi; k++) { const u = Math.abs(xs[k] - xs[i]) / dmax, w = Math.pow(1 - u * u * u, 3) * rw[k]; sw += w; sx += w * xs[k]; sy += w * ys[k]; sxx += w * xs[k] * xs[k]; sxy += w * xs[k] * ys[k]; }
        const den = sw * sxx - sx * sx;
        fit[i] = Math.abs(den) > 1e-12 * sw * sxx ? (sy * sxx - sx * sxy + (sw * sxy - sx * sy) * xs[i]) / den : sy / sw;
      }
      for (let i = 0; i < n; i++) out[idx[i]] = fit[i];
      // robustness weights (bisquare) on 6 × the median absolute residual; when more than half of the points are fitted
      // exactly that median is 0, and the mean absolute residual takes its place (a perfect fit needs no weights)
      const res = ys.map((v, i) => Math.abs(v - fit[i]));
      let med = res.slice().sort((a, b) => a - b)[Math.floor(n / 2)];
      if (!(med > 0)) { med = res.reduce((a, e) => a + e, 0) / n; if (!(med > 0)) break; }
      rw = res.map(e => { const u = e / (6 * med); return u < 1 ? (1 - u * u) ** 2 : 0; });
    }
    return out;
  }

  // ---------------------------------------------------------------- calculus
  /** dy/dx (as numpy.gradient: second-order central differences inside, one-sided at the ends; uneven x allowed). */
  function derivative(x, y) {
    const n = y.length, d = new Array(n);
    if (n < 2) return d.fill(NaN);
    d[0] = (y[1] - y[0]) / (x[1] - x[0]); d[n - 1] = (y[n - 1] - y[n - 2]) / (x[n - 1] - x[n - 2]);
    for (let i = 1; i < n - 1; i++) { const h1 = x[i] - x[i - 1], h2 = x[i + 1] - x[i]; d[i] = (h1 * h1 * y[i + 1] - h2 * h2 * y[i - 1] + (h2 * h2 - h1 * h1) * y[i]) / (h1 * h2 * (h1 + h2)); }
    return d;
  }
  /** Running integral by the trapezoid rule, starting at 0. */
  function cumtrapz(x, y) { const n = y.length, out = new Array(n); if (!n) return out; out[0] = 0; for (let i = 1; i < n; i++) out[i] = out[i - 1] + (x[i] - x[i - 1]) * (y[i] + y[i - 1]) / 2; return out; }
  /** Area under y(x) between a and b (trapezoid rule on the points, interpolated at the ends). */
  function area(x, y, a, b) {
    // between a and b; with one of them only, from a to the end or from the start to b
    const has = v => typeof v === 'number' && v === v;
    let lo = -Infinity, hi = Infinity;
    if (has(a) && has(b)) { lo = Math.min(a, b); hi = Math.max(a, b); } else if (has(a)) lo = a; else if (has(b)) hi = b;
    let s = 0;
    for (let i = 1; i < x.length; i++) {
      let x0 = x[i - 1], x1 = x[i], y0 = y[i - 1], y1 = y[i];
      if (!fin(y0) || !fin(y1)) continue;
      if (x1 < x0) { [x0, x1] = [x1, x0]; [y0, y1] = [y1, y0]; }
      const c0 = Math.max(x0, lo), c1 = Math.min(x1, hi);
      if (c1 <= c0) continue;
      const at = t => y0 + (y1 - y0) * (t - x0) / ((x1 - x0) || 1);
      s += (c1 - c0) * (at(c0) + at(c1)) / 2;
    }
    return s;
  }

  // ---------------------------------------------------------------- interpolation
  function prepare(x, y) {
    const idx = []; for (let i = 0; i < Math.min(x.length, y.length); i++) if (fin(x[i]) && fin(y[i])) idx.push(i);
    idx.sort((a, b) => x[a] - x[b]);
    // repeated x values: the mean of their y values
    const X = [], sum = [], cnt = [];
    for (const i of idx) { if (X.length && x[i] === X[X.length - 1]) { sum[sum.length - 1] += y[i]; cnt[cnt.length - 1]++; continue; } X.push(x[i]); sum.push(y[i]); cnt.push(1); }
    return { X, Y: sum.map((v, k) => v / cnt[k]) };
  }
  const locate = (X, v) => { let lo = 0, hi = X.length - 1; if (v <= X[0]) return 0; if (v >= X[hi]) return hi - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (X[m] <= v) lo = m; else hi = m; } return lo; };
  function hermite(X, Y, D, v) {
    const k = locate(X, v), h = X[k + 1] - X[k], t = (v - X[k]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * Y[k] + (t3 - 2 * t2 + t) * h * D[k] + (-2 * t3 + 3 * t2) * Y[k + 1] + (t3 - t2) * h * D[k + 1];
  }
  function splineM(X, Y) {   // natural cubic spline: second derivatives
    const n = X.length, M = new Array(n).fill(0);
    if (n < 3) return M;
    const a = new Array(n).fill(0), b = new Array(n).fill(0), c = new Array(n).fill(0), r = new Array(n).fill(0);
    b[0] = 1; b[n - 1] = 1;
    for (let i = 1; i < n - 1; i++) { const h0 = X[i] - X[i - 1], h1 = X[i + 1] - X[i]; a[i] = h0; b[i] = 2 * (h0 + h1); c[i] = h1; r[i] = 6 * ((Y[i + 1] - Y[i]) / h1 - (Y[i] - Y[i - 1]) / h0); }
    for (let i = 1; i < n; i++) { const m = a[i] / b[i - 1]; b[i] -= m * c[i - 1]; r[i] -= m * r[i - 1]; }
    M[n - 1] = r[n - 1] / b[n - 1];
    for (let i = n - 2; i >= 0; i--) M[i] = (r[i] - c[i] * M[i + 1]) / b[i];
    return M;
  }
  function akimaD(X, Y) {
    const n = X.length, m = new Array(n + 3);
    for (let i = 0; i < n - 1; i++) m[i + 2] = (Y[i + 1] - Y[i]) / (X[i + 1] - X[i]);
    m[1] = 2 * m[2] - m[3]; m[0] = 2 * m[1] - m[2]; m[n + 1] = 2 * m[n] - m[n - 1]; m[n + 2] = 2 * m[n + 1] - m[n];
    const D = new Array(n);
    for (let i = 0; i < n; i++) {
      const w1 = Math.abs(m[i + 3] - m[i + 2]), w2 = Math.abs(m[i + 1] - m[i]);
      D[i] = w1 + w2 > 1e-9 * (Math.abs(m[i + 1]) + Math.abs(m[i + 2]) + 1e-300) ? (w1 * m[i + 1] + w2 * m[i + 2]) / (w1 + w2) : (m[i + 1] + m[i + 2]) / 2;
    }
    return D;
  }
  function pchipD(X, Y) {
    const n = X.length, h = [], m = [], D = new Array(n).fill(0);
    for (let i = 0; i < n - 1; i++) { h.push(X[i + 1] - X[i]); m.push((Y[i + 1] - Y[i]) / h[i]); }
    if (n === 2) { D[0] = D[1] = m[0]; return D; }
    for (let k = 1; k < n - 1; k++) {
      if (m[k - 1] * m[k] <= 0) { D[k] = 0; continue; }
      const w1 = 2 * h[k] + h[k - 1], w2 = h[k] + 2 * h[k - 1];
      D[k] = (w1 + w2) / (w1 / m[k - 1] + w2 / m[k]);
    }
    const edgeD = (h0, h1, m0, m1) => { let d = ((2 * h0 + h1) * m0 - h0 * m1) / (h0 + h1); if (Math.sign(d) !== Math.sign(m0)) d = 0; else if (Math.sign(m0) !== Math.sign(m1) && Math.abs(d) > Math.abs(3 * m0)) d = 3 * m0; return d; };
    D[0] = edgeD(h[0], h[1], m[0], m[1]);
    D[n - 1] = edgeD(h[n - 2], h[n - 3], m[n - 2], m[n - 3]);
    return D;
  }
  /** Interpolate y(x) at xi. method: 'linear' | 'spline' (natural cubic) | 'akima' | 'pchip' | 'nearest' | 'previous'.
   *  Outside the data: extrapolated for 'linear' and 'spline' when opts.extrapolate, otherwise NaN. */
  function interpolate(x, y, xi, method, opts) {
    oneOf(method || 'linear', ['linear', 'spline', 'akima', 'pchip', 'nearest', 'previous'], 'interpolation method');
    const { X, Y } = prepare(x, y), n = X.length, ext = opts && opts.extrapolate;
    if (n < 2) throw new Error('Interpolation needs at least 2 points.');
    const meth = method === 'spline' && n < 3 ? 'linear' : method === 'akima' && n < 3 ? 'linear' : method || 'linear';
    const M = meth === 'spline' ? splineM(X, Y) : null, D = meth === 'akima' ? akimaD(X, Y) : meth === 'pchip' ? pchipD(X, Y) : null;
    return Array.from(xi, v => {
      if (!fin(v)) return NaN;
      if ((v < X[0] || v > X[n - 1]) && !ext) return NaN;
      const k = locate(X, v);
      if (meth === 'nearest') return v - X[k] < X[k + 1] - v ? Y[k] : Y[k + 1];
      if (meth === 'previous') return v >= X[k + 1] ? Y[k + 1] : Y[k];
      if (meth === 'spline') { const h = X[k + 1] - X[k], a = (X[k + 1] - v) / h, b = (v - X[k]) / h; return a * Y[k] + b * Y[k + 1] + ((a * a * a - a) * M[k] + (b * b * b - b) * M[k + 1]) * h * h / 6; }
      if (D) return hermite(X, Y, D, v);
      return Y[k] + (Y[k + 1] - Y[k]) * (v - X[k]) / (X[k + 1] - X[k]);
    });
  }
  /** n evenly spaced points from xmin to xmax with interpolated y. */
  function resample(x, y, n, method, lo, hi) {
    const { X } = prepare(x, y), a = lo === undefined ? X[0] : lo, b = hi === undefined ? X[X.length - 1] : hi, xi = [];
    for (let k = 0; k < n; k++) xi.push(a + (b - a) * k / Math.max(1, n - 1));
    return { x: xi, y: interpolate(x, y, xi, method) };
  }

  // ---------------------------------------------------------------- baselines
  /** Solve the symmetric pentadiagonal system with diagonals d0 (main), d1 (first sub), d2 (second sub) for b. */
  function solvePenta(a0, a1, a2, b) {
    const n = a0.length, d = new Float64Array(n), l1 = new Float64Array(n), l2 = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      if (i >= 2) l2[i] = a2[i] / d[i - 2];
      if (i >= 1) l1[i] = (a1[i] - (i >= 2 ? l2[i] * l1[i - 1] * d[i - 2] : 0)) / d[i - 1];
      d[i] = a0[i] - (i >= 1 ? l1[i] * l1[i] * d[i - 1] : 0) - (i >= 2 ? l2[i] * l2[i] * d[i - 2] : 0);
    }
    const u = new Float64Array(n);
    for (let i = 0; i < n; i++) u[i] = b[i] - (i >= 1 ? l1[i] * u[i - 1] : 0) - (i >= 2 ? l2[i] * u[i - 2] : 0);
    const z = new Float64Array(n);
    for (let i = n - 1; i >= 0; i--) z[i] = u[i] / d[i] - (i + 1 < n ? l1[i + 1] * z[i + 1] : 0) - (i + 2 < n ? l2[i + 2] * z[i + 2] : 0);
    return z;
  }
  /** Asymmetric least squares baseline (Eilers and Boelens): smoothness lambda, asymmetry p. */
  function baselineALS(y, opts) {
    opts = opts || {};
    const given = v => v !== undefined && v !== null && v !== '';
    const n = y.length, lam = given(opts.lambda) ? Number(opts.lambda) : 1e5, p = given(opts.p) ? Number(opts.p) : 0.01, iters = given(opts.iterations) ? Number(opts.iterations) : 10;
    if (!(lam >= 0 && lam < Infinity)) throw new Error('The smoothness λ must be a number of zero or more.');
    if (!(p > 0 && p < 1)) throw new Error('The asymmetry p must be between 0 and 1.');
    if (!Number.isInteger(iters) || iters < 1) throw new Error('The number of iterations must be a whole number, at least 1.');
    if (n < 5) return y.slice();
    const dd0 = new Float64Array(n), dd1 = new Float64Array(n), dd2 = new Float64Array(n);
    for (let j = 0; j < n; j++) dd0[j] = j === 0 || j === n - 1 ? 1 : j === 1 || j === n - 2 ? 5 : 6;
    for (let j = 1; j < n; j++) dd1[j] = j === 1 || j === n - 1 ? -2 : -4;
    for (let j = 2; j < n; j++) dd2[j] = 1;
    let w = new Float64Array(n).fill(1), z = null;
    for (let it = 0; it < iters; it++) {
      const a0 = new Float64Array(n), a1 = new Float64Array(n), a2 = new Float64Array(n), b = new Float64Array(n);
      for (let j = 0; j < n; j++) { a0[j] = w[j] + lam * dd0[j]; a1[j] = lam * dd1[j]; a2[j] = lam * dd2[j]; b[j] = w[j] * y[j]; }
      z = solvePenta(a0, a1, a2, b);
      let changed = 0;
      for (let j = 0; j < n; j++) { const nw = y[j] > z[j] ? p : 1 - p; if (nw !== w[j]) changed++; w[j] = nw; }
      if (!changed) break;
    }
    return Array.from(z);
  }
  /** Iterative polynomial baseline (modified polyfit): fit, clip the data to the fit, repeat. */
  function baselinePoly(x, y, order, iters) {
    let cur = y.slice(), base = null;
    for (let it = 0; it < (iters || 50); it++) {
      const f = BP.fit.polynomial(x, cur, order || 3), next = x.map(f.f);
      base = next;
      let change = 0;
      for (let i = 0; i < cur.length; i++) { const v = Math.min(cur[i], next[i]); change += Math.abs(v - cur[i]); cur[i] = v; }
      if (change < 1e-9 * cur.reduce((s, v) => s + Math.abs(v), 0)) break;
    }
    return base;
  }
  /** Baseline through anchor points (x values; y is taken from the data, averaged over `avg` neighbours). */
  function baselineAnchors(x, y, anchors, method, avg) {
    const ax = [], ay = [], h = Math.max(0, (avg | 0) >> 1);
    for (const a of anchors) {
      let best = 0;
      for (let i = 1; i < x.length; i++) if (Math.abs(x[i] - a) < Math.abs(x[best] - a)) best = i;
      let s = 0, c = 0;
      for (let k = Math.max(0, best - h); k <= Math.min(x.length - 1, best + h); k++) if (fin(y[k])) { s += y[k]; c++; }
      ax.push(x[best]); ay.push(c ? s / c : y[best]);
    }
    if (ax.length === 1) return x.map(() => ay[0]);
    return interpolate(ax, ay, x, method || 'linear', { extrapolate: true });
  }

  // ---------------------------------------------------------------- peaks
  /** Local maxima (flat tops: the middle), as scipy's _local_maxima_1d. */
  function localMaxima(y) {
    const out = [], n = y.length;
    let i = 1;
    while (i < n - 1) {
      if (y[i - 1] < y[i]) {
        let ahead = i + 1;
        while (ahead < n - 1 && y[ahead] === y[i]) ahead++;
        if (y[ahead] < y[i]) { out.push((i + ahead - 1) >> 1); i = ahead; continue; }
      }
      i++;
    }
    return out;
  }
  /** Find peaks (or valleys with sign −1). opts: { sign, minHeight, minProminence, minDistance (x units), minWidth (x units),
   *  relHeight (0.5: FWHM), max (keep the most prominent) }. Returns [{ i, x, y, prominence, leftBase, rightBase,
   *  width, left, right (x where the peak crosses half its prominence), height (y − baseline), area }]. */
  function findPeaks(x, y, opts) {
    opts = opts || {};
    // a missing value is a break in the data (NaN): no point next to one counts as a peak, and the search for a peak's
    // bases stops there
    const sg = opts.sign < 0 ? -1 : 1, n = y.length, v = Array.from(y, t => (fin(t) ? sg * t : NaN));
    let peaks = localMaxima(v);
    if (opts.minHeight !== undefined && opts.minHeight !== null && opts.minHeight !== '') peaks = peaks.filter(i => v[i] >= sg * opts.minHeight);
    const dx = n > 1 ? Math.abs(x[n - 1] - x[0]) / (n - 1) : 1;
    if (opts.minDistance > 0) {
      const dist = Math.max(1, Math.round(opts.minDistance / dx)), keep = new Array(peaks.length).fill(true);
      const order = peaks.map((_, k) => k).sort((a, b) => v[peaks[b]] - v[peaks[a]]);
      for (const k of order) {
        if (!keep[k]) continue;
        for (let j = k - 1; j >= 0 && peaks[k] - peaks[j] < dist; j--) keep[j] = false;
        for (let j = k + 1; j < peaks.length && peaks[j] - peaks[k] < dist; j++) keep[j] = false;
      }
      peaks = peaks.filter((_, k) => keep[k]);
    }
    const rel = opts.relHeight === undefined ? 0.5 : opts.relHeight;
    const xAt = f => { const i = Math.floor(f), t = f - i; return i + 1 < n ? x[i] + (x[i + 1] - x[i]) * t : x[n - 1]; };
    let out = peaks.map(i => {
      // prominence: the lowest point on each side before a higher peak
      let lmin = v[i], lb = i;
      for (let k = i - 1; k >= 0 && v[k] <= v[i]; k--) if (v[k] < lmin) { lmin = v[k]; lb = k; }
      let rmin = v[i], rb = i;
      for (let k = i + 1; k < n && v[k] <= v[i]; k++) if (v[k] < rmin) { rmin = v[k]; rb = k; }
      const prom = v[i] - Math.max(lmin, rmin), h = v[i] - prom * rel;
      // width at h, interpolated, inside the bases
      let k = i;
      while (k > lb && v[k] > h) k--;
      const left = v[k] < h ? k + (h - v[k]) / (v[k + 1] - v[k]) : k;
      k = i;
      while (k < rb && v[k] > h) k++;
      const right = v[k] < h ? k - (h - v[k]) / (v[k - 1] - v[k]) : k;
      // area above the straight line between the bases
      let ar = 0;
      const base = t => sg * (v[lb] + (v[rb] - v[lb]) * (x[t] - x[lb]) / ((x[rb] - x[lb]) || 1));
      for (let t = lb + 1; t <= rb; t++) ar += (x[t] - x[t - 1]) * ((sg * v[t] - base(t)) + (sg * v[t - 1] - base(t - 1))) / 2;
      // x may decrease (wavenumbers): the area does not change sign, and left and right are the smaller and larger x
      const xl = xAt(left), xr = xAt(right), dir = x[rb] >= x[lb] ? 1 : -1;
      return { i, x: x[i], y: y[i], prominence: prom, leftBase: lb, rightBase: rb, widthPts: right - left, leftIp: left, rightIp: right, left: Math.min(xl, xr), right: Math.max(xl, xr), width: Math.abs(xr - xl), height: sg * (v[i] - (v[lb] + (v[rb] - v[lb]) * (x[i] - x[lb]) / ((x[rb] - x[lb]) || 1))), area: sg * ar * dir };
    });
    if (opts.minProminence > 0) out = out.filter(p => p.prominence >= opts.minProminence);
    if (opts.minWidth > 0) out = out.filter(p => p.width >= opts.minWidth);
    if (opts.max > 0 && out.length > opts.max) out = out.slice().sort((a, b) => b.prominence - a.prominence).slice(0, opts.max).sort((a, b) => a.i - b.i);
    return out;
  }

  // ---------------------------------------------------------------- correlation, convolution, envelope
  function convolve(a, b) {
    const n = a.length + b.length - 1;
    if (a.length * b.length < 4096) { const out = new Array(n).fill(0); for (let i = 0; i < a.length; i++) for (let j = 0; j < b.length; j++) out[i + j] += a[i] * b[j]; return out; }
    let m = 1; while (m < n) m <<= 1;
    const ar = new Float64Array(m), br = new Float64Array(m);
    ar.set(a); br.set(b);
    const A = fft(ar), B = fft(br), re = new Float64Array(m), im = new Float64Array(m);
    for (let k = 0; k < m; k++) { re[k] = A.re[k] * B.re[k] - A.im[k] * B.im[k]; im[k] = A.re[k] * B.im[k] + A.im[k] * B.re[k]; }
    return Array.from(ifft(re, im).re.slice(0, n));
  }
  /** Cross-correlation as numpy.correlate(a, b, 'full'): lags −(len(b)−1) … len(a)−1. */
  function correlate(a, b) { return convolve(a, Array.from(b).reverse()); }
  /** Normalised autocorrelation for lags 0 … maxLag. */
  function autocorrelation(y, maxLag) {
    // missing values inside the series count as the mean (they add nothing to the sums) so that the lags stay aligned;
    // missing values at the ends are cut off
    const g = Array.from(y, t => (fin(t) ? t : NaN));
    let s0 = 0, e0 = g.length - 1;
    while (s0 <= e0 && isNaN(g[s0])) s0++;
    while (e0 >= s0 && isNaN(g[e0])) e0--;
    const v = g.slice(s0, e0 + 1), f = v.filter(t => !isNaN(t)), n = v.length, m = f.reduce((s, t) => s + t, 0) / f.length, d = v.map(t => (isNaN(t) ? 0 : t - m)), c0 = d.reduce((s, t) => s + t * t, 0), out = [];
    for (let L = 0; L <= Math.min(maxLag === undefined ? n - 1 : maxLag, n - 1); L++) { let s = 0; for (let i = 0; i + L < n; i++) s += d[i] * d[i + L]; out.push(s / c0); }
    return out;
  }
  /** Envelope (magnitude of the analytic signal, by the Hilbert transform). */
  function envelope(y) {
    const n = y.length, F = fft(y), h = new Float64Array(n);
    h[0] = 1;
    if (n % 2 === 0) { h[n / 2] = 1; for (let k = 1; k < n / 2; k++) h[k] = 2; } else for (let k = 1; k < (n + 1) / 2; k++) h[k] = 2;
    for (let k = 0; k < n; k++) { F.re[k] *= h[k]; F.im[k] *= h[k]; }
    const z = ifft(F.re, F.im);
    return Array.from(z.re, (r, k) => Math.hypot(r, z.im[k]));
  }
  /** Normalise: 'max' (largest |y| = 1), 'range' (0 … 1), 'zscore', 'area' (area 1), 'first' (first value 1). */
  function normalize(x, y, method) {
    oneOf(method || 'max', ['max', 'range', 'zscore', 'area', 'first'], 'normalisation');
    const v = Array.from(y), f = v.filter(fin);
    if (!f.length) return v;
    let lo = Infinity, hi = -Infinity, amax = 0;
    for (const t of f) { if (t < lo) lo = t; if (t > hi) hi = t; if (Math.abs(t) > amax) amax = Math.abs(t); }
    if (method === 'range') return v.map(t => (t - lo) / ((hi - lo) || 1));
    if (method === 'zscore') { const m = f.reduce((a, b) => a + b, 0) / f.length, s = Math.sqrt(f.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, f.length - 1)) || 1; return v.map(t => (t - m) / s); }
    if (method === 'area') { const A = area(x, v) || 1; return v.map(t => t / A); }
    if (method === 'first') { const a = f[0] || 1; return v.map(t => t / a); }
    const mx = amax || 1;
    return v.map(t => t / mx);
  }
  /** Unwrap a phase (degrees). */
  function unwrap(ph) { if (!ph.length) return []; const out = [ph[0]]; let off = 0; for (let i = 1; i < ph.length; i++) { const d = ph[i] - ph[i - 1]; if (d > 180) off -= 360; else if (d < -180) off += 360; out.push(ph[i] + off); } return out; }

  BP.signal = { fft, ifft, WINDOWS, WINDOW_NAMES, interval, spectrum, fftFilter, movingAverage, savgolCoeffs, savgol, median, gaussian, lowess, derivative, cumtrapz, area,
    interpolate, resample, solvePenta, baselineALS, baselinePoly, baselineAnchors, localMaxima, findPeaks, convolve, correlate, autocorrelation, envelope, normalize, unwrap };
})(typeof window !== 'undefined' ? (window.BP = window.BP || {}) : (globalThis.BP = globalThis.BP || {}));
