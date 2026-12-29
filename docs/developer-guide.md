# BlueMolPlot developer guide

BlueMolPlot is one web page in plain JavaScript (no framework, no build step beyond inlining) and a small Tauri 2 host
in Rust. Every module is an IIFE that adds itself to the global `BP` object, so the same files run in the page, in the
single-file build and in Node.js for the tests.

## Modules (`src/`)

| Module | `BP.` | What it does |
|---|---|---|
| `util.js` | `util` | Numbers (parsing with decimal commas, formatting), ids, colours |
| `zip.js` | `zip` | Inflate and deflate, gzip, ZIP reading and writing (for `.xlsx`, `.ods`, projects) |
| `imagex.js` | `imagex` | PNG, JPEG, WebP, TIFF and picture-PDF encoders (shared with BlueMolecule) |
| `formula.js` | `formula` | The formula language: tokenizer, parser, compiler to closures (no `eval`), functions |
| `data.js` | `data` | The project model: workbooks, sheets, columns, matrices, notes, folders; recalculation, sorting, filtering, reshaping; saving and reading projects |
| `io.js` | `io` | Importers (text, xvg, mdout, NAMD, xlsx, ods, JSON) and exporters (CSV, TSV, xlsx, JSON, LaTeX, HTML); an import may also describe graphs (`graphs`: spreadsheet charts, the plot of an `.xvg`) |
| `blue-link.js` | `BlueLink` (global) | The Blue link: the exchange format of BlueMolecule, BlueMolPlot and BlueMolDraft (the same file in the three repositories; [blue-link.md](blue-link.md)). `io.js` reads `.bplotlink` files with it; the desktop host (`desktop/src-tauri/src/bluelink.rs`, also shared) registers this app in `blue-suite/apps.json` so that the others can start it |
| `stats.js` | `stats` | Distributions, descriptive statistics, least squares (Householder QR), hypothesis tests, ANOVA, correlation |
| `stats-more.js` | `stats` (added) | PCA (Jacobi eigenvectors), k-means and hierarchical clustering, ROC, Kaplan–Meier and log-rank, repeated-measures ANOVA, Dunn's test, p-value adjustments |
| `fit.js` | `fit` | Linear, polynomial and multiple regression; Levenberg–Marquardt (one core, `levenberg`, for curve, global and surface fits); the model libraries; bands; peak fitting; global fits; surface fits |
| `md.js` | `md` | Free-energy profiles and maps, Flyvbjerg–Petersen block averaging, WHAM |
| `xls.js` | `xls` | OLE2 compound files ([MS-CFB]) and Excel 5–2003 workbooks ([MS-XLS], BIFF5 and BIFF8): shared strings across CONTINUE records, RK numbers, cached formula results, dates by number format |
| `hdf5.js` | `hdf5` | HDF5 reader: superblocks 0–3, object headers v1 and v2, symbol-table groups, compact and dense links (fractal heaps, v2 B-trees), attributes, contiguous/compact/chunked data (v1 B-trees, single chunk, implicit, fixed array, v2 B-tree indexes), deflate, shuffle, Fletcher-32, LZF; numbers, strings, compounds, enums, arrays, variable-length data, references |
| `arrays.js` | `arrays` | MATLAB (v4, v5/v7, v7.3 through `hdf5`), netCDF (classic, 64-bit offset, CDF-5; netCDF-4 through `hdf5`, with dimension scales) and HDF5 imports; `toTables` turns arrays into worksheets and matrices (vectors grouped by length, N × few → columns, slices of the two longest dimensions → matrices) |
| `sqlite.js` | `sqlite` | SQLite file reader: table and index b-trees, overflow pages, WITHOUT ROWID tables, CREATE TABLE parsing for names and the rowid alias |
| `batch.js` | `batch` | Analysis templates (`templateOf`: a workbook with the graphs that plot it and the fits kept on its data; `instantiate` copies one with new ids, references remapped) and batch processing (`run`: import each file, fill the input columns, recalculate formulas and fits, gather `last` fit results into a summary); the dialogs |
| `image.js` | `image` | PNG, TIFF (8/16/32-bit; none, LZW, Deflate, PackBits; strips or tiles) and BMP readers; the image import (File › Open makes a matrix; JPEG, GIF and WebP are decoded by the browser); matrix filters, threshold (Otsu), background, rotations, crop, resize, profiles, particles; the digitizer's calibration (4 points, rotation and skew allowed) and colour tracing |
| `signal.js` | `signal` | FFT (radix 2 and Bluestein), spectra, filters, smoothing, calculus, interpolation, baselines, peaks |
| `draw.js` | `draw` | Painters for canvas, SVG, PDF and EPS (points, rich text, base-14 fonts), colour maps, palettes, symbols |
| `graph.js` | `graph` | Graphs: model, themes, scales and ticks, layout, axes, legends, annotations, hit testing, export |
| `plottypes.js` | `plottypes` | The 32 plot types: data resolution, ranges, drawing, colour scales; pie, polar, radar, ternary |
| `plot3d.js` | `plot3d` | 3D layers: projection, box and grids, surfaces and bars (painter's algorithm), scatter and lines |
| `make.js` | `make` | From selected columns to plots (roles), multi-panel layouts, matrix and function plots; `fromSpec` turns an importer's graph description into a graph |
| `native-bridge.js` | `native` | The desktop app's commands (open, save, write, read, clipboard, log, updates) or the browser |
| `ui.js` | `ui` | Elements, icons, dialogs and forms, menus, context menus, toasts |
| `sheet-view.js` | `SheetView` | The worksheet grid (virtual rows and columns, editing, selection, clipboard) |
| `graph-view.js` | `GraphView` | The graph window (zoom, tools, selection, dragging, 3D rotation) |
| `props.js` | `props` | The properties panel |
| `analysis-ui.js` | `analysis` | The analysis and statistics dialogs and their outputs; fits that update themselves (`project.fits`, done again by `refits` after every change) |
| `analysis-more.js` | `analysis` (added) | Dialogs of the global and surface fits, PCA, clusters, ROC, survival and the MD tools, on the building blocks `BP.analysis.helpers` |
| `image-ui.js` | `analysis` (added), `imageUI` | Dialogs of the image operations, profiles, particles and colour channels, and the digitizer |
| `examples.js` | `examples` | The example projects |
| `workspace.js` | `Workspace` | The windowed workspace (MDI): frames, moving, resizing, states, stacking, cascade and tile |
| `qtiplot.js` | `qtiplot` | QtiPlot projects (`.qti`: the text layout of 0.7 to 0.9.8 and the XML layout of 1.x) to BlueMolPlot projects |
| `origin.js` | `origin` | Origin projects (`.opj`, and the datasets, workbooks and graphs of `.opju`) to BlueMolPlot projects; see below |
| `app.js` | `app` | Project, windows, explorer, menus, shortcuts, undo, files, results log |

Graph coordinates are in points (1/72 inch); a page is `width × height` millimetres. A plot refers to its columns by
ids (`{book, sheet, col}`), so renaming or moving a column keeps the graph. Every change goes through
`app.commit(label, fn)`, which keeps a snapshot for undo (at most 50 steps or 150 MB).

Text from projects (names, titles, results) is always inserted as text, never as HTML. The results log stores
structured blocks (tables, key–value rows, text), not markup.

## Origin's file formats

Origin does not publish its file formats. `origin.js` is an independent reader written from the descriptions of the
`.opj` layout that the [liborigin](https://sourceforge.net/projects/liborigin/) project has gathered (record framing,
offsets and codes; no code is shared, so BlueMolPlot stays MIT-licensed) and, for `.opju`, from looking at sample files:

- `.opj`: records of a 4-byte size, "\n", the bytes and "\n". The datasets come first (columns are named
  `Book_Column` or `Book_Column@sheet`; matrices and functions have no "_"), then the windows with their layers,
  annotations (titles, legends, texts, lines), curves (for worksheets: the columns' roles, formats and
  "long name\r\nunits\r\ncomments"), axis records, then parameters, notes and the project tree.
- `.opju`: the same records, written more compactly. Records are written as 0x80, a varint size and the record
  compressed by runs (a control byte below 0x40: that many bytes as they are; 0x80 to 0xBF: (c & 0x3F) + 3 zero
  bytes; 0xC0 to 0xFF: the next byte (c & 0x3F) + 3 times). Data are runs of repeated values and runs of distinct
  values; doubles in the latter are compressed with FPC (Burtscher and Ratanaworabhan, 2009: FCM and DFCM hash
  predictors, 4-bit codes, XOR residuals), text cells are indexes into an LZ4-compressed string table. Each dataset is
  checked (row counts, lengths) and skipped with a warning if it does not decode exactly. The windows follow: their
  records keep the `.opj` fields at the `.opj` offsets (window headers, layers, annotations of 159 bytes, curves and
  columns of 519 bytes, the three axis lists of each graph layer), between entries BlueMolPlot skips (property lists,
  previews); `readOpjuWindows` recognises them by what they hold and drops a graph in which nothing was found.
  Notes follow the windows (a header record of the results log's length with the place at 0, the name and the text as
  varint-sized entries ending in "\n"), then the project tree: per folder a 32-byte header record (byte 2 is 1 for the
  active folder), 0 and the name in a plain block, a record ended by "\n", the properties, two short entries, the
  number of windows as a zigzag varint (2 n), each window as 0, an 8-byte record (type, number in the file's order)
  and 0, then the number of subfolders (2 n) and the subfolders. The tree is used only when it lists every window
  once.
- Text sizes: byte 4 of an annotation's second record (points on Origin's page); the tick labels' size is the 16-bit
  value at 0x15 of the axis's tick record.
- Column formulas are converted (`originFormula`: `wcol(n)`, one-argument `min`/`max`, `nint`, `int`, `total`,
  `stddev`) and kept only when recomputing them on a copy of the sheet gives Origin's values (`keepFormulas`).

`tests/test_origin.js` writes its own small `.opj` and `.opju` files record by record (with an FPC encoder), so the
tests need no third-party projects; those files are also the fixtures of `tests/browser_imports.js`.

## Tests

```bash
for t in tests/test_*.js; do node "$t"; done   # formula, data, io, imports (xls, mat, nc, h5, sqlite), stats (and more), fit, signal, md, graph, qtiplot, origin
node tests/browser_test.js                     # the interface in Chromium (Playwright); OUT=dir for screenshots
node tests/browser_more.js                     # every menu action, dialog, plot type and export once; VERBOSE=1 to trace
PAGE=file://$PWD/dist/BlueMolPlot.html node tests/browser_test.js   # the same on the single-file build
node tests/browser_tauri_bridge_test.js        # the desktop side of the page with a stand-in for Tauri: documents,
                                               # dialogs, saving, the updater (every case) and the self-test script
node tests/browser_windows.js                  # the windowed workspace: move, resize, states, Window menu, places saved
node tests/browser_imports.js                  # opening QtiPlot and Origin projects, and .xls, .mat, .nc, .h5, .sqlite, through File › Open
node tests/browser_edge.js                     # every plot type and analysis on awkward data, long undo runs, odd files
node tests/browser_analysis.js                 # global and surface fits, fits that update themselves, PCA, clusters, ROC,
                                               # survival, repeated measures, Dunn, the MD tools
node tests/browser_batch.js                    # analysis templates and batch processing (summary values, copies, undo)
node tests/browser_images.js                   # pictures as matrices, image operations, profiles, particles, 3D bars, the
                                               # digitizer reading a curve off a drawn graph
```

The statistics, fitting and signal tests compare with values computed by SciPy and NumPy, written once by
`tools/make_stats_reference.py`, `tools/make_signal_reference.py`, `tools/make_fit_reference.py` (global and surface
fits, with SciPy's curve_fit), `tools/make_stats_more_reference.py` (scikit-learn and SciPy) and
`tools/make_md_reference.py` (independent NumPy code for the free energies, blocking and WHAM) into `tests/fixtures/`.
`tools/make_image_fixtures.py` writes the small synthetic pictures of `tests/fixtures/images/` (Pillow), whose pixels follow
formulas the image test knows. `tools/make_import_fixtures.py` writes `tests/fixtures/imports/` with the programs that
own those formats — LibreOffice (`.xls`), SQLite, SciPy (MATLAB v4/v5/v7, netCDF classic), libhdf5 through ctypes (HDF5
in the old and latest layouts, a netCDF-4 file with dimension scales) and matio (MATLAB 7.3) — plus an Excel 95
workbook written record by record (LibreOffice reads it back). `tools/make_fixtures.py`
writes the import fixtures (the Excel and OpenDocument files need openpyxl and LibreOffice). The graph test draws
every plot type to SVG, PDF and EPS; with `OUT=dir` it writes them for looking at.

## The desktop app

`desktop/src-tauri` is a Tauri 2 program (see [desktop/README.md](../desktop/README.md)). The page talks to it
through `src/native-bridge.js` with Tauri commands; documents are passed as opaque ids, never as paths, and only
files the user opened or saved can be read or written.

## Versions and releases

The version is written in `src/app.js`, `tools/build.py`, `package.json`, `packaging/arch/PKGBUILD`,
`desktop/src-tauri/Cargo.toml`, `desktop/src-tauri/Cargo.lock` (the `blueplot` entry) and
`desktop/src-tauri/tauri.conf.json`; `tools/build.py` stops if they differ, and the release workflow refuses a tag that
differs.

1. Raise the version in these files and add a section to `CHANGELOG.md`; merge to `main`.
2. Publish a GitHub release with the tag `vX.Y.Z`. Its notes are what the update dialog shows.
3. `.github/workflows/release.yml` first checks that the update key in the secrets opens with its password and is the
   pair of `desktop/updater-key.pub`. It then builds the app for Linux, Windows and macOS (the repository variable
   `RELEASE_SYSTEMS`, for example `linux`, builds fewer), signs the update packages and attaches the AppImage, the
   `.deb`, the Windows installer, the macOS `.dmg`, the update files (`latest.json`, which the updater reads, the
   `.sig` signatures and the macOS `.app.tar.gz`) and `BlueMolPlot.html`. Each build adds its system to `latest.json`; a
   last job puts the systems together again, as two builds that finish at the same moment can overwrite each other's
   entries, and says which system is missing if a build failed.
4. If a release build fails, fix the workflow on `main` and build the release again without a new tag:
   `gh workflow run release.yml --repo fred4h/BlueMolPlot -f tag=vX.Y.Z` (add `-f systems=windows` to build one system
   again). It uses the workflow of `main` with the code of the tag, `desktop/updater-key.pub` included, and attaches
   to the existing release; a fix in the app itself needs a new tag.
5. If the macOS build waits and is cancelled ("not acquired by Runner of type hosted", "capacity constraints … macOS
   arm64"), GitHub is short of Apple-silicon Macs: build macOS again on an Intel Mac, which makes the same universal
   app — Actions › Release builds › Run workflow with the tag, systems `macos` and Mac `macos-15-intel` (or
   `gh workflow run release.yml --repo fred4h/BlueMolPlot -f tag=vX.Y.Z -f systems=macos -f mac=macos-15-intel`). The
   repository variable `RELEASE_MAC` sets the Mac for every release.

The repository must be **public**: installed copies read `latest.json` from
`https://github.com/fred4h/BlueMolPlot/releases/latest/download/latest.json` without signing in.

**The update key** is BlueMolPlot's own, made once by the maintainer on their own computer:

```bash
npx @tauri-apps/cli@2 signer generate -w ~/.tauri/blueplot.key
```

- `~/.tauri/blueplot.key.pub` goes into the repository as `desktop/updater-key.pub`.
- The private key `~/.tauri/blueplot.key` and its password go into the repository's **Settings → Secrets and
  variables → Actions** as the repository secrets `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`
  (secrets, not variables or environment secrets; on a Mac, `pbcopy < ~/.tauri/blueplot.key` copies the key for
  pasting). The private key never goes into the repository. Keep a copy of it and its password somewhere safe outside the computer (a password
  manager): GitHub never shows a secret again, and without the key installed copies can no longer be updated.

The updater is BlueMolecule's (the same host commands, the same `latest.json` from GitHub releases, the same signature
check). Installed copies trust only the key they were built with, so the key must not change after the first
release. The release workflow signs a test file with the secrets before building: if the password is missing or
wrong, or the secret and `desktop/updater-key.pub` are not a pair (it compares their key numbers), it stops within a
minute and says which; without `desktop/updater-key.pub` it refuses to start. To make the same check without
publishing anything, for example after pasting the secrets again, run Actions › **Update key check** › Run workflow
(`update-key.yml`; it also runs whenever `desktop/updater-key.pub` changes). Builds without the key (pushes, the Arch
package, `tools/install-linux.sh`) work normally but do not offer updates.

## CI

| Workflow | When | What |
|---|---|---|
| `tests.yml` | every push and pull request | unit tests, the single-file build, the browser tests (screenshots as an artifact), the desktop-bridge test |
| `desktop.yml` | pushes that touch the app; "Run workflow" | builds the desktop app (Linux: AppImage and `.deb`; Windows or macOS on request), runs its self-test, keeps the packages as artifacts (they have no update key) |
| `release.yml` | a published release; "Run workflow" | checks the update key, then signed builds for Linux, Windows and macOS, `latest.json` and `BlueMolPlot.html` attached to the release |
| `update-key.yml` | changes to `desktop/updater-key.pub`; "Run workflow" | checks that the update key in the secrets opens with its password and is the pair of `desktop/updater-key.pub`, without building or publishing |
