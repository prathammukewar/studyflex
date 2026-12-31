// Making cards: from pasted notes, one at a time, or as a problem whose
// numbers change. The same forms open again to edit a card.

import { app, DECKS, persist, labelOf, isBuiltIn } from './ctx.js';
import { h, $, math, mathHTML, tex, toast, pickFile, icon, plural, put } from './dom.js';
import { start } from './review.js';
import { numberCard, parseNotes, typedCard, explainCard, blankCard, answers, slug } from '../builder.js';
import { draw, fill, referenceText, validate, isProse, clozeSpans, renderCloze } from '../template.js';
import { newState } from '../fsrs.js';
import { touchSettings } from '../store.js';
import { randomSeed } from '../rng.js';

let tab = 'notes';
let target = '';           // deck the new cards go into; '' means a new one
const drafts = {};         // what was typed, kept if you look at another page

const TABS = { notes: 'From notes', one: 'One card', problem: 'Number problem', code: 'Advanced' };

// ---------- saving ----------

// Put finished cards in a deck. Returns the ids that were added.
export function addCards(templates, deckId) {
  const { state } = app, added = [], problems = [];
  for (const tpl of templates) {
    let bad;
    try { bad = validate(tpl); } catch (e) { bad = [e.message]; }
    if (!/^[\w./:-]{1,160}$/.test(tpl?.id || '') || tpl.id === '__proto__') bad = ['it has a broken id'];
    if (bad.length) { problems.push(`${tpl?.name || 'One card'}: ${bad[0]}`); continue; }
    if (state.templates[tpl.id]) continue;
    state.templates[tpl.id] = { tpl, deckId, custom: true, suspended: false, srs: newState(), at: Date.now() };
    added.push(tpl.id);
  }
  if (added.length) persist();
  return { added, problems };
}

export function newDeck(name) {
  const id = `${slug(name)}-${Math.random().toString(36).slice(2, 6)}`;
  app.state.settings.deckNames[id] = name;
  touchSettings(app.state);
  return id;
}

const ownDecks = () => [...new Set(Object.values(app.state.templates).map(e => e.deckId).filter(id => !isBuiltIn(id)))]
  .sort((a, b) => labelOf(a).localeCompare(labelOf(b)));

// ---------- the page ----------

export function render() {
  const decks = ownDecks();
  if (!decks.includes(target)) target = decks[0] || '';
  const name = h('input', { type: 'text', placeholder: 'Deck name', 'aria-label': 'New deck name', maxlength: '60', value: drafts.deck || '', oninput: () => { drafts.deck = name.value; } });
  const pick = h('select', { 'aria-label': 'Deck', onchange: () => { target = pick.value; name.hidden = !!target; if (!target) name.focus(); }, value: target },
    decks.map(id => h('option', { value: id }, labelOf(id))), h('option', { value: '' }, 'New deck'));
  name.hidden = !!target;
  const topic = h('input', { type: 'text', placeholder: 'Topic (optional)', 'aria-label': 'Topic', value: drafts.topic || '', oninput: () => { drafts.topic = topic.value; } });

  const where = {
    deck: () => target || (target = newDeck(name.value.trim() || 'My notes')),
    skills: () => { const list = topic.value.toLowerCase().split(',').map(s => s.trim()).filter(Boolean); return list.length ? list : ['notes']; },
  };
  const body = h('div', { class: 'panel form' });
  const tabs = h('div', { class: 'tabs', role: 'group', 'aria-label': 'Ways to add cards' }, Object.entries(TABS).map(([id, label]) =>
    h('button', { 'aria-pressed': String(id === tab), onclick: () => { tab = id; show(); } }, label)));
  const show = () => {
    [...tabs.children].forEach((b, i) => b.setAttribute('aria-pressed', String(Object.keys(TABS)[i] === tab)));
    put(body, { notes: notesForm, one: oneForm, problem: problemForm, code: codeForm }[tab](where));
  };
  show();
  return h('div', { class: 'stack wide' },
    h('div', { class: 'row head' }, h('h1', { tabindex: '-1' }, 'Add cards'), h('span', { class: 'grow' }), h('a', { class: 'plain button', href: '#decks' }, 'All decks')),
    h('div', { class: 'row where' }, h('label', { class: 'inline' }, 'Put them in', pick), name, topic),
    tabs, body);
}

function saved(ids, deckId, problems = []) {
  if (!ids.length) { toast(problems[0] || 'Those cards are already here'); return false; }
  toast(`Added ${plural(ids.length, 'card')} to ${labelOf(deckId)}${problems.length ? `. Skipped ${problems.length}: ${problems[0]}` : ''}`,
    { label: ids.length === 1 ? 'Study it now' : 'Study them now', run: () => start({ ids }) });
  return true;
}

