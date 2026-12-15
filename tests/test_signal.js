/* Signal processing against NumPy and SciPy references. */
const { load, check, near, throws, done, fixture } = require('./harness');
const BP = load('util', 'formula', 'stats', 'fit', 'signal');
const S = BP.signal, R = JSON.parse(fixture('expected_signal.json'));
const close = (a, b, tol) => a.length === b.length && a.every((v, i) => near(v, b[i], tol));
const maxErr = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
for (const n of [8, 12, 7]) { const r = R['fft' + n], F = S.fft(r.in); check('fft ' + n, close(Array.from(F.re), r.re, 1e-12) && close(Array.from(F.im), r.im, 1e-12), maxErr(Array.from(F.re), r.re)); const back = S.ifft(F.re, F.im); check('ifft ' + n, close(Array.from(back.re), r.in, 1e-12)); }
check('savgol coeffs', close(S.savgolCoeffs(7, 2), R.savgol_coeffs_7_2, 1e-12), S.savgolCoeffs(7, 2));
check('savgol filter', close(S.savgol(R.y, 11, 3), R.savgol_11_3, 1e-9), maxErr(S.savgol(R.y, 11, 3), R.savgol_11_3));
const dx = R.x[1] - R.x[0];
check('savgol derivative', close(S.savgol(R.y, 11, 3, 1, dx), R.savgol_11_3_d1, 1e-8), maxErr(S.savgol(R.y, 11, 3, 1, dx), R.savgol_11_3_d1));
check('median filter', close(S.median(R.y, 5), R.median_5, 1e-12));
check('gradient', close(S.derivative(R.x, R.y), R.gradient, 1e-10));
check('cumulative trapezoid', close(S.cumtrapz(R.x, R.y), R.cumtrapz, 1e-10));
check('area', near(S.area(R.x, R.y), R.cumtrapz[R.cumtrapz.length - 1], 1e-12) && near(S.area([0, 1, 2], [0, 1, 0], 0.5, 1.5), 0.75, 1e-12));
const I = R.interp;
for (const m of ['linear', 'spline', 'akima', 'pchip']) check('interpolate ' + m, close(S.interpolate(I.x, I.y, I.xi, m), I[m], 1e-10), maxErr(S.interpolate(I.x, I.y, I.xi, m), I[m]));
const P = R.peaks, pk = S.findPeaks(P.x, P.y, { minProminence: 0.5 });
check('peaks found', pk.map(p => p.i).join() === P.idx.join(), [pk.map(p => p.i), P.idx]);
check('prominences', close(pk.map(p => p.prominence), P.prom, 1e-9) && pk.map(p => p.leftBase).join() === P.lb.join() && pk.map(p => p.rightBase).join() === P.rb.join(), [pk.map(p => p.prominence), P.prom]);
check('widths', close(pk.map(p => p.widthPts), P.widths, 1e-9) && close(pk.map(p => p.leftIp), P.left_ips, 1e-9), [pk.map(p => p.widthPts), P.widths]);
check('peaks with distance', S.findPeaks(P.x, P.y, { minProminence: 0.5, minDistance: 5 }).map(p => p.i).join() === P.idx_distance50.join());
const gx = Array.from({ length: 401 }, (_, i) => i / 10), big = S.findPeaks(gx, gx.map(v => 3 * Math.exp(-((v - 20) ** 2) / 8)))[0];
check('peak area (Gaussian 3·exp(−(x−20)²/8): area 3·√(8π) ≈ 15.04)', big && near(big.area, 3 * Math.sqrt(8 * Math.PI), 0.02), big && big.area);
check('peak FWHM (2·√(8 ln 2) = 4.71)', big && near(big.width, 2 * Math.sqrt(8 * Math.log(2)), 0.02), big && big.width);
const valleys = S.findPeaks(R.x, R.y, { sign: -1, minProminence: 1 });
check('valleys', valleys.length === 1 && near(valleys[0].x, 3 * Math.PI / 2, 0.05), valleys.map(v => v.x));
check('envelope (Hilbert)', maxErr(S.envelope(R.hilbert.y).slice(20, 236), R.hilbert.env.slice(20, 236)) < 1e-9);
check('correlate', close(S.correlate(R.corr.a, R.corr.b), R.corr.full, 1e-12));
check('convolve', close(S.convolve(R.corr.a, R.corr.b), R.corr.conv, 1e-12));
// spectrum: a 5 Hz sine of amplitude 2 sampled at 100 Hz
const t = Array.from({ length: 400 }, (_, i) => i / 100), sp = S.spectrum(t.map(v => 2 * Math.sin(2 * Math.PI * 5 * v)), 0.01, { window: 'rect' });
const kmax = sp.amp.indexOf(Math.max(...sp.amp));
check('spectrum peak frequency and amplitude', near(sp.f[kmax], 5, 1e-12) && near(sp.amp[kmax], 2, 1e-9), [sp.f[kmax], sp.amp[kmax]]);
const lp = S.fftFilter(t.map(v => Math.sin(2 * Math.PI * 2 * v) + 0.5 * Math.sin(2 * Math.PI * 30 * v)), 0.01, { type: 'low', f1: 10 });
check('FFT low-pass removes 30 Hz', maxErr(lp, t.map(v => Math.sin(2 * Math.PI * 2 * v))) < 1e-9);
// baseline: a peak on a sloping line
const bx = Array.from({ length: 300 }, (_, i) => i), by = bx.map(v => 0.01 * v + 2 + 5 * Math.exp(-((v - 150) ** 2) / 50));
const als = S.baselineALS(by, { lambda: 1e6, p: 0.001 });
check('ALS baseline under the peak', Math.abs(als[150] - (0.01 * 150 + 2)) < 0.15 && Math.abs(als[20] - 2.2) < 0.05, [als[150], als[20]]);
const bp = S.baselinePoly(bx, by, 1);
check('polynomial baseline', Math.abs(bp[150] - 3.5) < 0.05, bp[150]);
const ba = S.baselineAnchors(bx, by, [10, 290]);
check('anchor baseline', near(ba[150], 3.5, 1e-9), ba[150]);
check('penta solver', (() => { const z = S.solvePenta([4, 5, 6, 5, 4], [0, 1, 1, 1, 1], [0, 0, 0.5, 0.5, 0.5], [1, 2, 3, 4, 5]); const A = [[4, 1, 0.5, 0, 0], [1, 5, 1, 0.5, 0], [0.5, 1, 6, 1, 0.5], [0, 0.5, 1, 5, 1], [0, 0, 0.5, 1, 4]]; return A.every((row, i) => near(row.reduce((s, v, j) => s + v * z[j], 0), i + 1, 1e-12)); })());
const lw = S.lowess(R.x, R.y, 0.1, 2);
check('lowess smooths', maxErr(lw, R.x.map(Math.sin)) < 0.6 && lw.length === R.x.length);
check('moving average', close(S.movingAverage([1, 2, 3, 4, 5], 3), [1.5, 2, 3, 4, 4.5], 1e-12));
check('normalize', close(S.normalize([0, 1, 2], [1, 3, 2], 'range'), [0, 1, 0.5], 1e-12) && near(S.area([0, 1, 2], S.normalize([0, 1, 2], [1, 3, 2], 'area')), 1, 1e-12));
check('autocorrelation', near(S.autocorrelation([1, 2, 3, 4, 5], 2)[0], 1, 1e-12));
check('resample', S.resample([0, 1, 2], [0, 10, 20], 5).y.join() === '0,5,10,15,20');
// ---- fixes from the December 2026 bug hunt
{
  const n = 400, ts = Array.from({ length: n }, (_, i) => i * 0.01), sine = ts.map(t => Math.sin(2 * Math.PI * 5 * t)), mean = a => a.reduce((s, v) => s + v, 0) / a.length;
  // a missing sample is filled, not dropped (dropping shifted every later sample: the peak moved to 5.0125 Hz)
  const gap = sine.slice(); gap[100] = NaN;
  const sp = S.spectrum(gap, 0.01, { window: 'rect' }), kmax = sp.amp.reduce((m, a, i) => (a > sp.amp[m] ? i : m), 0);
  check('spectrum with a missing sample', sp.f[kmax] === 5 && sp.n === 400 && sp.filled === 1, [sp.f[kmax], sp.n]);
  const gaps = sine.slice(); for (let i = 7; i < n; i += 20) gaps[i] = NaN;
  const ac = S.autocorrelation(gaps, 40), acFull = S.autocorrelation(sine, 40);
  check('autocorrelation keeps its lags with missing values (one period = 20 samples)', Math.abs(ac[20] - acFull[20]) < 1e-3, [ac[20], acFull[20]]);
  // the mean passes as the filter passes frequency 0
  const dc = ts.map(t => 5 + Math.sin(2 * Math.PI * 20 * t));
  check('band-stop from 0 Hz removes the mean', Math.abs(mean(S.fftFilter(dc, 0.01, { type: 'stop', f1: 0, f2: 10 }))) < 1e-12);
  check('band-pass from 0 Hz keeps the mean', near(mean(S.fftFilter(dc, 0.01, { type: 'band', f1: 0, f2: 10 })), 5, 1e-12));
  check('low-pass keeps the mean, high-pass removes it', near(mean(S.fftFilter(dc, 0.01, { type: 'low', f1: 10 })), 5, 1e-12) && Math.abs(mean(S.fftFilter(dc, 0.01, { type: 'high', f1: 10 }))) < 1e-12);
  const fg = dc.slice(); fg[50] = NaN;
  const ff = S.fftFilter(fg, 0.01, { type: 'low', f1: 10 });
  check('FFT filter: a missing value stays missing, the rest is filtered', isNaN(ff[50]) && ff.filter(isFinite).length === 399 && Math.abs(mean(ff.filter(isFinite)) - 5) < 0.01);
  throws('FFT filter of an unknown type', () => S.fftFilter(dc, 0.01, { type: 'banana', f1: 3 }), /Unknown filter type/);
  throws('FFT filter with a NaN cut-off', () => S.fftFilter(dc, 0.01, { type: 'low', f1: NaN }), /cut-off/);
  throws('spectrum with an unknown window', () => S.spectrum(sine, 0.01, { window: 'banana' }), /Unknown window/);
  // peaks on a decreasing x axis (wavenumbers) and next to missing values
  const xd = Array.from({ length: 101 }, (_, i) => 4000 - 10 * i), yd = xd.map(x => Math.exp(-((x - 3500) ** 2) / (2 * 60 ** 2)));
  const pd = S.findPeaks(xd, yd)[0], pa = S.findPeaks(xd.slice().reverse(), yd.slice().reverse())[0];
  check('peak on decreasing x: positive area, left < right', pd.area > 0 && near(pd.area, pa.area, 1e-12) && pd.left < pd.right && near(pd.width, pa.width, 1e-12), [pd.area, pd.left, pd.right]);
  check('no peaks invented next to missing values', S.findPeaks([0, 1, 2, 3, 4, 5, 6], [0, 1, NaN, 1, 0, NaN, 0]).length === 0);
  check('a real peak beside a gap is still found', S.findPeaks([0, 1, 2, 3, 4, 5, 6, 7], [NaN, 0, 1, 3, 1, 0, 0, NaN]).map(p => p.i).join() === '3');
  // interpolation, areas, smoothing
  check('repeated x: the mean of all its y values', S.interpolate([1, 1, 1, 2], [0, 0, 12, 4], [1])[0] === 4);
  throws('unknown interpolation method', () => S.interpolate([0, 1, 2], [0, 1, 2], [0.5], 'banana'), /Unknown interpolation/);
  check('area from a only and to b only', near(S.area([0, 1, 2], [0, 1, 0], 0.5), 0.875, 1e-12) && near(S.area([0, 1, 2], [0, 1, 0], undefined, 1.5), 0.875, 1e-12));
  const ma = S.movingAverage([0, 0, 0, 10, 0, 0, 0], 4);
  check('moving average with an even window averages that many points', ma.join() === '0,0,2.5,2.5,2.5,2.5,0', ma);
  check('moving average with an odd window unchanged', S.movingAverage([0, 0, 0, 9, 0, 0, 0], 3).join() === '0,0,3,3,3,0,0');
  throws('Gaussian smoothing with σ = 0', () => S.gaussian([1, 2, 3], 0), /positive/);
  throws('Gaussian smoothing with σ = −1', () => S.gaussian([1, 2, 3], -1), /positive/);
  check('Gaussian smoothing with a huge σ is the mean', S.gaussian([1, 2, 3, 4, 5], 1e12).every(v => near(v, 3, 1e-9)));
  const xo = Array.from({ length: 20 }, (_, i) => i), yo = xo.slice(); yo[10] = 50;
  check('LOWESS ignores an outlier on exactly linear data', S.lowess(xo, yo, 0.3, 2).every((v, i) => Math.abs(v - i) < 1e-9));
  throws('Savitzky-Golay derivative above the order', () => S.savgol([1, 2, 3, 4, 5, 6, 7], 5, 1, 3), /derivative order/);
  throws('Savitzky-Golay order equal to the window', () => S.savgol([1, 2, 3, 4, 5, 6, 7], 5, 5), /smaller than the window/);
  throws('Savitzky-Golay even window', () => S.savgol([1, 2, 3, 4, 5, 6, 7], 4, 2), /odd number/);
  throws('Savitzky-Golay spacing 0', () => S.savgol([1, 2, 3, 4, 5, 6, 7], 5, 2, 1, 0), /spacing/);
  // baselines
  check('ALS baseline with λ = 0 is the data', S.baselineALS([1, 2, 1, 2, 1, 2, 1, 2], { lambda: 0 }).every((v, i) => near(v, [1, 2][i % 2], 1e-12)));
  throws('ALS baseline with −1 iterations', () => S.baselineALS([1, 2, 1, 2, 1, 2, 1, 2], { iterations: -1 }), /iterations/);
  // large data and empty data
  check('normalise 200 000 values', S.normalize(null, Array.from({ length: 200000 }, (_, i) => i), 'range')[199999] === 1);
  throws('unknown normalisation', () => S.normalize(null, [1, 2], 'banana'), /Unknown normalisation/);
  check('empty running integral and phase', S.cumtrapz([], []).length === 0 && S.unwrap([]).length === 0);
  check('a one-point window is 1', S.WINDOWS.hann(0, 1) === 1 && S.WINDOWS.blackman(0, 1) === 1);
  throws('FFT with imaginary parts of another length', () => S.fft([1, 2, 3, 4], [1, 2]), /different lengths/);
}
done('signal');
