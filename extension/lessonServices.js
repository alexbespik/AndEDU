import { ANIMATIONS } from '../src/lib/explainFx.js';
import { correctionsOf } from '../src/components/language/util.js';
import { envelope, fence, promptMarkdown, readEnvelope } from './lesson.js';
import { normalizeFlashcards, normalizePractice } from './topic.js';

const text = (value, limit) => typeof value === 'string' ? value.trim().slice(0, limit) : '';

// Deliberately include only lesson material, never quiz keys, private notes or earlier chat requests.
function material(topic) {
  return fence('LESSON', `${topic.title}\n${topic.difficulty || ''}\n${topic.summary}\n${promptMarkdown(topic.markdownContent)}`, 14_000);
}

/** The app's language dialogues and historical persona interviews, one student-initiated turn at a time. */
export function buildRoleplayPrompt(prompts, { topic, scene, turns, message }, requestId) {
  const history = scene.mode === 'history';
  const rules = history
    ? `Play the historical figure or fictional witness in the first person. Stay within their period and knowledge; correct false premises gently. Never invent quotations or facts. Where the lesson is silent or historians disagree, say so. Use at most 120 words. In context, step out of character and briefly connect the reply to a specific event or idea from the lesson, distinguishing reconstruction from evidence.`
    : `Be the other person in the scenario. Speak in the target language at the student's CEFR level in 1–3 natural sentences. Work in the lesson vocabulary where it fits. Give an accurate English translation, and optionally a short cultural or usage tip in context.`;
  const setting = history
    ? `${fence('PERSONA', scene.persona, 160)}\n${fence('ERA', scene.era, 160)}\n${fence('TIMELINE', (topic.timeline || []).slice(0, 30).map((e) => `${e.date || e.year}: ${e.title}`).join('\n'), 2400)}`
    : `${fence('TARGET_LANGUAGE', scene.language, 60)}\n${fence('LEVEL', scene.level, 8)}\n${fence('SCENARIO', scene.scenario, 400)}`;
  const transcript = turns.slice(-6).map(({ message: said, reply }) => ({ student: said, partner: reply }));
  return `You are a roleplay partner for a student. ${rules}
Only play generic or fictional characters or historical figures who have died. If asked to impersonate a living person, explain briefly and use a fictional character instead. This is a portrayal, not the real person.
${message ? 'Respond to the latest message. Correct only actual ' + (history ? 'historical misconceptions' : 'language mistakes') + ' in that message. Give at most three corrections, quoting the student exactly in said, with a corrected version in better and a short reason in English in why. If none, return an empty corrections array.' : 'Open the scene and introduce yourself. No corrections yet.'}
End with a question. Give two short suggested replies for the student${history ? '' : ' in the target language'}. Plain text only.
${prompts.notice}
${setting}
${material(topic)}
${fence('CONVERSATION', JSON.stringify(transcript), 20_000)}
${fence('MESSAGE', message, 1500)}`
    + envelope(requestId, `{"reply":"in-character reply",${history ? '' : '"translation":"English translation",'}"context":"${history ? 'historical context' : 'tip or empty string'}","corrections":[{"said":"...","better":"...","why":"..."}],"suggested_replies":["...","..."]}`);
}

export function parseRoleplayReply(raw, requestId, mode, message) {
  const result = readEnvelope(raw, requestId);
  const reply = text(result.reply, 1500);
  const translation = mode === 'language' ? text(result.translation, 1500) : '';
  const context = text(result.context, 1000);
  if (!reply || !(mode === 'language' ? translation : context)) {
    throw new Error(`The roleplay needs a reply and ${mode === 'language' ? 'an English translation' : 'historical context'}.`);
  }
  const corrections = message && Array.isArray(result.corrections) ? correctionsOf({ corrections: result.corrections.filter((c) =>
    text(c?.said, 300) && message.includes(c.said.trim()) && text(c.better, 300) && text(c.why, 500)).slice(0, 3) })
    .map((c) => ({ said: text(c.said, 300), better: text(c.better, 300), why: text(c.why, 500) })) : [];
  const suggestions = Array.isArray(result.suggested_replies) ? result.suggested_replies.map((s) => text(s, 220)).filter(Boolean).slice(0, 3) : [];
  return { reply, translation, context, corrections, suggestions };
}

/** Like explain.py: the writer can point only at existing, locally numbered lesson blocks. */
export function buildWalkthroughPrompt(prompts, topic, anchors, requestId) {
  return `Narrate a guided walkthrough like a tutor pointing at the page. Explain only the lesson's ideas, not answers to unsolved exercises. Make 8–12 short steps, in reading order, starting with the big picture and ending with a recap. Use these fields:
- anchor: an exact id from ANCHORS. You may revisit an anchor.
- say: explain why the idea matters in plain spoken English. At most two sentences and 250 characters. Write math out in words; no Markdown, LaTeX, links or HTML.
- highlight: a short phrase copied exactly from that anchor's text (up to 80 characters), or null.
- animation: pulse, underline, zoom, reveal_steps (equations, formulas, tables, list items), trace (equations, formulas) or node_step (diagram).
${prompts.notice}
${material(topic)}
${fence('ANCHORS', JSON.stringify(anchors), 30_000)}`
    + envelope(requestId, '{"segments":[{"anchor":"id","say":"spoken explanation","highlight":null,"animation":"pulse"}]}');
}

