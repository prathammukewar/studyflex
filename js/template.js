// Templates: drawing parameters, filling prompts, checking answers,
// and validating cards. Pure logic; the app and the tests both use it.

import { parse, toText, evalIn, equivalent, stripConstant } from './expr.js';
import { rng, randomSeed } from './rng.js';

// ---------- drawing parameters ----------

// Param specs, in insertion order:
//   {type:'int', min, max, ne:[...]}          integer, optionally excluding values
//   {type:'float', min, max, dp}              rounded to dp decimals (default 1)
//   {type:'pick', from:[...]}                 one record from a list
//   {type:'computed', expr:'a*b'}             derived from earlier params
// The optional template.nonzero list holds expressions that must not
// draw to zero, e.g. 'a*d - b*c'.

export function draw(template, seed) {
  const rand = rng(seed);
  for (let attempt = 0; attempt < 200; attempt++) {
    const params = {};
    for (const [name, spec] of Object.entries(template.params || {})) {
      if (spec.type === 'int') {
        let v, tries = 0;
        do {
          v = spec.min + Math.floor(rand() * (spec.max - spec.min + 1));
          if (tries++ > 500) throw new Error(`param ${name}: every value is excluded`);
        } while (spec.ne && spec.ne.includes(v));
        params[name] = v;
      } else if (spec.type === 'float') {
        const dp = spec.dp ?? 1;
        const v = spec.min + rand() * (spec.max - spec.min);
        params[name] = Number(v.toFixed(dp));
      } else if (spec.type === 'pick') {
        params[name] = spec.from[Math.floor(rand() * spec.from.length)];
      } else if (spec.type === 'computed') {
        params[name] = evalIn(fill(spec.expr, params), flat(params));
      } else {
        throw new Error(`param ${name}: unknown type "${spec.type}"`);
      }
    }
    const ok = (template.nonzero || []).every(ex =>
      Math.abs(evalIn(ex, flat(params))) > 1e-12);
    if (ok) {
      if (template.answer.type === 'cloze') {
        const n = clozeSpans(template.prompt).length;
        params._cloze = Math.floor(rand() * n);
      }
      return params;
    }
  }
  throw new Error(`card "${template.id}": could not satisfy nonzero constraints`);
}

// Draw with a fresh seed, skipping numbers identical to last time so
// the same card never comes back looking the same twice in a row
// (unless it has only one form to show).
export function drawFresh(template, last = '') {
  let out;
  for (let i = 0; i < 12; i++) {
    const seed = randomSeed();
    const params = draw(template, seed);
    out = { seed, params, sig: JSON.stringify(params) };
    if (out.sig !== last) break;
  }
  return out;
}

// Does this card change between reviews? Worth a challenge link if so.
export function varies(template) {
  return Object.keys(template.params || {}).length > 0;
}

// ---------- prose answers (text and cloze cards) ----------

// [[span]] marks in a cloze card's prompt.
export function clozeSpans(text) {
  return [...String(text).matchAll(/\[\[(.+?)\]\]/g)].map(m => m[1]);
}

// Render a cloze prompt hiding one span; the others read as normal prose.
export function renderCloze(text, hideIdx) {
  let i = -1;
  return String(text).replace(/\[\[(.+?)\]\]/g, (m, span) => {
    i++;
    return i === hideIdx ? '______' : span;
  });
}

