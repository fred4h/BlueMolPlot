// BlueMolPlot desktop app (Tauri 2): a native window around the same page as BlueMolPlot.html, and the host side of
// BP.native (src/native-bridge.js, kind "tauri-app"). The page asks; this answers:
//   bp_ready          documents named on the command line, by "Open with" or by a second launch (then "bp-open" events)
//   bp_read           bytes of such a document, on demand
//   bp_open_dialog    the system's Open dialog, giving documents read the same way
//   bp_save           the system's Save dialog (the file is remembered, so that "Save" can write it again)
//   bp_write          write again to a document opened or saved in this session (no dialog)
//   bp_copy, bp_log   the clipboard and a log file
//   bp_open_url       web links in the default browser, not in this window
//   bp_info           version, system and memory
//   bp_unsaved        whether the page has unsaved work; closing the window then asks the page ("bp-close"), which
//                     answers with bp_close_heard at once and bp_quit when the program may close
//   bp_update_check, bp_update_install   the built-in updater (signed with BlueMolPlot's own key)
//   bp_self_test_done the report of `--self-test=report.json` (used by the cloud builds)
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use serde::Serialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::fs::{File, OpenOptions};
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder, WindowEvent};

/// Bytes per bp_read reply.
const READ_MAX: u64 = 64 * 1024 * 1024;
/// Where releases announce themselves to the updater.
const UPDATE_URL: &str = "https://github.com/fred4h/BlueMolPlot/releases/latest/download/latest.json";
/// The self-test of the cloud builds: what the page checks and reports.
const SELF_TEST_JS: &str = include_str!("selftest.js");

// ---------------------------------------------------------------- documents

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct DocInfo {
    name: String,
    size: u64,
    file_id: String,
}

#[derive(Default)]
struct DocsInner {
    files: HashMap<String, PathBuf>,
    pending: Vec<DocInfo>,
    ready: bool,
    next: u64,
}

/// Documents the page may read or write: only files the user named (command line, Open with, the Open and Save
/// dialogs). The page sees opaque ids, never paths.
#[derive(Default)]
struct Docs(Mutex<DocsInner>);

impl Docs {
    fn add(&self, path: &Path) -> String {
        let mut d = self.0.lock().unwrap();
        d.next += 1;
        let id = format!("f{}", d.next);
        d.files.insert(id.clone(), path.to_path_buf());
        id
    }
    fn register(&self, path: &Path) -> Option<DocInfo> {
        let meta = std::fs::metadata(path).ok()?;
        if !meta.is_file() {
            return None;
        }
        let name = path.file_name()?.to_string_lossy().into_owned();
        Some(DocInfo { name, size: meta.len(), file_id: self.add(path) })
    }
    fn path(&self, id: &str) -> Option<PathBuf> {
        self.0.lock().unwrap().files.get(id).cloned()
    }
}

/// Documents for the page: queued until it is ready, then sent as "bp-open" events.
fn deliver(app: &AppHandle, paths: Vec<PathBuf>) {
    let docs = app.state::<Docs>();
    for p in paths {
        if let Some(info) = docs.register(&p) {
            let send = {
                let mut d = docs.0.lock().unwrap();
                if d.ready {
                    Some(info)
                } else {
                    d.pending.push(info);
                    None
                }
            };
            if let Some(info) = send {
                let _ = app.emit("bp-open", info);
            }
        }
    }
}

struct Launch {
    self_test: Option<PathBuf>,
    files: Vec<PathBuf>,
}

/// File names from a command line (flags are skipped; relative names are taken from `cwd`).
fn parse_args(args: &[String], cwd: &Path) -> Launch {
    let mut l = Launch { self_test: None, files: Vec::new() };
    for a in args.iter().skip(1) {
        if let Some(p) = a.strip_prefix("--self-test=") {
            l.self_test = Some(PathBuf::from(p));
            continue;
        }
        if a.starts_with('-') {
            continue; // other flags, e.g. macOS -psn_…
        }
        let p = PathBuf::from(a);
        l.files.push(if p.is_absolute() { p } else { cwd.join(p) });
    }
    l
}

// ---------------------------------------------------------------- self-test

struct SelfTest {
    report: Option<PathBuf>,
}

fn write_report(path: &Path, report: &Value) {
    let _ = std::fs::write(path, serde_json::to_vec_pretty(report).unwrap_or_default());
}

