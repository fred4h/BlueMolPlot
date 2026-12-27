# Changes

## 0.3.0 — 2026-12-27

- **The Blue link**: BlueMolecule (**→ BlueMolPlot** above its plots) and BlueMolDraft (above its predicted
  spectra) send their data here. It opens as a workbook, one sheet per table, with units and column roles, and its
  graph: the sender's series and plot types (lines, sticks…), axis titles, reversed or log axes. The desktop app
  registers the link files (`.bplotlink`), takes them from a running BlueMolecule or BlueMolDraft, and records where
  it is installed so that they can start it ([docs/blue-link.md](docs/blue-link.md)).

## 0.2.2 — 2026-12-21

- The app is now called **BlueMolPlot** (formerly BluePlot), like its repository: window title, menus and dialogs,
  installers (`BlueMolPlot_…`), the single-file `BlueMolPlot.html` and the docs. What other programs and your computer
  know it by stays the same, so settings, file types and updates carry over: the app identifier
  (`org.blueplot.BluePlot`), the program file (`blueplot`), the package names, project files (`.bplot`) and their file
  type.

## 0.2.1 — 2026-12-21

- The workspace scrolls right and down as far as the windows reach (scroll bars, wheel, trackpad, or a drag on its
  empty background); dragging or resizing a window past an edge scrolls it, and a window shown from the explorer is
  scrolled into view.
- Links, the updater and the Arch package point to the repository's new name, fred4h/BlueMolPlot (installed copies
  still find their updates: GitHub forwards the old address).
- The desktop app looks for updates when it starts (on by default; untick *Check for updates when BluePlot starts* in
  Help › Check for updates to check only when you ask).

## 0.2.0 — 2026-12-17

- Global fits: one model fitted to several datasets at once, with shared parameters, a table of each dataset's values,
  and bands for each curve.
- Surface fits z = f(x, y) of matrices and XYZ columns: planes, quadratic surfaces, Gaussian (also rotated) and
  Lorentzian peaks, exponential decays, or your own formula; fitted and residual matrices.
- Fits are done again when their data change ("Fit again when the data change"; Analysis › Fits that update
  themselves).
- Statistics: principal components (scree plot, biplot), k-means and hierarchical clustering (dendrogram), ROC curves
  (AUC, Youden's threshold), Kaplan–Meier survival with the log-rank test, repeated-measures ANOVA with sphericity
  corrections, Dunn's test after Kruskal–Wallis.
- Molecular dynamics: free-energy profiles and maps, block averaging, WHAM for umbrella sampling.
- Axis breaks: leave out a range of an axis, with slanted marks where it is cut.
- 3D bar charts of matrices and of X, Y, Z columns.
- Pictures (PNG, TIFF, BMP, JPEG, GIF, WebP) open as matrices; colour pictures keep their colours on heat maps.
- Image operations: smoothing, median filter, edges, thresholds (Otsu), invert, equalization, background
  subtraction, rotations, flips, crop and resize; line profiles, particle counting and colour channels.
- A digitizer reads the points of a graph in a picture (clicked or traced by colour), with log axes and slightly
  rotated scans.
- Origin: `.opju` projects bring their notes, results log and folders; Origin column formulas become kept formulas
  when they give Origin's values; graphs keep Origin's text sizes (tick labels, axis titles, legends, labels).
- Analysis templates (File › Save as analysis template, `.bpt`) and batch processing (Analysis › Batch processing): a
  workbook with its fits that update themselves, formulas and graphs runs on many data files; fit parameters, R² and
  statistics of the data are gathered in a summary worksheet.
- Opens Excel 97–2003 (`.xls`, also Excel 5/95), MATLAB (`.mat` v4 to v7.3), netCDF (classic, 64-bit offset, CDF-5,
  netCDF-4) and HDF5 files, and SQLite databases: vectors and tables as worksheets, arrays as matrices.

- QtiPlot 1.x projects in the XML layout (QtiPlot 1.2): tables, column statistics (computed again on opening),
  graphs with their curves, colours, axis ranges and titles, grids and legends, hidden and active windows.
- Charts of Excel (`.xlsx`) and OpenDocument (`.ods`) spreadsheets open as graphs of the imported data.
- GROMACS `.xvg` files open with the graph they describe (title, axis titles, legends, error bars, log axes).
- QtiPlot graphs without a grid no longer get BluePlot's theme grid.
- Origin `.opju` projects (Origin 2018 and later) now open with their graphs (curves, colours, axis ranges and titles,
  grids, legends) and with the long names, units and comments of their columns.
- Curves from Origin projects are named as Origin's legends name them (first line of the column's comments, else the
  long name), and legends are placed where Origin put them (shown for a single curve too).
- Origin graphs keep their symbol colours, error bars, coloured axis titles and the axes-only look (no box) when
  Origin draws no top and right axis lines.
- Curves can have symbols in a colour of their own (Symbol colour in the curve's properties), and axis titles a
  colour of their own (Title colour in the axis properties).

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

Before the release, 110 reported problems were each reproduced and then fixed (the statistics and fits compared
with SciPy):

- Statistics: no endless ANOVA when groups are constant; no p values of 2 or from degenerate data (clear messages
  instead); chi-square, t, F and beta functions accurate at very large degrees of freedom; sums, means and variances
  that cannot overflow or lose digits; histograms count values outside a chosen range separately; distribution fits
  refuse data they cannot fit.
- Curve fitting: fits with bounds reach the true optimum (the same as SciPy's `trf`); polynomials computed in a
  centred basis; weighted AIC/BIC independent of the weights' scale; prediction bands of weighted fits; clear errors
  for equal x values, inverted bounds and fits of different data compared.
- Signal tools: spectra and autocorrelation keep the spacing of data with gaps; the FFT filter keeps the mean;
  exact moving-average windows; parameters checked in Savitzky-Golay, Gaussian, LOWESS and baseline tools; peaks on
  decreasing x; no crash with 200 000 points or more.
- Formulas: whole-column functions keep infinities; comparisons chain (`0 < A < 10`); `!` binds tightly and `not`
  loosely; text counts as its number; function arity checked; loops of formulas reported with all their columns;
  impossible dates (31 February) are not dates.
- Projects: infinities kept on saving, undo and Duplicate; damaged files repaired or refused with a message; new
  ids for duplicated windows.
- Import: missing-value words (NA, N/A, #N/A, NaN, --) are empty cells; quoted cells with line breaks; decimal commas
  found anywhere in the file; lines before a table left out with a warning; Latin-1 and UTF-16 text; Excel files with
  cells written in other ways, ISO dates and missing sheets; ODS dates with time zones; NAMD logs with several
  ETITLE lines; QtiPlot projects with underscores, empty header fields, unclosed tables or huge sizes; Origin names
  with underscores; cut files reported.
- Export: every digit in text files; infinities in Excel and JSON; tabs in TSV; BluePlot's JSON reads back; LaTeX
  escapes backslashes.
- Graphs: log axes start at the smallest value above zero; "from" above "to" turns an axis round; tick labels for
  steps such as 2.5 and 0.15 and for values near 10^15; date ticks over any span; error bars on horizontal bars and
  inside the axes; a cumulative density ends at 1; a colour scale with only one limit; negative pie values reported.
- Files: ZIP, gzip and zlib data checked against their checksums (a damaged or cut file is refused, not read
  wrongly); several gzip members; ZIP comments and names in code page 437.
