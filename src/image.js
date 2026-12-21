/* BlueMolPlot — images (BP.image): reading PNG, TIFF (8, 16 and 32-bit, uncompressed, LZW, Deflate, PackBits; strips or
 * tiles) and BMP into grey values and RGBA; operations on matrices (smoothing, median, edges, threshold with Otsu's
 * level, inversion, histogram equalization, background subtraction by a morphological opening, rotation, flips,
 * cropping, resizing, line profiles, particle counting); and the arithmetic of the digitizer (axes calibrated from four
 * clicked points, rotation and skew allowed; curves traced by colour). Pure functions, no DOM. */
(function (BP) {
  'use strict';
  const fin = v => typeof v === 'number' && isFinite(v);

  // ---------------------------------------------------------------- reading images
  const isPng = b => b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47;
  const isTiff = b => b.length > 8 && ((b[0] === 0x49 && b[1] === 0x49 && b[2] === 42 && b[3] === 0) || (b[0] === 0x4D && b[1] === 0x4D && b[2] === 0 && b[3] === 42));
  const isBmp = b => b.length > 54 && b[0] === 0x42 && b[1] === 0x4D;
  const isJpeg = b => b.length > 3 && b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF;
  const isGif = b => b.length > 6 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46;
  const isWebp = b => b.length > 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45;
  /** Whether the bytes are an image, and whether only the browser can decode it (JPEG, GIF, WebP). */
  function kind(b) { return isPng(b) ? 'png' : isTiff(b) ? 'tiff' : isBmp(b) ? 'bmp' : isJpeg(b) ? 'jpeg' : isGif(b) ? 'gif' : isWebp(b) ? 'webp' : null; }
  const needsBrowser = b => ['jpeg', 'gif', 'webp'].includes(kind(b));

  /** An image as { w, h, gray (Float64Array, in the file's own range: 0–255, 0–65535, or floats; top row first),
   *  rgba (Uint8ClampedArray, 8-bit, for display and the digitizer), bits, channels, maxValue }. */
  function decode(bytes) {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), k = kind(b);
    if (k === 'png') return decodePng(b);
    if (k === 'tiff') return decodeTiff(b);
    if (k === 'bmp') return decodeBmp(b);
    if (k) throw new Error('This ' + k.toUpperCase() + ' image is decoded by the browser, not here.');
    throw new Error('Not an image BlueMolPlot can read.');
  }
  /** Grey values and RGBA from interleaved samples (channels 1–4, any depth), alpha left out of the grey value. */
  function fromSamples(w, h, ch, samples, maxV, bits) {
    const n = w * h, gray = new Float64Array(n), rgba = new Uint8ClampedArray(n * 4), sc = 255 / (maxV || 255);
    const color = ch >= 3;
    for (let i = 0; i < n; i++) {
      const o = i * ch;
      if (color) {
        const r = samples[o], g = samples[o + 1], bl = samples[o + 2];
        gray[i] = 0.299 * r + 0.587 * g + 0.114 * bl;
        rgba[4 * i] = r * sc; rgba[4 * i + 1] = g * sc; rgba[4 * i + 2] = bl * sc; rgba[4 * i + 3] = ch === 4 ? samples[o + 3] * sc : 255;
      } else {
        const v = samples[o];
        gray[i] = v;
        rgba[4 * i] = rgba[4 * i + 1] = rgba[4 * i + 2] = v * sc; rgba[4 * i + 3] = ch === 2 ? samples[o + 1] * sc : 255;
      }
    }
    return { w, h, gray, rgba, bits, channels: ch, maxValue: maxV };
  }

  function decodePng(b) {
    const dv = new DataView(b.buffer, b.byteOffset, b.length);
    let p = 8, w = 0, h = 0, depth = 8, ct = 0, interlace = 0, pal = null, trns = null;
    const idat = [];
    while (p + 8 <= b.length) {
      const len = dv.getUint32(p), type = String.fromCharCode(b[p + 4], b[p + 5], b[p + 6], b[p + 7]), d = b.subarray(p + 8, p + 8 + len);
      if (type === 'IHDR') { w = dv.getUint32(p + 8); h = dv.getUint32(p + 12); depth = d[8]; ct = d[9]; interlace = d[12]; }
      else if (type === 'PLTE') pal = d;
      else if (type === 'tRNS') trns = d;
      else if (type === 'IDAT') idat.push(d);
      else if (type === 'IEND') break;
      p += 12 + len;
    }
    if (!w || !h) throw new Error('The PNG has no image header.');
    const all = new Uint8Array(idat.reduce((s, x) => s + x.length, 0));
    let o = 0;
    for (const x of idat) { all.set(x, o); o += x.length; }
    const raw = BP.zip.unzlib(all);
    const chOf = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[ct];
    if (!chOf) throw new Error('Unknown PNG colour type ' + ct + '.');
    const bpp = Math.max(1, (chOf * depth) >> 3), out = new Float64Array(w * h * (ct === 3 ? 3 : chOf)), maxV = ct === 3 ? 255 : (1 << depth) - 1;
    const outCh = ct === 3 ? (trns ? 4 : 3) : chOf, buf = ct === 3 && trns ? new Float64Array(w * h * 4) : out;
    let rp = 0;
    // Adam7 passes (or the whole image)
    const passes = interlace ? [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]] : [[0, 0, 1, 1]];
    for (const [x0, y0, dx, dy] of passes) {
      const pw = Math.ceil((w - x0) / dx), ph = Math.ceil((h - y0) / dy);
      if (pw <= 0 || ph <= 0) continue;
      const stride = Math.ceil(pw * chOf * depth / 8);
      let prev = new Uint8Array(stride);
      for (let y = 0; y < ph; y++) {
        const ft = raw[rp++], line = raw.slice(rp, rp + stride);
        rp += stride;
        for (let i = 0; i < stride; i++) {
          const a = i >= bpp ? line[i - bpp] : 0, up = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
          if (ft === 1) line[i] = (line[i] + a) & 255;
          else if (ft === 2) line[i] = (line[i] + up) & 255;
          else if (ft === 3) line[i] = (line[i] + ((a + up) >> 1)) & 255;
          else if (ft === 4) { const pp = a + up - c, pa = Math.abs(pp - a), pb = Math.abs(pp - up), pc = Math.abs(pp - c); line[i] = (line[i] + (pa <= pb && pa <= pc ? a : pb <= pc ? up : c)) & 255; }
        }
        prev = line;
        for (let x = 0; x < pw; x++) {
          const X = x0 + x * dx, Y = y0 + y * dy, pix = Y * w + X;
          for (let s = 0; s < chOf; s++) {
            const bit = (x * chOf + s) * depth;
            let v;
            if (depth === 8) v = line[bit >> 3];
            else if (depth === 16) v = (line[bit >> 3] << 8) | line[(bit >> 3) + 1];
            else v = (line[bit >> 3] >> (8 - depth - (bit & 7))) & ((1 << depth) - 1);
            if (ct === 3) { const q = v * 3; buf[pix * outCh] = pal[q]; buf[pix * outCh + 1] = pal[q + 1]; buf[pix * outCh + 2] = pal[q + 2]; if (trns) buf[pix * outCh + 3] = v < trns.length ? trns[v] : 255; }
            else buf[pix * chOf + s] = v;
          }
        }
      }
    }
    return fromSamples(w, h, outCh, buf, maxV, depth);
  }

  function decodeTiff(b) {
    const le = b[0] === 0x49, dv = new DataView(b.buffer, b.byteOffset, b.length);
    const u16 = o => dv.getUint16(o, le), u32 = o => dv.getUint32(o, le);
    const ifd = u32(4), n = u16(ifd), tags = {};
    const SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8, 16: 8 };
    for (let i = 0; i < n; i++) {
      const e = ifd + 2 + i * 12, tag = u16(e), type = u16(e + 2), count = u32(e + 4), sz = (SIZE[type] || 1) * count, at = sz <= 4 ? e + 8 : u32(e + 8);
      const vals = [];
      for (let k = 0; k < Math.min(count, 1 << 20); k++) {
        const q = at + k * (SIZE[type] || 1);
        vals.push(type === 3 ? u16(q) : type === 4 || type === 16 ? u32(q) : type === 1 || type === 7 || type === 2 ? b[q] : type === 5 ? u32(q) / u32(q + 4) : type === 11 ? dv.getFloat32(q, le) : type === 12 ? dv.getFloat64(q, le) : u32(q));
      }
      tags[tag] = vals;
    }
    const T = (k, d) => (tags[k] ? tags[k][0] : d);
    const w = T(256), h = T(257), spp = T(277, 1), bits = (tags[258] || [1])[0], comp = T(259, 1), photo = T(262, 1), pred = T(317, 1), fmt = T(339, 1), planar = T(284, 1);
    if (!w || !h) throw new Error('The TIFF has no image size.');
    if (planar !== 1 && spp > 1) throw new Error('TIFF images with separate colour planes cannot be read yet.');
    if (![1, 8, 16, 32, 64].includes(bits)) throw new Error('TIFF images with ' + bits + ' bits per sample cannot be read.');
    const tiled = !!tags[322];
    const tw = tiled ? T(322) : w, th = tiled ? T(323) : T(278, h);
    const offs = tiled ? tags[324] : tags[273], counts = tiled ? tags[325] : tags[279];
    if (!offs) throw new Error('The TIFF has no image data.');
    const bpp = bits * spp / 8, rowBytes = Math.ceil(tw * spp * bits / 8);
    const samples = new Float64Array(w * h * spp);
    const across = tiled ? Math.ceil(w / tw) : 1;
    offs.forEach((off, k) => {
      let d = b.subarray(off, off + (counts ? counts[k] : b.length - off));
      if (comp === 5) d = lzw(d, rowBytes * th);
      else if (comp === 8 || comp === 32946) d = BP.zip.unzlib(d);
      else if (comp === 32773) d = packBits(d, rowBytes * th);
      else if (comp !== 1) throw new Error('TIFF compression ' + comp + ' cannot be read (uncompressed, LZW, Deflate and PackBits can).');
      const bx = tiled ? (k % across) * tw : 0, by = tiled ? Math.floor(k / across) * th : k * th, ddv = new DataView(d.buffer, d.byteOffset, d.length);
      for (let y = 0; y < th && by + y < h; y++) {
        const row = new Float64Array(tw * spp);
        for (let x = 0; x < tw * spp; x++) {
          const o = y * rowBytes + x * bits / 8;
          let v;
          if (o + bits / 8 > d.length) v = 0;
          else if (bits === 8) v = fmt === 2 ? ddv.getInt8(o) : d[o];
          else if (bits === 16) v = fmt === 2 ? ddv.getInt16(o, le) : ddv.getUint16(o, le);
          else if (bits === 32) v = fmt === 3 ? ddv.getFloat32(o, le) : fmt === 2 ? ddv.getInt32(o, le) : ddv.getUint32(o, le);
          else if (bits === 64) v = ddv.getFloat64(o, le);
          else v = (d[y * rowBytes + (x >> 3)] >> (7 - (x & 7))) & 1;
          row[x] = v;
        }
        if (pred === 2) { const m = bits === 8 ? 256 : bits === 16 ? 65536 : 0; for (let x = spp; x < tw * spp; x++) { row[x] += row[x - spp]; if (m) row[x] %= m; } }
        for (let x = 0; x < tw && bx + x < w; x++) for (let s = 0; s < spp; s++) samples[((by + y) * w + bx + x) * spp + s] = row[x * spp + s];
      }
      void bpp;
    });
    let maxV = bits === 1 ? 1 : bits <= 16 && fmt !== 3 ? Math.pow(2, bits) - 1 : 0;
    if (!maxV) { maxV = 0; for (const v of samples) if (fin(v) && v > maxV) maxV = v; maxV = maxV || 1; }
    if (photo === 0) for (let i = 0; i < samples.length; i++) samples[i] = maxV - samples[i];   // white is zero
    if (photo === 3 && tags[320]) {   // a palette: 16-bit RGB tables
      const cm = tags[320], N = cm.length / 3, rgb = new Float64Array(w * h * 3);
      for (let i = 0; i < w * h; i++) { const v = samples[i]; rgb[3 * i] = cm[v] / 257; rgb[3 * i + 1] = cm[N + v] / 257; rgb[3 * i + 2] = cm[2 * N + v] / 257; }
      return fromSamples(w, h, 3, rgb, 255, 8);
    }
    return fromSamples(w, h, Math.min(spp, 4), spp > 4 ? samples.filter((_, i) => i % spp < 4) : samples, maxV, bits);
  }
  /** TIFF's LZW (MSB first, codes from 9 bits, one code early change), with the table as prefix codes. */
  function lzw(src, size) {
    const out = new Uint8Array(size || src.length * 4), prefix = new Int32Array(4096), suffix = new Uint8Array(4096), len = new Int32Array(4096), first = new Uint8Array(4096);
    for (let i = 0; i < 256; i++) { prefix[i] = -1; suffix[i] = i; len[i] = 1; first[i] = i; }
    let next = 258, width = 9, op = 0, bitPos = 0, prev = -1;
    const nbits = src.length * 8;
    const read = () => { let v = 0; for (let k = 0; k < width; k++) { v = (v << 1) | ((src[bitPos >> 3] >> (7 - (bitPos & 7))) & 1); bitPos++; } return v; };
    const emit = code => { const L = len[code]; let c = code; for (let k = L - 1; k >= 0; k--) { if (op + k < out.length) out[op + k] = suffix[c]; c = prefix[c]; } op += L; };
    const add = (pre, ch) => { if (next < 4096) { prefix[next] = pre; suffix[next] = ch; len[next] = len[pre] + 1; first[next] = first[pre]; next++; } };
    while (bitPos + width <= nbits && op < out.length) {
      const code = read();
      if (code === 257) break;
      if (code === 256) { next = 258; width = 9; prev = -1; continue; }
      if (prev < 0) { if (code > 255) break; emit(code); prev = code; continue; }
      if (code < next) { emit(code); add(prev, first[code]); }
      else if (code === next) { add(prev, first[prev]); emit(code); }
      else break;
      prev = code;
      if (next + 1 >= (1 << width) && width < 12) width++;
    }
    return out;
  }
  function packBits(src, size) {
    const out = new Uint8Array(size);
    let i = 0, o = 0;
    while (i < src.length && o < size) {
      const n = (src[i] << 24) >> 24;
      i++;
      if (n >= 0) { for (let k = 0; k <= n && o < size; k++) out[o++] = src[i++]; }
      else if (n !== -128) { const v = src[i++]; for (let k = 0; k < 1 - n && o < size; k++) out[o++] = v; }
    }
    return out;
  }
  function decodeBmp(b) {
    const dv = new DataView(b.buffer, b.byteOffset, b.length);
    const off = dv.getUint32(10, true), w = dv.getInt32(18, true), hh = dv.getInt32(22, true), bits = dv.getUint16(28, true), comp = dv.getUint32(30, true);
    if (comp !== 0 && comp !== 3) throw new Error('Compressed BMP images cannot be read.');
    const h = Math.abs(hh), stride = Math.ceil(w * bits / 32) * 4, palOff = 14 + dv.getUint32(14, true), ch = bits === 32 ? 4 : 3, out = new Float64Array(w * h * ch);
    for (let y = 0; y < h; y++) {
      const row = off + (hh > 0 ? h - 1 - y : y) * stride;
      for (let x = 0; x < w; x++) {
        const o = (y * w + x) * ch;
        if (bits === 24 || bits === 32) { const p = row + x * (bits / 8); out[o] = b[p + 2]; out[o + 1] = b[p + 1]; out[o + 2] = b[p]; if (ch === 4) out[o + 3] = bits === 32 && comp === 0 ? 255 : b[p + 3]; }
        else if (bits === 8 || bits === 4 || bits === 1) { const bit = x * bits, v = (b[row + (bit >> 3)] >> (8 - bits - (bit & 7))) & ((1 << bits) - 1), q = palOff + 4 * v; out[o] = b[q + 2]; out[o + 1] = b[q + 1]; out[o + 2] = b[q]; }
        else throw new Error('BMP images with ' + bits + ' bits per pixel cannot be read.');
      }
    }
    return fromSamples(w, h, ch, out, 255, 8);
  }
  /** A matrix (as BP.data.newMatrix wants it) from a decoded image: rows from the bottom, so that it shows upright with
   *  y up; x and y in pixels unless a pixel size is given. channel: 'gray' (default), 'r', 'g' or 'b'. */
  function toMatrix(img, opts) {
    opts = opts || {};
    const { w, h } = img, z = new Array(w * h), ch = opts.channel || 'gray', ps = opts.pixelSize || 1;
    for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
      const i = r * w + c, j = h - 1 - r;
      z[j * w + c] = ch === 'gray' ? img.gray[i] : img.rgba[4 * i + { r: 0, g: 1, b: 2 }[ch]];
    }
    return { nx: w, ny: h, x0: 0, x1: (w - 1) * ps, y0: 0, y1: (h - 1) * ps, z, zName: ch === 'gray' ? 'Intensity' : { r: 'Red', g: 'Green', b: 'Blue' }[ch], xName: 'X', yName: 'Y' };
  }

  // ---------------------------------------------------------------- operations on a matrix (z, nx, ny)
  const at = (z, nx, ny, i, j) => z[Math.min(ny - 1, Math.max(0, j)) * nx + Math.min(nx - 1, Math.max(0, i))];
  /** Gaussian smoothing (separable, edges repeated). */
  function gaussian(z, nx, ny, sigma) {
    if (!(sigma > 0)) return z.slice();
    const r = Math.max(1, Math.ceil(3 * sigma)), k = [];
    let s = 0;
    for (let d = -r; d <= r; d++) { const v = Math.exp(-d * d / (2 * sigma * sigma)); k.push(v); s += v; }
    for (let i = 0; i < k.length; i++) k[i] /= s;
    const tmp = new Array(nx * ny), out = new Array(nx * ny);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { let a = 0, wsum = 0; for (let d = -r; d <= r; d++) { const v = at(z, nx, ny, i + d, j); if (fin(v)) { a += k[d + r] * v; wsum += k[d + r]; } } tmp[j * nx + i] = wsum ? a / wsum : NaN; }
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { let a = 0, wsum = 0; for (let d = -r; d <= r; d++) { const v = at(tmp, nx, ny, i, j + d); if (fin(v)) { a += k[d + r] * v; wsum += k[d + r]; } } out[j * nx + i] = wsum ? a / wsum : NaN; }
    return out;
  }
  /** Median of a (2r + 1)² window (missing values left out). */
  function median(z, nx, ny, r) {
    r = Math.max(1, Math.round(r));
    const out = new Array(nx * ny), win = [];
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      win.length = 0;
      for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) { const v = at(z, nx, ny, i + di, j + dj); if (fin(v)) win.push(v); }
      win.sort((a, b) => a - b);
      out[j * nx + i] = win.length ? (win.length % 2 ? win[win.length >> 1] : (win[win.length / 2 - 1] + win[win.length / 2]) / 2) : NaN;
    }
    return out;
  }
  /** Edges: the magnitude of the Sobel gradient. */
  function sobel(z, nx, ny) {
    const out = new Array(nx * ny);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const v = (di, dj) => at(z, nx, ny, i + di, j + dj);
      const gx = v(1, -1) + 2 * v(1, 0) + v(1, 1) - v(-1, -1) - 2 * v(-1, 0) - v(-1, 1), gy = v(-1, 1) + 2 * v(0, 1) + v(1, 1) - v(-1, -1) - 2 * v(0, -1) - v(1, -1);
      out[j * nx + i] = Math.hypot(gx, gy);
    }
    return out;
  }
  function extent(z) { let lo = Infinity, hi = -Infinity; for (const v of z) if (fin(v)) { if (v < lo) lo = v; if (v > hi) hi = v; } return [lo, hi]; }
  /** Otsu's threshold of the values (256 bins between the extremes). */
  function otsu(z) {
    const [lo, hi] = extent(z);
    if (!(hi > lo)) return lo;
    const bins = 256, hist = new Array(bins).fill(0);
    let n = 0;
    for (const v of z) if (fin(v)) { hist[Math.min(bins - 1, Math.floor((v - lo) / (hi - lo) * bins))]++; n++; }
    let sum = 0;
    for (let i = 0; i < bins; i++) sum += i * hist[i];
    let sB = 0, wB = 0, best = 0, bestVar = -1;
    for (let t = 0; t < bins; t++) {
      wB += hist[t]; if (!wB) continue;
      const wF = n - wB; if (!wF) break;
      sB += t * hist[t];
      const mB = sB / wB, mF = (sum - sB) / wF, v = wB * wF * (mB - mF) * (mB - mF);
      if (v > bestVar) { bestVar = v; best = t; }
    }
    return lo + (best + 1) / bins * (hi - lo);
  }
  /** 1 where the value is above the level (or below, with below = true), 0 elsewhere; missing stays missing. */
  function threshold(z, level, below) { return z.map(v => (fin(v) ? ((below ? v < level : v > level) ? 1 : 0) : NaN)); }
  function invert(z) { const [lo, hi] = extent(z); return z.map(v => (fin(v) ? lo + hi - v : v)); }
  /** Histogram equalization: each value replaced by its rank, scaled to the original range. */
  function equalize(z) {
    const [lo, hi] = extent(z), idx = [];
    z.forEach((v, i) => { if (fin(v)) idx.push(i); });
    idx.sort((a, b) => z[a] - z[b]);
    const out = z.slice(), n = idx.length;
    for (let k = 0; k < n;) { let e = k; while (e + 1 < n && z[idx[e + 1]] === z[idx[k]]) e++; const v = lo + (hi - lo) * ((k + e) / 2 + 0.5) / n; for (let q = k; q <= e; q++) out[idx[q]] = v; k = e + 1; }
    return out;
  }
  /** Minimum or maximum over a (2r + 1)² square (separable). */
  function minMax(z, nx, ny, r, max) {
    const f = max ? Math.max : Math.min, tmp = new Array(nx * ny), out = new Array(nx * ny), init = max ? -Infinity : Infinity;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { let a = init; for (let d = -r; d <= r; d++) { const v = at(z, nx, ny, i + d, j); if (fin(v)) a = f(a, v); } tmp[j * nx + i] = a; }
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { let a = init; for (let d = -r; d <= r; d++) { const v = at(tmp, nx, ny, i, j + d); if (fin(v)) a = f(a, v); } out[j * nx + i] = isFinite(a) ? a : NaN; }
    return out;
  }
  /** The background under features smaller than r pixels (a morphological opening: minimum, then maximum), and the
   *  data with it subtracted. Answers { background, corrected }; dark = true for dark features on a light background. */
  function background(z, nx, ny, r, dark) {
    r = Math.max(1, Math.round(r));
    const bg = dark ? minMax(minMax(z, nx, ny, r, true), nx, ny, r, false) : minMax(minMax(z, nx, ny, r, false), nx, ny, r, true);
    return { background: bg, corrected: z.map((v, i) => (fin(v) && fin(bg[i]) ? (dark ? bg[i] - v : v - bg[i]) : NaN)) };
  }
  /** Rotations by quarter turns (counter-clockwise) and flips of a matrix { nx, ny, z, x0, x1, y0, y1 }. */
  function rotate(m, quarter) {
    const q = ((quarter % 4) + 4) % 4, { nx, ny, z } = m;
    if (!q) return Object.assign({}, m, { z: z.slice() });
    const nnx = q % 2 ? ny : nx, nny = q % 2 ? nx : ny, out = new Array(nx * ny);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      let a, bb;
      if (q === 1) { a = ny - 1 - j; bb = i; } else if (q === 2) { a = nx - 1 - i; bb = ny - 1 - j; } else { a = j; bb = nx - 1 - i; }
      out[bb * nnx + a] = z[j * nx + i];
    }
    return Object.assign({}, m, q % 2 ? { nx: nnx, ny: nny, x0: m.y0, x1: m.y1, y0: m.x0, y1: m.x1, xName: m.yName, yName: m.xName } : {}, { z: out });
  }
  function flip(m, horizontal) {
    const { nx, ny, z } = m, out = new Array(nx * ny);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) out[j * nx + i] = horizontal ? z[j * nx + (nx - 1 - i)] : z[(ny - 1 - j) * nx + i];
    return Object.assign({}, m, { z: out });
  }
  const mxOf = (m, i) => (m.nx > 1 ? m.x0 + (m.x1 - m.x0) * i / (m.nx - 1) : m.x0), myOf = (m, j) => (m.ny > 1 ? m.y0 + (m.y1 - m.y0) * j / (m.ny - 1) : m.y0);
  /** The part of a matrix between two x and two y values. */
  function crop(m, xa, xb, ya, yb) {
    const is = [], js = [];
    for (let i = 0; i < m.nx; i++) { const x = mxOf(m, i); if (x >= Math.min(xa, xb) && x <= Math.max(xa, xb)) is.push(i); }
    for (let j = 0; j < m.ny; j++) { const y = myOf(m, j); if (y >= Math.min(ya, yb) && y <= Math.max(ya, yb)) js.push(j); }
    if (!is.length || !js.length) throw new Error('The range holds no cell of the matrix.');
    const z = [];
    for (const j of js) for (const i of is) z.push(m.z[j * m.nx + i]);
    return Object.assign({}, m, { nx: is.length, ny: js.length, x0: mxOf(m, is[0]), x1: mxOf(m, is[is.length - 1]), y0: myOf(m, js[0]), y1: myOf(m, js[js.length - 1]), z });
  }
  /** The value at (x, y) by bilinear interpolation (NaN outside). */
  function sample(m, x, y) {
    const fi = m.nx > 1 ? (x - m.x0) / (m.x1 - m.x0) * (m.nx - 1) : 0, fj = m.ny > 1 ? (y - m.y0) / (m.y1 - m.y0) * (m.ny - 1) : 0;
    if (!(fi >= -1e-9 && fi <= m.nx - 1 + 1e-9 && fj >= -1e-9 && fj <= m.ny - 1 + 1e-9)) return NaN;
    const i0 = Math.min(m.nx - 2, Math.max(0, Math.floor(fi))), j0 = Math.min(m.ny - 2, Math.max(0, Math.floor(fj))), tx = m.nx > 1 ? fi - i0 : 0, ty = m.ny > 1 ? fj - j0 : 0;
    const g = (i, j) => m.z[Math.min(m.ny - 1, j) * m.nx + Math.min(m.nx - 1, i)];
    if (m.nx < 2 || m.ny < 2) return g(Math.round(fi), Math.round(fj));
    return (1 - tx) * (1 - ty) * g(i0, j0) + tx * (1 - ty) * g(i0 + 1, j0) + (1 - tx) * ty * g(i0, j0 + 1) + tx * ty * g(i0 + 1, j0 + 1);
  }
  /** A matrix resampled to nx × ny cells over the same range (bilinear). */
  function resize(m, nx, ny) {
    nx = Math.max(1, Math.round(nx)); ny = Math.max(1, Math.round(ny));
    const t = Object.assign({}, m, { nx, ny, z: new Array(nx * ny) });
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) t.z[j * nx + i] = sample(m, mxOf(t, i), myOf(t, j));
    return t;
  }
  /** Values along the segment (xa, ya) → (xb, yb): { d (distance from the start), x, y, z }. */
  function profile(m, xa, ya, xb, yb, n) {
    n = Math.max(2, Math.round(n || 200));
    const out = { d: [], x: [], y: [], z: [] }, L = Math.hypot(xb - xa, yb - ya);
    for (let k = 0; k < n; k++) { const t = k / (n - 1), x = xa + t * (xb - xa), y = ya + t * (yb - ya); out.d.push(t * L); out.x.push(x); out.y.push(y); out.z.push(sample(m, x, y)); }
    return out;
  }
  /** Particles: the connected regions (8-neighbours) of the cells above the level (or below). Answers [{ area (cells),
   *  areaUnits, x, y (centroid), mean, max, i0, i1, j0, j1 }] sorted by area, without regions under minArea cells. */
  function particles(m, level, opts) {
    opts = opts || {};
    const { nx, ny, z } = m, lab = new Int32Array(nx * ny), on = i => fin(z[i]) && (opts.below ? z[i] < level : z[i] > level);
    const dx = nx > 1 ? Math.abs(m.x1 - m.x0) / (nx - 1) : 1, dy = ny > 1 ? Math.abs(m.y1 - m.y0) / (ny - 1) : 1, out = [];
    let next = 0;
    const stack = [];
    for (let s = 0; s < nx * ny; s++) {
      if (lab[s] || !on(s)) continue;
      next++; lab[s] = next; stack.push(s);
      const r = { area: 0, sx: 0, sy: 0, sum: 0, max: -Infinity, i0: nx, i1: -1, j0: ny, j1: -1 };
      while (stack.length) {
        const c = stack.pop(), i = c % nx, j = (c - i) / nx;
        r.area++; r.sx += mxOf(m, i); r.sy += myOf(m, j); r.sum += z[c]; r.max = Math.max(r.max, z[c]);
        r.i0 = Math.min(r.i0, i); r.i1 = Math.max(r.i1, i); r.j0 = Math.min(r.j0, j); r.j1 = Math.max(r.j1, j);
        for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
          const a = i + di, bb = j + dj;
          if (a < 0 || bb < 0 || a >= nx || bb >= ny) continue;
          const q = bb * nx + a;
          if (!lab[q] && on(q)) { lab[q] = next; stack.push(q); }
        }
      }
      if (r.area >= (opts.minArea || 1)) out.push({ area: r.area, areaUnits: r.area * dx * dy, x: r.sx / r.area, y: r.sy / r.area, mean: r.sum / r.area, max: r.max, i0: r.i0, i1: r.i1, j0: r.j0, j1: r.j1 });
    }
    out.sort((a, b) => b.area - a.area);
    return out;
  }

  // ---------------------------------------------------------------- digitizer
  function solve3(A, b) {
    const M = A.map((r, i) => r.concat([b[i]]));
    for (let c = 0; c < 3; c++) {
      let p = c;
      for (let r = c + 1; r < 3; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
      if (Math.abs(M[p][c]) < 1e-12) return null;
      [M[p], M[c]] = [M[c], M[p]];
      for (let r = 0; r < 3; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let k = c; k < 4; k++) M[r][k] -= f * M[c][k]; }
    }
    return [M[0][3] / M[0][0], M[1][3] / M[1][1], M[2][3] / M[2][2]];
  }
  /** Axes from four clicked points: x1, x2 on the x axis and y1, y2 on the y axis, each { u, v (pixels), value };
   *  xlog / ylog for logarithmic axes. The x value is constant along the y axis and the y value along the x axis, so a
   *  rotated or skewed scan reads right. Answers { toData(u, v) → [x, y], toPixel(x, y) → [u, v] }. */
  function calibrate(c) {
    const tx = v => (c.xlog ? Math.log10(v) : v), ty = v => (c.ylog ? Math.log10(v) : v);
    for (const k of ['x1', 'x2', 'y1', 'y2']) if (!c[k] || !fin(c[k].u) || !fin(c[k].v) || !fin(c[k].value)) throw new Error('Click the point ' + k.toUpperCase() + ' and give its value.');
    if ((c.xlog && (c.x1.value <= 0 || c.x2.value <= 0)) || (c.ylog && (c.y1.value <= 0 || c.y2.value <= 0))) throw new Error('A logarithmic axis needs values above zero.');
    if (c.x1.value === c.x2.value || c.y1.value === c.y2.value) throw new Error('The two points of an axis need different values.');
    const X = solve3([[c.x1.u, c.x1.v, 1], [c.x2.u, c.x2.v, 1], [c.y2.u - c.y1.u, c.y2.v - c.y1.v, 0]], [tx(c.x1.value), tx(c.x2.value), 0]);
    const Y = solve3([[c.y1.u, c.y1.v, 1], [c.y2.u, c.y2.v, 1], [c.x2.u - c.x1.u, c.x2.v - c.x1.v, 0]], [ty(c.y1.value), ty(c.y2.value), 0]);
    if (!X || !Y) throw new Error('The axis points are in a line: click two points on each axis, apart.');
    const det = X[0] * Y[1] - X[1] * Y[0];
    return {
      toData: (u, v) => { const a = X[0] * u + X[1] * v + X[2], b = Y[0] * u + Y[1] * v + Y[2]; return [c.xlog ? Math.pow(10, a) : a, c.ylog ? Math.pow(10, b) : b]; },
      toPixel: (x, y) => { const a = tx(x) - X[2], b = ty(y) - Y[2]; return [(a * Y[1] - X[1] * b) / det, (X[0] * b - Y[0] * a) / det]; }
    };
  }
  /** Points of a curve of one colour: in each pixel column (every `step` pixels) of the box, the middle of the longest run
   *  of pixels within `tol` of the colour [r, g, b]. Answers [[u, v]] in pixels, left to right. */
  function trace(rgba, w, h, color, opts) {
    opts = opts || {};
    const tol = opts.tol === undefined ? 60 : opts.tol, step = Math.max(1, Math.round(opts.step || 2));
    const [u0, v0, u1, v1] = opts.box || [0, 0, w - 1, h - 1], out = [];
    const near = i => { const dr = rgba[4 * i] - color[0], dg = rgba[4 * i + 1] - color[1], db = rgba[4 * i + 2] - color[2]; return rgba[4 * i + 3] > 30 && dr * dr + dg * dg + db * db <= tol * tol; };
    for (let u = Math.max(0, Math.ceil(Math.min(u0, u1))); u <= Math.min(w - 1, Math.floor(Math.max(u0, u1))); u += step) {
      let best = null, start = -1;
      for (let v = Math.max(0, Math.floor(Math.min(v0, v1))); v <= Math.min(h - 1, Math.ceil(Math.max(v0, v1))) + 1; v++) {
        const hit = v <= Math.min(h - 1, Math.ceil(Math.max(v0, v1))) && near(v * w + u);
        if (hit && start < 0) start = v;
        if (!hit && start >= 0) { const len = v - start; if (!best || len > best.len) best = { len, mid: (start + v - 1) / 2 }; start = -1; }
      }
      if (best) out.push([u, best.mid]);
    }
    return out;
  }

  // ---------------------------------------------------------------- importing (File › Open)
  /** A PNG data URI of RGBA pixels (the colours of an imported picture, kept with its matrix). */
  function pictureOf(img) {
    if (!BP.imagex) return null;
    const bytes = BP.imagex.png({ width: img.w, height: img.h, data: img.rgba });
    let s = '';
    for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 32768));
    return 'data:image/png;base64,' + (typeof btoa === 'function' ? btoa(s) : Buffer.from(s, 'binary').toString('base64'));
  }
  /** The pixels of a picture kept as a PNG data URI (decoded once per string). */
  const pictureMemo = new Map();
  function pictureRGBA(uri) {
    if (pictureMemo.has(uri)) return pictureMemo.get(uri);
    const b64 = uri.slice(uri.indexOf(',') + 1), bin = typeof atob === 'function' ? atob(b64) : Buffer.from(b64, 'base64').toString('binary'), u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    const img = decodePng(u8);
    if (pictureMemo.size > 4) pictureMemo.delete(pictureMemo.keys().next().value);
    pictureMemo.set(uri, img);
    return img;
  }
  if (BP.io && BP.io.register) {
    BP.io.register({ id: 'image', name: 'Image (PNG, TIFF, BMP, JPEG, GIF, WebP) as a matrix', extensions: ['png', 'tif', 'tiff', 'bmp', 'jpg', 'jpeg', 'gif', 'webp'], binary: true,
      sniff: (head, name, bytes) => (kind(bytes) ? 1 : 0),
      parse: (input, opts) => {
        const b = input.bytes, k = kind(b);
        let img;
        if (opts && opts.pixels) img = fromSamples(opts.pixels.w, opts.pixels.h, 4, opts.pixels.rgba, 255, 8);
        else if (needsBrowser(b)) throw new Error('This ' + k.toUpperCase() + ' image is opened by the app (File › Open), not by the importer on its own.');
        else img = decode(b);
        const base = String(input.name || 'Image').replace(/\.[^.]+$/, '');
        const m = Object.assign(toMatrix(img), { name: base, comments: input.name + ': ' + img.w + ' × ' + img.h + ' pixels, ' + img.bits + '-bit' + (img.channels >= 3 ? ' colour (the matrix holds the intensity, 0.299 R + 0.587 G + 0.114 B; the colours are kept for the heat map)' : ' grey') });
        if (img.channels >= 3) m.picture = pictureOf(img);
        return { sheets: [], matrices: [m], warnings: [], title: input.name, info: img.w + ' × ' + img.h + ' pixels' };
      } });
  }

  BP.image = { kind, needsBrowser, decode, pictureOf, pictureRGBA, decodePng, decodeTiff, decodeBmp, fromSamples, toMatrix, gaussian, median, sobel, otsu, threshold, invert, equalize, minMax, background,
    rotate, flip, crop, sample, resize, profile, particles, calibrate, trace, extent };
})(typeof window !== 'undefined' ? (window.BP = window.BP || {}) : (globalThis.BP = globalThis.BP || {}));
