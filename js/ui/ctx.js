// The one shared copy of the app's data, and everything that saves it.

import { DECKS } from '../decks/index.js';
import { load, save, hydrate, rebuildSrs, deckLabel, touchSettings, KEY } from '../store.js';
import { mergeTab } from '../doc.js';
import { toast } from './dom.js';

export { DECKS };

export const app = {
  state: load(DECKS),
  session: null,        // the review in progress
  done: null,           // what the last session looked like, until you leave the page
  route: () => {},      // redraw the page for the current address
  saved: () => {},      // sync listens here
};

export const labelOf = id => deckLabel(app.state, id, DECKS);
export const isBuiltIn = id => DECKS.some(d => d.id === id);
export const pageURL = () => `${location.origin}${location.pathname}`;

let warned = false;
export function persist() {
  try {
    save(app.state);
    warned = false;
  } catch {
    if (!warned) toast('This browser has run out of space, so new reviews are not being saved. Download a backup in Settings.');
    warned = true;
  }
  app.saved();
}

export function changeSettings(change) {
  Object.assign(app.state.settings, change);
  touchSettings(app.state);
  persist();
}

// Start over from a different copy of the data (a backup, or nothing).
// `born` tells other open tabs to drop theirs instead of merging.
export function replaceState(next) {
  app.session = null;
  app.done = null;
  app.state = next;
  app.state.born = Date.now();
  persist();
}

// Another tab saved. Take in what it has that this one does not.
addEventListener('storage', ev => {
  if (ev.key === 'studyflex-theme') { window.applyTheme(); return; }
  if (ev.key !== KEY || !ev.newValue) return;
  let other;
  try { other = hydrate(JSON.parse(ev.newValue), DECKS); } catch { return; }
  if ((other.born || 0) > (app.state.born || 0)) {
    app.session = null;
    app.state = other;
  } else {
    mergeTab(app.state, other, DECKS);
    const { apiKey, lastExportAt } = other.settings; // these belong to the device, so the newest save is right
    Object.assign(app.state.settings, { apiKey, lastExportAt });
  }
  if (!app.session && !document.activeElement?.matches('input, textarea, select')) app.route();
});

export function rebuild() { rebuildSrs(app.state); }
