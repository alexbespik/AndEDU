// The lesson editor's draft: a topic object (AGENTS.md topic format) plus the simulation's JSON text.
// buildTopic() turns it into what POST /api/teacher/courses/{id}/lessons saves, or lists what to fix first.

export const STRUCTURED_PRACTICE = ['true_false', 'fill_blank', 'numeric', 'order_steps'];
const ITEM_BASE = new Set(['id', 'type', 'prompt', 'explanation', 'concept', 'topicId', '_json', '_jsonError']);

/** A practice item's type-specific fields (edited as JSON for types without a form). */
export const jsonFieldsOf = (item) => Object.fromEntries(Object.entries(item).filter(([k]) => !ITEM_BASE.has(k)));

export function practiceTemplate(type) {
  switch (type) {
    case 'true_false': return { answer: true };
    case 'fill_blank': return { options: ['', '', ''], answer: '' };
    case 'numeric': return { answer: '', tolerance: 0.02, unit: '' };
    case 'order_steps': return { steps: ['', '', ''] };
    default: return { _json: '{}' };
  }
}

export const blankQuestion = (id) => ({ id, question: '', options: ['', '', '', ''], correctAnswer: 0, hint: '', explanation: '' });

export function blankTopic(course) {
  return {
    title: '', category: course?.subject || '', difficulty: 'Undergraduate', summary: '', markdownContent: '',
    cheatSheet: [], quiz: [], practice: [], flashcards: [],
  };
}

/** Splits a loaded topic into the editable draft and the simulation's JSON text. */
export function splitTopic(topic) {
  const { simulation, ...rest } = topic || {};
  const list = (v) => (Array.isArray(v) ? v : []);
  return {
    draft: {
      ...rest,
      title: rest.title || '', category: rest.category || '', difficulty: rest.difficulty || '', summary: rest.summary || '',
      markdownContent: rest.markdownContent || '',
      cheatSheet: list(rest.cheatSheet), quiz: list(rest.quiz), practice: list(rest.practice), flashcards: list(rest.flashcards),
    },
    simText: simulation ? JSON.stringify(simulation, null, 2) : '',
  };
}

export const draftSig = (draft, simText) => JSON.stringify([draft, simText]);

/** Parses the simulation text: {spec} (null when empty) or {error}. */
export function parseSim(simText) {
  if (!simText.trim()) return { spec: null };
  try {
    const spec = JSON.parse(simText);
    if (!spec || typeof spec !== 'object' || Array.isArray(spec)) return { error: 'The simulation must be one JSON object (a SimSpec).' };
    return { spec };
  } catch (e) {
    return { error: `The simulation is not valid JSON: ${e.message}` };
  }
}

const str = (v) => (typeof v === 'string' ? v : v == null ? '' : String(v));
const dupes = (list) => new Set(list).size !== list.length;

function buildPractice(items, errors) {
  return items.map((raw, i) => {
    const n = `Practice item ${i + 1}`;
    const { _json, _jsonError, topicId: _t, ...it } = raw;
    if (_jsonError) errors.push(`${n}: fix the JSON fields (${_jsonError}).`);
    if (!str(it.prompt).trim()) errors.push(`${n}: write the prompt.`);
    if (it.type === 'true_false' && typeof it.answer !== 'boolean') errors.push(`${n}: pick True or False.`);
    if (it.type === 'fill_blank') {
      const options = (it.options || []).map((o) => str(o).trim()).filter(Boolean);
      const answer = str(it.answer).trim();
      if (options.length < 2) errors.push(`${n}: give at least two choices.`);
      else if (dupes(options)) errors.push(`${n}: two choices are the same.`);
      else if (!options.includes(answer)) errors.push(`${n}: mark the choice that fills the blank.`);
      return { ...it, options, answer };
    }
    if (it.type === 'numeric') {
      const answer = Number.parseFloat(str(it.answer).replace(',', '.'));
      const tolText = str(it.tolerance).trim();
      const tolerance = tolText ? Number.parseFloat(tolText.replace(',', '.')) : 0.02;
      if (!Number.isFinite(answer)) errors.push(`${n}: the answer must be a number.`);
      if (!Number.isFinite(tolerance) || tolerance < 0) errors.push(`${n}: the tolerance must be a number of 0 or more (0.02 = 2%).`);
      return { ...it, answer, tolerance, unit: str(it.unit).trim() };
    }
    if (it.type === 'order_steps') {
      const steps = (it.steps || []).map((s) => str(s).trim()).filter(Boolean);
      if (steps.length < 3 || steps.length > 8) errors.push(`${n}: give 3 to 8 steps.`);
      else if (dupes(steps)) errors.push(`${n}: two steps are the same.`);
      return { ...it, steps };
    }
    return it;
  });
}

function buildQuiz(quiz, errors) {
  return quiz.map((q, i) => {
    const n = `Quiz question ${i + 1}`;
    const options = [];
    let correct = -1;
    (q.options || []).forEach((o, k) => {
      const text = str(o).trim();
      if (!text) return;
      if (k === Number(q.correctAnswer)) correct = options.length;
      options.push(text);
    });
    if (!str(q.question).trim()) errors.push(`${n}: write the question.`);
    if (options.length < 2) errors.push(`${n}: give at least two answer options.`);
    else if (correct < 0) errors.push(`${n}: mark a filled-in option as correct.`);
    else if (dupes(options)) errors.push(`${n}: two options are the same.`);
    const { correct: _c, ...rest } = q;
    return { ...rest, question: str(q.question).trim(), options, correctAnswer: correct, hint: str(q.hint).trim(), explanation: str(q.explanation).trim() };
  });
}

/** {topic, errors}: the topic to save, or the problems the teacher must fix first (errors non-empty). */
export function buildTopic(draft, simText, fallbackCategory) {
  const errors = [];
  const { source: _s, ...rest } = draft;
  const title = str(rest.title).trim();
  if (!title) errors.push('Give the lesson a title (Basics).');
  if (!str(rest.markdownContent).trim()) errors.push('Write the lesson text (Lesson text).');

  const cheatSheet = rest.cheatSheet
    .map((c) => ({ ...c, label: str(c.label).trim(), formula: str(c.formula).trim() }))
    .filter((c) => c.label || c.formula);
  cheatSheet.forEach((c, i) => { if (!c.formula) errors.push(`Formula ${i + 1}: write the LaTeX formula.`); });

  const flashcards = rest.flashcards
    .map((c) => ({ ...c, front: str(c.front).trim(), back: str(c.back).trim() }))
    .filter((c) => c.front || c.back);
  flashcards.forEach((c, i) => { if (!c.front || !c.back) errors.push(`Flashcard ${i + 1}: fill in both sides.`); });

  const quiz = buildQuiz(rest.quiz, errors);
  const practice = buildPractice(rest.practice, errors);
  const sim = parseSim(simText);
  if (sim.error) errors.push(sim.error);

  const topic = {
    ...rest, title, category: str(rest.category).trim() || fallbackCategory || 'General',
    difficulty: str(rest.difficulty).trim() || 'Undergraduate', summary: str(rest.summary).trim(),
    cheatSheet, flashcards, quiz, practice,
  };
  if (!topic.id) delete topic.id;
  if (sim.spec) topic.simulation = sim.spec;
  return { topic, errors };
}
