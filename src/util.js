/* BluePlot — small helpers shared by every module (BP.util). No DOM code: the same file loads in Node for the tests. */
(function (BP) {
  'use strict';
  const isNum = v => typeof v === 'number' && isFinite(v);
  const esc = s => String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  let uidN = 0;
  const uid = p => (p || 'w') + Date.now().toString(36).slice(-5) + (++uidN).toString(36) + Math.floor(Math.random() * 1296).toString(36);

  /** A number as text with `digits` significant digits (default 6), switching to exponent form for very large or
   *  small values; trailing zeros removed. fmt(NaN) and non-numbers give ''. */
  function fmt(v, digits, opts) {
    if (!isNum(v)) return v === null || v === undefined || (typeof v === 'number' && isNaN(v)) ? '' : String(v);
    digits = digits || 6;
    if (v === 0) return '0';
    const a = Math.abs(v);
    if (opts && opts.mode === 'sci') return v.toExponential(Math.max(0, digits - 1)).replace(/\.?0+e/, 'e');
    if (opts && opts.mode === 'dec') return v.toFixed(opts.decimals === undefined ? 2 : opts.decimals);
    if (a >= 1e-4 && a < Math.pow(10, Math.max(digits, 7))) {
      let s = v.toPrecision(digits);
      if (s.indexOf('e') >= 0) s = String(Number(s));
      if (s.indexOf('.') >= 0 && s.indexOf('e') < 0) s = s.replace(/0+$/, '').replace(/\.$/, '');
      return s;
    }
    return v.toExponential(Math.max(0, digits - 1)).replace(/\.?0+e/, 'e');
  }
  /** Text to a number: plain and exponent forms, a decimal comma when `comma` is true, thousands separators
   *  ("1,234.5", "1 234,5"), and the usual words for missing values (NaN, --, NA, null) to NaN. Returns NaN when the
   *  text is not a number. */
  function parseNum(s, comma) {
    if (typeof s === 'number') return s;
    if (s === null || s === undefined) return NaN;
    let t = String(s).trim();
    if (!t) return NaN;
    if (/^(nan|na|n\/a|--|-|null|none|missing|inf(inity)?|-inf(inity)?|\+inf(inity)?)$/i.test(t)) {
      if (/^\+?inf/i.test(t)) return Infinity;
      if (/^-inf/i.test(t)) return -Infinity;
      return NaN;
    }
    if (comma) t = t.replace(/[\s.](?=\d{3}(\D|$))/g, '').replace(',', '.');
    else if (/^[+-]?\d{1,3}(,\d{3})+(\.\d*)?([eE][+-]?\d+)?$/.test(t)) t = t.replace(/,/g, '');
    t = t.replace(/^\+/, '').replace(/[dD]([+-]?\d+)$/, 'e$1');   // Fortran 1.0D-03
    if (!/^-?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(t)) return NaN;
    return Number(t);
  }
  const debounce = (fn, ms) => { let t = 0; return function () { const a = arguments, self = this; clearTimeout(t); t = setTimeout(() => fn.apply(self, a), ms); }; };
  const clone = o => (o === undefined ? undefined : JSON.parse(JSON.stringify(o)));
  /** Finite minimum and maximum of an array (or [NaN, NaN] when it has no finite value). */
  function extent(a, lo, hi) {
    let mn = Infinity, mx = -Infinity;
    for (let i = lo || 0, n = hi === undefined ? a.length : hi; i < n; i++) { const v = a[i]; if (typeof v === 'number' && v === v && v !== Infinity && v !== -Infinity) { if (v < mn) mn = v; if (v > mx) mx = v; } }
    return mn <= mx ? [mn, mx] : [NaN, NaN];
  }
  /** Finite values of a numeric array. */
  const finite = a => { const o = []; for (const v of a) if (typeof v === 'number' && isFinite(v)) o.push(v); return o; };
  /** A name safe for a file: no folders, no characters that some systems refuse. */
  const safeFile = s => (String(s || 'untitled').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').trim() || 'untitled').slice(0, 160);
  /** Spreadsheet column letters: 0 -> A, 25 -> Z, 26 -> AA. */
  function colLetter(i) { let s = ''; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; }
  /** The inverse of colLetter (A -> 0); -1 for anything else. */
  function letterIndex(s) { if (!/^[A-Z]{1,3}$/.test(s)) return -1; let n = 0; for (const c of s) n = n * 26 + (c.charCodeAt(0) - 64); return n - 1; }

  // ---------------------------------------------------------------- colours
  const NAMED = { black: '#000000', white: '#ffffff', red: '#e41a1c', green: '#2ca02c', blue: '#1f77b4', orange: '#ff7f0e', purple: '#9467bd', gray: '#808080', grey: '#808080', none: 'none', transparent: 'none' };
  /** '#rgb', '#rrggbb', 'rgb(r,g,b)' or a few names to [r, g, b] (0-255); null for 'none' or anything unknown. */
  function rgb(c) {
    if (Array.isArray(c)) return c.slice(0, 3);
    let s = String(c || '').trim().toLowerCase();
    if (NAMED[s]) s = NAMED[s];
    let m = /^#([0-9a-f]{3})$/.exec(s);
    if (m) return m[1].split('').map(h => parseInt(h + h, 16));
    m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/.exec(s);
    if (m) return [0, 2, 4].map(k => parseInt(m[1].substr(k, 2), 16));
    m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/.exec(s);
    if (m) return [+m[1], +m[2], +m[3]].map(v => clamp(Math.round(v), 0, 255));
    return null;
  }
  const hex = c => { const v = rgb(c); return v ? '#' + v.map(x => clamp(Math.round(x), 0, 255).toString(16).padStart(2, '0')).join('') : 'none'; };
  /** Mix two colours: t = 0 gives a, 1 gives b. */
  const mix = (a, b, t) => { const p = rgb(a) || [0, 0, 0], q = rgb(b) || [0, 0, 0]; return hex(p.map((v, i) => v + (q[i] - v) * t)); };
  /** Relative luminance (0-1) for choosing readable text on a colour. */
  const luminance = c => { const v = (rgb(c) || [0, 0, 0]).map(x => { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };

  BP.util = { isNum, esc, clamp, uid, fmt, parseNum, debounce, clone, extent, finite, safeFile, colLetter, letterIndex, rgb, hex, mix, luminance };
})(typeof window !== 'undefined' ? (window.BP = window.BP || {}) : (globalThis.BP = globalThis.BP || {}));
