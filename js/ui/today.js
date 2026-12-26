// The first page: what is due, the decks it belongs to, exams, and the
// two weeks ahead. New visitors get a working problem and the deck list.

import { app, DECKS, persist, changeSettings, labelOf, pageURL } from './ctx.js';
import { h, $, math, mathHTML, tex, copy, plural, spanText, icon, put } from './dom.js';
import { readNumbers, rollNumbers } from './roll.js';
import { start } from './review.js';
import { buildQueue, planNew, activeEntries } from '../session.js';
import { drawFresh, fill, check, referenceText, cleanAnswer, cleanNumber } from '../template.js';
import { deckOn, setDeckOn, touchSettings } from '../store.js';
import { isNew, isDue } from '../fsrs.js';
import { examForecast, streakNow } from '../gamify.js';
import { dayNum, inDays, noonOf } from '../time.js';
import { parse, toTex } from '../expr.js';
import { signedIn } from './sync.js';

export function render() {
  const { state } = app;
  if (app.done) return doneView(app.done);
  const started = state.logs.some(l => l.id) || state.settings.decksOn.length
    || Object.values(state.templates).some(e => e.custom);
  return started ? idleView() : welcome();
}

// ---------- first visit ----------

const SAMPLES = ['calc1/chain-sin', 'mech1/stopping-distance', 'calc1/definite-power', 'chem1/ideal-gas', 'linalg/det2'];

function welcome() {
  return h('div', { class: 'stack wide' },
    h('div', { class: 'hero' },
      h('div', { class: 'hero-text' },
        h('h1', {}, 'Flashcards where the numbers change'),
        h('p', { class: 'lead' }, 'StudyFlex brings practice problems back right before you would forget them, with new numbers every time. You type the answer and it checks your math.'),
        h('p', { class: 'note' }, 'Free, no account. Your work stays in this browser.')),
      sample()),
    h('section', {},
      h('h2', {}, 'What are you studying?'),
      h('p', { class: 'note' }, 'Pick one to try five problems. You can add more decks later.'),
      h('div', { class: 'deck-picks' }, DECKS.map(d =>
        h('button', { class: 'deck-pick', onclick: () => {
          setDeckOn(app.state, d.id, true, DECKS);
          start({ deckId: d.id, cap: 5 });
        } }, h('b', {}, d.name), h('span', {}, d.about), h('span', { class: 'num' }, plural(d.templates.length, 'card')))),
        h('a', { class: 'deck-pick', href: '#add' }, h('b', {}, 'Something else'), h('span', {}, 'Make cards from your own notes, a Quizlet or Anki list, or your own problems')))));
}

// One live problem that anybody can answer before deciding anything.
function sample() {
  let which = 0, last = '';
  const box = h('div', { class: 'sheet left-3 sample' });
  const show = fresh => {
    const same = fresh && last !== '', before = readNumbers($('.prompt', box));
    const tpl = DECKS.flatMap(d => d.templates).find(t => t.id === SAMPLES[which % SAMPLES.length]);
    const deck = DECKS.find(d => tpl.id.startsWith(`${d.id}/`));
    const drawn = drawFresh(tpl, last);
    last = drawn.sig;
    const a = tpl.answer, isNumber = a.type === 'number';
    const verdict = h('p', { class: 'verdict', role: 'status' });
    const echo = h('div', { class: 'echo', 'aria-hidden': 'true' });
    const input = h('input', { type: 'text', class: 'answer', 'aria-label': 'Your answer', placeholder: 'Try it', autocomplete: 'off',
      autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false', oninput: () => {
        put(verdict);
        try { echo.innerHTML = input.value.trim() ? tex(toTex(parse(isNumber ? cleanNumber(input.value) : cleanAnswer(input.value), a.vars || []))) : ''; }
        catch { echo.innerHTML = ''; }
      } });
    put(box,
      h('header', { class: 'cells' }, h('span', { class: 'cell-deck' }, deck.name), h('span', { class: 'cell-skill' }, tpl.skills[0])),
      h('div', { class: 'sheet-body' }, h('div', { class: 'margin', 'aria-hidden': 'true' }), h('div', { class: 'work' },
        math(fill(tpl.prompt, drawn.params, true), { class: 'prompt' }),
        h('form', { class: 'answer-form', onsubmit: ev => {
          ev.preventDefault();
          if (!input.value.trim()) return;
          const r = check(tpl, drawn.params, input.value);
          const answer = h('span', { html: tex(referenceText(tpl, drawn.params)) });
          verdict.className = `verdict ${r.ok ? 'good' : r.error ? '' : 'bad'}`;
          put(verdict, ...(r.error ? [r.error] : r.ok ? ['Right. Next time it has different numbers.'] : ['Not quite. The answer is ', answer]));
        } }, h('div', { class: 'row answer-row' }, input, a.unit && h('span', { class: 'unit' }, a.unit), h('button', { class: 'primary' }, 'Check')), echo),
        verdict,
        h('div', { class: 'row' },
          h('button', { class: 'plain small', onclick: () => show(true) }, icon('refresh'), 'New numbers'),
          h('button', { class: 'text', onclick: () => { which++; last = ''; show(true); } }, 'Another problem')))));
    if (same) rollNumbers($('.prompt', box), before);
    else if (fresh) $('.prompt', box).classList.add('enter');
  };
  show(false);
  return box;
}