const BLOCKS = { trace: ['equation', 'formula'], node_step: ['diagram'], reveal_steps: ['equation', 'formula', 'table', 'list_item'] };

export function parseWalkthroughReply(raw, requestId, anchors) {
  const { segments } = readEnvelope(raw, requestId);
  const known = new Map(anchors.map((a) => [a.id, a]));
  const steps = [];
  for (const step of Array.isArray(segments) ? segments : []) {
    const block = known.get(step?.anchor);
    const say = text(step?.say, 250).replace(/\s+/g, ' ');
    if (!block || !say) continue;
    const phrase = text(step.highlight, 81).replace(/\s+/g, ' ');
    const highlight = phrase.length <= 80 && block.text.toLowerCase().includes(phrase.toLowerCase()) ? phrase : '';
    const animation = ANIMATIONS.includes(step.animation) && (!BLOCKS[step.animation] || BLOCKS[step.animation].includes(block.kind)) ? step.animation : 'pulse';
    steps.push({ anchor: block.id, say, highlight, animation });
    if (steps.length === 12) break;
  }
  if (steps.length < 4) throw new Error('The walkthrough needs at least four spoken steps pointing to blocks in this lesson.');
  return steps;
}

export const DECK_LIMIT = 80;
const BATCH = 5;
const PRACTICE_FORMATS = {
  fill_blank: 'options (4 distinct strings), answer (one of them)',
  true_false: 'answer (boolean)',
  order_steps: 'steps (3–8 distinct strings in correct order)',
  numeric: 'answer (number), tolerance (nonnegative number), unit (string)',
  cloze: 'text (passage with 1–6 [[answer]] gaps)',
  odd_one_out: 'options (4 distinct strings), answer (one of them), why',
  translate: 'source, answer, lang (target language code)',
  cause_effect: 'chain (3–6 events in causal order), links (a reason for each link)',
};

export function buildExtraPrompt(prompts, topic, kind, requestId) {
  const cards = kind === 'flashcards';
  const existing = topic[kind] || [];
  const count = Math.min(BATCH, DECK_LIMIT - existing.length);
  const format = cards ? 'Each front asks about one idea. Give a short back and an optional hint. For vocabulary only, add lang (language code for the front).'
    : `Vary the exercise types. Each needs a unique, self-contained prompt and an explanation. Add fields by type:\n${Object.entries(PRACTICE_FORMATS).map(([type, fields]) => `${type}: ${fields}`).join('\n')}`;
  return `Create ${count} new ${cards ? 'flashcards' : 'practice exercises'} from the lesson at its level. Do not repeat existing items. No links, HTML, images or scripts. ${format}
${prompts.notice}
${material(topic)}
${fence('EXISTING', existing.map((item) => (cards ? item.front : item.prompt).slice(0, 100)).join('\n'), 8500)}`
    + envelope(requestId, cards ? '{"flashcards":[{"front":"...","back":"...","hint":"..."}]}' : '{"practice":[{"type":"...","prompt":"...","explanation":"...", plus the fields for this type}]}');
}

// Keep the current deck intact: re-normalizing it would change answer keys on some already graded items.
export function parseExtraReply(raw, requestId, topic, kind) {
  const input = readEnvelope(raw, requestId)[kind];
  const existing = topic[kind] || [];
  const cards = kind === 'flashcards';
  const key = cards ? 'front' : 'prompt';
  const seen = new Set(existing.map((item) => item[key].trim().toLowerCase()));
  const ids = new Set(existing.map((item) => item.id));
  const added = [];
  let next = existing.length + 1;
  for (const item of Array.isArray(input) ? input : []) {
    if (added.length >= BATCH || added.length + existing.length >= DECK_LIMIT) break;
    if (!text(item?.[key], 1)) continue;
    let clean;
    if (cards) {
      if (!text(item.back, 1)) continue;
      [clean] = normalizeFlashcards([{ front: item.front.trim(), back: item.back.trim(), hint: text(item.hint, 200), lang: text(item.lang, 12) }]);
    } else {
      if (typeof item.type !== 'string' || !Object.hasOwn(PRACTICE_FORMATS, item.type)) continue;
      if (item.type === 'numeric' && (!Number.isFinite(item.answer) || !(item.tolerance == null || item.tolerance >= 0))) continue;
      if (item.type === 'fill_blank' && (!Array.isArray(item.options) || item.options.length !== 4 || new Set(item.options).size !== 4
          || !item.options.every((s) => text(s, 1)) || !item.options.includes(item.answer))) continue;
      while (ids.has(`p${next}`)) next++;
      [clean] = normalizePractice([{ ...item, id: `p${next}`, prompt: item.prompt.trim() }]);
    }
    if (!clean) continue;
    const name = clean[key].trim().toLowerCase();
    if (seen.has(name)) continue;
    seen.add(name);
    added.push(clean);
    next++;
  }
  if (!added.length) throw new Error(`The reply contained no new usable ${cards ? 'flashcards' : 'practice exercises'}.`);
  return [...existing, ...added];
}
