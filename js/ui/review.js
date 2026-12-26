// One card at a time: ask, check, show the worked answer, grade, next.

import { app, DECKS, persist, labelOf, isBuiltIn, pageURL } from './ctx.js';
import { h, $, math, mathHTML, tex, toast, copy, icon, clockText, spanText, put } from './dom.js';
import { readNumbers, rollNumbers } from './roll.js';
import { Session, gradeFor, previewGrades, MAX_PRACTICE_MISSES } from '../session.js';
import { draw, drawFresh, fill, check, referenceText, renderCloze, isProse, varies, cleanAnswer, cleanNumber } from '../template.js';
import { parse, toTex, stripConstant } from '../expr.js';
import { isNew } from '../fsrs.js';
import { removeLogs } from '../doc.js';
import { streakNow, earnFreezes, newBadges } from '../gamify.js';
import { inDays } from '../time.js';
import { confetti } from '../fx.js';

let ui = null;     // everything about the card on screen
let until = 0;     // when a timed session ends
let ticker = 0;
let friend = null; // seconds, when the problem came from someone else
const shown = new WeakMap(); // the numbers each card had last time, by card

const GRADES = ['Again', 'Hard', 'Good', 'Easy'];
const TYPED = ['number', 'expression', 'text', 'cloze'];

// ---------- starting and ending ----------

export function start(opts = {}, minutes = 0) {
  const now = Date.now();
  const session = new Session(app.state, DECKS, now, opts);
  if (!session.remaining && minutes) session.refill(now);
  if (!session.remaining) { toast('There is nothing to study there yet'); return; }
  app.state.settings.seenWelcome = true;
  app.session = session;
  app.done = null;
  until = minutes ? now + minutes * 60000 : 0;
  friend = opts.friend || null;
  ui = null;
  clearInterval(ticker);
  ticker = setInterval(tick, 1000);
  if (location.hash === '#today') app.route();
  else location.hash = '#today';
  scrollTo(0, 0);
}

function finish() {
  keepAnswer();
  clearInterval(ticker);
  const { session, state } = app, now = Date.now();
  const s = session.summary();
  const minutes = until ? Math.round((Math.min(now, until) - session.startedAt) / 60000) : 0;
  if (minutes >= 5) state.logs.push({ t: now, lock: minutes, k: crypto.randomUUID() });
  const fixed = session.items[0]?.fixed || session.done[0]?.fixed;
  app.session = null;
  ui = null;
  until = 0;
  const streak = streakNow(state, now);
  const freezes = earnFreezes(state, streak);
  const badges = newBadges(state);
  persist();
  if (session.results.length) {
    const { deckId } = state.templates[session.results[0].id] || {};
    app.done = { ...s, minutes, freezes, badges, deckId, fixed: fixed && session.done[0]?.entry, friend, time: session.results[0].ms };
    if (s.right) confetti(badges.length ? 1.8 : s.answered >= 10 ? 1.4 : 1);
    navigator.storage?.persist?.(); // ask the browser not to clear this site's data
  }
  app.route();
  scrollTo(0, 0);
  $('#main h1')?.focus({ preventScroll: true });
}

// ---------- the clock ----------
// Counts only while the card is on screen, and stops at the answer, so
// reading the solution or answering a text message costs nothing.

function elapsed() { return ui.spent + (ui.since ? Date.now() - ui.since : 0); }

export function pause() {
  if (!ui?.since) return;
  ui.spent = elapsed();
  ui.since = 0;
  ui.left = true;
}

export function resume() {
  if (ui && !ui.since && ui.phase === 'asking' && ui.node.isConnected && !document.hidden) ui.since = Date.now();
}

function tick() {
  if (!ui) return;
  if (ui.phase === 'asking' && ui.clock) {
    ui.clock.textContent = clockText(elapsed());
    ui.clock.classList.toggle('over', elapsed() > 1500 * ui.par);
  }
  const timer = $('.time-left', ui.node);
  if (timer && until) {
    const left = until - Date.now();
    timer.textContent = left > 0 ? `${clockText(left)} left` : 'Last one';
  }
}

// ---------- the card ----------

export function render() {
  if (ui?.phase === 'asking' && ui.entry.tpl !== ui.tpl) ui = null; // edited in the meantime
  if (!ui) ask();
  if (!ui) return null; // the session just ended and has drawn its own page
  queueMicrotask(() => { resume(); focusFirst(); });
  return ui.node;
}

