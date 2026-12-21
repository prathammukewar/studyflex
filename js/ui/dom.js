// Small helpers every page uses: building elements, drawing math,
// tooltips, messages, dialogs, files and the clipboard.

import { MARK } from '../template.js';

export const $ = (sel, root = document) => root.querySelector(sel);

// h('button', { class: 'plain', onclick: go }, 'Start'). Strings become
// text, never markup; `html` is only for output of mathHTML below.
export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  const { value, ...rest } = props;
  for (const [k, v] of Object.entries(rest)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'tip') el.dataset.tip = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...present(kids));
  if (value !== undefined) el.value = value; // after the options of a select exist
  return el;
}

// Replaces what is inside an element.
export function put(el, ...kids) {
  el.replaceChildren(...present(kids));
}

// A child left out by a condition is false or undefined, which the
// browser would print as a word.
const present = kids => kids.flat(Infinity).filter(x => x !== undefined && x !== null && x !== false);

export const plural = (n, one, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

// "0:42", "12:05"
export function clockText(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// "40 seconds", "8 minutes"
export function spanText(ms) {
  const s = Math.ceil(ms / 1000);
  return s < 90 ? plural(s, 'second') : plural(Math.round(s / 60), 'minute');
}

// ---------- icons ----------
// Lucide shapes, one size, drawn in the color of the text around them.

const ICONS = {
  plus: 'M5 12h14M12 5v14',
  search: 'M21 21l-4.3-4.3M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z',
  link: 'M9 17H7A5 5 0 0 1 7 7h2M15 7h2a5 5 0 1 1 0 10h-2M8 12h8',
  undo: 'M9 14L4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11',
  chevron: 'M9 18l6-6-6-6',
  refresh: 'M3 12a9 9 0 0 1 15-6.7L21 8M21 3v5h-5M21 12a9 9 0 0 1-15 6.7L3 16M3 21v-5h5',
  check: 'M20 6L9 17l-5-5',
};

export function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', ICONS[name]);
  svg.append(path);
  return svg;
}

// ---------- math ----------

const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// $inline$ and $$display$$. A dollar sign only opens math when no space
// follows it and only closes when no space comes before it and no digit
// after, so "$5 and $10" stays money.
const MATH = /(\$\$[^$]+\$\$|\$[^$\s](?:[^$]*[^$\s])?\$(?!\d))/g;
const [ON, OFF] = MARK;

export function tex(src, display = false) {
  const colored = src.replaceAll(ON, '{\\textcolor{studynum}{').replaceAll(OFF, '}}')
    .replace(/_{6}/g, '\\underline{\\hspace{3em}}');
  return katex.renderToString(colored, { displayMode: display, throwOnError: false, strict: false });
}

export function mathHTML(text) {
  return String(text).split(MATH).map((part, i) => {
    if (i % 2) return part.startsWith('$$') ? tex(part.slice(2, -2), true) : tex(part.slice(1, -1));
    return esc(part).replaceAll(ON, '<span class="ink">').replaceAll(OFF, '</span>')
      .replace(/_{6}/g, '<span class="blank" role="img" aria-label="blank"></span>')
      .replace(/\n/g, '<br>');
  }).join('');
}

export const math = (text, props = {}) => h('div', { ...props, html: mathHTML(text) });

// ---------- messages ----------

let toastTimer = 0;
export function toast(message, action) {
  const box = $('#toast');
  put(box, h('span', {}, message),
    action && h('button', { class: 'text', onclick: () => { hide(); action.run(); } }, action.label));
  box.classList.add('show');
  const hide = () => box.classList.remove('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hide, action ? 9000 : Math.max(2800, message.length * 55));
}

// A question with two buttons. Resolves to true or false; Escape is no.
export function ask({ title, body, yes, no = 'Cancel', danger = false }) {
  return new Promise(resolve => {
    const box = h('dialog', { class: 'dialog', 'aria-label': title },
      h('form', { method: 'dialog' },
        h('h2', {}, title),
        body && (typeof body === 'string' ? h('p', {}, body) : body),
        h('div', { class: 'row end' },
          h('button', { value: 'no', class: 'plain' }, no),
          h('button', { value: 'yes', class: danger ? 'danger' : 'primary', autofocus: !danger }, yes))));
    box.addEventListener('close', () => { box.remove(); resolve(box.returnValue === 'yes'); });
    document.body.append(box);
    box.showModal();
  });
}

export function sheetDialog(title, ...kids) {
  const box = h('dialog', { class: 'dialog', 'aria-label': title },
    h('form', { method: 'dialog' }, h('h2', {}, title), ...kids,
      h('div', { class: 'row end' }, h('button', { class: 'plain', autofocus: true }, 'Close'))));
  box.addEventListener('close', () => box.remove());
  box.addEventListener('click', ev => { if (ev.target === box) box.close(); });
  document.body.append(box);
  box.showModal();
  return box;
}

// Copy, or show the text to copy by hand where the browser says no.
export async function copy(text, done) {
  try {
    await navigator.clipboard.writeText(text);
    toast(done);
  } catch {
    const field = h('textarea', { rows: 4, readonly: true, 'aria-label': 'Text to copy', value: text });
    sheetDialog('Copy this', field);
    field.select();
  }
}

// ---------- files ----------

export function download(name, text) {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'application/json' })), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function pickFile(accept, use, multiple = false) {
  const input = h('input', { type: 'file', accept, multiple });
  input.addEventListener('change', () => { if (input.files.length) use(multiple ? [...input.files] : input.files[0]); });
  input.click();
}

// ---------- tooltips ----------
// Anything with data-tip explains itself on hover or keyboard focus.
// Nothing essential lives only in a tip, since phones have no hover.

export function startTips() {
  const tip = $('#tip');
  let timer = 0, at = null;
  const hide = () => {
    clearTimeout(timer);
    at?.removeAttribute('aria-describedby');
    at = null;
    tip.hidden = true;
  };
  const show = el => {
    hide();
    if (!el.isConnected) return;
    at = el;
    tip.textContent = el.dataset.tip;
    tip.hidden = false;
    el.setAttribute('aria-describedby', 'tip');
    const r = el.getBoundingClientRect(), w = tip.offsetWidth, high = tip.offsetHeight;
    const below = r.bottom + 8 + high < innerHeight - 8;
    tip.style.left = `${Math.max(8, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - 8))}px`;
    tip.style.top = `${below ? r.bottom + 8 : r.top - high - 8}px`;
  };
  document.addEventListener('pointerover', ev => {
    if (ev.pointerType === 'touch') return;
    const el = ev.target.closest?.('[data-tip]');
    if (el === at) return;
    clearTimeout(timer);
    if (el) timer = setTimeout(() => show(el), 250);
    else hide();
  });
  document.addEventListener('focusin', ev => {
    const el = ev.target.closest('[data-tip]');
    if (el && ev.target.matches(':focus-visible') && !ev.target.matches('input, textarea')) show(el);
  });
  document.addEventListener('focusout', hide);
  document.addEventListener('pointerdown', hide, true);
  document.addEventListener('keydown', ev => { if (ev.key === 'Escape') hide(); });
  addEventListener('scroll', hide, { passive: true });
}
