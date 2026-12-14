const { load, check, near, throws, done } = require('./harness');
const BP = load('util', 'formula');
const F = BP.formula;
const cols = { A: [1, 2, 3, 4], B: [10, 20, 30, 40], C: ['x', '', 5, null] };
const ev = (s, n) => F.evalColumn(s, n || 4, c => cols[c], { columns: c => c in cols });
check('arith', JSON.stringify(ev('A*2+1')) === '[3,5,7,9]', ev('A*2+1'));
check('power right assoc', near(F.makeFunction('2^3^2', [])({}), 512));
check('unary minus vs power', near(F.makeFunction('-2^2', [])({}), -4));
check('row index', JSON.stringify(ev('i')) === '[1,2,3,4]');
check('previous row', JSON.stringify(ev('A - A[i-1]').map(v => isNaN(v) ? null : v)) === '[null,1,1,1]');
check('aggregate', JSON.stringify(ev('A - mean(A)')) === '[-1.5,-0.5,0.5,1.5]');
check('normalize', JSON.stringify(ev('(B - minof(B)) / rangeof(B)')) === JSON.stringify([0, 1 / 3, 2 / 3, 1]));
check('col()', JSON.stringify(ev('col(B)/10')) === '[1,2,3,4]');
check('if/ternary', JSON.stringify(ev('if(A>2, 1, 0) + (A==1 ? 10 : 0)')) === '[10,0,1,1]');
check('text column to NaN', ev('C*1').map(v => isNaN(v)).join() === 'true,true,false,true');
check('functions', near(F.makeFunction('sqrt(16)+ln(e)+log(1000)+sin(pi/2)+abs(-2)', [])({}), 4 + 1 + 3 + 1 + 2));
check('variables', near(F.makeFunction('a*exp(-x/t)', ['x', 'a', 't'])({ x: 2, a: 3, t: 2 }), 3 * Math.exp(-1)));
check('freeNames', F.freeNames('y0 + A1*exp(-(x-xc)^2/(2*w^2))', ['x']).join() === 'y0,A1,xc,w');
check('erf', near(F.erf(0.5), 0.5204998778130465, 1e-13) && near(F.erf(3), 0.9999779095030014, 1e-13) && near(F.erfc(4), 1.541725790028002e-8, 1e-10));
check('gamma', near(F.gamma(5), 24, 1e-12) && near(F.gamma(0.5), Math.sqrt(Math.PI), 1e-12) && near(F.lgamma(100), 359.13420536957540, 1e-12));
check('round digits', near(F.makeFunction('round(3.14159, 2)', [])({}), 3.14));
check('mod and %', near(F.makeFunction('mod(-1,3) + 7%4', [])({}), 2 + 3));
check('and/or/not', F.makeFunction('(1 and 0) + (1 or 0) + not 0', [])({}) === 2);
check('equals sign', F.makeFunction('2 = 2', [])({}) === 1);
throws('unknown column', () => ev('Z+1'), /no column "Z"/);
throws('unknown function', () => ev('foo(A)'), /Unknown function/);
throws('unbalanced', () => ev('(A+1'), /Expected "\)"/);
throws('bad char', () => ev('A $ B'), /Unexpected character/);
throws('no eval', () => F.makeFunction('constructor.constructor("return 1")()', []), /./);
// ---- fixes from the December 2026 bug hunt
{
  const mf = src => F.makeFunction(src, [])({});
  const ev2 = (src, c, n) => F.evalColumn(src, n, k => c[k] || null, { columns: k => k in c });
  // aggregates leave out missing values but keep infinities
  const inf = { A: [1, 2, NaN, Infinity] };
  check('mean, sum and maxof keep ±Infinity', ev2('mean(A)', inf, 4)[0] === Infinity && ev2('sum(A)', inf, 4)[0] === Infinity && ev2('maxof(A)', inf, 4)[0] === Infinity);
  check('count counts infinities, not empty cells', ev2('count(A)', inf, 4)[0] === 3);
  check('∞ − ∞ in a sum is NaN', isNaN(ev2('sum(A)', { A: [Infinity, -Infinity, 1] }, 3)[0]));
  check('mean and median do not overflow', ev2('mean(A)', { A: [1e308, 1e308] }, 2)[0] === 1e308 && ev2('median(A)', { A: [1e308, 1e308] }, 2)[0] === 1e308);
  check('mean keeps small terms next to large ones', near(ev2('mean(A)', { A: [1e16].concat(new Array(1000).fill(1), [-1e16]) }, 1002)[0], 1000 / 1002, 1e-12));
  check('sd of values near 1e-200', near(ev2('sd(A)', { A: [0, 1e-200, 2e-200, 3e-200] }, 4)[0], 1.2909944487358056e-200, 1e-12));
  // functions take the number of values they need
  throws('pow with three values', () => mf('pow(2,3,999)'), /pow\(\) takes 2 values/);
  throws('min with none', () => mf('min()'), /at least 1 value/);
  throws('between with two values', () => mf('between(5,1)'), /takes 3 values/);
  check('round with one or two values', mf('round(2.567)') === 3 && mf('round(2.567, 1)') === 2.6);
  // comparisons chain as in mathematics; brackets keep the plain meaning
  check('1 < 0.5 < 10 is false', mf('1<0.5<10') === 0);
  check('3 > 2 > 1 is true', mf('3>2>1') === 1);
  check('0 <= 5 < 10 <= 10 is true', mf('0 <= 5 < 10 <= 10') === 1);
  check('(1 < 0.5) < 10 compares the 0', mf('(1<0.5)<10') === 1);
  check('a chain over a column', ev2('2 < A <= 4', { A: [1, 2, 3, 4, 5] }, 5).join() === '0,0,1,1,0');
  // A[k] reads text as plain access does; a row number that is not whole is no row
  check('C[1] on texts that spell numbers', ev2('C[1]', { C: ['5', '6'] }, 1)[0] === 5);
  check('A[1.5] is no row', isNaN(ev2('A[1.5]', { A: [10, 20, 30] }, 1)[0]) && ev2('A[i*0.1*10]', { A: [10, 20, 30] }, 3).join() === '10,20,30');
  // the poles of lgamma; erf and erfc at infinity
  check('lgamma at 0, −1, −2 is ∞', mf('lgamma(0)') === Infinity && mf('lgamma(-1)') === Infinity && mf('lgamma(-2)') === Infinity && near(mf('lgamma(-0.5)'), 1.2655121234846454, 1e-12));
  check('erf and erfc at ±∞', F.erf(Infinity) === 1 && F.erf(-Infinity) === -1 && F.erfc(Infinity) === 0 && F.erfc(-Infinity) === 2);
  // text counts as the number it spells
  check('"2" + 1 is 3', mf('"2"+1') === 3);
  check('"10" < "9" is false', mf('"10"<"9"') === 0);
  check('two texts compare as texts with ==', mf('"a" == "a"') === 1 && mf('"a" == "b"') === 0 && mf('"5" == 5') === 1);
  // ! binds tightly, not loosely
  check('!1 + 1 is 1', mf('!1+1') === 1);
  check('not 1 + 1 is 0', mf('not 1+1') === 0);
  check('!(1 + 1) is 0', mf('!(1+1)') === 0);
  // deep and long formulas: a clear message
  throws('5000 nested brackets', () => mf('('.repeat(5000) + '1' + ')'.repeat(5000)), /too deeply nested/);
  throws('20 000 terms', () => mf(new Array(20000).fill('1').join('+')), /too long/);
  check('2000 terms still work', mf(new Array(2000).fill('1').join('+')) === 2000);
  // the parameters of a user model in a chain are found
  check('free names inside a chain', F.freeNames('a < x < b', ['x']).join() === 'a,b');
}
done('formula');
