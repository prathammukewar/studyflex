// Everything the app remembers, in one JSON blob in localStorage.
// Built-in cards live in the deck files, so the blob only keeps their
// scheduling; a fixed card in a new release reaches everyone without
// touching anyone's history.

import { newState, isNew, schedule, capForExam } from './fsrs.js';
import { dayNum, dayOf } from './time.js';

export const KEY = 'studyflex-v1';
export { dayOf };

export function defaultState() {
  return {
    version: 1,
    settings: { newPerDay: 5, retention: 0.9, exams: {},
      decksOn: [], decksOff: [], deckNames: {}, at: 0 },
    templates: {},   // id -> {tpl, deckId, custom, suspended, srs, at, also, last}
    logs: [],        // {k, t, id, ok, ms, hints, grade, practice, n}, plus {t, lock}, {t, dump} and {tomb}
    gamify: { freezes: 0, frozenDays: [], earnedFreezes: 0, seenBadges: [] },
    removed: {},     // deleted card id -> when, so a synced device deletes it too
  };
}

// localStorage can be missing or blocked outright in some browsers.
export function browserStorage() {
  try { return globalThis.localStorage || null; } catch { return null; }
}

export function load(decks, storage = browserStorage()) {
  let saved = null;
  const raw = storage && storage.getItem(KEY);
  if (raw) {
    try { saved = JSON.parse(raw); }
    catch { storage.setItem(`${KEY}-unreadable`, raw); } // keep it; never overwrite someone's data with nothing
  }
  return hydrate(saved, decks);
}

export function hydrate(saved, decks) {
  const base = defaultState();
  const state = { ...base, ...saved,
    settings: { ...base.settings, ...saved?.settings },
    gamify: { ...base.gamify, ...saved?.gamify } };
  for (const l of state.logs) if (!l.k) l.k = crypto.randomUUID();

  const builtIn = new Set();
  for (const deck of decks) {
    for (const tpl of deck.templates) {
      builtIn.add(tpl.id);
      const have = state.templates[tpl.id];
      if (!have) {
        state.templates[tpl.id] = { tpl, deckId: deck.id, custom: false, suspended: false, srs: newState() };
      } else if (!have.custom) {
        have.tpl = tpl;
        have.deckId = deck.id;
      }
    }
  }
  for (const [id, e] of Object.entries(state.templates)) {
    if (!e.tpl) delete state.templates[id]; // a built-in card that no longer ships
  }

  // Built-in decks are opt-in. Before that was true, every deck was on
  // unless it had been switched off, so keep exactly those on.
  if (saved && !saved.settings?.decksOn) {
    const off = new Set(saved.settings?.decksOff || []);
    const used = saved.logs?.some(l => l.id) || saved.settings?.decksOff;
    state.settings.decksOn = used ? ['calc1', 'techniques', 'mech1'].filter(id => !off.has(id)) : [];
    state.settings.decksOff = [...off].filter(id => !decks.some(d => d.id === id));
  }
  return state;
}

export function dehydrate(state) {
  const templates = {};
  for (const [id, e] of Object.entries(state.templates)) {
    if (e.custom) { templates[id] = e; continue; }
    if (isNew(e.srs) && !e.suspended && !e.also) continue; // untouched built-in: nothing to remember
    const { tpl, ...rest } = e;
    templates[id] = rest;
  }
  return { ...state, templates };
}

export function save(state, storage = browserStorage()) {
  if (storage) storage.setItem(KEY, JSON.stringify(dehydrate(state)));
}

// The key for card drafting stays in this browser and out of backups.
export function exportJSON(state) {
  const { apiKey, ...settings } = state.settings;
  return JSON.stringify(dehydrate({ ...state, settings }), null, 1);
}

export function importJSON(raw, decks) {
  const data = JSON.parse(raw);
  if (!data || data.version !== 1 || !data.templates || !data.logs) {
    throw new Error('that is not a StudyFlex backup');
  }
  return hydrate(data, decks);
}

// ---------- decks ----------

// Built-in decks are on when chosen; your own are on until switched off.
export function deckOn(state, id, decks) {
  return decks.some(d => d.id === id)
    ? state.settings.decksOn.includes(id)
    : !state.settings.decksOff.includes(id);
}

export function setDeckOn(state, id, on, decks) {
  const s = state.settings;
  const key = decks.some(d => d.id === id) ? 'decksOn' : 'decksOff';
  const want = key === 'decksOn' ? on : !on;
  s[key] = s[key].filter(x => x !== id);
  if (want) s[key].push(id);
  touchSettings(state);
}

export function touchSettings(state) { state.settings.at = Date.now(); }

export function deckLabel(state, id, decks) {
  return decks.find(d => d.id === id)?.name || state.settings.deckNames[id]
    || { notes: 'My notes', user: 'My cards', shared: 'Shared cards' }[id] || 'My notes';
}

// ---------- memory state ----------

function spreadOf(id) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return h;
}

// Grade one card at time t: the scheduler's answer, pulled in if the
// deck has an exam coming.
export function gradeCard(state, entry, srs, grade, t) {
  const next = schedule(srs, grade, t, state.settings.retention);
  const exam = state.settings.exams?.[entry.deckId];
  if (exam) next.due = capForExam(next.due, t, exam, spreadOf(entry.tpl.id));
  return next;
}

// Replay the graded log through the scheduler, so memory state is a
// pure function of history. Devices exchange log rows and never fight
// over a card, and a new exam date or retention target takes effect on
// every card at once.
export function rebuildSrs(state) {
  const byCard = {};
  for (const l of state.logs) {
    if (!l.id || l.practice || !l.grade) continue;
    (byCard[l.id] = byCard[l.id] || []).push(l);
  }
  for (const e of Object.values(state.templates)) {
    const logs = byCard[e.tpl.id];
    if (!logs) { if (!isNew(e.srs)) e.srs = newState(); continue; }
    logs.sort((a, b) => a.t - b.t);
    e.srs = logs.reduce((srs, l) => gradeCard(state, e, srs, l.grade, l.t), newState());
  }
}

// An exam that has passed stops shaping the schedule.
export function clearPastExams(state, now) {
  const exams = state.settings.exams;
  const past = Object.keys(exams).filter(id => dayNum(exams[id]) < dayNum(now));
  if (!past.length) return [];
  for (const id of past) delete exams[id];
  touchSettings(state);
  rebuildSrs(state);
  return past;
}

// ---------- links ----------

// A deck travels as base64url JSON in the part of the address after
// the #, which browsers never send to a server.
export function encodeLink(data) {
  const bytes = new TextEncoder().encode(JSON.stringify(data));
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeLink(str) {
  const bin = atob(str.replace(/-/g, '+').replace(/_/g, '/'));
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0))));
}

export function shareEncode(templates, name) {
  return encodeLink({ v: 1, ...(name ? { name } : {}), templates });
}

export function shareDecode(str) {
  const data = decodeLink(str);
  if (data.v !== 1 || !Array.isArray(data.templates)) throw new Error('not a StudyFlex deck link');
  return data;
}
