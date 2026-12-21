// A small expression parser and evaluator for checking answers.
// It reads what people type: 2x, 3sin(x), sin 3x, sec^2(5x), xe^(2x),
// ln|x|, 12x³, √2/2, and plain LaTeX like \frac{1}{2}. No dependencies;
// the app and the node tests import this same file.

const FNS = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan,
  sec: x => 1 / Math.cos(x), csc: x => 1 / Math.sin(x), cot: x => Math.cos(x) / Math.sin(x),
  asin: Math.asin, acos: Math.acos, atan: Math.atan,
  arcsin: Math.asin, arccos: Math.acos, arctan: Math.atan,
  sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh,
  ln: Math.log, log: Math.log, log10: Math.log10, log2: Math.log2,
  exp: Math.exp, sqrt: Math.sqrt, cbrt: Math.cbrt, abs: Math.abs,
  round: Math.round, floor: Math.floor, ceil: Math.ceil,
  fact: n => { let f = 1; for (let i = 2; i <= n; i++) f *= i; return f; },
};
const INVERSE = { sin: 'asin', cos: 'acos', tan: 'atan' };

const CONSTS = { pi: Math.PI, e: Math.E, tau: 2 * Math.PI };

// ---------- tokenizer ----------

const SUPER = { '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5',
  '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9', '⁻': '-', '⁺': '+', 'ⁿ': 'n', 'ˣ': 'x' };

function normalize(src) {
  return String(src)
    .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺ⁿˣ]+/g, m => `^(${[...m].map(c => SUPER[c]).join('')})`)
    .replace(/\*\*/g, '^')
    .replace(/[−‒–—﹣－]/g, '-')
    .replace(/\\(left|right|,|;|!|quad|displaystyle)(?![a-zA-Z])/g, ' ')
    .replace(/\\(cdot|times)(?![a-zA-Z])/g, '*')
    .replace(/\\[dt]?frac(?![a-zA-Z])/g, ' frac ')
    .replace(/\\([a-zA-Z]+)/g, ' $1 ')
    .replace(/[×⋅·∙•∗]/g, '*')
    .replace(/[÷∕⁄]/g, '/')
    .replace(/½/g, '(1/2)').replace(/¼/g, '(1/4)').replace(/¾/g, '(3/4)')
    .replace(/⅓/g, '(1/3)').replace(/⅔/g, '(2/3)')
    .replace(/π/g, ' pi ')
    .replace(/√/g, ' sqrt ')
    .replace(/[{[]/g, '(').replace(/[}\]]/g, ')');
}

function err(message, pos) {
  const e = new Error(message);
  e.pos = pos;
  e.parse = true;
  return e;
}

// Split a run of letters into names we know, longest first, so
// "xsin" is x times sin and "lnx" is ln of x. Returns null if some
// part of the run means nothing.
function segment(word, known) {
  if (!word) return [];
  for (let len = Math.min(word.length, 8); len >= 1; len--) {
    const head = word.slice(0, len);
    const name = known.has(head) ? head : known.has(head.toLowerCase()) ? head.toLowerCase() : null;
    if (!name) continue;
    const rest = segment(word.slice(len), known);
    if (rest) return [name, ...rest];
  }
  return null;
}

function tokenize(src, known) {
  const toks = [];
  const s = normalize(src);
  const numbered = [...known].filter(n => /\d/.test(n)).sort((a, b) => b.length - a.length);
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) { i++; continue; }
    if (/[0-9.]/.test(c)) {
      const m = /^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(s.slice(i));
      if (!m) throw err(`bad number near "${s.slice(i, i + 6)}"`, i);
      toks.push({ t: 'num', v: parseFloat(m[0]), pos: i });
      i += m[0].length;
      continue;
    }
    if (/[a-zA-Z_]/.test(c)) {
      const special = numbered.find(n => s.startsWith(n, i));
      if (special) { toks.push({ t: 'name', v: special, pos: i }); i += special.length; continue; }
      const word = /^[a-zA-Z_]+/.exec(s.slice(i))[0];
      const parts = segment(word, known);
      if (!parts) throw err(`unknown name "${word}"`, i);
      for (const v of parts) toks.push({ t: 'name', v, pos: i });
      i += word.length;
      continue;
    }
    if ('+-*/^()|'.includes(c)) { toks.push({ t: c, pos: i }); i++; continue; }
    throw err(`unexpected character "${c}"`, i);
  }
  toks.push({ t: 'end', pos: s.length });
  return toks;
}

