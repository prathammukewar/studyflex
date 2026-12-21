// Starts the app: pages, incoming links, and keeping up with new days
// and new versions.

import { app, DECKS, persist, labelOf } from './ui/ctx.js';
import { $, h, ask, toast, startTips, plural, put } from './ui/dom.js';
import * as today from './ui/today.js';
import * as review from './ui/review.js';
import * as decks from './ui/decks.js';
import * as add from './ui/add.js';
import * as skills from './ui/skills.js';
import * as stats from './ui/stats.js';
import * as settings from './ui/settings.js';
import { sync } from './ui/sync.js';
import { setDeckOn, shareDecode, clearPastExams } from './store.js';
import { applyFreezes, streakNow } from './gamify.js';
import { dayNum } from './time.js';

const PAGES = {
  today: ['Today', () => (app.session ? review.render() : today.render())],
  decks: ['Decks', decks.render],
  add: ['Add cards', add.render],
  skills: ['Skills', skills.render],
  stats: ['Stats', stats.render],
  settings: ['Settings', settings.render],
};

let shown = '';

function route() {
  const [key, arg] = split(location.hash.slice(1));
  if (Object.hasOwn(INCOMING, key)) {
    history.replaceState(null, '', location.pathname);
    INCOMING[key](arg);
    return;
  }
  const page = key === 'edit' ? 'edit' : key === 'cards' ? 'decks' : Object.hasOwn(PAGES, key) ? key : 'today'; // "cards" is an old address
  if (page !== 'today') { app.done = null; review.pause(); }
  const view = page === 'edit' ? add.renderEdit(arg) : PAGES[page][1]();
  if (!view) return; // it already drew something else
  const moved = shown && shown !== page, y = scrollY;
  put($('#main'), view);
  document.title = page === 'today' ? 'StudyFlex' : `${page === 'edit' ? 'Edit card' : PAGES[page][0]} - StudyFlex`;
  for (const a of document.querySelectorAll('nav a')) {
    if (a.hash === `#${{ add: 'decks', edit: 'decks' }[page] || page}`) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  if (moved) { scrollTo(0, 0); $('#main h1')?.focus({ preventScroll: true }); }
  else scrollTo(0, y);
  shown = page;
  streakChip();
}
app.route = route;

// "#edit=my%2Fcard" is ['edit', 'my/card']
function split(hash) {
  const at = hash.indexOf('=');
  if (at < 0) return [hash, ''];
  const arg = hash.slice(at + 1);
  try { return [hash.slice(0, at), decodeURIComponent(arg)]; } catch { return [hash.slice(0, at), arg]; }
}

function streakChip() {
  const n = streakNow(app.state, Date.now()), chip = $('#streak');
  chip.hidden = n < 2;
  chip.textContent = `${n}-day streak`;
}

// ---------- links people send each other ----------

const INCOMING = {
  // one built-in deck, ready to go
  start(id) {
    const deck = DECKS.find(d => d.id === id);
    if (deck) {
      setDeckOn(app.state, id, true, DECKS);
      persist();
      toast(`${deck.name} is ready`);
    }
    route();
  },

  // practice one skill, no setup
  practice(name) {
    review.start({ skill: name });
    if (!app.session) route();
  },

  // one exact problem: card, seed, and the sender's seconds
  async try(arg) {
    const [id, seed, seconds] = arg.split('~');
    const entry = app.state.templates[id];
    route();
    if (!entry || !/^\d+$/.test(seed)) { toast('That problem link is broken'); return; }
    const time = Number(seconds) || 0;
    if (await ask({ title: 'A friend sent you a problem', yes: 'Show me', no: 'Not now',
      body: `It is from ${labelOf(entry.deckId)}.${time ? ` They got it in ${plural(time, 'second')}.` : ''} The clock starts when you open it.` })) {
      review.start({ fixed: { entry, seed: Number(seed) }, friend: time });
    }
  },

  // a whole deck inside the link
  async deck(arg) {
    route();
    let data;
    try { data = shareDecode(arg); } catch { toast('That deck link is broken or was cut off'); return; }
    const fresh = data.templates.filter(t => t?.id && !app.state.templates[t.id]);
    if (!fresh.length) { toast('You already have every card in that link'); return; }
    const name = String(data.name || 'Shared cards').slice(0, 60);
    const list = h('div', {}, h('p', {}, `${plural(fresh.length, 'card')}, including:`),
      h('ul', {}, fresh.slice(0, 4).map(t => h('li', {}, String(t.name).slice(0, 80)))));
    if (!await ask({ title: `Add "${name}"?`, body: list, yes: 'Add deck', no: 'Not now' })) return;
    const { added, problems } = add.addCards(fresh, add.newDeck(name));
    location.hash = '#today';
    route();
    toast(added.length ? `Added ${plural(added.length, 'card')}` : `Nothing could be added: ${problems[0]}`,
      added.length ? { label: 'Study them now', run: () => review.start({ ids: added }) } : undefined);
  },
};

// ---------- a new day ----------
// Runs at the start, and again when a tab that sat open overnight comes
// back, so it never shows yesterday.

let day = 0;
function newDay() {
  const now = Date.now();
  if (dayNum(now) === day) return;
  day = dayNum(now);
  const over = clearPastExams(app.state, now);
  const used = applyFreezes(app.state, now);
  if (over.length || used) persist();
  if (used) toast(`A streak freeze covered ${used === 1 ? 'the day you missed' : `${used} days you missed`}`);
  if (!app.session) { app.done = null; if (shown) route(); }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) { newDay(); sync(); } });

// ---------- new versions ----------

function watchVersions() {
  if (!('serviceWorker' in navigator) || !location.protocol.startsWith('http')) return;
  if (location.hostname === 'localhost') return; // so edits show up while working on it
  const had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').catch(() => {});
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!had) return; // the very first visit
    toast('StudyFlex was updated', { label: 'Reload', run: () => location.reload() });
  });
}

// ---------- go ----------

const { theme } = app.state.settings; // earlier versions kept it with everything else
if (theme && theme !== 'auto') {
  localStorage.setItem('studyflex-theme', theme);
  delete app.state.settings.theme;
  window.applyTheme();
}
startTips();
settings.applyReading();
newDay();
addEventListener('hashchange', route);
route();
sync();
watchVersions();
