// Everything except the review log, as one small document that two
// copies of the app can merge: your own cards, what is paused, what
// was deleted, settings, and the streak extras. Each piece carries the
// time it last changed and the later one wins, piece by piece, so a
// theme change on a phone can never erase cards added on a laptop.

import { newState } from './fsrs.js';
import { rebuildSrs } from './store.js';

export function docOf(state) {
  const cards = {}, paused = {}, also = {};
  for (const [id, e] of Object.entries(state.templates)) {
    if (e.custom) cards[id] = { tpl: e.tpl, deckId: e.deckId, at: e.at || 1 };
    if (e.pausedAt) paused[id] = { on: !!e.suspended, at: e.pausedAt };
    if (e.also?.length) also[id] = [...e.also].sort();
  }
  const { apiKey, lastExportAt, ...settings } = state.settings; // these stay on this device
  return { cards, paused, also, removed: { ...state.removed }, settings, gamify: { ...state.gamify } };
}

// JSON with sorted keys. Databases reorder object keys, so comparing
// plain JSON.stringify output would see changes that are not there.
export function stable(x) {
  if (Array.isArray(x)) return `[${x.map(stable).join(',')}]`;
  if (x && typeof x === 'object') {
    return `{${Object.keys(x).filter(k => x[k] !== undefined).sort()
      .map(k => `${JSON.stringify(k)}:${stable(x[k])}`).join(',')}}`;
  }
  return JSON.stringify(x);
}

const later = (a, b) => (!a ? b : !b ? a
  : (a.at || 0) !== (b.at || 0) ? ((a.at || 0) > (b.at || 0) ? a : b)
    : stable(a) >= stable(b) ? a : b); // same time: any rule works if both sides use it

const union = (a = [], b = []) => [...new Set([...a, ...b])].sort();

function byKey(a = {}, b = {}, pick) {
  const out = {};
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) out[k] = pick(a[k], b[k]);
  return out;
}

// Settings go to the later copy as a whole, except that no deck loses
// its name. A device joining an account takes the account's settings and
// adds the decks and exam dates it already had, so signing in on a new
// phone cannot switch off what is on the laptop.
function mergeSettings(a, b, joining) {
  const win = joining ? b : later(a, b), lose = win === a ? b : a;
  const deckNames = { ...lose.deckNames, ...win.deckNames };
  if (!joining) return { ...win, deckNames };
  const out = { ...win, deckNames, exams: { ...a.exams, ...b.exams }, decksOn: union(a.decksOn, b.decksOn) };
  if (stable(out) !== stable(b)) out.at = Math.max(Date.now(), (b.at || 0) + 1);
  return out;
}

// `joining` means a is a device meeting the account b for the first time.
export function mergeDocs(a, b, joining = false) {
  const removed = byKey(a.removed, b.removed, (x, y) => Math.max(x || 0, y || 0));
  const cards = byKey(a.cards, b.cards, later);
  for (const id of Object.keys(cards)) if (removed[id] >= cards[id].at) delete cards[id];
  return {
    cards, removed,
    paused: byKey(a.paused, b.paused, later),
    also: byKey(a.also, b.also, union),
    settings: mergeSettings(a.settings, b.settings, joining),
    gamify: {
      frozenDays: union(a.gamify.frozenDays, b.gamify.frozenDays),
      seenBadges: union(a.gamify.seenBadges, b.gamify.seenBadges),
      freezes: Math.max(a.gamify.freezes || 0, b.gamify.freezes || 0),
      earnedFreezes: Math.max(a.gamify.earnedFreezes || 0, b.gamify.earnedFreezes || 0),
    },
  };
}

// Fold a merged document into this copy. Entries are changed in place
// so a session in progress keeps pointing at the right cards.
export function applyDoc(state, doc, decks) {
  const shipped = new Map(decks.flatMap(d => d.templates.map(t => [t.id, { tpl: t, deckId: d.id }])));
  for (const [id, c] of Object.entries(doc.cards)) {
    const e = state.templates[id] || (state.templates[id] = { suspended: false, srs: newState() });
    Object.assign(e, { tpl: c.tpl, deckId: c.deckId, custom: true, at: c.at });
  }
  for (const [id, e] of Object.entries(state.templates)) {
    if (e.custom && !doc.cards[id]) {
      if (shipped.has(id)) Object.assign(e, shipped.get(id), { custom: false, at: 0 });
      else delete state.templates[id];
    }
  }
  for (const [id, p] of Object.entries(doc.paused)) {
    if (state.templates[id]) Object.assign(state.templates[id], { suspended: p.on, pausedAt: p.at });
  }
  for (const [id, list] of Object.entries(doc.also)) {
    if (state.templates[id]) state.templates[id].also = list;
  }
  state.removed = doc.removed;
  const { apiKey, lastExportAt } = state.settings;
  state.settings = { ...state.settings, ...doc.settings, apiKey, lastExportAt };
  Object.assign(state.gamify, doc.gamify);
}

// A deleted or undone review travels as a small row saying which one,
// so devices that already have it drop it too.
export function applyTombs(state) {
  const gone = new Set(state.logs.filter(l => l.tomb).map(l => l.tomb));
  if (gone.size) state.logs = state.logs.filter(l => !gone.has(l.k));
}

export function removeLogs(state, logs) {
  const keys = new Set(logs.map(l => l.k));
  state.logs = state.logs.filter(l => !keys.has(l.k));
  for (const l of logs) {
    if (l.synced) state.logs.push({ t: Date.now(), k: crypto.randomUUID(), tomb: l.k });
  }
}

export function deleteCard(state, id) {
  removeLogs(state, state.logs.filter(l => l.id === id));
  delete state.templates[id];
  state.removed[id] = Date.now();
}

// Two open tabs share one saved copy. Before this tab saves over what
// another tab wrote, take in whatever it does not have yet.
export function mergeTab(state, other, decks) {
  const have = new Set(state.logs.map(l => l.k));
  const extra = other.logs.filter(l => !have.has(l.k));
  state.logs.push(...extra);
  applyTombs(state);
  if (extra.length) state.logs.sort((a, b) => a.t - b.t);
  applyDoc(state, mergeDocs(docOf(state), docOf(other)), decks);
  rebuildSrs(state);
}