function ask() {
  const { session, state } = app, now = Date.now();
  if (until && now >= until) return finish();
  if (!session.current && until) session.refill(now);
  const item = session.current;
  if (!item) return finish();

  const { entry } = item, { tpl } = entry;
  const drawn = item.seed !== undefined
    ? { params: draw(tpl, item.seed), seed: item.seed }
    : drawFresh(tpl, entry.last);
  entry.last = drawn.sig;
  ui = { item, entry, tpl, ...drawn, par: tpl.par || 60, phase: 'asking', hints: 0, spent: 0, since: 0, left: false, step: 0 };

  const status = item.fixed ? 'From a friend' : item.extra ? 'Practice' : item.graded ? 'Try again' : isNew(entry.srs) ? 'New' : 'Review';
  const text = fill(tpl.prompt, ui.params, true);
  const first = state.logs.length < 3 && varies(tpl);
  ui.clock = state.settings.clock === false ? null : h('span', { class: 'num' }, '0:00');

  ui.node = h('section', { class: 'review', 'aria-label': 'Review' },
    h('h1', { class: 'unseen' }, 'Review'),
    h('div', { class: 'row review-bar' },
      h('button', { class: 'plain small', onclick: finish, tip: 'Stop here. Everything you answered is saved (Esc)' }, 'End'),
      session.canUndo && h('button', { class: 'plain small undo', onclick: undo, tip: 'Take back the last answer and see that card again (U)' }, icon('undo'), 'Undo'),
      h('span', { class: 'grow' }),
      until ? h('span', { class: 'time-left num', role: 'timer' }) : null),
    h('article', { class: `sheet left-${Math.min(3, session.remaining)}` },
      h('header', { class: 'cells' },
        h('span', { class: 'cell-deck' }, labelOf(entry.deckId)),
        h('span', { class: 'cell-skill' }, tpl.skills.join(', ')),
        h('span', {}, status),
        ui.clock && h('span', { tip: `Usual time for this card: ${clockText(ui.par * 1000)}. Well under that counts as easy, well over as hard` }, ui.clock),
        h('span', { class: 'num' }, `${session.remaining} left`)),
      h('div', { class: 'sheet-body' },
        h('div', { class: 'margin', 'aria-hidden': 'true' }),
        h('div', { class: 'work' },
          h('div', { class: 'prompt', html: mathHTML(tpl.answer.type === 'cloze' ? renderCloze(text, ui.params._cloze) : text) }),
          first && h('p', { class: 'note ink-note' }, 'The ', h('span', { class: 'ink' }, 'blue numbers'), ' are different every time this card comes back.'),
          answerArea(),
          h('p', { class: 'problem-note', role: 'status' }),
          h('div', { class: 'row help' },
            tpl.hints?.length && h('button', { class: 'plain small hint', onclick: hint, tip: 'A nudge. A right answer after a hint counts as hard (H)' }, 'Hint'),
            TYPED.includes(tpl.answer.type) || tpl.answer.type === 'choice'
              ? h('button', { class: 'plain small give-up', onclick: giveUp, tip: 'See the worked answer. It counts as a miss, and the card comes back' }, 'Show answer') : null),
          h('div', { class: 'hints', 'aria-live': 'polite' }),
          h('div', { class: 'outcome', tabindex: '-1' })))),
    h('p', { class: 'keys' }));
  tick();
  if (location.hash === '#today' && $('#main .review')) { // moving on inside a session
    put($('#main'), ui.node);
    ui.node.classList.add('enter');
    const prompt = $('.prompt', ui.node), before = shown.get(entry);
    shown.set(entry, readNumbers(prompt));
    if (before || !isNew(entry.srs)) rollNumbers(prompt, before, { delay: 140 }); // it has been here before
    resume();
    focusFirst();
    scrollTo({ top: 0 });
  }
}

function answerArea() {
  const a = ui.tpl.answer;
  if (TYPED.includes(a.type)) return typedAnswer(a);
  if (a.type === 'choice') {
    const order = a.options.map((_, i) => i);
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    return h('div', { class: 'choices' }, order.map((opt, i) =>
      h('button', { class: 'choice', 'data-opt': opt, onclick: ev => choose(opt, ev.currentTarget) },
        h('kbd', {}, 'ABCDEFGH'[i]), h('span', { html: mathHTML(fill(a.options[opt], ui.params)) }))));
  }
  if (a.type === 'steps') {
    return h('div', { class: 'steps' },
      h('p', { class: 'note' }, 'Do each step on paper first, then check it here.'),
      h('ol', { class: 'step-list' }),
      h('button', { class: 'primary next-step', onclick: nextStep }, 'Check my first step'));
  }
  return h('div', {},
    h('p', { class: 'note' }, 'Answer it out loud or on paper, then compare.'),
    h('button', { class: 'primary reveal', onclick: () => settle(null) }, 'Show the answer'));
}

