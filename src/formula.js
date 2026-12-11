/* BluePlot — formulas (BP.formula): a small, safe expression language for column values, function plots and
 * user-defined fitting functions. Formulas are parsed and turned into closures; nothing is passed to eval, so a
 * formula stored in a project file can only compute numbers.
 *
 *   numbers 1.5, 2e-3; operators + - * / % ^ (power, also **), comparisons < <= > >= == != (= is ==),
 *   and/or/not (&& || !), cond ? a : b, if(cond, a, b)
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
        left = { t: 'bin', op, a: left, b: right, p: x.p };
      }
    }
    function unary() {
      const x = peek();
      if (x.k === 'op' && (x.v === '-' || x.v === '+')) { next(); const a = binary(7); return x.v === '-' ? { t: 'neg', a } : a; }   // -x^2 = -(x^2)
      if ((x.k === 'op' && x.v === '!') || (x.k === 'id' && x.v === 'not')) { next(); return { t: 'not', a: binary(3) }; }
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
      if (x.k === 'op' && x.v === '(') { const e = ternary(); expect(')'); return e; }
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
    const tree = ternary();
    if (peek().k !== 'end') throw new FormulaError('Unexpected "' + peek().v + '" after the end of the formula.', peek().p);
    return tree;
  }

  // ---------------------------------------------------------------- special functions
  function erf(x) {   // Abramowitz-Stegun 7.1.26 is too coarse; use the series / continued fraction of erfc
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
  const erfc = x => (x > 2.5 ? erfcCF(x) : 1 - erf(x));
  const LANCZOS = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  function lgamma(x) {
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
  const FN = {
    atan2: (a, b) => Math.atan2(a, b), pow: Math.pow, hypot: Math.hypot, mod: (a, b) => a - b * Math.floor(a / b),
    min: (...a) => Math.min(...a), max: (...a) => Math.max(...a), round: roundTo, rand: () => Math.random(), randn,
    normrnd: (m, s) => (m || 0) + (s === undefined ? 1 : s) * randn(), between: (x, a, b) => (x >= a && x <= b ? 1 : 0),
    nan: () => NaN
  };
  const fin = a => a.filter(v => typeof v === 'number' && isFinite(v));
  const AGG = {
    sum: a => fin(a).reduce((s, v) => s + v, 0),
    mean: a => { const f = fin(a); return f.length ? f.reduce((s, v) => s + v, 0) / f.length : NaN; },
    median: a => { const f = fin(a).sort((p, q) => p - q), n = f.length; return n ? (n % 2 ? f[(n - 1) / 2] : (f[n / 2 - 1] + f[n / 2]) / 2) : NaN; },
    var: a => { const f = fin(a), n = f.length; if (n < 2) return NaN; const m = f.reduce((s, v) => s + v, 0) / n; return f.reduce((s, v) => s + (v - m) * (v - m), 0) / (n - 1); },
    count: a => fin(a).length,
    first: a => { for (const v of a) if (typeof v === 'number' && isFinite(v)) return v; return NaN; },
    last: a => { for (let i = a.length - 1; i >= 0; i--) if (typeof a[i] === 'number' && isFinite(a[i])) return a[i]; return NaN; },
    minof: a => { const f = fin(a); return f.length ? f.reduce((m, v) => (v < m ? v : m), Infinity) : NaN; },
    maxof: a => { const f = fin(a); return f.length ? f.reduce((m, v) => (v > m ? v : m), -Infinity) : NaN; }
  };
  AGG.avg = AGG.mean; AGG.sd = a => Math.sqrt(AGG.var(a)); AGG.stdev = AGG.sd; AGG.rangeof = a => AGG.maxof(a) - AGG.minof(a);
  const CONST = { pi: Math.PI, PI: Math.PI, e: Math.E, inf: Infinity, nan: NaN, NaN: NaN };
  const RESERVED = new Set([...Object.keys(F1), ...Object.keys(FN), ...Object.keys(AGG), 'if', 'col', 'cell', 'and', 'or', 'not', 'i', 'n']);

  // ---------------------------------------------------------------- compiler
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
        case 'neg': { const a = gen(n.a); return e => -a(e); }
        case 'not': { const a = gen(n.a); return e => (a(e) ? 0 : 1); }
        case 'if': { const c = gen(n.c), a = gen(n.a), b = gen(n.b); return e => (c(e) ? a(e) : b(e)); }
        case 'bin': {
          const a = gen(n.a), b = gen(n.b);
          switch (n.op) {
            case '+': return e => a(e) + b(e);
            case '-': return e => a(e) - b(e);
            case '*': return e => a(e) * b(e);
            case '/': return e => a(e) / b(e);
            case '%': return e => { const p = a(e), q = b(e); return p - q * Math.floor(p / q); };
            case '^': return e => Math.pow(a(e), b(e));
            case '<': return e => (a(e) < b(e) ? 1 : 0);
            case '<=': return e => (a(e) <= b(e) ? 1 : 0);
            case '>': return e => (a(e) > b(e) ? 1 : 0);
            case '>=': return e => (a(e) >= b(e) ? 1 : 0);
            case '==': return e => (a(e) === b(e) ? 1 : 0);
            case '!=': return e => (a(e) !== b(e) ? 1 : 0);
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
          return e => { const a = e.col(c), x = a ? a[e.i - 1] : undefined; return typeof x === 'number' ? x : x === undefined || x === null || x === '' ? NaN : Number(x); };
        }
        case 'index': {
          const a = n.a.t === 'name' ? colNode(n.a.v, n.a.p).col : n.a.t === 'call' && n.a.f === 'col' ? colArg(n.a) : null;
          if (!a) throw new FormulaError('[…] can follow a column only, e.g. A[i-1].', n.p);
          const idx = gen(n.i);
          return e => { const arr = e.col(a), k = Math.round(idx(e)) - 1, x = arr && k >= 0 && k < arr.length ? arr[k] : NaN; return typeof x === 'number' ? x : NaN; };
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
        return e => { const a = e.col(c), x = a ? a[e.i - 1] : undefined; return typeof x === 'number' ? x : x === undefined || x === null || x === '' ? NaN : Number(x); };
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
        return e => fn(a(e));
      }
      if (FN[f]) {
        const g = args.map(gen), fn = FN[f];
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
    })(tree);
    return seen;
  }

  BP.formula = { compile, parse, evalColumn, makeFunction, freeNames, FormulaError, erf, erfc, gamma, lgamma, randn, FUNCTIONS: Object.keys(F1).concat(Object.keys(FN), Object.keys(AGG), ['if', 'col']) };
})(typeof window !== 'undefined' ? (window.BP = window.BP || {}) : (globalThis.BP = globalThis.BP || {}));