// ---------- the usual page ----------

function idleView() {
  const { state } = app, now = Date.now();
  const { due, fresh, queue } = buildQueue(state, DECKS, now);
  const plan = planNew(state, DECKS, now);
  const any = activeEntries(state, DECKS);
  const more = plan.left - fresh.length;
  const reviewed = state.logs.filter(l => l.id && !l.practice);
  const doneToday = reviewed.some(l => dayNum(l.t) === dayNum(now));

  const both = due.length && fresh.length;
  const title = queue.length ? `${both ? plural(queue.length, 'card') : due.length ? plural(due.length, 'review') : plural(fresh.length, 'new card')} for today`
    : doneToday ? 'Done for today' : any.length ? 'Nothing due today' : 'Every deck is off';
  const time = `bout ${plural(minutesFor(queue.length), 'minute')}`;
  const detail = queue.length
    ? both ? `${plural(due.length, 'review')} and ${fresh.length} new, a${time}` : `A${time}`
    : any.length ? nextDue(any, now) : 'Turn one on to start.';

  const minutes = h('select', { 'aria-label': 'Length of a timed session' },
    [15, 25, 50].map(m => h('option', { value: String(m) }, `${m} minutes`)));
  minutes.value = String(state.settings.lockMins || 25);
  const seen = any.some(e => !isNew(e.srs));

  return h('div', { class: 'stack' },
    h('section', { class: 'panel start' },
      h('h1', { tabindex: '-1' }, title),
      h('p', { class: 'lead' }, detail),
      h('div', { class: 'row' },
        queue.length ? h('button', { class: 'primary big', onclick: () => start() }, 'Start')
          : more > 0 ? h('button', { class: 'primary big', onclick: moreNew }, 'Learn 5 more')
            : !any.length ? h('a', { class: 'primary big button', href: '#decks' }, 'Choose decks') : null,
        queue.length > 5 && h('button', { class: 'plain big', onclick: () => start({ cap: 5 }), tip: 'Five cards keep a streak going on a busy day' }, 'Just 5')),
      seen && h('div', { class: 'row timed' },
        h('span', { class: 'note' }, 'Or study for a set time. When the cards run out, your weakest ones come back as practice.'),
        minutes,
        h('button', { class: 'plain', onclick: () => {
          changeSettings({ lockMins: Number(minutes.value) });
          start({}, Number(minutes.value));
        } }, 'Start timer'))),
    deckRows(due, fresh),
    examRows(plan, now),
    seen && ahead(any, due.length + fresh.length, now),
    backupNote(reviewed.length, now));
}