// ---------------------------------------------------------------- small helpers

fn memory() -> (u64, u64) {
    let mut s = sysinfo::System::new();
    s.refresh_memory();
    (s.total_memory(), s.available_memory())
}

fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

/// A file name the Save dialog can propose: no folders, no control characters.
fn safe_name(name: &str) -> String {
    let base = name.rsplit(|c| c == '/' || c == '\\').next().unwrap_or("");
    let s: String = base.chars().filter(|c| !c.is_control() && !"<>:\"|?*".contains(*c)).take(200).collect();
    if s.trim().is_empty() || s == "." || s == ".." {
        "untitled".to_string()
    } else {
        s
    }
}

/// Write a file through a temporary file next to it, so that a failed write never leaves half a project. A link is
/// followed (the file it points to is written, the link stays), and a file written again keeps its permissions.
fn write_atomic(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let target = match std::fs::symlink_metadata(path) {
        Ok(m) if m.file_type().is_symlink() => std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf()),
        _ => path.to_path_buf(),
    };
    let old = std::fs::metadata(&target).ok();
    if let Some(m) = &old {
        if !m.is_file() {
            return std::fs::write(&target, bytes);
        }
        OpenOptions::new().write(true).open(&target)?; // a read-only file is not replaced behind the user's back
    }
    let mut name = target.file_name().unwrap_or_default().to_os_string();
    name.push(".part");
    let tmp = target.with_file_name(name);
    let Ok(mut f) = File::create(&tmp) else {
        // no new file can be made in this folder (its rights, or a name that is too long): write directly
        return std::fs::write(&target, bytes);
    };
    let written = f.write_all(bytes).and_then(|_| f.sync_all());
    drop(f);
    if let Err(e) = written {
        let _ = std::fs::remove_file(&tmp); // a full disk: the file on disk stays as it was
        return Err(e);
    }
    if let Some(m) = old {
        let _ = std::fs::set_permissions(&tmp, m.permissions());
    }
    std::fs::rename(&tmp, &target).or_else(|_| {
        // some file systems refuse to replace: write directly
        let _ = std::fs::remove_file(&tmp);
        std::fs::write(&target, bytes)
    })
}

// ---------------------------------------------------------------- closing with unsaved work

/// Whether the page has unsaved work, and when it was last asked to close without having heard it yet.
#[derive(Default)]
struct Closing {
    unsaved: AtomicBool,
    asked: Mutex<Option<Instant>>,
}

/// With unsaved work, ask the page before closing ("bp-close"): true when the window has to stay open meanwhile. A page
/// that did not even hear the last request (it hangs) cannot keep the window open: a later click closes it.
fn ask_first(app: &AppHandle) -> bool {
    let closing = app.state::<Closing>();
    if !closing.unsaved.load(Ordering::Relaxed) {
        return false;
    }
    {
        let mut asked = closing.asked.lock().unwrap();
        match *asked {
            Some(t) if t.elapsed() > Duration::from_secs(4) => return false,
            Some(_) => {}
            None => *asked = Some(Instant::now()),
        }
    }
    app.emit("bp-close", ()).is_ok()
}

/// The menu of a macOS app, with a Quit item (Cmd+Q) of its own: the system's one ends the program at once, without the
/// question about unsaved work.
#[cfg(target_os = "macos")]
fn mac_menu(app: &AppHandle) -> tauri::Result<tauri::menu::Menu<tauri::Wry>> {
    use tauri::menu::{Menu, MenuItem};
    let menu = Menu::default(app)?;
    if let Some(app_menu) = menu.items()?.first().and_then(|m| m.as_submenu()) {
        let n = app_menu.items()?.len();
        if n > 0 {
            app_menu.remove_at(n - 1)?; // Quit is the last item
        }
        app_menu.append(&MenuItem::with_id(app, "app-quit", "Quit BlueMolPlot", true, Some("Cmd+Q"))?)?;
    }
    Ok(menu)
}

// ---------------------------------------------------------------- commands

#[tauri::command]
fn bp_ready(docs: State<'_, Docs>) -> Vec<DocInfo> {
    let mut d = docs.0.lock().unwrap();
    d.ready = true;
    std::mem::take(&mut d.pending)
}

