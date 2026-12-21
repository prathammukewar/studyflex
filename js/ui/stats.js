// The numbers, the calendar, and badges.

import { app } from './ctx.js';
import { h, icon, plural } from './dom.js';
import { streakNow, longestStreak, recallRate, earnedBadges, BADGES } from '../gamify.js';
import { dayNum, noonOf } from '../time.js';

export function render() {
  const { state } = app, now = Date.now(), today = dayNum(now);
  const reviews = state.logs.filter(l => l.id && !l.practice);
  if (!reviews.length) {
    return h('div', { class: 'stack' }, h('h1', { tabindex: '-1' }, 'Stats'), h('p', { class: 'lead' }, 'Your calendar and records start with your first review.'),
      h('div', { class: 'row' }, h('a', { class: 'primary button', href: '#today' }, 'Go to Today')));
  }
  const perDay = new Map();
  for (const l of reviews) perDay.set(dayNum(l.t), (perDay.get(dayNum(l.t)) || 0) + 1);
  const answers = state.logs.filter(l => l.ms);
  const week = answers.filter(l => today - dayNum(l.t) < 7).reduce((a, l) => a + Math.min(l.ms, 600000), 0);
  const streak = streakNow(state, now), timed = state.logs.reduce((a, l) => a + (l.lock || 0), 0);
  const recall = recallRate(state), target = Math.round(state.settings.retention * 100);

  return h('div', { class: 'stack' },
    h('h1', { tabindex: '-1' }, 'Stats'),
    h('dl', { class: 'figures' },
      figure('Streak', plural(streak, 'day'), state.gamify.freezes ? `${plural(state.gamify.freezes, 'freeze')} saved for a missed day` : 'Seven in a row earns a freeze'),
      figure('Reviews', reviews.length.toLocaleString(), `${perDay.get(today) || 0} today`),
      figure('Study time', hours(week), 'in the last 7 days'),
      figure('Remembered', recall ? `${Math.round(recall.rate * 100)}%` : 'Not yet', recall ? `of your last ${recall.n} reviews, aiming for ${target}%` : 'Shows up after 10 repeat reviews')),
    recall && recall.n >= 30 && Math.abs(recall.rate * 100 - target) >= 8 ? h('p', { class: 'note' }, recall.rate * 100 < target
      ? 'You are forgetting more than planned. Fewer new cards a day usually fixes it.'
      : 'You remember more than planned, so you have room for more new cards a day.') : '',
    h('section', {}, h('h2', {}, 'Calendar'), calendar(perDay, today)),
    h('section', {}, h('h2', {}, 'Records'),
      h('ul', { class: 'list' },
        record('Longest streak', plural(longestStreak(state), 'day')),
        record('Most reviews in a day', String(Math.max(...perDay.values()))),
        record('Days studied', String(perDay.size)),
        timed ? record('Timed sessions', hours(timed * 60000)) : '')),
    h('section', {}, h('h2', {}, 'Badges'), badges(state)));
}

const hours = ms => (ms < 5400000 ? plural(Math.round(ms / 60000), 'minute') : `${(ms / 3600000).toFixed(1)} hours`);
const figure = (name, value, note) => h('div', {}, h('dt', {}, name), h('dd', { class: 'num' }, value), h('dd', { class: 'note' }, note));
const record = (name, value) => h('li', {}, h('span', { class: 'grow' }, name), h('span', { class: 'num' }, value));

// Half a year, one square per day, a column per week.
function calendar(perDay, today) {
  const weekday = new Date(noonOf(today)).getDay(), first = today - weekday - 25 * 7;
  const busiest = Math.max(8, ...perDay.values());
  const cells = [], months = [];
  let shown = -1;
  for (let week = 0; week < 26; week++) {
    const start = new Date(noonOf(first + week * 7));
    if (start.getMonth() !== shown && start.getDate() <= 7) {
      shown = start.getMonth();
      months.push(h('span', { style: `grid-column:${week + 1}` }, start.toLocaleDateString(undefined, { month: 'short' })));
    }
  }
  for (let d = first; d <= today; d++) {
    const n = perDay.get(d) || 0, date = new Date(noonOf(d)).toLocaleDateString(undefined, { month: 'long', day: 'numeric' });
    cells.push(h('i', { class: n ? `l${Math.min(4, 1 + Math.floor(3.99 * n / busiest))}` : '', tip: `${date}: ${n ? plural(n, 'review') : 'nothing'}` }));
  }
  const total = [...perDay].filter(([d]) => d >= first).reduce((a, [, n]) => a + n, 0);
  const box = h('div', { class: 'calendar', role: 'img', 'aria-label': `${plural(total, 'review')} in the last six months` },
    h('div', { class: 'months', 'aria-hidden': 'true' }, months), h('div', { class: 'days' }, cells));
  requestAnimationFrame(() => { box.scrollLeft = box.scrollWidth; }); // on a phone, start at this week
  return box;
}

function badges(state) {
  const have = new Set(earnedBadges(state));
  return h('ul', { class: 'badges' }, BADGES.map(b => h('li', { class: have.has(b.id) ? 'have' : '' },
    h('span', { class: 'badge-mark' }, have.has(b.id) && icon('check')),
    h('b', {}, b.name), h('span', { class: 'note' }, b.desc), h('span', { class: 'sr' }, have.has(b.id) ? 'Earned' : 'Not earned yet'))));
}