// ---------- from notes ----------

function notesForm(where) {
  const box = h('textarea', { rows: 10, 'aria-label': 'Your notes', value: drafts.notes || '', spellcheck: 'false',
    placeholder: 'The [[mitochondria]] makes most of the cell\'s [[ATP]].\n\nQ: What enzyme unwinds DNA?\nA: helicase\n\nor paste a list from Quizlet, Anki or a spreadsheet' });
  const found = h('div', { class: 'found' }), add = h('button', { class: 'primary' });
  let cards = [], timer = 0;
  const read = () => {
    drafts.notes = box.value;
    cards = parseNotes(box.value, where.skills());
    add.textContent = cards.length ? `Add ${plural(cards.length, 'card')}` : 'Add cards';
    add.disabled = !cards.length;
    put(found,
      !box.value.trim() && h('p', { class: 'note' }, 'Your cards show up here before you add them.'),
      box.value.trim() && !cards.length ? h('p', { class: 'note' }, 'No cards in there yet. Select a word worth remembering and press Hide selection, or let Claude draft them.') : '',
      cards.length ? h('ul', { class: 'list' }, cards.slice(0, 40).map(proof)) : '',
      cards.length > 40 ? h('p', { class: 'note' }, `and ${cards.length - 40} more`) : '');
  };
  box.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(read, 150); });
  add.addEventListener('click', () => {
    read(); // the topic may have changed since the last keystroke
    const deck = where.deck(), { added, problems } = addCards(cards, deck);
    if (saved(added, deck, problems)) { drafts.notes = ''; app.route(); }
  });
  const load = file => file.text().then(text => { box.value = text; read(); });
  box.addEventListener('dragover', ev => ev.preventDefault());
  box.addEventListener('drop', ev => {
    const file = ev.dataTransfer.files[0];
    if (!file) return;
    ev.preventDefault();
    if (/json$/i.test(file.name)) importDeck(file);
    else if (/\.(txt|md|tsv|csv)$/i.test(file.name) || file.type.startsWith('text/')) load(file);
    else draftFrom([file]);
  });
  const hide = () => {
    const { selectionStart: a, selectionEnd: b, value } = box;
    const word = value.slice(a, b), pad = word.length - word.trimStart().length, core = word.trim();
    if (!core) { toast('Select a word or phrase in your notes first'); return; }
    box.setRangeText(`[[${core}]]`, a + pad, a + pad + core.length, 'end');
    box.focus();
    read();
  };

  const status = h('p', { class: 'note', role: 'status' }), drafted = h('div', { class: 'drafts' });
  const draftFrom = async files => {
    if (!app.state.settings.apiKey) {
      put(status, 'Drafting needs an Anthropic API key. ', h('a', { href: '#settings' }, 'Add yours in Settings'), '.');
      return;
    }
    if (!files.length && box.value.trim().length < 40) { status.textContent = 'Paste some notes first, or drop in a PDF or a photo of a page.'; return; }
    status.textContent = 'Reading your notes. This can take a minute.';
    try {
      const { draftCards } = await import('../ai.js');
      const list = await draftCards({ notes: box.value, files, apiKey: app.state.settings.apiKey, model: app.state.settings.model });
      status.textContent = list.length ? 'Uncheck anything you do not want. Read the answers too, since Claude can get one wrong.' : 'It found nothing in there worth a card.';
      const checks = list.map(() => h('input', { type: 'checkbox', checked: true }));
      put(drafted,
        h('ul', { class: 'list' }, list.map((tpl, i) => { const row = proof(tpl); row.prepend(checks[i]); return row; })),
        list.length ? h('button', { class: 'primary', onclick: () => {
          const deck = where.deck(), { added, problems } = addCards(list.filter((_, i) => checks[i].checked), deck);
          if (saved(added, deck, problems)) { drafts.notes = ''; app.route(); }
        } }, 'Add checked cards') : '');
    } catch (e) { status.textContent = e.message; }
  };

  read();
  return h('div', { class: 'two' },
    h('div', {}, box,
      h('div', { class: 'row' },
        h('button', { class: 'plain', onclick: hide, onpointerdown: ev => ev.preventDefault(), tip: 'Puts [[ ]] around the selected words. Reviews blank out one marked spot at a time' }, 'Hide selection'),
        h('button', { class: 'plain', onclick: () => pickFile('.txt,.md,.tsv,.csv,.json,text/*', f => (/json$/i.test(f.name) ? importDeck(f) : load(f))), tip: 'Text, a spreadsheet saved as TSV, or a StudyFlex deck file' }, 'Open a file')),
      h('details', { class: 'more' }, h('summary', {}, icon('chevron'), 'Draft cards with Claude'),
        h('p', { class: 'note' }, 'Uses your own Anthropic API key and sends only what you give it here.'),
        h('div', { class: 'row' },
          h('button', { class: 'plain', onclick: () => draftFrom([]) }, 'Draft from these notes'),
          h('button', { class: 'plain', onclick: () => pickFile('application/pdf,image/png,image/jpeg,image/webp', draftFrom, true) }, 'Draft from a PDF or photo')),
        status)),
    h('div', {}, h('div', { class: 'row' }, add), found, drafted));
}

