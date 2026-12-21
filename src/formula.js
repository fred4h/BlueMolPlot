/* BlueMolPlot — formulas (BP.formula): a small, safe expression language for column values, function plots and
 * user-defined fitting functions. Formulas are parsed and turned into closures; nothing is passed to eval, so a
 * formula stored in a project file can only compute numbers.
 *
 *   numbers 1.5, 2e-3; operators + - * / % ^ (power, also **), comparisons < <= > >= == != (= is ==),
 *   and/or/not (&& || !), cond ? a : b, if(cond, a, b). Comparisons chain as in mathematics: 0 < A < 10 means
 *   0 < A and A < 10. ! binds tightly (!a + b is (!a) + b); not binds loosely (not a == b is not (a == b)).
 *   Text in quotes is a column name for col(); in arithmetic, text counts as the number it spells.
 *   names   i (row number, from 1), n (rows), x / y / t or any variable the caller provides, pi, e, inf, nan,
 *           columns by short name (A, B, AA…) or col(A), col("long name"); A[k] is row k of column A (from 1),
 *           e.g. A[i-1] for the previous row
 *   math    abs sqrt cbrt exp ln log log10 log2 sin cos tan asin acos atan atan2 sinh cosh tanh asinh acosh atanh
 *           pow hypot min max floor ceil round(x[,digits]) trunc sign mod gamma lgamma erf erfc deg rad isnan
 *           rand() randn() (normal), between(x,a,b)
 *   columns sum mean avg median sd stdev var count first last minof maxof rangeof: over a whole column or an
 *           expression of columns, e.g. A - mean(A), (A - minof(A)) / rangeof(A)
 */