// ---------- parser (recursive descent to a small AST) ----------

// opts.loose reads "e^3x" as e^(3x) and "1/2x" as 1/(2x), the way
// people often mean them. The checker uses it only to notice that a
// miss is really a missing pair of parentheses.
export function parse(src, scope = [], opts = {}) {
  const known = new Set([...Object.keys(CONSTS), ...Object.keys(FNS), 'frac', ...scope]);
  const toks = tokenize(src, known);
  const isFn = t => t.t === 'name' && !scope.includes(t.v) && (t.v in FNS || t.v === 'frac');
  let p = 0, bars = 0;
  const peek = () => toks[p];
  const next = () => toks[p++];

  function startsFactor(t) {
    return t.t === 'num' || t.t === 'name' || t.t === '(' || (t.t === '|' && !bars);
  }

  function parseExpr() {
    let node = parseTerm();
    while (peek().t === '+' || peek().t === '-') {
      const op = next().t;
      node = { t: 'bin', op, a: node, b: parseTerm() };
    }
    return node;
  }

  function parseTerm() {
    let node = opts.loose ? parseRun() : parseUnary();
    for (;;) {
      const t = peek();
      if (t.t === '*' || t.t === '/') {
        const op = next().t;
        node = { t: 'bin', op, a: node, b: opts.loose ? parseRun() : parseUnary() };
      } else if (startsFactor(t)) {
        node = { t: 'bin', op: '*', a: node, b: parseUnary() };
      } else break;
    }
    return node;
  }

  // loose mode: a run of side-by-side factors sticks together
  function parseRun() {
    let node = parseUnary();
    while (startsFactor(peek())) node = { t: 'bin', op: '*', a: node, b: parseUnary() };
    return node;
  }

  function parseUnary() {
    if (peek().t === '-') { next(); return { t: 'neg', a: parseUnary() }; }
    if (peek().t === '+') { next(); return parseUnary(); }
    return parsePower();
  }

  function parsePower() {
    const base = parseAtom();
    if (peek().t !== '^') return base;
    next();
    return { t: 'bin', op: '^', a: base, b: parseExponent() };
  }

  function parseExponent() {
    let node = parseUnary();
    while (opts.loose && (peek().t === 'num' || (peek().t === 'name' && !isFn(peek())))) {
      node = { t: 'bin', op: '*', a: node, b: parsePower() };
    }
    return node;
  }

  function group(open) {
    const node = parseExpr();
    if (next().t !== ')') throw err('missing a closing parenthesis', open.pos);
    return node;
  }

  function parseBars(open) {
    bars++;
    const node = parseExpr();
    bars--;
    if (next().t !== '|') throw err('missing the second | of an absolute value', open.pos);
    return { t: 'fn', f: 'abs', a: node };
  }

  // sin(x), sin^2(x), sin^-1(x), sin 3x, ln|x|
  function parseFn(t) {
    let f = t.v, power = null;
    if (peek().t === '^') {
      next();
      power = peek().t === '(' ? group(next()) : peek().t === '-' ? parseUnary() : parseAtom();
      if (INVERSE[f] && power.t === 'neg' && power.a.t === 'num' && power.a.v === 1) {
        f = INVERSE[f];
        power = null;
      }
    }
    let arg;
    if (peek().t === '(') arg = group(next());
    else if (peek().t === '|') arg = parseBars(next()).a;
    else if (peek().t === 'num' || (peek().t === 'name' && !isFn(peek()))) {
      arg = parsePower();
      while (peek().t === 'num' || (peek().t === 'name' && !isFn(peek()))) {
        arg = { t: 'bin', op: '*', a: arg, b: parsePower() };
      }
    } else throw err(`write ${t.v}(...) with something inside the parentheses`, t.pos);
    if (toks[p - 1].t === '|') arg = { t: 'fn', f: 'abs', a: arg };
    const node = { t: 'fn', f, a: arg };
    return power ? { t: 'bin', op: '^', a: node, b: power } : node;
  }

  function parseAtom() {
    const t = next();
    if (t.t === 'num') return { t: 'num', v: t.v };
    if (t.t === '(') return group(t);
    if (t.t === '|') return parseBars(t);
    if (t.t === 'name') {
      if (!isFn(t)) return { t: 'name', v: t.v };
      if (t.v === 'frac') {
        if (peek().t !== '(') throw err('could not read that fraction', t.pos);
        const a = group(next());
        if (peek().t !== '(') throw err('could not read that fraction', t.pos);
        return { t: 'bin', op: '/', a, b: group(next()) };
      }
      return parseFn(t);
    }
    throw err(t.t === 'end' ? 'expression ended early' : `unexpected "${t.t}"`, t.pos);
  }

  const root = parseExpr();
  if (peek().t !== 'end') throw err(`unexpected "${peek().t}" at the end`, peek().pos);
  return root;
}

