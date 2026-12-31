// Clicks through the app in a real browser. It needs Playwright, which
// is not part of the repo: npm install --no-save playwright @axe-core/playwright
// Then: node test/ui.mjs, with part of a test name or --part 1/3 to run fewer

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import { DECKS } from '../js/decks/index.js';
import { draw, referenceText } from '../js/template.js';
import { startMock } from './mock-supabase.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };

const server = createServer(async (req, res) => {
  let path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (path.endsWith('/')) path += 'index.html';
  try {
    const body = await readFile(join(ROOT, path));
    res.writeHead(200, { 'content-type': TYPES[extname(path)] || 'application/octet-stream', 'cache-control': 'no-store' }).end(body);
  } catch { res.writeHead(404).end('not found'); }
});
await new Promise(go => server.listen(0, go));
const { port } = server.address();
const HOME = `http://localhost:${port}/`;      // no service worker here
const INSTALLED = `http://127.0.0.1:${port}/`; // and one here

const browser = await chromium.launch();
const tests = [];
const test = (name, run) => tests.push({ name, run });
let trouble = [];

function ok(cond, what) { if (!cond) throw new Error(what); }
function same(a, b, what) { ok(JSON.stringify(a) === JSON.stringify(b), `${what}: got ${JSON.stringify(a)}, wanted ${JSON.stringify(b)}`); }

async function visit(hash = '', { url = HOME, ...options } = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 }, reducedMotion: 'reduce', ...options });
  context.setDefaultTimeout(8000);
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: url.slice(0, -1) });
  const page = await tab(context);
  await page.goto(url + hash);
  await page.locator('#main > *').first().waitFor();
  return page;
}