function minutesFor(cards) {
  const recent = app.state.logs.filter(l => l.ms && !l.practice).slice(-60).map(l => Math.min(l.ms, 300000));
  const each = recent.length > 10 ? recent.reduce((a, b) => a + b, 0) / recent.length : 40000;
  return Math.max(1, Math.round(cards * (each + 6000) / 60000)); // a few seconds to read each solution
}

function nextDue(entries, now) {
  const days = entries.filter(e => !isNew(e.srs)).map(e => dayNum(e.srs.due) - dayNum(now)).filter(d => d > 0);
  if (!days.length) return 'Learn a few new cards to get going.';
  const soon = Math.min(...days);
  return `Next up: ${plural(days.filter(d => d === soon).length, 'review')} ${inDays(soon)}.`;
}

function moreNew() {
  const { settings } = app.state, day = dayNum(Date.now());
  settings.bonusNew = { day, n: (settings.bonusNew?.day === day ? settings.bonusNew.n : 0) + 5 };
  touchSettings(app.state);
  persist();
  start();
}

function deckRows(due, fresh) {
  const rows = new Map();
  const count = (list, key) => list.forEach(e => {
    if (!rows.has(e.deckId)) rows.set(e.deckId, { due: 0, fresh: 0 });
    rows.get(e.deckId)[key]++;
  });
  count(due, 'due');
  count(fresh, 'fresh');
  if (rows.size < 2) return null; // with one deck, Start already says it all
  return h('section', {},
    h('h2', {}, 'By deck'),
    h('ul', { class: 'list' }, [...rows].map(([id, n]) => h('li', {},
      h('span', { class: 'grow' }, labelOf(id)),
      h('span', { class: 'note num' }, [n.due && `${n.due} due`, n.fresh && `${n.fresh} new`].filter(Boolean).join(', ')),
      h('button', { class: 'plain small', onclick: () => start({ deckId: id }), 'aria-label': `Study ${labelOf(id)}` }, 'Study')))));
}

function examRows(plan, now) {
  const exams = examForecast(app.state, DECKS, now);
  if (!exams.length) return null;
  return h('section', {},
    h('h2', {}, 'Exams'),
    h('ul', { class: 'list' }, exams.map(x => {
      const pct = Math.round(100 * x.right / x.total);
      return h('li', { class: 'exam' },
        h('div', { class: 'grow' },
          h('b', {}, `${labelOf(x.deckId)} exam ${inDays(x.days)}`),
          h('p', { class: 'note' }, `If you stopped now, you would get about ${Math.round(x.right)} of ${x.total} right.`,
            x.unseen ? ` ${plural(x.unseen, 'card')} still new${plan.pace[x.deckId] ? `, so ${plan.pace[x.deckId]} a day gets through them in time` : ''}.` : '')),
        h('span', { class: 'meter', 'aria-hidden': 'true' }, h('i', { style: `width:${pct}%` })),
        h('button', { class: 'plain small', onclick: () => start({ deckId: x.deckId }), 'aria-label': `Study ${labelOf(x.deckId)}` }, 'Study'));
    })));
}

// Reviews coming due over two weeks, today first.
function ahead(entries, today, now) {
  const counts = new Array(14).fill(0);
  counts[0] = today;
  for (const e of entries) {
    if (isNew(e.srs) || isDue(e.srs, now)) continue;
    const d = dayNum(e.srs.due) - dayNum(now);
    if (d < 14) counts[d]++;
  }
  const max = Math.max(1, ...counts), day = i => new Date(noonOf(dayNum(now) + i));
  return h('section', {},
    h('h2', {}, 'Next two weeks'),
    h('ol', { class: 'load' }, counts.map((n, i) => h('li', { class: i ? '' : 'now' },
      h('span', { class: 'sr' }, `${day(i).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}: ${plural(n, 'card')}`),
      h('span', { class: 'num', 'aria-hidden': 'true' }, n ? String(n) : ''),
      h('i', { style: `height:${n ? Math.max(4, Math.round(96 * n / max)) : 2}px` }),
      h('span', { class: 'day', 'aria-hidden': 'true' }, i ? day(i).toLocaleDateString(undefined, { weekday: 'narrow' }) : 'Today')))));
}

