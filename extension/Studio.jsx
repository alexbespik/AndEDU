import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, BookOpen, GraduationCap, MessageSquare, Plus, RotateCcw, Trophy, Wrench, Volume2 } from 'lucide-react';
import prompts from 'virtual:andedu-lesson-prompt';
import QuizEngine from '../src/components/QuizEngine.jsx';
import RewardLayer from '../src/components/Rewards.jsx';
import ErrorBoundary from '../src/components/ErrorBoundary.jsx';
import Progress from './Progress.jsx';
import { useProgress, reportXp } from './progress.js';
import { TextOnlyMarkdown } from '../src/components/Md.jsx';
import CommissarConsole from '../src/components/CommissarConsole.jsx';
import CommissarChip from '../src/components/CommissarChip.jsx';
import { useCommissar } from '../src/lib/commissar.js';
import { useCommissarEvents } from '../src/lib/useCommissarEvents.js';
import VoicePacks from './VoicePacks.jsx';
import { connectStudio } from './apiShim.js';
import ChatRequest, { PageHead } from './ChatRequest.jsx';
import TopicView from './TopicView.jsx';
import CourseView from './CourseView.jsx';
import { LIMITS, SUBJECTS, buildLessonPrompt, parseLessonReply } from './lesson.js';
import { CLASS_COUNTS, buildCourseClassPrompt, buildCoursePlanPrompt, parseCoursePlan, recordClassScore } from './course.js';
import { KEYS, PREFIX, get, getLibrary, remove, scheduleReview, set } from './store.js';

const StudyDesks = React.lazy(() => import('./StudyDesks.jsx'));
const debuggerEdition = chrome.runtime.getManifest().permissions.includes('debugger');
const COMPANY = { ChatGPT: 'OpenAI', Gemini: 'Google', Claude: 'Anthropic' };
const savedDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

/** Lessons, courses and review entries kept on this device. */
function useLibrary() {
  const [lessons, setLessons] = useState(() => new Map());
  const [courses, setCourses] = useState(() => new Map());
  const [reviews, setReviews] = useState(() => new Map());
  const [loading, setLoading] = useState('loading');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let open = true;
    getLibrary().then((values) => {
      if (!open) return;
      const found = { lesson: new Map(), course: new Map(), review: new Map() };
      for (const [key, value] of Object.entries(values)) {
        if (key.startsWith(PREFIX.lesson) && value?.lesson?.id === key.slice(PREFIX.lesson.length)) found.lesson.set(value.lesson.id, { ...value, state: 'saved' });
        else if (key.startsWith(PREFIX.course) && value?.id === key.slice(PREFIX.course.length)) found.course.set(value.id, value);
        else if (key.startsWith(PREFIX.review) && value?.due) found.review.set(key, value);
      }
      // anything saved while storage was loading wins
      setLessons((current) => new Map([...found.lesson, ...current]));
      setCourses((current) => new Map([...found.course, ...current]));
      setReviews((current) => new Map([...found.review, ...current]));
      setLoading('ready');
    }, () => { if (open) setLoading('error'); });
    return () => { open = false; };
  }, [attempt]);

  const saveLesson = useCallback(async (lesson, meta = {}) => {
    const record = { savedAt: Date.now(), ...meta, lesson };
    const put = (state) => setLessons((current) => new Map(current).set(lesson.id, { ...record, state }));
    put('saving');
    try {
      await set({ [KEYS.lesson(lesson.id)]: record });
      put('saved');
    } catch {
      put('unsaved');
    }
  }, []);

  const saveCourse = useCallback((course) => {
    setCourses((current) => new Map(current).set(course.id, course));
    return set({ [KEYS.course(course.id)]: course });
  }, []);

  const saveReview = useCallback((key, entry) => {
    setReviews((current) => {
      const next = new Map(current);
      if (entry) next.set(key, entry);
      else next.delete(key);
      return next;
    });
    return entry ? set({ [key]: entry }) : remove(key);
  }, []);

  const reload = () => {
    setLoading('loading');
    setAttempt((n) => n + 1);
  };
  return { lessons, courses, reviews, loading, saveLesson, saveCourse, saveReview, reload };
}