async function tab(context) {
  const page = await context.newPage();
  page.on('pageerror', e => trouble.push(`page error: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error' && !/ERR_INTERNET_DISCONNECTED|status of 4\d\d/.test(m.text())) trouble.push(`console: ${m.text()}`); });
  return page;
}

const button = (page, name) => page.getByRole('button', { name, exact: true });
const text = (page, sel) => page.locator(sel).first().innerText();
const state = page => page.evaluate(() => JSON.parse(localStorage.getItem('studyflex-v1')));
const answered = async page => (await state(page)).logs.filter(l => l.id).length;
const next = async page => { await page.waitForTimeout(230); await page.keyboard.press('Enter'); };

const NOTES = 'capital of France\tParis\ncapital of Japan\tTokyo\ncapital of Peru\tLima';
const CAPITAL = { France: 'Paris', Japan: 'Tokyo', Peru: 'Lima' };

async function addNotes(page, notes = NOTES, deck = 'Capitals') {
  await page.goto(`${new URL(page.url()).origin}/#add`);
  await page.getByLabel('Deck', { exact: true }).selectOption('');
  await page.getByLabel('New deck name').fill(deck);
  await page.getByLabel('Your notes').fill(notes);
  await page.getByRole('button', { name: /^Add \d+ cards?$/ }).click();
  await page.getByText(/^Added \d+ cards? to /).waitFor();
}

// Start from the message that follows adding cards.
async function study(page, label = 'Study them now') {
  await button(page, label).click();
  await page.locator('.answer:focus').waitFor();
}

const rightAnswer = async page => CAPITAL[/of (\w+)/.exec(await text(page, '.review .prompt'))[1]];

// ---------- the tests ----------

test('first visit: try a problem, pick a subject', async () => {
  const page = await visit();
  same(await text(page, 'h1'), 'Flashcards where the numbers change', 'headline');
  const box = page.locator('.sample');
  const a = /sin\D*?(\d+)/s.exec((await box.locator('.prompt .katex-mathml annotation').last().textContent()))[1];
  await box.getByLabel('Your answer').fill(`${a}cos(${a}x)`);
  await box.getByLabel('Your answer').press('Enter');
  await box.getByText('Right. Next time it has different numbers.').waitFor();
  await box.getByLabel('Your answer').fill('x');
  await button(page, 'Check').click();
  await box.getByText('Not quite. The answer is').waitFor();
  await button(page, 'New numbers').click();
  ok(!await box.locator('.verdict').innerText(), 'new numbers clear the verdict');
  await page.getByRole('button', { name: /^Mechanics/ }).click();
  await page.locator('.review').waitFor();
  ok(/5 left/.test(await text(page, '.cells')), 'five problems to start with');
});

test('new numbers roll in without moving the words, then leave no trace', async () => {
  const page = await visit('', { reducedMotion: 'no-preference' });
  const look = () => page.locator('.sample .prompt').evaluate(p => {
    const copy = p.cloneNode(true);
    copy.querySelectorAll('.roll-column').forEach(c => c.remove());
    return { said: copy.textContent, rolling: p.querySelectorAll('.roll').length, height: p.getBoundingClientRect().height };
  });
  const again = button(page, 'New numbers');
  let rolled = 0;
  for (let i = 0; i < 6; i++) {
    await again.click();
    const during = await look();
    rolled += during.rolling;
    if (i === 2) await again.click(); // impatient
    const middle = await look();
    await page.waitForFunction(() => !document.querySelector('.roll'));
    same({ ...await look(), rolling: middle.rolling }, middle, 'the same words and height before and after it lands');
  }
  ok(rolled > 3, `digits rolled: ${rolled}`);

  const still = await visit();
  await button(still, 'New numbers').click();
  same(await still.locator('.roll').count(), 0, 'nothing rolls when motion is reduced');
});

test('every page passes the accessibility checks in both themes', async () => {
  for (const colorScheme of ['light', 'dark']) {
    const page = await visit('', { colorScheme });
    const scan = async where => {
      const { violations } = await new AxeBuilder({ page }).analyze();
      same(violations.map(v => `${v.id}: ${v.nodes[0].target}`), [], `${colorScheme} ${where}`);
    };
    await scan('welcome');
    await page.evaluate(() => { location.hash = '#start=calc1'; });
    await button(page, 'Start').waitFor();
    for (const hash of ['today', 'decks', 'add', 'skills', 'stats', 'settings']) {
      await page.evaluate(h => { location.hash = h; }, hash);
      await page.waitForTimeout(100);
      if (hash === 'decks') await page.locator('.deck summary').nth(1).click();
      if (hash === 'add') for (const name of ['One card', 'Number problem', 'Advanced']) { await button(page, name).click(); await scan(name); }
      await scan(hash);
    }
    await page.evaluate(() => { location.hash = '#today'; });
    await button(page, 'Start').click();
    await page.locator('.review').waitFor();
    await scan('a problem');
    await page.locator('.give-up').click();
    await page.locator('.verdict').waitFor();
    await scan('its solution');
    for (const path of ['practice/', 'practice/mechanics.html']) { await page.goto(HOME + path); await scan(path); }
    await page.context().close();
  }
});

test('cards from notes, reviewed with the keyboard only', async () => {
  const page = await visit();
  await addNotes(page);
  await study(page);

  await page.keyboard.type((await rightAnswer(page)).toLowerCase()); // typing starts in the box
  await page.keyboard.press('Enter');
  await page.getByText('Right', { exact: true }).waitFor().catch(() => {});
  ok((await text(page, '.verdict')).startsWith('Right'), 'case does not matter');
  await next(page);

  const second = await rightAnswer(page);
  await page.keyboard.type('Atlantis');
  await page.keyboard.press('Enter');
  ok((await text(page, '.verdict')).startsWith('Not quite'), 'a wrong answer');
  ok((await text(page, '.reference')).includes(second), 'shows the right one');
  await next(page);
  same(await answered(page), 2, 'both are saved');

  await button(page, 'Undo').click();
  same(await answered(page), 1, 'undo takes the last one back');
  same(await rightAnswer(page), second, 'and shows that card again');
  await page.keyboard.type('Atlantis');
  await page.keyboard.press('Enter');
  await next(page);

  await page.locator('.review .prompt').waitFor();
  await page.keyboard.type(await rightAnswer(page));
  await page.keyboard.press('Enter');
  await next(page);
  ok(/Try again/.test(await text(page, '.cells')), 'the missed card comes back');
  await page.keyboard.type(second);
  await page.keyboard.press('Enter');
  await next(page);
  same(await text(page, 'h1'), '2 of 3 right', 'the summary counts first tries');
});

test('ending early keeps the answer on the screen', async () => {
  const page = await visit();
  await addNotes(page);
  await study(page);
  await page.keyboard.type(await rightAnswer(page));
  await page.keyboard.press('Enter');
  await page.locator('.verdict').waitFor();
  await page.keyboard.press('Escape');
  await page.getByText('1 of 1 right').waitFor();
  same(await answered(page), 1, 'Escape saves it');

  await page.getByRole('button', { name: /^Keep going/ }).click();
  await page.locator('.answer:focus').waitFor();
  await page.keyboard.type(await rightAnswer(page));
  await page.keyboard.press('Enter');
  await page.locator('.verdict').waitFor();
  await page.reload();
  await button(page, 'Start').waitFor();
  same(await answered(page), 2, 'so does closing the page');
});

test('an answer you insist on is remembered', async () => {
  const page = await visit();
  await addNotes(page, 'fastest land animal\tcheetah');
  await study(page, 'Study it now');
  await page.keyboard.type('the cheeta cat');
  await page.keyboard.press('Enter');
  await button(page, 'My answer was right').click();
  ok((await text(page, '.verdict')).startsWith('Right'), 'it flips to right');
  await next(page);
  await page.getByText('1 of 1 right').waitFor();
  same(Object.values((await state(page)).templates).find(e => e.also)?.also, ['the cheeta cat'], 'and the card takes it next time');
});

test('single cards, number problems, and editing in the middle of a session', async () => {
  const page = await visit('#add');
  await button(page, 'One card').click();
  await page.getByLabel('Question').fill('What is $\\int_0^1 x^2\\,dx$?');
  await page.getByLabel('Answer', { exact: true }).fill('1/3');
  await button(page, 'Add card').click();
  await study(page, 'Study it now');
  await page.keyboard.type('0.333');
  await page.keyboard.press('Enter');
  ok((await text(page, '.verdict')).startsWith('Right'), '0.333 is one third');
  await next(page);

  await page.goto(`${HOME}#add`);
  await button(page, 'Number problem').click();
  await page.getByLabel('Problem').fill('A car at {v=12} m/s brakes at {a=3} m/s^2. How far does it go, in meters?');
  await page.getByLabel('Answer as a formula').fill('v^2/(2a)');
  await page.locator('.sample-draw').nth(2).waitFor();
  await button(page, 'Add card').click();
  await study(page, 'Study it now');
  const [, v, a] = /at (\d+) m\/s brakes at (\d+) m\/s²/.exec(await text(page, '.review .prompt'));
  await page.keyboard.type('nonsense(');
  await page.keyboard.press('Enter');
  ok(/can't be read|bracket|parenthes/i.test(await text(page, '.problem-note')), 'an unreadable answer is not a miss');
  await page.locator('.answer').fill(`${v}^2/(2*${a})`);
  await page.keyboard.press('Enter');
  ok((await text(page, '.verdict')).startsWith('Right'), 'the formula is checked');

  await page.getByRole('link', { name: 'Edit card' }).click();
  await page.getByLabel('Problem').fill('A bus at {v=12} m/s brakes at {a=3} m/s^2. How far does it go, in meters?');
  await button(page, 'Save').click();
  await page.locator('.review').waitFor();
  same(await answered(page), 1, 'the session waits');
});

test('decks: search, switch, exam date, rename, share, delete', async () => {
  const page = await visit();
  await addNotes(page);
  await page.goto(`${HOME}#decks`);
  await page.getByLabel('Search cards').fill('chain rule');
  await page.locator('.cards li').first().waitFor(); // the list waits for a pause in typing
  ok(await page.locator('.cards li').count() > 3, 'search finds built-in cards');
  await page.getByLabel('Search cards').fill('');
  const own = page.locator('.deck-row').first();
  await own.locator('summary').click();
  await own.getByLabel('Exam date').fill(new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10));
  await page.getByText('Reviews for Capitals now lead up to that day').waitFor();
  await button(page, 'Rename').click();
  await page.getByLabel('Deck name').fill('World capitals');
  await page.locator('dialog').getByRole('button', { name: 'Rename' }).click();
  await page.getByText('World capitals').first().waitFor();
  await button(page, 'Copy link').click();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  ok(link.includes('#deck='), 'the link carries the deck');

  const friend = await visit(link.slice(HOME.length));
  await friend.getByText('Add "World capitals"?').waitFor();
  await button(friend, 'Add deck').click();
  await friend.getByText('Added 3 cards').waitFor();
  await friend.goto(link);
  await friend.getByText('You already have every card in that link').waitFor();

  await button(page, 'Delete deck').click();
  await page.locator('dialog').getByRole('button', { name: 'Delete deck' }).click();
  await page.waitForTimeout(100);
  same(await page.getByText('World capitals').count(), 0, 'a deleted deck is gone');
  const toggle = page.getByRole('switch', { name: 'Chemistry in your daily reviews' });
  await toggle.click();
  same(await page.getByRole('switch', { name: 'Chemistry in your daily reviews' }).getAttribute('aria-checked'), 'true', 'a deck switches on');
});

test('links: one deck, one skill, one exact problem, and broken ones', async () => {
  const page = await visit('#start=linalg');
  await page.getByText('Linear algebra is ready').waitFor();
  await page.goto(`${HOME}?1#practice=chain%20rule`);
  await page.locator('.review').waitFor();
  ok(/chain rule/.test(await text(page, '.cell-skill')), 'practice opens on the skill');

  const tpl = DECKS.flatMap(d => d.templates).find(t => t.id === 'calc1/chain-sin');
  await page.goto(`${HOME}?2#try=calc1/chain-sin~3~12`);
  await button(page, 'Show me').click();
  await page.locator('.answer').fill(answerTo(tpl, 3));
  await page.keyboard.press('Enter');
  ok(/your friend took 12 seconds/.test(await text(page, '.verdict')), 'both times are shown');
  await next(page);
  await page.getByText('You got it').waitFor();

  for (const hash of ['#try=calc1/nope~3', '#deck=garbage', '#toString', '#edit=nope', '#practice=nope']) {
    await page.goto(`${HOME}?${encodeURIComponent(hash)}${hash}`);
    await page.locator('#main h1').waitFor();
  }
});

// What a person would type for a card drawn with this seed.
function answerTo(tpl, seed) {
  const a = draw(tpl, seed).a;
  return `${a}cos(${a}x)`;
}

test('a timed session keeps going and survives a look at another page', async () => {
  const page = await visit();
  await addNotes(page);
  await study(page);
  await page.keyboard.type(await rightAnswer(page));
  await page.keyboard.press('Enter');
  await page.locator('.verdict').waitFor();
  await page.keyboard.press('Escape');
  await button(page, 'Stop here').click();
  await page.getByLabel('Length of a timed session').selectOption('15');
  await button(page, 'Start timer').click();
  ok(/1[45]:\d\d left/.test(await text(page, '.review-bar')), 'the timer shows');
  await page.getByRole('link', { name: 'Decks', exact: true }).click();
  await page.getByRole('heading', { name: 'Decks' }).waitFor();
  await page.getByRole('link', { name: 'Today', exact: true }).click();
  await page.locator('.review').waitFor();
  for (let i = 0; i < 4; i++) {
    await page.locator('.answer').fill(await rightAnswer(page));
    await page.locator('.answer').press('Enter');
    await next(page);
  }
  await page.locator('.review').waitFor(); // two cards were left, and the rest is practice
  await button(page, 'End').click();
  await page.getByText(/^\d of \d right$/).waitFor();
});

test('two tabs do not overwrite each other', async () => {
  const one = await visit();
  await addNotes(one);
  const two = await tab(one.context());
  await two.goto(HOME);
  await study(one);
  await addNotes(two, 'largest planet\tJupiter', 'Space');
  await one.locator('.answer').fill(await rightAnswer(one));
  await one.keyboard.press('Enter');
  await next(one);
  await one.waitForTimeout(200);
  const saved = await state(one);
  ok(saved.logs.some(l => l.id) && Object.values(saved.settings.deckNames).includes('Space'), 'the review and the new deck are both there');
});

test('settings, backup and restore', async () => {
  const page = await visit();
  await addNotes(page);
  await page.goto(`${HOME}#settings`);
  await page.getByLabel(/^New cards a day/).fill('9');
  await page.getByLabel(/^New cards a day/).press('Tab');
  await page.getByLabel(/^Theme/).selectOption('dark');
  same(await page.evaluate(() => getComputedStyle(document.body).backgroundColor !== 'rgb(244, 246, 242)'), true, 'dark applies at once');
  await page.getByLabel(/^Easier reading/).check();
  await page.getByLabel(/^Anthropic API key/).fill('sk-ant-not-a-key');
  await page.getByLabel(/^Anthropic API key/).press('Tab');
  const [file] = await Promise.all([page.waitForEvent('download'), button(page, 'Download').click()]);
  const backup = await readFile(await file.path(), 'utf8');
  ok(!backup.includes('sk-ant'), 'the key is not in the backup');

  const other = await visit('#settings');
  const [chooser] = await Promise.all([other.waitForEvent('filechooser'), button(other, 'Restore').click()]);
  await chooser.setFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(backup) });
  const confirm = other.locator('dialog .primary, dialog .danger').first();
  await confirm.waitFor({ timeout: 1500 }).then(() => confirm.click()).catch(() => {});
  await other.waitForTimeout(300);
  await other.goto(`${HOME}#decks`);
  await other.getByText('Capitals').first().waitFor();
  same((await state(other)).settings.newPerDay, 9, 'settings come along');
});

