// Shared constants and helpers for Teacher mode (lessons, editor, classrooms).
import { KIT_META, SUBJECT_MODES } from '../../lib/workspaces';

// course.workspace values a teacher can pick (server.WORKSPACES): where students open the lessons
const BASE_LABEL = {
  math: 'Math', code: 'IT (code)', lab: 'Lab (physics and chemistry)',
  history: 'History', language: 'Languages', philosophy: 'Philosophy', psychology: 'Psychology',
};
export const WORKSPACE_OPTIONS = ['math', 'code', 'lab', ...SUBJECT_MODES]
  .map((id) => ({ id, label: BASE_LABEL[id] || KIT_META[id]?.label || id }));
export const workspaceLabel = (id) => WORKSPACE_OPTIONS.find((w) => w.id === id)?.label || id || '';

export const LEVELS = ['Introductory', 'High School', 'Undergraduate', 'Upper Undergraduate', 'Graduate'];

export const LEAVE_MESSAGE = 'This lesson has unsaved changes. Leave without saving?';

/** A score from the server (correct / total, 0-1) as a whole percent, or null when there is none. */
export const scorePercent = (score) => (typeof score === 'number' && Number.isFinite(score) ? Math.round(score * 100) : null);

/** The next free "<prefix><n>" id among items (never reuses a removed item's number). */
export function nextId(items, prefix) {
  const re = new RegExp(`^${prefix}(\\d+)$`);
  const top = (items || []).reduce((m, it) => {
    const hit = re.exec(String(it?.id ?? ''));
    return hit ? Math.max(m, Number(hit[1])) : m;
  }, 0);
  return `${prefix}${Math.max(top, (items || []).length) + 1}`;
}

/** Swaps items i and i + d (returns the same array when out of range). */
export function move(list, i, d) {
  const j = i + d;
  if (j < 0 || j >= list.length) return list;
  const next = [...list];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}