// A card as one line, for checking before it is saved.
function proof(tpl) {
  let front = tpl.prompt, back = '';
  try {
    const params = draw(tpl, 1);
    front = fill(tpl.prompt, params, true);
    if (tpl.answer.type === 'cloze') front = front.replace(/\[\[(.+?)\]\]/g, '$1');
    else if (tpl.answer.type === 'self') back = mathHTML(tpl.solution || '');
    else back = isProse(tpl) ? mathHTML(tpl.answer.accept.join(', or ')) : tex(referenceText(tpl, params));
  } catch { /* validate() says what is wrong when it is added */ }
  const marks = tpl.answer.type === 'cloze' ? `Hides ${clozeSpans(tpl.prompt).join(', or ')}` : '';
  return h('li', {}, h('span', { class: 'grow' }, h('span', { html: mathHTML(front) }), h('span', { class: 'note', html: back || mathHTML(marks) })));
}

export async function importDeck(file) {
  try {
    let data;
    try { data = JSON.parse(await file.text()); } catch { toast('That file is not a StudyFlex deck'); return; }
    if (data?.version === 1 && data.logs) { toast('That is a full backup. Restore it in Settings.'); return; }
    const list = Array.isArray(data) ? data : data?.templates;
    if (!Array.isArray(list)) throw new Error('no cards in it');
    const deck = newDeck(String(data.name || file.name.replace(/\.\w+$/, '')).slice(0, 60));
    const { added, problems } = addCards(list, deck);
    if (!added.length) delete app.state.settings.deckNames[deck];
    if (saved(added, deck, problems)) location.hash = '#decks';
  } catch (e) { toast(`Could not read that file: ${e.message}`); }
}

// ---------- one card ----------

function oneForm(where, edit) {
  const d = edit || drafts.one || { front: '', back: '', self: false };
  const front = h('textarea', { rows: 3, value: d.front, placeholder: 'What enzyme unwinds DNA?' });
  const back = h('textarea', { rows: 2, value: d.back, placeholder: 'helicase' });
  const how = (self, label, note) => h('label', { class: 'check' }, h('input', { type: 'radio', name: 'how', value: self ? 'self' : 'typed', checked: d.self === self }),
    h('span', {}, label, h('span', { class: 'note' }, note)));
  const group = h('div', { class: 'choices-row', role: 'radiogroup', 'aria-label': 'How you answer' },
    how(false, 'Type the answer', 'Separate other accepted answers with a semicolon'),
    how(true, 'Explain it, then compare', 'For answers too long to type'));
  const read = () => ({ front: front.value.trim(), back: back.value.trim(), self: $('[value="self"]', group).checked });
  const view = h('div', {});
  const refresh = () => {
    const v = read();
    if (!edit) drafts.one = v;
    put(view, v.front ? math(v.front.replace(/\[\[(.+?)\]\]/g, '$1'), { class: 'prompt' }) : h('p', { class: 'note' }, 'Your card shows up here. Math goes between dollar signs, like $x^2$.'));
  };
  for (const el of [front, back, group]) el.addEventListener('input', refresh);
  refresh();
  const make = skills => {
    const v = read();
    if (!v.front) throw new Error('Write the question first');
    if (clozeSpans(v.front).length && !v.back) return blankCard(v.front, skills);
    if (!v.back) throw new Error('Write the answer too');
    return v.self ? explainCard(v.front, v.back, skills) : typedCard(v.front, answers(v.back), skills);
  };
  return form({ where, edit, make, clear: () => { drafts.one = null; }, view,
    fields: [h('label', {}, 'Question', front), h('label', {}, 'Answer', back), group] });
}

// ---------- a problem with changing numbers ----------