test('sync between two devices', async () => {
  const mock = await startMock();
  try {
    const connect = async (page, create, says = /^Synced/) => {
      await page.goto(`${HOME}#settings`);
      await page.getByLabel('Project URL').fill(mock.url);
      await page.getByLabel('Publishable key').fill('sb_publishable_test');
      await button(page, 'Continue').click();
      await page.getByLabel('Email').fill('someone@example.com');
      await page.getByLabel('Password').fill('made-up-for-this-test');
      await button(page, create ? 'Create account' : 'Sign in').click();
      await page.getByText(says).first().waitFor();
    };
    const laptop = await visit();
    await addNotes(laptop);
    await study(laptop);
    await laptop.keyboard.type(await rightAnswer(laptop));
    await laptop.keyboard.press('Enter');
    await next(laptop);
    await connect(laptop, true, /^This will sync when you finish/);
    await laptop.goto(`${HOME}#today`);
    await button(laptop, 'End').click();
    await laptop.goto(`${HOME}#settings`);
    await laptop.getByText(/^Synced/).first().waitFor();
    const phone = await visit('', { viewport: { width: 375, height: 812 } });
    await connect(phone, false);
    same(await answered(phone), 1, 'the review arrives');
    await phone.goto(`${HOME}#decks`);
    await phone.getByText('Capitals').first().waitFor();
  } finally { mock.close(); }
});

