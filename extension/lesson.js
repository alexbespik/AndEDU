import { PRACTICE_TYPES, normalizeCheatSheet, normalizeFlashcards, normalizeMermaid, normalizePractice, normalizeTimeline } from './topic.js';

export const LIMITS = Object.freeze({ goal: 300, notes: 12_000, reply: 200_000, lesson: 60_000 });
export const LEVELS = Object.freeze({ basic: 'Foundations', standard: 'Intermediate', advanced: 'Advanced' });
// server.WORKSPACE_EXTRAS keys: the subject decides which extra practice types the class asks for
export const SUBJECTS = Object.freeze({ '': 'Any subject', math: 'Math', lab: 'Science', code: 'Programming', history: 'History', language: 'Language' });
const SUBJECT_NAMES = { '': 'Study', math: 'Mathematics', lab: 'Science', code: 'Programming', history: 'History', language: 'Language' };

export function fence(label, value, limit) {
  const body = String(value ?? '').trim().slice(0, limit).replace(/<{3,}/g, '<<').replace(/>{3,}/g, '>>');
  return `<<<${label}\n${body}\n${label}>>>`;
}

/** A server prompt template ([literal, field] parts from extract_prompt.py) with every field filled. */
export function fill(parts, fields) {
  return parts.map(([literal, field]) => {
    if (field === null) return literal;
    if (!Object.hasOwn(fields, field)) throw new Error(`Unknown shared prompt field: ${field}`);
    return literal + fields[field];
  }).join('');
}

/** The reply format every request shares: one JSON object tagged with this request's id, so an old reply never counts. */
export function envelope(requestId, what) {
  return `\n\nBROWSER STUDIO OUTPUT (overrides any output format above):
Return just one valid JSON object inside a single \`\`\`json code block. No text outside the block.
The object must have exactly two keys: "requestId": ${JSON.stringify(requestId)} and "result": ${what}.
Escape line breaks and backslashes inside JSON strings.`;
}

export function findEnvelope(text, requestId) {
  if (typeof text !== 'string' || text.length > LIMITS.reply) return null;
  // The provider can render the fenced JSON as a code block (no backticks) or leave the fence as text;
  // a pasted reply can also carry a sentence before or after the JSON.
  const trimmed = text.trim();
  const fenced = trimmed.match(/^```(?:json)?[ \t]*\r?\n([\s\S]*)\r?\n```$/i)?.[1] ?? trimmed;
  for (const body of [fenced, trimmed.slice(trimmed.indexOf('{'), trimmed.lastIndexOf('}') + 1)]) {
    if (!body.includes(requestId)) continue; // never parse an unrelated or still-empty provider turn
    try {
      const envelope = JSON.parse(body);
      const result = envelope?.result;
      if (envelope?.requestId === requestId && result && typeof result === 'object' && !Array.isArray(result)) return result;
    } catch {
      // The response may still be streaming.
    }
  }
  return null;
}

export function readEnvelope(raw, requestId) {
  const result = findEnvelope(raw, requestId);
  if (!result) throw new Error('The model did not return a complete reply in the expected format.');
  return result;
}

function boundedText(value, max, label) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) throw new Error(`The model returned invalid ${label}.`);
  return value.trim();
}

function optionalText(value, max) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

/** Four-option questions with a valid answer key; a broken key rejects the reply (it would teach a wrong answer). */
export function normalizeQuiz(items, { min = 3, max = 10 } = {}) {
  if (!Array.isArray(items) || items.length < min || items.length > max) throw new Error('The model did not return a complete quiz.');
  return items.map((item, index) => {
    if (!Array.isArray(item?.options) || item.options.length !== 4 ||
      !Number.isInteger(item.correctAnswer) || item.correctAnswer < 0 || item.correctAnswer >= 4) {
      throw new Error(`The model returned an invalid answer key for question ${index + 1}.`);
    }
    const options = item.options.map((option) => boundedText(option, 750, 'quiz option'));
    if (new Set(options).size !== options.length) throw new Error(`The model repeated an option in question ${index + 1}.`);
    return {
      id: `q${index + 1}`,
      question: boundedText(item.question, 1200, 'quiz question'),
      options, correctAnswer: item.correctAnswer,
      hint: optionalText(item.hint, 1000),
      explanation: optionalText(item.explanation, 1500),
    };
  });
}

