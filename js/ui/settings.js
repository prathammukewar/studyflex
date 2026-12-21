import { app, DECKS, changeSettings, replaceState, rebuild, persist } from './ctx.js';
import { h, ask, toast, download, pickFile } from './dom.js';
import { syncPanel, restartSync, signOutSync, signedIn } from './sync.js';
import { exportJSON, importJSON, hydrate } from '../store.js';
import { dayOf, dayNum } from '../time.js';

export const MODELS = [
  ['claude-opus-5-6', 'Claude Opus 5.6, best cards'],
  ['claude-haiku-5-5', 'Claude Haiku 5.5, much cheaper'],
];

export function render() {
  const s = app.state.settings;
  let theme = 'auto';
  try { theme = localStorage.getItem('studyflex-theme') || 'auto'; } catch { /* storage blocked */ }

  const perDay = h('input', { type: 'number', min: '0', max: '50', inputmode: 'numeric', value: String(s.newPerDay), onchange: () => {
    const n = Math.min(50, Math.max(0, Math.round(Number(perDay.value)) || 0));
    perDay.value = String(n);
    changeSettings({ newPerDay: n });
  } });
  const target = select([['0.8', '80%, fewer reviews'], ['0.85', '85%'], ['0.9', '90%, recommended'], ['0.93', '93%'], ['0.95', '95%, many more reviews']], String(s.retention), v => {
    changeSettings({ retention: Number(v) });
    rebuild();
    persist();
  });
  const key = h('input', { type: 'password', autocomplete: 'off', placeholder: 'sk-ant-...', value: s.apiKey || '', onchange: () => {
    app.state.settings.apiKey = key.value.trim() || undefined;
    persist();
    toast(key.value.trim() ? 'Saved in this browser' : 'Key removed');
  } });

  return h('div', { class: 'stack' },
    h('h1', { tabindex: '-1' }, 'Settings'),
    group('Studying',
      row('New cards a day', 'Five is plenty at first. An exam date can raise it.', perDay),
      row('How much to remember', 'Cards come back when your chance of remembering drops to this.', target),
      toggle('Show the clock', 'How fast you answer still sets the grade when it is hidden.', s.clock !== false, on => changeSettings({ clock: on }))),
    group('Reading',
      row('Theme', '', select([['auto', 'Same as my device'], ['light', 'Light'], ['dark', 'Dark']], theme, v => {
        try { localStorage.setItem('studyflex-theme', v); } catch { /* it lasts until the page closes */ }
        window.applyTheme();
      })),
      toggle('Easier reading', 'A plain font with more space between letters and lines.', !!s.cozy, on => { changeSettings({ cozy: on }); applyReading(); })),
    h('section', {}, h('h2', {}, 'Sync between devices'), h('div', { class: 'panel' }, syncPanel())),
    group('Drafting cards with Claude',
      row('Anthropic API key', 'Turns notes, PDFs and photos into cards. The key stays in this browser and is left out of backups.', key),
      row('Model', '', select(MODELS, s.model || MODELS[0][0], v => changeSettings({ model: v })))),
    group('Your data',
      row('Backup', backupLine(), h('div', { class: 'row' },
        h('button', { class: 'plain', onclick: backup }, 'Download'),
        h('button', { class: 'plain', onclick: () => pickFile('.json,application/json', restore) }, 'Restore'))),
      row('Start over', 'Deletes every card, setting and review on this device.', h('button', { class: 'plain bad', onclick: erase }, 'Erase everything'))));
}

const group = (title, ...rows) => h('section', {}, h('h2', {}, title), h('div', { class: 'panel settings' }, rows));

function row(name, note, control) {
  const input = control.matches('input, select');
  return h(input ? 'label' : 'div', { class: 'setting' }, h('span', { class: 'grow' }, name, note && h('span', { class: 'note' }, note)), control);
}

function select(options, value, change) {
  const el = h('select', { onchange: () => change(el.value), value }, options.map(([v, label]) => h('option', { value: v }, label)));
  return el;
}

function toggle(name, note, on, change) {
  const box = h('input', { type: 'checkbox', class: 'switch', role: 'switch', checked: on, onchange: () => change(box.checked) });
  return row(name, note, box);
}

export function applyReading() {
  document.documentElement.classList.toggle('easy', !!app.state.settings.cozy);
}

// ---------- backups ----------

function backupLine() {
  const last = app.state.settings.lastExportAt;
  if (signedIn()) return 'Sync already keeps a copy. A backup is one more.';
  if (!last) return 'Everything is saved in this browser only. A backup is one file with all of it.';
  const days = dayNum(Date.now()) - dayNum(last);
  return `Last backup ${days ? `${days} ${days === 1 ? 'day' : 'days'} ago` : 'today'}.`;
}

function backup() {
  download(`studyflex-${dayOf(Date.now())}.json`, exportJSON(app.state));
  app.state.settings.lastExportAt = Date.now();
  persist();
  app.route();
}

async function restore(file) {
  let next;
  try { next = importJSON(await file.text(), DECKS); }
  catch { toast('That file is not a StudyFlex backup'); return; }
  const count = next.logs.filter(l => l.id && !l.practice).length;
  if (!await ask({ title: 'Restore this backup?', body: `It has ${count.toLocaleString()} reviews and replaces what is on this device now.`, yes: 'Restore' })) return;
  const { apiKey } = app.state.settings; // backups never contain it
  replaceState(next);
  app.state.settings.apiKey = apiKey;
  rebuild();
  persist();
  applyReading();
  restartSync();
  app.route();
  toast('Backup restored');
}

async function erase() {
  const synced = signedIn();
  if (!await ask({ title: 'Erase everything?', danger: true, yes: 'Erase everything',
    body: `This cannot be undone without a backup.${synced ? ' It also signs this device out of sync. Your other devices keep their copy.' : ''}` })) return;
  if (synced) signOutSync(); // otherwise the next sync would bring it all back
  replaceState(hydrate(null, DECKS));
  applyReading();
  location.hash = '#today';
  app.route();
  toast('Erased');
}
