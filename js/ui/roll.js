// Rolls the blue numbers to their new values, one digit at a time, so it
// is plain that the problem is the same and only the numbers changed.
//
// The real digit stays in the page the whole time: it holds the width,
// and it is what copying and screen readers get. The rolling column sits
// on top and is taken out when it lands. Nothing rolls under
// prefers-reduced-motion.

const INK = '.ink, .katex-html [style*="studynum"]';
const EASE = 'cubic-bezier(.22, 1, .36, 1)';

function numbers(prompt) {
  const walk = document.createTreeWalker(prompt, NodeFilter.SHOW_TEXT);
  const found = [];
  while (walk.nextNode()) {
    const node = walk.currentNode;
    if (/\d/.test(node.data) && node.parentElement.closest(INK)) found.push(node);
  }
  return found;
}

const digitsOf = text => text.replace(/\D/g, '');

// What the numbers in a problem read, to roll from later. Halfway through
// a roll the digits are in pieces, so it answers from memory.
const midRoll = new WeakMap();
export const readNumbers = prompt => !prompt ? [] : midRoll.get(prompt) || numbers(prompt).map(n => n.data);

// The digits a column passes on its way: always upward, ending on `to`.
export function path(from, to) {
  const steps = [from];
  while (steps.at(-1) !== to) steps.push((steps.at(-1) + 1) % 10);
  return steps;
}

// Lines two numbers up from the right, so ones roll to ones and tens to
// tens. A place the old number did not have starts at 0.
export function pairs(before, after) {
  const old = digitsOf(before), now = digitsOf(after);
  return [...now].map((d, i) => [Number(old[old.length - now.length + i] ?? 0), Number(d)]);
}

export function rollNumbers(prompt, before = [], { delay = 0 } = {}) {
  if (!prompt || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const nodes = numbers(prompt);
  const known = before.length === nodes.length;
  const all = [];
  midRoll.set(prompt, nodes.map(n => n.data));
  nodes.forEach((node, n) => {
    const text = node.data, home = node.parentNode;
    const moves = pairs(known ? before[n] : '', text);
    if (moves.every(([from, to]) => from === to)) return;
    const parts = [], rolling = [];
    let place = 0;
    for (const char of text) {
      if (!/\d/.test(char)) { parts.push(document.createTextNode(char)); continue; }
      const [from, to] = moves[place++];
      if (from === to) { parts.push(document.createTextNode(char)); continue; }
      const slot = document.createElement('span'), real = document.createElement('span'), column = document.createElement('span');
      slot.className = 'roll';
      real.textContent = char;
      column.className = 'roll-column';
      column.setAttribute('aria-hidden', 'true');
      const steps = path(from, to);
      column.append(...steps.map(d => Object.assign(document.createElement('span'), { textContent: d })));
      slot.append(real, column);
      parts.push(slot);
      rolling.push(column.animate(
        [{ transform: 'none' }, { transform: `translateY(${-100 * (steps.length - 1) / steps.length}%)` }],
        { duration: 420 + 35 * steps.length, delay: delay + 40 * place, easing: EASE, fill: 'both' }).finished);
    }
    node.replaceWith(...parts);
    all.push(Promise.allSettled(rolling).then(() => {
      parts[0].before(node);
      for (const part of parts) part.remove();
      home.normalize();
    }));
  });
  Promise.all(all).then(() => midRoll.delete(prompt));
}
