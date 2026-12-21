// Turning what people write into cards: pasted lists, marked-up notes,
// and number problems written with the changing values in braces.

import { parse } from './expr.js';
import { clozeSpans } from './template.js';

export function slug(s) {
  return String(s).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '').slice(0, 40).replace(/-$/, '') || 'card';
}

let n = 0;
export function newId(name) {
  return `my/${slug(name)}-${Date.now().toString(36)}${(n++).toString(36)}`;
}

// ---------- the four kinds of card people write by hand ----------

export function blankCard(written, skills) {
  const text = powers(written);
  const plain = text.replace(/\[\[|\]\]/g, '');
  return { id: newId(plain), name: title(plain), skills, par: 30, prompt: text,
    params: {}, answer: { type: 'cloze' } };
}

export function typedCard(question, accept, skills) {
  return { id: newId(question), name: title(question), skills, par: 25, prompt: powers(question),
    params: {}, answer: plainNumber(accept) || { type: 'text', accept } };
}

// "1/3" should take 0.333 too, so a lone number is checked as a number.
// Whole numbers must match exactly: 1970 is the wrong year.
function plainNumber(accept) {
  const s = accept.length === 1 ? accept[0].replace(/(\d),(?=\d{3}(\D|$))/g, '$1') : '';
  if (!/^-?(0|[1-9]\d*)?(\.\d+|\/[1-9]\d*)?$/.test(s) || !/\d/.test(s) || /^-?\//.test(s)) return null;
  return { type: 'number', expr: s, tol: /^-?\d+$/.test(s) ? 1e-9 : 2e-3, ...(s.includes('.') ? { display: s } : {}) };
}

export function explainCard(question, model, skills) {
  return { id: newId(question), name: title(question), skills, par: 90, prompt: powers(question),
    params: {}, answer: { type: 'self' }, solution: model };
}

const MATH = /(\$\$[^$]+\$\$|\$[^$\s](?:[^$]*[^$\s])?\$)/g;

// "m/s^2" in a sentence reads better as m/s². Math is left alone.
function powers(text) {
  return text.split(MATH).map((part, i) => (i % 2 ? part
    : part.replace(/([a-z])\^([23])(?!\d)/gi, (m, unit, n) => unit + { 2: '²', 3: '³' }[n]))).join('');
}

function title(s) {
  const t = s.replace(/\$+/g, '').replace(/\s+/g, ' ').trim();
  return t.length <= 64 ? t : `${t.slice(0, 61).replace(/\s\S*$/, '')}...`;
}

// "A car at {v=12} m/s brakes at {a=3} m/s^2" plus "v^2/(2a)".
// {v=12} varies around the example, {v=5..20} gives the range, and a
// bare {v} later repeats the same value. If the answer uses x (or any
// one letter that is not a value) it is checked as a formula in x.
export function numberCard({ text, formula, solution = '', name = '', skills }) {
  const params = {};
  const spec = /\{\s*([a-zA-Z]\w*)\s*=\s*(-?\d*\.?\d+)(?:\s*(?:\.\.|to)\s*(-?\d*\.?\d+))?\s*\}/g;
  for (const [, key, a, b] of text.matchAll(spec)) {
    if (['e', 'pi', 'x'].includes(key)) throw new Error(`"${key}" already means something in math. Use another letter for that value`);
    params[key] = range(a, b);
  }
  const names = Object.keys(params);
  if (!names.length) throw new Error('Mark at least one number that can change, like {v=12}');
  if (!String(formula).trim()) throw new Error('Write the answer as a formula, like v^2/(2a)');

  const prompt = powers(swap(text.replace(spec, '{$1}'), names));
  const letter = [...'xtyuzr'].find(c => !names.includes(c) && reads(formula, [...names, c]) && !reads(formula, names));
  if (!letter && !reads(formula, names)) {
    parse(formula, names); // throws with the reason
  }
  const answer = letter
    ? { type: 'expression', expr: formula, vars: [letter] }
    : { type: 'number', expr: formula, tol: 0.01 };
  const label = name || title(text.replace(spec, (m, key, a) => a));
  return {
    id: newId(label), name: label, skills, par: 90, prompt, params, answer,
    ...(solution.trim() ? { solution: swap(solution, names) } : {}),
    src: { text, formula, solution }, // so editing opens the same form
  };
}

function reads(formula, scope) {
  try { parse(formula, scope); return true; } catch { return false; }
}

// Repeat a value with {v}. Inside $math$ the braces stay, so \frac{a}{b}
// still has two groups.
function swap(text, names) {
  const one = (part, math) => part.replace(/\{\s*([a-zA-Z]\w*)\s*\}/g, (m, key) =>
    !names.includes(key) ? m : math ? `{ {{${key}}} }` : `{{${key}}}`);
  return text.split(MATH).map((part, i) => one(part, i % 2 === 1)).join('');
}

function range(a, b) {
  const places = Math.max(...[a, b].map(s => (s?.split('.')[1] || '').length));
  let lo = Number(a), hi = Number(b);
  if (b === undefined) {
    const x = Number(a), step = 10 ** -places;
    lo = x > 0 ? Math.max(step, x / 2) : x * 2;
    hi = x > 0 ? x * 2 : x < 0 ? x / 2 : 10;
    if (places === 0 && hi - lo < 3) hi = lo + 3;
    lo = Number(lo.toFixed(places));
    hi = Number(hi.toFixed(places));
  }
  if (hi <= lo) throw new Error(`The range ${a} to ${b} is backwards`);
  return places === 0
    ? { type: 'int', min: Math.round(lo), max: Math.round(hi) }
    : { type: 'float', min: lo, max: hi, dp: places };
}

// ---------- pasted lists and notes ----------

// Reads four shapes, line by line:
//   a [[marked]] line               a fill-in-the-blank card
//   {{c1::Anki cloze}}              the same
//   term <tab> definition           Quizlet, Anki, spreadsheets, TSV files
//   Q: ... / A: ...                 on one line or two
// For pairs the short side becomes the typed answer. If both sides are
// long, the card shows the first and you grade yourself on the second.
export function parseNotes(raw, skills) {
  const cards = [];
  const lines = raw.replace(/\r/g, '').split('\n');
  const tabs = lines.filter(l => l.includes('\t')).length;
  let question = null;
  for (const line0 of lines) {
    if (/^#(separator|html|tags|columns|notetype|deck|guid)\b/i.test(line0)) continue; // Anki header
    const line = line0.trim();
    if (!line) continue;
    const blank = plain(line.replace(/\{\{c\d+::(.+?)(?:::.*?)?\}\}/g, '[[$1]]'));
    if (clozeSpans(blank).length && !(tabs && line0.includes('\t'))) { cards.push(blankCard(blank, skills)); continue; }
    if (line0.includes('\t')) {
      const cells = line0.split('\t').map(plain).filter(Boolean);
      if (cells.some(c => clozeSpans(c).length)) cards.push(blankCard(cells.find(c => clozeSpans(c).length), skills));
      else if (cells.length >= 2 && !isHeader(cells)) cards.push(pair(cells[0], cells[1], skills));
      continue;
    }
    const q = /^q\s*[:.)]\s*(.+?)(?:\s+a\s*[:.)]\s*(.+))?$/i.exec(line);
    if (q) {
      if (q[2]) cards.push(pair(plain(q[1]), plain(q[2]), skills));
      else question = plain(q[1]);
      continue;
    }
    const a = /^a\s*[:.)]\s*(.+)$/i.exec(line);
    if (a && question) { cards.push(pair(question, plain(a[1]), skills)); question = null; }
  }
  return cards;
}

