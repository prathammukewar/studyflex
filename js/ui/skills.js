// What you are weakest at, and a blank page to test yourself on.

import { app, DECKS, persist } from './ctx.js';
import { h, mathHTML, toast, plural, clockText, put } from './dom.js';
import { start } from './review.js';
import { activeEntries } from '../session.js';
import { isNew, isDue, retrievability } from '../fsrs.js';

let dump = null; // {skill, startedAt, timer} while the clock runs

export function render() {
  const now = Date.now(), skills = new Map();
  for (const e of activeEntries(app.state, DECKS)) {
    for (const s of e.tpl.skills) {
      if (!skills.has(s)) skills.set(s, { name: s, seen: [], fresh: 0, due: 0 });
      const r = skills.get(s);
      if (isNew(e.srs)) r.fresh++;
      else {
        r.seen.push(retrievability(e.srs, now));
        if (isDue(e.srs, now)) r.due++;
      }
    }
  }
  const met = [...skills.values()].filter(r => r.seen.length)
    .map(r => ({ ...r, strength: r.seen.reduce((a, b) => a + b, 0) / r.seen.length }))
    .sort((a, b) => a.strength - b.strength);
  const ahead = [...skills.values()].filter(r => !r.seen.length).sort((a, b) => a.name.localeCompare(b.name));
  const drill = name => h('button', { class: 'plain small', 'aria-label': `Practice ${name}`, tip: 'Eight problems with new numbers. Your schedule stays as it is', onclick: () => start({ skill: name }) }, 'Practice');

  return h('div', { class: 'stack' },
    h('h1', { tabindex: '-1' }, 'Skills'),
    met.length ? h('section', {},
      h('p', { class: 'lead' }, 'Your chance of getting each one right today, weakest first.'),
      h('ul', { class: 'list' }, met.map(r => {
        const pct = Math.round(r.strength * 100);
        return h('li', {},
          h('span', { class: 'grow' }, cap(r.name), h('span', { class: 'note' }, [r.due && `${r.due} due`, r.fresh && `${r.fresh} not seen yet`].filter(Boolean).join(', '))),
          h('span', { class: `meter ${pct < 75 ? 'low' : ''}`, 'aria-hidden': 'true' }, h('i', { style: `width:${pct}%` })),
          h('span', { class: 'num pct' }, `${pct}%`), drill(r.name));
      }))) : h('p', { class: 'lead' }, 'Study a few cards and your skills show up here, weakest first.'),
    ahead.length ? h('section', {}, h('h2', {}, 'Not started'),
      h('ul', { class: 'list' }, ahead.map(r => h('li', {}, h('span', { class: 'grow' }, cap(r.name)), h('span', { class: 'note' }, plural(r.fresh, 'card')), drill(r.name))))) : null,
    met.length ? h('section', {}, h('h2', {}, 'Brain dump'), dumpBox(met)) : null);
}

const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

// Three minutes on a blank page. Writing down what you remember beat
// drawing concept maps in Karpicke and Blunt's 2011 experiments.
function dumpBox(met) {
  const box = h('div', { class: 'panel' });
  const setup = () => {
    const pick = h('select', { 'aria-label': 'Topic' }, h('option', { value: '' }, 'Everything so far'),
      met.map(r => r.name).sort().map(s => h('option', { value: s }, cap(s))));
    put(box,
      h('p', {}, 'Close your notes and write everything you remember about one topic for three minutes. Then compare with the cards you have on it.'),
      h('div', { class: 'row' }, pick, h('button', { class: 'primary', onclick: () => write(pick.value) }, 'Start')));
  };
  const write = skill => {
    const text = h('textarea', { rows: 10, 'aria-label': 'What you remember' }), clock = h('span', { class: 'num', role: 'timer' }, '3:00');
    const end = Date.now() + 180000;
    clearInterval(dump?.timer);
    dump = { timer: setInterval(() => {
      const left = end - Date.now();
      clock.textContent = clockText(left);
      if (left <= 0 || !text.isConnected) { clearInterval(dump.timer); if (text.isConnected) toast('Time is up. Finish your sentence, then compare.'); }
    }, 1000) };
    put(box, text, h('div', { class: 'row' }, h('button', { class: 'primary', onclick: () => compare(skill, text.value) }, 'Compare with my cards'), clock));
    text.focus();
  };
  const compare = (skill, text) => {
    clearInterval(dump.timer);
    const words = text.trim().split(/\s+/).filter(Boolean).length;
    app.state.logs.push({ t: Date.now(), practice: 1, id: 'dump', dump: 1, skill: skill || 'all', words, k: crypto.randomUUID() });
    persist();
    const cards = activeEntries(app.state, DECKS).filter(e => !isNew(e.srs) && (!skill || e.tpl.skills.includes(skill)));
    put(box,
      h('p', {}, `You wrote ${plural(words, 'word')}. Check off what you covered. Whatever is left is what to study.`),
      h('details', { class: 'more' }, h('summary', {}, 'What you wrote'), h('p', { class: 'written' }, text || 'Nothing yet')),
      h('ul', { class: 'list' }, cards.sort((a, b) => a.tpl.name.localeCompare(b.tpl.name)).map(e =>
        h('li', {}, h('label', { class: 'check grow' }, h('input', { type: 'checkbox' }), h('span', { html: mathHTML(e.tpl.name) }))))),
      h('div', { class: 'row' }, skill && h('button', { class: 'primary', onclick: () => start({ skill }) }, 'Practice this skill'),
        h('button', { class: 'plain', onclick: setup }, 'Do another')));
  };
  setup();
  return box;
}
