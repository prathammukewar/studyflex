// Writes the parts of the site that are made from other files: the
// practice pages, the sitemap, and the file list and version in sw.js.
// Run it after changing anything the site serves:
//
//   node tools/build.mjs
//   node tools/build.mjs --check    fails if something is out of date

import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://prathammukewar.github.io/studyflex/';
const checking = process.argv.includes('--check');

globalThis.katex = createRequire(import.meta.url)('../vendor/katex.min.js');
const { mathHTML, tex } = await import('../js/ui/dom.js');
const { DECKS } = await import('../js/decks/index.js');
const { draw, fill, referenceText, renderCloze, isProse } = await import('../js/template.js');
const { slug } = await import('../js/builder.js');

const read = path => readFileSync(join(ROOT, path), 'utf8');
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const cap = s => s[0].toUpperCase() + s.slice(1);

const stale = [];
function put(path, text) {
  const full = join(ROOT, path);
  if (existsSync(full) && readFileSync(full, 'utf8') === text) return;
  stale.push(path);
  if (checking) return;
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, text);
}

// ---------- practice pages ----------

const CHEVRON = '<svg viewBox="0 0 24 24" class="icon" aria-hidden="true"><path d="M9 18l6-6-6-6"/></svg>';

const fileOf = deck => `${slug(deck.name)}.html`;
const skillsOf = deck => [...new Set(deck.templates.flatMap(t => t.skills))];

function page({ title, description, path, body }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${SITE}${path}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:image" content="${SITE}docs/card.png">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#F4F6F2">
<link rel="icon" href="../icons/icon.svg" type="image/svg+xml">
<script src="../js/theme.js"></script>
<link rel="stylesheet" href="../vendor/katex.css">
<link rel="stylesheet" href="../css/style.css">
</head>
<body>
<header class="top">
  <a class="wordmark" href="../">StudyFlex</a>
  <nav aria-label="Pages"><a href="../">Open the app</a><a href="./"${path === 'practice/' ? ' aria-current="page"' : ''}>All topics</a></nav>
</header>
<main id="main">
<div class="stack">
${body}
</div>
</main>
<footer>
  <span>Free and open source, no account.</span>
  <a href="https://github.com/prathammukewar/studyflex">Source</a>
</footer>
</body>
</html>
`;
}

// One worked problem, drawn the same way every time so the page only
// changes when the card does.
function example(tpl) {
  const params = draw(tpl, 11), a = tpl.answer;
  if (a.type === 'cloze') params._cloze = 0;
  const prompt = a.type === 'cloze' ? renderCloze(fill(tpl.prompt, params, true), 0) : fill(tpl.prompt, params, true);
  let answer = '';
  if (a.type === 'steps') answer = `<ol class="steps-text">${a.steps.map(s => `<li>${mathHTML(fill(s, params))}</li>`).join('')}</ol>`;
  else if (a.type !== 'self') {
    const ref = referenceText(tpl, params);
    answer = `<p><b>Answer:</b> ${isProse(tpl) || a.type === 'choice' ? mathHTML(ref) : tex(ref)}${a.unit ? ` ${esc(a.unit)}` : ''}</p>`;
  }
  const solution = tpl.solution ? `<div class="solution">${mathHTML(fill(tpl.solution, params))}</div>` : '';
  return `<div class="sheet"><div class="work">
<div class="prompt mini">${mathHTML(prompt)}</div>
<details class="more"><summary>${CHEVRON}Show the solution</summary>${solution}${answer}</details>
</div></div>`;
}

for (const deck of DECKS) {
  const topics = skillsOf(deck).map(skill => {
    const tpl = deck.templates.find(t => t.skills[0] === skill) || deck.templates.find(t => t.skills.includes(skill));
    return `<section class="example" id="${slug(skill)}">
<h2>${esc(cap(skill))}</h2>
${example(tpl)}
<p><a class="button plain" href="../#practice=${encodeURIComponent(skill)}">Practice ${esc(skill)}</a></p>
</section>`;
  });
  const numbers = deck.id !== 'techniques';
  put(`practice/${fileOf(deck)}`, page({
    title: numbers ? `${deck.name} practice problems with solutions` : `${deck.name}: study methods that hold up in tests`,
    description: numbers
      ? `Free ${deck.name.toLowerCase()} practice (${deck.about}). Worked examples for ${skillsOf(deck).slice(0, 4).join(', ')} and more, with new numbers every time you try.`
      : `${deck.about}. Short cards on the study methods that hold up in experiments, and why they work.`,
    path: `practice/${fileOf(deck)}`,
    body: `<div class="stack tight">
<h1>${esc(deck.name)}${numbers ? ' practice problems' : ''}</h1>
<p class="lead">${numbers ? 'One worked example for each topic. In the app the numbers change every time, and it checks the answer you type.' : 'One card for each method. The app brings them back on a schedule so they stick.'}</p>
<p><a class="button primary big" href="../#start=${deck.id}">Study this deck</a></p>
</div>
${topics.join('\n')}`,
  }));
}

const subjects = DECKS.filter(d => d.id !== 'techniques');
const cards = subjects.reduce((n, d) => n + d.templates.length, 0);
put('practice/index.html', page({
  title: 'Practice problems by topic - StudyFlex',
  description: `${cards} kinds of practice problem in ${subjects.length} subjects, from algebra to electromagnetism, with worked solutions. Free, no account.`,
  path: 'practice/',
  body: `<div class="stack tight">
<h1>Practice problems by topic</h1>
<p class="lead">${cards} kinds of problem in ${subjects.length} subjects. Each one comes with a worked solution, and gets new numbers every time you try it.</p>
</div>
<div class="topics">
${DECKS.map(deck => `<section>
<h2><a href="${fileOf(deck)}">${esc(deck.name)}</a></h2>
<ul>
${skillsOf(deck).map(s => `<li><a href="${fileOf(deck)}#${slug(s)}">${esc(cap(s))}</a></li>`).join('\n')}
</ul>
</section>`).join('\n')}
</div>`,
}));

put('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${['', 'practice/', ...DECKS.map(d => `practice/${fileOf(d)}`)].map(p => `  <url><loc>${SITE}${p}</loc></url>`).join('\n')}
</urlset>
`);

// ---------- service worker ----------

const walk = dir => readdirSync(join(ROOT, dir)).sort().flatMap(name => {
  const path = `${dir}/${name}`;
  return statSync(join(ROOT, path)).isDirectory() ? walk(path) : name.startsWith('.') ? [] : [path];
});
const files = ['index.html', 'manifest.webmanifest', ...['css', 'icons', 'js', 'vendor'].flatMap(walk)];
const hash = createHash('sha256');
for (const f of files) hash.update(f).update(readFileSync(join(ROOT, f)));
const version = hash.digest('hex').slice(0, 10);

put('sw.js', read('sw.js')
  .replace(/const VERSION = '.*';/, `const VERSION = 'studyflex-${version}';`)
  .replace(/const FILES = \[[\s\S]*?\];/, `const FILES = [\n${files.map(f => `  '${f}',`).join('\n')}\n];`));

if (checking && stale.length) {
  console.error(`Out of date: ${stale.join(', ')}\nRun node tools/build.mjs and commit the result.`);
  process.exit(1);
}
console.log(stale.length ? `wrote ${stale.join(', ')}` : 'everything is up to date');