function backupNote(reviews, now) {
  const last = app.state.settings.lastExportAt || 0;
  if (reviews < 100 || signedIn() || now - last < 45 * 86400000) return null;
  return h('p', { class: 'note' }, 'Your history is only in this browser. ', h('a', { href: '#settings' }, 'Save a backup'), ' so clearing the browser cannot erase it.');
}

// ---------- after a session ----------

function doneView(d) {
  const { state } = app, now = Date.now();
  const left = buildQueue(state, DECKS, now).queue.length;
  const plan = planNew(state, DECKS, now);
  const tomorrow = activeEntries(state, DECKS).filter(e => !isNew(e.srs) && !isDue(e.srs, now) && isDue(e.srs, now + 86400000)).length;
  const streak = streakNow(state, now);

  if (d.fixed) {
    const { deckId } = d.fixed;
    return h('div', { class: 'stack' }, h('section', { class: 'panel start' },
      h('h1', { tabindex: '-1' }, d.right ? 'You got it' : 'Not this time'),
      h('p', { class: 'lead' }, d.right ? `It took you ${spanText(d.time)}${d.friend ? `, and your friend ${spanText(d.friend * 1000)}` : ''}.` : 'Try the deck it came from. Every problem comes back with new numbers.'),
      h('div', { class: 'row' },
        h('button', { class: 'primary big', onclick: () => { setDeckOn(state, deckId, true, DECKS); start({ deckId, cap: 5 }); } }, `Study ${labelOf(deckId)}`),
        h('a', { class: 'plain big button', href: '#decks' }, 'See every deck'))));
  }

  const offer = d.deckId && !deckOn(state, d.deckId, DECKS); // practiced from a link or the Skills page
  const facts = [d.minutes ? `${d.minutes} minutes` : spanText(d.ms),
    d.practice && plural(d.practice, 'practice try', 'practice tries'),
    streak > 1 && `${streak}-day streak`].filter(Boolean).join(', ');
  return h('div', { class: 'stack' },
    h('section', { class: 'panel start' },
      h('h1', { tabindex: '-1' }, `${d.right} of ${d.answered} right`),
      h('p', { class: 'lead' }, `${facts}.${!left && tomorrow ? ` ${plural(tomorrow, 'card')} tomorrow.` : ''}`),
      d.badges.map(b => h('p', { class: 'earned' }, h('b', {}, `Badge: ${b.name}`), ` ${b.desc}`)),
      d.freezes > 0 && h('p', { class: 'earned' }, h('b', {}, 'Streak freeze earned'), ' It covers one missed day for you.'),
      h('div', { class: 'row' },
        offer ? h('button', { class: 'primary big', onclick: () => { setDeckOn(state, d.deckId, true, DECKS); start({ deckId: d.deckId, cap: 5 }); } }, `Add ${labelOf(d.deckId)} to my reviews`)
          : left ? h('button', { class: 'primary big', onclick: () => start() }, `Keep going, ${left} left`)
          : plan.left ? h('button', { class: 'primary big', onclick: moreNew }, 'Learn 5 more') : null,
        h('button', { class: 'plain big', onclick: () => { app.done = null; app.route(); } }, left ? 'Stop here' : 'Done'),
        h('button', { class: 'text', onclick: () => copy(
          `${d.right} of ${d.answered} right on StudyFlex today${streak > 1 ? `, ${streak} days in a row` : ''}. Practice problems that come back with new numbers: ${pageURL()}`,
          'Copied. Paste it anywhere.') }, 'Copy result'))),
    d.missed.length ? h('section', {},
      h('h2', {}, 'Missed'),
      h('ul', { class: 'list' }, d.missed.map(e => h('li', {},
        h('span', { class: 'grow', html: mathHTML(e.tpl.name) }),
        h('span', { class: 'note' }, isNew(e.srs) ? '' : `back ${inDays(dayNum(e.srs.due) - dayNum(now))}`)))),
      h('button', { class: 'plain', onclick: () => start({ again: d.missed.map(e => e.tpl.id) }) }, 'Try them again')) : null);
}
