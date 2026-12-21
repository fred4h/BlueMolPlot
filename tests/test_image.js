/* BlueMolPlot tests: reading images (PNG, TIFF, BMP), operations on matrices, and the digitizer's arithmetic (src/image.js).
 * The images are small synthetic files whose pixels follow a formula (tools/make_image_fixtures.py). */
'use strict';
const { load, check, near, throws, done, fixture } = require('./harness');
const BP = load('util', 'imagex', 'zip', 'image');
const I = BP.image, W = 37, H = 23;
const img = n => I.decode(fixture('images/' + n));
const every = (f) => { for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (!f(x, y, y * W + x)) return [x, y]; return true; };
const g8 = (x, y) => (x * 7 + y * 13) % 256, g16 = (x, y) => x * 1000 + y * 37;

// ---- reading
{
  const a = img('gray8.png');
  check('png: 8-bit grey', a.w === W && a.h === H && every((x, y, i) => a.gray[i] === g8(x, y) && a.rgba[4 * i] === g8(x, y)) === true, every((x, y, i) => a.gray[i] === g8(x, y)));
  const b = img('gray16.png');
  check('png: 16-bit grey keeps its values', b.bits === 16 && b.maxValue === 65535 && every((x, y, i) => b.gray[i] === g16(x, y)) === true, every((x, y, i) => b.gray[i] === g16(x, y)));
  const c = img('rgba.png');
  check('png: RGBA', every((x, y, i) => c.rgba[4 * i] === g8(x, y) && c.rgba[4 * i + 1] === 255 - g8(x, y) && c.rgba[4 * i + 2] === (x * 3) % 256 && c.rgba[4 * i + 3] === (y * 11) % 256) === true);
  check('png: grey value of colour is the luminance', near(c.gray[5], 0.299 * c.rgba[20] + 0.587 * c.rgba[21] + 0.114 * c.rgba[22], 1e-9));
  const d = img('palette.png');
  check('png: palette', every((x, y, i) => Math.abs(d.rgba[4 * i] - g8(x, y)) <= 1) === true, every((x, y, i) => Math.abs(d.rgba[4 * i] - g8(x, y)) <= 1));
  const e = img('gray16_lzw.tif');
  check('tiff: 16-bit LZW', e.bits === 16 && every((x, y, i) => e.gray[i] === g16(x, y)) === true, every((x, y, i) => e.gray[i] === g16(x, y)));
  const f = img('rgb_deflate.tif');
  check('tiff: RGB Deflate', every((x, y, i) => f.rgba[4 * i] === g8(x, y) && f.rgba[4 * i + 1] === 255 - g8(x, y) && f.rgba[4 * i + 2] === (x * 3) % 256) === true);
  const g = img('float32.tif');
  check('tiff: 32-bit floats', g.bits === 32 && every((x, y, i) => g.gray[i] === x * 0.5 - y * 0.25) === true, every((x, y, i) => g.gray[i] === x * 0.5 - y * 0.25));
  const p = img('gray8_packbits.tif');
  check('tiff: PackBits', every((x, y, i) => p.gray[i] === g8(x, y)) === true);
  const bm = img('rgb.bmp');
  check('bmp: 24-bit', every((x, y, i) => bm.rgba[4 * i] === g8(x, y) && bm.rgba[4 * i + 2] === (x * 3) % 256) === true);
  check('kind: JPEG, GIF and WebP are left to the browser', I.needsBrowser(Uint8Array.from([0xFF, 0xD8, 0xFF, 0xE0, 0, 0])) && !I.needsBrowser(fixture('images/gray8.png')));
  throws('decode: not an image', () => I.decode(Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])), /Not an image/);
  const m = I.toMatrix(b);
  check('matrix: upright (first row at the top of the image), pixel coordinates', m.nx === W && m.ny === H && m.z[(H - 1) * W + 3] === g16(3, 0) && m.z[3] === g16(3, H - 1) && m.x1 === W - 1, [m.z[(H - 1) * W + 3], m.z[3]]);
}
// ---- operations
{
  const nx = 9, ny = 7, z = Array.from({ length: nx * ny }, (_, k) => k % nx + 10 * Math.floor(k / nx));
  const gs = I.gaussian(z, nx, ny, 1);
  check('gaussian: a plane stays a plane inside', near(gs[3 * nx + 4], z[3 * nx + 4], 1e-9), gs[3 * nx + 4]);
  const spike = new Array(25).fill(1); spike[12] = 100;
  check('median: removes a spike', I.median(spike, 5, 5, 1)[12] === 1);
  const so = I.sobel(z, nx, ny);
  check('sobel: gradient of a plane', near(so[3 * nx + 4], Math.hypot(8, 80), 1e-9), so[3 * nx + 4]);
  const two = Array.from({ length: 200 }, (_, i) => (i < 100 ? 10 + (i % 5) : 50 + (i % 7)));
  const lv = I.otsu(two);
  check("otsu: separates the two groups", I.threshold(two, lv).every((b, i) => b === (i < 100 ? 0 : 1)), lv);
  check('threshold and invert', I.threshold([1, 5, NaN, 9], 4).join() === '0,1,NaN,1' && I.invert([1, 5, 9]).join() === '9,5,1');
  check('equalize: ranks over the range', I.equalize([0, 10, 1, 100]).map(v => +v.toFixed(3)).join() === '12.5,62.5,37.5,87.5', I.equalize([0, 10, 1, 100]));
  const bgz = Array.from({ length: 30 * 30 }, (_, k) => { const i = k % 30, j = Math.floor(k / 30); return 0.1 * i + (Math.hypot(i - 15, j - 15) < 2.5 ? 5 : 0); });
  const bg = I.background(bgz, 30, 30, 4);
  check('background: a slope removed, the spot kept', Math.abs(bg.corrected[15 * 30 + 15] - 5) < 0.5 && Math.abs(bg.corrected[3 * 30 + 3]) < 1e-9, [bg.corrected[15 * 30 + 15], bg.corrected[93]]);
  const M = { nx: 3, ny: 2, x0: 0, x1: 2, y0: 0, y1: 1, z: [1, 2, 3, 4, 5, 6], xName: 'X', yName: 'Y' };
  const r1 = I.rotate(M, 1);
  check('rotate: a quarter turn', r1.nx === 2 && r1.ny === 3 && r1.z.join() === '4,1,5,2,6,3', r1.z);
  check('rotate: four quarters is the same', I.rotate(I.rotate(I.rotate(r1, 1), 1), 1).z.join() === M.z.join());
  check('flip', I.flip(M, true).z.join() === '3,2,1,6,5,4' && I.flip(M, false).z.join() === '4,5,6,1,2,3');
  const cr = I.crop({ nx, ny, x0: 0, x1: 8, y0: 0, y1: 6, z }, 2, 5, 1, 3);
  check('crop', cr.nx === 4 && cr.ny === 3 && cr.x0 === 2 && cr.z[0] === z[nx + 2], cr);
  const pl = { nx, ny, x0: 0, x1: 8, y0: 0, y1: 6, z };
  check('sample: bilinear', near(I.sample(pl, 2.5, 1.5), 2.5 + 15, 1e-12) && isNaN(I.sample(pl, -1, 0)));
  const rs = I.resize(pl, 17, 13);
  check('resize: a plane stays a plane', rs.nx === 17 && near(rs.z[6 * 17 + 8], I.sample(pl, 4, 3), 1e-12));
  const pr = I.profile(pl, 0, 0, 8, 6, 11);
  check('profile: along a segment', pr.d.length === 11 && near(pr.d[10], 10, 1e-12) && near(pr.z[5], I.sample(pl, 4, 3), 1e-12));
  const blobs = { nx: 20, ny: 20, x0: 0, x1: 19, y0: 0, y1: 19, z: Array.from({ length: 400 }, (_, k) => { const i = k % 20, j = Math.floor(k / 20); return (Math.hypot(i - 5, j - 5) <= 2) || (Math.hypot(i - 14, j - 12) <= 3) || (i === 18 && j === 2) ? 1 : 0; }) };
  const pa = I.particles(blobs, 0.5, { minArea: 2 });
  check('particles: two blobs above the size limit, with their centroids', pa.length === 2 && near(pa[0].x, 14, 1e-12) && near(pa[0].y, 12, 1e-12) && pa[1].area === 13, pa);
}
// ---- digitizer
{
  // a graph scanned with a 3° rotation: pixels from data by a known affine map
  const th = 3 * Math.PI / 180, toPx = (x, y) => [60 + 40 * x * Math.cos(th) - 30 * y * Math.sin(th), 400 - (40 * x * Math.sin(th) + 30 * y * Math.cos(th))];
  const pt = (x, y, value) => { const [u, v] = toPx(x, y); return { u, v, value }; };
  const cal = I.calibrate({ x1: pt(0, 0, 0), x2: pt(10, 0, 10), y1: pt(0, 0, 0), y2: pt(0, 10, 10) });
  const [u, v] = toPx(3.7, 6.2), back = cal.toData(u, v);
  check('calibrate: rotated axes', near(back[0], 3.7, 1e-9) && near(back[1], 6.2, 1e-9), back);
  const fw = cal.toPixel(3.7, 6.2);
  check('calibrate: and back to pixels', near(fw[0], u, 1e-9) && near(fw[1], v, 1e-9));
  const lg = I.calibrate({ x1: { u: 0, v: 100, value: 1 }, x2: { u: 200, v: 100, value: 1000 }, y1: { u: 0, v: 100, value: 0 }, y2: { u: 0, v: 0, value: 50 }, xlog: true });
  check('calibrate: a logarithmic axis', near(lg.toData(100, 50)[0], Math.sqrt(1000), 1e-9) && near(lg.toData(100, 50)[1], 25, 1e-9));
  throws('calibrate: points in a line', () => I.calibrate({ x1: { u: 0, v: 0, value: 0 }, x2: { u: 0, v: 0, value: 1 }, y1: { u: 0, v: 0, value: 0 }, y2: { u: 0, v: 10, value: 1 } }), /in a line|different/);
  // a red sine on white, two pixels thick
  const w = 120, h = 80, rgba = new Uint8ClampedArray(w * h * 4).fill(255);
  for (let x = 0; x < w; x++) { const yc = Math.round(40 - 25 * Math.sin(x / 15)); for (const yy of [yc, yc + 1]) { const i = (yy * w + x) * 4; rgba[i] = 220; rgba[i + 1] = 20; rgba[i + 2] = 30; } }
  for (let x = 0; x < w; x++) { const i = (70 * w + x) * 4; rgba[i] = rgba[i + 1] = rgba[i + 2] = 0; }   // a black axis, not traced
  const tr = I.trace(rgba, w, h, [220, 20, 30], { step: 4 });
  check('trace: one point per column step, on the curve', tr.length === 30 && tr.every(([x, y]) => Math.abs(y - (Math.round(40 - 25 * Math.sin(x / 15)) + 0.5)) <= 0.51), tr.slice(0, 4));
}
done('image');
