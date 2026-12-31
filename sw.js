// Keeps the app working offline. Each version is saved whole and served
// from that copy, so files from two versions never mix. The browser
// notices a changed sw.js, saves the new version next to the old one,
// and the page offers a reload.
//
// tools/build.mjs fills in the version and the list.

const VERSION = 'studyflex-4b5f074d00';
const FILES = [
  'index.html',
  'manifest.webmanifest',
  'css/style.css',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-mask.png',
  'icons/icon.svg',
  'js/ai.js',
  'js/app.js',
  'js/builder.js',
  'js/decks/algebra.js',
  'js/decks/calc1.js',
  'js/decks/chem1.js',
  'js/decks/contest-algebra.js',
  'js/decks/contest-counting.js',
  'js/decks/contest-geometry.js',
  'js/decks/contest-number-theory.js',
  'js/decks/em1.js',
  'js/decks/index.js',
  'js/decks/linalg.js',
  'js/decks/mech1.js',
  'js/decks/multi.js',
  'js/decks/ode1.js',
  'js/decks/spec.js',
  'js/decks/stats.js',
  'js/decks/techniques.js',
  'js/doc.js',
  'js/expr.js',
  'js/fsrs.js',
  'js/fx.js',
  'js/gamify.js',
  'js/rng.js',
  'js/session.js',
  'js/store.js',
  'js/sync.js',
  'js/template.js',
  'js/theme.js',
  'js/time.js',
  'js/ui/add.js',
  'js/ui/ctx.js',
  'js/ui/decks.js',
  'js/ui/dom.js',
  'js/ui/review.js',
  'js/ui/roll.js',
  'js/ui/settings.js',
  'js/ui/skills.js',
  'js/ui/stats.js',
  'js/ui/sync.js',
  'js/ui/today.js',
  'vendor/katex.css',
  'vendor/katex.min.js',
];

const HOME = new URL('./', self.location).href;
const SAVED = new Set(FILES.map(f => new URL(f, HOME).href));

self.addEventListener('install', ev => {
  ev.waitUntil(caches.open(VERSION)
    .then(cache => cache.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', ev => {
  ev.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('studyflex-') && k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', ev => {
  if (ev.request.method !== 'GET') return;
  const url = new URL(ev.request.url);
  const asked = url.origin + url.pathname;
  const file = asked === HOME ? `${HOME}index.html` : asked;
  if (!SAVED.has(file)) return; // practice pages, other sites, sync
  ev.respondWith(caches.open(VERSION)
    .then(cache => cache.match(file))
    .then(saved => saved || fetch(ev.request)));
});
