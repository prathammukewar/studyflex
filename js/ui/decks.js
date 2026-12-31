// Every deck, and the cards inside each one.

import { app, DECKS, persist, labelOf, isBuiltIn, pageURL, rebuild } from './ctx.js';
import { h, mathHTML, copy, ask, toast, download, icon, plural, put } from './dom.js';
import { start } from './review.js';
import { deckOn, setDeckOn, touchSettings, shareEncode } from '../store.js';
import { deleteCard } from '../doc.js';
import { LEECH_LAPSES } from '../session.js';
import { isNew, isDue } from '../fsrs.js';
import { dayNum, dayOf, inDays } from '../time.js';

const open = new Set(); // decks unfolded on this visit
let query = '';

export function render() {
  const entries = Object.values(app.state.templates);
  const byDeck = new Map(DECKS.map(d => [d.id, []]));
  for (const e of entries) {
    if (!byDeck.has(e.deckId)) byDeck.set(e.deckId, []);
    byDeck.get(e.deckId).push(e);
  }
  const own = [...byDeck.keys()].filter(id => !isBuiltIn(id)).sort((a, b) => labelOf(a).localeCompare(labelOf(b)));
  const results = h('div', { class: 'stack' });
  const list = () => {
    const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length) {
      const hits = entries.filter(e => {
        const text = `${e.tpl.name} ${e.tpl.skills.join(' ')} ${labelOf(e.deckId)}`.toLowerCase();
        return words.every(w => text.includes(w));
      });
      put(results, h('section', {}, h('h2', {}, plural(hits.length, 'card')), cardList(hits, true)));
      return;
    }
    put(results,
      own.length ? h('section', {}, h('h2', {}, 'Yours'), h('div', { class: 'decks' }, own.map(id => deckRow(id, byDeck.get(id))))) : '',
      h('section', {}, h('h2', {}, 'Ready-made'),
        h('div', { class: 'decks' }, DECKS.map(d => deckRow(d.id, byDeck.get(d.id), d.about)))));
  };
  let timer = 0; // wait for a pause: one letter can match every card
  const search = h('input', { type: 'search', placeholder: 'Search cards', 'aria-label': 'Search cards', autocomplete: 'off', value: query,
    oninput: () => { query = search.value; clearTimeout(timer); timer = setTimeout(list, 120); } });
  list();
  return h('div', { class: 'stack' },
    h('div', { class: 'row head' },
      h('h1', { tabindex: '-1' }, 'Decks'), h('span', { class: 'grow' }),
      h('label', { class: 'search' }, icon('search'), search),
      h('a', { class: 'primary button', href: '#add' }, icon('plus'), 'Add cards')),
    results);
}

function deckRow(id, cards, about) {
  const { state } = app, now = Date.now(), on = deckOn(state, id, DECKS);
  const live = cards.filter(e => !e.suspended);
  const met = live.filter(e => !isNew(e.srs)).length, due = live.filter(e => isDue(e.srs, now)).length;
  const name = labelOf(id), exam = state.settings.exams[id];
  const body = h('div', { class: 'deck-body' });
  const fill = () => put(body, deckTools(id, cards), cardList(cards));
  const row = h('details', { class: `deck${on ? '' : ' off'}`, open: open.has(id), ontoggle: () => {
    if (row.open) { open.add(id); if (!body.firstChild) fill(); } else open.delete(id);
  } },
    h('summary', {}, icon('chevron'),
      h('span', { class: 'deck-name' }, h('b', {}, name), about && h('span', { class: 'note' }, about)),
      h('span', { class: 'note num deck-count' }, met ? `${met} of ${live.length} learned${due ? `, ${due} due` : ''}` : plural(cards.length, 'card'),
        exam ? h('span', {}, `Exam ${inDays(dayNum(exam) - dayNum(now))}`) : '')),
    body);
  const toggle = h('button', { class: 'switch', role: 'switch', 'aria-checked': String(on), 'aria-label': `${name} in your daily reviews`,
    tip: on ? 'In your daily reviews. Switch off to leave it out' : 'Switch on to add it to your daily reviews',
    onclick: () => { setDeckOn(state, id, !on, DECKS); persist(); app.route(); } });
  if (open.has(id)) fill();
  return h('div', { class: 'deck-row' }, row, h('div', { class: 'deck-side' },
    h('button', { class: 'plain small', 'aria-label': `Study ${name}`, onclick: () => {
      if (!on) { setDeckOn(state, id, true, DECKS); persist(); }
      start({ deckId: id });
    } }, 'Study'), toggle));
}

function deckTools(id, cards) {
  const { state } = app, name = labelOf(id), builtIn = isBuiltIn(id), exam = state.settings.exams[id];
  const date = h('input', { type: 'date', min: dayOf(Date.now()), value: exam ? dayOf(exam) : '', onchange: () => {
    if (date.value) state.settings.exams[id] = new Date(`${date.value}T23:59:00`).getTime();
    else delete state.settings.exams[id];
    if (date.value) setDeckOn(state, id, true, DECKS);
    touchSettings(state);
    rebuild();
    persist();
    toast(date.value ? `Reviews for ${name} now lead up to that day` : 'Exam date removed');
  } });
  return h('div', { class: 'deck-tools' },
    h('label', { class: 'inline' }, 'Exam date', date),
    h('span', { class: 'note grow' }, 'Every card gets a last look in the three days before it.'),
    h('div', { class: 'row' },
      h('button', { class: 'text', onclick: () => share(id, cards) }, icon('link'), 'Copy link'),
      !builtIn && h('button', { class: 'text', onclick: () => rename(id) }, 'Rename'),
      !builtIn && h('button', { class: 'text', onclick: () => download(`${name.replace(/[^\w -]/g, '') || 'deck'}.json`,
        JSON.stringify({ name, templates: cards.map(e => e.tpl) }, null, 1)) }, 'Save as file'),
      !builtIn && h('button', { class: 'text bad', onclick: () => remove(id, cards) }, 'Delete deck')));
}

