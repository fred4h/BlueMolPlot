/* BlueMolPlot tests: PCA, clustering, ROC, Kaplan–Meier and log-rank, repeated-measures ANOVA, Dunn's test
 * (src/stats-more.js), against scikit-learn, SciPy and NumPy (tools/make_stats_more_reference.py). */
'use strict';
const { load, check, near, throws, done, fixture } = require('./harness');
const BP = load('util', 'formula', 'stats', 'fit', 'stats-more');
const S = BP.stats;
const R = JSON.parse(String(fixture('stats_more_reference.json')));
const all = (a, b, tol) => a.length === b.length && a.every((v, i) => near(v, b[i], tol));

// ---- PCA
{
  const p = S.pca(R.pca.cols);
  check('pca: explained variance as scikit-learn', all(p.explained, R.pca.ratio, 1e-9), p.explained);
  check('pca: eigenvalues of the correlation matrix', all(p.eigenvalues, R.pca.eig, 1e-9), p.eigenvalues);
  check('pca: components (up to sign)', p.eigenvectors[0].length === 4 && R.pca.components.every((comp, c) => comp.every((v, j) => near(Math.abs(p.eigenvectors[j][c]), v, 1e-7))), p.eigenvectors);
  check('pca: scores (up to sign)', R.pca.scores_abs.every((row, i) => row.every((v, c) => near(Math.abs(p.scores[i][c]), v, 1e-7))), p.scores.slice(0, 2));
  check('pca: cumulative reaches 1', near(p.cumulative[3], 1, 1e-12) && p.cumulative.every((v, i) => !i || v >= p.cumulative[i - 1]));
  check('pca: largest loading positive', p.eigenvectors[0].length && [0, 1, 2, 3].every(c => { let b = 0; for (let j = 0; j < 4; j++) if (Math.abs(p.eigenvectors[j][c]) > Math.abs(p.eigenvectors[b][c])) b = j; return p.eigenvectors[b][c] > 0; }));
  const pc = S.pca(R.pca.cols, { standardize: false });
  check('pca: on the covariance matrix', all(pc.explained, R.pca.cov_ratio, 1e-9) && all(pc.eigenvalues, R.pca.cov_eig, 1e-9), pc.eigenvalues);
  const withGap = R.pca.cols.map(c => c.slice()); withGap[2][5] = NaN;
  check('pca: rows with a missing value are left out', S.pca(withGap).n === 39 && !S.pca(withGap).rows.includes(5));
  throws('pca: a constant variable', () => S.pca([[1, 2, 3, 4], [5, 5, 5, 5]]), /constant/);
}
// ---- clustering
{
  const k = S.kmeans(R.kmeans.rows, 3, { seed: 3 });
  check('kmeans: inertia as scikit-learn', near(k.inertia, R.kmeans.inertia, 1e-9), [k.inertia, R.kmeans.inertia]);
  const same = (a, b) => a.every((x, i) => a.every((y, j) => (x === y) === (b[i] === b[j])));
  check('kmeans: the same partition', same(k.labels, R.kmeans.labels));
  check('kmeans: clusters numbered by size', k.sizes.join() === '15,12,10' && k.centers.length === 3, k.sizes);
  throws('kmeans: more clusters than points', () => S.kmeans([[1], [2]], 3), /between 1/);
  for (const m of ['ward', 'single', 'complete', 'average']) {
    const t = S.hclust(R.hclust.rows, m);
    check('hclust ' + m + ': merge distances as SciPy', all(t.merges.map(x => x[2]), R.hclust[m].dist, 1e-9), t.merges.map(x => x[2]));
    check('hclust ' + m + ': cluster sizes', t.merges.map(x => x[3]).join() === R.hclust[m].sizes.join());
    const cut = S.cutTree(t, 3), ref = R.hclust[m].cut3;
    check('hclust ' + m + ': cut into three clusters as SciPy', same(cut, ref) && new Set(cut).size === 3, [cut, ref]);
    check('hclust ' + m + ': every leaf once in the order', t.order.slice().sort((a, b) => a - b).join() === Array.from({ length: 12 }, (_, i) => i).join());
  }
}
// ---- ROC
{
  const r = S.roc(R.roc.scores, R.roc.truth);
  check('roc: AUC as scikit-learn', near(r.auc, R.roc.auc, 1e-12), [r.auc, R.roc.auc]);
  check('roc: the curve as scikit-learn', all(r.fpr, R.roc.fpr, 1e-12) && all(r.tpr, R.roc.tpr, 1e-12), [r.fpr.length, R.roc.fpr.length]);
  check('roc: p from the Mann–Whitney test', near(r.p, R.roc.p, 1e-6), [r.p, R.roc.p]);
  check('roc: confidence interval and the best threshold', r.lo < r.auc && r.hi > r.auc && r.best.youden > 0 && r.best.sensitivity <= 1, r.best);
  const inv = S.roc(R.roc.scores.map(v => -v), R.roc.truth, { lowerIsPositive: true });
  check('roc: lower scores positive', near(inv.auc, r.auc, 1e-12));
  throws('roc: one class only', () => S.roc([1, 2, 3], [1, 1, 1]), /both positive and negative/);
}
// ---- survival
{
  const K = R.km, km = S.kaplanMeier(K.t1, K.e1);
  const at = t => km.steps.filter(s => s.t <= t).pop();
  check('kaplan-meier: survival as SciPy', K.q.every((t, i) => near(at(t).S, K.sf[i], 1e-12)), K.q.map(t => at(t).S));
  check('kaplan-meier: log-log confidence interval as SciPy', K.q.every((t, i) => near(at(t).lo, K.lo[i], 1e-9) && near(at(t).hi, K.hi[i], 1e-9)), K.q.map(t => [at(t).lo, at(t).hi]));
  check('kaplan-meier: counts and median', km.n === 21 && km.events === 9 && km.median === 23 && km.steps[0].atRisk === 21, [km.n, km.events, km.median]);
  const lr = S.logRank([{ time: K.t1, event: K.e1 }, { time: K.t2, event: K.e2 }]);
  check('log-rank: χ² and p as SciPy', near(lr.chi2, K.logrank.chi2, 1e-9) && near(lr.p, K.logrank.p, 1e-9), [lr.chi2, lr.p, K.logrank]);
  check('log-rank: observed events', lr.observed.join() === '9,21' && near(lr.expected.reduce((a, b) => a + b, 0), 30, 1e-9), lr.observed);
}
// ---- repeated measures
{
  const r = S.rmAnova(R.rm.cols);
  check('rm-anova: F and p', near(r.F, R.rm.F, 1e-9) && near(r.p, R.rm.p, 1e-7), [r.F, r.p]);
  check('rm-anova: Greenhouse–Geisser and Huynh–Feldt', near(r.gg, R.rm.gg, 1e-9) && near(r.hf, R.rm.hf, 1e-9) && near(r.pGG, R.rm.pGG, 1e-7), [r.gg, r.hf, r.pGG]);
  check("rm-anova: Mauchly's test", near(r.mauchly.W, R.rm.W, 1e-9) && near(r.mauchly.chi2, R.rm.chi2, 1e-9) && near(r.mauchly.p, R.rm.pW, 1e-7), r.mauchly);
  check('rm-anova: degrees of freedom', r.df1 === 3 && r.df2 === 33 && r.n === 12);
  const two = S.rmAnova([[1, 2, 3, 4, 5], [2, 2.5, 4.1, 4.9, 6.2]]), t = S.tPaired([1, 2, 3, 4, 5], [2, 2.5, 4.1, 4.9, 6.2]);
  check('rm-anova: two conditions give the paired t-test (F = t²)', near(two.F, t.t * t.t, 1e-9) && near(two.p, t.p, 1e-9), [two.F, t.t]);
}
// ---- Dunn
{
  const d = S.dunn(R.dunn.groups, 'none');
  check("dunn: z and p as the reference", d.pairs.every((q, i) => near(q.z, R.dunn.pairs[i][0], 1e-9) && near(q.p, R.dunn.pairs[i][1], 1e-9)), d.pairs);
  check('dunn: mean ranks', all(d.meanRanks, R.dunn.meanRanks, 1e-12));
  const b = S.dunn(R.dunn.groups, 'bonferroni'), h = S.dunn(R.dunn.groups, 'holm');
  check('dunn: Bonferroni and Holm adjustments', b.pairs.every((q, i) => near(q.pAdj, Math.min(1, 3 * d.pairs[i].p), 1e-12)) && h.pairs.every((q, i) => q.pAdj <= b.pairs[i].pAdj + 1e-15 && q.pAdj >= d.pairs[i].p));
  check('adjust: Benjamini–Hochberg', all(S.adjustP([0.01, 0.04, 0.03, 0.2], 'bh'), [0.04, 0.0533333333333333, 0.0533333333333333, 0.2], 1e-12), S.adjustP([0.01, 0.04, 0.03, 0.2], 'bh'));
}
done('stats (multivariate, ROC, survival, repeated measures)');