const LABELS = { cloze: 'The missing part', text: 'Your answer', number: 'A number or a fraction', expression: 'Your answer' };
const KEYS = { number: ['/', '^', '√', '(', ')', 'π', 'e'], expression: ['^', '/', '√', '(', ')', 'e^', 'ln', 'sin', 'cos', 'π'] };

function typedAnswer(a) {
  const isMath = a.type === 'number' || a.type === 'expression';
  const input = h('input', { type: 'text', class: 'answer', 'aria-label': LABELS[a.type], placeholder: LABELS[a.type],
    autocomplete: 'off', autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'done' });
  const echo = h('div', { class: 'echo', 'aria-hidden': 'true' });
  ui.input = input;
  input.addEventListener('input', () => {
    $('.problem-note', ui.node).textContent = '';
    if (isMath) showEcho(a, input.value, echo);
  });
  const insert = key => {
    const add = { '√': 'sqrt(', 'ln': 'ln(', 'sin': 'sin(', 'cos': 'cos(', 'π': 'pi' }[key] || key;
    const at = input.selectionStart ?? input.value.length;
    input.setRangeText(add, at, input.selectionEnd ?? at, 'end');
    input.dispatchEvent(new Event('input'));
  };
  return h('form', { class: 'answer-form', onsubmit: ev => { ev.preventDefault(); submit(); } },
    h('div', { class: 'row answer-row' }, input,
      a.unit && h('span', { class: 'unit' }, a.unit),
      h('button', { class: 'primary' }, 'Check')),
    a.upToConstant && h('p', { class: 'note' }, 'You can leave off the + C.'),
    isMath && echo,
    isMath && h('div', { class: 'math-keys', role: 'group', 'aria-label': 'Math keys' },
      [...KEYS[a.type], ...(a.vars || [])].map(k => h('button', { type: 'button', class: 'plain small',
        onpointerdown: ev => ev.preventDefault(), onclick: () => insert(k) }, k))));
}

// Show the math the checker will read, as it is typed.
function showEcho(a, value, box) {
  const raw = a.type === 'number' ? cleanNumber(value) : cleanAnswer(a.upToConstant ? stripConstant(value) : value);
  let html = '';
  if (raw.trim()) {
    try { html = tex(toTex(parse(raw, a.vars || []))); } catch { /* not finished typing */ }
  }
  box.innerHTML = html;
}

function focusFirst() {
  if (!ui) return;
  const el = ui.phase === 'done' ? $('.next', ui.node) || $('.outcome', ui.node) : $('.answer, .reveal, .next-step', ui.node);
  // on a phone the keyboard would cover the problem before it was read
  if (el && !(el === ui.input && matchMedia('(pointer: coarse)').matches)) el.focus({ preventScroll: true });
  legend();
}

// ---------- answering ----------

function submit() {
  if (ui.phase !== 'asking' || !ui.input.value.trim()) return;
  const result = check(ui.tpl, ui.params, ui.input.value, ui.entry.also);
  if (result.error) {
    $('.problem-note', ui.node).textContent = result.error;
    ui.input.focus();
    return;
  }
  settle(result.ok);
}

function choose(opt, button) {
  if (ui.phase !== 'asking') return;
  const { correct } = ui.tpl.answer;
  button.classList.add(opt === correct ? 'right' : 'wrong');
  $(`[data-opt="${correct}"]`, ui.node).classList.add('right');
  settle(opt === correct);
}

function giveUp() {
  if (ui.phase !== 'asking') return;
  ui.gaveUp = true;
  settle(false);
}

function hint() {
  const { hints } = ui.tpl;
  if (ui.phase !== 'asking' || !hints || ui.hints >= hints.length) return;
  $('.hints', ui.node).append(math(fill(hints[ui.hints], ui.params), { class: 'hint-text' }));
  ui.hints++;
  const button = $('.hint', ui.node);
  if (ui.hints < hints.length) button.textContent = 'Another hint';
  else { button.disabled = true; ui.input?.focus(); }
}

function nextStep() {
  const { steps } = ui.tpl.answer;
  $('.step-list', ui.node).append(math(fill(steps[ui.step], ui.params), { class: 'step', role: 'listitem' }));
  ui.step++;
  const button = $('.next-step', ui.node);
  if (ui.step < steps.length) button.textContent = `Check step ${ui.step + 1}`;
  else { button.remove(); settle(null); }
}