function isHeader([a, b]) {
  return /^(front|term|question|q)$/i.test(a) && /^(back|definition|answer|a)$/i.test(b);
}

const SHORT = 40;

const ASKS = /\?$|^(explain|describe|why|how|what|when|where|who|which|list|state|define|compare|prove|derive|show|give|name|outline|summarize|discuss)\b/i;

export function pair(front, back, skills) {
  if (back.length <= SHORT) return typedCard(front, answers(back), skills);
  if (front.length <= SHORT && !ASKS.test(front)) return typedCard(back, answers(front), skills);
  return explainCard(front, back, skills);
}

// "helicase; DNA helicase" and "mitosis (M phase)" accept either form.
export function answers(s) {
  const parts = s.split(/\s*(?:;|\s\/\s|\bor\b)\s*/).filter(Boolean);
  const out = parts.length > 1 ? parts : [s];
  const m = /^(.+?)\s*\((.+)\)$/.exec(s);
  if (m) out.push(m[1], m[2]);
  return [...new Set(out)];
}

function plain(html) {
  return html.replace(/^"([\s\S]*)"$/, (m, x) => x.replace(/""/g, '"'))
    .replace(/<br\s*\/?>/gi, ' ').replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    .replace(/\\\((.+?)\\\)/g, '$$$1$').replace(/\\\[(.+?)\\\]/g, '$$$$$1$$$$')
    .replace(/\s+/g, ' ').trim();
}
