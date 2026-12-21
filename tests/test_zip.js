/* BlueMolPlot tests: DEFLATE, gzip, zlib and ZIP (src/zip.js) — round trips, and damaged or cut-short data, which must
 * give an error rather than wrong bytes. Every stream here is written by the test itself. */
'use strict';
const { load, check, throws, done } = require('./harness');
const BP = load('util', 'imagex', 'zip');
const Z = BP.zip, X = BP.imagex;
const enc = s => new TextEncoder().encode(s), dec = b => new TextDecoder().decode(b);
const text = 'hello hello hello hello zip world '.repeat(40);

// ---------------------------------------------------------------- DEFLATE
check('deflate round trip', dec(Z.inflate(X.deflate(enc(text), 6))) === text);
/** A fixed-Huffman block (BTYPE 01) of literals 0-143, written bit by bit as RFC 1951 lays it out. */
function fixedBlock(bytes) {
  const out = [];
  let acc = 0, n = 0;
  const put = (v, bits) => { for (let i = 0; i < bits; i++) { acc |= ((v >> i) & 1) << n; if (++n === 8) { out.push(acc); acc = 0; n = 0; } } };   // fields: low bit first
  const code = (c, bits) => { for (let i = bits - 1; i >= 0; i--) put((c >> i) & 1, 1); };   // Huffman codes: high bit first
  put(1, 1); put(1, 2);
  for (const b of bytes) code(0x30 + b, 8);
  code(0, 7);   // end of block
  if (n) out.push(acc);
  return Uint8Array.from(out);
}
const fb = fixedBlock(enc('abcdefghijklmnopqrstuvwxy'));
check('a fixed-Huffman block', dec(Z.inflate(fb)) === 'abcdefghijklmnopqrstuvwxy');
for (const n of [10, 15, 20, fb.length - 1]) throws('a fixed-Huffman block cut at byte ' + n + ' of ' + fb.length, () => Z.inflate(fb.subarray(0, n)), /ends too early/);
const deflated = X.deflate(enc(text), 6);
let silent = 0;
for (let n = 1; n < deflated.length; n++) { try { Z.inflate(deflated.subarray(0, n)); silent++; } catch (e) { /* expected */ } }
check('a cut stream never decodes without an error', silent === 0, silent);
check('a stored block', dec(Z.inflate(Uint8Array.from([1, 5, 0, 0xfa, 0xff, 104, 101, 108, 108, 111]))) === 'hello');
throws('a stored block whose length check fails', () => Z.inflate(Uint8Array.from([1, 5, 0, 0, 0, 104, 101, 108, 108, 111])), /stored block length/);

// ---------------------------------------------------------------- gzip and zlib
const gz = () => Z.gzip(enc(text));
check('gzip round trip', dec(Z.gunzip(gz())) === text);
throws('gzip: a damaged checksum', () => { const g = gz(); g[g.length - 8] ^= 1; Z.gunzip(g); }, /checksum does not match/);
throws('gzip: a wrong size', () => { const g = gz(); g[g.length - 1] ^= 1; Z.gunzip(g); }, /checksum does not match/);
throws('gzip: no trailer (the file is cut short)', () => { const g = gz(); Z.gunzip(g.subarray(0, g.length - 8)); }, /ends too early/);
throws('gzip: a damaged data byte', () => { const g = gz(); g[14] ^= 0x40; Z.gunzip(g); }, /./);
throws('gzip: reserved header bits', () => { const g = gz(); g[3] = 0xe0; Z.gunzip(g); }, /reserved header bits/);
throws('gzip: another compression method', () => { const g = gz(); g[2] = 7; Z.gunzip(g); }, /compression method/);
throws('not gzip', () => Z.gunzip(enc('plain text')), /Not a gzip file/);
{
  // a header checksum (FHCRC): the low 16 bits of the CRC-32 of the header
  const g = gz(), h = g.subarray(0, 10).slice(), c = X.crc32(Uint8Array.from([...h.subarray(0, 3), h[3] | 2, ...h.subarray(4)])) & 0xffff;
  const withCrc = Uint8Array.from([...g.subarray(0, 3), g[3] | 2, ...g.subarray(4, 10), c & 255, c >> 8, ...g.subarray(10)]);
  check('gzip: a header with its checksum', dec(Z.gunzip(withCrc)) === text);
  withCrc[10] ^= 1;
  throws('gzip: a header whose checksum fails', () => Z.gunzip(withCrc), /header checksum/);
}
{
  const a = Z.gzip(enc('one ')), b = Z.gzip(enc('two')), both = new Uint8Array(a.length + b.length + 16);
  both.set(a); both.set(b, a.length);   // and 16 zero bytes after the last member, which gzip ignores
  check('gzip: two members (cat a.gz b.gz) and trailing zeros', dec(Z.gunzip(both)) === 'one two');
  const g = gz();
  g.set([255, 255, 255, 255], g.length - 4);
  throws('gzip: a size of 4 GB in a damaged trailer is a checksum error, not an allocation', () => Z.gunzip(g), /checksum does not match/);
}
check('gzip: empty data', Z.gunzip(Z.gzip(new Uint8Array(0))).length === 0);
const zl = () => X.zlib(enc(text), 6);
check('zlib round trip', dec(Z.unzlib(zl())) === text);
throws('zlib: a damaged Adler-32', () => { const z = zl(); z[z.length - 1] ^= 1; Z.unzlib(z); }, /checksum does not match/);
throws('zlib: a damaged header', () => { const z = zl(); z[0] = 0; Z.unzlib(z); }, /Not zlib data/);
throws('zlib: no checksum', () => { const z = zl(); Z.unzlib(z.subarray(0, z.length - 4)); }, /end too early/);