// ok is true, false, or null when only you can say.
function settle(ok) {
  if (ui.phase !== 'asking') return;
  ui.ms = elapsed();
  ui.since = 0;
  ui.phase = 'done';
  ui.ok = ok;
  ui.shownAt = Date.now();
  for (const el of ui.node.querySelectorAll('.answer-form input, .answer-form button, .choice, .help button, .reveal')) el.disabled = true;
  $('.help', ui.node).hidden = true;
  $('.undo', ui.node)?.remove();
  for (const gone of ['.reveal', '.math-keys', '.echo', '.answer-form button', '.answer-form .note']) $(gone, ui.node)?.remove();
  if (ui.clock) ui.clock.textContent = clockText(ui.ms);
  outcome();
  focusFirst();
}

const TICK = 'M5 15l7 8L27 6', CROSS = 'M6 6l20 20M26 6L6 26';
function mark(ok) {
  $('.margin', ui.node).innerHTML = ok === null ? ''
    : `<svg viewBox="0 0 32 32" class="mark ${ok ? 'good' : 'bad'}"><path pathLength="1" d="${ok ? TICK : CROSS}"/></svg>`;
}

function outcome() {
  const { tpl, params, ok, item, entry } = ui;
  mark(ok);
  ui.input?.classList.remove('right', 'wrong');
  if (ok !== null) ui.input?.classList.add(ok ? 'right' : 'wrong');
  const ref = referenceText(tpl, params);
  const verdict = ok === null ? 'How did it go?' : ok ? 'Right' : ui.gaveUp ? 'Solution' : 'Not quite';
  const practice = item.graded;
  const canClaim = ok === false && !ui.gaveUp && !item.fixed && TYPED.includes(tpl.answer.type);
  const next = ok === null ? null : h('button', { class: 'primary next', onclick: () => advance(ui.grade) }, 'Next');
  ui.grade = ok === null ? 0 : gradeFor(ok, ui.ms, ui.hints, ui.par, ui.left);

  put($('.outcome', ui.node),
    h('p', { class: `verdict ${ok === null ? '' : ok ? 'good' : 'bad'}`, role: 'status' }, verdict,
      ok && h('span', { class: 'note' }, spanText(ui.ms), friend ? `, and your friend took ${spanText(friend * 1000)}` : '')),
    TYPED.includes(tpl.answer.type) && !(ok && tpl.solution) && h('p', { class: 'reference' }, 'Answer: ',
      h('span', { html: isProse(tpl) ? mathHTML(ref) : tex(ref) }), tpl.answer.unit && ` ${tpl.answer.unit}`),
    tpl.solution && math(fill(tpl.solution, params), { class: 'solution' }),
    ok === false && !item.fixed && h('p', { class: 'note' }, whenBack(item, entry)),
    h('div', { class: 'row grades' },
      practice || ok === false ? (ok === null && practiceButtons()) : gradeButtons(entry),
      h('span', { class: 'grow' }), next),
    h('div', { class: 'row after' },
      canClaim && h('button', { class: 'text', onclick: claim, tip: isProse(tpl) ? 'Count it as right, and accept this answer from now on' : 'Count it as right' }, 'My answer was right'),
      !item.fixed && h('a', { class: 'text', href: `#edit=${encodeURIComponent(tpl.id)}`, tip: 'Fix a mistake or reword the card. The session waits for you' }, 'Edit card'),
      isBuiltIn(entry.deckId) && !entry.custom && h('button', { class: 'text', onclick: challenge, tip: 'Copy a link to this exact problem with your time on it' }, 'Send this problem to a friend')));
}

function whenBack(item, entry) {
  if ((item.misses || 0) >= MAX_PRACTICE_MISSES) return 'Leaving this one for another day.';
  if (item.graded) return 'It comes back in a few cards.';
  return `It comes back in a few cards, and again ${inDays(previewGrades(app.state, entry, Date.now())[0])}.`;
}

function gradeButtons(entry) {
  const days = previewGrades(app.state, entry, Date.now());
  return GRADES.map((name, i) => h('button', {
    class: `grade g${i + 1}${ui.grade === i + 1 ? ' on' : ''}`, onclick: () => advance(i + 1),
    'aria-label': `${name}, back ${inDays(days[i])}`,
  }, h('b', {}, name), h('small', {}, inDays(days[i]))));
}

