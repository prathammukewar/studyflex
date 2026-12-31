// When to sync, and the sync part of the Settings page. The syncing
// itself is in ../sync.js.

import { app, DECKS, rebuild } from './ctx.js';
import { h, copy, toast, plural, put } from './dom.js';
import { createSync, SETUP_SQL } from '../sync.js';
import { save } from '../store.js';

const KEY = 'studyflex-sync';
let syncer = null, timer = 0, busy = false, again = false;
let status = '';

const config = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };

function build() {
  const c = config();
  syncer = c?.url && c.anonKey ? createSync({
    url: c.url, anonKey: c.anonKey,
    meta: {
      load: () => config()?.meta || {}, // fresh each time: another tab may have signed in or renewed the token
      save: meta => localStorage.setItem(KEY, JSON.stringify({ ...config(), meta })),
    },
  }) : null;
}
build();

export const signedIn = () => syncer?.user() || null;

function say(text) {
  status = text;
  const el = document.querySelector('#sync-status');
  if (el) el.textContent = text;
}

// A few seconds after the last change, and never in the middle of a session.
app.saved = () => {
  if (!signedIn()) return;
  clearTimeout(timer);
  timer = setTimeout(sync, 4000);
};

export async function sync() {
  if (!signedIn()) return;
  if (app.session) { say('This will sync when you finish the session you have open.'); return; }
  if (busy) { again = true; return; }
  busy = true;
  clearTimeout(timer);
  say('Syncing...');
  const { state } = app;
  try {
    const r = await syncer.sync(state, DECKS);
    if (state !== app.state) return; // replaced while we were talking to the server
    if (r.pulled || r.docChanged) {
      rebuild();
      if (!app.session && !document.activeElement?.matches('input, textarea, select')) app.route();
    }
    save(state);
    const news = [r.pushed && `${plural(r.pushed, 'review')} sent`, r.pulled && `${r.pulled} received`].filter(Boolean).join(', ');
    say(`Synced at ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}${news ? `: ${news}` : ''}.`);
  } catch (e) {
    say(explain(e.message) || `Sync stopped: ${e.message}`);
  } finally {
    busy = false;
    if (again) { again = false; sync(); }
  }
}

function explain(message) {
  if (/permission denied|42501/.test(message)) return 'The tables are there but not open to signed-in users. Run the setup SQL again in Supabase.';
  if (/sf_logs|sf_state|schema cache/.test(message)) return 'The tables are missing. Run the setup SQL in Supabase first.';
  if (/Failed to fetch|NetworkError|Load failed/.test(message)) return 'Could not reach your project. Your reviews are safe here and will sync later.';
  if (message === 'timed out') return 'Your project took too long to answer. Your reviews are safe here and will sync later.';
  if (/refresh token|JWT|not signed in/i.test(message)) return 'Your sign-in ran out. Sign out, then sign in again. Your reviews are safe here.';
  if (/^\d{3}$/.test(message)) return 'Your project did not answer properly. Check in Supabase that it is not paused, then try again.';
  return '';
}

// Used after restoring a backup, so everything is compared again.
export function restartSync() {
  if (!signedIn()) return;
  syncer.restart(app.state);
  sync();
}

export function signOutSync() {
  syncer?.signOut();
  say('');
}

// ---------- the panel in Settings ----------

export function syncPanel() {
  const box = h('div', { class: 'stack tight' });
  const draw = () => put(box, ...(!syncer ? setup() : signedIn() ? on() : account()),
    h('p', { class: 'note', id: 'sync-status', role: 'status' }, status));

  const setup = () => {
    const url = h('input', { type: 'url', placeholder: 'https://abcd.supabase.co', id: 'sync-url', spellcheck: 'false' });
    const key = h('input', { type: 'text', placeholder: 'sb_publishable_...', id: 'sync-key', autocomplete: 'off', spellcheck: 'false' });
    return [
      h('p', {}, 'Use StudyFlex on your phone and laptop with the same history. Your data goes to a free Supabase project that belongs to you.'),
      h('ol', { class: 'steps-text' },
        h('li', {}, 'Make a project at ', h('a', { href: 'https://supabase.com', target: '_blank', rel: 'noopener' }, 'supabase.com'), '.'),
        h('li', {}, 'Open its SQL editor, paste this, and run it. ',
          h('button', { class: 'plain small', onclick: () => copy(SETUP_SQL, 'Setup SQL copied') }, 'Copy setup SQL')),
        h('li', {}, 'Copy the project URL and the publishable key from its API settings to here.')),
      h('form', { class: 'fields', onsubmit: ev => {
        ev.preventDefault();
        const at = url.value.trim().replace(/\/+$/, '');
        if (!/^https:\/\/\S+$/.test(at) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(at)) { say('The project URL starts with https://'); return; }
        if (/^sb_secret_/.test(key.value.trim())) { say('That is the secret key. Use the one that starts with sb_publishable_.'); return; }
        if (!key.value.trim()) { say('Paste the publishable key too.'); return; }
        localStorage.setItem(KEY, JSON.stringify({ url: at, anonKey: key.value.trim(), meta: {} }));
        build();
        say('');
        draw();
      } },
        h('label', {}, 'Project URL', url), h('label', {}, 'Publishable key', key),
        h('div', { class: 'row' }, h('button', { class: 'primary' }, 'Continue')))];
  };

  const account = () => {
    const email = h('input', { type: 'email', id: 'sync-email', autocomplete: 'username' });
    const pass = h('input', { type: 'password', id: 'sync-pass', autocomplete: 'current-password' });
    const go = async create => {
      if (!email.value.trim() || !pass.value) { say('Fill in both boxes.'); return; }
      say(create ? 'Creating the account...' : 'Signing in...');
      try {
        const user = await syncer[create ? 'signUp' : 'signIn'](email.value.trim(), pass.value);
        if (!user) { say('Check your email for a link from Supabase, then sign in here.'); return; }
        syncer.restart(app.state);
        draw();
        sync();
      } catch (e) { say(explain(e.message) || e.message); }
    };
    return [
      h('p', {}, 'Sign in with the account you want on every device. It lives in your own project.'),
      h('form', { class: 'fields', onsubmit: ev => { ev.preventDefault(); go(false); } },
        h('label', {}, 'Email', email), h('label', {}, 'Password', pass),
        h('div', { class: 'row' },
          h('button', { class: 'primary' }, 'Sign in'),
          h('button', { type: 'button', class: 'plain', onclick: () => go(true) }, 'Create account'),
          h('button', { type: 'button', class: 'text', onclick: () => { localStorage.removeItem(KEY); build(); say(''); draw(); } }, 'Use a different project')))];
  };

  const on = () => [
    h('p', {}, 'Signed in as ', h('b', {}, signedIn()), '. It syncs by itself after every session.'),
    h('div', { class: 'row' },
      h('button', { class: 'plain', onclick: sync }, 'Sync now'),
      h('button', { class: 'plain', onclick: () => { signOutSync(); draw(); toast('Signed out. Everything is still on this device.'); } }, 'Sign out'))];

  draw();
  return box;
}