export function evaluate(node, env = {}) {
  switch (node.t) {
    case 'num': return node.v;
    case 'name': return node.v in env ? env[node.v] : CONSTS[node.v];
    case 'neg': return -evaluate(node.a, env);
    case 'fn': return FNS[node.f](evaluate(node.a, env));
    case 'bin': {
      const a = evaluate(node.a, env), b = evaluate(node.b, env);
      switch (node.op) {
        case '+': return a + b;
        case '-': return a - b;
        case '*': return a * b;
        case '/': return a / b;
        case '^': return Math.pow(a, b);
      }
    }
  }
}

// Parse and evaluate a constant expression (no free variables
// beyond what env provides).
export function evalIn(src, env = {}, opts = {}) {
  return evaluate(parse(src, Object.keys(env), opts), env);
}

// Write an expression back out as text with the given values filled
// in, the way a person would have to type it.
export function toText(node, env = {}) {
  switch (node.t) {
    case 'num': return String(node.v);
    case 'name': return node.v in env ? `(${env[node.v]})` : node.v;
    case 'neg': return `(-${toText(node.a, env)})`;
    case 'fn': return `${node.f}(${toText(node.a, env)})`;
    case 'bin': return `(${toText(node.a, env)}${node.op}${toText(node.b, env)})`;
  }
}

// ---------- numeric equivalence ----------

// Are two expressions the same function of `vars`, judged by
// sampling? `env` holds the drawn card parameters. The reference may
// use them; the typed answer may not, so a stray letter is an error
// and never quietly means a hidden number. With upToConstant the
// difference only has to be constant, which is how "+ C" is checked.
export function equivalent(refSrc, userSrc, opts = {}) {
  const { vars = [], env = {}, domain = [-3, 3], upToConstant = false,
    rand = Math.random, tol = 1e-6, loose = false } = opts;
  const ref = parse(refSrc, [...vars, ...Object.keys(env)]);
  const user = parse(userSrc, vars, { loose });
  const need = 12;
  const refs = [], diffs = [];
  for (let tries = 0; tries < 120 && refs.length < need; tries++) {
    const point = {};
    for (const v of vars) point[v] = domain[0] + rand() * (domain[1] - domain[0]);
    const r = evaluate(ref, { ...env, ...point });
    if (!Number.isFinite(r)) continue;   // the reference says nothing here
    const u = evaluate(user, point);
    if (!Number.isFinite(u)) return false; // undefined where the answer is fine
    if (!upToConstant && Math.abs(u - r) > tol * Math.max(1, Math.abs(r))) return false;
    refs.push(r);
    diffs.push(u - r);
  }
  if (refs.length < need) return false;  // could not find enough usable points
  if (upToConstant) {
    const mean = diffs.reduce((a, b) => a + b, 0) / diffs.length;
    // scaled by the function itself, so adding a huge constant to a
    // wrong answer cannot hide how wrong it is
    const room = 1e-5 * Math.max(1, ...refs.map(Math.abs)) + 1e-12 * Math.abs(mean);
    return diffs.every(d => Math.abs(d - mean) <= room);
  }
  return true;
}