function normalizeText(s) {
  return String(s).normalize('NFC').toLowerCase()
    .replace(/['’‘"“”]/g, '')
    .replace(/(\d),(?=\d{3}\b)/g, '$1')
    .replace(/[.](?!\d)/g, ' ')
    .replace(/[,;:!?()\-‐‑–—/]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(the|a|an) (?=\S)/, '');
}

// Damerau-Levenshtein, so a swapped pair of letters counts as one
// typo instead of two. Answers are short; the full matrix is fine.
function editDistance(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 3;
  const d = Array.from({ length: a.length + 1 }, (_, i) =>
    Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
  }
  return d[a.length][b.length];
}

// A typed prose answer matches if it equals any accepted form after
// normalization, with a little typo room on longer answers.
export function textMatch(input, accepts) {
  const got = normalizeText(input);
  if (!got) return false;
  return accepts.some(a => {
    const want = normalizeText(a);
    if (got === want) return true;
    const slack = want.length >= 12 ? 2 : want.length >= 6 ? 1 : 0;
    return slack > 0 && editDistance(got, want) <= slack;
  });
}

// pick params are records; flatten q.val style access for the evaluator.
function flat(params) {
  const env = {};
  for (const [k, v] of Object.entries(params)) {
    if (typeof v === 'number') env[k] = v;
  }
  return env;
}

// ---------- substitution ----------

// {{name}} inserts the value and {{q.field}} reaches into a pick record.
//   {{name:+}}  with a leading sign, "+ 3" or "- 3"
//   {{name:c}}  as a coefficient, so 1 disappears; {{name:+c}} does both
//   {{name:p}}  in parentheses if it is negative
//   {{name:/}}  as a reduced fraction in TeX, 1.5 becomes 3/2
//   {{name:~}}  to three significant figures, 0.000012 as 1.2 x 10^-5
// With mark, drawn values come wrapped in MARK characters so the page
// can show which parts of a problem are new this time.
export const MARK = ['\uE000', '\uE001'];

export function fill(text, params, mark = false) {
  const hi = mark ? s => MARK[0] + s + MARK[1] : s => s;
  return String(text).replace(/\{\{(\w+)(?:\.(\w+))?(?::(\+c|[+/~cp]))?\}\}/g,
    (m, name, field, how) => {
      let v = params[name];
      if (v === undefined) throw new Error(`no param "${name}" for ${m}`);
      if (field !== undefined) {
        v = v[field];
        if (v === undefined) throw new Error(`param "${name}" has no field "${field}"`);
      }
      const n = Number(v);
      const coef = x => (x === 1 ? '' : x === -1 ? '-' : hi(fmt(x)));
      if (how === '+') return `${n < 0 ? '-' : '+'} ${hi(fmt(Math.abs(n)))}`;
      if (how === '+c') return `${n < 0 ? '-' : '+'} ${coef(Math.abs(n))}`;
      if (how === 'c') return coef(n);
      if (how === 'p') return n < 0 ? `(${hi(fmt(n))})` : hi(fmt(n));
      if (how === '/') return hi(fracTex(Number(v)));
      if (how === '~') return hi(sigTex(Number(v)));
      return typeof v === 'number' ? hi(fmt(v)) : String(v);
    }).replace(/\b([Aa]) (?=\uE000?(?:8|1[18](?!\d)))/g, '$1n '); // an 8 kg crate, an 11 V battery
}

// p/q with a small bottom, if the number is one; otherwise null.
export function asFraction(x, maxBottom = 400) {
  const sign = x < 0 ? -1 : 1;
  x = Math.abs(x);
  for (let q = 1; q <= maxBottom; q++) {
    const p = Math.round(x * q);
    if (Math.abs(x - p / q) < 1e-9 * Math.max(1, x)) return [sign * p, q];
  }
  return null;
}

function fracTex(x) {
  const f = asFraction(x);
  if (!f) return sigTex(x);
  const [p, q] = f;
  return q === 1 ? String(p) : `${p < 0 ? '-' : ''}\\frac{${Math.abs(p)}}{${q}}`;
}

export function sigTex(x, digits = 3) {
  if (x === 0) return '0';
  const [m, e] = x.toExponential(digits - 1).split('e');
  const n = Number(e);
  if (n < -3 || n > 5) return `${Number(m)} \\times 10^{${n}}`;
  return String(Number(x.toPrecision(digits)));
}

function fmt(n) {
  return Number.isInteger(n) ? String(n) : String(Number(n.toFixed(6)));
}

// ---------- checking ----------

// Returns {ok} on a gradable answer, or {error} when the input could
// not be read. An unreadable answer is never counted as a miss.
// `also` holds answers the person has told this card to accept.
export function check(template, params, input, also = []) {
  const a = template.answer;
  const env = flat(params);
  try {
    if (a.type === 'number') {
      const expected = evalIn(fill(a.expr, params), env);
      const typed = cleanNumber(input);
      if (closeEnough(evalIn(typed), expected, a.tol ?? 1e-3, typed)) return { ok: true };
      if (/%\s*$/.test(input) && closeEnough(evalIn(typed) / 100, expected, a.tol ?? 1e-3)) return { ok: true };
      if (closeEnough(evalIn(typed, {}, { loose: true }), expected, a.tol ?? 1e-3)) return { error: AMBIGUOUS };
      return { ok: false };
    }
    if (a.type === 'expression') {
      const user = cleanAnswer(a.upToConstant ? stripConstant(input) : input);
      if (!user.trim()) return { error: 'Type an expression' };
      const opts = { vars: a.vars, env, domain: a.domain, upToConstant: a.upToConstant };
      const expr = fill(a.expr, params);
      if (equivalent(expr, user, opts)) return { ok: true };
      if (equivalent(expr, user, { ...opts, loose: true })) return { error: AMBIGUOUS };
      return { ok: false };
    }
    if (a.type === 'text') {
      if (!String(input).trim()) return { error: 'Type an answer' };
      return { ok: textMatch(input, [...a.accept, ...also]) };
    }
    if (a.type === 'cloze') {
      if (!String(input).trim()) return { error: 'Type the missing part' };
      const hidden = clozeSpans(fill(template.prompt, params))[params._cloze];
      return { ok: textMatch(input, [hidden, ...(a.accept || []), ...also]) };
    }
    if (a.type === 'choice') {
      return { ok: Number(input) === a.correct };
    }
    if (a.type === 'self' || a.type === 'steps') {
      return { ok: input === 'yes' };
    }
    return { error: `unknown answer type "${a.type}"` };
  } catch (e) {
    if (e.parse) return { error: friendly(e, a) };
    throw e;
  }
}

const AMBIGUOUS = 'Check how that was read, on the line under the box. Put parentheses around the whole exponent or the bottom of the fraction, like e^(3x) or 1/(2x)';

// People write "f'(x) = 18x" or "y = 3". Only the right side is the answer.
export function cleanAnswer(input) {
  const s = String(input);
  return s.slice(Math.max(s.lastIndexOf('='), s.lastIndexOf('≈')) + 1);
}

// Numbers come with units, thousands commas, and "x 10^5".
const UNIT = /([\d)\s])\s*(m\/s(?:\^?2|²|\/s)?|km\/h|rad\/s|[kmµμnpc]?(?:mol|m|s|g|N|J|W|V|A|C|F|H|T|Hz|Pa|L|eV)|atm|M|Ω|ohms?|volts?|amps?|meters?|metres?|seconds?|sec|newtons?|joules?|watts?|degrees?|°[CF]?|K|%)\s*$/;

export function cleanNumber(input) {
  return cleanAnswer(input)
    .replace(UNIT, '$1')
    .replace(/(\d),(?=\d{3}(\D|$))/g, '$1')
    .replace(/(\d)\s*[xX×]\s*(?=10\s*\^)/g, '$1*');
}

// Within tolerance, or a decimal that is right to every place typed:
// 0.33 is a fine way to write one third.
function closeEnough(got, want, tol, typed = '') {
  if (!Number.isFinite(got)) return false;
  if (Math.abs(got - want) <= (want === 0 ? 1e-9 : tol * Math.abs(want))) return true;
  const places = /^\s*-?\d*\.(\d{2,})\s*$/.exec(typed);
  return !!places && Math.abs(got - want) <= 0.5 * 10 ** -places[1].length + 1e-12 && got !== 0;
}

// A parse error is shown to someone mid-problem, so it says what to
// type next and never mentions the card's internal parameter names.
function friendly(e, a) {
  const how = a.type === 'expression'
    ? `Answer in terms of ${(a.vars || ['x']).join(', ')}, like 3x^2 or 2sin(x)`
    : 'Type a number, like 12, 1/2 or 0.5';
  const unknown = /^unknown name "(.+?)"/.exec(e.message);
  if (unknown) return `"${unknown[1]}" can't be read here. ${how}`;
  if (/^(write |missing )/.test(e.message)) return e.message[0].toUpperCase() + e.message.slice(1);
  return `That can't be read as math. ${how}`;
}

// The reference answer, ready to render (display override, else the
// raw expression), with params filled in.
export function referenceText(template, params) {
  const a = template.answer;
  if (a.type === 'text') return a.accept[0];
  if (a.type === 'cloze') return clozeSpans(fill(template.prompt, params))[params._cloze];
  if (a.display) return fill(a.display, params);
  if (a.type === 'choice') return fill(a.options[a.correct], params);
  if (a.type === 'number') {
    const v = evalIn(fill(a.expr, params), flat(params));
    return (a.tol ?? 1e-3) < 5e-3 ? fracTex(v) : sigTex(v);
  }
  if (a.expr) return `\\mathtt{${fill(a.expr, params).replace(/\*/g, '\\cdot ')}}`;
  return '';
}

// Prose answers render as text, math answers render through KaTeX.
export function isProse(template) {
  return template.answer.type === 'text' || template.answer.type === 'cloze';
}

// ---------- validation ----------

// Draw a card many times and make sure its own reference answer
// passes its own checker. The editor runs this on save and the test
// suite runs it over the whole seed deck, so a card that cannot
// grade itself never reaches a session.
export function validate(template) {
  const problems = [];
  const need = ['id', 'name', 'prompt', 'answer'];
  for (const k of need) if (!template[k]) problems.push(`missing ${k}`);
  if (!Array.isArray(template.skills) || !template.skills.length) {
    problems.push('needs at least one skill tag');
  }
  if (problems.length) return problems;

  const a = template.answer;
  for (let seed = 1; seed <= 100; seed++) {
    let params;
    try { params = draw(template, seed); } catch (e) { return [e.message]; }
    try {
      fill(template.prompt, params);
      if (template.solution) fill(template.solution, params);
      for (const h of template.hints || []) fill(h, params);
    } catch (e) { return [e.message]; }
    try {
      if (a.type === 'number') {
        const v = evalIn(fill(a.expr, params), flat(params));
        if (!Number.isFinite(v)) return [`seed ${seed}: answer evaluates to ${v}`];
        const r = check(template, params, String(v));
        if (!r.ok) return [`seed ${seed}: reference answer fails its own check`];
      } else if (a.type === 'expression') {
        const env = flat(params);
        const typed = toText(parse(fill(a.expr, params), [...(a.vars || []), ...Object.keys(env)]), env);
        const r = check(template, params, typed);
        if (r.error) return [`seed ${seed}: ${r.error}`];
        if (!r.ok) return [`seed ${seed}: reference answer fails its own check`];
      } else if (a.type === 'choice') {
        if (!Array.isArray(a.options) || a.options.length < 2) return ['choice needs 2+ options'];
        if (!(a.correct >= 0 && a.correct < a.options.length)) return ['correct index out of range'];
        const filled = a.options.map(o => fill(o, params));
        if (new Set(filled).size !== filled.length) return [`seed ${seed}: duplicate options`];
      } else if (a.type === 'text') {
        if (!Array.isArray(a.accept) || !a.accept.some(s => String(s).trim())) {
          return ['text answer needs an accept list'];
        }
        if (!check(template, params, a.accept[0]).ok) {
          return ['accepted answer fails its own check'];
        }
      } else if (a.type === 'cloze') {
        const spans = clozeSpans(fill(template.prompt, params));
        if (!spans.length) return ['cloze prompt needs at least one [[span]]'];
        if (spans.some(s => !s.trim())) return ['empty [[span]] in cloze prompt'];
        const r = check(template, params, spans[params._cloze]);
        if (!r.ok) return [`seed ${seed}: cloze span fails its own check`];
      } else if (a.type === 'steps') {
        if (!Array.isArray(a.steps) || !a.steps.length) return ['steps answer needs a steps list'];
        if (a.steps.some(s => !String(s).trim())) return ['empty step in steps list'];
        for (const s of a.steps) fill(s, params);
      } else if (a.type !== 'self') {
        return [`unknown answer type "${a.type}"`];
      }
    } catch (e) { return [`seed ${seed}: ${e.message}`]; }
  }
  return problems;
}
