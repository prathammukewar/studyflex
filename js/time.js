// Study days. A day ends at 4 in the morning, so finishing at 12:30
// counts for the day you sat down, and everything that asks "which
// day is this" goes through one whole-number day index. Counting days
// as integers also keeps clock changes from skipping or doubling one.

export const DAY = 86400000;
const ROLLOVER = 4 * 3600000;

export function dayNum(t) {
  const d = new Date(t - ROLLOVER);
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY;
}

export function dayKey(n) {
  return new Date(n * DAY).toISOString().slice(0, 10);
}

export function keyToNum(key) {
  const [y, m, d] = key.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / DAY;
}

// 'YYYY-MM-DD' of the study day t falls in.
export function dayOf(t) { return dayKey(dayNum(t)); }

// Noon local time on study day n, a timestamp safely inside that day.
export function noonOf(n) {
  const d = new Date(n * DAY);
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 12).getTime();
}

// "today", "tomorrow", "in 5 days"
export function inDays(n) {
  return n <= 0 ? 'today' : n === 1 ? 'tomorrow' : `in ${n} days`;
}