#[tauri::command]
fn bp_info(app: AppHandle) -> Value {
    let (total, avail) = memory();
    json!({ "version": app.package_info().version.to_string(), "os": std::env::consts::OS,
            "memTotal": total, "memAvailable": avail, "updates": updater_key().is_some() })
}

#[tauri::command]
fn bp_unsaved(closing: State<'_, Closing>, unsaved: bool) {
    closing.unsaved.store(unsaved, Ordering::Relaxed);
}

#[tauri::command]
fn bp_close_heard(closing: State<'_, Closing>) {
    *closing.asked.lock().unwrap() = None;
}

#[tauri::command]
fn bp_quit(app: AppHandle) {
    app.exit(0);
}

#[tauri::command]
async fn bp_read(docs: State<'_, Docs>, file_id: String, offset: u64, length: u64) -> Result<tauri::ipc::Response, String> {
    let path = docs.path(&file_id).ok_or_else(|| "This file is not open in BlueMolPlot.".to_string())?;
    let mut f = File::open(&path).map_err(|e| format!("Could not open {}: {}", path.display(), e))?;
    f.seek(SeekFrom::Start(offset)).map_err(|e| format!("Could not read {}: {}", path.display(), e))?;
    let n = length.min(READ_MAX);
    let mut buf = Vec::with_capacity(n as usize);
    f.take(n).read_to_end(&mut buf).map_err(|e| format!("Could not read {}: {}", path.display(), e))?;
    Ok(tauri::ipc::Response::new(buf))
}

