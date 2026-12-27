# BlueMolPlot user guide

BlueMolPlot keeps your data, graphs and results together in a **project**. The window has five parts:

| Part | What it is |
|---|---|
| **Project** (left) | The folders and windows of the project: workbooks ▦, graphs ⟋, matrices and notes. Click to open, double-click to rename, right-click for more, drag a window onto a folder to move it. |
| **The workspace** (middle) | The open windows — worksheets, graphs, matrices, notes — side by side, as in Origin and QtiPlot (see [Windows](#windows)). |
| **Properties** (right) | The settings of what is selected: a column; a graph's page, layer, axes, plots and texts. Every change can be undone. The button at the top right hides the panel. |
| **Results** (bottom) | The reports of fits, tests and other analyses, saved with the project. *Copy* puts them on the clipboard as text. |

The status bar shows what happened last, the statistics of the selected cells (N, mean, SD, sum, minimum, maximum)
and the values under the mouse in a graph.

## Windows

Every workbook, graph, matrix and note opens in a window of its own inside the workspace, so that a worksheet and its
graph can be seen at once.

- Drag a window by its title bar; resize it from any edge or corner. Clicking a window brings it to the front.
- The workspace **scrolls** right and down as far as your windows reach: use the scroll bars, the mouse wheel
  (Shift + wheel to the sides) or a trackpad, or drag on an empty part of the workspace. Dragging or resizing a window
  past an edge scrolls the workspace as you go, so there is always room for more; a window shown from the project
  explorer is scrolled into view. A maximized window fills the view, without scroll bars.
- The buttons of the title bar **minimize** (the window becomes a small bar at the bottom), **maximize** (it fills the
  workspace; double-click the title bar for the same) and **close** it. Closing only hides a window: it stays in the
  project, and a click in the project explorer opens it again. Deleting is in the right-click menu.
- **Window › Cascade** and **Tile** arrange the open windows; *Arrange minimized* lines up the small bars;
  *Minimize all*, *Hide all* and *Show all*; Ctrl+Tab goes to the next window, Ctrl+W hides the active one. The
  bottom of the Window menu lists the open windows.
- The places, sizes and states of the windows are saved with the project, and undo keeps them.

## Projects and files

- **File › Open** (Ctrl+O) opens a project (`.bplot`, or a QtiPlot or Origin project) or imports data files; you can
  also drop files on the window. In the desktop app, double-clicking a `.bplot` file opens it in BlueMolPlot.
- **File › Save project** (Ctrl+S) writes one `.bplot` file (compressed JSON) with all data, graphs and results.
  *Save project as* asks for a new name.
- **Undo** (Ctrl+Z) and **Redo** (Ctrl+Y) cover every change: data, graph settings, moving a legend.
- If BlueMolPlot closes with unsaved changes, it offers to restore them the next time it starts.

### Opening QtiPlot and Origin projects

**File › Open** also opens whole projects of QtiPlot and Origin; what came over, and what did not, is written in the
Results. The original file is never changed: *Save project* writes a BlueMolPlot `.bplot`.

| Project | What is opened |
|---|---|
| QtiPlot `.qti`, `.qti.gz` (0.7 to 0.9.8, and QtiPlot 1.x projects in the text or the XML layout) | Tables (column roles, types, dates, comments and formulas), matrices, notes, the folders, the results log and graphs: layers, curves with their colours, lines and symbols, error bars, function curves, colour maps and contours of matrices, axis titles, scales and ranges, legends, text and arrows, and the place of every window. |
| Origin `.opj` (Origin 4 to Origin 2022b) | Workbooks with all their sheets, the columns' long names, units, comments, roles and formulas, matrices (with their X and Y ranges), notes, the results log, the folders (the windows of the active folder open, as in Origin) and graphs: layers (two layers on the same place become one layer with a right Y axis), curves with their colours, lines and symbols, error bars, function curves, colour maps, axis titles, scales and ranges, grids, legends, text and arrows. |
| Origin `.opju` (Origin 2018 and later) | The workbooks and matrices **with their data** — numbers, text and missing values — and the column long names, units and comments; the **graphs** with their curves (line, scatter, columns and the other kinds BlueMolPlot draws), colours, line widths and styles, symbols and their colours, error bars, axis ranges, steps and titles (with their colours), grids, the axes-only or boxed look, and the legend in the place Origin put it. Curves are named as Origin's legends name them: the first line of the column's comments, else its long name. The notes, the results log and the folders come too. Some styles (font faces, symbol details) are not read yet: for those, in Origin 2018 to 2022b or in the free *Origin Viewer*, use *File › Save Project As* with the `.opj` type, and open that file. |

From both kinds of Origin projects:

- **Column formulas** (`col(A)^2`, `sqrt(B)*2`, `wcol(1)/100`…) become BlueMolPlot's kept formulas when BlueMolPlot can
  compute them and they give the same values as in Origin; they are then computed again when the data change. Others
  (scripts, `$(…)` substitutions, other workbooks, random numbers) stay in the column's comments as
  `Origin formula: …`, and the Results say how many.
- **Text sizes**: the size of the tick labels sets the graph's font size, and axis titles, legends and text labels
  of another size keep theirs (scaled with the page).

Formulas of QtiPlot and Origin columns are kept in the column's comments (they are written in each program's own
language); plot types BlueMolPlot does not have, pictures and analysis report sheets are listed in the Results as not
imported.

### Importing data

BlueMolPlot reads the type of a file from its content and name:

| Format | What is read |
|---|---|
| CSV, TSV, TXT, DAT… | The delimiter (comma, tab, semicolon, bar, spaces) and a decimal comma are found automatically. Text lines above the numbers become the long names, units (a line like `s, mV`) and comments; `Name (unit)` is split. Lines starting with `#`, `%`, `!`, `;` or `@` are comments (cpptraj's `#Frame` line gives the names). |
| Excel `.xlsx`, OpenDocument `.ods` | Every sheet, with dates and text cells, and its charts as graphs (line, scatter, column, bar, area, pie, radar and bubble charts: series, titles, axis titles, log axes, stacking, colours and error bars from cells). |
| GROMACS `.xvg` | The legends, axis titles with units and every data set (`&`), and the plot the file describes as a graph. |
| Amber `mdout`, NAMD logs | The energy table of every step. |
| JSON | An array of rows, of arrays, or an object of columns. |
| Excel 97–2003 `.xls` (and Excel 5/95) | Every sheet: numbers, texts, dates, booleans and the results of formulas. |
| MATLAB `.mat` (v4, v6, v7, v7.3) | Every variable: vectors as columns (vectors of one length share a sheet), matrices and arrays of more dimensions as matrices (one per slice, at most 16), texts and cell arrays of texts as text columns, struct fields as `name.field`, complex numbers as real and imaginary parts, sparse matrices filled in. Single numbers go to a *Scalars* sheet. MATLAB objects (tables, strings, datetimes) are not read: save them as plain arrays. |
| netCDF `.nc` (classic, 64-bit offset, CDF-5, netCDF-4) | Every variable with its units, long name, missing values and scaling (CF conventions). A coordinate variable (such as `time`) is the X column of the variables along it, and a matrix spans its coordinates (`lon`, `lat`). |
| HDF5 `.h5`, `.hdf5` | Every dataset (compressed with deflate, shuffle or LZF too): datasets of a group share a sheet, compound datasets become tables, arrays of two or more dimensions become matrices (a short second dimension, like N × 3, becomes columns). |
| SQLite `.sqlite`, `.db` | Every table as a sheet (views are not imported). |

Arrays of numbers (MATLAB, netCDF, HDF5) open in one workbook, with a matrix for each array of two or more dimensions;
the workbook's comments list the variables of the file with their sizes.

**File › Import with options** (Ctrl+I) lets you choose the format, delimiter, decimal separator, number of header
lines and lines to skip. Gzip-compressed files (`.gz`) are read directly. Each file becomes a new workbook.

### From BlueMolecule and BlueMolDraft

**→ BlueMolPlot** in BlueMolecule (above any of its plots) and in BlueMolDraft (above its predicted spectra) sends the
data here. It opens as a new workbook and its graph: one sheet per table, with column names, units and roles, and the
sender's series, plot types and axes (a reversed wavenumber axis stays reversed). Where it came from is in the
workbook's comments.

In the desktop apps, the other app starts BlueMolPlot, or uses the one already open; start BlueMolPlot once after
installing it so that the others can find it. Without the desktop apps, the sender saves a `.bplotlink` file: open it
here with **File › Open**. See [the Blue link](blue-link.md).

## Worksheets

A column has a **short name** (A, B, C… used in formulas), a **long name**, **units** and **comments** (the rows
above the data), a **role** shown after the name — `(X)`, `(Y)`, `(Z)`, `(xErr)`, `(yErr)`, `(L)` for labels — and a
type: numbers, text or dates.

- Click a cell and type; Enter goes down, Tab right. Double-click (or F2) edits the cell.
- Click a column name to select the column; Ctrl+click adds columns, Shift+click selects a range. Click a row number
  to select rows; the corner selects everything.
- Double-click a column name for its properties; double-click the Long Name, Units or Comments cell to edit it.
- **Ctrl+C / Ctrl+V** copy and paste tables with Excel or LibreOffice. A pasted table whose first line is text
  above numbers gives the long names.
- Right-click a column name: set the role, set values, sort, plot, statistics, insert or delete columns.
- The **Previews** row draws each column as a small line, which helps find odd data quickly.
- Sheets are the tabs below the grid: **+** adds one, double-click renames, right-click duplicates, moves or deletes.

**Roles decide what is plotted against what.** A Y column is plotted against the nearest X column to its left;
a `yErr` column right after it gives its error bars. This is how Origin and QtiPlot work.

### Formulas

*Set values* (the ƒx button, or double-click the F(x) row) computes a column from a formula, for example:

```
A^2 + 1                       sin(A) * exp(-A/10)
(B - mean(B)) / sd(B)         if(A > 0, ln(A), nan)
col("Absorbance") * 1000      B - B[i-1]          (the difference from the row above)
i                             rand(), randn()     (row numbers, random numbers)
```

With *Keep the formula*, the column is recalculated whenever the columns it uses change (its values are shown in
italics). Help › Formulas lists every function: `sin cos tan exp ln log sqrt abs round(x, d) min max mean sum sd var
median count if()…` and the constants `pi` and `e`.

Comparisons chain as in mathematics: `0 < A < 10` means `0 < A and A < 10` (brackets keep the plain meaning,
`(0 < A) < 10`). `!` binds tightly and `not` loosely: `not A == B` is `not (A == B)`. Missing values (empty cells)
are left out of whole-column functions such as `mean(A)`; infinities are kept. A formula that uses a column whose
own formula cannot be computed (for example, two columns that use each other) is not computed either, and the
message names the columns.

### Data tools (menu Data)

Fill with a series or random numbers, set the role of columns, normalise, sort by one or two columns, filter rows
with a condition (`B > 0 and A < 100`), transpose, stack columns into one, unstack by a group column, turn X, Y, Z
columns into a matrix and back.

## Graphs

Select columns and choose a plot from the **Plot** menu, the plot buttons of the toolbar, or the *Plot* button of the
worksheet. Plot › *Plot gallery* shows every kind with a picture.

| To make | Select |
|---|---|
| Lines, scatter, columns, areas… | An X column and one or more Y columns (with `yErr` columns for error bars) |
| Box, violin, mean ± SD | One column per group — or one value column and one text column with the group names |
| Histogram, density, ECDF, Q–Q | The columns to describe |
| Bubble, colour-mapped scatter | X, then pairs of Y columns: the values and the sizes or colours |
| Heat map, contour, 3D surface | A matrix, or X, Y and Z columns (scattered points are gridded) |
| Pie | A column of values (and a text column of names) |
| Ternary | Three columns: the three components |
| Several panels | Plot › Several panels: stacked (shared X), a grid, double Y axis, or an inset |

### Working on a graph

The tools above the graph (and their keys, when the graph is active):

| Tool | Key | What it does |
|---|---|---|
| Select | V | Click to select a plot, axis, legend or text; drag the legend or a text to move it. Double-click opens its settings. |
| Zoom | Z | Drag a rectangle on a layer to zoom into it. **Rescale** (Ctrl+R) shows all the data again. |
| Pan | H | Drag to move the axes. On a 3D graph, drag to turn it. |
| Data reader | R | Shows the values of the nearest point; Shift+click writes them on the graph. |
| Text, arrow, line, rectangle, ellipse | T, A, L | Click (text) or drag (shapes) on the graph. |

The mouse wheel zooms the page; Shift + wheel (or Alt + wheel) zooms the axes under the mouse; the middle button
moves the page. Delete removes the selected text, arrow or plot. Right-click anything for its menu.

**Properties** of a graph:

- **Page**: name, title, size (journal presets: single column 85 mm, 1.5 and double columns), theme, colours, font,
  font size, line widths, background (transparent with *Automatic*).
- **Layer**: legend (position, columns, frame), bars side by side, stacked or to 100 %, waterfall offsets, frame,
  plot-area colour, colour scale, 3D view angles and perspective, the position of the frame.
- **Axes**: title, automatic or fixed range, scale (linear, log, ln, log₂, 1/x, √x, probability), tick step and minor
  ticks, number format, grids, reversing, and a break (leave out the values between two numbers, drawn with
  slanted marks at a chosen place along the axis).
- **Plots**: order, visibility, data columns (*Data…*), and the style: colour, line, symbol, fill, opacity, error-bar
  caps, value labels, and what belongs to the plot type (bins of a histogram, whiskers of a box, colour map and levels
  of a contour, mesh of a surface…).
- **Annotations**: the texts, arrows, lines and shapes; reference lines (horizontal or vertical) are added here.

Text in titles, labels and legends can use superscripts `x^{2}`, subscripts `H_{2}O`, Greek letters `\alpha`,
`\beta`, `\Delta`, `\mu`, symbols `\circ` (°), `\pm`, `\times`, `\AA` (Å), and `\bf{bold}`, `\it{italic}`.

### Figures for papers and slides

**File › Export graph** (Ctrl+E): SVG, PDF and EPS keep lines and text as vectors (sharp at any size); PNG, TIFF,
JPEG and WebP are pictures at the resolution you choose (300 dpi for print, 600–1200 dpi for line art). Set the page
size first (Properties › Page) — e.g. *Journal, single column* — so that the font sizes are the printed ones. The
*Journal* theme gives 8-pt text and ticks inside the frame.

## Analysis

Analyses work on the **selected plot** of the active graph (click it first) or on the **selected columns** of a
worksheet. Their dialogs show a preview; results go to the Results log, new columns go next to the data, and curves
are added to the graph.

### Curve fitting (Analysis › …fit)

1. Choose the data and, if needed, an X range.
2. Choose the model: a straight line (optionally through the origin), a polynomial, a built-in function, or your own
   formula with any parameter names (`a*exp(-x/b) + c`).
3. For nonlinear fits, check the start values in the preview (the red curve); *Guess* estimates them from the data.
   Tick *Fixed* to hold a parameter, or give bounds.
4. Weighting: *Instrumental* uses the Y error column (1/σ²), *Statistical* uses 1/y (counts).
5. Choose the output: the fitted curve, 95 % confidence and prediction bands, fitted values and residuals in the
   sheet, a residual plot.

The report gives each parameter with its standard error, t, p and 95 % confidence interval, and the number of
points, degrees of freedom, residual sum of squares, reduced χ², R², adjusted R², AICc and BIC. Standard errors are
scaled by the reduced χ², as in Origin and SciPy.

**Fits that update themselves.** With *Fit again when the data change* (on by default), the fit is kept with the
project: when you edit its data (or a formula recalculates them), it is done again, and its curve, bands, fitted
values and residuals follow; the Results get a "Fit updated" report (one per fit, replaced while you keep editing).
*Analysis › Fits that update themselves* lists them and lets you stop any of them; a stopped fit keeps its last
results.

### Global fits (Analysis › Global fit)

One model fitted to several curves at once — the selected Y columns, or the curves of the active graph. Tick
*Shared* for the parameters every dataset has in common (a rate constant, a binding constant, a peak width); the
others are fitted for each dataset (named `A1_1`, `A1_2`… in the report). The report gives every parameter with its
standard error, the statistics of the whole fit, and a table of each dataset's values and R²; *Values for each dataset
in a new sheet* writes that table with the standard errors as error columns. With nothing shared, a global fit gives
the same values as separate fits.

### Surface fits (Analysis › Surface fit)

z = f(x, y) fitted to a matrix (open it first) or to X, Y and Z columns: a plane, a quadratic surface, a Gaussian (also
rotated) or Lorentzian peak, an exponential decay in x and y, or your own formula in x and y. Start values are guessed
from the data. Outputs: the fitted surface as a matrix (on the matrix's grid, or 60 × 60 over the data), the
residuals (a matrix, or columns next to the data), and a contour graph.

### Peaks, baselines and signals

- **Find peaks**: minimum prominence (how much a peak rises above its surroundings), distance and width; the table
  gives positions, heights, prominences, FWHM and areas. *Fit the peaks* fits Gaussians, Lorentzians or pseudo-Voigt
  profiles to all of them at once, on a constant or straight baseline.
- **Baseline**: asymmetric least squares (automatic; λ sets the stiffness), an iterative polynomial under the data,
  or straight lines/splines through X positions you give. Writes the baseline and the corrected data.
- **Smoothing**, **FFT**, **FFT filter**, **Interpolate**, **Derivative**, **Integrate**: see the dialogs; the FFT
  needs evenly spaced X values (resample with *Interpolate* first if they are not).

## Statistics (menu Statistics)

Select the columns first (Ctrl+A for all).

| Item | What it does |
|---|---|
| Descriptive statistics | N, mean, SD, SE, 95 % CI of the mean, quartiles, median, range, IQR, skewness, kurtosis, CV, geometric mean, MAD |
| Statistics on rows | Mean, SD, SE, N… across the selected columns, row by row (new columns; SD and SE become error columns) |
| Frequency counts | A frequency table in a new sheet |
| Normality tests | Shapiro–Wilk, Lilliefors, Anderson–Darling and D'Agostino–Pearson for each column |
| Fit a distribution | Normal, lognormal, exponential, Weibull, gamma, Laplace, Cauchy, ranked by AIC |
| t-tests | One sample, two samples (Student or Welch, with an F-test of the variances) or paired; two- or one-sided |
| ANOVA | One-way (one column per group, or values plus a group column) with Tukey and Bonferroni comparisons, Levene/Brown–Forsythe and Welch's ANOVA; repeated measures (one column per condition, one row per subject) with Mauchly's sphericity test, Greenhouse–Geisser and Huynh–Feldt corrections and paired comparisons (Holm); two-way with interaction (type III sums of squares) |
| Nonparametric tests | Mann–Whitney U, Wilcoxon signed-rank (paired or against a median), sign test, Kruskal–Wallis (with Dunn's pairwise test, Holm-adjusted, for three groups or more), Friedman |
| Correlation | Matrices of Pearson r, Spearman ρ and Kendall τ with p values |
| Chi-square | Independence (a table of counts in the selected columns) or goodness of fit (one column) |
| Grubbs' test | Whether the most extreme value is an outlier |
| Principal components (PCA) | Eigenvalues, explained variance, eigenvectors and loadings of the correlation or covariance matrix; scores and loadings in a workbook, a scree plot and a biplot |
| Cluster analysis | k-means (k-means++ starts, best of ten) or hierarchical (Ward, complete, average, single linkage) on the selected variables, standardized or not; a column of cluster numbers, a scatter plot by cluster and a dendrogram |
| ROC curve | Score columns against a column of true classes (0/1, or any two values with the positive one named): AUC with its standard error (Hanley–McNeil), 95 % interval and p, the best threshold by Youden's index, and the curves |
| Survival (Kaplan–Meier) | A time column and an event column (1 = event, 0 = censored), optionally a group column: survival curves with censored times marked and 95 % bands (log–log), median survival, and the log-rank test between groups |

Exact p values are used for small samples without ties (Mann–Whitney, Wilcoxon, Kendall); otherwise the normal
approximation with tie corrections.

## Analysis templates and batch processing

An **analysis template** is a workbook set up once with what you do to its data: fits that update themselves (with
their curves, bands and residuals), column formulas and the graphs that plot it.

- **File › Save as analysis template** keeps the active workbook and everything made from it in a `.bpt` file. Tick
  the columns that receive new data (by default those without a formula that no fit writes).
- **File › New from analysis template** (or opening a `.bpt` with File › Open) adds a fresh copy in a folder of its
  own: paste or type new data into it, and its fits, formulas and graphs follow.
- **Analysis › Batch processing** runs a template — the active workbook, or a template file — on many data files
  (any format BlueMolPlot opens). The columns of each file go into the template's input columns in order; formulas and
  fits are done again; a **Batch summary** worksheet gathers one row per file: the fit parameters with their standard
  errors, R², and if you ask, N, mean, SD, minimum and maximum of the data. Tick *Keep a workbook and its graphs for
  each file* to keep every file's copy in a folder (one folder per file), and *Also save the graphs* for an SVG of
  every graph in a zip. A file that cannot be read gets a note in the summary and the others go on. The whole run is
  one undo step.

## Pictures and the digitizer

- **Opening a picture**: PNG, TIFF, BMP, JPEG, GIF and WebP files open (File › Open) as a matrix of their pixels, with x
  and y in pixels and the first row of the picture at the top. Grey pictures keep their values, 16-bit and 32-bit TIFF
  and 16-bit PNG included. A colour picture's matrix holds its intensity (0.299 R + 0.587 G + 0.114 B); its colours are
  kept, so its heat map shows the picture as it is (untick *Its own colours* in the plot's properties for a colour
  map), and *Split colour channels* makes a matrix of each colour.
- **Image operations** (Analysis › Image operations) work on the active matrix — a picture or any other matrix: Gaussian
  smoothing, median filter, edges (Sobel), threshold (Otsu's level by default), invert, histogram equalization,
  background subtraction (what is left when features up to a given size are removed), rotations by quarter turns,
  flips, crop and resize. The matrix changes (Undo brings it back), or tick *As a new matrix*.
- **Line profile**: the values along a straight line, as a worksheet and a graph.
- **Count particles**: the regions above (or below) a level — Otsu's by default — with their areas, centres and
  intensities, in a worksheet and marked on a heat map.
- **Digitize a graph image** (Data › Digitize): open a picture of a graph (a scan, a figure of a paper). Click two
  points of the X axis and two of the Y axis and type their values (log axes allowed; a slightly rotated scan is
  fine). Then click the data points (right-click removes the last one), or pick the colour of a curve and press
  *Trace* to follow it. *Make the worksheet* writes X and Y and plots them.

## Molecular dynamics (Analysis › Molecular dynamics)

- **Free-energy profile**: G = −kT ln P of one collective variable (a column), in kcal/mol, kJ/mol, eV or kT, at the
  temperature you give; the minimum is 0.
- **Free-energy map**: the same for two collective variables, as a matrix (empty bins left blank) plotted as a filled
  contour, a heat map or a 3D surface.
- **Block averaging**: the standard error of the mean of a correlated series (energies, distances along a trajectory)
  by Flyvbjerg–Petersen blocking. The report gives the naive and the blocked error, the block size where the error
  stops growing, and the correlation time; the graph shows the error against the block size. When it never levels off,
  the series is too short for a reliable error.
- **WHAM**: the potential of mean force from umbrella sampling. Put each window's CV in a column (a GROMACS `pullx.xvg`
  or Amber/PLUMED output, one per window). The centres are read from the column names when they are there
  (`x0=3.5`, `win_3.50`), otherwise type them. Choose the form of the bias: **k (x − x₀)²** as Amber's restraints, or
  **½ k (x − x₀)²** as GROMACS, PLUMED and NAMD colvars. Use *Period* for angles (360 for degrees). The histograms of
  the windows show whether they overlap; gaps in the profile are flagged.

## Matrices

A matrix is a grid of Z values over evenly spaced X and Y. *Size and values* sets the size, the X and Y ranges and a
formula of x and y; *To XYZ columns* turns it into three columns. Plot it as a heat map, a contour, a 3D surface or 3D
bars (one bar per cell, coloured by height; X, Y, Z columns give one bar per point).
X, Y, Z columns become a matrix with Data › *XYZ columns to a matrix*. A complete regular grid is kept as it is;
for scattered points each node gets its value from the nearest points, either by a local plane fit (the default:
smooth, keeps slopes and reproduces a plane exactly) or by inverse-distance weighting (Shepard: never goes beyond the
data, but makes flat spots around each point).

## Keyboard

F1 shows the full list. The most used: Ctrl+N new worksheet, Ctrl+O open, Ctrl+S save, Ctrl+Z / Ctrl+Y undo and
redo, Ctrl+E export, Ctrl+R rescale, Ctrl+W hide the window, Ctrl+Tab next window; in worksheets the arrows, Enter, Tab,
Delete, Ctrl+C, Ctrl+V, Ctrl+D (fill down) and Ctrl+A; in graphs V, Z, H, R, T, A, L and Delete.

## Updates (the desktop app)

Help › Check for updates… asks GitHub whether a newer BlueMolPlot has been released. If so, it shows what is new and,
when you agree, installs it and restarts (it asks first about unsaved changes). BlueMolPlot also looks when it starts and
tells you about a new version; untick *Check for updates when BlueMolPlot starts* in that dialog to check only when you
ask. Details: [installation guide](installation.md#updates).
