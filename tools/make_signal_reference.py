"""Reference values for tests/test_signal.js, computed with NumPy and SciPy (run once; the output is committed)."""
import json
from pathlib import Path
import numpy as np
from scipy import signal, interpolate, integrate

rng = np.random.default_rng(42)
R = {}
x = np.linspace(0, 10, 201)
y = np.round(np.sin(x) + 0.5 * np.exp(-((x - 6) ** 2) / 0.1) + rng.normal(0, 0.05, x.size), 5)
R['x'] = x.tolist(); R['y'] = y.tolist()
R['savgol_11_3'] = signal.savgol_filter(y, 11, 3).tolist()
R['savgol_11_3_d1'] = signal.savgol_filter(y, 11, 3, deriv=1, delta=x[1] - x[0]).tolist()
R['savgol_coeffs_7_2'] = signal.savgol_coeffs(7, 2, use='dot').tolist()
R['median_5'] = signal.medfilt(y, 5).tolist()
R['gradient'] = np.gradient(y, x).tolist()
R['cumtrapz'] = integrate.cumulative_trapezoid(y, x, initial=0).tolist()
# peaks
px = np.linspace(0, 100, 1001)
py = np.round(3 * np.exp(-((px - 20) ** 2) / 8) + 5 * np.exp(-((px - 45) ** 2) / 20) + 2 * np.exp(-((px - 47) ** 2) / 2) + 4 / (1 + ((px - 75) / 3) ** 2) + rng.normal(0, 0.02, px.size) + 0.01 * px, 5)
pk, props = signal.find_peaks(py, prominence=0.5)
w = signal.peak_widths(py, pk, rel_height=0.5)
R['peaks'] = {'x': px.tolist(), 'y': py.tolist(), 'idx': pk.tolist(), 'prom': props['prominences'].tolist(), 'lb': props['left_bases'].tolist(), 'rb': props['right_bases'].tolist(), 'widths': w[0].tolist(), 'left_ips': w[2].tolist(), 'right_ips': w[3].tolist()}
pk2, _ = signal.find_peaks(py, prominence=0.5, distance=50)
R['peaks']['idx_distance50'] = pk2.tolist()
# interpolation
ix = np.array([0, 1, 2.5, 3, 4.5, 6, 7, 9.5]); iy = np.array([1, 2.2, 1.8, 3, 2.5, 0.5, 1.2, 1.0])
xi = np.linspace(0, 9.5, 39)
R['interp'] = {'x': ix.tolist(), 'y': iy.tolist(), 'xi': xi.tolist(),
  'spline': interpolate.CubicSpline(ix, iy, bc_type='natural')(xi).tolist(),
  'akima': interpolate.Akima1DInterpolator(ix, iy)(xi).tolist(),
  'pchip': interpolate.PchipInterpolator(ix, iy)(xi).tolist(),
  'linear': np.interp(xi, ix, iy).tolist()}
# FFT
for n in (8, 12, 7):
    v = rng.normal(size=n)
    F = np.fft.fft(v)
    R['fft%d' % n] = {'in': v.tolist(), 're': F.real.tolist(), 'im': F.imag.tolist()}
# hilbert envelope
hx = np.linspace(0, 1, 256, endpoint=False); hy = np.sin(2 * np.pi * 40 * hx) * (1 + 0.5 * np.sin(2 * np.pi * 3 * hx))
R['hilbert'] = {'y': hy.tolist(), 'env': np.abs(signal.hilbert(hy)).tolist()}
# correlation
a = rng.normal(size=20); b = rng.normal(size=20)
R['corr'] = {'a': a.tolist(), 'b': b.tolist(), 'full': np.correlate(a, b, 'full').tolist(), 'conv': np.convolve(a, b).tolist()}
out = Path(__file__).resolve().parent.parent / 'tests' / 'fixtures' / 'expected_signal.json'
out.write_text(json.dumps(R))
print('written', out, out.stat().st_size)
