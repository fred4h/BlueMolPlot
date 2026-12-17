# Reference values for tests/test_fit_more.js, computed with NumPy and SciPy (curve_fit). Writes JSON lines to stdout:
#   python3 tools/make_fit_reference.py > tests/fixtures/fit_reference.jsonl
import numpy as np, json
from scipy.optimize import curve_fit
rng = np.random.default_rng(7)
# global: y = A*exp(-x/t) + c, t shared, A and c per set
x = np.linspace(0, 10, 25)
sets = []
truth = [(5.0, 0.5), (3.0, 1.0), (8.0, -0.2)]
t_true = 2.5
for A, c in truth:
    y = A*np.exp(-x/t_true) + c + rng.normal(0, 0.08, x.size)
    sets.append(np.round(y, 6))
X = np.concatenate([x]*3); Y = np.concatenate(sets); S = np.repeat([0, 1, 2], x.size)
def g(_, t, A1, c1, A2, c2, A3, c3):
    A = np.array([A1, A2, A3])[S]; c = np.array([c1, c2, c3])[S]
    return A*np.exp(-X/t) + c
p, cov = curve_fit(g, X, Y, p0=[2, 4, 0, 4, 0, 4, 0])
print(json.dumps({'x': x.round(6).tolist(), 'ys': [s.tolist() for s in sets], 'p': p.tolist(), 'se': np.sqrt(np.diag(cov)).tolist()}))
# surface: gaussian 2d on a grid
gx, gy = np.meshgrid(np.linspace(-3, 3, 13), np.linspace(-2, 4, 13))
gx = gx.ravel(); gy = gy.ravel()
z = 0.3 + 2.0*np.exp(-((gx-0.4)**2/(2*0.9**2) + (gy-1.1)**2/(2*1.3**2))) + rng.normal(0, 0.03, gx.size)
z = np.round(z, 6)
def s2(xy, z0, A, xc, yc, wx, wy):
    u, v = xy
    return z0 + A*np.exp(-((u-xc)**2/(2*wx**2) + (v-yc)**2/(2*wy**2)))
p2, c2 = curve_fit(s2, (gx, gy), z, p0=[0, 1, 0, 1, 1, 1])
print(json.dumps({'x': gx.round(6).tolist(), 'y': gy.round(6).tolist(), 'z': z.tolist(), 'p': p2.tolist(), 'se': np.sqrt(np.diag(c2)).tolist()}))
# plane, weighted
w = 1/np.linspace(0.5, 2, gx.size)**2
zp = np.round(1 + 0.5*gx - 0.25*gy + rng.normal(0, 0.1, gx.size), 6)
def pl(xy, z0, a, b): return z0 + a*xy[0] + b*xy[1]
p3, c3 = curve_fit(pl, (gx, gy), zp, sigma=1/np.sqrt(w))
print(json.dumps({'z': zp.tolist(), 'w': w.round(12).tolist(), 'p': p3.tolist(), 'se': np.sqrt(np.diag(c3)).tolist()}))
