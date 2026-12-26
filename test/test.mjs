// Run with: node test/test.mjs
// Everything that is not the page itself: reading answers, the
// schedule, sessions, streaks, links, sync, and every built-in card.

import { evalIn, parse, equivalent, stripConstant, toTex } from '../js/expr.js';
import * as fsrs from '../js/fsrs.js';
import { DAY, dayNum, dayOf, keyToNum, dayKey, noonOf } from '../js/time.js';
import { draw, drawFresh, fill, check, validate, textMatch, clozeSpans, renderCloze, referenceText, sigTex, MARK } from '../js/template.js';
import { defaultState, hydrate, load, save, KEY, exportJSON, importJSON, rebuildSrs, clearPastExams, shareEncode, shareDecode, deckOn, setDeckOn, deckLabel } from '../js/store.js';
import { Session, buildQueue, planNew, gradeFor, previewGrades, interleave, activeEntries, MAX_PRACTICE_MISSES } from '../js/session.js';
import { applyFreezes, streakNow, earnFreezes, longestStreak, newBadges, earnedBadges, examForecast, recallRate, BADGES, FREEZE_CAP } from '../js/gamify.js';
import { docOf, mergeDocs, applyDoc, stable, deleteCard, removeLogs, mergeTab } from '../js/doc.js';
import { numberCard, parseNotes, pair, answers, blankCard, typedCard } from '../js/builder.js';
import { createSync, SETUP_SQL } from '../js/sync.js';
import { pairs, path } from '../js/ui/roll.js';
import { DECKS } from '../js/decks/index.js';
import { verifyDecks } from './decks.mjs';
import { startMock } from './mock-supabase.mjs';