function share(id, cards) {
  if (isBuiltIn(id)) { copy(`${pageURL()}#start=${id}`, `Link copied. It opens StudyFlex on ${labelOf(id)}.`); return; }
  const link = `${pageURL()}#deck=${shareEncode(cards.map(e => e.tpl), labelOf(id))}`;
  if (link.length > 30000) { toast('This deck is too long for a link. Save it as a file and send that.'); return; }
  copy(link, `Link copied. It carries all ${plural(cards.length, 'card')}.`);
}

function rename(id) {
  const field = h('input', { type: 'text', 'aria-label': 'Deck name', value: labelOf(id), maxlength: '60' });
  ask({ title: 'Rename deck', body: field, yes: 'Rename' }).then(yes => {
    if (!yes || !field.value.trim()) return;
    app.state.settings.deckNames[id] = field.value.trim();
    touchSettings(app.state);
    persist();
    app.route();
  });
  field.select();
}

async function remove(id, cards) {
  if (!await ask({ title: `Delete ${labelOf(id)}?`, body: `Its ${plural(cards.length, 'card')} and their review history will be gone from every synced device.`, yes: 'Delete deck', danger: true })) return;
  for (const e of cards) deleteCard(app.state, e.tpl.id);
  const { exams, deckNames } = app.state.settings;
  delete exams[id];
  delete deckNames[id];
  touchSettings(app.state);
  persist();
  app.route();
}

// ---------- cards ----------

function when(e) {
  if (e.suspended) return 'Paused';
  if (isNew(e.srs)) return 'New';
  const d = dayNum(e.srs.due) - dayNum(Date.now());
  return d <= 0 ? 'Due today' : `Back ${inDays(d)}`;
}

function cardList(cards, withDeck = false) {
  if (!cards.length) return h('p', { class: 'note' }, 'No cards match.');
  return h('ul', { class: 'list cards' }, [...cards].sort((a, b) => a.tpl.name.localeCompare(b.tpl.name, undefined, { numeric: true })).map(e => {
    const row = h('li', {});
    const draw = () => put(row,
      h('span', { class: 'grow' }, h('span', { html: mathHTML(e.tpl.name) }),
        h('span', { class: 'note' }, [withDeck && labelOf(e.deckId), e.tpl.skills.join(', '), e.custom && isBuiltIn(e.deckId) && 'edited'].filter(Boolean).join(', ')),
        e.srs.lapses >= LEECH_LAPSES ? h('span', { class: 'note bad' }, `Forgotten ${e.srs.lapses} times.${isBuiltIn(e.deckId) ? '' : ' Rewording it usually helps.'}`) : ''),
      h('span', { class: 'note num when' }, when(e)),
      h('a', { class: 'text', href: `#edit=${encodeURIComponent(e.tpl.id)}`, 'aria-label': `Edit ${e.tpl.name}` }, 'Edit'),
      h('button', { class: 'text', 'aria-label': `${e.suspended ? 'Resume' : 'Pause'} ${e.tpl.name}`, onclick: () => {
        e.suspended = !e.suspended;
        e.pausedAt = Date.now();
        persist();
        draw();
      } }, e.suspended ? 'Resume' : 'Pause'),
      e.custom && h('button', { class: 'text bad', 'aria-label': `${isBuiltIn(e.deckId) ? 'Reset' : 'Delete'} ${e.tpl.name}`, onclick: () => drop(e, row) }, isBuiltIn(e.deckId) ? 'Reset' : 'Delete'));
    draw();
    return row;
  }));
}

// Deleting one card is quick to undo, so it does not ask first.
function drop(e, row) {
  const { state } = app, { id } = e.tpl;
  if (isBuiltIn(e.deckId)) {
    const original = DECKS.find(d => d.id === e.deckId).templates.find(t => t.id === id);
    Object.assign(e, { tpl: original, custom: false, at: 0 });
    state.removed[id] = Date.now(); // tells synced devices to drop the edited copy
    persist();
    app.route();
    toast('Back to the original card');
    return;
  }
  const logs = state.logs.filter(l => l.id === id).map(l => ({ ...l }));
  deleteCard(state, id);
  persist();
  row.remove();
  toast(`Deleted "${e.tpl.name}"`, { label: 'Undo', run: () => {
    e.at = Date.now() + 1;
    delete state.removed[id];
    state.templates[id] = e;
    // new keys: the old ones may already be marked deleted elsewhere
    state.logs.push(...logs.map(({ synced, ...l }) => ({ ...l, k: crypto.randomUUID() })));
    state.logs.sort((a, b) => a.t - b.t);
    persist();
    app.route();
  } });
}
