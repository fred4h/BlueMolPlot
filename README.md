# BlueMolPlot

*(formerly BluePlot)*

**Worksheets, scientific graphs, curve fitting and statistics** — a desktop program for Linux, Windows and macOS, in
the spirit of Origin and QtiPlot, built the same way as [BlueMolecule](https://github.com/fred4h/BlueMolecule):
one plain-JavaScript page, wrapped by [Tauri 2](https://tauri.app) in a native window with its own icon, installers
and "Open with" entries.

> **A vibe-coded project.** BlueMolPlot's code was written by an AI assistant (Claude, by Anthropic) from its author's
> instructions. The statistics and fits are checked by automated tests against SciPy and NumPy, and the interface by
> tests in a real browser — but, as with any software, check results that matter against another tool.

![The groups example: box plots, statistics in the results](docs/images/statistics.png)

## What it does

**Data**
- Projects with folders of **workbooks** (several sheets each), **matrices**, **graphs** and **notes**; saved as one
  `.bplot` file. Undo and redo; unsaved work is recovered after a crash.
- A **windowed workspace** like Origin's and QtiPlot's (not tabs): worksheets, graphs and matrices side by side, moved
  and resized freely, minimized, maximized, cascaded or tiled, on a workspace that scrolls both ways as far as they
  reach; their places are saved with the project.
- **Opens QtiPlot and Origin projects**: QtiPlot `.qti` and `.qti.gz` with tables, matrices, notes, folders and graphs;
  Origin `.opj` (Origin 4 to 2022b) and `.opju` (2018 and later) with workbooks, matrices, notes, folders and graphs;
  Origin column formulas that BlueMolPlot can compute become kept formulas. What could not be brought over is listed in
  the Results.
- Columns with a **role** (X, Y, Z, X error, Y error, label), long name, units and comments, like Origin.
- **Column formulas** (`B = (A - mean(A)) / sd(A)`), kept and recalculated when the data change; series and random
  numbers; sort, filter, transpose, stack and unstack; statistics on rows; normalisation.
- Copy and paste with Excel and LibreOffice; status bar with N, mean, SD, sum, min and max of the selection.
- **Import**: CSV, TSV, DAT and other text tables (delimiter and decimal comma found automatically, names, units and
  comment rows), Excel `.xlsx` and `.xls`, OpenDocument `.ods`, JSON, GROMACS `.xvg`, Amber `mdout`, NAMD logs,
  cpptraj output, MATLAB `.mat` (up to v7.3), netCDF (classic and netCDF-4), HDF5, SQLite files, gzip-compressed files. **Export**: CSV, TSV, text, Excel, JSON, LaTeX (booktabs), HTML.
- **From BlueMolecule and BlueMolDraft**: **→ BlueMolPlot** in [BlueMolecule](https://github.com/fred4h/BlueMolecule)
  (any plot: IR, Raman, UV-Vis and NMR spectra, optimisation and scan profiles…) and in
  [BlueMolDraft](https://github.com/fred4h/BlueMolDraft) (predicted NMR and MS spectra) opens here as a workbook and
  its graph, with the axes as they were. See [the Blue link](docs/blue-link.md).
- Matrices from a formula or from scattered X, Y, Z columns (gridded), and back to columns.

**Graphs** (32 plot types, plus stacked and multi-panel variants)
- Line, scatter, line + symbol, spline, step, stem, X and Y error bars, error bands, bubble, colour-mapped scatter,
  vectors, functions y = f(x); columns and bars (grouped, stacked, 100 %), floating bars, areas, pie and doughnut;
  histogram (with a fitted distribution curve), box, violin, mean ± SD/SE/CI with the points, kernel density, ECDF,
  normal Q–Q; heat map, filled contour, **3D surface**, 3D bars, 3D scatter and 3D line; polar, radar and ternary;
  axis breaks.
- Several layers: double Y axes, stacked panels sharing X, grids of panels, insets, waterfall offsets.
- Axes: linear, log₁₀, ln, log₂, 1/x, √x and probability scales; reversed axes; tick steps and minor ticks; number
  formats (decimal, scientific, ×10ⁿ, engineering, percent, dates); grids; categorical axes.
- Rich text everywhere (`x^{2}`, `CO_{2}`, `\alpha`, `\Delta`, `\circ`, `\bf{…}`), text, arrows, lines, rectangles,
  ellipses, reference lines; legends placed in the emptiest corner (or dragged); colour scales.
- Themes (including an 8-pt journal style and a dark one for slides), colour-blind-safe palettes (Okabe–Ito, Tol),
  journal page sizes.
- On screen: zoom by rectangle, pan, wheel zoom, a data reader, drag legends and labels, turn 3D graphs with the mouse,
  double-click anything to edit it, right-click for more.
- **Figures**: SVG, PDF and EPS (vector, text stays text), PNG, TIFF, JPEG and WebP at any resolution, with a
  transparent background if wanted; copy as a picture.

**Analysis**
- **Curve fitting** with a live preview: straight line (also through the origin), polynomials, multiple linear
  regression, and nonlinear least squares (Levenberg–Marquardt) with 25 built-in functions — exponentials, Gaussian,
  Lorentzian, pseudo-Voigt, Boltzmann, logistic, dose–response (IC50), Hill, Michaelis–Menten, Langmuir, Freundlich,
  Arrhenius, power, sine and more — or **your own formula**. Fixed parameters, bounds, instrumental or statistical
  weights; standard errors, t, p, 95 % confidence intervals, R², adjusted R², reduced χ², AICc and BIC;
  confidence and prediction bands, residuals.
- **Peaks**: finding by prominence, distance and width; heights, FWHM and areas; fitting several Gaussian, Lorentzian
  or pseudo-Voigt peaks at once on a baseline.
- **Signal processing**: smoothing (Savitzky–Golay, adjacent averaging, median, Gaussian, LOWESS, FFT), FFT spectra
  with windows, FFT filters (low, high, band-pass, band-stop), baselines (asymmetric least squares, iterative
  polynomial, anchor points), derivatives, integrals and areas, interpolation (linear, cubic spline, Akima, PCHIP),
  resampling, correlation, convolution, autocorrelation and envelopes.
- **Global fits** (one model on several datasets, with shared parameters), **surface fits** z = f(x, y) of matrices
  and XYZ columns, and fits that are **done again when their data change**.
- **Statistics**: descriptive statistics, frequency counts, normality tests (Shapiro–Wilk, Lilliefors,
  Anderson–Darling, D'Agostino–Pearson), distribution fitting, t-tests (one sample, two samples Student or Welch,
  paired; one- or two-sided), one-way ANOVA with Tukey and Bonferroni comparisons, Levene/Brown–Forsythe and
  Welch's ANOVA, repeated-measures ANOVA (Mauchly, Greenhouse–Geisser, Huynh–Feldt), two-way ANOVA (type III,
  interaction), Mann–Whitney, Wilcoxon, sign test, Kruskal–Wallis with Dunn's test, Friedman, Pearson, Spearman and
  Kendall correlation matrices, chi-square tests and Grubbs' outlier test; **principal components**, **k-means and
  hierarchical clustering**, **ROC curves** and **Kaplan–Meier survival** with the log-rank test.
- **Molecular dynamics**: free-energy profiles and maps from collective variables, block averaging of correlated
  series, and **WHAM** for umbrella sampling (Amber's and GROMACS/PLUMED's forms of the bias).
- **Pictures**: PNG, TIFF (8 to 32 bits, float), BMP, JPEG, GIF and WebP open as matrices; smoothing, median, edges,
  thresholds, background subtraction, rotations, crops, line profiles and particle counting; a **digitizer** reads
  the points of a graph in a picture.
- **Analysis templates** (a workbook with its fits, formulas and graphs, saved as `.bpt`) and **batch processing**:
  one template run on many data files, with a summary worksheet of the fit parameters and statistics.
- Every result goes to the **Results** log, which is saved with the project.

Not there (yet): a scripting console, connections to database servers (SQLite files open).

## Install

Download the latest release from the **[Releases page](https://github.com/fred4h/BlueMolPlot/releases)**. BlueMolPlot is a
desktop program of its own (its own window and icon, not a browser tab) with a built-in updater:

| System | Download | Install |
|---|---|---|
| Any 64-bit Linux, Arch included | `BlueMolPlot_VERSION_amd64.AppImage` | `chmod +x` it and run it; it updates itself |
| Ubuntu, Kubuntu, Debian… | `BlueMolPlot_VERSION_amd64.deb` | `sudo apt install ./BlueMolPlot_VERSION_amd64.deb` |
| Windows 10 and 11 | `BlueMolPlot_VERSION_x64-setup.exe` | Run it (no administrator rights needed); the first time, SmartScreen asks: *More info › Run anyway* ([details](docs/installation.md#windows)) |
| macOS 10.15 or later, Apple silicon and Intel | `BlueMolPlot_VERSION_universal.dmg` | Drag BlueMolPlot into Applications; the first time, open it with right-click › *Open* ([details](docs/installation.md#macos)) |

**Updates**: Help › Check for updates… asks GitHub for the latest release, as BlueMolecule does. A new version is
installed only after its signature is checked. BlueMolPlot also checks when it starts, unless you untick that in the same
dialog ([details](docs/installation.md#updates)).

**Build it yourself**: on Arch Linux, `packaging/arch/PKGBUILD` makes a native package (`makepkg -si`); on other
Linux systems `tools/install-linux.sh` installs into `~/.local`. Builds from source do not update themselves. Details,
uninstalling and troubleshooting: [docs/installation.md](docs/installation.md).

**Without installing anything**: open `BlueMolPlot.html` from a release (or `dist/BlueMolPlot.html` after a build) in
Chrome, Edge or Firefox. Everything works except the system's own Open and Save dialogs and the updater.

## Use

Start with an example (File › Examples): a spectrum to find and fit peaks, kinetics to fit with weights, a
dose–response curve, groups for ANOVA, an MD trajectory in stacked panels, a free-energy surface in 3D, bar charts.
The [user guide](docs/user-guide.md) explains worksheets, formulas, graphs, fitting and statistics; F1 lists the
keyboard and mouse shortcuts.

## Build and test

```bash
python3 tools/build.py                       # dist/BlueMolPlot.html and desktop/www/index.html
for t in tests/test_*.js; do node "$t"; done # 523 checks of the computing code (Node.js 18 or newer)
npm install --no-save playwright@1 && npx playwright install chromium
node tests/browser_test.js                   # the interface in Chromium; screenshots in /tmp/bpui
node tests/browser_more.js                   # every menu action, dialog, plot type and export once
node tests/browser_tauri_bridge_test.js      # the desktop side of the page and the updater, with a stand-in for Tauri
```

The desktop app: `cd desktop && npx @tauri-apps/cli@2 build` (see [desktop/README.md](desktop/README.md)). How the
code is organised, the tests, releases and the update key: [docs/developer-guide.md](docs/developer-guide.md).

## License

MIT © 2026 Frederico Henrique Do. C. R. Ferreira — see [LICENSE](LICENSE).