#[tauri::command]
async fn bp_open_dialog(app: AppHandle, multiple: bool) -> Result<Option<Vec<DocInfo>>, String> {
    use tauri_plugin_dialog::DialogExt;
    // no file-type filter: data files come with any extension, or none (Amber's mdout)
    let dlg = app.dialog().file().set_title("Open or import");
    let picked: Vec<PathBuf> = if multiple {
        match dlg.blocking_pick_files() {
            Some(v) => v.into_iter().filter_map(|p| p.into_path().ok()).collect(),
            None => return Ok(None),
        }
    } else {
        match dlg.blocking_pick_file() {
            Some(p) => p.into_path().ok().into_iter().collect(),
            None => return Ok(None),
        }
    };
    let docs = app.state::<Docs>();
    Ok(Some(picked.iter().filter_map(|p| docs.register(p)).collect()))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SaveReply {
    ok: bool,
    cancelled: bool,
    name: Option<String>,
    file_id: Option<String>,
    error: Option<String>,
}

fn save_fail(msg: String) -> SaveReply {
    SaveReply { ok: false, cancelled: false, name: None, file_id: None, error: Some(msg) }
}

#[tauri::command]
async fn bp_save(app: AppHandle, test: State<'_, SelfTest>, name: String, data: String) -> Result<SaveReply, String> {
    let bytes = match B64.decode(data.as_bytes()) {
        Ok(b) => b,
        Err(e) => return Ok(save_fail(format!("Bad data: {}", e))),
    };
    let target = match &test.report {
        Some(r) => Some(r.with_extension(format!("saved.{}", Path::new(&name).extension().and_then(|e| e.to_str()).unwrap_or("bin")))),
        None => {
            use tauri_plugin_dialog::DialogExt;
            app.dialog().file().set_file_name(safe_name(&name)).blocking_save_file().and_then(|p| p.into_path().ok())
        }
    };
    let Some(path) = target else {
        return Ok(SaveReply { ok: false, cancelled: true, name: None, file_id: None, error: None });
    };
    Ok(match write_atomic(&path, &bytes) {
        Ok(()) => {
            let id = app.state::<Docs>().add(&path);
            let shown = path.file_name().map(|n| n.to_string_lossy().into_owned());
            SaveReply { ok: true, cancelled: false, name: shown, file_id: Some(id), error: None }
        }
        Err(e) => save_fail(format!("{}: {}", path.display(), e)),
    })
}

#[derive(Serialize)]
struct WriteReply {
    ok: bool,
    error: Option<String>,
}

#[tauri::command]
async fn bp_write(docs: State<'_, Docs>, file_id: String, data: String) -> Result<WriteReply, String> {
    let Some(path) = docs.path(&file_id) else {
        return Ok(WriteReply { ok: false, error: Some("This file was not opened or saved in this session.".into()) });
    };
    let bytes = match B64.decode(data.as_bytes()) {
        Ok(b) => b,
        Err(e) => return Ok(WriteReply { ok: false, error: Some(format!("Bad data: {}", e)) }),
    };
    Ok(match write_atomic(&path, &bytes) {
        Ok(()) => WriteReply { ok: true, error: None },
        Err(e) => WriteReply { ok: false, error: Some(format!("{}: {}", path.display(), e)) },
    })
}

#[tauri::command]
fn bp_copy(app: AppHandle, text: String) -> bool {
    use tauri_plugin_clipboard_manager::ClipboardExt;
    app.clipboard().write_text(text).is_ok()
}

#[tauri::command]
fn bp_log(app: AppHandle, level: String, message: String) {
    if let Ok(dir) = app.path().app_log_dir() {
        let _ = std::fs::create_dir_all(&dir);
        if let Ok(mut f) = OpenOptions::new().create(true).append(true).open(dir.join("blueplot.log")) {
            let msg: String = message.chars().take(8000).collect();
            let _ = writeln!(f, "{} [{}] {}", now(), level.chars().take(16).collect::<String>(), msg);
        }
    }
}

#[tauri::command]
fn bp_open_url(app: AppHandle, url: String) -> Result<(), String> {
    if !(url.starts_with("https://") || url.starts_with("http://") || url.starts_with("mailto:")) {
        return Err("Only web and e-mail links open outside BlueMolPlot.".to_string());
    }
    use tauri_plugin_opener::OpenerExt;
    app.opener().open_url(url, None::<&str>).map_err(|e| e.to_string())
}

#[tauri::command]
fn bp_self_test_done(app: AppHandle, test: State<'_, SelfTest>, report: Value, image: Option<String>) {
    let Some(path) = &test.report else { return };
    write_report(path, &report);
    if let Some(img) = image {
        if let Ok(b) = B64.decode(img.as_bytes()) {
            let _ = std::fs::write(path.with_extension("png"), b);
        }
    }
    let ok = report.get("ok").and_then(|v| v.as_bool()).unwrap_or(false);
    app.exit(if ok { 0 } else { 1 });
}

/// What a click on the window's close button does, for the self-test.
#[tauri::command]
fn bp_self_test_close(app: AppHandle, test: State<'_, SelfTest>) {
    if test.report.is_some() {
        if let Some(w) = app.get_webview_window("main") {
            let _ = w.close();
        }
    }
}

// ---------------------------------------------------------------- updates

/// BlueMolPlot's public update key, given to release builds (BP_UPDATER_PUBKEY); other builds do not update.
fn updater_key() -> Option<&'static str> {
    option_env!("BP_UPDATER_PUBKEY").filter(|k| !k.trim().is_empty())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct UpdateInfo {
    supported: bool,
    available: bool,
    current: String,
    version: Option<String>,
    notes: Option<String>,
    date: Option<String>,
    error: Option<String>,
}

fn updater(app: &AppHandle) -> Result<tauri_plugin_updater::Updater, String> {
    use tauri_plugin_updater::UpdaterExt;
    let key = updater_key().ok_or_else(|| "This copy of BlueMolPlot was built without the update key (a test or source build), so it does not look for updates. The AppImage and installers on the Releases page do.".to_string())?;
    let url = tauri::Url::parse(UPDATE_URL).map_err(|e| e.to_string())?;
    app.updater_builder()
        .pubkey(key)
        .endpoints(vec![url])
        .map_err(|e| e.to_string())?
        .build()
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn bp_update_check(app: AppHandle) -> Result<UpdateInfo, String> {
    let current = app.package_info().version.to_string();
    let none = |current: String, supported: bool, error: Option<String>| UpdateInfo {
        supported, available: false, current, version: None, notes: None, date: None, error,
    };
    let up = match updater(&app) {
        Ok(u) => u,
        Err(e) => return Ok(none(current, false, Some(e))),
    };
    Ok(match up.check().await {
        Ok(Some(u)) => UpdateInfo {
            supported: true, available: true, current, version: Some(u.version.clone()), notes: u.body.clone(),
            date: u.date.map(|d| d.to_string()), error: None,
        },
        Ok(None) => none(current, true, None),
        Err(e) => none(current, true, Some(e.to_string())),
    })
}

#[tauri::command]
async fn bp_update_install(app: AppHandle) -> Result<(), String> {
    let up = updater(&app)?;
    let Some(update) = up.check().await.map_err(|e| e.to_string())? else {
        return Err("No newer version is available.".to_string());
    };
    update.download_and_install(|_chunk, _total| {}, || {}).await.map_err(|e| e.to_string())?;
    app.restart();
}

// ---------------------------------------------------------------- start

fn main() {
    // WebKitGTK draws a blank window with NVIDIA's own driver unless its DMA-BUF renderer is turned off
    #[cfg(target_os = "linux")]
    if std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_none() && Path::new("/proc/driver/nvidia").exists() {
        std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
    }
    let args: Vec<String> = std::env::args().collect();
    let cwd = std::env::current_dir().unwrap_or_default();
    let launch = parse_args(&args, &cwd);
    let self_test = launch.self_test.clone();
    let files = launch.files;

    let builder = tauri::Builder::default();
    #[cfg(target_os = "macos")]
    let builder = builder.menu(mac_menu).on_menu_event(|app, event| {
        if event.id().as_ref() == "app-quit" && !ask_first(app) {
            app.exit(0);
        }
    });
    let app = builder
        .plugin(tauri_plugin_single_instance::init(|app, argv, cwd| {
            // a second launch (Open with while BlueMolPlot runs): its documents go to this window
            let l = parse_args(&argv, Path::new(&cwd));
            deliver(app, l.files);
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.show();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(Docs::default())
        .manage(SelfTest { report: self_test.clone() })
        .manage(Closing::default())
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if ask_first(window.app_handle()) {
                    api.prevent_close();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            bp_ready, bp_info, bp_read, bp_open_dialog, bp_save, bp_write, bp_copy, bp_log, bp_open_url,
            bp_unsaved, bp_close_heard, bp_quit, bp_update_check, bp_update_install, bp_self_test_done,
            bp_self_test_close
        ])
        .setup(move |app| {
            let handle = app.handle().clone();
            let (total, avail) = memory();
            let names: Vec<String> = if self_test.is_some() {
                files.iter().filter_map(|p| p.file_name().map(|n| n.to_string_lossy().into_owned())).collect()
            } else {
                Vec::new()
            };
            let marker = json!({
                "version": app.package_info().version.to_string(), "os": std::env::consts::OS,
                "appImage": std::env::var_os("APPIMAGE").is_some(),
                "memTotal": total, "memAvailable": avail, "updates": updater_key().is_some(),
                "selfTest": self_test.is_some(), "selfTestFiles": names
            });
            let init = format!("window.BP_TAURI = Object.freeze({});\n{}", marker, SELF_TEST_JS);
            let nav = handle.clone();
            WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("BlueMolPlot")
                .inner_size(1440.0, 900.0)
                .min_inner_size(900.0, 600.0)
                .disable_drag_drop_handler() // files dropped on the window reach the page, as in a browser
                .initialization_script(&init)
                .on_navigation(move |url| {
                    // the page itself: tauri://localhost (macOS, Linux) or http://tauri.localhost (Windows). data: and
                    // blob: pages never replace it (something dropped on the window would take the project with it)
                    let local = matches!(url.scheme(), "tauri" | "asset" | "about")
                        || (matches!(url.scheme(), "http" | "https") && url.host_str() == Some("tauri.localhost"));
                    if !local && matches!(url.scheme(), "http" | "https" | "mailto") {
                        use tauri_plugin_opener::OpenerExt;
                        let _ = nav.opener().open_url(url.as_str(), None::<&str>);
                    }
                    local
                })
                .build()?;
            deliver(&handle, files.clone());
            if let Some(report) = self_test.clone() {
                // the cloud builds wait for a report: one is written even if the page never sends its own
                std::thread::spawn(move || {
                    std::thread::sleep(Duration::from_secs(600));
                    write_report(&report, &json!({ "ok": false, "error": "The self-test did not finish within 10 minutes." }));
                    std::process::exit(3);
                });
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("BlueMolPlot could not start");

    app.run(|handle, event| {
        // macOS gives documents opened from the Finder or the Dock as events, not on the command line
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Opened { urls } = &event {
            let paths: Vec<PathBuf> = urls.iter().filter_map(|u| u.to_file_path().ok()).collect();
            deliver(handle, paths);
        }
        let _ = (handle, event);
    });
}
