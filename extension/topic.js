// The server's topic normalizers (normalize_practice, normalize_flashcards, normalize_timeline and the
// practice_general / practice_history / practice_language_extra modules), ported for the practice types the
// browser grades by itself, plus the conversations a chat can hold (roleplay, dialogue: apiShim.js) and map games on
// the bundled outline maps. A malformed item is dropped, never repaired. Types that need the server (draw, code,
// speak, kit types) or other offline assets (label_diagram) are not accepted here.

import { safeMermaid } from '../src/lib/mermaidSafety.js';
import { MAP_NAMES } from '../src/components/history/historyUtil.js';

const LANG_RE = /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/;
const WORD_RE = /[\p{L}\p{N}_'’]+/gu;
const CLOZE_GAP_RE = /\[\[([^[\]]*)\]\]/g;

/** Python's str(v).strip()[:n] for scalars; objects and missing values are empty. */
const text = (v, n) => (v === null || v === undefined || typeof v === 'object' ? '' : String(v).trim().slice(0, n));
const lang = (v) => (LANG_RE.test(String(v ?? '')) ? v : null);
const finite = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
/** float(v) as Python reads it: numbers and numeric strings, not booleans or blanks. */
function looseNumber(v) {
  if (typeof v === 'boolean' || v === null || v === undefined || (typeof v === 'string' && !v.trim())) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
const unique = (list) => new Set(list).size === list.length;
const strings = (v) => (Array.isArray(v) ? v : []);

/** Exactly `size` choices that always contain the answer, at a stable but answer-dependent slot (server.finalize_choices). */
export function finalizeChoices(options, answer, size = 4) {
  let choices;
  if (options.slice(0, size).includes(answer)) choices = options.slice(0, size);
  else {
    const distractors = options.filter((o) => o !== answer).slice(0, size - 1);
    const slot = [...answer].reduce((sum, ch) => sum + ch.codePointAt(0), 0) % (distractors.length + 1);
    choices = [...distractors.slice(0, slot), answer, ...distractors.slice(slot)];
  }
  while (choices.length < size) choices.push(`option_${choices.length + 1}`);
  return choices;
}

function accepted(p, answer) {
  const alts = strings(p.accepted).map((a) => text(a, 200)).filter((a) => a && a !== answer);
  return [...new Set(alts)].slice(0, 6);
}

function choice(options, answer) {
  const raw = strings(options).map((o) => text(o, 200));
  if (!raw.length || raw.some((o) => !o) || !unique(raw) || raw.length < 2 || raw.length > 5) return null;
  const pick = Number.isInteger(answer) && answer >= 0 && answer < raw.length ? raw[answer] : text(answer, 200);
  return raw.includes(pick) ? [raw, pick] : null;
}

const PRACTICE = {
  fill_blank(p, base) {
    const opts = strings(p.options).map(String).filter((o) => o.trim());
    const ans = String(p.answer ?? '');
    if (ans && opts.includes(ans) && opts.length >= 2) return { ...base, options: finalizeChoices(opts, ans), answer: ans };
    return null;
  },
  order_steps(p, base) {
    const steps = strings(p.steps).map(String).filter((s) => s.trim());
    return steps.length >= 3 && steps.length <= 8 && unique(steps) ? { ...base, steps } : null;
  },
  numeric(p, base) {
    const answer = looseNumber(p.answer);
    const tolerance = typeof p.tolerance === 'number' ? p.tolerance : 0.02;
    if (answer === null || !Number.isFinite(tolerance)) return null;
    return { ...base, answer, tolerance, unit: String(p.unit || '') };
  },
  true_false(p, base) {
    return typeof p.answer === 'boolean' ? { ...base, answer: p.answer } : null;
  },
  match_pairs(p, base) {
    const pairs = strings(p.pairs).filter((pair) => Array.isArray(pair) && pair.length === 2)
      .map(([a, b]) => [String(a).slice(0, 160), String(b).slice(0, 160)]);
    const ok = pairs.length >= 3 && pairs.length <= 8 && unique(pairs.map(([a]) => a)) && unique(pairs.map(([, b]) => b));
    return ok ? { ...base, pairs } : null;
  },
  translate(p, base) {
    const answer = text(p.answer, 200);
    const source = text(p.source, 300);
    if (!answer || !source) return null;
    return { ...base, source, answer, accepted: accepted(p, answer), lang: lang(p.lang), sourceLang: lang(p.sourceLang) };
  },
  word_bank(p, base) {
    const answer = text(p.answer, 200);
    const bank = strings(p.bank).map((w) => text(w, 40)).filter(Boolean);
    const need = answer.match(WORD_RE) ?? [];
    if (!answer || !need.length || bank.length < 4 || bank.length > 14) return null;
    const left = bank.map((tile) => tile.match(WORD_RE)?.[0] ?? tile);
    for (const word of need) {  // every word of the answer needs its own tile
      const at = left.indexOf(word);
      if (at < 0) return null;
      left.splice(at, 1);
    }
    return { ...base, answer, bank, source: text(p.source, 300), lang: lang(p.lang) };
  },
  listen_type(p, base) {
    const audio = text(p.audio_text, 300);
    const answer = text(p.answer || audio, 300);
    if (!audio || !lang(p.lang)) return null;
    return { ...base, audio_text: audio, answer, accepted: accepted(p, answer), lang: p.lang };
  },
  listen_choose(p, base) {
    const audio = text(p.audio_text, 300);
    const opts = strings(p.options).map((o) => String(o).slice(0, 200)).filter((o) => o.trim());
    const answer = String(p.answer ?? '');
    if (!audio || !lang(p.lang) || !opts.includes(answer) || opts.length < 2 || opts.length > 6 || !unique(opts)) return null;
    return { ...base, audio_text: audio, options: finalizeChoices(opts, answer), answer, lang: p.lang };
  },
  sort_by(p, base) {
    const property = text(p.property, 60);
    if (!property || !Array.isArray(p.items) || p.items.length < 3 || p.items.length > 7) return null;
    const items = [];
    for (const it of p.items) {
      const item = it && typeof it === 'object' ? { text: text(it.text, 120), value: finite(it.value) } : null;
      if (!item?.text || item.value === null) return null;
      items.push(item);
    }
    if (!unique(items.map((i) => i.text)) || !unique(items.map((i) => i.value))) return null;
    return { ...base, property, items, unit: text(p.unit, 30) };
  },
  odd_one_out(p, base) {
    if (!Array.isArray(p.options)) return null;
    const options = p.options.map((o) => text(o, 160));
    const answer = text(p.answer, 160);
    if (options.length !== 4 || options.some((o) => !o) || !unique(options) || !options.includes(answer)) return null;
    return { ...base, options, answer, why: text(p.why, 600) || base.explanation };
  },
  cloze(p, base) {
    const body = typeof p.text === 'string' ? p.text : '';
    if (!body.trim() || body.length > 2000) return null;
    const gaps = [];
    for (const [, inner] of body.matchAll(CLOZE_GAP_RE)) {
      const answers = [...new Set(inner.split('|').map((a) => a.trim().slice(0, 80)).filter(Boolean))].slice(0, 6);
      if (!answers.length) return null;
      gaps.push(answers);
    }
    if (/\[\[|\]\]/.test(body.replace(CLOZE_GAP_RE, '')) || gaps.length < 1 || gaps.length > 6) return null;
    let bank = [];
    if (p.bank !== undefined && p.bank !== null) {
      if (!Array.isArray(p.bank)) return null;
      bank = [...new Set(p.bank.map((b) => text(b, 80)).filter(Boolean))].slice(0, 12);
      if (gaps.some((g) => !bank.includes(g[0]))) return null;
    }
    return { ...base, text: body, gaps, bank };
  },
  spot_the_bug(p, base) {
    const code = (typeof p.code === 'string' ? p.code : '').replace(/\r\n?/g, '\n').replace(/^\n+|\n+$/g, '');
    if (!code.trim() || code.length > 4000 || (p.language ?? 'python') !== 'python') return null;
    const lines = code.split('\n');
    const n = p.bug_line;
    if (!Number.isInteger(n) || n < 1 || n > lines.length || lines.length > 60 || !lines[n - 1].trim()) return null;
    const fix = (typeof p.fix === 'string' ? p.fix : '').replace(/^\n+|\n+$/g, '');
    if (fix.includes('\n') || fix.length > 400) return null;
    return { ...base, language: 'python', code, bug_line: n, fix };
  },
  categorize(p, base) {
    const named = strings(p.buckets).map((b) => text(b, 60)).filter(Boolean);
    const buckets = [...new Set(named)];
    if (buckets.length < 2 || buckets.length > 4 || buckets.length !== named.length) return null;
    const items = [];
    for (const it of strings(p.items)) {
      const pair = Array.isArray(it) && it.length === 2 ? it : it && typeof it === 'object' ? [it.text, it.bucket] : null;
      if (!pair) return null;
      const [item, bucket] = [text(pair[0], 160), text(pair[1], 60)];
      if (!item || !buckets.includes(bucket)) return null;
      items.push([item, bucket]);
    }
    if (items.length < 4 || items.length > 12 || !unique(items.map(([t]) => t))) return null;
    if (buckets.some((b) => !items.some(([, bucket]) => bucket === b))) return null;
    return { ...base, buckets, items };
  },
  cause_effect(p, base) {
    const chain = strings(p.chain).map((e) => text(e, 200));
    if (chain.some((e) => !e) || !unique(chain) || chain.length < 3 || chain.length > 6) return null;
    const links = strings(p.links).map((w) => text(w, 300));
    return { ...base, chain, links: links.length === chain.length - 1 ? links : [] };
  },
  source_analysis(p, base) {
    const src = p.source && typeof p.source === 'object' ? p.source : {};
    const body = text(src.text, 1500);
    if (!body) return null;
    const questions = [];
    for (const q of strings(p.questions)) {
      const question = q && typeof q === 'object' ? text(q.question, 300) : '';
      const picked = question && choice(q.options, q.answer);
      if (picked) questions.push({ question, options: picked[0], answer: picked[1] });
    }
    if (!questions.length) return null;
    return {
      ...base, questions: questions.slice(0, 5),
      source: { text: body, author: text(src.author, 120), date: text(src.date, 60), citation: text(src.citation, 300) },
    };
  },
  who_am_i(p, base) {
    const clues = strings(p.clues).map((c) => text(c, 300)).filter(Boolean);
    const options = strings(p.options).map((o) => text(o, 120));
    const answer = text(p.answer, 120);
    if (clues.length < 3 || options.length < 3 || options.length > 5 || options.some((o) => !o) || !unique(options)) return null;
    return answer && options.includes(answer) ? { ...base, clues: clues.slice(0, 6), answer, options } : null;
  },
  date_guess(p, base) {
    const event = text(p.event, 200);
    const year = looseNumber(p.year);
    if (!event || year === null || Math.abs(year) > 10000) return null;
    const tolerance = looseNumber(p.tolerance);
    return { ...base, event, year: Math.round(year), tolerance: tolerance === null ? 5 : Math.round(Math.min(500, Math.max(0, tolerance))) };
  },
  story(p, base) {
    const code = lang(p.lang);
    const lines = strings(p.lines).filter((ln) => ln && typeof ln === 'object' && text(ln.text, 300)).map((ln) => ({
      speaker: text(ln.speaker, 40), text: text(ln.text, 300),
      ...(text(ln.translation, 300) ? { translation: text(ln.translation, 300) } : {}),
    })).slice(0, 16);
    if (!code || lines.length < 4) return null;
    const questions = [];
    for (const q of strings(p.questions)) {
      if (!q || typeof q !== 'object' || !Number.isInteger(q.after) || q.after < 0 || q.after >= lines.length) continue;
      const options = strings(q.options).map((o) => text(o, 200)).filter(Boolean);
      const answer = text(q.answer, 200);
      if (text(q.question, 300) && options.includes(answer) && options.length >= 2 && options.length <= 6 && unique(options)) {
        questions.push({ after: q.after, question: text(q.question, 300), options, answer });
      }
    }
    if (!questions.length) return null;
    return { ...base, title: text(p.title, 120), lang: code, lines, questions: questions.slice(0, 8).sort((a, b) => a.after - b.after) };
  },
  // practice_history._np_map_pins: labels dragged onto an outline map (public/maps, copied into the extension)
  map_pins(p, base) {
    if (!MAP_NAMES.includes(p.map) || !Array.isArray(p.pins) || p.pins.length < 1 || p.pins.length > 10) return null;
    const pins = [];
    for (const pin of p.pins) {
      if (!pin || typeof pin !== 'object') return null;
      const [label, x, y] = [text(pin.label, 80), looseNumber(pin.x), looseNumber(pin.y)];
      if (!label || x === null || y === null || x < 0 || x > 1 || y < 0 || y > 1) return null;
      const tol = looseNumber(pin.tolerance);
      pins.push({ label, x: Math.round(x * 1e4) / 1e4, y: Math.round(y * 1e4) / 1e4, tolerance: tol === null ? 0.06 : Math.min(0.3, Math.max(0.01, tol)) });
    }
    return unique(pins.map((pin) => pin.label)) ? { ...base, map: p.map, pins } : null;
  },
  // practice_history._np_roleplay: talk to a historical figure; each turn is one chat request (apiShim.js)
  roleplay(p, base) {
    const [persona, goal] = [text(p.persona, 120), text(p.goal, 300)];
    return persona && goal ? { ...base, persona, era: text(p.era, 80), goal, opening: text(p.opening, 500) } : null;
  },
  // practice_language_extra._np_dialogue: a conversation partner in the target language, through the chat as well
  dialogue(p, base) {
    const [persona, setting, goal, code] = [text(p.persona, 80), text(p.setting, 200), text(p.goal, 200), lang(p.lang)];
    return persona && setting && goal && code ? { ...base, persona, setting, goal, lang: code, level: text(p.level, 10) || 'A2' } : null;
  },
  conjugate(p, base) {
    const [verb, tense, code] = [text(p.verb, 60), text(p.tense, 60), lang(p.lang)];
    if (!verb || !tense || !code || !Array.isArray(p.forms)) return null;
    const forms = [];
    for (const f of p.forms) {
      const pair = Array.isArray(f) ? f : f && typeof f === 'object' ? [f.pronoun, f.form] : null;
      if (!pair || pair.length !== 2) return null;
      const [pronoun, form] = [text(pair[0], 40), text(pair[1], 80)];
      if (!pronoun || !form) return null;
      forms.push([pronoun, form]);
    }
    return forms.length >= 3 && forms.length <= 8 && unique(forms.map(([pr]) => pr)) ? { ...base, verb, tense, lang: code, forms } : null;
  },
};

export const PRACTICE_TYPES = Object.keys(PRACTICE);

export function normalizePractice(items) {
  const clean = [];
  for (const [i, p] of strings(items).entries()) {
    if (!p || typeof p !== 'object' || !p.prompt || !Object.hasOwn(PRACTICE, p.type)) continue;
    const concept = typeof p.concept === 'string' || typeof p.concept === 'number' ? String(p.concept).slice(0, 120) : null;
    const base = {
      id: String(p.id || `p${i + 1}`).slice(0, 40), type: p.type, prompt: String(p.prompt).slice(0, 4000),
      explanation: String(p.explanation || '').slice(0, 4000), concept,
    };
    const item = PRACTICE[p.type](p, base);
    if (item) clean.push(item);
  }
  // ids stay unless missing or already used; those get the next free p{n}
  const taken = new Set(clean.map((p) => p.id));
  const seen = new Set();
  let n = 1;
  return clean.map((p) => {
    if (!seen.has(p.id)) {
      seen.add(p.id);
      return p;
    }
    while (taken.has(`p${n}`)) n += 1;
    taken.add(`p${n}`);
    seen.add(`p${n}`);
    return { ...p, id: `p${n}` };
  });
}

export function normalizeFlashcards(items) {
  return strings(items).filter((c) => c && typeof c === 'object' && text(c.front, 300) && text(c.back, 600)).map((c) => ({
    front: String(c.front).slice(0, 300), back: String(c.back).slice(0, 600),
    ...(c.hint ? { hint: String(c.hint).slice(0, 200) } : {}),
    ...(lang(c.lang) ? { lang: c.lang } : {}),
    ...(['m', 'f', 'n', 'pl'].includes(c.gender) ? { gender: c.gender, ...(text(c.article, 12) ? { article: text(c.article, 12) } : {}) } : {}),
  })).slice(0, 80);
}

export function normalizeTimeline(items) {
  const out = [];
  for (const e of strings(items)) {
    const year = e && typeof e === 'object' ? looseNumber(e.year) : null;
    if (year === null || !text(e.title, 160)) continue;
    out.push({
      year, title: String(e.title).slice(0, 160), date: String(e.date || '').slice(0, 40) || null, detail: String(e.detail || '').slice(0, 600),
      ...(text(e.era, 60) ? { era: text(e.era, 60) } : {}),
    });
  }
  return out.sort((a, b) => a.year - b.year).slice(0, 60);
}

export function normalizeCheatSheet(items) {
  return strings(items).filter((c) => c && typeof c === 'object' && text(c.formula, 400))
    .map((c) => ({ label: text(c.label || c.name, 120), formula: text(c.formula, 400) })).slice(0, 16);
}

/** A concept-map source for MermaidViewer, or '' (src/lib/mermaidSafety.js says why). */
export function normalizeMermaid(value) {
  const src = typeof value === 'string' ? value.trim() : '';
  return src.length <= 4000 && safeMermaid(src) ? src : '';
}