let passed = 0, failed = 0;
function ok(cond, name) {
  if (cond) passed++;
  else { failed++; console.error(`FAIL  ${name}`); }
}
const same = (a, b, name) => ok(JSON.stringify(a) === JSON.stringify(b), `${name} (got ${JSON.stringify(a)}, wanted ${JSON.stringify(b)})`);
const near = (a, b, name, tol = 1e-9) => ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${name} (got ${a}, wanted ${b})`);
function throws(fn, name) {
  try { fn(); } catch { passed++; return; }
  failed++;
  console.error(`FAIL  ${name} (nothing thrown)`);
}
const card = id => DECKS.flatMap(d => d.templates).find(t => t.id === id);
const fresh = (on = []) => { const s = hydrate(null, DECKS); for (const id of on) setDeckOn(s, id, true, DECKS); return s; };

// ---------- reading what people type ----------

near(evalIn('2+3*4'), 14, 'precedence');
near(evalIn('2^3^2'), 512, 'powers group to the right');
near(evalIn('-3^2'), -9, 'the minus sign waits for the power');
near(evalIn('(x+1)(x-1)', { x: 4 }), 15, 'side by side means times');
near(evalIn('2e3'), 2000, 'scientific notation');
near(evalIn('√2/2'), Math.SQRT1_2, 'root sign');
near(evalIn('\\frac{1}{2} + \\sqrt{9}'), 3.5, 'simple LaTeX');
throws(() => parse('3 + '), 'dangling operator');
throws(() => parse('y + 1', ['x']), 'unknown letters');
throws(() => parse('sin()'), 'function with nothing inside');

{
  const reads = [
    ['a*cos(a*x)', '5 cos 5x'], ['a*cos(a*x)', '5Cos(5X)'], ['a/cos(a*x)^2', '5sec^2(5x)', [-0.25, 0.25]],
    ['x*sin(3*x)/3', 'xsin(3x)/3'], ['12*x^3', '12x³'], ['12*x^3', '3·4·x^3'], ['12*x^3', '12x^{3}'],
    ['sin(x)*cos(x)', 'sin x cos x'], ['atan(x)', 'tan^-1(x)'], ['ln(x)/a', 'ln|x|/5'], ['e^(2*x)*x', 'xe^(2x)'],
    ['1/(2*x)', '1/(2x)'], ['sqrt(x)', '√x'], ['x^2', 'x²'], ['2*ln(x)', 'ln(x^2)'],
  ];
  for (const [ref, typed, domain] of reads) {
    ok(equivalent(ref, typed, { vars: ['x'], env: { a: 5 }, ...(domain ? { domain } : {}) }), `"${typed}" reads as ${ref}`);
  }
  ok(!equivalent('a*cos(a*x)', 'cos(5x)', { vars: ['x'], env: { a: 5 } }), 'a missing factor is caught');
  ok(equivalent('sin(a*x)/a', 'sin(5x)/5 + 7', { vars: ['x'], env: { a: 5 }, upToConstant: true }), 'any constant is fine on an integral');
  ok(!equivalent('sin(a*x)/a', 'x + 10^9', { vars: ['x'], env: { a: 5 }, upToConstant: true }), 'a huge constant does not hide a wrong answer');
  throws(() => equivalent('a*x', 'a*x', { vars: ['x'], env: { a: 5 } }), 'typing a hidden value name is an error');
  same(stripConstant('sin(x)/2 + C'), 'sin(x)/2', 'strip + C');
}

{
  const p = { a: 3, n: 4, an: 12, nm1: 3 }, power = card('calc1/power-rule');
  ok(check(power, p, "f'(x) = 12x^3").ok, 'an "f\'(x) =" in front is fine');
  same(check(power, p, '12x^2'), { ok: false }, 'a wrong exponent is wrong');
  const idk = check(power, p, 'idk').error;
  ok(idk && !idk.includes('nm1') && idk.includes('terms of x'), 'errors say what to type and hide the card\'s insides');
  const e3 = { id: 'x', prompt: 'p', params: {}, answer: { type: 'expression', expr: 'e^(3*x)', vars: ['x'] } };
  ok(check(e3, {}, 'e^3x').error?.includes('parentheses'), 'e^3x asks for parentheses instead of counting as a miss');
  same(check(e3, {}, 'e^2x'), { ok: false }, 'e^2x is just wrong');

  const num = (expr, tol) => ({ id: 'x', prompt: 'p', params: {}, answer: { type: 'number', expr, ...(tol ? { tol } : {}) } });
  const takes = (tpl, s) => check(tpl, {}, s).ok === true;
  for (const s of ['1/3', '0.33', '.333', 'x = 1/3', '0.3333']) ok(takes(num('1/3'), s), `one third as "${s}"`);
  for (const s of ['0.3', '0.34', '0.32', '3']) ok(!takes(num('1/3'), s), `one third is not "${s}"`);
  ok(!takes(num('0.04'), '0.041'), 'small answers are not waved through');
  for (const s of ['3.6e5', '3.6 x 10^5', '360,000 N/C'.replace(' N/C', ' N'), '360000']) ok(takes(num('360000', 0.02), s), `360000 as "${s}"`);
  for (const s of ['12 m/s', '12m/s', '12 m/s^2', '12 kg', '12 Ω', '12 °C']) ok(takes(num('12'), s), `units are ignored in "${s}"`);
  ok(takes(num('0.25'), '25%') && takes(num('25'), '25%'), 'percents either way');
  ok(check(num('1/(2*pi)'), {}, '1/2pi').error, '1/2pi asks for parentheses');

  ok(textMatch('Helicase', ['helicase']) && textMatch('the helicase.', ['Helicase']), 'case, articles and full stops do not matter');
  ok(textMatch('retreival', ['retrieval']) && textMatch('twenty-five', ['twenty five']), 'one typo and hyphens are forgiven');
  ok(!textMatch('polymerase', ['helicase']) && !textMatch('cat', ['car']) && !textMatch('', ['x']), 'wrong words are wrong');
  ok(textMatch('1,984', ['1984']) && !textMatch('3.5', ['35']), 'numbers inside text answers');
  const t = typedCard('What unzips DNA?', ['helicase'], ['bio']);
  ok(!check(t, {}, 'DNA helicase enzyme').ok && check(t, {}, 'DNA helicase enzyme', ['dna helicase enzyme']).ok, 'an answer you told the card to accept');
}

{
  const tex = s => toTex(parse(s, ['x']));
  same(tex('12x^3'), '12\\,x^{3}', 'echo of a power');
  same(tex('sqrt(2)/2'), '\\frac{\\sqrt{2}}{2}', 'echo of a root in a fraction');
  same(tex('5sec^2(5x)'), '5\\,\\sec^{2}\\left(5\\,x\\right)', 'echo of a squared secant');
  same(tex('2*3'), '2 \\cdot 3', 'echo of two numbers');
  same(tex('(x+1)^2'), '\\left(x + 1\\right)^{2}', 'echo keeps the parentheses that matter');
}

// ---------- cards ----------

{
  same(fill('x {{a:+}} {{a:+c}}y {{b:c}}z {{b:p}}', { a: 1, b: -1 }), 'x + 1 + y -z (-1)', 'signs and coefficients');
  same(fill('{{v:/}} {{w:/}}', { v: -1.5, w: 4 }), '-\\frac{3}{2} 4', 'fractions');
  same([sigTex(0.0000123), sigTex(1234.5), sigTex(9.9999)], ['1.23 \\times 10^{-5}', '1230', '10'], 'three figures');
  same(fill('a {{m}} kg box and a {{n}} kg box', { m: 8, n: 18 }), 'an 8 kg box and an 18 kg box', 'a or an');
  same(fill('a {{m}} kg box', { m: 1.8 }), 'a 1.8 kg box', 'a or an, decimals');
  ok(fill('{{a}}', { a: 3 }, true) === `${MARK[0]}3${MARK[1]}`, 'drawn values can be marked');
  throws(() => draw({ id: 'x', params: { a: { type: 'int', min: 1, max: 1, ne: [1] } }, answer: { type: 'number' } }, 1), 'an impossible range is an error and not a hang');

  let repeats = 0;
  for (const id of ['calc1/chain-sin', 'techniques/roediger-karpicke']) {
    for (let i = 0, last = ''; i < 60; i++) { const d = drawFresh(card(id), last); if (d.sig === last) repeats++; last = d.sig; }
  }
  same(repeats, 0, 'a card never shows the same form twice in a row');
  const text = 'The [[spacing]] effect beats [[cramming]].';
  same([renderCloze(text, 1), clozeSpans(text).length], ['The spacing effect beats ______.', 2], 'blanks');
}

{
  const c = numberCard({ text: 'A bike at {v=12} m/s brakes at {a=3} m/s². How far?', formula: 'v^2/(2a)', skills: ['k'] });
  same([validate(c).length, c.params.v, c.answer.type], [0, { type: 'int', min: 6, max: 24 }, 'number'], 'a number problem from plain text');
  const d = draw(c, 5);
  ok(check(c, d, String(d.v ** 2 / (2 * d.a))).ok, 'and it checks answers');
  const f = numberCard({ text: 'Differentiate ${a=3}x^{n=2..6}$', formula: 'a*n*x^(n-1)', skills: ['k'] });
  same([validate(f).length, f.answer.vars, f.params.n], [0, ['x'], { type: 'int', min: 2, max: 6 }], 'a formula answer and an explicit range');
  same(numberCard({ text: 'mu is {m=0.25}', formula: 'm', skills: ['k'] }).params.m, { type: 'float', min: 0.13, max: 0.5, dp: 2 }, 'decimals keep their places');
  ok(numberCard({ text: 'It slows at {a=3} m/s^2 along $x^2$', formula: 'a', skills: ['k'] }).prompt === 'It slows at {{a}} m/s² along $x^2$', 'units in a sentence get a real exponent');
  const third = typedCard('What is $\\int_0^1 x^2 dx$?', ['1/3'], ['k']), year = typedCard('Moon landing?', ['1969'], ['k']);
  ok(check(third, {}, '1/3').ok && check(third, {}, '0.333').ok && check(third, {}, '2/6').ok && !check(third, {}, '0.3').ok, 'a typed fraction is checked as a number');
  ok(check(year, {}, '1969').ok && !check(year, {}, '1970').ok && !check(year, {}, '1968').ok, 'a year has to be exact');
  same([validate(third), validate(year), validate(typedCard('pi to two places', ['3.14'], ['k']))], [[], [], []], 'and those cards validate');
  same(['007', '50%', 'June 1969', '1/0', '-', '.'].map(x => typedCard('q', [x], ['k']).answer.type), Array(6).fill('text'), 'everything else stays words');
  throws(() => numberCard({ text: 'no numbers', formula: '2', skills: [] }), 'needs something that changes');
  throws(() => numberCard({ text: '{v=3}', formula: 'v*w', skills: [] }), 'a formula with an unknown value');

  const notes = parseNotes('#separator:tab\nFront\tBack\nhelicase\tThe enzyme that unwinds the double helix at the fork\nYear of the moon landing?\t1969\nThe [[mitochondria]] makes [[ATP]]\n{{c1::Osmosis::hint}} moves water\nQ: Capital of France?\nA: Paris\njust a sentence\n"Say ""hi"""\tgreeting', ['n']);
  same(notes.map(c => [c.answer.type, c.answer.accept?.[0]]), [['text', 'helicase'], ['number', undefined], ['cloze', undefined], ['cloze', undefined], ['text', 'Paris'], ['text', 'greeting']], 'pasted lists: Quizlet, Anki, Q and A, marked lines');
  same(pair('Explain the whole of photosynthesis', 'A long explanation that nobody would want to type out word for word', []).answer.type, 'self', 'long answers are graded by you');
  same(answers('mitosis (M phase)'), ['mitosis (M phase)', 'mitosis', 'M phase'], 'either form of an answer');
}

for (const deck of DECKS) {
  ok(deck.name && deck.about, `${deck.id} has a name and a line about it`);
  for (const tpl of deck.templates) {
    const problems = validate(tpl);
    ok(!problems.length, `${tpl.id}: ${problems.join('; ')}`);
    ok(tpl.id.startsWith(`${deck.id}/`), `${tpl.id} belongs to its deck`);
    ok(tpl.hints?.length && tpl.solution, `${tpl.id} has a hint and a solution`);
    ok(tpl.par >= 10 && tpl.par <= 300, `${tpl.id} par time`);
    const shown = [1, 2, 3].flatMap(seed => { const p = draw(tpl, seed); return [tpl.prompt, tpl.solution, ...tpl.hints, ...(tpl.answer.steps || [])].map(t => fill(t, p)); });
    ok(shown.every(t => (t.match(/\$/g) || []).length % 2 === 0), `${tpl.id} has a stray dollar sign`);
    ok(shown.every(t => !/NaN|undefined|Infinity/.test(t)), `${tpl.id} shows a broken value`);
    ok(shown.every(t => !/[—–]/.test(t)), `${tpl.id} has a long dash`);
    ok(shown.every(t => t.replace(/\$\$[^$]+\$\$/g, '').split('$').every((part, i) => i % 2 === 0 || !/^\s|\s$/.test(part))), `${tpl.id} has a space just inside a dollar sign`);
    if (tpl.answer.type === 'number' || tpl.answer.type === 'expression') ok(!/undefined|NaN/.test(referenceText(tpl, draw(tpl, 9))), `${tpl.id} reference answer`);
  }
}
same(new Set(DECKS.flatMap(d => d.templates.map(t => t.id))).size, DECKS.reduce((n, d) => n + d.templates.length, 0), 'card ids are unique');
ok(verifyDecks(ok) > 150, 'most cards were worked out a second way');

// ---------- days ----------

{
  const at = s => Date.parse(s);
  same([dayOf(at('2026-02-01T18:00')), dayOf(at('2026-02-02T03:59')), dayOf(at('2026-02-02T04:01'))], ['2026-02-01', '2026-02-01', '2026-02-02'], 'a day ends at four in the morning');
  same(dayKey(keyToNum('2026-03-08')), '2026-03-08', 'day keys round trip');
  same([1, 2, 3, 4].map(i => dayOf(noonOf(keyToNum('2026-03-06') + i))), ['2026-03-07', '2026-03-08', '2026-03-09', '2026-03-10'], 'clock changes do not skip a day');
}

// ---------- schedule ----------

const T0 = Date.parse('2026-01-10T21:00');
{
  const s = fsrs.schedule(fsrs.newState(), fsrs.GOOD, T0);
  near(s.stability, 3.7145, 'first Good uses the published weight', 1e-6);
  near(fsrs.retrievability(s, s.due), 0.9, 'recall at the due date is the target', 0.01);
  const by = [1, 2, 3, 4].map(g => fsrs.schedule(s, g, s.due).stability);
  ok(by[0] < by[1] && by[1] < by[2] && by[2] < by[3], 'better grades mean longer memory');
  ok(by[0] <= s.stability && fsrs.schedule(s, 1, s.due).lapses === 1, 'a lapse never helps');
  ok(fsrs.isDue(s, s.due - 13 * 3600000), 'due at nine at night means due that morning');
  ok(!fsrs.isDue(s, s.due - 26 * 3600000), 'and not the day before');

  const exam = Date.parse('2026-01-20T23:59');
  const caps = [0, 1, 2].map(k => dayOf(fsrs.capForExam(T0 + 40 * DAY, T0, exam, k)));
  same(caps, ['2026-01-19', '2026-01-18', '2026-01-17'], 'the last look lands in the three days before an exam');
  same(fsrs.capForExam(T0 + 3 * DAY, T0, exam), T0 + 3 * DAY, 'cards due sooner are left alone');
  const eve = Date.parse('2026-01-19T20:00');
  same(fsrs.capForExam(eve + 5 * DAY, eve, exam), eve + 5 * DAY, 'nothing is forced onto exam day itself');
}

// ---------- sessions ----------

{
  const s = fresh(['calc1']);
  same(buildQueue(s, DECKS, T0).queue.length, 5, 'five new cards on day one');
  const session = new Session(s, DECKS, T0);
  const first = session.current.entry.tpl.id;
  same(session.answer(false, 30000, 0, 1, T0), { leech: false, letGo: false }, 'a miss');
  same(session.remaining, 5, 'a miss comes back this session');
  const before = JSON.stringify([session.items.map(i => i.entry.tpl.id), s.logs.length]);
  session.answer(true, 20000, 0, 3, T0);
  session.undo();
  same(JSON.stringify([session.items.map(i => i.entry.tpl.id), s.logs.length]), before, 'undo puts the queue and log back');
  ok(!session.canUndo && session.undo() === null, 'one undo per answer');
  while (session.current.entry.tpl.id !== first) session.answer(true, 20000, 0, 3, T0);
  ok(session.current.graded, 'the miss returns as practice');
  session.answer(true, 9000, 0, 3, T0);
  ok(session.canUndo, 'practice answers can be undone too');
  session.undo();
  ok(session.current.entry.tpl.id === first && session.current.graded, 'and come back as practice');
  while (session.current) session.answer(true, 9000, 0, 3, T0);
  const sum = session.summary();
  same([sum.answered, sum.right, sum.missed.length, sum.practice], [5, 4, 1, 1], 'summary');
  same(buildQueue(s, DECKS, T0).queue.length, 0, 'the daily new cards are spent');
  same(s.logs.filter(l => l.n).length, 5, 'first meetings are marked');

  // the core loop: study at nine, come back earlier the next evening
  const next = T0 + 21 * 3600000;
  ok(buildQueue(s, DECKS, next).due.some(e => e.tpl.id === first), 'yesterday\'s miss is waiting three hours before the exact time');
}
{
  const s = fresh(['mech1']);
  s.settings.newPerDay = 1;
  const session = new Session(s, DECKS, T0);
  let r;
  for (let i = 0; i <= MAX_PRACTICE_MISSES; i++) r = session.answer(false, 5000, 0, 1, T0);
  ok(r.letGo && session.remaining === 0, 'after three misses a card waits for tomorrow');
  const over = new Session(fresh(['mech1']), DECKS, T0);
  over.answer(true, 5000, 0, 1, T0);
  same(over.remaining, 4, 'marking a right answer Again does not make it a miss');
}
{
  same([gradeFor(false, 1, 0, 60), gradeFor(true, 20000, 1, 60), gradeFor(true, 120000, 0, 60), gradeFor(true, 20000, 0, 60), gradeFor(true, 20000, 0, 60, true), gradeFor(true, 45000, 0, 60)], [1, 2, 2, 4, 3, 3], 'grades from what happened');
  const mk = (id, skill) => ({ tpl: { id, skills: [skill] } });
  same(interleave([mk(1, 'a'), mk(2, 'a'), mk(3, 'a'), mk(4, 'b'), mk(5, 'b'), mk(6, 'c')]).map(e => e.tpl.skills[0]).join(''), 'abcaba', 'skills take turns');

  // your own new cards are not stuck behind the built-in decks
  const s = fresh(['calc1', 'mech1']);
  for (let i = 0; i < 3; i++) { const c = typedCard(`q${i}`, ['a'], ['bio']); s.templates[c.id] = { tpl: c, deckId: 'bio', custom: true, suspended: false, srs: fsrs.newState(), at: 1 }; }
  same(planNew(s, DECKS, T0).picks.map(e => e.deckId), ['bio', 'calc1', 'mech1', 'bio', 'calc1'], 'new cards take turns between decks, yours first');
  ok(new Session(s, DECKS, T0, { deckId: 'bio' }).items.every(i => i.entry.deckId === 'bio'), 'one deck on its own');
  same(new Session(s, DECKS, T0, { ids: Object.keys(s.templates).filter(id => id.startsWith('my/')) }).remaining, 3, 'exactly the cards just added');
  const drill = new Session(s, DECKS, T0, { skill: 'chain rule' });
  ok(drill.remaining === 8 && drill.items.every(i => i.graded), 'a skill drill goes round again with new numbers');
  drill.answer(true, 5000, 0, 3, T0);
  ok(s.logs.every(l => l.practice), 'and never touches the schedule');
  const fixed = new Session(s, DECKS, T0, { fixed: { entry: s.templates['calc1/chain-sin'], seed: 7 } });
  const n = s.logs.length;
  fixed.answer(false, 5000, 0, 1, T0);
  ok(fixed.remaining === 0 && s.logs.length === n, 'a challenge leaves no trace');
}
{
  // an exam sets the pace
  const s = fresh(['mech1']);
  s.settings.exams = { mech1: Date.parse('2026-01-16T23:59') }; // six days out, 17 cards
  same([planNew(s, DECKS, T0).pace.mech1, planNew(s, DECKS, T0).picks.length], [4, 5], 'pace needed to see every card in time');
  s.settings.exams.mech1 = Date.parse('2026-01-13T23:59');
  same(planNew(s, DECKS, T0).picks.length, 9, 'a close exam raises the daily number');
  const session = new Session(s, DECKS, T0, { cap: 4 });
  for (let i = 0; i < 4; i++) session.answer(true, 1000, 0, 4, T0);
  same(planNew(s, DECKS, T0).picks.length, 5, 'and the pace holds through the day');
  const last = Object.values(s.templates).filter(e => e.srs.reps).map(e => dayOf(e.srs.due));
  ok(last.every(d => d >= '2026-01-11' && d <= '2026-01-12'), `everything seen comes back before the exam (${last})`);
  const f = examForecast(s, DECKS, T0)[0];
  ok(f.days === 3 && f.total === 17 && f.unseen === 13 && f.right > 3.5 && f.right <= 4, 'the forecast counts unseen cards as wrong');
  const day = Date.parse('2026-01-13T09:00');
  same(examForecast(s, DECKS, day)[0].days, 0, 'exam day is day zero');
  same(clearPastExams(s, day), [], 'an exam today is not over');
  const due = s.templates[session.done[0].entry.tpl.id];
  same(clearPastExams(s, day + DAY), ['mech1'], 'an exam yesterday is');
  ok(dayOf(due.srs.due) > '2026-01-20', 'and its cards go back to their normal dates');
  s.settings.exams = { mech1: Date.parse('2026-01-15T23:59') };
  rebuildSrs(s);
  ok(dayOf(due.srs.due) <= '2026-01-14', 'setting a date pulls in cards that were already scheduled');
  const back = previewGrades(s, s.templates['mech1/pendulum'], T0);
  ok(back.length === 4 && back[0] === 1 && back[3] <= 4, 'days until each grade brings a card back');
}

// ---------- streaks and badges ----------

{
  const day = n => Date.parse('2026-05-01T12:00') + n * DAY;
  const on = days => ({ ...fresh(), logs: days.map(n => ({ t: day(n), id: 'x', ok: true, grade: 3, k: String(n) })) });
  let s = on([0, 1, 2, 3, 4, 5, 6]);
  same([streakNow(s, day(6)), streakNow(s, day(7)), streakNow(s, day(8))], [7, 7, 0], 'a streak lasts until a whole day is missed');
  same([earnFreezes(s, 7), earnFreezes(s, 7)], [1, 0], 'a week earns one freeze, once');
  same([applyFreezes(s, day(8)), s.gamify.freezes, streakNow(s, day(8))], [1, 0, 8], 'a freeze covers a missed day');
  s = on([0, 1, 2]);
  same([applyFreezes(s, day(4)), streakNow(s, day(4))], [0, 0], 'no freeze, no rescue');
  s = on([0, 1, 2, 3, 4, 5, 6]);
  earnFreezes(s, 7);
  same([applyFreezes(s, day(11)), s.gamify.freezes], [0, 1], 'a freeze is not wasted on a gap it cannot cover');
  s = on([0, 1, 2, 3]);
  s.gamify.frozenDays = ['2026-05-02'];
  same(longestStreak(s), 4, 'a day that is both frozen and reviewed counts once');
  same(streakNow(on([0, 1]), Date.parse('2026-05-03T01:30')), 2, 'half past one at night still counts for the evening');
  ok(FREEZE_CAP <= 3, 'the freeze bank stays small');

  s = fresh();
  for (let d = 0; d < 7; d++) for (let i = 0; i < 15; i++) s.logs.push({ t: day(d) + i * 60000, id: `c${i}`, ok: true, grade: 3, k: `${d}-${i}` });
  s.logs.push({ t: day(6), lock: 55, k: 'l' }, { t: day(6), practice: 1, id: 'dump', dump: 1, k: 'd' });
  const got = earnedBadges(s);
  for (const id of ['day-one', 'streak-3', 'streak-7', 'reviews-100', 'clean-sweep', 'deep-work', 'brain-dump']) ok(got.includes(id), `badge ${id}`);
  ok(!got.includes('streak-30') && newBadges(s).length === got.length && newBadges(s).length === 0, 'badges are announced once');
  same(new Set(BADGES.map(b => b.id)).size, BADGES.length, 'badge ids are unique');
  same(recallRate(s), { n: 100, rate: 1 }, 'recall rate');
  same(recallRate(on([1, 2])), null, 'recall rate waits for enough reviews');
}

// ---------- saving ----------

{
  const box = {};
  const storage = { getItem: k => box[k] ?? null, setItem: (k, v) => { box[k] = v; } };
  let s = load(DECKS, storage);
  save(s, storage);
  ok(box[KEY].length < 1500, 'untouched built-in cards take no space');
  s.settings.decksOn = ['calc1'];
  new Session(s, DECKS, T0).answer(true, 1000, 0, 3, T0);
  save(s, storage);
  const again = load(DECKS, storage);
  same(Object.values(again.templates).filter(e => e.srs.reps).length, 1, 'scheduling survives a reload');
  ok(again.templates['calc1/power-rule'].tpl === card('calc1/power-rule'), 'card text comes from the deck file');

  box[KEY] = '{broken';
  s = load(DECKS, storage);
  ok(s.logs.length === 0 && box[`${KEY}-unreadable`] === '{broken', 'unreadable data is set aside and not lost');

  // people who used the app before decks were opt-in
  const old = { version: 1, settings: { newPerDay: 5, decksOff: ['calc1'] }, templates: {}, logs: [{ t: T0, id: 'mech1/centripetal', grade: 3, ok: true }] };
  s = hydrate(structuredClone(old), DECKS);
  same(s.settings.decksOn, ['techniques', 'mech1'], 'the decks someone had on stay on, and new ones stay off');
  ok(s.logs[0].k, 'old log rows get a key');
  same(hydrate({ version: 1, settings: {}, templates: {}, logs: [] }, DECKS).settings.decksOn, [], 'someone who never started gets to choose');

  s = fresh(['calc1']);
  s.settings.apiKey = 'sk-ant-secret';
  ok(!exportJSON(s).includes('sk-ant-secret'), 'backups leave the API key out');
  ok(importJSON(exportJSON(s), DECKS).settings.decksOn[0] === 'calc1', 'backups restore');
  throws(() => importJSON('{"a":1}', DECKS), 'other files are refused');
  setDeckOn(s, 'mech1', true, DECKS);
  setDeckOn(s, 'bio', false, DECKS);
  same([deckOn(s, 'mech1', DECKS), deckOn(s, 'bio', DECKS), deckOn(s, 'other', DECKS), deckOn(s, 'em1', DECKS)], [true, false, true, false], 'switching decks on and off');
  s.settings.deckNames.bio = '7.012 Biology';
  same([deckLabel(s, 'bio', DECKS), deckLabel(s, 'notes', DECKS), deckLabel(s, 'em1', DECKS)], ['7.012 Biology', 'My notes', 'Electricity and magnetism'], 'every deck has its own name');

  const cards = [blankCard('The [[Krebs]] cycle', ['bio']), numberCard({ text: '{v=3} é', formula: 'v', skills: ['a'] })];
  const link = shareDecode(shareEncode(cards, '7.012'));
  same([link.name, link.templates], ['7.012', cards], 'a deck link carries its name and cards');
  throws(() => shareDecode('not-base64!!!'), 'broken links are refused');
}

// ---------- two copies of the app ----------

{
  const own = (s, name, at) => { const c = typedCard(name, ['a'], ['bio']); s.templates[c.id] = { tpl: c, deckId: 'notes', custom: true, suspended: false, srs: fsrs.newState(), at }; return c.id; };
  const a = fresh(), b = fresh();
  const x = own(a, 'from the laptop', 10);
  b.settings.theme = 'dark';
  b.settings.at = 99;
  const m1 = mergeDocs(docOf(a), docOf(b)), m2 = mergeDocs(docOf(b), docOf(a));
  same(stable(m1), stable(m2), 'merging gives the same result from either side');
  ok(m1.cards[x] && m1.settings.theme === 'dark', 'a theme change does not erase cards added elsewhere');
  applyDoc(b, m1, DECKS);
  ok(b.templates[x], 'the card arrives');
  deleteCard(b, x);
  applyDoc(a, mergeDocs(docOf(a), docOf(b)), DECKS);
  ok(!a.templates[x], 'a deletion spreads');
  const entry = a.templates['calc1/power-rule'];
  Object.assign(entry, { custom: true, at: 50, tpl: { ...entry.tpl, name: 'Mine' } });
  applyDoc(b, mergeDocs(docOf(a), docOf(b)), DECKS);
  same(b.templates['calc1/power-rule'].tpl.name, 'Mine', 'an edited built-in card spreads');
  a.removed['calc1/power-rule'] = Date.now();
  applyDoc(a, mergeDocs(docOf(a), docOf(b)), DECKS);
  ok(a.templates['calc1/power-rule'].tpl.name === 'Power rule' && !a.templates['calc1/power-rule'].custom, 'and resetting it brings the original back');

  // two tabs: a review in one, then a save from the other
  const tab1 = fresh(['calc1']), tab2 = fresh(['calc1']);
  new Session(tab1, DECKS, T0).answer(true, 1000, 0, 3, T0);
  mergeTab(tab2, tab1, DECKS);
  same([tab2.logs.length, tab2.templates['calc1/power-rule'].srs.reps], [1, 1], 'an older tab takes in what a newer one saved');
}

// ---------- sync ----------

{
  const mock = await startMock();
  const device = () => { let meta = {}; return createSync({ url: mock.url, anonKey: 'sb_publishable_x', meta: { load: () => meta, save: m => { meta = m; } } }); };
  const A = fresh(['calc1']), B = fresh(), syncA = device(), syncB = device();
  const session = new Session(A, DECKS, T0);
  for (let i = 0; i < 3; i++) session.answer(true, 20000, 0, 3, T0 + i * 60000);
  same(await syncA.signUp('p@x.edu', 'hunter22'), 'p@x.edu', 'sign up');
  same((await syncA.sync(A, DECKS)).pushed, 3, 'reviews go up');
  await syncB.signIn('p@x.edu', 'hunter22');
  const r = await syncB.sync(B, DECKS);
  rebuildSrs(B);
  {
    // a phone that already picked a deck joins the laptop's account
    const P = fresh(['algebra']), syncP = device();
    P.settings.newPerDay = 1;
    A.settings.exams = { calc1: T0 + 9e8 };
    A.settings.newPerDay = 7;
    A.settings.at = Date.now();
    await syncA.sync(A, DECKS);
    P.settings.at = Date.now() + 1000;
    await syncP.signIn('p@x.edu', 'hunter22');
    await syncP.sync(P, DECKS);
    same([P.settings.decksOn, P.settings.newPerDay, !!P.settings.exams.calc1], [['algebra', 'calc1'], 7, true], 'a new device adds its decks and takes the rest from the account');
    await syncA.sync(A, DECKS);
    same([A.settings.decksOn, A.settings.newPerDay, !!A.settings.exams.calc1], [['algebra', 'calc1'], 7, true], 'and the first device keeps everything');
    const x = docOf(A), y = docOf(P);
    x.settings = { ...x.settings, deckNames: { mine: 'Biology' }, at: 5 };
    y.settings = { ...y.settings, deckNames: {}, at: 6 };
    same(mergeDocs(x, y).settings.deckNames, { mine: 'Biology' }, 'a later change elsewhere cannot lose a deck name');
  }
  const id = A.logs[0].id;
  same([r.pulled, B.settings.decksOn], [3, ['calc1']], 'and come down on a second device, with its settings');
  same(B.templates[id].srs, A.templates[id].srs, 'memory state comes out identical');

  mock.calls.length = 0;
  await syncA.sync(A, DECKS);
  same(mock.calls.filter(c => c.startsWith('POST')), [], 'with nothing new, nothing is written');

  // what used to lose data: cards added on one device, anything at all changed on the other
  const c = typedCard('added on the laptop', ['a'], ['bio']);
  A.templates[c.id] = { tpl: c, deckId: 'notes', custom: true, suspended: false, srs: fsrs.newState(), at: Date.now() };
  await syncA.sync(A, DECKS);
  B.settings.theme = 'dark';
  B.settings.at = Date.now() + 1000;
  await syncB.sync(B, DECKS);
  await syncA.sync(A, DECKS);
  ok(A.templates[c.id] && B.templates[c.id] && A.settings.theme === 'dark', 'both changes survive on both devices');

  removeLogs(A, [A.logs[2]]);
  await syncA.sync(A, DECKS);
  await syncB.sync(B, DECKS);
  same(B.logs.filter(l => l.id).length, 2, 'an undone review disappears from the other device');
  same((await syncB.sync(B, DECKS)).pulled, 0, 'and stays gone');

  // a long history does not stop at the first thousand rows
  for (let i = 0; i < 2300; i++) A.logs.push({ t: T0 + i, id: 'calc1/chain-sin', ok: true, practice: 1, k: `bulk-${i}` });
  await syncA.sync(A, DECKS);
  const C = fresh(), syncC = device();
  await syncC.signIn('p@x.edu', 'hunter22');
  await syncC.sync(C, DECKS);
  same(C.logs.length, A.logs.length, 'a new device gets the whole history in one go');

  // restoring a backup onto a synced device sends its reviews again
  syncC.restart(C);
  ok(C.logs.every(l => !l.synced) && (await syncC.sync(C, DECKS)).pushed === C.logs.length, 'restart compares everything again');
  A.settings.apiKey = 'sk-ant-secret';
  ok(!stable(docOf(A)).includes('sk-ant'), 'the API key never syncs');
  let msg = '';
  try { await syncB.signIn('p@x.edu', 'wrong'); } catch (e) { msg = e.message; }
  same(msg, 'Invalid login credentials', 'sign-in errors are readable');
  mock.close();

  const locked = await startMock({ granted: false });
  const s = createSync({ url: locked.url, anonKey: 'k', meta: { load: () => ({}), save: () => {} } });
  msg = '';
  try { await s.signUp('a@b.c', 'x'); await s.sync(fresh(), DECKS); } catch (e) { msg = e.message; }
  ok(/permission denied/.test(msg) && /grant select/.test(SETUP_SQL), 'the setup script grants access, and its absence is reported');
  locked.close();
}

// ---------- rolling numbers ----------
{
  same(pairs('46', '18'), [[4, 1], [6, 8]], 'ones roll to ones, tens to tens');
  same(pairs('9', '104'), [[0, 1], [0, 0], [9, 4]], 'a longer number starts its new places at 0');
  same(pairs('120', '7'), [[0, 7]], 'a shorter one drops them');
  same(pairs('1.5', '2.25'), [[0, 2], [1, 2], [5, 5]], 'the point is not a digit');
  same(path(8, 1), [8, 9, 0, 1], 'columns roll upward past 9');
  same(path(3, 3), [3], 'and stay put when the digit is the same');
}

console.log(failed ? `\n${passed} passed, ${failed} FAILED` : `all ${passed} checks passed`);
process.exit(failed ? 1 : 0);
