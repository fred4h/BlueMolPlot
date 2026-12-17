# Reference values for tests/test_stats_more.js, from NumPy, SciPy and scikit-learn. Writes one JSON object:
#   python3 tools/make_stats_more_reference.py > tests/fixtures/stats_more_reference.json
import json
import numpy as np
from scipy import stats
from scipy.cluster.hierarchy import linkage, fcluster
from sklearn.decomposition import PCA
from sklearn.cluster import KMeans
from sklearn.metrics import roc_curve, roc_auc_score

rng = np.random.default_rng(11)
out = {}
# PCA: four correlated variables
n = 40
a = rng.normal(0, 1, n); b = 0.8 * a + rng.normal(0, 0.5, n); c = rng.normal(5, 2, n); d = -0.5 * c + 0.3 * a + rng.normal(0, 0.4, n)
X = np.round(np.column_stack([a, b, c, d]), 6)
Z = (X - X.mean(0)) / X.std(0, ddof=1)
p = PCA().fit(Z)
ev = np.linalg.eigvalsh(np.corrcoef(X.T))[::-1]
pc = PCA().fit(X)
out['pca'] = {'cols': X.T.tolist(), 'ratio': p.explained_variance_ratio_.tolist(), 'eig': ev.tolist(), 'components': np.abs(p.components_).tolist(),
              'scores_abs': np.abs(p.transform(Z))[:5].tolist(), 'cov_ratio': pc.explained_variance_ratio_.tolist(), 'cov_eig': pc.explained_variance_.tolist()}
# k-means: three blobs
blobs = np.vstack([rng.normal([0, 0], 0.3, (15, 2)), rng.normal([3, 3], 0.4, (12, 2)), rng.normal([0, 4], 0.35, (10, 2))]).round(6)
km = KMeans(3, n_init=20, random_state=0).fit(blobs)
out['kmeans'] = {'rows': blobs.tolist(), 'inertia': float(km.inertia_), 'labels': km.labels_.tolist()}
# hierarchical clustering
pts = rng.normal(0, 1, (12, 3)).round(6)
out['hclust'] = {'rows': pts.tolist()}
for m in ['ward', 'single', 'complete', 'average']:
    L = linkage(pts, m)
    out['hclust'][m] = {'dist': L[:, 2].tolist(), 'sizes': L[:, 3].tolist(), 'cut3': fcluster(L, 3, 'maxclust').tolist()}
# ROC
y = np.r_[np.ones(25), np.zeros(30)].astype(int)
s = np.round(np.r_[rng.normal(1.2, 1, 25), rng.normal(0, 1, 30)], 2)
fpr, tpr, thr = roc_curve(y, s, drop_intermediate=False)
out['roc'] = {'scores': s.tolist(), 'truth': y.tolist(), 'fpr': fpr.tolist(), 'tpr': tpr.tolist(), 'auc': float(roc_auc_score(y, s)), 'p': float(stats.mannwhitneyu(s[y == 1], s[y == 0]).pvalue)}
# Kaplan–Meier and log-rank
t1 = np.array([6, 6, 6, 7, 10, 13, 16, 22, 23, 6, 9, 10, 11, 17, 19, 20, 25, 32, 32, 34, 35], float)
e1 = np.array([1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])
t2 = np.array([1, 1, 2, 2, 3, 4, 4, 5, 5, 8, 8, 8, 8, 11, 11, 12, 12, 15, 17, 22, 23], float)
e2 = np.ones(21, int)
cd = stats.CensoredData(uncensored=t1[e1 == 1], right=t1[e1 == 0])
res = stats.ecdf(cd)
ci = res.sf.confidence_interval(method='log-log')
q = np.unique(t1[e1 == 1])
out['km'] = {'t1': t1.tolist(), 'e1': e1.tolist(), 't2': t2.tolist(), 'e2': e2.tolist(), 'q': q.tolist(), 'sf': res.sf.evaluate(q).tolist(),
             'lo': ci.low.evaluate(q).tolist(), 'hi': ci.high.evaluate(q).tolist()}
lr = stats.logrank(stats.CensoredData(uncensored=t1[e1 == 1], right=t1[e1 == 0]), stats.CensoredData(uncensored=t2))
out['km']['logrank'] = {'chi2': float(lr.statistic ** 2), 'p': float(lr.pvalue)}
# repeated-measures ANOVA (independent NumPy implementation of the textbook formulas)
R = np.round(rng.normal([10, 11, 13, 12.5], [1, 1.5, 1.2, 2.0], (12, 4)) + rng.normal(0, 2, (12, 1)), 4)
nn, k = R.shape
gm = R.mean(); ssc = nn * ((R.mean(0) - gm) ** 2).sum(); sss = k * ((R.mean(1) - gm) ** 2).sum(); sst = ((R - gm) ** 2).sum(); sse = sst - ssc - sss
F = (ssc / (k - 1)) / (sse / ((k - 1) * (nn - 1)))
H = np.array([[1 / np.sqrt(i * (i + 1))] * i + [-i / np.sqrt(i * (i + 1))] + [0] * (k - i - 1) for i in range(1, k)])
Sc = H @ np.cov(R.T) @ H.T
lam = np.linalg.eigvalsh(Sc)
gg = lam.sum() ** 2 / ((k - 1) * (lam ** 2).sum())
hf = min(1, (nn * (k - 1) * gg - 2) / ((k - 1) * (nn - 1 - (k - 1) * gg)))
m = k - 1
W = np.linalg.det(Sc) / (np.trace(Sc) / m) ** m
f = 1 - (2 * m * m + m + 2) / (6 * m * (nn - 1))
chi2 = -(nn - 1) * f * np.log(W)
out['rm'] = {'cols': R.T.tolist(), 'F': F, 'p': float(stats.f.sf(F, k - 1, (k - 1) * (nn - 1))), 'gg': gg, 'hf': hf, 'pGG': float(stats.f.sf(F, (k - 1) * gg, (k - 1) * (nn - 1) * gg)),
             'W': W, 'chi2': chi2, 'pW': float(stats.chi2.sf(chi2, m * (m + 1) / 2 - 1))}
# Dunn's test (independent implementation)
G = [np.round(rng.normal(mu, 1, sz), 1).tolist() for mu, sz in [(0, 9), (0.8, 11), (1.9, 10)]]
allv = np.concatenate(G); rk = stats.rankdata(allv); N = len(allv)
_, cnt = np.unique(allv, return_counts=True); T = ((cnt ** 3) - cnt).sum()
idx = np.cumsum([0] + [len(g) for g in G]); mr = [rk[idx[i]:idx[i + 1]].mean() for i in range(3)]
pairs = []
for i in range(3):
    for j in range(i + 1, 3):
        z = (mr[i] - mr[j]) / np.sqrt((N * (N + 1) / 12 - T / (12 * (N - 1))) * (1 / len(G[i]) + 1 / len(G[j])))
        pairs.append([z, 2 * stats.norm.sf(abs(z))])
out['dunn'] = {'groups': G, 'pairs': pairs, 'meanRanks': mr}
print(json.dumps(out))
