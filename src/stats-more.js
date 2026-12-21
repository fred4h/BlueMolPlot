/* BlueMolPlot — more statistics (added to BP.stats): principal component analysis, k-means and hierarchical clustering,
 * ROC curves, Kaplan–Meier survival with the log-rank test, repeated-measures ANOVA with sphericity corrections, and
 * Dunn's post-hoc test. Pure functions on arrays; checked against SciPy and scikit-learn in tests/test_stats_more.js. */
(function (BP) {
  'use strict';
  const S = () => BP.stats;
  const fin = v => typeof v === 'number' && isFinite(v);

  // ---------------------------------------------------------------- linear algebra
  /** Eigenvalues and eigenvectors of a symmetric matrix (cyclic Jacobi): { values (descending), vectors (columns) }. */
  function eigSym(M) {
    const n = M.length, A = M.map(r => r.slice()), V = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)));
    for (let sweep = 0; sweep < 100; sweep++) {
      let off = 0;
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) off += A[i][j] * A[i][j];
      if (off < 1e-30) break;
      for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) {
        if (Math.abs(A[p][q]) < 1e-300) continue;
        const theta = (A[q][q] - A[p][p]) / (2 * A[p][q]), t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1), s = t * c;
        for (let k = 0; k < n; k++) { const akp = A[k][p], akq = A[k][q]; A[k][p] = c * akp - s * akq; A[k][q] = s * akp + c * akq; }
        for (let k = 0; k < n; k++) { const apk = A[p][k], aqk = A[q][k]; A[p][k] = c * apk - s * aqk; A[q][k] = s * apk + c * aqk; }
        for (let k = 0; k < n; k++) { const vkp = V[k][p], vkq = V[k][q]; V[k][p] = c * vkp - s * vkq; V[k][q] = s * vkp + c * vkq; }
      }
    }
    const order = A.map((_, i) => i).sort((a, b) => A[b][b] - A[a][a]);
    return { values: order.map(i => A[i][i]), vectors: V.map(row => order.map(i => row[i])) };
  }
  /** Rows (observations) with every value finite, from columns of equal meaning. */
  function completeRows(cols) {
    const n = Math.min(...cols.map(c => c.length)), rows = [], used = [];
    for (let i = 0; i < n; i++) { const r = cols.map(c => +c[i]); if (r.every(fin)) { rows.push(r); used.push(i); } }
    return { rows, used };
  }

  // ---------------------------------------------------------------- principal components
  /** PCA of variables given as columns. opts: { standardize (true: the correlation matrix), components }. Answers
   *  { eigenvalues, explained, cumulative, loadings (variable × component), scores (row × component), rows (used),
   *  means, sds, n, p }. Each component's sign is chosen so that its largest loading is positive. */
  function pca(cols, opts) {
    opts = opts || {};
    if (cols.length < 2) throw new Error('Principal components need at least two variables.');
    const { rows, used } = completeRows(cols), n = rows.length, p = cols.length;
    if (n < 3) throw new Error('Principal components need at least three complete rows.');
    const std = opts.standardize !== false;
    const means = cols.map((_, j) => rows.reduce((s, r) => s + r[j], 0) / n);
    const sds = cols.map((_, j) => Math.sqrt(rows.reduce((s, r) => s + (r[j] - means[j]) ** 2, 0) / (n - 1)));
    if (std && sds.some(v => !(v > 0))) throw new Error('A variable is constant: it cannot be standardized.');
    const Z = rows.map(r => r.map((v, j) => (v - means[j]) / (std ? sds[j] : 1)));
    const C = Array.from({ length: p }, (_, a) => Array.from({ length: p }, (_, b) => Z.reduce((s, r) => s + r[a] * r[b], 0) / (n - 1)));
    const e = eigSym(C), k = Math.min(opts.components || p, p);
    const total = e.values.reduce((s, v) => s + Math.max(0, v), 0);
    const vec = e.vectors.map(row => row.slice(0, k));
    for (let c = 0; c < k; c++) {
      let big = 0;
      for (let j = 0; j < p; j++) if (Math.abs(vec[j][c]) > Math.abs(vec[big][c])) big = j;
      if (vec[big][c] < 0) for (let j = 0; j < p; j++) vec[j][c] = -vec[j][c];
    }
    const eigenvalues = e.values.slice(0, k).map(v => Math.max(0, v));
    const explained = eigenvalues.map(v => v / total);
    const cumulative = explained.map((_, i) => explained.slice(0, i + 1).reduce((s, v) => s + v, 0));
    const scores = Z.map(r => Array.from({ length: k }, (_, c) => r.reduce((s, v, j) => s + v * vec[j][c], 0)));
    return { eigenvalues, explained, cumulative, eigenvectors: vec, loadings: vec.map(row => row.map((v, c) => v * Math.sqrt(eigenvalues[c]))), scores, rows: used, means, sds, n, p, standardized: std };
  }

  // ---------------------------------------------------------------- clustering
  /** A small seeded random number generator (mulberry32), for reproducible k-means starts. */
  function rng(seed) { let a = (seed >>> 0) || 1; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  const d2 = (a, b) => { let s = 0; for (let j = 0; j < a.length; j++) s += (a[j] - b[j]) ** 2; return s; };
  /** k-means of observations (rows of numbers): k-means++ starts, Lloyd iterations, the best of opts.starts (10).
   *  Answers { labels (0 … k−1, ordered by cluster size), centers, sizes, inertia (within sum of squares), iterations }. */
  function kmeans(rows, k, opts) {
    opts = opts || {};
    const n = rows.length;
    k = Math.round(k);
    if (!(k >= 1) || k > n) throw new Error('The number of clusters must be between 1 and the number of observations (' + n + ').');
    const rand = rng(opts.seed || 12345), starts = opts.starts || 10, maxIter = opts.maxIter || 300;
    let best = null;
    for (let st = 0; st < starts; st++) {
      // k-means++
      const centers = [rows[Math.floor(rand() * n)].slice()], dist = rows.map(r => d2(r, centers[0]));
      while (centers.length < k) {
        const tot = dist.reduce((s, v) => s + v, 0);
        let pick = 0;
        if (tot > 0) { let u = rand() * tot; for (pick = 0; pick < n - 1; pick++) { u -= dist[pick]; if (u <= 0) break; } } else pick = Math.floor(rand() * n);
        centers.push(rows[pick].slice());
        rows.forEach((r, i) => { dist[i] = Math.min(dist[i], d2(r, centers[centers.length - 1])); });
      }
      const labels = new Array(n).fill(-1);
      let it = 0;
      for (; it < maxIter; it++) {
        let moved = false;
        rows.forEach((r, i) => { let b = 0, bd = Infinity; centers.forEach((c, j) => { const v = d2(r, c); if (v < bd) { bd = v; b = j; } }); if (labels[i] !== b) { labels[i] = b; moved = true; } });
        const sums = centers.map(c => c.map(() => 0)), cnt = new Array(k).fill(0);
        rows.forEach((r, i) => { cnt[labels[i]]++; r.forEach((v, j) => { sums[labels[i]][j] += v; }); });
        sums.forEach((s, j) => { if (cnt[j]) centers[j] = s.map(v => v / cnt[j]); });
        if (!moved) break;
      }
      const inertia = rows.reduce((s, r, i) => s + d2(r, centers[labels[i]]), 0);
      if (!best || inertia < best.inertia - 1e-12) best = { labels: labels.slice(), centers: centers.map(c => c.slice()), inertia, iterations: it + 1 };
    }
    // clusters numbered by size (largest first), for a stable report
    const sizes = new Array(k).fill(0);
    best.labels.forEach(l => { sizes[l]++; });
    const order = sizes.map((_, j) => j).sort((a, b) => sizes[b] - sizes[a] || a - b), rank = new Array(k);
    order.forEach((j, r) => { rank[j] = r; });
    return { labels: best.labels.map(l => rank[l]), centers: order.map(j => best.centers[j]), sizes: order.map(j => sizes[j]), inertia: best.inertia, iterations: best.iterations };
  }
  /** Agglomerative clustering of observations (rows). method: 'ward' (default), 'single', 'complete', 'average'.
   *  Answers { merges: [[a, b, distance, size]] (SciPy's linkage: clusters 0 … n−1 are the observations, n + i the i-th
   *  merge), order (leaves in dendrogram order) }. */
  function hclust(rows, method) {
    method = method || 'ward';
    if (!['ward', 'single', 'complete', 'average'].includes(method)) throw new Error('Unknown linkage method "' + method + '".');
    const n = rows.length;
    if (n < 2) throw new Error('Clustering needs at least two observations.');
    // distances between active clusters (Lance–Williams updates); Ward works on Euclidean distances
    const D = Array.from({ length: 2 * n - 1 }, () => null), size = new Array(2 * n - 1).fill(1), active = new Set();
    for (let i = 0; i < n; i++) { D[i] = new Map(); active.add(i); }
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { const v = Math.sqrt(d2(rows[i], rows[j])); D[i].set(j, v); D[j].set(i, v); }
    const merges = [];
    for (let step = 0; step < n - 1; step++) {
      let bi = -1, bj = -1, bd = Infinity;
      for (const i of active) for (const [j, v] of D[i]) if (j > i && (v < bd || (v === bd && (i < bi || (i === bi && j < bj))))) { bd = v; bi = i; bj = j; }
      const nw = n + step, si = size[bi], sj = size[bj];
      size[nw] = si + sj;
      D[nw] = new Map();
      for (const k of active) {
        if (k === bi || k === bj) continue;
        const dik = D[bi].get(k), djk = D[bj].get(k), sk = size[k];
        let v;
        if (method === 'single') v = Math.min(dik, djk);
        else if (method === 'complete') v = Math.max(dik, djk);
        else if (method === 'average') v = (si * dik + sj * djk) / (si + sj);
        else v = Math.sqrt(((si + sk) * dik * dik + (sj + sk) * djk * djk - sk * bd * bd) / (si + sj + sk));
        D[nw].set(k, v); D[k].set(nw, v); D[k].delete(bi); D[k].delete(bj);
      }
      active.delete(bi); active.delete(bj); active.add(nw);
      merges.push([Math.min(bi, bj), Math.max(bi, bj), bd, si + sj]);
    }
    const order = [], walk = c => { if (c < n) order.push(c); else { walk(merges[c - n][0]); walk(merges[c - n][1]); } };
    walk(2 * n - 2);
    return { merges, order, n, method };
  }
  /** Cluster labels (1 … k) from a hierarchical clustering cut into k clusters, numbered by first appearance. */
  function cutTree(tree, k) {
    const n = tree.n, parent = Array.from({ length: 2 * n - 1 }, (_, i) => i);
    const find = x => { while (parent[x] !== x) x = parent[x] = parent[parent[x]]; return x; };
    for (let s = 0; s < n - k; s++) { const [a, b] = tree.merges[s]; parent[find(a)] = n + s; parent[find(b)] = n + s; }
    const ids = new Map();
    return Array.from({ length: n }, (_, i) => { const r = find(i); if (!ids.has(r)) ids.set(r, ids.size + 1); return ids.get(r); });
  }

  // ---------------------------------------------------------------- ROC curves
  /** The ROC curve of scores against a binary truth (true/1 = positive). Higher scores mean "positive" unless
   *  opts.lowerIsPositive. Answers { fpr, tpr, thresholds, auc, se (Hanley–McNeil), lo, hi (95 %), p (AUC = 0.5, from
   *  the Mann–Whitney test), best: { threshold, sensitivity, specificity, youden }, nPos, nNeg }. */
  function roc(scores, truth, opts) {
    opts = opts || {};
    const pts = [];
    for (let i = 0; i < Math.min(scores.length, truth.length); i++) {
      const s = +scores[i], t = truth[i];
      if (!fin(s) || t === null || t === undefined || t === '' || (typeof t === 'number' && !isFinite(t))) continue;
      pts.push({ s: opts.lowerIsPositive ? -s : s, pos: t === true || t === 1 || t === '1' || t === opts.positive });
    }
    const nPos = pts.filter(p => p.pos).length, nNeg = pts.length - nPos;
    if (!nPos || !nNeg) throw new Error('A ROC curve needs both positive and negative cases.');
    pts.sort((a, b) => b.s - a.s);
    const fpr = [0], tpr = [0], thresholds = [Infinity];
    let tp = 0, fp = 0;
    for (let i = 0; i < pts.length; i++) {
      if (pts[i].pos) tp++; else fp++;
      if (i === pts.length - 1 || pts[i + 1].s !== pts[i].s) { fpr.push(fp / nNeg); tpr.push(tp / nPos); thresholds.push(opts.lowerIsPositive ? -pts[i].s : pts[i].s); }
    }
    let auc = 0;
    for (let i = 1; i < fpr.length; i++) auc += (fpr[i] - fpr[i - 1]) * (tpr[i] + tpr[i - 1]) / 2;
    const q1 = auc / (2 - auc), q2 = 2 * auc * auc / (1 + auc);
    const se = Math.sqrt(Math.max(0, (auc * (1 - auc) + (nPos - 1) * (q1 - auc * auc) + (nNeg - 1) * (q2 - auc * auc)) / (nPos * nNeg)));
    const pos = pts.filter(p => p.pos).map(p => p.s), neg = pts.filter(p => !p.pos).map(p => p.s);
    const mw = S().mannWhitney(pos, neg);
    let best = null;
    for (let i = 1; i < fpr.length; i++) { const j = tpr[i] - fpr[i]; if (!best || j > best.youden) best = { threshold: thresholds[i], sensitivity: tpr[i], specificity: 1 - fpr[i], youden: j }; }
    return { fpr, tpr, thresholds, auc, se, lo: Math.max(0, auc - 1.959963984540054 * se), hi: Math.min(1, auc + 1.959963984540054 * se), p: mw.p, best, nPos, nNeg };
  }

  // ---------------------------------------------------------------- survival
  /** Kaplan–Meier estimate. time: durations; event: 1 (or true) for an event, 0 for censored. Answers
   *  { steps: [{ t, atRisk, events, censored, S, se (Greenwood), lo, hi (95 %, log–log) }], median, n, events }. */
  function kaplanMeier(time, event) {
    const obs = [];
    for (let i = 0; i < Math.min(time.length, event.length); i++) { const t = +time[i], e = event[i]; if (fin(t) && e !== null && e !== undefined && e !== '' && !(typeof e === 'number' && !isFinite(e))) obs.push({ t, e: e === true || +e === 1 }); }
    if (!obs.length) throw new Error('No survival times with an event or censoring indicator.');
    obs.sort((a, b) => a.t - b.t);
    let atRisk = obs.length, Sv = 1, g = 0;
    const steps = [], z = 1.959963984540054;
    for (let i = 0; i < obs.length;) {
      const t = obs[i].t;
      let d = 0, c = 0;
      while (i < obs.length && obs[i].t === t) { if (obs[i].e) d++; else c++; i++; }
      if (d) { Sv *= 1 - d / atRisk; if (atRisk > d) g += d / (atRisk * (atRisk - d)); else g = Infinity; }
      const se = Sv * Math.sqrt(g);
      let lo = NaN, hi = NaN;
      if (Sv > 0 && Sv < 1 && isFinite(g)) { const v = Math.sqrt(g) / Math.log(Sv), l = Math.log(-Math.log(Sv)); lo = Math.exp(-Math.exp(l - z * v)); hi = Math.exp(-Math.exp(l + z * v)); }
      else if (Sv === 1) { lo = 1; hi = 1; }
      steps.push({ t, atRisk, events: d, censored: c, S: Sv, se: isFinite(se) ? se : NaN, lo: Math.min(lo, hi), hi: Math.max(lo, hi) });
      atRisk -= d + c;
    }
    const med = steps.find(s => s.S <= 0.5);
    return { steps, median: med ? med.t : NaN, n: obs.length, events: obs.filter(o => o.e).length };
  }
  /** Log-rank test of two or more groups [{ time, event }]: { chi2, df, p, observed, expected }. */
  function logRank(groups) {
    if (groups.length < 2) throw new Error('The log-rank test needs at least two groups.');
    const all = [];
    groups.forEach((g, k) => { for (let i = 0; i < Math.min(g.time.length, g.event.length); i++) { const t = +g.time[i], e = g.event[i]; if (fin(t) && e !== null && e !== undefined && e !== '') all.push({ t, e: e === true || +e === 1, k }); } });
    all.sort((a, b) => a.t - b.t);
    const G = groups.length, atRisk = new Array(G).fill(0);
    all.forEach(o => { atRisk[o.k]++; });
    const O = new Array(G).fill(0), E = new Array(G).fill(0), V = Array.from({ length: G }, () => new Array(G).fill(0));
    for (let i = 0; i < all.length;) {
      const t = all[i].t, d = new Array(G).fill(0), out = new Array(G).fill(0);
      while (i < all.length && all[i].t === t) { if (all[i].e) d[all[i].k]++; out[all[i].k]++; i++; }
      const D = d.reduce((a, b) => a + b, 0), N = atRisk.reduce((a, b) => a + b, 0);
      if (D && N > 0) {
        for (let a = 0; a < G; a++) {
          O[a] += d[a]; E[a] += D * atRisk[a] / N;
          if (N > 1) for (let b = 0; b < G; b++) V[a][b] += D * (N - D) / (N - 1) * (atRisk[a] / N) * ((a === b ? 1 : 0) - atRisk[b] / N);
        }
      }
      for (let a = 0; a < G; a++) atRisk[a] -= out[a];
    }
    // χ² = (O − E)ᵀ V⁻¹ (O − E) over the first G − 1 groups
    const m = G - 1, diff = O.slice(0, m).map((v, a) => v - E[a]), Vm = V.slice(0, m).map(r => r.slice(0, m));
    const sol = BP.fit ? BP.fit.solve(Vm, diff) : null;
    if (!sol) throw new Error('The log-rank test could not be computed (no events, or one group only at risk).');
    const chi2 = diff.reduce((s, v, a) => s + v * sol[a], 0);
    return { chi2, df: m, p: 1 - S().pchisq(chi2, m), observed: O, expected: E };
  }

  // ---------------------------------------------------------------- repeated measures
  /** One-way repeated-measures ANOVA: one column per condition, one row per subject (rows with a missing value are left
   *  out). Answers { F, df1, df2, p, ssCond, ssSubj, ssErr, n, k, gg, hf (sphericity epsilons), pGG, pHF, mauchly:
   *  { W, chi2, df, p } (k > 2), means }. */
  function rmAnova(cols) {
    const k = cols.length;
    if (k < 2) throw new Error('Repeated measures need at least two conditions (columns).');
    const { rows } = completeRows(cols), n = rows.length;
    if (n < 2) throw new Error('Repeated measures need at least two complete subjects (rows).');
    const grand = rows.reduce((s, r) => s + r.reduce((a, b) => a + b, 0), 0) / (n * k);
    const condMeans = cols.map((_, j) => rows.reduce((s, r) => s + r[j], 0) / n), subjMeans = rows.map(r => r.reduce((a, b) => a + b, 0) / k);
    let ssTot = 0;
    rows.forEach(r => r.forEach(v => { ssTot += (v - grand) ** 2; }));
    const ssCond = n * condMeans.reduce((s, m) => s + (m - grand) ** 2, 0), ssSubj = k * subjMeans.reduce((s, m) => s + (m - grand) ** 2, 0);
    const ssErr = Math.max(0, ssTot - ssCond - ssSubj), df1 = k - 1, df2 = (k - 1) * (n - 1);
    const F = (ssCond / df1) / (ssErr / df2), p = ssErr > 0 ? 1 - S().pf(F, df1, df2) : 0;
    // sphericity: Greenhouse–Geisser from the double-centred covariance; Huynh–Feldt (with Lecoutre's correction)
    const Cv = Array.from({ length: k }, (_, a) => Array.from({ length: k }, (_, b) => rows.reduce((s, r) => s + (r[a] - condMeans[a]) * (r[b] - condMeans[b]), 0) / (n - 1)));
    const rm = Cv.map(r => r.reduce((a, b) => a + b, 0) / k), gm = rm.reduce((a, b) => a + b, 0) / k;
    const Dc = Cv.map((r, a) => r.map((v, b) => v - rm[a] - rm[b] + gm));
    let tr = 0, tr2 = 0;
    for (let a = 0; a < k; a++) { tr += Dc[a][a]; for (let b = 0; b < k; b++) tr2 += Dc[a][b] * Dc[a][b]; }
    const gg = Math.min(1, tr * tr / ((k - 1) * tr2));
    const hf = Math.min(1, (n * (k - 1) * gg - 2) / ((k - 1) * (n - 1 - (k - 1) * gg)));
    const pAt = e => (ssErr > 0 ? 1 - S().pf(F, df1 * e, df2 * e) : 0);
    const out = { F, df1, df2, p, ssCond, ssSubj, ssErr, ssTot, n, k, means: condMeans, gg, hf: Math.max(hf, gg), pGG: pAt(gg), pHF: pAt(Math.max(hf, gg)) };
    if (k > 2 && n > k - 1) {
      // Mauchly's test on k − 1 orthonormal contrasts (Helmert)
      const Hm = [];
      for (let i = 1; i < k; i++) { const row = new Array(k).fill(0), c = 1 / Math.sqrt(i * (i + 1)); for (let j = 0; j < i; j++) row[j] = c; row[i] = -i * c; Hm.push(row); }
      const Sc = Hm.map(ra => Hm.map(rb => { let s = 0; for (let a = 0; a < k; a++) for (let b = 0; b < k; b++) s += ra[a] * Cv[a][b] * rb[b]; return s; }));
      const m = k - 1, det = detOf(Sc), trS = Sc.reduce((s, r, i) => s + r[i], 0);
      const W = det / Math.pow(trS / m, m), f = 1 - (2 * m * m + m + 2) / (6 * m * (n - 1)), chi2 = -(n - 1) * f * Math.log(W), df = m * (m + 1) / 2 - 1;
      out.mauchly = { W, chi2, df, p: W > 0 ? 1 - S().pchisq(chi2, df) : 0 };
    }
    return out;
  }
  function detOf(M) {
    const n = M.length, A = M.map(r => r.slice());
    let det = 1;
    for (let c = 0; c < n; c++) {
      let piv = c;
      for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
      if (Math.abs(A[piv][c]) < 1e-300) return 0;
      if (piv !== c) { [A[piv], A[c]] = [A[c], A[piv]]; det = -det; }
      det *= A[c][c];
      for (let r = c + 1; r < n; r++) { const f = A[r][c] / A[c][c]; for (let j = c; j < n; j++) A[r][j] -= f * A[c][j]; }
    }
    return det;
  }

  // ---------------------------------------------------------------- Dunn's test
  /** p-values adjusted for multiple comparisons: 'bonferroni', 'holm', 'bh' (Benjamini–Hochberg) or 'none'. */
  function adjustP(ps, method) {
    const m = ps.length;
    if (!method || method === 'none') return ps.slice();
    if (method === 'bonferroni') return ps.map(p => Math.min(1, p * m));
    const idx = ps.map((_, i) => i).sort((a, b) => ps[a] - ps[b]), out = new Array(m);
    if (method === 'holm') { let run = 0; idx.forEach((i, r) => { run = Math.max(run, Math.min(1, (m - r) * ps[i])); out[i] = run; }); return out; }
    if (method === 'bh') { let run = 1; for (let r = m - 1; r >= 0; r--) { const i = idx[r]; run = Math.min(run, ps[i] * m / (r + 1)); out[i] = Math.min(1, run); } return out; }
    throw new Error('Unknown adjustment "' + method + '".');
  }
  /** Dunn's post-hoc test after Kruskal–Wallis (with the tie correction). groups: arrays of numbers. Answers
   *  { pairs: [{ a, b, diff (of mean ranks), z, p, pAdj }], meanRanks, adjust }. */
  function dunn(groups, adjust) {
    adjust = adjust || 'holm';
    const gs = groups.map(g => g.map(Number).filter(fin));
    if (gs.length < 2 || gs.some(g => !g.length)) throw new Error("Dunn's test needs at least two groups with values.");
    const all = [];
    gs.forEach((g, k) => g.forEach(v => all.push({ v, k })));
    all.sort((a, b) => a.v - b.v);
    const N = all.length, ranks = new Array(N);
    let ties = 0;
    for (let i = 0; i < N;) { let j = i; while (j + 1 < N && all[j + 1].v === all[i].v) j++; const r = (i + j) / 2 + 1, t = j - i + 1; for (let q = i; q <= j; q++) ranks[q] = r; ties += t * t * t - t; i = j + 1; }
    const sums = new Array(gs.length).fill(0);
    all.forEach((o, i) => { sums[o.k] += ranks[i]; });
    const meanRanks = sums.map((s, k) => s / gs[k].length), base = N * (N + 1) / 12 - ties / (12 * (N - 1));
    const pairs = [];
    for (let a = 0; a < gs.length; a++) for (let b = a + 1; b < gs.length; b++) {
      const diff = meanRanks[a] - meanRanks[b], z = diff / Math.sqrt(base * (1 / gs[a].length + 1 / gs[b].length));
      pairs.push({ a, b, diff, z, p: 2 * (1 - S().pnorm(Math.abs(z))) });
    }
    const adj = adjustP(pairs.map(q => q.p), adjust);
    pairs.forEach((q, i) => { q.pAdj = adj[i]; });
    return { pairs, meanRanks, adjust };
  }

  Object.assign(BP.stats, { eigSym, pca, kmeans, hclust, cutTree, roc, kaplanMeier, logRank, rmAnova, adjustP, dunn });
})(typeof window !== 'undefined' ? (window.BP = window.BP || {}) : (globalThis.BP = globalThis.BP || {}));
