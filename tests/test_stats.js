const { load, check, near, throws, done, fixture } = require('./harness');
const BP = load('util', 'formula', 'stats');
const S = BP.stats, R = JSON.parse(fixture('expected_stats.json')), d = R.data;
const close = (name, got, want, tol) => check(name, near(got, want, tol), [got, want]);
for (const [z, v] of R.dist.pnorm) close('pnorm ' + z, S.pnorm(z), v, 1e-12);
for (const [p, v] of R.dist.qnorm) close('qnorm ' + p, S.qnorm(p), v, 1e-9);
for (const [t, df, v] of R.dist.pt) close('pt ' + t + ',' + df, S.pt(t, df), v, 1e-10);
for (const [p, df, v] of R.dist.qt) close('qt ' + p + ',' + df, S.qt(p, df), v, 1e-8);
for (const [x, df, v] of R.dist.pchisq) close('pchisq ' + x, S.pchisq(x, df), v, 1e-10);
for (const [f, d1, d2, v] of R.dist.pf) close('pf ' + f, S.pf(f, d1, d2), v, 1e-10);
for (const [q, k, df, v] of R.dist.ptukey) close('ptukey ' + [q, k, df], S.ptukey(q, k, df), v, 2e-5);
for (const [x, a, b, v] of R.dist.ibeta) close('ibeta', S.ibeta(x, a, b), v, 1e-12);
for (const [a, x, v] of R.dist.igamma) close('igamma', S.igamma(a, x), v, 1e-12);
const ds = S.describe(d.a);
close('mean', ds.mean, R.describe.mean, 1e-12); close('sd', ds.sd, R.describe.sd, 1e-12);
close('skew', ds.skewness, R.describe.skew, 1e-10); close('kurt', ds.kurtosis, R.describe.kurt, 1e-10);
close('q1', ds.q1, R.describe.q1, 1e-12); close('median', ds.median, R.describe.median, 1e-12); close('q3', ds.q3, R.describe.q3, 1e-12);
let r = S.tOne(d.a, 9.5); close('t one', r.t, R.tOne[0], 1e-10); close('t one p', r.p, R.tOne[1], 1e-8);
r = S.tTwo(d.a, d.b, false); close('student t', r.t, R.tStudent[0], 1e-10); close('student p', r.p, R.tStudent[1], 1e-8);
r = S.tTwo(d.a, d.b, true); close('welch t', r.t, R.tWelch[0], 1e-10); close('welch p', r.p, R.tWelch[1], 1e-8);
r = S.tPaired(d.x, d.y); close('paired t', r.t, R.tPaired[0], 1e-10); close('paired p', r.p, R.tPaired[1], 1e-8);
const groups = [{ name: 'a', values: d.a }, { name: 'b', values: d.b }, { name: 'c', values: d.c }];
r = S.anova1(groups); close('anova F', r.f, R.anova1[0], 1e-10); close('anova p', r.p, R.anova1[1], 1e-8);
r.pairs.forEach((pp, k) => close('tukey ' + pp.a + pp.b, pp.pTukey, R.tukey[k], 5e-4));
r = S.levene(groups); close('brown-forsythe', r.f, R.brownForsythe[0], 1e-10); close('bf p', r.p, R.brownForsythe[1], 1e-8);
r = S.mannWhitney(d.a, d.b); close('MW U', r.u, R.mwApprox[0], 1e-12); close('MW approx p (one tie)', r.p, R.mwApprox[1], 1e-9);
r = S.mannWhitney(d.a.slice(0, 7), d.c.slice(0, 6)); check('MW exact used', r.method === 'exact'); close('MW exact U', r.u, R.mwExact[0], 1e-12); close('MW exact p', r.p, R.mwExact[1], 1e-9);
r = S.mannWhitney(d.ties, d.ties2); close('MW ties U', r.u, R.mwTies[0], 1e-12); close('MW ties p', r.p, R.mwTies[1], 1e-9);
r = S.wilcoxon(d.x, d.y); close('wilcoxon W', r.W, R.wilcoxonExact[0], 1e-12); close('wilcoxon p', r.p, R.wilcoxonExact[1], 1e-9);
r = S.kruskal(groups); close('kruskal H', r.h, R.kruskal[0], 1e-10); close('kruskal p', r.p, R.kruskal[1], 1e-9);
r = S.friedman([d.a.slice(0, 10), d.b.slice(0, 10), d.c.slice(0, 10)]); close('friedman', r.q, R.friedman[0], 1e-10); close('friedman p', r.p, R.friedman[1], 1e-9);
for (const nm of ['a', 'skewed']) {
  r = S.shapiroWilk(d[nm]); close('shapiro W ' + nm, r.w, R['shapiro_' + nm][0], 2e-4); close('shapiro p ' + nm, r.p, R['shapiro_' + nm][1], 5e-3);
  close('anderson ' + nm, S.andersonDarling(d[nm]).a2, R['anderson_' + nm], 1e-9);
  r = S.dagostino(d[nm]); close('K2 ' + nm, r.k2, R['dagostino_' + nm][0], 1e-9); close('K2 p ' + nm, r.p, R['dagostino_' + nm][1], 1e-8);
  close('KS D ' + nm, S.lilliefors(d[nm]).d, R['ksD_' + nm], 1e-12);
}
r = S.shapiroWilk(d.a.slice(0, 4)); close('shapiro n4 W', r.w, R.shapiro_n4[0], 2e-4); close('shapiro n4 p', r.p, R.shapiro_n4[1], 2e-2);
r = S.shapiroWilk(d.a.slice(0, 3)); close('shapiro n3 W', r.w, R.shapiro_n3[0], 1e-9); close('shapiro n3 p', r.p, R.shapiro_n3[1], 1e-6);
r = S.pearson(d.a.slice(0, 12), d.b); close('pearson r', r.r, R.pearson[0], 1e-12); close('pearson p', r.p, R.pearson[1], 1e-9);
r = S.spearman(d.a.slice(0, 12), d.b); close('spearman', r.rho, R.spearman[0], 1e-12); close('spearman p', r.p, R.spearman[1], 1e-9);
r = S.kendall(d.a.slice(0, 12), d.b); close('kendall', r.tau, R.kendall[0], 1e-12); close('kendall exact p', r.p, R.kendall[1], 1e-9);
r = S.kendall(d.ties, d.ties.slice().reverse().slice(0, 12)); close('kendall ties', r.tau, R.kendallTies[0], 1e-12); close('kendall ties p', r.p, R.kendallTies[1], 1e-6);
r = S.chiSquare([[12, 5, 8], [7, 9, 14]]); close('chi2', r.chi2, R.chi2[0], 1e-12); close('chi2 p', r.p, R.chi2[1], 1e-10); check('chi2 df', r.df === R.chi2[2]);
const A2 = R.anova2data; r = S.anova2(A2.v, A2.a, A2.b);
r.table.slice(0, 3).forEach((row, k) => { close('anova2 F ' + k, row.f, R.anova2[k][0], 1e-9); close('anova2 p ' + k, row.p, R.anova2[k][1], 1e-8); });
const h = S.histogram([1, 2, 2, 3, 3, 3, 4, 10], { width: 1, min: 0, max: 10 });
check('histogram', h.counts.length === 10 && h.counts[3] === 3 && h.counts[9] === 1, h.counts);
const k = S.kde([0, 0.1, -0.1, 2], { points: 50 });
check('kde integrates to 1', near(k.y.reduce((s, v) => s + v, 0) * (k.x[1] - k.x[0]), 1, 0.02));
const ls = S.lstsq([[1, 1], [1, 2], [1, 3]], [1, 2, 2.9]);
check('lstsq', near(ls.beta[0], 0.0666666666, 1e-8) && near(ls.beta[1], 0.95, 1e-10));
throws('anova needs groups', () => S.anova1([{ name: 'a', values: [1, 2] }]), /two groups/);
// ---- fixes from the December 2026 bug hunt (each one reproduced first; references from SciPy 1.18 unless stated)
{
  // a NaN statistic gives a NaN p value, not 2
  check('p of constant samples is NaN', isNaN(S.tTwo([5, 5, 5], [5, 5, 5]).p), S.tTwo([5, 5, 5], [5, 5, 5]).p);
  check('p of a one-value t-test is NaN', isNaN(S.tOne([3], 0).p));
  check('pearson with 2 pairs has no p', isNaN(S.pearson([1, 2], [3, 5]).p) && S.pearson([1, 2], [3, 5]).r === 1);
  check('pt(NaN) is NaN', isNaN(S.pt(NaN, 5)) && isNaN(S.pt(1, 0)));
  // infinite arguments
  check('pnorm(±Infinity)', S.pnorm(Infinity) === 1 && S.pnorm(-Infinity) === 0);
  check('pchisq and pf at Infinity', S.pchisq(Infinity, 3) === 1 && S.pf(Infinity, 3, 4) === 1);
  check('F-test with one constant sample: p = 0', S.fTest([1, 2, 3], [5, 5, 5]).p === 0);
  check('goodness of fit with an empty expected cell: p = 0', S.chiSquareGof([10, 10], [0, 20]).p === 0);
  // the ANOVA of constant but different groups used to hang (Tukey's q = Infinity)
  const an = S.anova1([{ name: 'a', values: [1, 1, 1] }, { name: 'b', values: [2, 2, 2] }]);
  check('ANOVA of constant groups returns', an.p === 0 && an.pairs[0].pTukey === 0, [an.p, an.pairs[0].pTukey]);
  check('ptukey(Infinity) = 1, ptukey(NaN) = NaN', S.ptukey(Infinity, 3, 10) === 1 && isNaN(S.ptukey(NaN, 3, 10)));
  const t0 = Date.now(); S.anova1([{ values: [1, 1, 1.0000001] }, { values: [2, 2, 2] }, { values: [3, 3, 3.0000002] }]);
  check('ANOVA with a tiny error variance is fast', Date.now() - t0 < 2000, Date.now() - t0);
  // large degrees of freedom
  close('pchisq(2e6, 2e6)', S.pchisq(2e6, 2e6), 0.5001329807608725, 1e-12);
  close('pchisq(1e5, 1e5)', S.pchisq(1e5, 1e5), 0.5005947081047933, 1e-12);
  close('pchisq(2e10, 2e10) (Temme)', S.pchisq(2e10, 2e10), 0.5000013298076014, 1e-10);
  close('gamma cdf, shape 1e6', S.DIST.gamma.cdf(1e6 + 500, 1e6, 1), 0.6915504757714972, 1e-10);
  close('ibeta(0.5, 1e6, 1e6)', S.ibeta(0.5, 1e6, 1e6), 0.5, 1e-12);
  close('ibeta(0.5005, 1e6, 1e6)', S.ibeta(0.5005, 1e6, 1e6), 0.9213504224190758, 1e-12);
  close('pt(2, 1e6)', S.pt(2, 1e6), 0.9772497330743404, 1e-12);
  close('pt(-3, 1e8)', S.pt(-3, 1e8), 0.0013498983640187468, 1e-12);
  close('pf(1.5, 10, 1e6)', S.pf(1.5, 10, 1e6), 0.8679362296671719, 1e-10);
  close('1 - pf(1.01, 1e5, 1e5)', 1 - S.pf(1.01, 1e5, 1e5), 0.057827199327151635, 1e-9);
  // quantiles: the ends, invalid p, and tiny or huge quantiles
  check('qt(1) = Infinity, qt(0) = -Infinity', S.qt(1, 5) === Infinity && S.qt(0, 5) === -Infinity);
  check('quantiles of p outside [0, 1] are NaN', isNaN(S.qt(1.5, 5)) && isNaN(S.qchisq(-0.1, 2)) && isNaN(S.qf(2, 3, 4)));
  close('qchisq(1e-12, 0.1)', S.qchisq(1e-12, 0.1), 1.1689264114573611e-240, 1e-9);
  close('qt(1 - 1e-12, 5)', S.qt(1 - 1e-12, 5), 393.9587026499902, 1e-9);
  close('qt(1e-12, 1)', S.qt(1e-12, 1), -318309886183.7907, 1e-9);
  close('qt(1e-100, 3)', S.qt(1e-100, 3), -2.225769823822442e+33, 1e-9);
  close('qf(0.999999, 2, 2)', S.qf(0.999999, 2, 2), 999998.9999712444, 1e-9);
  close('qf(1e-10, 3, 7)', S.qf(1e-10, 3, 7), 1.6267130727703686e-07, 1e-9);
  close('qchisq(0.975, 3)', S.qchisq(0.975, 3), 9.348403604496148, 1e-12);
  // statistics that do not depend on the units no longer do
  close('sd of values near 1e-200', S.sd([0, 1e-200, 2e-200, 3e-200]), 1.2909944487358056e-200, 1e-12);
  close('sd of values near 1e200', S.sd([0, 1e200, 2e200, 3e200]), 1.2909944487358056e+200, 1e-12);
  const tt = S.tOne([1e-200, 2e-200, 3e-200, 4e-200], 0);
  check('t-test of values near 1e-200', near(tt.t, 3.872983346207417, 1e-12) && near(tt.p, 0.03046629166217099, 1e-9), [tt.t, tt.p]);
  const t2 = S.tTwo([1e-200, 2e-200, 3e-200], [3e-200, 4e-200, 6e-200]), t2u = S.tTwo([1, 2, 3], [3, 4, 6]);
  check('two-sample t of values near 1e-200 = the same in units', near(t2.t, t2u.t, 1e-12) && near(t2.diff, t2u.diff * 1e-200, 1e-12), [t2.t, t2u.t]);
  close('pearson of values near 1e200', S.pearson([1e200, 2e200, 3e200, 4e200], [1, 3, 2, 4]).r, 0.8, 1e-12);
  const an2 = S.anova1([{ values: [1e-200, 2e-200, 3e-200] }, { values: [4e-200, 5e-200, 7e-200] }]), an2u = S.anova1([{ values: [1, 2, 3] }, { values: [4, 5, 7] }]);
  check('ANOVA of values near 1e-200 = the same in units', near(an2.f, an2u.f, 1e-12) && near(an2.table[1].ss, an2u.table[1].ss * 1e-400 || 0, 1e-9), [an2.f, an2u.f]);
  check('Shapiro-Wilk of values near 1e-200 = the same in units', near(S.shapiroWilk([1, 2, 4, 7, 11].map(v => v * 1e-200)).w, S.shapiroWilk([1, 2, 4, 7, 11]).w, 1e-12));
  close('median of -1e308 and 1e308', S.median([-1e308, 1e308]), 0, 0);
  close('mean of 1e308 and 1e308', S.mean([1e308, 1e308]), 1e308, 1e-15);
  close('mean keeps small terms next to large ones', S.mean([1e16].concat(new Array(1000).fill(1), [-1e16])), 1000 / 1002, 1e-12);
  check('quantile of equal values is exact', S.quantile([3, 3, 3], 0.3) === 3);
  // least squares: the rank decision is relative to each column
  const lt = S.lstsq([1, 2, 3, 4].map(k => [1, k * 1e-13]), [1, 2, 3, 4]);
  check('lstsq keeps a predictor in tiny units', lt.rank === 2 && near(lt.beta[1], 1e13, 1e-9) && Math.abs(lt.beta[0]) < 1e-9, lt.beta);
  const lh = S.lstsq([1, 2, 3, 4].map(k => [1, k * 1e200]), [1, 2, 3, 4]);
  check('lstsq with a predictor near 1e200', lh.rank === 2 && near(lh.beta[1], 1e-200, 1e-9), lh.beta);
  const ld = S.lstsq([[1, 2, 4], [1, 3, 6], [1, 5, 10], [1, 7, 14]], [1, 2, 3, 4]);
  check('lstsq still finds an exactly dependent column', ld.rank === 2 && ld.beta[2] === 0, ld);
  // two-way ANOVA: an empty cell with the interaction is an error, not zero sums of squares
  throws('two-way ANOVA with an empty cell', () => S.anova2([1, 2, 3, 4, 5, 6], ['a1', 'a1', 'a1', 'a1', 'a2', 'a2'], ['b1', 'b1', 'b2', 'b2', 'b1', 'b1']), /no values for a2 × b2/);
  const a2 = S.anova2([1, 2, 3, 4, 5, 6.5, 2, 3], ['a1', 'a1', 'a1', 'a1', 'a2', 'a2', 'a2', 'a2'], ['b1', 'b1', 'b2', 'b2', 'b1', 'b1', 'b1', 'b1'], false);
  check('without the interaction the same data are analysed', a2.table[0].df === 1 && a2.table[1].df === 1 && a2.table[0].ss > 0, a2.table);
  // Welch's ANOVA does not drop groups
  throws("Welch's ANOVA with a one-value group", () => S.welchAnova([{ name: 'A', values: [100] }, { values: [1, 2, 3] }, { values: [4, 5, 6] }]), /A has one/);
  throws("Welch's ANOVA without groups", () => S.welchAnova([]), /two groups/);
  throws("Welch's ANOVA with a constant group", () => S.welchAnova([{ name: 'A', values: [1, 1] }, { values: [1, 2, 3] }]), /A are all equal/);
  // invalid counts
  throws('chi-square with a negative count', () => S.chiSquare([[-5, 10], [10, 10]]), /zero or more/);
  throws('chi-square with an empty row', () => S.chiSquare([[0, 0], [10, 10]]), /row or column/);
  throws('goodness of fit with the wrong number of expected values', () => S.chiSquareGof([10, 10], [10, 10, 100]), /as many expected/);
  // histogram: values outside a chosen range are left out (as NumPy does), no failure on large data
  const hr = S.histogram([0, 5, 100, -3], { min: 0, max: 10, width: 5 });
  check('histogram leaves out values outside the range', hr.counts.join() === '1,1' && hr.above === 1 && hr.below === 1, hr);
  check('histogram of 300 000 values', S.histogram(Array.from({ length: 300000 }, (_, i) => i)).counts.reduce((a, b) => a + b, 0) === 300000);
  throws('histogram of values spanning ±1e308', () => S.histogram([-1e308, 0, 1e308]), /too wide/);
  throws('histogram with minimum above maximum', () => S.histogram([1, 2], { min: 5, max: 1 }), /below its maximum/);
  // Pearson r stays within ±1 (data that give 1.0000000000000002 in plain arithmetic)
  const px = [-79.99994578077457, 25.8705809601298, 44.72780206791538, -40.72192144261309, 48.629332084499566, 79.11507892829835, 94.65045140861235, 0.15994002884711733];
  const pr = S.pearson(px, px.map(v => 6.708513669735163 * v + 1.6505088425399474));
  check('pearson r of exactly linear data', pr.r <= 1 && pr.p === 0 && pr.ci95[1] === 1, [pr.r, pr.p, pr.ci95]);
  // degenerate inputs are errors, not plausible p values
  throws('Mann-Whitney with an empty sample', () => S.mannWhitney([], [1, 2]), /both samples/);
  const mwt = S.mannWhitney([1, 1, 1], [1, 1]);
  check('Mann-Whitney with every value tied has no p (as R and SciPy)', isNaN(mwt.p) && isNaN(mwt.z), mwt);
  throws('Wilcoxon with all differences zero', () => S.wilcoxon([1, 1, 1], [1, 1, 1]), /zero/);
  throws('sign test with all differences zero', () => S.signTest([2, 2], [2, 2]), /zero/);
  throws("Grubbs' test with two values", () => S.grubbs([1, 100]), /at least 3/);
  throws('Lilliefors with two values', () => S.lilliefors([1, 2]), /at least 5/);
  throws('Anderson-Darling with five values', () => S.andersonDarling([1, 2, 3, 4, 6]), /at least 8/);
  throws('Kruskal-Wallis with one group', () => S.kruskal([{ values: [1, 2] }]), /two groups/);
  // distributions: invalid parameters give NaN; the gamma density at 0
  check('exponential cdf with a negative rate is NaN', isNaN(S.DIST.exponential.cdf(1, -1)));
  check('Cauchy density with a negative width is NaN', isNaN(S.DIST.cauchy.pdf(0, 0, -1)));
  check('gamma density at 0', S.DIST.gamma.pdf(0, 0.5, 1) === Infinity && S.DIST.gamma.pdf(0, 1, 2) === 0.5 && S.DIST.gamma.pdf(0, 3, 1) === 0);
  throws('exponential fit on negative values', () => S.fitDistribution('exponential', [-1, -2, -3]), /Negative/);
  throws('gamma fit on equal values', () => S.fitDistribution('gamma', [5, 5, 5]), /no spread/);
  throws('Weibull fit on equal values', () => S.fitDistribution('weibull', [5, 5, 5]), /no spread/);
  throws('lognormal fit with a zero', () => S.fitDistribution('lognormal', [0, 1, 2]), /zero or below/);
  check('normal fit unchanged', near(S.fitDistribution('normal', [1, 2, 3])[1], 1, 1e-12));
  // KDE bandwidth for data without spread follows R's bw.nrd0; at least two points
  close('KDE bandwidth of equal values (R: 0.9·|x|·n^-1/5)', S.kde([5, 5, 5]).bw, 0.9 * 5 * Math.pow(3, -0.2), 1e-12);
  close('KDE bandwidth of tiny equal values', S.kde([1e-9, 1e-9, 1e-9]).bw, 0.9e-9 * Math.pow(3, -0.2), 1e-12);
  check('KDE with points: 1 gives two finite points', S.kde([1, 2, 3], { points: 1 }).x.every(isFinite));
}
done('stats');
