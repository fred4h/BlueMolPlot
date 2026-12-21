/* BlueMolPlot — interface helpers (BP.ui): building elements, icons, toasts, the status bar, dialogs with forms,
 * drop-down menus and context menus. Text always goes in as text (never as HTML). */
(function (BP) {
  'use strict';
  const $ = id => document.getElementById(id);

  /** h('div.cls#id', {props}, ...children): an element. props: class, style, title, value, on* handlers, data*,
   *  attrs (object), html (trusted markup only). Children: strings (text), nodes, arrays, null. */
  function h(tag, props, ...kids) {
    const m = /^([a-z0-9-]+)((?:[.#][\w-]+)*)$/i.exec(tag);
    const el = document.createElement(m ? m[1] : 'div');
    if (m && m[2]) for (const part of m[2].match(/[.#][\w-]+/g)) { if (part[0] === '.') el.classList.add(part.slice(1)); else el.id = part.slice(1); }
    if (props && (typeof props !== 'object' || props instanceof Node || Array.isArray(props))) { kids.unshift(props); props = null; }
    for (const [k, v] of Object.entries(props || {})) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') String(v).split(/\s+/).filter(Boolean).forEach(c => el.classList.add(c));
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k === 'attrs') for (const [a, b] of Object.entries(v)) { if (b !== undefined && b !== null && b !== false) el.setAttribute(a, b === true ? '' : b); }
      else if (k === 'html') el.innerHTML = v;
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k.startsWith('data') && k.length > 4) el.dataset[k[4].toLowerCase() + k.slice(5)] = v;
      else if (k in el && k !== 'list') { try { el[k] = v; } catch (e) { el.setAttribute(k, v); } }
      else el.setAttribute(k, v === true ? '' : v);
    }
    const add = c => { if (c === null || c === undefined || c === false) return; if (Array.isArray(c)) c.forEach(add); else el.appendChild(c instanceof Node ? c : document.createTextNode(String(c))); };
    kids.forEach(add);
    return el;
  }
  const SVGNS = 'http://www.w3.org/2000/svg';
  /** An icon from the sprite in index.html. */
  function icon(name, cls) {
    const s = document.createElementNS(SVGNS, 'svg');
    s.setAttribute('class', 'ic' + (cls ? ' ' + cls : ''));
    const u = document.createElementNS(SVGNS, 'use');
    u.setAttribute('href', '#' + name);
    s.appendChild(u);
    return s;
  }
  const clear = el => { while (el.firstChild) el.removeChild(el.firstChild); return el; };

  // ---------------------------------------------------------------- toast and status
  let toastTimer = 0;
  function toast(msg, kind, ms) {
    const t = $('toast');
    t.textContent = msg;
    t.className = kind || '';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.add('hidden'), ms || (kind === 'error' ? 6000 : 2600));
  }
  function status(msg) { $('status-msg').textContent = msg || ''; }

  // ---------------------------------------------------------------- dialogs
  let dlgResolve = null;
  /** A modal dialog. o: { title, body (node or array), buttons: [{label, value, primary, danger, disabled}], wide,
   *  onOpen(form), validate(value) -> error text or '' }. Resolves with the button value, or null (Escape). */
  function dialog(o) {
    const dlg = $('dlg'), form = $('dlg-form');
    if (dlg.open) { dlg.close(); }
    clear(form);
    dlg.className = o.wide ? 'wide' : '';
    const err = h('div.dlg-err.hidden');
    const btns = (o.buttons || [{ label: 'Close', value: null, primary: true }]).map(b => h('button.btn' + (b.primary ? '.primary' : '') + (b.danger ? '.danger' : ''), { type: 'button', disabled: !!b.disabled, onclick: async () => {
      if (o.validate && b.value !== null && b.value !== 'cancel') {
        let msg = '';
        try { msg = await o.validate(b.value); } catch (e) { msg = e.message; }
        if (msg) { err.textContent = msg; err.classList.remove('hidden'); return; }
      }
      done(b.value);
    } }, b.label));
    form.appendChild(h('div.dlg-head', o.title || ''));
    const body = h('div.dlg-body', o.body || null, err);
    form.appendChild(body);
    form.appendChild(h('div.dlg-foot', o.footNote ? h('span.left', o.footNote) : null, btns));
    let finished = false;
    function done(v) { if (finished) return; finished = true; dlg.close(); const r = dlgResolve; dlgResolve = null; if (r) r(v); }
    // (closing a dialog fires its "close" event a moment later, possibly after the next dialog has opened in the
    // same element: an event that finds the dialog open again belongs to the previous one and is ignored)
    dlg.onclose = () => { if (dlg.open) return; if (!finished) { finished = true; const r = dlgResolve; dlgResolve = null; if (r) r(null); } };
    form.onkeydown = e => {
      if (e.key === 'Enter' && !e.shiftKey && e.target.tagName !== 'TEXTAREA' && e.target.tagName !== 'BUTTON') {
        const p = btns.find((b, i) => (o.buttons || [])[i] && o.buttons[i].primary);
        if (p) { e.preventDefault(); p.click(); }
      }
    };
    return new Promise(resolve => {
      dlgResolve = resolve;
      dlg.showModal();
      if (o.onOpen) o.onOpen(form, { error: m => { err.textContent = m || ''; err.classList.toggle('hidden', !m); }, close: done, buttons: btns });
      const f = body.querySelector('input:not([type=checkbox]):not([type=radio]), select, textarea');
      if (f && o.focus !== false) setTimeout(() => { f.focus(); if (f.select && f.type === 'text') f.select(); }, 0);
    });
  }
  const alertBox = (title, text) => dialog({ title, body: h('div.dlg-note', { style: { whiteSpace: 'pre-wrap', color: 'var(--text)' } }, text), buttons: [{ label: 'OK', value: true, primary: true }] });
  const confirmBox = (title, text, okLabel, danger) => dialog({ title, body: h('div', { style: { whiteSpace: 'pre-wrap' } }, text), buttons: [{ label: 'Cancel', value: false }, { label: okLabel || 'OK', value: true, primary: !danger, danger }] }).then(v => v === true);
  async function promptBox(title, label, value, help) {
    const f = form([{ key: 'v', label, type: 'text', value: value || '', help }]);
    const r = await dialog({ title, body: f.el, buttons: [{ label: 'Cancel', value: null }, { label: 'OK', value: 'ok', primary: true }] });
    return r === 'ok' ? f.values().v : null;
  }

  /** A form from field descriptions. fields: [{ key, label, type: text|number|select|check|checks|radio|color|textarea|
   *  range|note|group|custom, value, options: [[value, label]] or [value], min, max, step, help, placeholder, mono,
   *  disabled, show(values) -> bool, fields (for group), el (custom) }]. Returns { el, values(), set(key, v), field(key), onChange(cb) }. */
  function form(fields) {
    const root = h('div', { style: { display: 'grid', gap: '9px' } }), inputs = {}, rows = [], listeners = [];
    const emit = k => { refresh(); listeners.forEach(cb => cb(k, values())); };
    function build(list, parent) {
      for (const f of list) {
        if (f.type === 'group') { const g = h('div.fgroup', f.label ? h('div.gt', f.label) : null); build(f.fields, g); parent.appendChild(g); rows.push({ f, row: g }); continue; }
        if (f.type === 'note') { const n = h('div.dlg-note', f.text || f.label); parent.appendChild(n); rows.push({ f, row: n }); continue; }
        if (f.type === 'custom') { parent.appendChild(f.el); rows.push({ f, row: f.el }); continue; }
        let inp;
        const opts = (f.options || []).map(o => (Array.isArray(o) ? o : [o, o]));
        if (f.type === 'select') { inp = h('select', opts.map(([v, l]) => h('option', { value: v }, l))); inp.value = f.value === undefined ? (opts[0] || [''])[0] : f.value; }
        else if (f.type === 'check') inp = h('input', { type: 'checkbox', checked: !!f.value });
        else if (f.type === 'radio' || f.type === 'checks') {
          inp = h('div.inl');
          const name = 'r' + Math.random().toString(36).slice(2);
          for (const [v, l] of opts) inp.appendChild(h('label', h('input', { type: f.type === 'radio' ? 'radio' : 'checkbox', name, value: v, checked: f.type === 'radio' ? String(f.value) === String(v) : (f.value || []).map(String).includes(String(v)), onchange: () => emit(f.key) }), l));
        }
        else if (f.type === 'textarea') inp = h('textarea', { value: f.value || '', placeholder: f.placeholder || '', spellcheck: false, rows: f.rows || 5 });
        else if (f.type === 'color') inp = h('input', { type: 'color', value: f.value || '#1f77b4' });
        else if (f.type === 'range') inp = h('input', { type: 'range', min: f.min, max: f.max, step: f.step || 1, value: f.value });
        else inp = h('input', { type: f.type === 'number' ? 'number' : 'text', value: f.value === undefined || f.value === null ? '' : f.value, placeholder: f.placeholder || '', min: f.min, max: f.max, step: f.step || 'any', spellcheck: false, class: f.mono ? 'mono' : '' });
        if (f.disabled) inp.disabled = true;
        if (f.type !== 'radio' && f.type !== 'checks') inp.addEventListener(f.type === 'text' || f.type === 'number' || f.type === 'textarea' ? 'input' : 'change', () => emit(f.key));
        inputs[f.key] = { f, inp };
        let row;
        if (f.type === 'check') row = h('div.ff', h('span'), h('label.pchk', inp, f.label));
        else row = h('div.ff' + (f.wide ? '.wide' : ''), h('label', f.label || ''), inp);
        if (f.help) row.appendChild(h('div.help', f.help));
        parent.appendChild(row);
        rows.push({ f, row });
      }
    }
    build(fields, root);
    function read(k) {
      const { f, inp } = inputs[k];
      if (f.type === 'check') return inp.checked;
      if (f.type === 'radio') { const c = inp.querySelector('input:checked'); return c ? c.value : null; }
      if (f.type === 'checks') return Array.from(inp.querySelectorAll('input:checked')).map(c => c.value);
      if (f.type === 'number' || f.type === 'range') { const v = inp.value.trim(); return v === '' ? null : BP.util.parseNum(v); }
      return inp.value;
    }
    function values() { const o = {}; for (const k of Object.keys(inputs)) o[k] = read(k); return o; }
    function refresh() { const v = values(); for (const { f, row } of rows) if (f.show) row.classList.toggle('hidden', !f.show(v)); }
    refresh();
    return {
      el: root, values, refresh,
      field: k => inputs[k] && inputs[k].inp,
      set(k, v) { const i = inputs[k]; if (!i) return; if (i.f.type === 'check') i.inp.checked = !!v; else i.inp.value = v; refresh(); },
      setOptions(k, opts, value) { const i = inputs[k]; if (!i || i.f.type !== 'select') return; clear(i.inp); for (const o of opts) { const [v, l] = Array.isArray(o) ? o : [o, o]; i.inp.appendChild(h('option', { value: v }, l)); } if (value !== undefined) i.inp.value = value; refresh(); },
      onChange(cb) { listeners.push(cb); }
    };
  }

  // ---------------------------------------------------------------- menus
  /** Fill a menu element from items: { label, kbd, icon (sprite id), act(), disabled() -> bool, checked() -> bool,
   *  items: [...] (a submenu), sep: true, head: 'text' }. */
  function fillMenu(menu, items, close) {
    clear(menu);
    for (const it of items) {
      if (!it) continue;
      if (it.sep) { menu.appendChild(h('hr')); continue; }
      if (it.head) { menu.appendChild(h('div.mh', it.head)); continue; }
      if (it.visible && !it.visible()) continue;
      const dis = typeof it.disabled === 'function' ? it.disabled() : !!it.disabled;
      const chk = typeof it.checked === 'function' ? it.checked() : null;
      const btn = h('button', { type: 'button', disabled: dis, title: it.title || '' },
        chk !== null ? h('span.chk', chk ? '✓' : '') : null,
        it.icon ? icon(it.icon, it.icon.startsWith('pt-') ? 'pt' : 'sm') : null,
        h('span.lbl', it.label), it.kbd ? h('kbd', it.kbd) : null);
      if (it.items) {
        const wrap = h('div.sub'), sub = h('div.menu');
        fillMenu(sub, it.items, close);
        wrap.append(btn, sub);
        btn.addEventListener('click', e => { e.stopPropagation(); wrap.classList.toggle('open'); });
        wrap.addEventListener('mouseenter', () => { for (const s of menu.querySelectorAll(':scope > .sub.open')) if (s !== wrap) s.classList.remove('open'); wrap.classList.add('open'); });
        menu.appendChild(wrap);
        continue;
      }
      btn.addEventListener('click', e => { e.stopPropagation(); if (close) close(); try { const r = it.act && it.act(); if (r && r.catch) r.catch(err => { console.error(err); toast(err.message || String(err), 'error'); }); } catch (err) { console.error(err); toast(err.message || String(err), 'error'); } });
      btn.addEventListener('mouseenter', () => { for (const s of menu.querySelectorAll(':scope > .sub.open')) s.classList.remove('open'); });
      menu.appendChild(btn);
    }
  }
  let openDrop = null;
  /** A menu bar: [{ label, items: () => [...] }] into a container; menus open on click and follow the mouse. */
  function menuBar(container, menus) {
    clear(container);
    for (const m of menus) {
      const dd = h('div.dropdown'), btn = h('button.tb', { type: 'button' }, m.icon ? icon(m.icon) : null, m.label ? h('span' + (m.icon ? '.tl' : ''), m.label) : null), menu = h('div.menu');
      if (m.title) btn.title = m.title;
      if (m.right) menu.style.left = 'auto', menu.style.right = '0';
      const open = () => { closeMenus(); fillMenu(menu, m.items(), closeMenus); dd.classList.add('open'); openDrop = dd; };
      btn.addEventListener('click', e => { e.stopPropagation(); if (dd.classList.contains('open')) closeMenus(); else open(); });
      btn.addEventListener('mouseenter', () => { if (openDrop && openDrop !== dd) open(); });
      dd.append(btn, menu);
      container.appendChild(dd);
    }
  }
  function closeMenus() {
    if (openDrop) { openDrop.classList.remove('open'); openDrop = null; }
    document.querySelectorAll('.ctx').forEach(c => c.remove());
  }
  /** A context menu at page coordinates. */
  function contextMenu(x, y, items) {
    closeMenus();
    const m = h('div.ctx');
    fillMenu(m, items, closeMenus);
    document.body.appendChild(m);
    const r = m.getBoundingClientRect();
    m.style.left = Math.max(4, Math.min(x, innerWidth - r.width - 6)) + 'px';
    m.style.top = Math.max(4, Math.min(y, innerHeight - r.height - 6)) + 'px';
    // submenus of a context menu open to the left when there is no room on the right
    if (x + r.width * 2 > innerWidth) m.querySelectorAll('.sub > .menu').forEach(s => { s.style.left = 'auto'; s.style.right = 'calc(100% - 4px)'; });
  }
  document.addEventListener('click', e => { if (!e.target.closest || (!e.target.closest('.dropdown') && !e.target.closest('.ctx'))) closeMenus(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeMenus(); });
  window.addEventListener('blur', closeMenus);

  /** Drag a resizer: onMove(dx, dy) from the start; onEnd(). */
  function dragger(el, onStart, onMove, onEnd) {
    el.addEventListener('pointerdown', e => {
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      el.classList.add('drag');
      const x0 = e.clientX, y0 = e.clientY, st = onStart ? onStart() : null;
      const mv = ev => onMove(ev.clientX - x0, ev.clientY - y0, st);
      const up = () => { el.classList.remove('drag'); el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); if (onEnd) onEnd(); };
      el.addEventListener('pointermove', mv);
      el.addEventListener('pointerup', up);
    });
  }
  /** Number formatting for reports. */
  function num(v, d) {
    if (v === null || v === undefined || (typeof v === 'number' && isNaN(v))) return '—';
    if (typeof v !== 'number') return String(v);
    if (!isFinite(v)) return v > 0 ? '∞' : '−∞';
    if (v === 0) return '0';
    const a = Math.abs(v);
    if (a < 1e-4 || a >= 1e7) return v.toExponential((d || 5) - 1).replace('e', 'E').replace('-', '−');
    return String(+v.toPrecision(d || 6)).replace('-', '−');
  }
  const pval = p => (p === null || p === undefined || isNaN(p) ? '—' : p < 1e-16 ? '< 1E−16' : p < 1e-4 ? p.toExponential(2).replace('e', 'E').replace('-', '−') : p.toFixed(4));

  BP.ui = { $, h, icon, clear, toast, status, dialog, alertBox, confirmBox, promptBox, form, fillMenu, menuBar, closeMenus, contextMenu, dragger, num, pval };
})(typeof window !== 'undefined' ? (window.BP = window.BP || {}) : (globalThis.BP = globalThis.BP || {}));