function AutoWarning({ provider, mode, onConfirm, onCancel }) {
  const [understood, setUnderstood] = useState(mode !== 'manual');
  const [debuggerInput, setDebuggerInput] = useState(mode === 'debugger');
  const dialog = useRef(null);
  const company = COMPANY[provider] ?? `${provider}’s maker`;
  useEffect(() => { dialog.current.showModal(); }, []);

  return (
    <dialog ref={dialog} className="studio-permission" aria-label="Auto mode warning" onCancel={onCancel}>
      <PageHead crumb="auto mode" title={`Use Auto with ${provider}?`} />
      <div className="panel stack-sm">
        <p>Auto mode types each request into {provider} for you, presses Send and reads the reply from the page.</p>
        <p className="notice notice-bad">
          This may not comply with {company}’s terms of use, which restrict automated access to {provider}. If {company} detects
          it, your account can be suspended or banned, together with any paid plan and your chat history. Use auto mode at your own risk.
        </p>
        <p>Start in an empty chat. Follow-up requests in this tab share that conversation, including notes and previous answers.
          Open a new chat to separate topics. Your choice is saved for {provider}.</p>
        {debuggerEdition ? (
          <>
            <label className="studio-toggle studio-ack">
              <input type="checkbox" checked={debuggerInput} onChange={(event) => setDebuggerInput(event.target.checked)} />
              Use Chrome debugger for text input
            </label>
            <p className="hint">Chrome grants broad debugging access at install. With this switch on, Studio attaches only to this active
              chat tab to enter the prompt, then disconnects before sending. Chrome may show a debugging banner. Leave off for standard Auto.</p>
          </>
        ) : <p className="hint">Standard Auto needs no debugger. If the editor ignores input, the optional debugger edition is described in the extension README.</p>}
        <label className="studio-toggle studio-ack">
          <input type="checkbox" checked={understood} onChange={(event) => setUnderstood(event.target.checked)} />
          I understand auto mode may break {company}’s rules and my account could be banned.
        </label>
        <div className="btn-row">
          <button type="button" className="btn btn-secondary" onClick={() => onConfirm('manual')}>{mode === 'manual' ? 'Keep manual mode' : 'Switch to Manual'}</button>
          <button type="button" className="btn btn-danger" disabled={!understood} onClick={() => onConfirm(debuggerInput ? 'debugger' : 'auto')}>
            {mode === 'manual' ? 'Turn on auto mode' : 'Save Auto settings'}
          </button>
          {mode !== 'manual' && <button type="button" className="btn btn-quiet" onClick={onCancel}>Cancel</button>}
        </div>
      </div>
    </dialog>
  );
}

/** Spaced review: missed quiz questions come back after 1, 3, 7, 14 and 30 days. */
function ReviewView({ lessons, reviews, onSaveReview }) {
  const [now] = useState(() => Date.now());
  const [session] = useState(() => [...reviews].filter(([, e]) => e.due <= now).map(([key, entry]) => {
    const question = lessons.get(entry.lessonId)?.lesson.quiz.find((q) => q.id === entry.questionId);
    return question && { ...question, id: key, entry, from: lessons.get(entry.lessonId).lesson.title };
  }).filter(Boolean).slice(0, 20));
  const upcoming = [...reviews.values()].filter((e) => e.due > now).sort((a, b) => a.due - b.due)[0];

  return (
    <section className="stack">
      <PageHead crumb="review" title="Review" />
      {session.length ? (
        <TextOnlyMarkdown>
          <QuizEngine quiz={session} topicId="review" title="Review" localOnly sessionEvents onAnswer={({ questionId, isCorrect }) => {
            const item = session.find((q) => q.id === questionId);
            if (isCorrect) reportXp('review_correct', questionId);
            void onSaveReview(questionId, scheduleReview(item.entry, isCorrect));
          }} />
        </TextOnlyMarkdown>
      ) : (
        <div className="panel stack-sm">
          <p>Nothing to review today.</p>
          <p className="hint">Every quiz question you miss comes back here after 1, 3, 7, 14 and 30 days until you get it right each time.
            {upcoming && ` Next review: ${savedDate.format(upcoming.due)}.`}</p>
        </div>
      )}
    </section>
  );
}

