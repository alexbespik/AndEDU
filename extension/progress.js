// The extension build routes shared activities' lib/engage calls here, never to the server.
import { useEffect, useMemo, useState } from 'react';
import { localDay } from '../src/lib/api.js';
import { get, set } from './store.js';

const KEY = 'andedu:progress:v1';
const SAVE_ERROR = 'andedu:progress-save-error';
export const GOALS = [10, 20, 30, 50];
export const SOURCES = {
  quiz_correct: { name: 'Quiz answers', xp: 8 },
  review_correct: { name: 'Review answers', xp: 8 },
  practice_correct: { name: 'Practice & games', xp: 5, cap: 20 },
};
export const GAMES = { flashcards: 'Flashcards', speed: 'Speed round', timeline: 'Timeline' };

// Treat the local YYYY-MM-DD labels as calendar dates, not instants 24 hours apart.
const dayNumber = (day) => Date.parse(day) / 86_400_000;

/** A streak through yesterday stays alive until tonight. The best streak and badges survive gaps. */
export function summarize({ days = {}, goal = 30, games = {} }, day) {
  const today = days[day] ?? {};
  const todayXp = today.xp ?? 0;
  const now = dayNumber(day);
  let totalXp = 0, answers = 0, reviews = 0, solved = 0, goalDays = 0;
  let streak = 0, longestStreak = 0, run = 0, previous;
  for (const date of Object.keys(days).sort()) {
    const record = days[date];
    totalXp += record.xp;
    reviews += record.review_correct ?? 0;
    answers += record.quiz_correct ?? 0;
    solved += record.practice_correct ?? 0;
    if (record.metGoal) goalDays++;
    const n = dayNumber(date);
    run = n === previous + 1 ? run + 1 : 1;
    longestStreak = Math.max(longestStreak, run);
    if (n === now || n === now - 1) streak = run;
    previous = n;
  }
  const level = Math.floor(Math.sqrt(totalXp / 25)) + 1;
  const badges = [
    ['First steps', 'Earn your first XP', totalXp > 0],
    ['Warming up', 'Study 3 days in a row', longestStreak >= 3],
    ['One week strong', 'Study 7 days in a row', longestStreak >= 7],
    ['Habit formed', 'Study 30 days in a row', longestStreak >= 30],
    ['Sharp mind', 'Get 50 quiz or review answers right', answers + reviews >= 50],
    ['Comeback', 'Get 3 review answers right', reviews >= 3],
    ['Practice pays', 'Earn XP for 20 practice or game activities', solved >= 20],
    ['Goal getter', 'Reach your daily goal on 7 days', goalDays >= 7],
    ['Scholar', 'Earn 1,000 XP', totalXp >= 1000],
  ].map(([name, description, earned]) => ({ name, description, earned }));
  return {
    day, today, todayXp, goal, doneToday: todayXp > 0, streak, longestStreak, totalXp, games, badges,
    level, levelStart: 25 * (level - 1) ** 2, nextLevel: 25 * level ** 2,
  };
}

/** Mutate only the detached snapshot read inside the storage lock. A retry earns nothing twice. */
export function award(progress, receipts, day, source, ref) {
  if (!Object.hasOwn(SOURCES, source) || typeof ref !== 'string' || !ref) return null;
  const { xp, cap } = SOURCES[source];
  const paid = receipts[source] ??= [];
  if (paid.includes(ref) || (cap && paid.length >= cap)) return null;
  const before = summarize(progress, day);
  paid.push(ref);
  const days = progress.days ??= {};
  const today = days[day] ??= { xp: 0 };
  today[source] = paid.length;
  today.xp += xp;
  const goalReached = !today.metGoal && today.xp >= before.goal;
  if (goalReached) today.metGoal = true;
  const after = summarize(progress, day);
  return {
    xp, source, xpToday: today.xp, goalReached, streak: after.streak, streakExtended: !before.doneToday,
    levelUp: after.level > before.level, level: after.level,
    newBadges: after.badges.filter((badge, i) => badge.earned && !before.badges[i].earned),
  };
}