// Strip a trailing "+ C" (any case) before parsing an
// antiderivative the user typed.
export function stripConstant(src) {
  return src.replace(/[+-]\s*C\s*\.?\s*$/i, '').trim();
}

// ---------- rendering what the parser understood ----------

const TEX_FNS = {
  sin: '\\sin', cos: '\\cos', tan: '\\tan', sec: '\\sec', csc: '\\csc', cot: '\\cot',
  asin: '\\arcsin', acos: '\\arccos', atan: '\\arctan',
  arcsin: '\\arcsin', arccos: '\\arccos', arctan: '\\arctan',
  sinh: '\\sinh', cosh: '\\cosh', tanh: '\\tanh',
  ln: '\\ln', log: '\\ln', log10: '\\log_{10}', log2: '\\log_{2}', exp: '\\exp',
};
const TEX_NAMES = { pi: '\\pi', tau: '\\tau' };

// Precedence: + - (1), * / (2), unary minus (3), ^ (4), atoms (5).
function prec(node) {
  if (node.t === 'bin') return node.op === '^' ? 4 : node.op === '+' || node.op === '-' ? 1 : 2;
  if (node.t === 'neg') return 3;
  return 5;
}

function wrap(node, min) {
  const s = toTex(node);
  return prec(node) < min ? `\\left(${s}\\right)` : s;
}

// AST to LaTeX, so the answer box can echo back the math it read.
export function toTex(node) {
  switch (node.t) {
    case 'num': {
      const [m, x] = String(node.v).split('e');
      return x ? `${m} \\cdot 10^{${Number(x)}}` : m;
    }
    case 'name': return TEX_NAMES[node.v] || node.v;
    case 'neg': return `-${wrap(node.a, 4)}`;
    case 'fn':
      if (node.f === 'sqrt') return `\\sqrt{${toTex(node.a)}}`;
      if (node.f === 'cbrt') return `\\sqrt[3]{${toTex(node.a)}}`;
      if (node.f === 'abs') return `\\left|${toTex(node.a)}\\right|`;
      return `${TEX_FNS[node.f] || `\\operatorname{${node.f}}`}\\left(${toTex(node.a)}\\right)`;
    case 'bin': {
      switch (node.op) {
        case '+': return `${wrap(node.a, 1)} + ${wrap(node.b, 2)}`;
        case '-': return `${wrap(node.a, 1)} - ${wrap(node.b, 2)}`;
        case '/': return `\\frac{${toTex(node.a)}}{${toTex(node.b)}}`;
        case '^': {
          const { a, b } = node;
          if (a.t === 'fn' && TEX_FNS[a.f]) {
            return `${TEX_FNS[a.f]}^{${toTex(b)}}\\left(${toTex(a.a)}\\right)`;
          }
          return `${wrap(a, 5)}^{${toTex(b)}}`;
        }
        case '*': {
          // numbers side by side need a dot; everything else juxtaposes
          const lead = n => (n.t === 'bin' && (n.op === '*' || n.op === '^') ? lead(n.a) : n);
          const dot = lead(node.b).t === 'num';
          return `${wrap(node.a, 2)}${dot ? ' \\cdot ' : '\\,'}${wrap(node.b, 3)}`;
        }
      }
    }
  }
}
