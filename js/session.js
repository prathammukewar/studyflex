// A review session. The scheduler sees one grade per card per day; a
// missed card is asked again within the session as practice until it
// comes out right, and those extra reps never touch memory state.

import { isNew, isDue, retrievability, AGAIN, HARD, GOOD, EASY } from './fsrs.js';
import { gradeCard, deckOn } from './store.js';
import { varies } from './template.js';
import { dayNum } from './time.js';

// Take turns between groups so no two cards from one group sit
// together. Mixed practice is slower than a run of one type, and it is
// what carries over to exams (Rohrer and Taylor's result).
export function interleave(entries, keyOf = e => e.tpl.skills[0] || '') {
  const groups = new Map();
  for (const e of entries) {
    const key = keyOf(e);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(e);
  }
  const lists = [...groups.values()];
  const out = [];
  for (let i = 0; out.length < entries.length; i++) {
    for (const list of lists) if (i < list.length) out.push(list[i]);
  }
  return out;
}

// Cards in play: not paused, and in a deck that is switched on.
export function activeEntries(state, decks) {
  const on = new Map();
  return Object.values(state.templates).filter(e => {
    if (!on.has(e.deckId)) on.set(e.deckId, deckOn(state, e.deckId, decks));
    return on.get(e.deckId) && !e.suspended;
  });
}

// Which new cards to meet today. Usually the daily number, more if a
// deck has an exam and needs a faster pace to be seen in time. Exam
// decks go first, then your own cards, then the built-in decks, taking
// turns so one deck cannot crowd out the rest.
export function planNew(state, decks, now) {
  const today = dayNum(now);
  const met = {};
  let metToday = 0;
  for (const l of state.logs) {
    if (!l.n || dayNum(l.t) !== today) continue;
    metToday++;
    const d = state.templates[l.id]?.deckId;
    met[d] = (met[d] || 0) + 1;
  }
  const unseen = new Map();
  for (const e of activeEntries(state, decks)) {
    if (!isNew(e.srs)) continue;
    if (!unseen.has(e.deckId)) unseen.set(e.deckId, []);
    unseen.get(e.deckId).push(e);
  }
  const exams = state.settings.exams;
  const pace = {}; // deck -> new cards a day needed to finish two days before its exam
  for (const [id, list] of unseen) {
    if (!exams[id] || dayNum(exams[id]) < today) continue;
    const days = Math.max(1, dayNum(exams[id]) - today - 1);
    pace[id] = Math.ceil((list.length + (met[id] || 0)) / days);
  }
  const bonus = state.settings.bonusNew?.day === today ? state.settings.bonusNew.n : 0;
  const needed = Object.values(pace).reduce((a, b) => a + b, 0);
  const allowance = Math.max(0, Math.max(state.settings.newPerDay, needed) + bonus - metToday);

  const builtIn = new Set(decks.map(d => d.id));
  const rank = id => (pace[id] ? 0 : builtIn.has(id) ? 2 : 1);
  const order = [...unseen.keys()].sort((a, b) => rank(a) - rank(b) || (exams[a] || 0) - (exams[b] || 0));
  const queues = order.map(id => interleave(unseen.get(id)));
  const picks = [];
  order.forEach((id, i) => {
    if (pace[id]) picks.push(...queues[i].splice(0, Math.max(0, pace[id] - (met[id] || 0))));
  });
  while (picks.length < allowance && queues.some(q => q.length)) {
    for (const q of queues) if (q.length && picks.length < allowance) picks.push(q.shift());
  }
  return { picks: picks.slice(0, Math.max(allowance, 0)), pace, left: [...unseen.values()].reduce((a, l) => a + l.length, 0) };
}

export function dueEntries(state, decks, now) {
  return interleave(activeEntries(state, decks)
    .filter(e => isDue(e.srs, now))
    .sort((a, b) => a.srs.due - b.srs.due));
}

export function buildQueue(state, decks, now) {
  const due = dueEntries(state, decks, now);
  const { picks: fresh } = planNew(state, decks, now);
  return { due, fresh, queue: [...due, ...fresh] };
}

// Map what happened to a grade. Wrong is Again; right with a hint or
// well past par is Hard; right and quick is Easy; otherwise Good.
// Leaving the page mid-card pauses the clock, so it cannot earn Easy.
export function gradeFor(ok, ms, hints, par, left = false) {
  if (!ok) return AGAIN;
  if (hints > 0 || ms > 1.5 * par * 1000) return HARD;
  if (ms <= 0.6 * par * 1000 && !left) return EASY;
  return GOOD;
}

// Days until each grade would bring the card back, for the buttons.
export function previewGrades(state, entry, now) {
  const today = dayNum(now);
  return [AGAIN, HARD, GOOD, EASY].map(g => dayNum(gradeCard(state, entry, entry.srs, g, now).due) - today);
}

// A card forgotten over and over is a badly written card. Say so
// instead of grinding it.
export const LEECH_LAPSES = 4;

// Past this many misses in one session a card waits for tomorrow.
export const MAX_PRACTICE_MISSES = 2;

const weakest = now => (a, b) => retrievability(a.srs, now) - retrievability(b.srs, now);