// The studio draws these inside lesson Markdown (src/components/Md.jsx: RichFigure, remarkCallouts). Fences use
// tildes: the reply itself is a ```json block, and a backtick fence inside one of its strings can end it early.
const SVG_RULES = `one <svg> element with xmlns='http://www.w3.org/2000/svg', a viewBox no wider than 960, single-quoted attributes (so the JSON needs no escaped quotes) and a <title> naming the drawing. Use only shapes, paths, lines, polygons, text, groups, markers and gradients; label every part with <text> at font-size 14 or more; dark strokes and text on a transparent background, with colour fills to tell parts apart. No scripts, event attributes, <style>, <image>, links, foreignObject or external references`;

export const VISUALS_GUIDE = `VISUALS: the studio draws rich Markdown, so make markdownContent look like a well-illustrated textbook page, not a wall of text.
- Structure: ## and ### headings, numbered lists for procedures, nested bullet lists, **bold** key terms, GFM tables for comparisons, properties and data (header row first), and "- [ ] ..." checklists for self-checks.
- Callouts: 2-4 blockquotes whose first line is [!NOTE], [!TIP], [!IMPORTANT], [!WARNING] or [!CAUTION], e.g. "> [!TIP]\\n> Check the units first.". Use them for the key insight, a memory aid and the common mistakes.
- Diagrams: 1-3 Mermaid diagrams, each in its own ~~~mermaid fence (tildes, never backticks). Pick the type that fits: flowchart LR or TD for processes, causes and decisions; sequenceDiagram for interactions over time; stateDiagram-v2; classDiagram; erDiagram; mindmap for how a topic breaks down; timeline for dates; pie for shares; xychart-beta for bar or line charts of real numbers; quadrantChart; gantt. Give each a title where the type allows ("title ..." line). Quote every node and edge label like A["label"] and -->|"label"|; no LaTeX, $, braces or backslashes in diagram text.
- Drawings: 1-2 hand-drawn SVG pictures, each in its own ~~~svg fence, whenever the idea is a picture: a labelled apparatus, cell or organ, a circuit, a force or field diagram, a graph sketch with labelled axes, a geometric construction, a map sketch, a data structure. Each is ${SVG_RULES}. Keep each drawing under 6000 characters.
- Put every visual right after the paragraph it illustrates and refer to it in the text. Visuals add to the explanation, never replace it, and never give away quiz or practice answers. Diagram and drawing text is plain: no Markdown or LaTeX inside fences.`;

/** For the tutor and short answers: one picture when it helps. */
export const VISUALS_BRIEF = `When a picture makes the point faster than words, add one small visual to your Markdown: a ~~~mermaid fence (any Mermaid diagram type; quote labels like A["label"]; no LaTeX in it) or a ~~~svg fence holding ${SVG_RULES}. Tables, numbered lists and "> [!TIP]" callouts are welcome too.`;