function problemForm(where, edit) {
  const d = edit || drafts.problem || { text: '', formula: '', solution: '' };
  const text = h('textarea', { rows: 4, value: d.text, spellcheck: 'false', placeholder: 'A car at {v=12} m/s brakes at {a=3} m/s^2. How far does it go before it stops, in meters?' });
  const formula = h('input', { type: 'text', value: d.formula, spellcheck: 'false', autocapitalize: 'none', placeholder: 'v^2/(2a)' });
  const solution = h('textarea', { rows: 2, value: d.solution, spellcheck: 'false', placeholder: 'Optional. $v^2 = 2ad$, so $d = {v}^2/(2 \\cdot {a})$' });
  const view = h('div', {});
  const read = () => ({ text: text.value.trim(), formula: formula.value.trim(), solution: solution.value });
  const refresh = () => {
    const v = read();
    if (!edit) drafts.problem = v;
    if (!v.text) { put(view, h('p', { class: 'note' }, 'Three versions of your problem show up here.')); return; }
    try {
      const tpl = numberCard({ ...v, skills: ['x'] });
      const bad = validate(tpl);
      if (bad.length) throw new Error(bad[0]);
      put(view, ...[0, 1, 2].map(() => {
        const params = draw(tpl, randomSeed());
        return h('div', { class: 'sample-draw' }, math(fill(tpl.prompt, params, true), { class: 'prompt mini' }),
          h('p', { class: 'note' }, 'Answer: ', h('span', { html: tex(referenceText(tpl, params)) })));
      }), h('button', { type: 'button', class: 'plain small', onclick: refresh }, icon('refresh'), 'Three more'));
    } catch (e) { put(view, h('p', { class: 'problem-note' }, e.message)); }
  };
  let timer = 0;
  for (const el of [text, formula, solution]) el.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(refresh, 250); });
  refresh();
  return form({ where, edit, view, clear: () => { drafts.problem = null; },
    make: skills => numberCard({ ...read(), skills }),
    fields: [
      h('label', {}, 'Problem', h('span', { class: 'note' }, 'Write {v=12} for a number that should change, or {v=5..20} to set its range. Use {v} to repeat it.'), text),
      h('label', {}, 'Answer as a formula', h('span', { class: 'note' }, 'Use the letters from above. If it also uses x, the answer is checked as a function of x.'), formula),
      h('label', {}, 'Worked solution', solution)] });
}

// ---------- the raw form ----------

function codeForm(where, edit) {
  const t = edit || { name: '', par: 60, prompt: '', params: {}, answer: null, hints: [], solution: '' };
  const field = (tag, value, more = {}) => h(tag, { value, spellcheck: 'false', ...more });
  const f = {
    name: field('input', t.name, { type: 'text', placeholder: 'Chain rule, sine' }),
    par: field('input', String(t.par || 60), { type: 'number', min: '5', max: '900' }),
    prompt: field('textarea', t.prompt, { rows: 3, placeholder: 'Differentiate. $$f(x) = \\sin({{a}}x)$$' }),
    params: field('textarea', JSON.stringify(t.params || {}, null, 1), { rows: 4, class: 'code' }),
    answer: field('textarea', t.answer ? JSON.stringify(t.answer, null, 1) : '{"type": "expression", "expr": "a*cos(a*x)", "vars": ["x"]}', { rows: 4, class: 'code' }),
    hints: field('textarea', (t.hints || []).join('\n'), { rows: 2 }),
    solution: field('textarea', t.solution || '', { rows: 3 }),
  };
  const json = (el, what) => { try { return JSON.parse(el.value || '{}'); } catch (e) { throw new Error(`${what} is not valid JSON: ${e.message}`); } };
  const make = skills => {
    const name = f.name.value.trim();
    if (!name) throw new Error('Give the card a name');
    const { src, ...keep } = t;
    return { ...keep, id: t.id || `my/${slug(name)}-${Date.now().toString(36)}`, name, skills, par: Number(f.par.value) || 60,
      prompt: f.prompt.value, params: json(f.params, 'Values'), answer: json(f.answer, 'Answer'),
      hints: f.hints.value.split('\n').map(s => s.trim()).filter(Boolean), solution: f.solution.value.trim() };
  };
  const view = h('div', {});
  const refresh = () => {
    if (!f.prompt.value.trim()) { put(view, h('p', { class: 'note' }, 'A sample shows up here.')); return; }
    try {
      const tpl = make(['x']), params = draw(tpl, randomSeed()), text = fill(tpl.prompt, params, true), ref = referenceText(tpl, params);
      put(view,
        math(tpl.answer.type === 'cloze' ? renderCloze(text, params._cloze) : text, { class: 'prompt' }),
        ref ? h('p', { class: 'note' }, 'Answer: ', h('span', { html: isProse(tpl) ? mathHTML(ref) : tex(ref) })) : '',
        tpl.solution ? math(fill(tpl.solution, params), { class: 'solution' }) : '',
        h('button', { type: 'button', class: 'plain small', onclick: refresh }, icon('refresh'), 'Another sample'));
    } catch (e) { put(view, h('p', { class: 'problem-note' }, e.message)); }
  };
  let timer = 0;
  for (const el of Object.values(f)) el.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(refresh, 300); });
  if (!t.name) f.name.value = 'New card';
  refresh();
  if (!t.name) f.name.value = '';
  return form({ where, edit, make, view, clear: () => {},
    fields: [
      h('p', { class: 'note' }, 'Everything the built-in cards can do. The format is described in the ', h('a', { href: 'https://github.com/prathammukewar/studyflex#writing-cards-by-hand', target: '_blank', rel: 'noopener' }, 'README'), '.'),
      h('label', {}, 'Name', f.name), h('label', {}, 'Usual time in seconds', f.par), h('label', {}, 'Question', f.prompt),
      h('label', {}, 'Values', f.params), h('label', {}, 'Answer', f.answer),
      h('label', {}, 'Hints, one per line', f.hints), h('label', {}, 'Worked solution', f.solution)] });
}

