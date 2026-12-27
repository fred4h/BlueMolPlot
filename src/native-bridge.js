/* BlueMolPlot — native bridge (BP.native).
 *
 * Talks to whatever hosts the page:
 *   'tauri-app' — the desktop app (desktop/src-tauri, Tauri 2; window.__TAURI__ and window.BP_TAURI). Requests are
 *                 Tauri commands: bp_ready, bp_read, bp_open_dialog, bp_save, bp_write, bp_copy, bp_log, bp_open_url,
 *                 bp_update_check, bp_update_install. Documents from the command line, "Open with" and a second launch
 *                 come from bp_ready and "bp-open" events as {name, size, fileId}, read with bp_read. While there is
 *                 unsaved work (bp_unsaved), closing the window or quitting sends "bp-close" instead: the page asks and
 *                 answers with bp_quit when the program may close;
 *   'browser'   — a plain browser: save/copy report "not handled" (null) so the page uses its own paths.
 */
(function (BP) {
  'use strict';
  if (BP.native) return;
  const G = typeof window !== 'undefined' ? window : globalThis;
  const TAURI = G.__TAURI__ && G.__TAURI__.core && typeof G.__TAURI__.core.invoke === 'function' ? G.__TAURI__ : null;
  const kind = TAURI ? 'tauri-app' : 'browser';
  const READ = 16 * 1048576;
  const invoke = (cmd, args) => TAURI.core.invoke(cmd, args || {});

  async function toBytes(data) {
    if (data == null) return new Uint8Array(0);
    if (typeof data === 'string') return new TextEncoder().encode(data);
    if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    if (data instanceof ArrayBuffer) return new Uint8Array(data);
    if (typeof data.arrayBuffer === 'function') return new Uint8Array(await data.arrayBuffer());
    throw new TypeError('BP.native: unsupported data');
  }
  function bytesToBase64(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }

  /** Save through the system's Save dialog. Resolves {ok, cancelled, fileId, name, path} — or null when the page
   *  must save by itself (browser). */
  async function save(name, data) {
    if (kind !== 'tauri-app') return null;
    const bytes = await toBytes(data);
    try { return await invoke('bp_save', { name: String(name || 'untitled'), data: bytesToBase64(bytes) }); }
    catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
  }
  /** Write again to a document this session opened or saved (no dialog): {ok, error}. */
  async function write(fileId, data) {
    if (kind !== 'tauri-app') return null;
    const bytes = await toBytes(data);
    try { return await invoke('bp_write', { fileId: String(fileId), data: bytesToBase64(bytes) }); }
    catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
  }
  function copyText(text) {
    if (kind !== 'tauri-app') return Promise.resolve(null);
    return invoke('bp_copy', { text: String(text == null ? '' : text) }).then(ok => !!ok, () => false);
  }
  function log(level, message) {
    if (kind !== 'tauri-app') return null;
    invoke('bp_log', { level: String(level || 'log'), message: String(message == null ? '' : message).slice(0, 8000) }).catch(() => {});
    return true;
  }
  /** A document of the app: {name, size, fileId, read() → Promise<Uint8Array>}. */
  function handle(d) {
    if (!d || !Number.isSafeInteger(d.size) || !d.fileId) return null;
    const name = String(d.name || 'untitled'), size = d.size, fileId = String(d.fileId);
    async function read() {
      const out = new Uint8Array(size);
      let pos = 0;
      while (pos < size) {
        const buf = await invoke('bp_read', { fileId, offset: pos, length: Math.min(READ, size - pos) });
        const bytes = buf instanceof ArrayBuffer ? new Uint8Array(buf) : ArrayBuffer.isView(buf) ? new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength) : Uint8Array.from(buf || []);
        if (!bytes.length) break;
        out.set(bytes.subarray(0, Math.min(bytes.length, size - pos)), pos);
        pos += bytes.length;
      }
      return pos >= size ? out : out.slice(0, pos);
    }
    return Object.freeze({ name, size, fileId, read });
  }
  /** The system's Open dialog: an array of documents, or undefined when cancelled. */
  async function openDialog(opts) {
    const r = await invoke('bp_open_dialog', { multiple: !(opts && opts.multiple === false) });
    if (!r) return undefined;
    return r.map(handle).filter(Boolean);
  }
  const callbacks = [], inbox = [];
  function onOpenFile(cb) {
    callbacks.push(cb);
    while (inbox.length) { const d = inbox.shift(); callbacks.forEach(f => { try { f(d); } catch (e) { console.error(e); } }); }
    return () => { const i = callbacks.indexOf(cb); if (i >= 0) callbacks.splice(i, 1); };
  }
  function deliver(d) {
    const h = handle(d);
    if (!h) return;
    if (callbacks.length) callbacks.forEach(f => { try { f(h); } catch (e) { console.error(e); } });
    else inbox.push(h);
  }
  function tauriStart() {
    const ev = TAURI.event;
    const ready = () => invoke('bp_ready').then(list => (list || []).forEach(deliver), e => console.error(e));
    if (ev && typeof ev.listen === 'function') ev.listen('bp-open', e => deliver(e && e.payload)).then(ready, ready);
    else ready();
    // web links open in the default browser, not in the app window
    document.addEventListener('click', e => {
      const a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
      const href = a && a.getAttribute('href');
      if (href && /^(https?:|mailto:)/i.test(href) && !a.hasAttribute('download')) { e.preventDefault(); invoke('bp_open_url', { url: a.href }).catch(err => console.error(err)); }
    }, true);
    G.addEventListener('error', e => log('error', String((e && e.message) || e) + (e && e.filename ? ' (' + e.filename.split('/').pop() + ':' + e.lineno + ')' : '')));
    G.addEventListener('unhandledrejection', e => log('error', 'unhandled: ' + String((e && e.reason && (e.reason.stack || e.reason.message)) || (e && e.reason))));
    log('info', 'BlueMolPlot ' + ((G.BP_TAURI && G.BP_TAURI.version) || '') + ' started on ' + ((G.BP_TAURI && G.BP_TAURI.os) || '?') + ' · ' + ((G.navigator && G.navigator.userAgent) || ''));
    const open = G.open;
    G.open = function (url) {
      if (typeof url === 'string' && /^(https?:|mailto:)/i.test(url)) { invoke('bp_open_url', { url }).catch(err => console.error(err)); return null; }
      return open ? open.apply(G, arguments) : null;
    };
  }
  // ---------------- closing with unsaved work (a browser has beforeunload for this; the desktop window does not) ----------------
  let unsaved = false, asking = false;
  /** Tell the desktop app whether the page has unsaved work: then it asks (onCloseRequest) before it closes. */
  function setUnsaved(flag) {
    flag = !!flag;
    if (kind !== 'tauri-app' || flag === unsaved) return;
    unsaved = flag;
    invoke('bp_unsaved', { unsaved: flag }).catch(e => console.error(e));
  }
  /** cb() → Promise<boolean>, called when the user closes the window or quits with unsaved work: true lets the program
   *  close, false keeps it open. A second click on the close button while cb is asking does not ask twice. */
  function onCloseRequest(cb) {
    const ev = kind === 'tauri-app' ? TAURI.event : null;
    if (!ev || typeof ev.listen !== 'function') return;
    ev.listen('bp-close', async () => {
      invoke('bp_close_heard').catch(() => {});
      if (asking) return;
      asking = true;
      try { if (await cb()) await invoke('bp_quit'); }
      catch (e) { console.error(e); }
      finally { asking = false; }
    });
  }
  const updates = kind === 'tauri-app' ? Object.freeze({
    supported: !!(G.BP_TAURI && G.BP_TAURI.updates),
    selfInstall: !(G.BP_TAURI && G.BP_TAURI.os === 'linux' && !G.BP_TAURI.appImage),
    openReleases: () => invoke('bp_open_url', { url: 'https://github.com/fred4h/BlueMolPlot/releases/latest' }),
    check: () => invoke('bp_update_check'),
    install: () => invoke('bp_update_install')
  }) : null;
  const openUrl = url => (kind === 'tauri-app' ? invoke('bp_open_url', { url }) : Promise.resolve(G.open(url, '_blank', 'noopener')));
  BP.native = { kind, save, write, copyText, log, onOpenFile, openUrl, setUnsaved, onCloseRequest, openDialog: kind === 'tauri-app' ? openDialog : null, updates, info: () => (kind === 'tauri-app' ? invoke('bp_info') : Promise.resolve(null)) };
  if (kind === 'tauri-app') tauriStart();
})(typeof window !== 'undefined' ? (window.BP = window.BP || {}) : (globalThis.BP = globalThis.BP || {}));