// Studio can be open in more than one chat. Serialize read-modify-write across tabs. Only
// load the current day's paid references; keep older ones for time zone / clock changes.
async function save(change, day) {
  try {
    return await navigator.locks.request(KEY, async () => {
      const receiptsKey = `${KEY}:${day}`;
      const values = await get(day ? [KEY, receiptsKey] : KEY);
      const progress = values[KEY] ??= {};
      const receipts = day ? (values[receiptsKey] ??= {}) : null;
      const result = change(progress, receipts);
      if (result) await set(values);
      return result;
    });
  } catch {
    window.dispatchEvent(new Event(SAVE_ERROR));
    return null;
  }
}

export function emitRewards(reward) {
  if (reward?.xp > 0) window.dispatchEvent(new CustomEvent('andedu:reward', { detail: reward }));
}

export async function reportXp(source, ref) {
  const day = localDay();
  const reward = await save((progress, receipts) => award(progress, receipts, day, source, ref), day);
  emitRewards(reward);
  return reward;
}

/** Games report their result separately from XP. Replaying a game replaces its last score. */
export function reportActivity(topicId, kind, correct, total, points = 0) {
  if (!topicId || !Object.hasOwn(GAMES, kind) || !total) return;
  const day = localDay();
  return save((progress) => {
    const games = progress.games ??= {};
    games[kind] = { day, correct, total, points };
    return games[kind];
  });
}

function setGoal(goal) {
  if (!GOALS.includes(goal)) return;
  const day = localDay();
  return save((progress) => {
    progress.goal = goal;
    // Never re-grade earlier days or take away a previously reached goal.
    const today = progress.days?.[day];
    if (today?.xp >= goal) today.metGoal = true;
    return true;
  });
}

export function useProgress() {
  const [values, setValues] = useState(null);
  const [day, setDay] = useState(localDay);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let pending = true;
    function loaded(value) {
      pending = false;
      setValues(value ?? {});
      setError('');
      setDay(localDay());
    }
    function changed(changes, area) {
      if (area === 'local' && changes[KEY]) loaded(changes[KEY].newValue);
    }
    function failed() {
      setError('Your last progress update could not be saved. Please try that activity or goal again.');
    }
    chrome.storage.onChanged.addListener(changed);
    window.addEventListener(SAVE_ERROR, failed);
    get(KEY).then((result) => { if (pending) loaded(result[KEY]); }, () => {
      if (pending) setError('Progress could not be loaded from this browser.');
    });
    return () => {
      pending = false;
      chrome.storage.onChanged.removeListener(changed);
      window.removeEventListener(SAVE_ERROR, failed);
    };
  }, [attempt]);

  useEffect(() => {
    // Local midnight can move while this tab is open. Recheck on wake and on minute boundaries.
    let timer;
    function syncDay() {
      clearTimeout(timer);
      const now = new Date();
      setDay(localDay(now));
      timer = setTimeout(syncDay, 60_000 - (now.getTime() % 60_000));
    }
    syncDay();
    window.addEventListener('focus', syncDay);
    document.addEventListener('visibilitychange', syncDay);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('focus', syncDay);
      document.removeEventListener('visibilitychange', syncDay);
    };
  }, []);

  return useMemo(() => {
    const summary = summarize(values ?? {}, day);
    const week = Array.from({ length: 7 }, (_, i) => {
      const date = new Date(`${day}T12:00:00`);
      date.setDate(date.getDate() - 6 + i);
      const iso = localDay(date);
      return { day: iso, date, xp: values?.days?.[iso]?.xp ?? 0 };
    });
    return { ...summary, week, loading: !values && !error, error, setGoal, reload: () => setAttempt((n) => n + 1) };
  }, [values, day, error]);
}
