// Drafts cards from notes, a PDF or a photo with Claude, using the
// reader's own API key. Nothing here loads until the button is pressed.

import { blankCard, typedCard, explainCard, numberCard } from './builder.js';

const SDK = 'https://esm.sh/@anthropic-ai/sdk@1.24.0?target=es2022';
const DEFAULT_MODEL = 'claude-opus-5-6';
const MAX_BYTES = 20e6; // a request can be 32 MB, and base64 adds a third

const text = description => ({ type: 'string', description });
const list = description => ({ type: 'array', items: { type: 'string' }, description });

const SCHEMA = {
  type: 'object',
  properties: {
    cards: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: ['blank', 'typed', 'explain', 'problem'] },
          topics: list('one or two lowercase topic names, reused across cards where they fit'),
          front: text('blank: the sentence with [[marked]] words. Other kinds: the question'),
          accept: list('typed: every answer to accept, the usual one first. Empty for other kinds'),
          back: text('explain: the model answer. problem: the answer as a formula in the marked values. Empty for other kinds'),
          steps: text('problem: a short worked solution. Empty for other kinds'),
        },
        required: ['kind', 'topics', 'front', 'accept', 'back', 'steps'],
        additionalProperties: false,
      },
    },
  },
  required: ['cards'],
  additionalProperties: false,
};

const SYSTEM = `You turn a student's class material into cards for a spaced repetition app. There are four kinds of card.

blank: one or two sentences from the notes with one to three important words or short phrases in [[double brackets]]. The app hides one of them each time and the student types it.

typed: a question with a short typed answer, under about 40 characters. List every phrasing a teacher would accept.

explain: a question that asks for an argument, a derivation or an explanation, with a model answer the student compares against. Use it when the answer is too long to type.

problem: a calculation whose numbers change every time. Mark each number that can change with a letter and an example value, like "A car at {v=12} m/s brakes at {a=3} m/s^2. How far does it go before it stops?" The back is the answer as a formula in those letters, like v^2/(2a). Write * for multiplication, ^ for powers, and use sqrt, sin, cos, tan, ln, exp and pi as needed. Trig functions take radians, so write sin(a*pi/180) for an angle in degrees. Say in the question which unit the answer should be in. Never use e, pi or x as the letter for a value. In the steps, write {v} to repeat a value.

Use a problem card for anything the student would be asked to calculate, and the first two kinds for facts and terms. Write math between dollar signs in LaTeX, except inside the back of a problem card. Stay close to the wording of the notes and add no facts that are not in them. Skip headings, dates, course logistics and anything a student would not be tested on. Ten good cards beat thirty thin ones, so write between 5 and 25 depending on how much is there. If the material has nothing worth testing, return no cards.`;

export async function draftCards({ notes = '', files = [], apiKey, model = DEFAULT_MODEL }) {
  if (files.reduce((sum, f) => sum + f.size, 0) > MAX_BYTES) {
    throw new Error('That is over 20 MB. Try a few pages at a time.');
  }
  const content = await Promise.all(files.map(block));
  content.push({ type: 'text', text: notes.trim()
    ? `Make cards from these notes.\n\n<notes>\n${notes.trim()}\n</notes>`
    : 'Make cards from this material.' });

  let sdk;
  try { sdk = await import(SDK); } catch { throw new Error('Could not load the Claude library. Check your connection and try again.'); }
  const Anthropic = sdk.default;
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });

  let reply;
  try {
    reply = await ask(client, model || DEFAULT_MODEL, content);
  } catch (e) { throw new Error(explain(e, Anthropic)); }

  if (reply.stop_reason === 'refusal') throw new Error('Claude declined to work with this material.');
  if (reply.stop_reason === 'max_tokens') throw new Error('That was too much for one go. Try fewer pages.');
  if (reply.stop_reason !== 'end_turn') throw new Error('Claude did not finish the cards. Try again.');
  let cards;
  try { ({ cards } = JSON.parse(reply.content.filter(b => b.type === 'text').at(-1).text)); }
  catch { throw new Error('Claude sent back something unreadable. Try again.'); }
  return toTemplates(cards);
}

function ask(client, model, content) {
  const request = {
    model, max_tokens: 64000, system: SYSTEM,
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA } },
    messages: [{ role: 'user', content }],
  };
  if (model.includes('haiku')) return client.messages.stream(request).finalMessage();
  // If a safety filter stops ordinary coursework, another model retries it.
  return client.beta.messages.stream({
    ...request, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',
  }).finalMessage();
}

function explain(e, Anthropic) {
  if (e instanceof Anthropic.AuthenticationError) return 'Anthropic did not accept that API key. Check it in Settings.';
  if (e instanceof Anthropic.PermissionDeniedError) return 'That API key is not allowed to use this model. Try the other one in Settings.';
  if (e instanceof Anthropic.NotFoundError) return 'That API key cannot reach this model. Try the other one in Settings.';
  if (e instanceof Anthropic.RateLimitError) return 'Too many requests on this key right now. Try again in a minute.';
  if (e instanceof Anthropic.APIConnectionError) return 'Could not reach Anthropic. Check your connection and try again.';
  if (e instanceof Anthropic.APIError) {
    if (/credit balance/i.test(e.message)) return 'That Anthropic account is out of credit.';
    if (e.status === 413) return 'That is too big to send. Try a few pages at a time.';
    if (e.status >= 500 || e.type === 'overloaded_error') return 'Anthropic is having trouble right now. Try again in a minute.';
    return `Anthropic turned the request down: ${e.message}`;
  }
  return e.message;
}

async function block(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let raw = '';
  for (let i = 0; i < bytes.length; i += 0x8000) raw += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return {
    type: file.type === 'application/pdf' ? 'document' : 'image',
    source: { type: 'base64', media_type: file.type, data: btoa(raw) },
  };
}

// A draft that does not make a working card is left out.
export function toTemplates(cards) {
  return (cards || []).flatMap(c => {
    const topics = (c.topics || []).map(t => String(t).toLowerCase().trim()).filter(Boolean).slice(0, 2);
    const skills = topics.length ? topics : ['notes'];
    const front = (c.front || '').trim(), back = (c.back || '').trim();
    const accept = (c.accept || []).map(a => a.trim()).filter(Boolean);
    try {
      if (c.kind === 'blank' && /\[\[.+?\]\]/.test(front)) return [blankCard(front, skills)];
      if (c.kind === 'typed' && front && accept.length) return [typedCard(front, accept, skills)];
      if (c.kind === 'explain' && front && back) return [explainCard(front, back, skills)];
      if (c.kind === 'problem' && front && back) return [numberCard({ text: front, formula: back, solution: c.steps || '', skills })];
    } catch { /* a formula that does not read */ }
    return [];
  });
}
