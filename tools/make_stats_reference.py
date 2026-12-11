#!/usr/bin/env python3
"""Reference values for tests/test_stats.js and tests/test_fit.js, computed with SciPy (and statsmodels when
installed): python3 tools/make_stats_reference.py -> tests/fixtures/expected_stats.json"""
import json
from pathlib import Path
import numpy as np
from scipy import stats, special, optimize

rng = np.random.default_rng(7)
a = np.round(rng.normal(10, 2, 15), 3)
b = np.round(rng.normal(11.5, 2.5, 12), 3)
c = np.round(rng.normal(9, 1.5, 10), 3)
x = np.round(rng.normal(5, 1, 10), 3)
y = np.round(x + rng.normal(0.4, 0.5, 10), 3)
skewed = np.round(rng.exponential(2, 40), 3)
ties = [1, 2, 2, 3, 3, 3, 4, 5, 5, 6, 7, 7]
ties2 = [2, 3, 3, 4, 6, 6, 7, 8, 8, 9]
R = {'data': {'a': a.tolist(), 'b': b.tolist(), 'c': c.tolist(), 'x': x.tolist(), 'y': y.tolist(), 'skewed': skewed.tolist(), 'ties': ties, 'ties2': ties2}}
R['dist'] = {
    'pnorm': [[z, stats.norm.cdf(z)] for z in (-8, -3.2, -1, 0, 0.5, 2.7)],
    'qnorm': [[p, stats.norm.ppf(p)] for p in (1e-10, 0.001, 0.025, 0.3, 0.5, 0.975, 0.999999)],
    'pt': [[t, df, stats.t.cdf(t, df)] for t, df in ((-2.5, 3), (0.7, 10), (2.0, 1), (4.0, 50), (-1.3, 7.5))],
    'qt': [[p, df, stats.t.ppf(p, df)] for p, df in ((0.975, 5), (0.995, 20), (0.05, 3))],
    'pchisq': [[v, df, stats.chi2.cdf(v, df)] for v, df in ((3.84, 1), (10, 5), (0.5, 2), (40, 30))],
    'pf': [[f, d1, d2, stats.f.cdf(f, d1, d2)] for f, d1, d2 in ((3.0, 2, 10), (1.2, 5, 30), (10, 1, 4))],
    'ptukey': [[q, k, df, stats.studentized_range.cdf(q, k, df)] for q, k, df in ((3.5, 3, 20), (2.0, 4, 10), (4.5, 5, 30), (3.0, 2, 100))],
    'ibeta': [[xx, aa, bb, special.betainc(aa, bb, xx)] for xx, aa, bb in ((0.3, 2, 5), (0.9, 0.5, 0.5))],
    'igamma': [[aa, xx, special.gammainc(aa, xx)] for aa, xx in ((2.5, 1.0), (10, 12))],
}
R['describe'] = {'mean': float(np.mean(a)), 'sd': float(np.std(a, ddof=1)), 'skew': float(stats.skew(a, bias=False)), 'kurt': float(stats.kurtosis(a, bias=False)),
                 'q1': float(np.percentile(a, 25)), 'median': float(np.median(a)), 'q3': float(np.percentile(a, 75))}
t = stats.ttest_1samp(a, 9.5); R['tOne'] = [float(t.statistic), float(t.pvalue)]
t = stats.ttest_ind(a, b, equal_var=True); R['tStudent'] = [float(t.statistic), float(t.pvalue)]
t = stats.ttest_ind(a, b, equal_var=False); R['tWelch'] = [float(t.statistic), float(t.pvalue)]
t = stats.ttest_rel(x, y); R['tPaired'] = [float(t.statistic), float(t.pvalue)]
f = stats.f_oneway(a, b, c); R['anova1'] = [float(f.statistic), float(f.pvalue)]
th = stats.tukey_hsd(a, b, c); R['tukey'] = [float(th.pvalue[0, 1]), float(th.pvalue[0, 2]), float(th.pvalue[1, 2])]
lv = stats.levene(a, b, c, center='median'); R['brownForsythe'] = [float(lv.statistic), float(lv.pvalue)]
mw = stats.mannwhitneyu(a, b, alternative='two-sided', method='asymptotic', use_continuity=True); R['mwApprox'] = [float(mw.statistic), float(mw.pvalue)]
mw = stats.mannwhitneyu(a[:7], c[:6], alternative='two-sided', method='exact'); R['mwExact'] = [float(mw.statistic), float(mw.pvalue)]
mw = stats.mannwhitneyu(ties, ties2, alternative='two-sided', method='asymptotic', use_continuity=True); R['mwTies'] = [float(mw.statistic), float(mw.pvalue)]
w = stats.wilcoxon(x, y, method='exact'); R['wilcoxonExact'] = [float(w.statistic), float(w.pvalue)]
kw = stats.kruskal(a, b, c); R['kruskal'] = [float(kw.statistic), float(kw.pvalue)]
fr = stats.friedmanchisquare(a[:10], b[:10], c[:10]); R['friedman'] = [float(fr.statistic), float(fr.pvalue)]
for name, d in (('a', a), ('skewed', skewed)):
    sw = stats.shapiro(d); R['shapiro_' + name] = [float(sw.statistic), float(sw.pvalue)]
    R['anderson_' + name] = float(stats.anderson(d, 'norm', method='interpolate').statistic)
    nt = stats.normaltest(d) if len(d) >= 8 else None
    R['dagostino_' + name] = [float(nt.statistic), float(nt.pvalue)]
    m, s = np.mean(d), np.std(d, ddof=1)
    R['ksD_' + name] = float(stats.kstest(d, stats.norm(m, s).cdf).statistic)