function practiceButtons() {
  return [h('button', { class: 'plain grade-miss', onclick: () => advance(1) }, 'Missed it'),
    h('button', { class: 'primary next', onclick: () => advance(3) }, 'Got it')];
}

// The checker said no and you disagree. For words, remember the answer
// so the card takes it next time too.
function claim() {
  if (isProse(ui.tpl)) {
    ui.entry.also = [...new Set([...(ui.entry.also || []), ui.input.value.trim()])];
  }
  ui.ok = true;
  outcome();
  focusFirst();
}

function challenge() {
  const seconds = Math.max(1, Math.round(ui.ms / 1000));
  copy(`${pageURL()}#try=${encodeURIComponent(ui.tpl.id)}~${ui.seed}${ui.ok ? `~${seconds}` : ''}`,
    'Link copied. It opens this exact problem.');
}

function advance(grade) {
  if (ui?.phase !== 'done' || Date.now() - ui.shownAt < 200) return; // the Enter that checked the answer is still down
  record(grade);
  ask();
}

// Ending the session or closing the tab with a checked answer still on
// the screen counts that answer.
function keepAnswer() {
  if (ui?.phase === 'done' && ui.grade) record(ui.grade);
}
addEventListener('pagehide', () => {
  if (!app.session || ui?.phase !== 'done' || !ui.grade) return;
  keepAnswer();
  ui = null;
});
addEventListener('pageshow', ev => { if (ev.persisted && app.session && !ui) app.route(); }); // the Back button: on to the next card

function record(grade) {
  const { session } = app, { tpl } = ui;
  const ok = ui.ok ?? grade >= 2;
  const { leech } = session.answer(ok, ui.ms, ui.hints, grade, Date.now());
  ui.phase = 'saved';
  if (leech && isBuiltIn(ui.entry.deckId)) toast(`"${tpl.name}" keeps slipping. The Skills page has extra practice on ${tpl.skills[0]}.`);
  else if (leech) toast(`"${tpl.name}" keeps slipping. Rewording it usually helps.`, { label: 'Edit card', run: () => { location.hash = `#edit=${encodeURIComponent(tpl.id)}`; } });
  persist();
}

function undo() {
  const { session, state } = app;
  if (ui.phase !== 'asking') return;
  const log = session.undo();
  if (!log) return;
  if (log.synced) removeLogs(state, [log]); // already sent to other devices: take it back there too
  persist();
  toast('Took back your last answer');
  ask();
}

// ---------- keys ----------

// Only the keys that do something right now.
function legend() {
  const box = $('.keys', ui.node), typing = document.activeElement === ui.input;
  const keys = [];
  const add = (k, what) => keys.push(h('span', {}, h('kbd', {}, k), ` ${what}`));
  if (ui.phase === 'done') {
    if ($('.grade', ui.node)) add('1–4', 'grade');
    if ($('.next', ui.node)) add('Enter', 'next');
  } else {
    if (ui.input) add('Enter', 'check');
    if ($('.choice', ui.node)) add('A–D', 'choose');
    if ($('.reveal, .next-step', ui.node)) add('Enter', 'show');
    if (!typing && ui.tpl.hints?.length) add('H', 'hint');
    if (!typing && app.session.canUndo) add('U', 'undo');
  }
  add('Esc', 'end');
  put(box, ...keys);
}

document.addEventListener('focusin', () => { if (ui?.node.isConnected) legend(); });

document.addEventListener('keydown', ev => {
  if (!ui?.node.isConnected || ev.isComposing || ev.metaKey || ev.ctrlKey || ev.altKey || $('dialog[open]')) return;
  if (ev.key === 'Enter' && ev.repeat) { ev.preventDefault(); return; } // held down: one press, one step
  if (ev.key === 'Escape') { finish(); return; }
  if (ev.target.matches('input, textarea, select')) return;
  const key = ev.key.toLowerCase();
  if (ui.phase === 'done') {
    const n = '1234'.indexOf(key);
    if (n >= 0 && $(`.g${n + 1}`, ui.node)) { ev.preventDefault(); advance(n + 1); }
    return;
  }
  if (key === 'h') hint();
  else if (key === 'u') undo();
  else if ($('.choice', ui.node)) {
    const n = Math.max('abcdefgh'.indexOf(key), '12345678'.indexOf(key));
    if (n >= 0) ui.node.querySelectorAll('.choice')[n]?.click();
  } else return;
  ev.preventDefault();
});

document.addEventListener('visibilitychange', () => (document.hidden ? pause() : resume()));
