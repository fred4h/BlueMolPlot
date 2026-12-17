# Reference values for tests/test_md.js (independent NumPy implementations). Writes one JSON object:
#   python3 tools/make_md_reference.py > tests/fixtures/md_reference.json
import json
import numpy as np
rng = np.random.default_rng(5)
out = {}
kB = 0.0019872042586408316  # kcal/mol/K
T = 300.0; kT = kB * T
# 2D free energy: two correlated CVs
a = rng.normal(0, 1, 2000); b = 0.6 * a + rng.normal(0, 0.8, 2000)
a = np.round(a, 4) + 3e-5; b = np.round(b, 4) + 3e-5   # off the bin edges, so that both codes bin alike
H, xe, ye = np.histogram2d(a, b, bins=[20, 16], range=[[-3, 3], [-2.5, 2.5]], density=True)
G = np.where(H > 0, -kT * np.log(np.where(H > 0, H, 1)), np.nan)
G = G - np.nanmin(G)
out['fes2d'] = {'x': a.tolist(), 'y': b.tolist(), 'G': np.nan_to_num(G.T, nan=-1).ravel().tolist()}  # rows = y, columns = x; −1 marks empty
h1, e1 = np.histogram(a, bins=30, range=(-3, 3), density=True)
G1 = np.where(h1 > 0, -kT * np.log(np.where(h1 > 0, h1, 1)), np.nan); G1 -= np.nanmin(G1)
out['fes1d'] = {'G': np.nan_to_num(G1, nan=-1).tolist()}
# block averaging of an AR(1) series (Flyvbjerg–Petersen)
phi = 0.9; s = np.zeros(4096); e = rng.normal(0, 1, 4096)
for i in range(1, 4096): s[i] = phi * s[i - 1] + e[i]
s = np.round(s, 5)
x = s.copy(); levels = []
while len(x) >= 4:
    m = len(x); c0 = ((x - x.mean()) ** 2).sum() / m; se = np.sqrt(c0 / (m - 1)); levels.append([m, se, se / np.sqrt(2 * (m - 1))])
    x = 0.5 * (x[0:2 * (m // 2):2] + x[1:2 * (m // 2):2])
out['block'] = {'series': s.tolist(), 'levels': levels}
# WHAM: a double well U(x) = 2 (x² − 1)² kcal/mol, 9 windows, k (x − c)² (Amber's convention), k = 8
grid = np.linspace(-2.2, 2.2, 4401); dg = grid[1] - grid[0]
U = 2 * (grid ** 2 - 1) ** 2
centers = np.linspace(-1.6, 1.6, 9); K = 8.0
data = []
for c in centers:
    p = np.exp(-(U + K * (grid - c) ** 2) / kT); p /= p.sum()
    xs = rng.choice(grid, 1500, p=p) + rng.uniform(-dg / 2, dg / 2, 1500)
    data.append((np.round(xs, 4) + 3e-5).tolist())
bins = 80; lo, hi = -2.0, 2.0; edges = np.linspace(lo, hi, bins + 1); xc = 0.5 * (edges[1:] + edges[:-1]); dx = edges[1] - edges[0]
hist = np.array([np.histogram(d, bins=edges)[0] for d in data], float)
N = hist.sum(1); cnt = hist.sum(0)
bias = np.exp(-K * (xc[None, :] - centers[:, None]) ** 2 / kT)
f = np.zeros(len(centers))
for it in range(200000):
    den = (N[:, None] * bias * np.exp(f[:, None] / kT)).sum(0)
    P = np.where(den > 0, cnt / den, 0)
    fn = -kT * np.log((P[None, :] * bias).sum(1)); fn -= fn[0]
    if np.max(np.abs(fn - f)) / kT < 1e-9: f = fn; break
    f = fn
P = P / (P.sum() * dx)
F = np.where(P > 0, -kT * np.log(np.where(P > 0, P, 1)), np.nan); F -= np.nanmin(F)
out['wham'] = {'centers': centers.tolist(), 'k': K, 'data': data, 'x': xc.tolist(), 'F': np.nan_to_num(F, nan=-1).tolist(), 'f': f.tolist(), 'true': (2 * (xc ** 2 - 1) ** 2).tolist()}
print(json.dumps(out))
