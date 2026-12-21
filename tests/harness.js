/* BlueMolPlot tests: loads src/ modules into a global BP (as the page does) and counts checks. */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const SRC = path.join(__dirname, '..', 'src');
globalThis.window = undefined;
function load(...names) {
  for (const n of names) vm.runInThisContext(fs.readFileSync(path.join(SRC, n + '.js'), 'utf8'), { filename: n + '.js' });
  return globalThis.BP;
}
let passed = 0, failed = 0;
const fails = [];
function check(name, cond, detail) {
  if (cond) passed++;
  else { failed++; fails.push(name + (detail !== undefined ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : '')); }
}
const near = (a, b, tol) => typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) <= (tol === undefined ? 1e-9 : tol) * Math.max(1, Math.abs(b));
function throws(name, fn, re) { try { fn(); check(name, false, 'no error'); } catch (e) { check(name, !re || re.test(e.message), e.message); } }
function done(suite) {
  for (const f of fails) console.log('  FAIL ' + f);
  console.log((failed ? '✗ ' : '✓ ') + suite + ': ' + passed + ' passed' + (failed ? ', ' + failed + ' failed' : ''));
  process.exitCode = failed ? 1 : 0;
}
const fixture = n => fs.readFileSync(path.join(__dirname, 'fixtures', n));
module.exports = { load, check, near, throws, done, fixture };
