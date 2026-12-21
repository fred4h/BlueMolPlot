# BlueMolPlot desktop app

BlueMolPlot runs as a program of its own, built with [Tauri 2](https://tauri.app): a native window around the same page
as `BlueMolPlot.html`, with its own icon, a menu entry, installers and the `.bplot` file type. The window uses each
system's web engine: WebKitGTK on Linux, Edge WebView2 on Windows, WebKit on macOS.

| Part | What it does |
|---|---|
| `src-tauri/src/main.rs` | The host side of `BP.native` (`src/native-bridge.js`): documents from the command line, "Open with" and a second launch, read on demand; the Open and Save dialogs, and saving again to the same file; the clipboard; a log file; web links in the default browser; the updater |
| `src-tauri/src/selftest.js` | The start-up check run by the cloud builds (`--self-test=report.json data.csv`) |
| `src-tauri/tauri.conf.json` | Name, icons, installers, file types; `tauri.<os>.conf.json` adjust it per system |
| `src-tauri/linux/` | The menu entry template, the MIME type of `.bplot`, the package scripts |
| `src-tauri/windows/hooks.nsh` | Windows installer: `.bplot` opens in BlueMolPlot; data files and QtiPlot and Origin projects get "Open with" |
| `www/` | The page, copied in by `tools/build.py` (not in git) |

## Building

```bash
python3 tools/build.py                      # dist/BlueMolPlot.html, desktop/www/index.html and the icons
cd desktop && npx @tauri-apps/cli@2 build   # installers in src-tauri/target/release/bundle/
```

You need Rust, Node.js and, on Linux, the WebKitGTK 4.1 development files (Arch: `webkit2gtk-4.1`; Debian/Ubuntu:
`libwebkit2gtk-4.1-dev libgtk-3-dev librsvg2-dev`). Without Node.js the program alone can be built with Cargo:

```bash
cd desktop/src-tauri && cargo build --release --locked --features custom-protocol
./target/release/blueplot
```

(`packaging/arch/PKGBUILD` and `tools/install-linux.sh` do this.) The self-test imports the files it is given, draws
a graph, runs a fit and statistics, saves through the host and writes `report.json` and `report.png`:

```bash
src-tauri/target/release/blueplot --self-test=$PWD/report.json ../tests/fixtures/simple.csv
```

## Updates

The updater is BlueMolecule's. Help › Check for updates asks GitHub for `latest.json` of the latest release
(`tauri-plugin-updater`, endpoint in `main.rs`); the opt-in check at start-up does the same quietly. An update is
installed only if its signature matches the public key that release builds get as `BP_UPDATER_PUBKEY`
(`desktop/updater-key.pub`); the private key is held by the maintainer alone (see the developer guide). The
AppImage, the Windows installation and the macOS app replace themselves; `.deb` installations are updated with the
new `.deb`. Other builds (pushes, the Arch
package, `tools/install-linux.sh`) cannot update themselves and say so.
