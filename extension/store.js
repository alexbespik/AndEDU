// Everything the studio keeps lives in chrome.storage.local on this device, under these keys.
export const KEYS = Object.freeze({
  lesson: (id) => `andedu:lesson:${id}`,
  course: (id) => `andedu:course:${id}`,
  answer: (lessonId, questionId) => `andedu:answer:${lessonId}:${questionId}`,
  review: (lessonId, questionId) => `andedu:review:${lessonId}:${questionId}`,
  mode: (provider) => `andedu:mode:${provider}`,
  pending: 'andedu:pending',  // the lesson, course plan or class request still waiting for its reply
});

export const PREFIX = Object.freeze({ lesson: 'andedu:lesson:', course: 'andedu:course:', review: 'andedu:review:' });

/** Every library entry (lessons, courses, reviews), without loading voice-pack audio when the browser can list keys. */
export async function getLibrary() {
  const local = chrome.storage.local;
  if (typeof local.getKeys !== 'function') return local.get(null);
  const keys = (await local.getKeys()).filter((k) => Object.values(PREFIX).some((prefix) => k.startsWith(prefix)));
  return keys.length ? local.get(keys) : {};
}
export const get = (keys) => chrome.storage.local.get(keys);
export const set = (values) => chrome.storage.local.set(values);
export const remove = (keys) => chrome.storage.local.remove(keys);

const DAY = 86_400_000;
const INTERVALS = [1, 3, 7, 14, 30];  // days, as engage.py schedules a missed question

/** A missed quiz question comes back after 1, 3, 7, 14 and 30 days; a wrong review answer starts it over. */
export function scheduleReview(entry, correct, now = Date.now()) {
  if (!entry && correct) return null;
  const step = correct ? entry.step + 1 : 0;
  if (step >= INTERVALS.length) return null;
  return { ...entry, step, due: now + INTERVALS[step] * DAY };
}