test('drafting with Claude, with a stand-in for the library', async () => {
  const page = await visit();
  const cards = [
    { kind: 'blank', topics: ['Cells'], front: 'The [[mitochondria]] makes ATP.', accept: [], back: '', steps: '' },
    { kind: 'problem', topics: ['motion'], front: 'A car goes {d=30} m in {t=5} s. How fast, in m/s?', accept: [], back: 'd/t', steps: '' },
    { kind: 'problem', topics: ['motion'], front: 'This one is broken', accept: [], back: 'q*z', steps: '' },
  ];
  await page.route('https://esm.sh/**', route => route.fulfill({
    contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' },
    body: `class E extends Error {}
      export default class { constructor(o) { window.sentKey = o.apiKey;
        const stream = r => { window.sent = r; return { finalMessage: async () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: ${JSON.stringify(JSON.stringify({ cards }))} }] }) }; };
        this.messages = { stream }; this.beta = { messages: { stream } }; }
        static AuthenticationError = E; }`,
  }));
  await page.evaluate(() => { location.hash = '#settings'; });
  await page.getByLabel(/^Anthropic API key/).fill('made-up');
  await page.getByLabel(/^Anthropic API key/).press('Tab');
  await page.evaluate(() => { location.hash = '#add'; });
  await page.getByLabel('Your notes').fill('Mitochondria make ATP. Speed is distance over time, in meters per second.');
  await page.getByText('Draft cards with Claude').click();
  await button(page, 'Draft from these notes').click();
  await page.getByText('Uncheck anything you do not want').waitFor();
  same(await page.locator('.drafts li').count(), 2, 'a draft that does not work is left out');
  await button(page, 'Add checked cards').click();
  await page.getByText(/^Added 2 cards/).waitFor();
  same(await page.evaluate(() => window.sent.model), 'claude-opus-5-6', 'the default model');
});

