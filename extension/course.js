// A course the way the &.edu server plans one (plan_course, build_class, adapt_next_class): a diagnostic quiz
// finds the concepts and what the student already knows, a syllabus orders the classes, and each class is
// written in turn from the student's results so far. Here each step is one chat request.
import { LEVELS, LIMITS, SUBJECTS, buildClassPrompt, envelope, fence, fill, normalizeQuiz, readEnvelope } from './lesson.js';

export const DIAGNOSTIC_QUESTIONS = 6;
export const CLASS_COUNTS = [3, 4, 5, 6, 8];
const ADAPT_LOW = 0.5;
const ADAPT_HIGH = 0.9;
const LEVEL_STEPS = [LEVELS.basic, LEVELS.standard, LEVELS.advanced];

const slug = (value, fallback) => String(value ?? '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-')
  .replace(/^-+|-+$/g, '').slice(0, 60) || fallback;
const materials = (course) => fence('MATERIALS', course.notes || '(no files: plan from the goal)', LIMITS.notes);

/** The server's diagnostic and syllabus prompts as one request, as plan_course does both before the student answers. */
export function buildCoursePlanPrompt(prompts, course, requestId) {
  const diagnostic = fill(prompts.templates.diagnostic, {
    data_notice: prompts.notice, n: String(DIAGNOSTIC_QUESTIONS),
    goal: fence('GOAL', course.goal, LIMITS.goal), materials: materials(course),
  });
  const syllabus = fill(prompts.templates.syllabus, {
    data_notice: '', count: String(course.classCount), mode_rules: '',
    concepts: '(the concepts you list in the diagnostic above; use exactly their ids)',
    goal: '(the same goal as above)', materials: '(the same materials as above)',
  });
  return `${diagnostic}\n\nIN THE SAME REPLY, plan the course.\n${syllabus}`
    + envelope(requestId, 'an object with two keys: "diagnostic" (the diagnostic object above) and "syllabus" (the syllabus object above)');
}

function diagnosticFrom(data) {
  const concepts = [];
  for (const [i, c] of (Array.isArray(data.concepts) ? data.concepts : []).entries()) {
    if (!c || typeof c !== 'object') continue;
    const id = slug(c.id || c.name, `c${i}`);
    if (!concepts.some((k) => k.id === id)) {
      concepts.push({ id, name: String(c.name || `Concept ${i + 1}`).slice(0, 120), summary: String(c.summary || '').slice(0, 300) });
    }
  }
  if (!concepts.length) concepts.push({ id: 'core', name: String(data.title || 'Core concepts').slice(0, 120), summary: '' });
  const ids = new Set(concepts.map((c) => c.id));
  const raw_questions = Array.isArray(data.questions) ? data.questions : [];
  const questions = normalizeQuiz(raw_questions, { min: 3, max: 12 }).map((q, i) => {
    const concept = slug(raw_questions[i].concept, '');
    return { ...q, concept: ids.has(concept) ? concept : concepts[0].id };
  });
  const workspace = Object.hasOwn(SUBJECTS, data.workspace) ? data.workspace : '';
  return {
    title: String(data.title || '').trim().slice(0, 120), subjectName: String(data.subject || '').trim().slice(0, 60),
    workspace, concepts, diagnostic: questions,
  };
}

function outlineFrom(data, concepts) {
  const ids = new Set(concepts.map((c) => c.id));
  let outline = (Array.isArray(data?.classes) ? data.classes : []).filter((k) => k && typeof k === 'object' && typeof k.title === 'string' && k.title.trim())
    .slice(0, 12).map((k) => ({
      title: k.title.trim().slice(0, 120),
      concepts: [...new Set((Array.isArray(k.concepts) ? k.concepts : []).map((c) => slug(c, '')))].filter((c) => ids.has(c)),
      objectives: (Array.isArray(k.objectives) ? k.objectives : []).map((o) => String(o).slice(0, 300)).slice(0, 5),
    }));
  if (!outline.length) {
    outline = concepts.map((c) => ({ title: c.name, concepts: [c.id], objectives: c.summary ? [c.summary] : [] }));
  }
  return outline.map((k, i) => ({ ...k, seq: i + 1, lessonId: null, score: null, instruction: '', adaptedFrom: null }));
}

/** The diagnostic quiz and the class plan from one reply; an unusable plan falls back to one class per concept. */
export function parseCoursePlan(raw, requestId) {
  const result = readEnvelope(raw, requestId);
  if (!result.diagnostic || typeof result.diagnostic !== 'object') throw new Error('The model did not return the diagnostic quiz.');
  const found = diagnosticFrom(result.diagnostic);
  return { ...found, classes: outlineFrom(result.syllabus, found.concepts) };
}