const SVG_FENCE = /^[ \t]*(`{3,}|~{3,})[ \t]*svg\b[^\n]*\n([\s\S]*?)\n[ \t]*\1[ \t]*$/gim;

/** Lesson Markdown for a follow-up prompt: SVG source is long and says little to a reader, so each drawing becomes its title. */
export function promptMarkdown(markdown) {
  return String(markdown ?? '').replace(SVG_FENCE, (_, _fence, body) => {
    const title = (body.match(/<title[^>]*>([^<]{1,160})<\/title>/i)?.[1] || '').replace(/\s+/g, ' ').trim();
    return `[Drawing${title ? `: ${title}` : ''}]`;
  });
}

const LESSON_RULES = `a class object with title, category, difficulty, summary, markdownContent, cheatSheet, mermaid, quiz, practice, flashcards and simulation (and timeline when the class asks for one).
Use a real class title, not the title instruction above. Use Markdown and LaTeX but no links, Markdown images or HTML outside the ~~~svg fences. Don't include verification verdicts.
Practice items may only use these types: ${PRACTICE_TYPES.join(', ')}. Leave out "draw", "code" and every other type: this app cannot grade them. Write spot_the_bug programs in Python`;

const SIM_KINDS = new Set(['particles', 'graph', 'math', 'flow', 'geometry', 'fbd']);

/** A simulation spec the SimSpec player can open, or null; the player reports anything finer itself. */
export function checkSimulation(spec) {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec) || !SIM_KINDS.has(spec.kind)) return null;
  return JSON.stringify(spec).length <= 40_000 ? spec : null;
}

/** The simulation part of a class request, so one reply carries the lesson and its simulation (subjects that have one). */
function simulationRequest(prompts, subject) {
  if (subject !== '' && subject !== 'math' && subject !== 'lab') return '\n\nSet "simulation" to null.';
  const guides = { math: prompts.mathGuide, lab: prompts.simGuide, '': `${prompts.simGuide}\n\nFor mathematics use kind "math":\n${prompts.mathGuide}` };
  return `\n\nSIMULATION: set "simulation" to one interactive simulation in the format below when a moving or changing picture shows the class's key idea (bodies in motion, a fluid, a field, a function, a limit, a series); otherwise set it to null.
Draw the situation itself, not a chart of one quantity against another, unless the idea is a relation with nothing to draw. Use only quantities the class gives or standard constants, 2-5 sliders with sensible ranges and units, and a description that tells the student what to drag and what to watch.
Format:
${guides[subject]}`;
}

/** The server's CLASS_PROMPT for one class; `fields` overrides the single-lesson defaults (course classes). */
export function buildClassPrompt(prompts, fields, requestId) {
  const subject = Object.hasOwn(prompts.extras, fields.subject) ? fields.subject : '';
  const body = fill(prompts.templates.class, {
    seq: '1', total: '1', words: '450–800', quiz_n: '5', adjustment: '', context: '', request: '',
    title: 'Choose a short title that matches the learning goal',
    ...fields,
    data_notice: prompts.notice,
    extras: prompts.extras[subject] ?? '',
    subject: fields.subjectName || SUBJECT_NAMES[subject],
  });
  return `${body}\n\n${VISUALS_GUIDE}${simulationRequest(prompts, subject)}${envelope(requestId, LESSON_RULES)}`;
}

export function buildLessonPrompt(prompts, { goal, notes = '', level, subject = '', requestId }) {
  if (typeof goal !== 'string' || !goal.trim()) throw new Error('Enter a learning goal.');
  return buildClassPrompt(prompts, {
    subject,
    difficulty: LEVELS[level] ?? LEVELS.standard,
    request: `Learning goal:\n${fence('LEARNING_GOAL', goal, LIMITS.goal)}`,
    materials: fence('MATERIALS', notes || '(No notes supplied; teach from established knowledge.)', LIMITS.notes),
  }, requestId);
}

export function parseLessonReply(raw, requestId) {
  const lesson = readEnvelope(raw, requestId);
  return {
    id: requestId,
    title: boundedText(lesson.title, 180, 'lesson title'),
    category: optionalText(lesson.category, 80),
    difficulty: optionalText(lesson.difficulty, 40),
    summary: boundedText(lesson.summary, 1200, 'summary'),
    markdownContent: boundedText(lesson.markdownContent, LIMITS.lesson, 'lesson text'),
    cheatSheet: normalizeCheatSheet(lesson.cheatSheet),
    mermaid: normalizeMermaid(lesson.mermaid),
    quiz: normalizeQuiz(lesson.quiz),
    practice: normalizePractice(lesson.practice),
    flashcards: normalizeFlashcards(lesson.flashcards),
    timeline: normalizeTimeline(lesson.timeline),
    simulation: checkSimulation(lesson.simulation),
  };
}