test('phones: nothing is wider than the screen', async () => {
  const page = await visit('#start=calc1', { viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });
  for (const hash of ['today', 'decks', 'add', 'skills', 'stats', 'settings']) {
    await page.evaluate(h => { location.hash = h; }, hash);
    await page.waitForTimeout(80);
    if (hash === 'decks') await page.locator('.deck summary').first().click();
    same(await spill(page, '#main'), [], hash);
  }
  await page.evaluate(() => { location.hash = '#today'; });
  await button(page, 'Start').click();
  for (let i = 0; i < 5; i++) {
    same(await spill(page, '.sheet'), [], await text(page, '.cell-skill'));
    await page.locator('.give-up, .reveal, .next-step').first().click();
    while (await page.locator('.next-step').count()) await page.locator('.next-step').click();
    same(await spill(page, '.sheet'), [], `the solution for ${await text(page, '.cell-skill')}`);
    await page.waitForTimeout(230);
    await page.locator('.next').click();
  }
});

// Elements that stick out past the right edge and are not inside
// something that scrolls.
const spill = (page, sel) => page.evaluate(root => {
  const box = document.querySelector(root), edge = Math.min(innerWidth, box.getBoundingClientRect().right) + 1, out = [];
  for (const el of box.querySelectorAll('*')) {
    if (el.closest('.katex') && !el.matches('.katex')) continue;
    const r = el.getBoundingClientRect();
    if (!r.width || r.right <= edge) continue;
    let p = el.parentElement;
    while (p && p !== box && getComputedStyle(p).overflowX === 'visible') p = p.parentElement;
    if (!p || p === box) out.push(`${el.tagName}.${el.className} ${Math.round(r.right - edge)}px`);
  }
  return out;
}, sel);