function Composer({ provider, mode, onMode, onLesson, onCourse }) {
  const [kind, setKind] = useState('lesson');
  const [goal, setGoal] = useState('');
  const [level, setLevel] = useState('standard');
  const [subject, setSubject] = useState('');
  const [classCount, setClassCount] = useState(5);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const goalField = useRef(null);

  function submit(event) {
    event.preventDefault();
    const clean = goal.trim();
    if (!clean) {
      setError('Enter what you want to learn.');
      goalField.current.focus();
      return;
    }
    setError('');
    const fields = { goal: clean, notes: notes.trim(), level, subject };
    if (kind === 'lesson') onLesson(fields);
    else onCourse({ ...fields, classCount });
  }

  function submitOnEnter(event) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      event.currentTarget.form.requestSubmit();
    }
  }

  return (
    <>
      <PageHead crumb="new" title="What do you want to learn?" />
      <form className="panel studio-composer" onSubmit={submit} noValidate>
        <fieldset>
          <div className="studio-mode" role="group" aria-label="What to make">
            <button type="button" aria-pressed={kind === 'lesson'} onClick={() => setKind('lesson')}>One lesson</button>
            <button type="button" aria-pressed={kind === 'course'} onClick={() => setKind('course')}>A course</button>
          </div>
          <label className="visually-hidden" htmlFor="studio-goal">Learning goal</label>
          <textarea id="studio-goal" ref={goalField} className="studio-goal" rows={2} value={goal}
            onChange={(event) => setGoal(event.target.value)} onKeyDown={submitOnEnter} maxLength={LIMITS.goal}
            aria-required="true" aria-describedby="studio-disclosure" placeholder="A topic or question, e.g. why seasons change" />
          <label className="visually-hidden" htmlFor="studio-notes">Notes (optional)</label>
          <textarea id="studio-notes" className="studio-notes" rows={3} value={notes}
            onChange={(event) => setNotes(event.target.value)} maxLength={LIMITS.notes}
            placeholder="Paste notes, a syllabus or class material (optional)" />
          <div className="studio-composer-bar">
            <select className="select" value={subject} onChange={(event) => setSubject(event.target.value)} aria-label="Subject">
              {Object.entries(SUBJECTS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
            {kind === 'lesson' ? (
              <select className="select" value={level} onChange={(event) => setLevel(event.target.value)} aria-label="Level">
                <option value="basic">Basic</option>
                <option value="standard">Standard</option>
                <option value="advanced">Advanced</option>
              </select>
            ) : (
              <select className="select" value={classCount} onChange={(event) => setClassCount(Number(event.target.value))} aria-label="Number of classes">
                {CLASS_COUNTS.map((n) => <option key={n} value={n}>{n} classes</option>)}
              </select>
            )}
            {notes.length > 0 && <span className="hint num">{notes.length} / {LIMITS.notes}</span>}
            <div className="studio-mode" role="group" aria-label="Mode">
              <button type="button" aria-pressed={mode === 'manual'} onClick={() => onMode('manual')}>Manual</button>
              <button type="button" aria-pressed={mode !== 'manual'} onClick={() => onMode('auto')}>Auto</button>
            </div>
            <button className="btn btn-primary" type="submit">
              <ArrowUp size={16} aria-hidden="true" />{kind === 'lesson' ? 'Create lesson' : 'Start course'}
            </button>
          </div>
        </fieldset>
      </form>
      {error && <p className="notice notice-bad" role="alert">{error}</p>}
      {mode !== 'manual' && (
        <p className="notice notice-bad">
          Auto mode is on. It may not comply with {COMPANY[provider] ?? provider}’s terms of use, and your account could be
          banned. Use it at your own risk, or switch to Manual.
        </p>
      )}
      <p className="hint" id="studio-disclosure">
        {kind === 'course'
          ? 'A course starts with a short diagnostic quiz, then plans the classes and writes each one from your results so far. '
          : 'A lesson comes with key formulas, a concept map, a quiz, practice, flashcards and a tutor. '}
        {mode === 'manual'
          ? `You copy each prompt into ${provider} yourself and paste the reply back here.`
          : `Your goal and notes go to ${provider} in this tab. Start in an empty chat or continue this Studio conversation.`}
        {' '}Everything is kept on this device.
      </p>
    </>
  );
}

export default function Studio({ provider, onShowChat }) {
  const library = useLibrary();
  const [view, setView] = useState({ kind: 'new' });
  const [mode, setMode] = useState('manual');
  const [showWarning, setShowWarning] = useState(false);
  const progress = useProgress();
  const [task, setTask] = useState(null);
  const main = useRef(null);
  const { lessons, courses, reviews } = library;
  const latestCourses = useRef(courses);  // a request can finish after the course changed (a quiz score)
  latestCourses.current = courses;

  // Auto mode comes back on load only after it was turned on through the warning for this site.
  useEffect(() => {
    const key = KEYS.mode(provider);
    let initial = true;
    const update = (value) => setMode(value === 'auto' || (value === 'debugger' && debuggerEdition) ? value : 'manual');
    const changed = (changes) => {
      if (changes[key]) {
        initial = false;
        update(changes[key].newValue);
      }
    };
    chrome.storage.local.onChanged.addListener(changed);
    get(key).then((saved) => { if (initial) update(saved[key]); }, () => {});
    return () => { initial = false; chrome.storage.local.onChanged.removeListener(changed); };
  }, [provider]);

  function confirmMode(next) {
    setShowWarning(false);
    setMode(next);
    const key = KEYS.mode(provider);
    void (next === 'manual' ? remove(key) : set({ [key]: next })).catch(() => {});
  }

  function chooseMode(next) {
    if (next === 'manual') confirmMode(next);
    else setShowWarning(true);
  }

  function go(next) {
    setView(next);
    main.current?.focus({ preventScroll: true });
    main.current?.scrollTo({ top: 0 });
  }

  /** One chat request (manual or auto); resolves with the parsed reply, rejects when the student cancels. */
  const ask = useCallback((spec) => new Promise((resolve, reject) => {
    const requestId = crypto.randomUUID();
    const prompt = spec.prompt(requestId);
    setTask({ ...spec, requestId, prompt, parse: (raw) => spec.parse(raw, requestId), resolve, reject });
    main.current?.scrollTo({ top: 0 });
  }), []);

  // The app's components in Study desks and lessons reach the "server" through apiShim.js: lend it this studio.
  const latestLessons = useRef(lessons);
  latestLessons.current = lessons;
  const { saveLesson } = library;
  useEffect(() => connectStudio({
    ask,
    topic: (id) => latestLessons.current.get(id)?.lesson ?? null,
    async install(list) {
      const created = [], skipped = [];
      const now = Date.now();
      for (const [i, lesson] of list.entries()) {
        if (latestLessons.current.has(lesson.id)) { skipped.push(lesson.id); continue; }
        await saveLesson(lesson, { savedAt: now - i });  // newest first in the library: unit 1 on top
        created.push(lesson.id);
      }
      return { created, skipped };
    },
  }), [ask, saveLesson]);
  const records = useMemo(() => [...lessons.values()], [lessons]);

  function finishTask(result) {
    task.resolve(result);
    setTask(null);
  }

  function cancelTask() {
    task.reject(new Error('cancelled'));
    setTask(null);
  }

  // Lessons, course plans and classes are kept as pending until their reply arrives, so closing the studio
  // mid-request reopens the same prompt and a reply copied later still lands in the right place.
  function jobSpec(type, data) {
    if (type === 'lesson') {
      return {
        crumb: 'new lesson', title: data.goal, submitLabel: 'Build lesson',
        prompt: (requestId) => buildLessonPrompt(prompts, { ...data, requestId }), parse: parseLessonReply,
      };
    }
    if (type === 'plan') {
      return {
        crumb: 'course', title: `Diagnostic and plan: ${data.title}`, submitLabel: 'Start the course',
        prompt: (requestId) => buildCoursePlanPrompt(prompts, data, requestId), parse: parseCoursePlan,
      };
    }
    const course = latestCourses.current.get(data.courseId);
    const klass = course?.classes.find((k) => k.seq === data.seq);
    return klass && {
      crumb: `class ${klass.seq}`, title: klass.title, submitLabel: 'Build class',
      prompt: (requestId) => buildCourseClassPrompt(prompts, course, klass, requestId), parse: parseLessonReply,
    };
  }

  async function jobDone(type, data, result) {
    if (type === 'lesson') {
      await library.saveLesson({ ...result, workspace: data.subject || '' });
      go({ kind: 'lesson', id: result.id });
      return;
    }
    const course = latestCourses.current.get(data.courseId);
    if (!course) return;
    if (type === 'plan') {
      await library.saveCourse({
        ...course, ...result, title: result.title || course.title, workspace: course.workspace || result.workspace, status: 'diagnostic',
      });
      go({ kind: 'course', id: course.id });
      return;
    }
    await library.saveLesson({ ...result, workspace: course.workspace || '' }, { courseId: course.id, seq: data.seq });
    const latest = latestCourses.current.get(course.id);
    await library.saveCourse({ ...latest, classes: latest.classes.map((k) => (k.seq === data.seq ? { ...k, lessonId: result.id } : k)) });
    go({ kind: 'lesson', id: result.id });
  }

  function startJob(type, data, saved) {
    const clear = () => { void remove(KEYS.pending).catch(() => {}); };
    const spec = jobSpec(type, data);
    if (!spec) {
      clear();
      return;
    }
    const requestId = saved?.requestId ?? crypto.randomUUID();
    const prompt = saved?.prompt ?? spec.prompt(requestId);
    if (!saved) void set({ [KEYS.pending]: { type, data, requestId, prompt } }).catch(() => {});
    setTask({
      ...spec, requestId, prompt, resumed: Boolean(saved), parse: (raw) => spec.parse(raw, requestId),
      resolve: (result) => { clear(); void jobDone(type, data, result); }, reject: clear,
    });
    main.current?.scrollTo({ top: 0 });
  }
  const resumeJob = useRef(startJob);
  resumeJob.current = startJob;
  const resumed = useRef(false);
  useEffect(() => {
    if (library.loading !== 'ready' || resumed.current) return;
    resumed.current = true;
    get(KEYS.pending).then((saved) => {
      const pending = saved[KEYS.pending];
      if (pending?.requestId && typeof pending.prompt === 'string') resumeJob.current(pending.type, pending.data, pending);
    }, () => {});
  }, [library.loading]);

  async function createCourse(fields) {
    const course = {
      id: crypto.randomUUID(), title: fields.goal.slice(0, 120), goal: fields.goal, notes: fields.notes, level: fields.level,
      workspace: fields.subject, subjectName: '', classCount: fields.classCount, status: 'new', createdAt: Date.now(),
      concepts: [], diagnostic: [], answers: {}, classes: [],
    };
    await library.saveCourse(course).catch(() => {});
    go({ kind: 'course', id: course.id });
    planCourse(course);
  }

  function planCourse(course) {
    startJob('plan', { courseId: course.id, title: course.title, goal: course.goal, notes: course.notes, classCount: course.classCount });
  }

  const scoreClass = useCallback((record, score) => {
    const course = record.courseId && courses.get(record.courseId);
    if (!course) return;
    const updated = recordClassScore(course, record.seq, score);
    if (updated !== course) void library.saveCourse(updated);
  }, [courses, library]);

  const standalone = useMemo(() => [...lessons.values()].filter((r) => !r.courseId).sort((a, b) => b.savedAt - a.savedAt), [lessons]);
  const courseList = useMemo(() => [...courses.values()].sort((a, b) => b.createdAt - a.createdAt), [courses]);
  const due = useMemo(() => [...reviews.values()].filter((e) => e.due <= Date.now() && lessons.has(e.lessonId)).length, [reviews, lessons]);
  const commissar = useCommissar();
  useCommissarEvents({ mode: view.kind === 'new' ? 'home' : view.kind, progress: { ...progress, reviewDue: due } });

  let page;
  const record = view.kind === 'lesson' ? lessons.get(view.id) : undefined;
  const course = view.kind === 'course' ? courses.get(view.id) : undefined;
  if (view.kind === 'tools') {
    page = <ErrorBoundary name="study desks"><React.Suspense fallback={<p role="status">Loading the study desks…</p>}>
      <StudyDesks records={records} courses={courses} onOpenLesson={(id) => go({ kind: 'lesson', id })} />
    </React.Suspense></ErrorBoundary>;
  } else if (view.kind === 'progress') {
    page = <Progress progress={progress} />;
  } else if (view.kind === 'review') {
    page = <ReviewView lessons={lessons} reviews={reviews} onSaveReview={library.saveReview} />;
  } else if (view.kind === 'voices') {
    page = <VoicePacks />;
  } else if (record) {
    const parent = record.courseId && courses.get(record.courseId);
    const klass = parent?.classes.find((k) => k.seq === record.seq);
    const sibling = (seq) => {
      const id = parent?.classes.find((k) => k.seq === seq)?.lessonId;
      return id && lessons.has(id) ? () => go({ kind: 'lesson', id }) : null;
    };
    page = (
      <TopicView key={record.lesson.id} record={record} provider={provider} ask={ask}
        onSaveReview={library.saveReview}
        onSaveTopic={(lesson) => library.saveLesson(lesson, { savedAt: record.savedAt, courseId: record.courseId, seq: record.seq })}
        onRetrySave={() => library.saveLesson(record.lesson, { savedAt: record.savedAt, courseId: record.courseId, seq: record.seq })}
        onScore={(score) => scoreClass(record, score)}
        course={parent && {
          title: parent.title, seq: record.seq, total: parent.classes.length, onOpen: () => go({ kind: 'course', id: parent.id }),
          onPrev: sibling(record.seq - 1), onNext: sibling(record.seq + 1),
          adaptedBecause: klass?.instruction ? `This class was adapted: you scored ${Math.round(klass.adaptedFrom * 100)}% on the class before.` : '',
        }} />
    );
  } else if (course) {
    page = (
      <CourseView course={course} lessons={lessons} onSaveCourse={library.saveCourse} onPlan={() => planCourse(course)}
        onStart={() => library.saveCourse({ ...course, status: 'ready' })}
        onWriteClass={(klass) => startJob('class', { courseId: course.id, seq: klass.seq })} onOpenLesson={(id) => go({ kind: 'lesson', id })} />
    );
  } else {
    page = <Composer provider={provider} mode={mode} onMode={chooseMode} onLesson={(fields) => startJob('lesson', fields)} onCourse={createCourse} />;
  }

  return (
    <div className="app">
      <header className="masthead">
        <div className="brand">
          <span className="brand-monogram">&amp;</span>
          <span className="brand-mark">.edu</span>
        </div>
        <span className="studio-via">Lesson Studio · {provider}</span>
        <div className="masthead-right">
          <button type="button" className="btn btn-quiet btn-sm studio-transport" data-auto={mode !== 'manual'} disabled={Boolean(task)}
            onClick={() => setShowWarning(true)} title="Chat mode settings">
            {mode === 'debugger' ? 'Auto · debugger' : mode === 'auto' ? 'Auto settings' : 'Manual mode'}
          </button>
          {task && <span className="status status-working">Waiting for {provider}</span>}
          <CommissarChip />
          <button type="button" className="btn btn-quiet btn-sm" onClick={onShowChat}>
            <MessageSquare size={15} aria-hidden="true" />Show {provider}
          </button>
        </div>
      </header>
      <div className="workspace">
        <nav className="sidebar" aria-label="Library">
          <fieldset className="studio-nav" disabled={Boolean(task)}>
            <div className="sidebar-search stack-sm">
              <button type="button" className="btn btn-quiet studio-new" onClick={() => go({ kind: 'new' })}
                aria-current={view.kind === 'new' ? 'page' : undefined}>
                <Plus size={16} aria-hidden="true" />New lesson or course
              </button>
              <button type="button" className="btn btn-quiet studio-new" onClick={() => go({ kind: 'review' })}
                aria-current={view.kind === 'review' ? 'page' : undefined}>
                <RotateCcw size={16} aria-hidden="true" />Review{due > 0 && <span className="mode-count">{due}</span>}
              </button>
              <button type="button" className="btn btn-quiet studio-new" onClick={() => go({ kind: 'tools' })}
                aria-current={view.kind === 'tools' ? 'page' : undefined}>
                <Wrench size={16} aria-hidden="true" />Study desks
              </button>
              <button type="button" className="btn btn-quiet studio-new" onClick={() => go({ kind: 'progress' })}
                aria-current={view.kind === 'progress' ? 'page' : undefined}>
                <Trophy size={16} aria-hidden="true" />Progress
                {!progress.loading && !progress.error && <span className="mode-count">{progress.todayXp}/{progress.goal} XP</span>}
              </button>
              {(commissar.enabled || view.kind === 'voices') && (
                <button type="button" className="btn btn-quiet studio-new" onClick={() => go({ kind: 'voices' })}
                  aria-current={view.kind === 'voices' ? 'page' : undefined}>
                  <Volume2 size={16} aria-hidden="true" />Voice packs
                </button>
              )}
            </div>
            {library.loading === 'loading' && <p className="sidebar-empty" role="status">Loading…</p>}
            {library.loading === 'error' && (
              <div className="sidebar-empty stack-sm">
                <p role="status">Your library could not be loaded.</p>
                <button type="button" className="btn btn-quiet btn-sm" onClick={library.reload}>Retry</button>
              </div>
            )}
            {courseList.length > 0 && (
              <div className="sidebar-group">
                <h3>Courses</h3>
                <ul className="studio-list">
                  {courseList.map((c) => (
                    <li key={c.id}>
                      <button className="topic-link" type="button" onClick={() => go({ kind: 'course', id: c.id })}
                        aria-current={(view.kind === 'course' && view.id === c.id) || record?.courseId === c.id ? 'page' : undefined}>
                        <GraduationCap size={16} aria-hidden="true" />
                        <span>
                          {c.title}
                          <span className="topic-meta">{c.classes.length
                            ? `${c.classes.filter((k) => k.lessonId).length} of ${c.classes.length} classes`
                            : c.status === 'diagnostic' ? 'Diagnostic quiz' : 'Starting'}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <div className="sidebar-group">
              <h3>Lessons</h3>
              {standalone.length === 0 && library.loading === 'ready' && <p className="sidebar-empty">No lessons yet.</p>}
              <ul className="studio-list">
                {standalone.map(({ lesson, savedAt, state }) => (
                  <li key={lesson.id}>
                    <button className="topic-link" type="button" onClick={() => go({ kind: 'lesson', id: lesson.id })}
                      aria-current={record?.lesson.id === lesson.id ? 'page' : undefined}>
                      <BookOpen size={16} aria-hidden="true" />
                      <span>
                        {lesson.title}
                        <span className="topic-meta">{state === 'saved' ? savedDate.format(savedAt) : state === 'saving' ? 'Saving…' : 'Not saved'}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </fieldset>
        </nav>
        <main className="main" ref={main} tabIndex={-1}>
          <div className="page studio-page">
            <div className="stack" hidden={Boolean(task)}>{page}</div>
            {task && (
              <ChatRequest key={task.requestId} provider={provider} mode={mode} task={task}
                onResult={finishTask} onCancel={cancelTask} onShowChat={onShowChat} />
            )}
          </div>
        </main>
      </div>
      {showWarning && <AutoWarning provider={provider} mode={mode} onCancel={() => setShowWarning(false)} onConfirm={confirmMode} />}
      <RewardLayer />
      <CommissarConsole />
    </div>
  );
}