// ---------- shared by the last three ----------

function form({ where, edit, make, fields, view, clear }) {
  const problem = h('p', { class: 'problem-note', role: 'status' });
  return h('form', { class: 'two', onsubmit: ev => {
    ev.preventDefault();
    let tpl;
    try {
      tpl = make(where.skills());
      const bad = validate(tpl);
      if (bad.length) throw new Error(bad[0]);
    } catch (e) { problem.textContent = e.message; return; }
    if (edit) { where.save(tpl); return; }
    const deck = where.deck(), { added, problems } = addCards([tpl], deck);
    if (saved(added, deck, problems)) { clear(); app.route(); }
  } },
    h('div', { class: 'fields' }, fields, problem,
      h('div', { class: 'row' }, h('button', { class: 'primary' }, edit ? 'Save' : 'Add card'),
        edit && h('button', { type: 'button', class: 'plain', onclick: () => where.leave() }, app.session ? 'Back to the session' : 'Cancel'))),
    h('div', { class: 'preview' }, view));
}

// ---------- editing ----------

export function renderEdit(id) {
  const entry = app.state.templates[id];
  if (!entry) return h('div', { class: 'stack' }, h('h1', { tabindex: '-1' }, 'That card is gone'), h('a', { href: '#decks' }, 'All decks'));
  const { tpl } = entry, a = tpl.answer, plain = !Object.keys(tpl.params || {}).length;
  const topic = h('input', { type: 'text', value: tpl.skills.join(', ') });
  const leave = () => { location.hash = app.session ? '#today' : '#decks'; };
  const where = {
    skills: () => topic.value.toLowerCase().split(',').map(s => s.trim()).filter(Boolean),
    leave,
    save: next => {
      const kept = { ...next, id: tpl.id, ...(tpl.hints && !next.hints ? { hints: tpl.hints } : {}) };
      Object.assign(entry, { tpl: kept, custom: true, at: Date.now() });
      persist();
      toast('Saved');
      leave();
    },
  };
  const simple = plain && !tpl.hints?.length && !isBuiltIn(entry.deckId);
  const body = tpl.src ? problemForm(where, tpl.src)
    : simple && a.type === 'cloze' ? oneForm(where, { front: tpl.prompt, back: '', self: false })
      : simple && a.type === 'text' ? oneForm(where, { front: tpl.prompt, back: a.accept.join('; '), self: false })
      : simple && a.type === 'number' && !a.unit ? oneForm(where, { front: tpl.prompt, back: a.expr, self: false })
        : simple && a.type === 'self' ? oneForm(where, { front: tpl.prompt, back: tpl.solution || '', self: true })
          : codeForm(where, tpl);
  return h('div', { class: 'stack wide' },
    h('div', { class: 'row head' }, h('h1', { tabindex: '-1' }, 'Edit card')),
    isBuiltIn(entry.deckId) ? h('p', { class: 'note' }, 'This is a built-in card. Saving keeps your own version, and Reset on the Decks page brings the original back.') : '',
    h('div', { class: 'row where' }, h('label', { class: 'inline' }, 'Topic', topic)),
    h('div', { class: 'panel form' }, body));
}
