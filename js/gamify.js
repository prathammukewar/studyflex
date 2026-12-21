// Streaks, freezes, badges and exam forecasts. Almost everything here
// is worked out from the log, so nothing can drift; the only stored
// state is the freeze bank and which badges have been announced.

import { isNew, retrievability } from './fsrs.js';
import { deckOn } from './store.js';
import { dayNum, dayKey, keyToNum, noonOf } from './time.js';

export const FREEZE_CAP = 2;
export const FREEZE_EVERY = 7; // streak days per freeze earned

const isReview = l => l.id && !l.practice;

// Every day that counts: real reviews, and days a freeze covered.
function goodDays(state) {
  return new Set([...state.logs.filter(isReview).map(l => dayNum(l.t)),
    ...state.gamify.frozenDays.map(keyToNum)]);
}

// A freeze covers a missed day on its own, so one busy day does not
// end a long streak. Returns how many were just used.
export function applyFreezes(state, now) {
  const g = state.gamify, days = goodDays(state), today = dayNum(now);
  if (!days.size) return 0;
  const gap = [];
  for (let d = today - 1; !days.has(d); d--) {
    gap.push(d);
    if (gap.length > g.freezes) return 0; // too long a gap: keep the freezes
  }
  g.freezes -= gap.length;
  g.frozenDays.push(...gap.map(dayKey));
  return gap.length;
}

// Days in a row ending today, or yesterday if today is still open.
export function streakNow(state, now) {
  const days = goodDays(state);
  let d = dayNum(now), count = 0;
  if (!days.has(d)) d--;
  while (days.has(d)) { count++; d--; }
  return count;
}

// Every seven days in a row banks one freeze, up to the cap. Returns
// how many were just earned.
export function earnFreezes(state, streak) {
  const g = state.gamify, level = Math.floor(streak / FREEZE_EVERY);
  if (level < g.earnedFreezes) g.earnedFreezes = level; // a new streak starts counting again
  if (level <= g.earnedFreezes) return 0;
  const granted = Math.max(0, Math.min(level - g.earnedFreezes, FREEZE_CAP - g.freezes));
  g.earnedFreezes = level;
  g.freezes += granted;
  return granted;
}

export function longestStreak(state) {
  let best = 0, run = 0, prev = null;
  for (const d of [...goodDays(state)].sort((a, b) => a - b)) {
    run = d - 1 === prev ? run + 1 : 1;
    best = Math.max(best, run);
    prev = d;
  }
  return best;
}

// ---------- exam forecast ----------

// For each deck with an exam coming: how many of its cards you would
// likely get right that day if you stopped now. Cards you have not met
// count as wrong, which is what they would be.
export function examForecast(state, decks, now) {
  const today = dayNum(now), out = [];
  for (const [deckId, exam] of Object.entries(state.settings.exams)) {
    const days = dayNum(exam) - today;
    if (days < 0 || !deckOn(state, deckId, decks)) continue;
    const cards = Object.values(state.templates).filter(e => e.deckId === deckId && !e.suspended);
    if (!cards.length) continue;
    const at = Math.max(noonOf(dayNum(exam)), now);
    const right = cards.reduce((a, e) => a + (isNew(e.srs) ? 0 : retrievability(e.srs, at)), 0);
    out.push({ deckId, exam, days, right, total: cards.length, unseen: cards.filter(e => isNew(e.srs)).length });
  }
  return out.sort((a, b) => a.exam - b.exam);
}

// Of the reviews that were a real memory test (not a first meeting),
// how many came out right, to compare with the target.
export function recallRate(state, limit = 100) {
  const tests = state.logs.filter(l => isReview(l) && !l.n && l.grade).slice(-limit);
  return tests.length < 10 ? null : { n: tests.length, rate: tests.filter(l => l.ok).length / tests.length };
}

// ---------- badges ----------

const streakBadge = n => ({ id: `streak-${n}`, name: `${n}-day streak`, desc: `Review ${n} days in a row`, test: c => c.longest >= n });

export const BADGES = [
  { id: 'day-one', name: 'First review', desc: 'Finish your first review', test: c => c.total >= 1 },
  streakBadge(3), streakBadge(7), streakBadge(14), streakBadge(30), streakBadge(100),
  { id: 'reviews-100', name: '100 reviews', desc: 'Answer 100 scheduled cards', test: c => c.total >= 100 },
  { id: 'reviews-500', name: '500 reviews', desc: 'Answer 500 scheduled cards', test: c => c.total >= 500 },
  { id: 'clean-sweep', name: 'Perfect day', desc: '10 or more reviews in a day, all right',
    test: c => [...c.days.values()].some(d => d.n >= 10 && d.right === d.n) },
  { id: 'deep-work', name: '50 minutes locked in', desc: 'Finish a 50-minute timed session',
    test: c => c.state.logs.some(l => l.lock >= 50) },
  { id: 'card-author', name: '10 cards of your own', desc: 'Write or import 10 cards',
    test: c => Object.values(c.state.templates).filter(e => e.custom).length >= 10 },
  { id: 'comeback', name: 'Back again', desc: 'Return after three days or more away',
    test: c => [...c.days.keys()].sort((a, b) => a - b).some((d, i, all) => i && d - all[i - 1] >= 3) },
  { id: 'brain-dump', name: 'First brain dump', desc: 'Write down a topic from memory',
    test: c => c.state.logs.some(l => l.dump) },
];

export function earnedBadges(state) {
  const days = new Map();
  const reviews = state.logs.filter(isReview);
  for (const l of reviews) {
    const row = days.get(dayNum(l.t)) || { n: 0, right: 0 };
    row.n++;
    if (l.ok) row.right++;
    days.set(dayNum(l.t), row);
  }
  const ctx = { state, days, longest: longestStreak(state), total: reviews.length };
  return BADGES.filter(b => b.test(ctx)).map(b => b.id);
}

// Badges earned since the last time this was asked.
export function newBadges(state) {
  const fresh = earnedBadges(state).filter(id => !state.gamify.seenBadges.includes(id));
  state.gamify.seenBadges.push(...fresh);
  return BADGES.filter(b => fresh.includes(b.id));
}