/** Diagnostic score per concept, overridden by the latest quiz score of any class teaching it (server.effective_mastery). */
export function mastery(course) {
  const scores = {};
  for (const c of course.concepts) {
    const asked = course.diagnostic.filter((q) => q.concept === c.id && Object.hasOwn(course.answers, q.id));
    if (asked.length) scores[c.id] = asked.filter((q) => course.answers[q.id] === q.correctAnswer).length / asked.length;
  }
  for (const k of course.classes) {
    if (k.score !== null) for (const c of k.concepts) scores[c] = k.score;
  }
  return scores;
}

/** The class prompt with the student's results so far (server.build_class). */
export function buildCourseClassPrompt(prompts, course, klass, requestId) {
  const scores = mastery(course);
  const names = Object.fromEntries(course.concepts.map((c) => [c.id, c.name]));
  const known = klass.concepts.map((c) => scores[c]).filter((s) => s !== undefined);
  const level = known.length ? known.reduce((a, b) => a + b, 0) / known.length : 0.5;
  let step = level < 0.5 ? 0 : level < 0.8 ? 1 : 2;
  if (klass.adaptedFrom !== null) step = klass.adaptedFrom < ADAPT_LOW ? Math.max(0, step - 1) : Math.min(2, step + 1);
  const misses = course.diagnostic.filter((q) => klass.concepts.includes(q.concept) && course.answers[q.id] !== q.correctAnswer)
    .map((q) => `- ${q.question} | chose: ${q.options[course.answers[q.id]] ?? 'no answer'} -> ${q.options[q.correctAnswer]}`);
  const previous = course.classes.filter((k) => k.seq < klass.seq && k.lessonId)
    .map((k) => `Class ${k.seq}: ${k.title}${k.score !== null ? ` (quiz score ${Math.round(k.score * 100)}%)` : ''}`);
  const context = fence('CLASS_CONTEXT', `Course: ${course.title}\nObjectives: ${klass.objectives.join('; ') || '(choose sensible objectives)'}\n`
    + `Concepts covered: ${klass.concepts.map((c) => names[c]).filter(Boolean).join(', ') || klass.title}\n`
    + 'What the student knows so far (diagnostic and quizzes on earlier classes): '
    + (Object.entries(scores).filter(([c]) => names[c]).map(([c, s]) => `${names[c]}: ${Math.round(s * 100)}%`).join(', ') || 'no data yet')
    + `\nDiagnostic questions they missed on these concepts (chosen option -> correct option):\n${misses.join('\n') || '- none'}`
    + `\nEarlier classes (build on them, do not repeat):\n${previous.join('\n') || '- this is the first class'}`, 8000);
  return buildClassPrompt(prompts, {
    seq: String(klass.seq), total: String(course.classes.length), title: klass.title, context,
    request: klass.instruction ? `\nA change was asked for this class (apply it where it fits the rules above):\n${fence('REQUEST', klass.instruction, 600)}\n` : '',
    difficulty: LEVEL_STEPS[step], subject: course.workspace, subjectName: course.subjectName || undefined,
    words: '600-1000', quiz_n: '5', materials: materials(course),
  }, requestId);
}

/** After a class quiz: the instruction for the next unwritten class, or null in the comfortable middle (adapt_next_class). */
export function adaptInstruction(score) {
  if (score >= ADAPT_LOW && score < ADAPT_HIGH) return null;
  const pct = Math.round(score * 100);
  return score < ADAPT_LOW
    ? `The student scored only ${pct}% on the previous class's quiz. Slow down: open by re-teaching its key idea from a different angle, use more worked examples with every step shown, and make the first practice items easier before building up.`
    : `The student scored ${pct}% on the previous class's quiz. Do not re-explain basics they have shown they know: move faster, go deeper, and make the quiz and practice items harder (multi-step, less familiar setups).`;
}

/** Records a finished class quiz and adapts the next class that is not written yet. Returns the updated course. */
export function recordClassScore(course, seq, score) {
  const classes = course.classes.map((k) => ({ ...k }));
  const klass = classes.find((k) => k.seq === seq);
  if (!klass || klass.score === score) return course;
  klass.score = score;
  const next = classes.find((k) => k.seq > seq && !k.lessonId);
  const instruction = adaptInstruction(score);
  if (next && instruction) Object.assign(next, { instruction, adaptedFrom: score });
  return { ...course, classes };
}
