# Changes

## 0.1.0 — 2026-12-10

The first version.

- Projects with folders of workbooks, matrices, graphs and notes; undo and redo; crash recovery.
- A windowed workspace like Origin's and QtiPlot's: windows that move, resize, minimize, maximize, cascade and tile,
  with their places saved in the project; a Window menu and Ctrl+Tab.
- Opens QtiPlot projects (`.qti`, `.qti.gz`) and Origin projects (`.opj` from Origin 4 to 2022b with their graphs;
  the data of `.opju` projects from Origin 2018 and later), with a report of what was not imported.
- Worksheets with column roles, long names, units, comments, kept formulas, copy and paste, data tools; matrices
  from formulas or from scattered X, Y, Z points (local plane fits or inverse-distance weighting).
- Import of text tables, Excel, OpenDocument, JSON, GROMACS xvg, Amber mdout, NAMD and cpptraj files; export to
  CSV, TSV, Excel, JSON, LaTeX and HTML.
- 32 plot types (plus stacked and multi-panel variants) including statistics plots, contour, 3D surfaces, polar,
  radar and ternary; several layers and panels; themes and journal page sizes; figures in SVG, PDF, EPS, PNG, TIFF,
  JPEG and WebP.
- Curve fitting (linear, polynomial, multiple, nonlinear with 25 functions or your own formula), peaks, smoothing,
  FFT and filters, baselines, calculus, interpolation; descriptive statistics, normality tests, t-tests, ANOVA,
  nonparametric tests, correlation, chi-square, outliers.
- Desktop app for Linux (the AppImage for any distribution, and a `.deb`), Windows (an installer for the current
  user) and macOS (one `.dmg` for Apple silicon and Intel), from the release builds, plus an Arch PKGBUILD to build
  from source.
- The built-in updater of BlueMolecule: Help › Check for updates asks GitHub for the latest release, shows its notes,
  checks the signature, installs and restarts (asking about unsaved work first); the AppImage, the Windows
  installation and the macOS app update themselves; an opt-in check at start-up.
