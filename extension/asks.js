// Smaller requests made from inside a lesson: the Socratic tutor, "Explain my answer" and a simulation.
// Each reuses the server's wording where it is static (TUTOR_RULES, the SimSpec guides) and the shared reply envelope.
import { VISUALS_BRIEF, checkSimulation, envelope, fence, promptMarkdown, readEnvelope } from './lesson.js';

function lessonText(topic) {
  const cheat = (topic.cheatSheet || []).map((c) => `${c.label}: ${c.formula}`).join('; ');
  return `${topic.title}\n${topic.summary || ''}\n${cheat ? `Key formulas: ${cheat}\n` : ''}\n${promptMarkdown(topic.markdownContent)}`;
}

// room for one diagram or drawing next to the words
function replyText(raw, requestId, key) {
  const value = readEnvelope(raw, requestId)[key];
  if (typeof value !== 'string' || !value.trim()) throw new Error('The model did not return a complete reply in the expected format.');
  return value.trim().slice(0, 20_000);
}

/** server.LESSON_TUTOR_PROMPT with the conversation so far; the answer comes back as Markdown. */
/** `style` names a fixed tone from server.ASSISTANT_STYLES (Commissar mode); it never changes facts or rules. */
export function buildTutorPrompt(prompts, { topic, history, message, focus, style }, requestId) {
  let focusText = '';
  if (focus?.question) {
    const pick = focus.options?.[focus.selected] ?? 'nothing';
    const right = focus.options?.[focus.correctAnswer];
    focusText = `\nThe student has just answered a quiz question; the app has already shown them the result:\n${
      fence('ANSWERED_QUESTION', `Question: ${focus.question}\nThey chose: ${pick}.${right ? `\nThe correct answer is: ${right}.` : ''}`, 3000)
    }\nHelp them understand why, by asking.`;
  }
  const turns = history.slice(-12).map((turn) => `${turn.role === 'tutor' ? 'Tutor' : 'Student'}: ${turn.content.slice(0, 2000)}`).join('\n\n');
  return 'You are a Socratic tutor sitting next to one student who is working through the lesson below.\n\n'
    + `${prompts.tutorRules}\n${prompts.notice}\n\nThe lesson:\n${fence('LESSON', lessonText(topic), 12_000)}\n${focusText}`
    + (Object.hasOwn(prompts.styles, style ?? '') ? prompts.styles[style] : '')
    + `\n\nThe conversation so far:\n${fence('CONVERSATION', turns || '(none yet)', 20_000)}`
    + `\n\n${VISUALS_BRIEF} A visual does not count toward the word limit.`
    + `\n\nThe student now says:\n${fence('MESSAGE', message || "I'm ready. Where should I start?", 2000)}`
    + envelope(requestId, '{"reply": "your next tutor message in Markdown"}');
}

export const parseTutorReply = (raw, requestId) => replyText(raw, requestId, 'reply');

/** "Explain my answer" on a practice item that is already graded, so the answer may be discussed. */
export function buildExplainPrompt(prompts, { question, studentAnswer, correctAnswer, context, lang }, requestId) {
  return 'A student has just answered a practice item and the app has already shown them whether they were right.\n'
    + 'Explain in at most 120 words why the correct answer is right and, if theirs differs, the specific mistake in their answer. '
    + `End with one short rule they can reuse. Use LaTeX inside $...$ for math. ${VISUALS_BRIEF}\n`
    + `${prompts.notice}\n\n${fence('ITEM', `Question: ${question}\nTheir answer: ${studentAnswer || '(none)'}\nCorrect answer: ${correctAnswer}`
      + `${context ? `\nContext: ${context}` : ''}${lang ? `\nLanguage: ${lang}` : ''}`, 4000)}`
    + envelope(requestId, '{"explanation": "the explanation in Markdown"}');
}

export const parseExplainReply = (raw, requestId) => replyText(raw, requestId, 'explanation');

/** server.author_simulation's first attempt: a math widget for math lessons, otherwise a SimSpec scene. */
export function buildSimulationPrompt(prompts, { topic, math }, requestId) {
  const data = `${prompts.notice}\nTopic:\n${fence('TOPIC', lessonText(topic), 6000)}\nWhat the simulation should show:\n${fence('FOCUS', 'the central concept of the topic', 500)}`;
  const body = math
    ? `You design an interactive math visualisation for &.edu. Pick the one widget that makes the topic's key idea visible and choose its functions so the picture is clear.
Use only functions, points and numbers the topic supports; do not invent constants. When a widget takes a rule (such as delta_rule), give one that is mathematically correct for the function you chose.
Add at most 2 extra sliders. The description tells the student what to drag and what to notice.

${data}

Format:
${prompts.mathGuide}
The result is one object of kind "math".`
    : `You design an interactive teaching simulation for &.edu in the SimSpec v1 format below.
The student must SEE the physical situation itself: the hose, the pipe, the pendulum, the cart on the ramp, the charges, the orbit. A chart of one quantity against another is not a simulation of a physical topic. Choose the kind in this order:
- "flow": anything with a fluid moving through pipes, hoses, nozzles, Venturi tubes or out of a tank. Build the apparatus from the topic's own example and label the points the lesson compares.
- "particles": anything with moving bodies (projectiles, pendulums via rods, springs, orbits, collisions, charges in fields). Build it from anchors, links, springs, forces, ground and walls, and add "series"/"readouts" for live numbers.
- "geometry" / "fbd": a static diagram of geometry or forces.
- "graph": only for a relation with no apparatus to draw (a probability distribution, a gas law curve, a wave).
If the topic gives a worked example, simulate exactly that example. Give 2-5 sliders with sensible ranges and units, use only quantities the topic gives or standard constants, and write a description that tells the student what to drag and what to watch.

${data}

Format:
${prompts.simGuide}`;
  return body + envelope(requestId, 'the simulation object');
}

export function parseSimulationReply(raw, requestId) {
  const spec = checkSimulation(readEnvelope(raw, requestId));
  if (!spec) throw new Error('The model did not return a simulation this app can play.');
  return spec;
}