// ---------------------------------------------------------------- ZIP
const zip = files => Z.writeZip(files);
{
  const z = zip([{ name: 'a.txt', data: 'abcdefgh', store: true }, { name: 'b.txt', data: text }, { name: 'dir/ü.txt', data: 'x' }]), r = Z.readZip(z);
  check('zip round trip', r.names.join() === 'a.txt,b.txt,dir/ü.txt' && r.text('a.txt') === 'abcdefgh' && r.text('b.txt') === text && r.text('dir/ü.txt') === 'x' && r.get('missing') === null);
}
throws('zip: a damaged stored byte', () => { const z = zip([{ name: 'a.txt', data: 'abcdefgh', store: true }]); z[35] ^= 1; Z.readZip(z).get('a.txt'); }, /does not match its checksum/);
throws('zip: a damaged compressed byte', () => { const z = zip([{ name: 'b.txt', data: text }]); z[50] ^= 0x10; Z.readZip(z).get('b.txt'); }, /./);
throws('zip: a stored size reaching into the central directory', () => {
  const z = zip([{ name: 'a.txt', data: 'abcdefgh', store: true }]), cd = z.length - 22 - (46 + 5);
  z[cd + 20] = 40; z[cd + 24] = 40;   // compressed and uncompressed sizes
  Z.readZip(z).get('a.txt');
}, /does not match its checksum/);
throws('zip: a file that runs past the end', () => { const z = zip([{ name: 'a.txt', data: 'abcdefgh', store: true }]), cd = z.length - 22 - (46 + 5); z[cd + 21] = 0x40; z[cd + 25] = 0x40; Z.readZip(z).get('a.txt'); }, /past the end/);
throws('zip: two different files of one name', () => Z.readZip(zip([{ name: 'a.txt', data: 'first', store: true }, { name: 'a.txt', data: 'second', store: true }])).get('a.txt'), /two different files called a\.txt/);
check('zip: two identical copies of one file', Z.readZip(zip([{ name: 'a.txt', data: 'same', store: true }, { name: 'a.txt', data: 'same', store: true }])).text('a.txt') === 'same');
{
  const z = zip([{ name: 'a.txt', data: 'abc', store: true }]), c = enc('note PK\x05\x06 inside a comment long enough to be searched'), out = new Uint8Array(z.length + c.length);
  out.set(z); out.set(c, z.length); out[z.length - 2] = c.length;
  check('zip: a comment holding the end-record signature', Z.readZip(out).text('a.txt') === 'abc');
}
{
  // a name in code page 437 (no UTF-8 flag): 0x82 is é
  const z = zip([{ name: 'xx.txt', data: 'abc', store: true }]), cd = z.length - 22 - (46 + 6);
  z[30] = 0x82; z[6] = 0; z[7] = 0; z[cd + 46] = 0x82; z[cd + 8] = 0; z[cd + 9] = 0;
  check('zip: a code-page-437 name', Z.readZip(z).names[0] === 'éx.txt', Z.readZip(z).names);
  const u = zip([{ name: 'é.txt', data: 'abc', store: true }]), cu = u.length - 22 - (46 + 6);
  u[7] = 0; u[cu + 9] = 0;
  check('zip: a UTF-8 name without the UTF-8 flag', Z.readZip(u).names[0] === 'é.txt');
}
{
  const many = [];
  for (let i = 0; i < 65536; i++) many.push({ name: 'f' + i, data: '', store: true });
  throws('zip: more than 65535 files cannot be written', () => zip(many), /more than 65535 files/);
  check('zip: 65535 files', Z.readZip(zip(many.slice(0, 65535))).names.length === 65535);
}
throws('not a zip archive', () => Z.readZip(enc('just text, not an archive at all')), /Not a ZIP archive/);
done('zip');