export class Session {
  // opts.cap       only the first few cards
  // opts.deckId    one deck: what is due, then up to five new
  // opts.skill     one skill, weakest first, as practice
  // opts.ids       exactly these cards, such as ones just added
  // opts.again     these cards once more, as practice
  // opts.fixed     {entry, seed}: one given problem, not scheduled
  constructor(state, decks, now, opts = {}) {
    this.state = state;
    this.decks = decks;
    const practice = list => list.map(e => ({ entry: e, graded: true, extra: true }));
    const real = list => list.map(e => ({ entry: e, graded: false }));
    const all = Object.values(state.templates).filter(e => !e.suspended);
    if (opts.fixed) {
      this.items = [{ ...opts.fixed, graded: true, fixed: true }];
    } else if (opts.ids) {
      this.items = real(opts.ids.map(id => state.templates[id]).filter(e => e && isNew(e.srs)));
    } else if (opts.again) {
      this.items = practice(opts.again.map(id => state.templates[id]).filter(Boolean));
    } else if (opts.skill) {
      const pool = all.filter(e => e.tpl.skills.includes(opts.skill));
      const base = [...pool.filter(e => !isNew(e.srs)).sort(weakest(now)), ...pool.filter(e => isNew(e.srs))];
      const cap = opts.cap || 8, turns = base.filter(e => varies(e.tpl));
      const list = base.slice(0, cap);
      for (let i = 0; turns.length && list.length < cap; i++) list.push(turns[i % turns.length]); // go round again, new numbers
      this.items = practice(list);
    } else if (opts.deckId) {
      const pool = all.filter(e => e.deckId === opts.deckId);
      const due = interleave(pool.filter(e => isDue(e.srs, now)));
      const planned = planNew(state, decks, now).picks.filter(e => e.deckId === opts.deckId).length;
      const fresh = interleave(pool.filter(e => isNew(e.srs))).slice(0, Math.max(5, planned));
      this.items = real([...due, ...fresh]);
      if (!this.items.length) this.items = practice(pool.sort(weakest(now)).slice(0, 10));
    } else {
      const { queue } = buildQueue(state, decks, now);
      this.items = real(queue.slice(0, opts.cap || queue.length));
    }
    this.done = [];
    this.results = []; // {id, ok, ms, hints, grade, practice, misses}
    this.startedAt = now;
    this.before = null; // snapshot for undo
  }

  get current() { return this.items[0] || null; }
  get remaining() { return this.items.length; }
  get total() { return this.done.length + this.items.length; }
  get canUndo() { return !!this.before; }

  // Record one answered card. Returns {leech, letGo} for the page.
  answer(ok, ms, hints, grade, now) {
    const item = this.items[0], e = item.entry;
    const practice = item.graded;
    this.before = { items: [...this.items], done: [...this.done], results: this.results.length,
      entry: e, srs: e.srs, log: null };
    this.items.shift();
    let leech = false;
    if (!item.fixed) {
      const log = { t: now, id: e.tpl.id, ok, ms: Math.round(ms), hints, k: crypto.randomUUID() };
      if (practice) log.practice = 1;
      else {
        log.grade = grade;
        if (isNew(e.srs)) log.n = 1;
        e.srs = gradeCard(this.state, e, e.srs, grade, now);
        leech = grade === AGAIN && e.srs.lapses >= LEECH_LAPSES;
      }
      this.state.logs.push(log);
      this.before.log = log;
    }
    const misses = (item.misses || 0) + (ok ? 0 : 1);
    this.results.push({ id: e.tpl.id, ok, ms, hints, grade, practice, misses });
    const again = !ok && !item.fixed && misses <= MAX_PRACTICE_MISSES;
    if (again) {
      // a few cards later, already graded, until it comes out right
      this.items.splice(Math.min(3, this.items.length), 0, { entry: e, graded: true, misses });
    } else {
      this.done.push(item);
    }
    return { leech, letGo: !ok && !again && !item.fixed };
  }

  // Take back the last answer: memory, log and queue all go back to
  // how they were and the card is asked again. Returns the removed log
  // entry so sync can remove it elsewhere, or null.
  undo() {
    const b = this.before;
    if (!b) return null;
    this.items = b.items;
    this.done = b.done;
    this.results.length = b.results;
    b.entry.srs = b.srs;
    if (b.log) this.state.logs = this.state.logs.filter(l => l.k !== b.log.k);
    this.before = null;
    return b.log || {};
  }

  // Timed sessions: when the queue runs dry with time on the clock,
  // bring the weakest cards back as practice.
  refill(now, n = 5) {
    const queued = new Set(this.items.map(i => i.entry.tpl.id));
    const recent = new Set(this.results.slice(-3).map(r => r.id));
    const seen = activeEntries(this.state, this.decks).filter(e => !isNew(e.srs) && !queued.has(e.tpl.id));
    const pool = seen.filter(e => !recent.has(e.tpl.id));
    const pick = (pool.length ? pool : seen).sort(weakest(now)).slice(0, n);
    for (const e of pick) this.items.push({ entry: e, graded: true, extra: true });
    return pick.length;
  }

  summary() {
    const graded = this.results.filter(r => !r.practice);
    const firstTry = graded.length ? graded : this.results;
    const missed = [...new Set(firstTry.filter(r => !r.ok).map(r => r.id))];
    return {
      answered: firstTry.length,
      right: firstTry.filter(r => r.ok).length,
      practice: graded.length ? this.results.length - graded.length : 0,
      ms: this.results.reduce((a, r) => a + r.ms, 0),
      missed: missed.map(id => this.state.templates[id]).filter(Boolean),
    };
  }
}