test('recovers from a mix of old and new files', async () => {
  const context = await browser.newContext();
  const page = await context.newPage();
  let asked = 0;
  await page.route('**/js/store.js', route => (asked++ ? route.continue() : route.fulfill({ contentType: 'text/javascript', body: 'export const old = 1;' })));
  await page.goto(HOME);
  await page.getByText('Flashcards where the numbers change').waitFor();
  await page.route('**/js/store.js', route => route.fulfill({ contentType: 'text/javascript', body: 'export const old = 1;' }));
  await page.reload();
  await page.getByText('StudyFlex could not start').waitFor(); // tries once, then says so
});

test('works offline after the first visit', async () => {
  const page = await visit('', { url: INSTALLED });
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.context().setOffline(true);
  await page.reload();
  await page.getByRole('button', { name: /^Chemistry/ }).click();
  await page.locator('.review .prompt').waitFor();
  ok(await page.evaluate(() => document.fonts.check('16px KaTeX_Main')), 'with its fonts');
});

// ---------- run them ----------

const [arg = '', share = ''] = process.argv.slice(2);
const [part, parts] = share.split('/').map(Number);
const chosen = tests.filter((t, i) => (arg === '--part' ? i % parts === part - 1 : t.name.includes(arg)));
let failed = 0;
for (const { name, run } of chosen) {
  trouble = [];
  try {
    await run();
    ok(!trouble.length, trouble.join('; '));
    console.log(`ok    ${name}`);
  } catch (e) {
    failed++;
    console.error(`FAIL  ${name}\n      ${e.message.split('\n').slice(0, 6).join('\n      ')}${trouble.length ? `\n      ${trouble.join('\n      ')}` : ''}`);
  }
  for (const c of browser.contexts()) await c.close();
}
await browser.close();
server.close();
console.log(failed ? `\n${failed} FAILED` : '\nall browser tests passed');
process.exit(failed ? 1 : 0);
