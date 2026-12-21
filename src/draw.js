/* BlueMolPlot — drawing (BP.draw): one set of drawing calls with four back ends, so that a graph looks the same on
 * screen and in every exported file.
 *   canvasPainter(ctx, scale)   the screen and raster images (PNG, TIFF, JPEG…)
 *   svgPainter(w, h)            SVG (text stays text)
 *   pdfPainter(w, h)            vector PDF with the standard fonts (Helvetica, Times, Courier; Greek from Symbol)
 *   epsPainter(w, h)            Encapsulated PostScript (no transparency)
 * Units are points (1/72 inch). Text is "rich": x^{2}, x_{i}, \alpha, \AA, \deg, \pm, \bf{…}, \it{…} (see rich()).
 * Text widths come from the fonts' published metrics, the same for every back end. Also here: colour maps,
 * qualitative palettes and the symbol shapes. */
(function (BP) {
  'use strict';
  const U = BP.util;

  // ---------------------------------------------------------------- font metrics (1/1000 em, chars 32-126)
  const W = {
    sans: [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584],
    sansBold: [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584],
    serif: [250, 333, 408, 500, 500, 833, 778, 180, 333, 333, 500, 564, 250, 333, 250, 278, 500, 500, 500, 500, 500, 500, 500, 500, 500, 500, 278, 278, 564, 564, 564, 444, 921, 722, 667, 667, 722, 611, 556, 722, 722, 333, 389, 722, 611, 889, 722, 722, 556, 722, 667, 556, 611, 722, 722, 944, 722, 722, 611, 333, 278, 333, 469, 500, 333, 444, 500, 444, 500, 444, 333, 500, 500, 278, 278, 500, 278, 778, 500, 500, 500, 500, 333, 389, 278, 500, 500, 722, 500, 500, 444, 480, 200, 480, 541]
  };
  const EXTRA = { '°': 400, '±': 584, '²': 333, '³': 333, '¹': 333, 'µ': 556, '·': 278, '×': 584, '÷': 584, 'Å': 667, 'Ö': 778, 'ö': 556, 'ü': 556, 'é': 556, 'á': 556, 'ç': 500, 'ã': 556, '–': 556, '—': 1000, '−': 584, '‰': 1000, '€': 556, '…': 1000, '•': 350 };
  // Greek and math symbols: PDF draws them with the Symbol font (code, width)
  const SYM = {
    'α': [97, 631], 'β': [98, 549], 'γ': [103, 411], 'δ': [100, 494], 'ε': [101, 439], 'ζ': [122, 494], 'η': [104, 603], 'θ': [113, 521], 'ι': [105, 329], 'κ': [107, 549],
    'λ': [108, 549], 'μ': [109, 576], 'ν': [110, 521], 'ξ': [120, 493], 'ο': [111, 549], 'π': [112, 549], 'ρ': [114, 549], 'σ': [115, 603], 'ς': [86, 439], 'τ': [116, 439], 'υ': [117, 576],
    'φ': [102, 521], 'ϕ': [106, 603], 'χ': [99, 549], 'ψ': [121, 686], 'ω': [119, 686], 'Α': [65, 722], 'Β': [66, 667], 'Γ': [71, 603], 'Δ': [68, 612], 'Ε': [69, 611], 'Ζ': [90, 611],
    'Η': [72, 722], 'Θ': [81, 741], 'Ι': [73, 333], 'Κ': [75, 722], 'Λ': [76, 686], 'Μ': [77, 889], 'Ν': [78, 722], 'Ξ': [88, 645], 'Ο': [79, 722], 'Π': [80, 768], 'Ρ': [82, 556],
    'Σ': [83, 592], 'Τ': [84, 611], 'Υ': [85, 690], 'Φ': [70, 763], 'Χ': [67, 722], 'Ψ': [89, 795], 'Ω': [87, 768], '∞': [165, 713], '≤': [163, 549], '≥': [179, 549], '≠': [185, 549],
    '≈': [187, 549], '→': [174, 987], '←': [172, 987], '↑': [173, 603], '↓': [175, 603], '↔': [171, 1042], '∂': [182, 494], '∑': [229, 713], '∫': [242, 274], '√': [214, 549], '∇': [209, 713],
    '∝': [181, 713], '∈': [206, 713], '∀': [34, 713], '∃': [36, 549], '⊥': [94, 658], '∠': [208, 768], '′': [162, 247], '″': [178, 411], '≡': [186, 549], '∼': [126, 549], 'ℏ': [104, 603]
  };
  const charW = (ch, fam, bold) => {
    const c = ch.charCodeAt(0);
    if (c >= 32 && c <= 126) return (bold && fam !== 'serif' ? W.sansBold : W[fam === 'serif' ? 'serif' : 'sans'])[c - 32];
    if (EXTRA[ch]) return EXTRA[ch];
    if (SYM[ch]) return SYM[ch][1];
    return c > 0x2e80 ? 1000 : 600;
  };

  // ---------------------------------------------------------------- rich text
  const ESC = {
    alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', varepsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ',
    omicron: 'ο', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', upsilon: 'υ', phi: 'φ', varphi: 'ϕ', chi: 'χ', psi: 'ψ', omega: 'ω', Alpha: 'Α', Beta: 'Β', Gamma: 'Γ', Delta: 'Δ', Epsilon: 'Ε',
    Zeta: 'Ζ', Eta: 'Η', Theta: 'Θ', Iota: 'Ι', Kappa: 'Κ', Lambda: 'Λ', Mu: 'Μ', Nu: 'Ν', Xi: 'Ξ', Omicron: 'Ο', Pi: 'Π', Rho: 'Ρ', Sigma: 'Σ', Tau: 'Τ', Upsilon: 'Υ', Phi: 'Φ', Chi: 'Χ',
    Psi: 'Ψ', Omega: 'Ω', AA: 'Å', deg: '°', degree: '°', pm: '±', times: '×', cdot: '·', div: '÷', infty: '∞', inf: '∞', le: '≤', leq: '≤', ge: '≥', geq: '≥', ne: '≠', neq: '≠', approx: '≈',
    sim: '∼', equiv: '≡', propto: '∝', partial: '∂', nabla: '∇', sum: '∑', int: '∫', sqrt: '√', rightarrow: '→', to: '→', leftarrow: '←', uparrow: '↑', downarrow: '↓', leftrightarrow: '↔',
    circ: '°', in: '∈', perp: '⊥', angle: '∠', prime: '′', hbar: 'ℏ', permil: '‰', minus: '−', micro: 'µ', ldots: '…', bullet: '•'
  };
  /** Rich text to runs [{t, s (size factor), dy (em, + = down), b, i}]. Markup: ^{…} ^c _{…} _c \name \bf{…} \it{…}
   *  (nesting allowed); \\, \^, \_, \{, \} for the characters themselves. */
  function rich(src) {
    const s = String(src === undefined || src === null ? '' : src), out = [];
    let i = 0;
    function block(state, until) {
      let buf = '';
      const flush = () => { if (buf) { out.push({ t: buf, s: state.s, dy: state.dy, b: state.b, i: state.i }); buf = ''; } };
      while (i < s.length) {
        const c = s[i];
        if (until && c === '}') { i++; break; }
        if (c === '\\') {
          const m = /^\\([A-Za-z]+|.)/.exec(s.slice(i));
          const name = m ? m[1] : '';
          if (/^(bf|it|rm)$/.test(name) && s[i + name.length + 1] === '{') {
            flush(); i += name.length + 2;
            block(Object.assign({}, state, name === 'bf' ? { b: true } : name === 'it' ? { i: true } : { b: false, i: false }), true);
            continue;
          }
          if (ESC[name] !== undefined) { buf += ESC[name]; i += name.length + 1; if (s[i] === ' ' && /^[A-Za-z]/.test(name)) i++; continue; }
          if (name.length === 1) { buf += name; i += 2; continue; }
          buf += c; i++; continue;
        }
        if ((c === '^' || c === '_') && i + 1 < s.length) {
          flush();
          const sub = { s: state.s * 0.7, dy: state.dy + (c === '^' ? -0.38 : 0.22) * state.s, b: state.b, i: state.i };
          i++;
          if (s[i] === '{') { i++; block(sub, true); }
          else { const save = i; i++; out.push({ t: s[save], s: sub.s, dy: sub.dy, b: sub.b, i: sub.i }); }
          continue;
        }
        buf += c; i++;
      }
      flush();
    }
    block({ s: 1, dy: 0, b: false, i: false }, false);
    return out;
  }
  /** Width of rich text in points. */
  function measure(src, size, fam, bold) {
    let w = 0;
    for (const r of rich(src)) for (const ch of r.t) w += charW(ch, fam, bold || r.b) * size * r.s / 1000;
    return w;
  }
  const plain = src => rich(src).map(r => r.t).join('');
  const isRich = src => /[\\^_]/.test(String(src || ''));

  // ---------------------------------------------------------------- colours
  const MAPS = {
    viridis: ['#440154', '#482878', '#3e4989', '#31688e', '#26828e', '#1f9e89', '#35b779', '#6ece58', '#b5de2b', '#fde725'],
    plasma: ['#0d0887', '#46039f', '#7201a8', '#9c179e', '#bd3786', '#d8576b', '#ed7953', '#fb9f3a', '#fdca26', '#f0f921'],
    inferno: ['#000004', '#1b0c41', '#4a0c6b', '#781c6d', '#a52c60', '#cf4446', '#ed6925', '#fb9b06', '#f7d13d', '#fcffa4'],
    magma: ['#000004', '#180f3d', '#440f76', '#721f81', '#9e2f7f', '#cd4071', '#f1605d', '#fd9668', '#feca8d', '#fcfdbf'],
    cividis: ['#00224e', '#123570', '#3b496c', '#575d6d', '#707173', '#8a8678', '#a59c74', '#c3b369', '#e1cc55', '#fee838'],
    turbo: ['#30123b', '#4145ab', '#4675ed', '#39a2fc', '#1bcfd4', '#24eca6', '#61fc6c', '#a4fc3b', '#d1e834', '#f3c63a', '#fe9b2d', '#f36315', '#d93806', '#b11901', '#7a0403'],
    coolwarm: ['#3b4cc0', '#6282ea', '#8db0fe', '#b8d0f9', '#dddcdc', '#f5c4ad', '#f49a7b', '#de604d', '#b40426'],
    rdbu: ['#2166ac', '#4393c3', '#92c5de', '#d1e5f0', '#f7f7f7', '#fddbc7', '#f4a582', '#d6604d', '#b2182b'],
    jet: ['#000080', '#0000ff', '#0080ff', '#00ffff', '#80ff80', '#ffff00', '#ff8000', '#ff0000', '#800000'],
    rainbow: ['#6a00a8', '#0000ff', '#00a0ff', '#00d080', '#80e000', '#ffd000', '#ff8000', '#ff0000'],
    gray: ['#000000', '#ffffff'], grayr: ['#ffffff', '#000000'], blues: ['#f7fbff', '#c6dbef', '#6baed6', '#2171b5', '#08306b'], reds: ['#fff5f0', '#fcbba1', '#fb6a4a', '#cb181d', '#67000d']
  };
  const MAP_NAMES = { viridis: 'Viridis', plasma: 'Plasma', inferno: 'Inferno', magma: 'Magma', cividis: 'Cividis', turbo: 'Turbo', coolwarm: 'Cool–warm (diverging)', rdbu: 'Blue–red (diverging)', jet: 'Jet', rainbow: 'Rainbow', gray: 'Grayscale', grayr: 'Grayscale (reversed)', blues: 'Blues', reds: 'Reds' };
  const mapCache = {};
  /** Colour map lookup table of 256 [r, g, b]. */
  function lut(name) {
    const key = name || 'viridis';
    if (mapCache[key]) return mapCache[key];
    const rev = /_r$/.test(key), stops = (MAPS[key.replace(/_r$/, '')] || MAPS.viridis).map(U.rgb);
    if (rev) stops.reverse();
    const t = [];
    for (let k = 0; k < 256; k++) {
      const f = k / 255 * (stops.length - 1), i = Math.min(stops.length - 2, Math.floor(f)), u = f - i;
      t.push(stops[i].map((v, j) => Math.round(v + (stops[i + 1][j] - v) * u)));
    }
    return (mapCache[key] = t);
  }
  /** The colour of v in [lo, hi] on a map ('#rrggbb'). */
  const mapColor = (name, v, lo, hi) => { const t = lut(name), f = hi > lo ? (v - lo) / (hi - lo) : 0.5; const c = t[Math.max(0, Math.min(255, Math.round(f * 255)))] || [0, 0, 0]; return '#' + c.map(x => x.toString(16).padStart(2, '0')).join(''); };
  const PALETTES = {
    default: ['#1f77b4', '#d62728', '#2ca02c', '#ff7f0e', '#9467bd', '#8c564b', '#e377c2', '#17becf', '#7f7f7f', '#bcbd22'],
    classic: ['#000000', '#ff0000', '#0000ff', '#008000', '#ff00ff', '#808000', '#000080', '#8000ff', '#800080', '#800000', '#008080', '#ff8000'],
    okabe: ['#000000', '#e69f00', '#56b4e9', '#009e73', '#f0e442', '#0072b2', '#d55e00', '#cc79a7'],
    bright: ['#4477aa', '#ee6677', '#228833', '#ccbb44', '#66ccee', '#aa3377', '#bbbbbb'],
    muted: ['#332288', '#88ccee', '#44aa99', '#117733', '#999933', '#ddcc77', '#cc6677', '#882255', '#aa4499'],
    gray: ['#000000', '#555555', '#888888', '#aaaaaa', '#333333', '#777777']
  };
  const PALETTE_NAMES = { default: 'BlueMolPlot (default)', classic: 'Classic (black, red, blue…)', okabe: 'Okabe–Ito (colour-blind safe)', bright: 'Tol bright (colour-blind safe)', muted: 'Tol muted (colour-blind safe)', gray: 'Grayscale' };

  // ---------------------------------------------------------------- symbols
  const SYMBOLS = ['circle', 'square', 'triangle', 'diamond', 'triangle-down', 'cross', 'plus', 'star', 'pentagon', 'hexagon', 'dot'];
  const SYMBOL_NAMES = { circle: 'Circle', square: 'Square', triangle: 'Triangle up', diamond: 'Diamond', 'triangle-down': 'Triangle down', cross: 'Cross (×)', plus: 'Plus (+)', star: 'Star', pentagon: 'Pentagon', hexagon: 'Hexagon', dot: 'Dot' };
  /** Outline of a symbol of size d (points, the diameter) centred at x, y: path commands. 'circle' and 'dot' are
   *  drawn as circles by the painters; cross and plus are open strokes. */
  function symbolPath(type, x, y, d) {
    const r = d / 2, P = (pts, close) => pts.map((p, k) => [k ? 'L' : 'M', x + p[0] * r, y + p[1] * r]).concat(close === false ? [] : [['Z']]);
    switch (type) {
      case 'square': return P([[-0.886, -0.886], [0.886, -0.886], [0.886, 0.886], [-0.886, 0.886]]);
      case 'diamond': return P([[0, -1.25], [1.25, 0], [0, 1.25], [-1.25, 0]]);
      case 'triangle': return P([[0, -1.2], [1.04, 0.6], [-1.04, 0.6]]);
      case 'triangle-down': return P([[0, 1.2], [1.04, -0.6], [-1.04, -0.6]]);
      case 'cross': return [['M', x - r, y - r], ['L', x + r, y + r], ['M', x + r, y - r], ['L', x - r, y + r]];
      case 'plus': return [['M', x - r * 1.15, y], ['L', x + r * 1.15, y], ['M', x, y - r * 1.15], ['L', x, y + r * 1.15]];
      case 'star': { const pts = []; for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + k * Math.PI / 5, q = k % 2 ? 0.5 : 1.25; pts.push([Math.cos(a) * q, Math.sin(a) * q]); } return P(pts); }
      case 'pentagon': { const pts = []; for (let k = 0; k < 5; k++) { const a = -Math.PI / 2 + k * 2 * Math.PI / 5; pts.push([Math.cos(a) * 1.1, Math.sin(a) * 1.1]); } return P(pts); }
      case 'hexagon': { const pts = []; for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3; pts.push([Math.cos(a) * 1.05, Math.sin(a) * 1.05]); } return P(pts); }
    }
    return null;
  }
  const DASH = { solid: null, dash: [5, 3], dot: [1, 2.5], dashdot: [5, 2.5, 1, 2.5], longdash: [9, 4], shortdash: [3, 2] };
  const dashFor = (name, lw) => { const d = DASH[name]; return d ? d.map(v => v * Math.max(0.6, lw || 1)) : null; };

  // ---------------------------------------------------------------- painters
  // style: { stroke, fill, width, dash: [..], opacity (stroke), fillOpacity, cap, join }
  // text style: { size, family: 'sans'|'serif'|'mono', color, anchor: 'start'|'middle'|'end', base: 'alphabetic'|'middle'|'top'|'bottom', rotate (deg, counter-clockwise), bold, italic }
  const FAM_CSS = { sans: 'Helvetica, Arial, "Liberation Sans", "Nimbus Sans", sans-serif', serif: '"Times New Roman", Times, "Liberation Serif", "Nimbus Roman", serif', mono: '"Courier New", Courier, "Liberation Mono", monospace' };
  /** Baseline shift (em) for vertical alignment of text. */
  const baseShift = base => (base === 'middle' ? 0.35 : base === 'top' ? 0.75 : base === 'bottom' ? -0.22 : 0);
  const anchorShift = (anchor, w) => (anchor === 'middle' ? -w / 2 : anchor === 'end' ? -w : 0);

  function canvasPainter(ctx, scale) {
    const k = scale || 1;
    const stroke = st => {
      if (!st.stroke || st.stroke === 'none' || !(st.width > 0)) return false;
      ctx.strokeStyle = st.stroke; ctx.lineWidth = st.width * k; ctx.globalAlpha = st.opacity === undefined ? 1 : st.opacity;
      ctx.setLineDash(st.dash ? st.dash.map(v => v * k) : []); ctx.lineCap = st.cap || 'butt'; ctx.lineJoin = st.join || 'round';
      return true;
    };
    const fill = st => { if (!st.fill || st.fill === 'none') return false; ctx.fillStyle = st.fill; ctx.globalAlpha = st.fillOpacity === undefined ? 1 : st.fillOpacity; return true; };
    const trace = cmds => {
      ctx.beginPath();
      for (const c of cmds) {
        if (c[0] === 'M') ctx.moveTo(c[1] * k, c[2] * k); else if (c[0] === 'L') ctx.lineTo(c[1] * k, c[2] * k);
        else if (c[0] === 'C') ctx.bezierCurveTo(c[1] * k, c[2] * k, c[3] * k, c[4] * k, c[5] * k, c[6] * k); else if (c[0] === 'Z') ctx.closePath();
      }
    };
    return {
      kind: 'canvas',
      rect(x, y, w, h, st) { ctx.beginPath(); ctx.rect(x * k, y * k, w * k, h * k); if (fill(st)) ctx.fill(); if (stroke(st)) ctx.stroke(); ctx.globalAlpha = 1; },
      line(x1, y1, x2, y2, st) { if (!stroke(st)) return; ctx.beginPath(); ctx.moveTo(x1 * k, y1 * k); ctx.lineTo(x2 * k, y2 * k); ctx.stroke(); ctx.globalAlpha = 1; },
      polyline(pts, st, closed) {
        if (pts.length < 4) return;
        ctx.beginPath(); ctx.moveTo(pts[0] * k, pts[1] * k);
        for (let i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i] * k, pts[i + 1] * k);
        if (closed) ctx.closePath();
        if (closed && fill(st)) ctx.fill();
        if (stroke(st)) ctx.stroke();
        ctx.globalAlpha = 1;
      },
      path(cmds, st) { trace(cmds); if (fill(st)) ctx.fill(); if (stroke(st)) ctx.stroke(); ctx.globalAlpha = 1; },
      circle(cx, cy, r, st) { ctx.beginPath(); ctx.arc(cx * k, cy * k, r * k, 0, Math.PI * 2); if (fill(st)) ctx.fill(); if (stroke(st)) ctx.stroke(); ctx.globalAlpha = 1; },
      text(x, y, src, st) {
        const size = st.size || 10, runs = rich(src), fam = st.family || 'sans';
        const w = measure(src, size, fam, st.bold), dx = anchorShift(st.anchor, w), dy = baseShift(st.base) * size;
        ctx.save(); ctx.translate(x * k, y * k); if (st.rotate) ctx.rotate(-st.rotate * Math.PI / 180);
        ctx.fillStyle = st.color || '#000'; ctx.globalAlpha = st.opacity === undefined ? 1 : st.opacity; ctx.textBaseline = 'alphabetic';
        let cx = dx;
        for (const r of runs) {
          const sz = size * r.s;
          ctx.font = (r.i || st.italic ? 'italic ' : '') + (r.b || st.bold ? 'bold ' : '') + (sz * k).toFixed(2) + 'px ' + FAM_CSS[fam];
          ctx.fillText(r.t, cx * k, (dy + r.dy * size) * k);
          let rw = 0; for (const ch of r.t) rw += charW(ch, fam, st.bold || r.b) * sz / 1000;
          cx += rw;
        }
        ctx.restore();
      },
      clip(x, y, w, h) { ctx.save(); ctx.beginPath(); ctx.rect(x * k, y * k, w * k, h * k); ctx.clip(); },
      unclip() { ctx.restore(); },
      image(x, y, w, h, img, smooth) {
        const c = typeof document !== 'undefined' ? document.createElement('canvas') : null;
        if (!c) return;
        c.width = img.width; c.height = img.height;
        c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(img.data.buffer ? img.data : Uint8Array.from(img.data)), img.width, img.height), 0, 0);
        ctx.imageSmoothingEnabled = !!smooth;
        ctx.drawImage(c, x * k, y * k, w * k, h * k);
        ctx.imageSmoothingEnabled = true;
      }
    };
  }

  function svgPainter(width, height) {
    const out = [], defs = [];
    let clipN = 0;
    const n = v => (Math.round(v * 100) / 100).toString();
    const st2 = (st, isFill) => {
      let s = '';
      s += ' fill="' + (isFill && st.fill && st.fill !== 'none' ? st.fill : 'none') + '"';
      if (isFill && st.fill && st.fill !== 'none' && st.fillOpacity !== undefined && st.fillOpacity < 1) s += ' fill-opacity="' + n(st.fillOpacity) + '"';
      if (st.stroke && st.stroke !== 'none' && st.width > 0) {
        s += ' stroke="' + st.stroke + '" stroke-width="' + n(st.width) + '"';
        if (st.dash) s += ' stroke-dasharray="' + st.dash.map(n).join(' ') + '"';
        if (st.opacity !== undefined && st.opacity < 1) s += ' stroke-opacity="' + n(st.opacity) + '"';
        if (st.cap && st.cap !== 'butt') s += ' stroke-linecap="' + st.cap + '"';
        s += ' stroke-linejoin="' + (st.join || 'round') + '"';
      }
      return s;
    };
    const d = cmds => cmds.map(c => c[0] + (c.length > 1 ? c.slice(1).map(n).join(' ') : '')).join('');
    const xmlEsc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    return {
      kind: 'svg',
      rect(x, y, w, h, st) { out.push(`<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}"${st2(st, true)}/>`); },
      line(x1, y1, x2, y2, st) { if (st.stroke && st.stroke !== 'none' && st.width > 0) out.push(`<line x1="${n(x1)}" y1="${n(y1)}" x2="${n(x2)}" y2="${n(y2)}"${st2(st, false)}/>`); },
      polyline(pts, st, closed) {
        if (pts.length < 4) return;
        let s = '';
        for (let i = 0; i < pts.length; i += 2) s += n(pts[i]) + ',' + n(pts[i + 1]) + ' ';
        out.push(`<${closed ? 'polygon' : 'polyline'} points="${s.trim()}"${st2(st, !!closed)}/>`);
      },
      path(cmds, st) { out.push(`<path d="${d(cmds)}"${st2(st, true)}/>`); },
      circle(cx, cy, r, st) { out.push(`<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r)}"${st2(st, true)}/>`); },
      text(x, y, src, st) {
        const size = st.size || 10, runs = rich(src), fam = st.family || 'sans';
        const anchor = st.anchor === 'middle' ? 'middle' : st.anchor === 'end' ? 'end' : 'start';
        const dy = baseShift(st.base) * size;
        const rot = st.rotate ? ` transform="rotate(${n(-st.rotate)} ${n(x)} ${n(y)})"` : '';
        let spans = '', cur = 0;
        for (const r of runs) {
          const shift = r.dy * size - cur;
          cur = r.dy * size;
          spans += `<tspan${shift ? ` dy="${n(shift)}"` : ''}${r.s !== 1 ? ` font-size="${n(size * r.s)}"` : ''}${r.b && !st.bold ? ' font-weight="bold"' : ''}${r.i && !st.italic ? ' font-style="italic"' : ''}>${xmlEsc(r.t)}</tspan>`;
        }
        out.push(`<text x="${n(x)}" y="${n(y + dy)}" font-family='${FAM_CSS[fam]}' font-size="${n(size)}"${st.bold ? ' font-weight="bold"' : ''}${st.italic ? ' font-style="italic"' : ''} fill="${st.color || '#000'}" text-anchor="${anchor}"${rot} xml:space="preserve">${spans}</text>`);
      },
      clip(x, y, w, h) { const id = 'c' + (++clipN); defs.push(`<clipPath id="${id}"><rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}"/></clipPath>`); out.push(`<g clip-path="url(#${id})">`); },
      unclip() { out.push('</g>'); },
      image(x, y, w, h, img, smooth) {
        const png = BP.imagex.png({ width: img.width, height: img.height, data: img.data }, {});
        let b = '';
        for (let i = 0; i < png.length; i += 0x8000) b += String.fromCharCode.apply(null, png.subarray(i, i + 0x8000));
        const b64 = typeof btoa === 'function' ? btoa(b) : Buffer.from(b, 'binary').toString('base64');
        out.push(`<image x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" preserveAspectRatio="none"${smooth ? '' : ' style="image-rendering:pixelated"'} href="data:image/png;base64,${b64}"/>`);
      },
      done(title) {
        return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${n(width)}pt" height="${n(height)}pt" viewBox="0 0 ${n(width)} ${n(height)}">\n` +
          (title ? `<title>${xmlEsc(title)}</title>\n` : '') + `<desc>Made with BlueMolPlot ${xmlEsc(BP.version || '')}</desc>\n` + (defs.length ? '<defs>' + defs.join('') + '</defs>\n' : '') + out.join('\n') + '\n</svg>\n';
      }
    };
  }

  // PDF and EPS share the path and text code: y is flipped (origin bottom left)
  const WINANSI_EXTRA = { '€': 128, '…': 133, '‰': 137, '–': 150, '—': 151, '•': 149, '−': 150 };
  /** Text to font chunks for the standard fonts: [{font: 'main'|'sym', s (char codes), t (the original text)}]. */
  function encodeStd(text) {
    const chunks = [];
    const push = (font, code, ch) => { const last = chunks[chunks.length - 1]; if (last && last.font === font) { last.s += String.fromCharCode(code); last.t += ch; } else chunks.push({ font, s: String.fromCharCode(code), t: ch }); };
    for (const ch of text) {
      const c = ch.codePointAt(0);
      if (SYM[ch]) push('sym', SYM[ch][0], ch);
      else if (c >= 32 && c <= 126) push('main', c, ch);
      else if (c >= 160 && c <= 255) push('main', c, ch);
      else if (WINANSI_EXTRA[ch]) push('main', WINANSI_EXTRA[ch], ch);
      else push('main', 63, '?');   // '?' for characters the standard fonts lack
    }
    return chunks;
  }
  const strLit = s => '(' + s.replace(/[\\()]/g, '\\$&').replace(/[\x80-\xff]/g, c => '\\' + c.charCodeAt(0).toString(8).padStart(3, '0')) + ')';
  const FONT_NAMES = { sans: ['Helvetica', 'Helvetica-Bold', 'Helvetica-Oblique', 'Helvetica-BoldOblique'], serif: ['Times-Roman', 'Times-Bold', 'Times-Italic', 'Times-BoldItalic'], mono: ['Courier', 'Courier-Bold', 'Courier-Oblique', 'Courier-BoldOblique'] };

  function vectorPainter(width, height, mode) {
    const pdf = mode === 'pdf', ops = [];
    const n = v => { const r = Math.round(v * 1000) / 1000; return Object.is(r, -0) ? '0' : String(r); };
    const Y = y => height - y;
    const fonts = new Map(), gstates = new Map(), images = [];
    const fontRef = name => { if (!fonts.has(name)) fonts.set(name, 'F' + (fonts.size + 1)); return fonts.get(name); };
    const gsRef = (ca, CA) => { const k = n(ca) + '/' + n(CA); if (!gstates.has(k)) gstates.set(k, { name: 'G' + (gstates.size + 1), ca, CA }); return gstates.get(k).name; };
    const rgbOp = (c, upper) => { const v = U.rgb(c) || [0, 0, 0]; return v.map(x => n(x / 255)).join(' ') + (pdf ? (upper ? ' RG' : ' rg') : ' setrgbcolor'); };
    const hasStroke = st => st.stroke && st.stroke !== 'none' && st.width > 0;
    const hasFill = st => st.fill && st.fill !== 'none';
    function strokeParams(st) {
      const cap = st.cap === 'round' ? 1 : st.cap === 'square' ? 2 : 0, join = st.join === 'miter' ? 0 : st.join === 'bevel' ? 2 : 1, dash = '[' + (st.dash ? st.dash.map(n).join(' ') : '') + '] 0';
      if (pdf) ops.push(n(st.width) + ' w', dash + ' d', cap + ' J', join + ' j');
      else ops.push(n(st.width) + ' setlinewidth', dash + ' setdash', cap + ' setlinecap', join + ' setlinejoin');
    }
    function trace(cmds) {
      for (const c of cmds) {
        if (c[0] === 'M') ops.push(n(c[1]) + ' ' + n(Y(c[2])) + (pdf ? ' m' : ' moveto'));
        else if (c[0] === 'L') ops.push(n(c[1]) + ' ' + n(Y(c[2])) + (pdf ? ' l' : ' lineto'));
        else if (c[0] === 'C') ops.push([c[1], Y(c[2]), c[3], Y(c[4]), c[5], Y(c[6])].map(n).join(' ') + (pdf ? ' c' : ' curveto'));
        else if (c[0] === 'Z') ops.push(pdf ? 'h' : 'closepath');
      }
    }
    /** Fill and/or stroke a path; opacity through an ExtGState in PDF (EPS has no transparency). */
    function draw(cmds, st, closedFill) {
      const f = closedFill && hasFill(st), s = hasStroke(st);
      if (!f && !s) return;
      if (pdf) {
        const fa = f ? (st.fillOpacity === undefined ? 1 : st.fillOpacity) : 1, sa = s ? (st.opacity === undefined ? 1 : st.opacity) : 1;
        ops.push('q');
        if (fa < 1 || sa < 1) ops.push('/' + gsRef(fa, sa) + ' gs');
        if (f) ops.push(rgbOp(st.fill, false));
        if (s) { ops.push(rgbOp(st.stroke, true)); strokeParams(st); }
        trace(cmds);
        ops.push(f && s ? 'B' : f ? 'f' : 'S', 'Q');
      } else {
        ops.push('newpath'); trace(cmds);
        if (f) ops.push('gsave', rgbOp(st.fill), 'fill', 'grestore');
        if (s) { strokeParams(st); ops.push(rgbOp(st.stroke), 'stroke'); } else ops.push('newpath');
      }
    }
    const circ = (cx, cy, r) => { const k = 0.5523 * r; return [['M', cx + r, cy], ['C', cx + r, cy + k, cx + k, cy + r, cx, cy + r], ['C', cx - k, cy + r, cx - r, cy + k, cx - r, cy], ['C', cx - r, cy - k, cx - k, cy - r, cx, cy - r], ['C', cx + k, cy - r, cx + r, cy - k, cx + r, cy], ['Z']]; };
    return {
      kind: mode,
      rect(x, y, w, h, st) { draw([['M', x, y], ['L', x + w, y], ['L', x + w, y + h], ['L', x, y + h], ['Z']], st, true); },
      line(x1, y1, x2, y2, st) { draw([['M', x1, y1], ['L', x2, y2]], st, false); },
      polyline(pts, st, closed) {
        if (pts.length < 4) return;
        const cmds = [['M', pts[0], pts[1]]];
        for (let i = 2; i < pts.length; i += 2) cmds.push(['L', pts[i], pts[i + 1]]);
        if (closed) cmds.push(['Z']);
        draw(cmds, st, !!closed);
      },
      path(cmds, st) { draw(cmds, st, true); },
      circle(cx, cy, r, st) { draw(circ(cx, cy, r), st, true); },
      text(x, y, src, st) {
        const size = st.size || 10, fam = st.family === 'serif' ? 'serif' : st.family === 'mono' ? 'mono' : 'sans', runs = rich(src);
        const w = measure(src, size, fam, st.bold), dx = anchorShift(st.anchor, w), dy = baseShift(st.base) * size;
        const a = (st.rotate || 0) * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a);
        const color = (U.rgb(st.color || '#000') || [0, 0, 0]).map(v => n(v / 255)).join(' ');
        ops.push(pdf ? 'q' : 'gsave', color + (pdf ? ' rg' : ' setrgbcolor'));
        if (pdf) ops.push('BT');
        let cx = dx;
        for (const r of runs) {
          const sz = size * r.s, bold = st.bold || r.b, ital = st.italic || r.i;
          for (const ch of encodeStd(r.t)) {
            const fname = ch.font === 'sym' ? 'Symbol' : FONT_NAMES[fam][(bold ? 1 : 0) + (ital ? 2 : 0)];
            const oy = dy + r.dy * size, px = x + cx * ca + oy * sa, py = y - cx * sa + oy * ca;
            if (pdf) ops.push('/' + fontRef(fname) + ' ' + n(sz) + ' Tf', [ca, sa, -sa, ca, px, Y(py)].map(n).join(' ') + ' Tm', strLit(ch.s) + ' Tj');
            else ops.push('/' + fname + (ch.font === 'sym' ? '' : '-Latin1') + ' findfont ' + n(sz) + ' scalefont setfont', n(px) + ' ' + n(Y(py)) + ' moveto', 'gsave ' + n(st.rotate || 0) + ' rotate ' + strLit(ch.s) + ' show grestore');
            let cw = 0;
            for (const c of ch.t) cw += charW(c, fam, bold);
            cx += cw * sz / 1000;
          }
        }
        if (pdf) ops.push('ET');
        ops.push(pdf ? 'Q' : 'grestore');
      },
      clip(x, y, w, h) {
        if (pdf) ops.push('q', [x, Y(y + h), w, h].map(n).join(' ') + ' re W n');
        else ops.push('gsave', 'newpath ' + n(x) + ' ' + n(Y(y + h)) + ' moveto ' + n(w) + ' 0 rlineto 0 ' + n(h) + ' rlineto ' + n(-w) + ' 0 rlineto closepath clip newpath');
      },
      unclip() { ops.push(pdf ? 'Q' : 'grestore'); },
      image(x, y, w, h, img) {
        const rgbBytes = new Uint8Array(img.width * img.height * 3);
        for (let i = 0, j = 0; i < img.data.length; i += 4) { rgbBytes[j++] = img.data[i]; rgbBytes[j++] = img.data[i + 1]; rgbBytes[j++] = img.data[i + 2]; }
        if (pdf) {
          const name = 'Im' + (images.length + 1);
          images.push({ name, w: img.width, h: img.height, data: BP.imagex.zlib(rgbBytes, 6) });
          ops.push('q', [w, 0, 0, h, x, Y(y + h)].map(n).join(' ') + ' cm', '/' + name + ' Do', 'Q');
        } else {
          let hex = '';
          for (let i = 0; i < rgbBytes.length; i++) { hex += rgbBytes[i].toString(16).padStart(2, '0'); if (i % 40 === 39) hex += '\n'; }
          ops.push('gsave', n(x) + ' ' + n(Y(y + h)) + ' translate ' + n(w) + ' ' + n(h) + ' scale', `${img.width} ${img.height} 8 [${img.width} 0 0 -${img.height} 0 ${img.height}]`, '{<' + hex + '>} false 3 colorimage', 'grestore');
        }
      },
      done(title) {
        const body = ops.join('\n'), safeTitle = String(title || 'BlueMolPlot figure').replace(/[^\x20-\x7e]/g, '?');
        const enc = new TextEncoder();
        if (!pdf) {
          const reenc = [...new Set([...body.matchAll(/\/([A-Za-z-]+)-Latin1 findfont/g)].map(m => m[1]))].map(f => `/${f} findfont dup length dict begin {1 index /FID ne {def} {pop pop} ifelse} forall /Encoding ISOLatin1Encoding def currentdict end /${f}-Latin1 exch definefont pop`).join('\n');
          return `%!PS-Adobe-3.0 EPSF-3.0\n%%BoundingBox: 0 0 ${Math.ceil(width)} ${Math.ceil(height)}\n%%HiResBoundingBox: 0 0 ${n(width)} ${n(height)}\n%%Title: ${safeTitle}\n%%Creator: BlueMolPlot ${BP.version || ''}\n%%LanguageLevel: 2\n%%EndComments\n${reenc}\n${body}\nshowpage\n%%EOF\n`;
        }
        // content bytes: the operators are ASCII; string literals hold single-byte codes (escaped octal above 127)
        const contentBytes = Uint8Array.from(body, c => c.charCodeAt(0) & 255);
        const objs = [];
        const add = o => { objs.push(o); return objs.length; };
        const catalog = add(null), pages = add(null), page = add(null);
        const contentId = add({ stream: BP.imagex.zlib(contentBytes, 6), dict: '/Filter /FlateDecode' });
        const fontIds = {};
        for (const [fname, ref] of fonts) fontIds[ref] = add(`<< /Type /Font /Subtype /Type1 /BaseFont /${fname}${fname === 'Symbol' ? '' : ' /Encoding /WinAnsiEncoding'} >>`);
        const gsIds = {};
        for (const g of gstates.values()) gsIds[g.name] = add(`<< /Type /ExtGState /ca ${n(g.ca)} /CA ${n(g.CA)} >>`);
        const imgIds = {};
        for (const im of images) imgIds[im.name] = add({ stream: im.data, dict: `/Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode` });
        const dict = (o, ids) => Object.keys(ids).map(k => '/' + k + ' ' + ids[k] + ' 0 R').join(' ');
        const res = `<< /Font << ${dict(0, fontIds)} >> /ExtGState << ${dict(0, gsIds)} >> /XObject << ${dict(0, imgIds)} >> /ProcSet [/PDF /Text /ImageC] >>`;
        objs[catalog - 1] = `<< /Type /Catalog /Pages ${pages} 0 R >>`;
        objs[pages - 1] = `<< /Type /Pages /Kids [${page} 0 R] /Count 1 >>`;
        objs[page - 1] = `<< /Type /Page /Parent ${pages} 0 R /MediaBox [0 0 ${n(width)} ${n(height)}] /Resources ${res} /Contents ${contentId} 0 R >>`;
        const info = add(`<< /Producer (BlueMolPlot ${BP.version || ''}) /Title ${strLit(safeTitle)} >>`);
        const parts = [Uint8Array.from([37, 80, 68, 70, 45, 49, 46, 52, 10, 37, 226, 227, 207, 211, 10])];   // %PDF-1.4 and a binary comment
        let offset = parts[0].length;
        const xref = [];
        objs.forEach((o, i) => {
          xref.push(offset);
          let chunk;
          if (o && typeof o === 'object') {
            const head = enc.encode(`${i + 1} 0 obj\n<< ${o.dict} /Length ${o.stream.length} >>\nstream\n`), tail = enc.encode('\nendstream\nendobj\n');
            chunk = new Uint8Array(head.length + o.stream.length + tail.length); chunk.set(head); chunk.set(o.stream, head.length); chunk.set(tail, head.length + o.stream.length);
          } else chunk = enc.encode(`${i + 1} 0 obj\n${o}\nendobj\n`);
          parts.push(chunk); offset += chunk.length;
        });
        let xr = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
        for (const x of xref) xr += String(x).padStart(10, '0') + ' 00000 n \n';
        xr += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${offset}\n%%EOF\n`;
        parts.push(enc.encode(xr));
        let len = 0;
        for (const q of parts) len += q.length;
        const out = new Uint8Array(len);
        let o2 = 0;
        for (const q of parts) { out.set(q, o2); o2 += q.length; }
        return out;
      }
    };
  }
  const pdfPainter = (w, h) => vectorPainter(w, h, 'pdf');
  const epsPainter = (w, h) => vectorPainter(w, h, 'eps');

  BP.draw = { rich, measure, plain, isRich, charW, lut, mapColor, MAPS, MAP_NAMES, PALETTES, PALETTE_NAMES, SYMBOLS, SYMBOL_NAMES, symbolPath, DASH, dashFor,
    canvasPainter, svgPainter, pdfPainter, epsPainter, FAM_CSS, ESC };
})(typeof window !== 'undefined' ? (window.BP = window.BP || {}) : (globalThis.BP = globalThis.BP || {}));