(function (BP) {
  'use strict';
  class FormulaError extends Error { constructor(msg, pos) { super(msg); this.pos = pos; } }

  // ---------------------------------------------------------------- tokens
  function tokenize(src) {
    const t = [], s = String(src);
    let i = 0;
    while (i < s.length) {
      const c = s[i];
      if (/\s/.test(c)) { i++; continue; }
      const num = /^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(s.slice(i));
      if (num) { t.push({ k: 'num', v: parseFloat(num[0]), p: i }); i += num[0].length; continue; }
      const id = /^[A-Za-z_À-ɏͰ-Ͽ][A-Za-z0-9_À-ɏͰ-Ͽ]*/.exec(s.slice(i));
      if (id) { t.push({ k: 'id', v: id[0], p: i }); i += id[0].length; continue; }
      if (c === '"' || c === "'") {
        const j = s.indexOf(c, i + 1);
        if (j < 0) throw new FormulaError('A text in quotes is not closed.', i);
        t.push({ k: 'str', v: s.slice(i + 1, j), p: i }); i = j + 1; continue;
      }
      const two = s.substr(i, 2);
      if (['**', '<=', '>=', '==', '!=', '&&', '||', '<>'].includes(two)) { t.push({ k: 'op', v: two === '**' ? '^' : two === '<>' ? '!=' : two, p: i }); i += 2; continue; }
      if ('+-*/%^<>=!?:(),[]'.includes(c)) { t.push({ k: 'op', v: c === '=' ? '==' : c, p: i }); i++; continue; }
      if (c === '·' || c === '×') { t.push({ k: 'op', v: '*', p: i }); i++; continue; }
      if (c === '−') { t.push({ k: 'op', v: '-', p: i }); i++; continue; }
      throw new FormulaError('Unexpected character "' + c + '".', i);
    }
    t.push({ k: 'end', p: s.length });
    return t;
  }

  // ---------------------------------------------------------------- parser (precedence climbing)
  const BIN = { '||': 1, or: 1, '&&': 2, and: 2, '==': 3, '!=': 3, '<': 4, '<=': 4, '>': 4, '>=': 4, '+': 5, '-': 5, '*': 6, '/': 6, '%': 6, '^': 8 };
  const REL = new Set(['<', '<=', '>', '>=']);
  function parse(src) {
    const t = tokenize(src);
    let k = 0;
    const peek = () => t[k], next = () => t[k++];
    const expect = v => { const x = next(); if (x.k !== 'op' || x.v !== v) throw new FormulaError('Expected "' + v + '"' + (x.k === 'end' ? ' at the end.' : ' here.'), x.p); };
    const opOf = x => (x.k === 'op' && BIN[x.v] ? x.v : x.k === 'id' && (x.v === 'and' || x.v === 'or') ? (x.v === 'and' ? '&&' : '||') : null);
    function ternary() {
      const c = binary(1);
      if (peek().k === 'op' && peek().v === '?') { next(); const a = ternary(); expect(':'); const b = ternary(); return { t: 'if', c, a, b }; }
      return c;
    }
    function binary(minP) {
      let left = unary();
      for (;;) {
        const x = peek(), op = opOf(x);
        if (!op || BIN[op] < minP) return left;
        next();
        const right = op === '^' ? binary(BIN[op]) : binary(BIN[op] + 1);   // ^ is right-associative
        // a < b < c: a chain (a < b and b < c), unless the first comparison is in brackets
        if (REL.has(op) && left.t === 'bin' && REL.has(left.op) && !left.paren) left = { t: 'chain', ops: [left.op, op], terms: [left.a, left.b, right], p: x.p };
        else if (REL.has(op) && left.t === 'chain' && !left.paren) { left.ops.push(op); left.terms.push(right); }
        else left = { t: 'bin', op, a: left, b: right, p: x.p };
      }
    }
    function unary() {
      const x = peek();
      if (x.k === 'op' && (x.v === '-' || x.v === '+')) { next(); const a = binary(7); return x.v === '-' ? { t: 'neg', a } : a; }   // -x^2 = -(x^2)
      if (x.k === 'op' && x.v === '!') { next(); return { t: 'not', a: binary(7) }; }   // as in C: !a + b = (!a) + b
      if (x.k === 'id' && x.v === 'not') { next(); return { t: 'not', a: binary(3) }; }   // as in Python: not a == b = not (a == b)
      return postfix(primary());
    }
    function postfix(node) {
      while (peek().k === 'op' && peek().v === '[') {
        const p = next().p, idx = ternary();
        expect(']');
        node = { t: 'index', a: node, i: idx, p };
      }
      return node;
    }
    function primary() {
      const x = next();
      if (x.k === 'num') return { t: 'num', v: x.v };
      if (x.k === 'str') return { t: 'str', v: x.v };
      if (x.k === 'op' && x.v === '(') { const e = ternary(); expect(')'); e.paren = true; return e; }
      if (x.k === 'id') {
        if (peek().k === 'op' && peek().v === '(') {
          next();
          const args = [];
          if (!(peek().k === 'op' && peek().v === ')')) {
            for (;;) { args.push(ternary()); if (peek().k === 'op' && peek().v === ',') { next(); continue; } break; }
          }
          expect(')');
          return { t: 'call', f: x.v, args, p: x.p };
        }
        return { t: 'name', v: x.v, p: x.p };
      }
      throw new FormulaError(x.k === 'end' ? 'The formula ends too early.' : 'Unexpected "' + x.v + '".', x.p);
    }
    let tree;
    try { tree = ternary(); } catch (e) { if (e instanceof RangeError) throw new FormulaError('The formula is too deeply nested to read.', 0); throw e; }
    if (peek().k !== 'end') throw new FormulaError('Unexpected "' + peek().v + '" after the end of the formula.', peek().p);
    if (depth(tree) > 2000) throw new FormulaError('The formula is too long to compute in one piece (more than 2000 nested steps): split it over several columns.', 0);
    return tree;
  }
  /** How deep the formula's tree is (walked without recursion: the tree of 1+1+…+1 is as deep as it is long). */
  function depth(tree) {
    let max = 0;
    const st = [[tree, 1]];
    while (st.length) {
      const [n, d] = st.pop();
      if (!n || typeof n !== 'object') continue;
      if (d > max) max = d;
      for (const k of ['a', 'b', 'c', 'i']) if (n[k]) st.push([n[k], d + 1]);
      for (const x of n.args || []) st.push([x, d + 1]);
      for (const x of n.terms || []) st.push([x, d + 1]);
    }
    return max;
  }

  // ---------------------------------------------------------------- special functions
  function erf(x) {   // Abramowitz-Stegun 7.1.26 is too coarse; use the series / continued fraction of erfc
    if (x === Infinity || x === -Infinity) return Math.sign(x);
    const z = Math.abs(x);
    if (z < 2.5) {
      let sum = z, term = z, n = 0;
      do { n++; term *= -z * z / n; sum += term / (2 * n + 1); } while (Math.abs(term) > 1e-17 * Math.abs(sum) && n < 200);
      return Math.sign(x) * 2 / Math.sqrt(Math.PI) * sum;
    }
    return Math.sign(x) * (1 - erfcCF(z));
  }
  function erfcCF(z) {   // continued fraction (Lentz), z > 0
    let f = z, C = z, D = 0;
    for (let n = 1; n < 300; n++) {
      const a = n / 2;
      D = z + a * D; D = D === 0 ? 1e-300 : 1 / D;
      C = z + a / C; if (C === 0) C = 1e-300;
      const d = C * D; f *= d;
      if (Math.abs(d - 1) < 1e-16) break;
    }
    return Math.exp(-z * z) / Math.sqrt(Math.PI) / f;
  }
  const erfc = x => (x === Infinity ? 0 : x > 2.5 ? erfcCF(x) : 1 - erf(x));
  const LANCZOS = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  function lgamma(x) {
    if (x === Infinity || (x <= 0 && Number.isInteger(x))) return Infinity;   // the poles at 0, −1, −2…
    if (x < 0.5) return Math.log(Math.PI / Math.abs(Math.sin(Math.PI * x))) - lgamma(1 - x);
    x -= 1;
    let a = LANCZOS[0];
    const tt = x + 7.5;
    for (let i = 1; i < 9; i++) a += LANCZOS[i] / (x + i);
    return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(tt) - tt + Math.log(a);
  }
  function gamma(x) {
    if (Number.isInteger(x) && x <= 0) return NaN;
    if (x < 0.5) return Math.PI / (Math.sin(Math.PI * x) * gamma(1 - x));
    if (x > 171.6) return Infinity;
    return Math.exp(lgamma(x));
  }
  let spare = null;
  function randn() {
    if (spare !== null) { const v = spare; spare = null; return v; }
    let u, v, s;
    do { u = Math.random() * 2 - 1; v = Math.random() * 2 - 1; s = u * u + v * v; } while (s >= 1 || s === 0);
    const m = Math.sqrt(-2 * Math.log(s) / s);
    spare = v * m;
    return u * m;
  }
  const roundTo = (x, d) => { d = d || 0; const f = Math.pow(10, d); return Math.round(x * f) / f; };

  const F1 = {
    abs: Math.abs, sqrt: Math.sqrt, cbrt: Math.cbrt, exp: Math.exp, ln: Math.log, log: Math.log10, log10: Math.log10, log2: Math.log2,
    sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan, sinh: Math.sinh, cosh: Math.cosh,
    tanh: Math.tanh, asinh: Math.asinh, acosh: Math.acosh, atanh: Math.atanh, floor: Math.floor, ceil: Math.ceil, trunc: Math.trunc,
    sign: Math.sign, gamma, lgamma, erf, erfc, deg: x => x * 180 / Math.PI, rad: x => x * Math.PI / 180, isnan: x => (typeof x !== 'number' || isNaN(x) ? 1 : 0),
    sec: x => 1 / Math.cos(x), csc: x => 1 / Math.sin(x), cot: x => 1 / Math.tan(x), sqr: x => x * x, exp10: x => Math.pow(10, x)
  };
  const ARITY = { atan2: [2, 2], pow: [2, 2], hypot: [1, Infinity], mod: [2, 2], min: [1, Infinity], max: [1, Infinity], round: [1, 2], rand: [0, 0], randn: [0, 0], normrnd: [0, 2], between: [3, 3], nan: [0, 0] };
  const FN = {
    atan2: (a, b) => Math.atan2(a, b), pow: Math.pow, hypot: Math.hypot, mod: (a, b) => a - b * Math.floor(a / b),
    min: (...a) => Math.min(...a), max: (...a) => Math.max(...a), round: roundTo, rand: () => Math.random(), randn,
    normrnd: (m, s) => (m || 0) + (s === undefined ? 1 : s) * randn(), between: (x, a, b) => (x >= a && x <= b ? 1 : 0),
    nan: () => NaN
  };
  // aggregates leave out missing values (NaN, empty cells) but keep ±Infinity: the mean of 1, 2 and ∞ is ∞
  const vals = a => { const o = []; for (const v of a) if (typeof v === 'number' && v === v) o.push(v); return o; };
  const TINY = 2 ** -600, HUGE = 2 ** 600;
  /** Sum with Neumaier's compensation (small terms are kept next to large ones); infinities as they add up; a finite
   *  sum that overflows part-way is redone on values scaled by 2^-600 (and returned scaled when `scaled`). */
  function ksum(f, scaled) {
    let inf = 0;
    for (const v of f) if (v === Infinity || v === -Infinity) inf += v;
    if (inf !== 0) return inf;   // ∞, −∞, or NaN for ∞ − ∞
    const k = scaled ? TINY : 1;
    let s = 0, c = 0;
    for (const v0 of f) {
      const v = v0 * k, t = s + v;
      if (!isFinite(t)) return ksum(f, true) * HUGE;
      c += Math.abs(s) >= Math.abs(v) ? (s - t) + v : (v - t) + s;
      s = t;
    }
    return s + c;
  }
  function kmean(f) {
    const n = f.length;
    if (!n) return NaN;
    const s = ksum(f);
    return isFinite(s) || f.some(v => v === Infinity || v === -Infinity) ? s / n : ksum(f, true) / n * HUGE;
  }
  function kvar(f) {
    const n = f.length;
    if (n < 2) return NaN;
    if (f.some(v => v === Infinity || v === -Infinity)) return NaN;
    // on values scaled by a power of two (no underflow or overflow in the squares), corrected two-pass formula
    let mx = 0;
    for (const v of f) if (Math.abs(v) > mx) mx = Math.abs(v);
    const k = mx > 0 ? 2 ** -Math.max(-1000, Math.min(1000, Math.floor(Math.log2(mx)))) : 1, m = kmean(f.map(v => v * k));
    let ss = 0, c = 0;
    for (const v of f) { const d = v * k - m; ss += d * d; c += d; }
    const sd = Math.sqrt(Math.max(0, ss - c * c / n) / (n - 1)) / k;
    return sd * sd;
  }
  const AGG = {
    sum: a => ksum(vals(a)),
    mean: a => kmean(vals(a)),
    median: a => { const f = vals(a).sort((p, q) => p - q), n = f.length; if (!n) return NaN; if (n % 2) return f[(n - 1) / 2]; const u = f[n / 2 - 1], v = f[n / 2], s = u + v; return isFinite(s) ? s / 2 : u / 2 + v / 2; },
    var: a => kvar(vals(a)),
    count: a => vals(a).length,
    first: a => { for (const v of a) if (typeof v === 'number' && v === v) return v; return NaN; },
    last: a => { for (let i = a.length - 1; i >= 0; i--) if (typeof a[i] === 'number' && a[i] === a[i]) return a[i]; return NaN; },
    minof: a => { const f = vals(a); return f.length ? f.reduce((m, v) => (v < m ? v : m), Infinity) : NaN; },
    maxof: a => { const f = vals(a); return f.length ? f.reduce((m, v) => (v > m ? v : m), -Infinity) : NaN; }
  };
  AGG.avg = AGG.mean; AGG.sd = a => { const f = vals(a); return f.some(v => v === Infinity || v === -Infinity) ? NaN : Math.sqrt(kvar(f)); }; AGG.stdev = AGG.sd; AGG.rangeof = a => AGG.maxof(a) - AGG.minof(a);
  const CONST = { pi: Math.PI, PI: Math.PI, e: Math.E, inf: Infinity, nan: NaN, NaN: NaN };
  const RESERVED = new Set([...Object.keys(F1), ...Object.keys(FN), ...Object.keys(AGG), 'if', 'col', 'cell', 'and', 'or', 'not', 'i', 'n']);

  // ---------------------------------------------------------------- compiler
  /** The number a value stands for: text that spells a number counts as it; empty text or other values are NaN. */
  const num = v => (typeof v === 'number' ? v : typeof v === 'string' ? (v.trim() === '' ? NaN : Number(v)) : NaN);
  /** A cell's value as a number (empty cells are NaN). */
  const cellNum = x => (typeof x === 'number' ? x : x === undefined || x === null || x === '' ? NaN : Number(x));
  const rel = (op, a, b) => (op === '<' ? a < b : op === '<=' ? a <= b : op === '>' ? a > b : a >= b);
  const same = (a, b) => (typeof a === 'string' && typeof b === 'string' ? a === b : num(a) === num(b));
  /** Compile `src`. opts.vars: names of variables the caller passes in env.vars (x, t…); opts.columns(name) ->
   *  true when a column of that name exists (short names A, B… or names given to col("…")). Returns
   *  { eval(env), refs: Set of column names, usesRow }. env = { i, n, vars: {name: value}, col(name) -> array }. */
  function compile(src, opts) {
    opts = opts || {};
    const tree = parse(src), refs = new Set(), vars = new Set(opts.vars || []);
    let usesRow = false, aggN = 0;
    const isCol = name => (opts.columns ? opts.columns(name) : /^[A-Z]{1,3}$/.test(name));
    function colNode(name, p) {
      if (!isCol(name)) throw new FormulaError('There is no column "' + name + '".', p);
      refs.add(name);
      return { col: name };
    }
    function gen(n) {
      switch (n.t) {
        case 'num': { const v = n.v; return () => v; }
        case 'str': { const v = n.v; return () => v; }
        case 'neg': { const a = gen(n.a); return e => -num(a(e)); }
        case 'chain': {   // a < b <= c: every comparison true; each term computed once
          const ts = n.terms.map(gen), ops = n.ops;
          return e => { let a = num(ts[0](e)); for (let k = 0; k < ops.length; k++) { const b = num(ts[k + 1](e)); if (!rel(ops[k], a, b)) return 0; a = b; } return 1; };
        }
        case 'not': { const a = gen(n.a); return e => (a(e) ? 0 : 1); }
        case 'if': { const c = gen(n.c), a = gen(n.a), b = gen(n.b); return e => (c(e) ? a(e) : b(e)); }
        case 'bin': {
          const a = gen(n.a), b = gen(n.b);
          // text counts as the number it spells ("2" + 1 is 3, not "21"; "10" < "9" is false); == compares two
          // texts as texts
          switch (n.op) {
            case '+': return e => num(a(e)) + num(b(e));
            case '-': return e => num(a(e)) - num(b(e));
            case '*': return e => num(a(e)) * num(b(e));
            case '/': return e => num(a(e)) / num(b(e));
            case '%': return e => { const p = num(a(e)), q = num(b(e)); return p - q * Math.floor(p / q); };
            case '^': return e => Math.pow(num(a(e)), num(b(e)));
            case '<': case '<=': case '>': case '>=': { const op = n.op; return e => (rel(op, num(a(e)), num(b(e))) ? 1 : 0); }
            case '==': return e => (same(a(e), b(e)) ? 1 : 0);
            case '!=': return e => (same(a(e), b(e)) ? 0 : 1);
            case '&&': return e => (a(e) && b(e) ? 1 : 0);
            case '||': return e => (a(e) || b(e) ? 1 : 0);
          }
          throw new FormulaError('Unknown operator ' + n.op, n.p);
        }
        case 'name': {
          const v = n.v;
          if (v === 'i') { usesRow = true; return e => e.i; }
          if (v === 'n') return e => e.n;
          if (vars.has(v)) return e => e.vars[v];
          if (Object.prototype.hasOwnProperty.call(CONST, v) && !isCol(v)) { const c = CONST[v]; return () => c; }
          const c = colNode(v, n.p).col;
          usesRow = true;
          return e => { const a = e.col(c); return cellNum(a ? a[e.i - 1] : undefined); };
        }
        case 'index': {
          const a = n.a.t === 'name' ? colNode(n.a.v, n.a.p).col : n.a.t === 'call' && n.a.f === 'col' ? colArg(n.a) : null;
          if (!a) throw new FormulaError('[…] can follow a column only, e.g. A[i-1].', n.p);
          const idx = gen(n.i);
          // row k (from 1), its value read as plain column access reads it; a row number that is not whole is no row
          return e => { const arr = e.col(a), r = num(idx(e)), k = Math.round(r); if (!(Math.abs(r - k) <= 1e-9 * Math.max(1, Math.abs(r)))) return NaN; return cellNum(arr && k >= 1 && k <= arr.length ? arr[k - 1] : NaN); };
        }
        case 'call': return genCall(n);
      }
      throw new FormulaError('Cannot compute this part of the formula.', n.p);
    }
    function colArg(n) {
      const a = n.args[0];
      if (n.args.length !== 1 || !a || (a.t !== 'name' && a.t !== 'str')) throw new FormulaError('col() needs one column name, e.g. col(B) or col("Temperature").', n.p);
      return colNode(a.v, n.p).col;
    }
    function genCall(n) {
      const f = n.f, args = n.args;
      if (f === 'col') {
        const c = colArg(n);
        usesRow = true;
        return e => { const a = e.col(c); return cellNum(a ? a[e.i - 1] : undefined); };
      }
      if (f === 'if') {
        if (args.length !== 3) throw new FormulaError('if() needs three parts: if(condition, value if true, value if false).', n.p);
        const c = gen(args[0]), a = gen(args[1]), b = gen(args[2]);
        return e => (c(e) ? a(e) : b(e));
      }
      if (AGG[f]) {
        if (args.length !== 1) throw new FormulaError(f + '() takes one column or expression of columns.', n.p);
        const inner = gen(args[0]), agg = AGG[f], key = '__agg' + (aggN++);
        // the value does not depend on the row: computed once per evaluation pass and kept in env.cache
        return e => {
          const cache = e.cache || (e.cache = {});
          if (key in cache) return cache[key];
          const N = e.n, vals = new Array(N), save = e.i;
          for (let r = 1; r <= N; r++) { e.i = r; vals[r - 1] = inner(e); }
          e.i = save;
          return (cache[key] = agg(vals));
        };
      }
      if (F1[f]) {
        if (args.length !== 1) throw new FormulaError(f + '() takes one value.', n.p);
        const a = gen(args[0]), fn = F1[f];
        return e => fn(num(a(e)));
      }
      if (FN[f]) {
        const [lo, hi] = ARITY[f] || [0, Infinity];
        if (args.length < lo || args.length > hi) throw new FormulaError(f + '() takes ' + (lo === hi ? (lo === 0 ? 'no values' : lo === 1 ? 'one value' : lo + ' values') : hi === Infinity ? 'at least ' + lo + ' value' + (lo > 1 ? 's' : '') : lo + ' to ' + hi + ' values') + '.', n.p);
        const g = args.map(a => { const h = gen(a); return e => num(h(e)); }), fn = FN[f];
        if (g.length === 0) return () => fn();
        if (g.length === 1) return e => fn(g[0](e));
        if (g.length === 2) return e => fn(g[0](e), g[1](e));
        return e => fn(...g.map(h => h(e)));
      }
      throw new FormulaError('Unknown function "' + f + '".', n.p);
    }
    const run = gen(tree);
    return { eval: run, refs, usesRow, tree };
  }

  /** Evaluate a column formula for rows 1..n; cols(name) gives a column's values. Returns an array of n values. */
  function evalColumn(src, n, cols, opts) {
    const c = compile(src, Object.assign({}, opts));
    const env = { i: 1, n, vars: {}, col: cols, cache: {} };
    const out = new Array(n);
    for (let r = 1; r <= n; r++) { env.i = r; const v = c.eval(env); out[r - 1] = typeof v === 'number' ? v : NaN; }
    return out;
  }
  /** A function of named variables: fn(vars) for a formula with no column references (function plots, fits). */
  function makeFunction(src, varNames) {
    const c = compile(src, { vars: varNames, columns: () => false });
    const env = { i: 1, n: 1, vars: {}, col: () => null };
    return vals => { env.vars = vals; env.cache = null; return c.eval(env); };
  }
  /** The names used by a formula that are neither functions nor constants nor known variables: the parameters of a
   *  user-defined fitting function, in order of first use. */
  function freeNames(src, known) {
    const tree = parse(src), seen = [], skip = new Set(known || []);
    (function walk(n) {
      if (!n || typeof n !== 'object') return;
      if (n.t === 'name' && !skip.has(n.v) && !Object.prototype.hasOwnProperty.call(CONST, n.v) && !RESERVED.has(n.v) && !seen.includes(n.v)) seen.push(n.v);
      for (const k of ['a', 'b', 'c', 'i']) walk(n[k]);
      if (n.args) n.args.forEach(walk);
      if (n.terms) n.terms.forEach(walk);
    })(tree);
    return seen;
  }

  BP.formula = { compile, parse, evalColumn, makeFunction, freeNames, FormulaError, erf, erfc, gamma, lgamma, randn, FUNCTIONS: Object.keys(F1).concat(Object.keys(FN), Object.keys(AGG), ['if', 'col']) };
})(typeof window !== 'undefined' ? (window.BP = window.BP || {}) : (globalThis.BP = globalThis.BP || {}));
