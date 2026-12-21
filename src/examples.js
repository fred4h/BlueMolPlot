/* BlueMolPlot — example projects (BP.examples): small, realistic data sets with graphs, to try the features. */
(function (BP) {
  'use strict';
  const D = BP.data, G = BP.graph, M = BP.make;
  function rng(seed) { let s = seed >>> 0 || 1; const u = () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; return { u, n: () => Math.sqrt(-2 * Math.log(u())) * Math.cos(2 * Math.PI * u()) }; }
  const round = (v, d) => +v.toFixed(d);
  const sel = (b, s, cols) => ({ book: b.id, sheet: s.id, cols: cols.map(c => c.id) });

  const LIST = [
    { id: 'spectrum', name: 'Spectrum with peaks', build(p) {
      const r = rng(11), b = D.newBook(p, { name: 'Spectrum', ncols: 0 }), s = b.sheets[0];
      const x = [], y = [];
      for (let k = 0; k <= 1200; k++) { const w = 400 + k * 3; x.push(w); y.push(round(0.05 + 0.00004 * (w - 400) + 0.9 * Math.exp(-((w - 1050) ** 2) / (2 * 18 ** 2)) + 0.55 * Math.exp(-((w - 1180) ** 2) / (2 * 25 ** 2)) + 0.7 / (1 + ((w - 1600) / 14) ** 2) + 1.1 * Math.exp(-((w - 2920) ** 2) / (2 * 30 ** 2)) + 0.6 * Math.exp(-((w - 2850) ** 2) / (2 * 22 ** 2)) + 0.008 * r.n(), 5)); }
      const cx = D.addColumn(s, { longName: 'Wavenumber', units: 'cm^{−1}', role: 'X', data: x }), cy = D.addColumn(s, { longName: 'Absorbance', units: 'a.u.', data: y });
      const g = M.plotColumns(p, sel(b, s, [cx, cy]), 'line');
      g.name = 'Spectrum'; g.layers[0].axes.x.reverse = true;
      p.notes = 'Try Analysis › Find peaks (fit them with Gaussians), Analysis › Baseline and Analysis › Smoothing.';
      return g;
    } },
    { id: 'kinetics', name: 'Exponential decay (kinetics)', build(p) {
      const r = rng(5), b = D.newBook(p, { name: 'Kinetics', ncols: 0 }), s = b.sheets[0], t = [], a = [], e = [];
      for (let k = 0; k <= 30; k++) { const tt = k * 0.5; t.push(tt); const sd = 0.02 + 0.03 * Math.exp(-tt / 3); a.push(round(0.12 + 1.6 * Math.exp(-tt / 3.2) + sd * r.n(), 4)); e.push(round(sd, 4)); }
      const ct = D.addColumn(s, { longName: 'Time', units: 's', role: 'X', data: t }), ca = D.addColumn(s, { longName: 'Absorbance', units: 'a.u.', data: a });
      D.addColumn(s, { longName: 'SD', role: 'yErr', data: e });
      const g = M.plotColumns(p, sel(b, s, [ct, ca]), 'scatter');
      g.name = 'Decay';
      p.notes = 'Analysis › Curve fitting › Built-in function › Exponential decay, with instrumental weighting from the SD column.';
      return g;
    } },
    { id: 'doseresp', name: 'Dose–response (IC50)', build(p) {
      const r = rng(9), b = D.newBook(p, { name: 'DoseResponse', ncols: 0 }), s = b.sheets[0], ld = [], y1 = [], y2 = [];
      for (let k = 0; k <= 14; k++) { const L = -3 + k * 0.5; ld.push(L); y1.push(round(2 + 96 / (1 + Math.pow(10, (0.2 - L) * 1.1)) + 3 * r.n(), 2)); y2.push(round(4 + 92 / (1 + Math.pow(10, (1.3 - L) * 0.9)) + 3 * r.n(), 2)); }
      const cl = D.addColumn(s, { longName: 'log [Drug]', units: 'log µM', role: 'X', data: ld }), c1 = D.addColumn(s, { longName: 'Compound A', units: '% inhibition', data: y1 }), c2 = D.addColumn(s, { longName: 'Compound B', units: '% inhibition', data: y2 });
      const g = M.plotColumns(p, sel(b, s, [cl, c1, c2]), 'scatter');
      g.name = 'DoseResponse'; g.layers[0].axes.y.title = 'Inhibition (%)';
      p.notes = 'Select the graph, click one series, then Analysis › Curve fitting › Built-in function › Dose–response: IC50 = 10^LOGx0.';
      return g;
    } },
    { id: 'groups', name: 'Groups for statistics', build(p) {
      const r = rng(21), b = D.newBook(p, { name: 'Groups', ncols: 0 }), s = b.sheets[0];
      const defs = [['Control', 10, 1.6], ['Drug A', 12.2, 1.8], ['Drug B', 9.1, 2.6], ['Drug C', 10.6, 1.2]], cols = [];
      for (const [nm, m, sd] of defs) cols.push(D.addColumn(s, { longName: nm, units: 'µM', data: Array.from({ length: 24 }, () => round(m + sd * r.n(), 2)) }));
      const g = M.plotColumns(p, sel(b, s, cols), 'box');
      g.name = 'Boxes'; g.layers[0].plots[0].style.showPoints = true;
      const g2 = M.plotColumns(p, sel(b, s, cols), 'violin'); g2.name = 'Violins';
      p.notes = 'Select the four columns: Statistics › ANOVA (with Tukey post hoc), Statistics › Normality tests, Statistics › Nonparametric tests.';
      return g;
    } },
    { id: 'md', name: 'MD trajectory analysis', build(p) {
      const r = rng(3), b = D.newBook(p, { name: 'MD', ncols: 0 }), s = b.sheets[0], t = [], rmsd = [], rg = [], e = [];
      let drift = 0;
      for (let k = 0; k <= 500; k++) { const tt = k * 0.2; t.push(round(tt, 1)); drift += 0.002 * r.n(); rmsd.push(round(2.1 * (1 - Math.exp(-tt / 8)) + 0.15 * Math.sin(tt / 6) + 0.08 * r.n() + drift, 3)); rg.push(round(15.2 + 0.25 * Math.sin(tt / 11) + 0.05 * r.n(), 3)); e.push(round(-45210 - 35 * (1 - Math.exp(-tt / 10)) + 25 * r.n(), 1)); }
      const ct = D.addColumn(s, { longName: 'Time', units: 'ns', role: 'X', data: t }), c1 = D.addColumn(s, { longName: 'RMSD', units: 'Å', data: rmsd }), c2 = D.addColumn(s, { longName: 'R_{g}', units: 'Å', comments: 'radius of gyration', data: rg }), c3 = D.addColumn(s, { longName: 'E_{pot}', units: 'kcal/mol', comments: 'potential energy', data: e });
      const g = M.plotColumns(p, sel(b, s, [ct, c1, c2, c3]), 'line', { layout: 'vertical' });
      g.name = 'Trajectory';
      const h2 = M.plotColumns(p, sel(b, s, [c1]), 'histogram'); h2.name = 'RMSD histogram'; h2.layers[0].plots[0].style.curve = true;
      p.notes = 'Import your own cpptraj .dat, GROMACS .xvg, Amber mdout or NAMD log with File › Import. Statistics › Descriptive statistics gives the averages; Analysis › Smoothing the running averages.';
      return g;
    } },
    { id: 'surface', name: '3D surface and contour', build(p) {
      const m = D.newMatrix(p, { name: 'Landscape', nx: 61, ny: 61, x0: -3, x1: 3, y0: -3, y1: 3, zName: 'Free energy', zUnits: 'kcal/mol', xName: 'CV 1', yName: 'CV 2' });
      D.matrixFromFormula(m, '3 - 2.4*exp(-((x-1)^2 + (y-0.8)^2)/0.7) - 2.9*exp(-((x+1.2)^2 + (y+1)^2)/0.9) + 0.25*(x^2 + y^2)/3');
      const g = M.plotMatrix(p, m, 'contour'); g.name = 'Contour';
      g.layers[0].plots[0].style.colormap = 'viridis';
      const g2 = M.plotMatrix(p, m, 'surface'); g2.name = 'Surface';
      p.notes = 'Drag the 3D box to turn it. Matrix › Set size and values changes the formula.';
      return g2;
    } },
    { id: 'bars', name: 'Bar charts', build(p) {
      const b = D.newBook(p, { name: 'Yields', ncols: 0 }), s = b.sheets[0];
      const cs = D.addColumn(s, { longName: 'Solvent', role: 'X', type: 'text', data: ['Water', 'Methanol', 'Ethanol', 'DMSO', 'Acetone', 'Toluene'] });
      const a = D.addColumn(s, { longName: 'Route 1', units: '%', data: [42, 61, 58, 77, 49, 23] }), ea = D.addColumn(s, { longName: 'SD 1', role: 'yErr', data: [4, 5, 3, 6, 5, 3] });
      const c = D.addColumn(s, { longName: 'Route 2', units: '%', data: [38, 55, 66, 71, 57, 31] }), ec = D.addColumn(s, { longName: 'SD 2', role: 'yErr', data: [3, 6, 4, 5, 4, 4] });
      void ea; void ec;
      const g = M.plotColumns(p, sel(b, s, [cs, a, c]), 'column'); g.name = 'Yields';
      g.layers[0].axes.y.title = 'Yield (%)';
      const g2 = M.plotColumns(p, sel(b, s, [cs, a]), 'pie'); g2.name = 'Shares';
      return g;
    } }
  ];
  /** A new project with the example's data and graphs. */
  function build(id) {
    const ex = LIST.find(e => e.id === id);
    if (!ex) throw new Error('Unknown example: ' + id);
    const p = D.newProject(ex.name);
    const g = ex.build(p);
    if (p.notes) { D.newNote(p, { name: 'ReadMe', text: ex.name + '\n\n' + p.notes + '\n' }); delete p.notes; }
    p.active = g ? g.id : p.windows[0].id;
    return p;
  }
  BP.examples = { LIST, build };
})(typeof window !== 'undefined' ? (window.BP = window.BP || {}) : (globalThis.BP = globalThis.BP || {}));
