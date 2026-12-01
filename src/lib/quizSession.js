// A quiz-like session (class quiz, speed round, IDE test run) reports its start, its result and an unfinished exit.
// Listeners (Commissar mode) only hear the phase and the score; never questions or answers.
export const WIN_PCT = 80;  // the same bar QuizEngine's result text uses

/** phase: 'start' | 'finish' (with pct 0-100) | 'leave' (left before the end, after at least one answer). */
export function quizSession(phase, pct) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('andedu:quiz-session', { detail: { phase, pct } }));
}

/** Every graded answer anywhere (quiz, speed round, practice, review, sprint check) reports here, so each wrong
 * choice gets its line (Commissar `quizFail`). Only right/wrong is sent; never the question or the answer.
 * `correct` null or undefined (skipped, not graded) reports nothing. */
export function reportAnswer(correct) {
  if (typeof window === 'undefined' || correct == null) return;
  window.dispatchEvent(new CustomEvent('andedu:quiz', { detail: { correct: Boolean(correct) } }));
}
export const reportWrong = () => reportAnswer(false);