sw = stats.shapiro(a[:4]); R['shapiro_n4'] = [float(sw.statistic), float(sw.pvalue)]
sw = stats.shapiro(a[:3]); R['shapiro_n3'] = [float(sw.statistic), float(sw.pvalue)]
pr = stats.pearsonr(a[:12], b); R['pearson'] = [float(pr.statistic), float(pr.pvalue)]
sp = stats.spearmanr(a[:12], b); R['spearman'] = [float(sp.statistic), float(sp.pvalue)]
kt = stats.kendalltau(ties, ties[::-1][:12]); R['kendallTies'] = [float(kt.statistic), float(kt.pvalue)]
kt = stats.kendalltau(a[:12], b, method='exact'); R['kendall'] = [float(kt.statistic), float(kt.pvalue)]
tab = [[12, 5, 8], [7, 9, 14]]
ch = stats.chi2_contingency(tab, correction=False); R['chi2'] = [float(ch.statistic), float(ch.pvalue), int(ch.dof)]
# two-way ANOVA (balanced 2 x 3 with 3 replicates): type III by sum coding, computed here with numpy
A = ['p', 'q']; B = ['u', 'v', 'w']
vals, fa, fb = [], [], []
for i, ai in enumerate(A):
    for j, bj in enumerate(B):
        for r in range(3):
            vals.append(round(10 + 2 * i + 1.5 * j + (1.0 if (i == 1 and j == 2) else 0) + rng.normal(0, 1), 3)); fa.append(ai); fb.append(bj)
R['anova2data'] = {'v': vals, 'a': fa, 'b': fb}
# balanced design: the classic sums of squares (equal to type III here)
v3 = np.array(vals).reshape(2, 3, 3); gm = v3.mean(); ma = v3.mean(axis=(1, 2)); mb = v3.mean(axis=(0, 2)); mc = v3.mean(axis=2)
ssa = 3 * 3 * ((ma - gm) ** 2).sum(); ssb = 2 * 3 * ((mb - gm) ** 2).sum(); ssab = 3 * ((mc - ma[:, None] - mb[None, :] + gm) ** 2).sum(); sse = ((v3 - mc[:, :, None]) ** 2).sum()
dfe = 18 - 6; mse = sse / dfe
R['anova2'] = [[ssa / 1 / mse, float(stats.f.sf(ssa / mse, 1, dfe))], [ssb / 2 / mse, float(stats.f.sf(ssb / 2 / mse, 2, dfe))], [ssab / 2 / mse, float(stats.f.sf(ssab / 2 / mse, 2, dfe))]]
try:
    import pandas as pd, statsmodels.formula.api as smf
    from statsmodels.stats.anova import anova_lm
    df = pd.DataFrame({'v': vals, 'a': fa, 'b': fb})
    mod = smf.ols('v ~ C(a, Sum) * C(b, Sum)', data=df).fit()
    t3 = anova_lm(mod, typ=3)
    R['anova2'] = [[float(t3.loc[k, 'F']), float(t3.loc[k, 'PR(>F)'])] for k in ('C(a, Sum)', 'C(b, Sum)', 'C(a, Sum):C(b, Sum)')]
except Exception as e:
    print('statsmodels missing, two-way ANOVA reference skipped:', e)
# fitting references
xs = np.linspace(0, 10, 41)
ys = np.round(3.0 * np.exp(-xs / 2.5) + 0.5 + rng.normal(0, 0.03, xs.size), 5)
popt, pcov = optimize.curve_fit(lambda t, y0, A1, t1: y0 + A1 * np.exp(-t / t1), xs, ys, p0=[0.4, 2.5, 2])
R['fitExp'] = {'x': xs.tolist(), 'y': ys.tolist(), 'p': popt.tolist(), 'se': np.sqrt(np.diag(pcov)).tolist()}
gx = np.linspace(-5, 5, 61)
gy = np.round(0.2 + 4 * np.exp(-0.5 * ((gx - 0.7) / 1.1) ** 2) + rng.normal(0, 0.05, gx.size), 5)
popt, pcov = optimize.curve_fit(lambda t, y0, xc, w, A: y0 + A * np.exp(-0.5 * ((t - xc) / w) ** 2), gx, gy, p0=[0, 0, 1, 3])
R['fitGauss'] = {'x': gx.tolist(), 'y': gy.tolist(), 'p': popt.tolist(), 'se': np.sqrt(np.diag(pcov)).tolist()}
lx = np.arange(1, 11, dtype=float); ly = np.round(2.5 * lx + 1 + rng.normal(0, 0.8, 10), 3)
lr = stats.linregress(lx, ly)
R['linreg'] = {'x': lx.tolist(), 'y': ly.tolist(), 'slope': lr.slope, 'intercept': lr.intercept, 'r': lr.rvalue, 'p': lr.pvalue, 'se': lr.stderr, 'ise': lr.intercept_stderr}
pc = np.polyfit(lx, ly, 2); R['poly2'] = pc[::-1].tolist()
out = Path(__file__).resolve().parent.parent / 'tests' / 'fixtures' / 'expected_stats.json'
out.write_text(json.dumps(R, indent=1))
print('written', out)
