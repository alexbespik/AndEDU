import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { Presentation, Users, Plus, ArrowUp, ArrowDown, Trash2, Pencil, Loader2, X } from 'lucide-react';
import { api } from '../../lib/api';
import LoadingPanel from '../LoadingPanel';
import Classrooms from './Classrooms';
import { LEAVE_MESSAGE, WORKSPACE_OPTIONS, move, workspaceLabel } from './format';

const LessonEditor = lazy(() => import('./LessonEditor'));

const VIEW_KEY = 'andedu.teach.view';
const readView = () => { try { return localStorage.getItem(VIEW_KEY) === 'classrooms' ? 'classrooms' : 'lessons'; } catch { return 'lessons'; } };

/** Title, workspace, subject and goal of a course: creates one, or edits one when `course` is given. */
function CourseForm({ course, busy, onSubmit, onCancel }) {
  const [title, setTitle] = useState(course?.title || '');
  const [workspace, setWorkspace] = useState(course?.workspace || 'lab');
  const [subject, setSubject] = useState(course?.subject || '');
  const [goal, setGoal] = useState(course?.goal || '');
  const idp = course ? `cf-${course.id}` : 'cf-new';
  const submit = (e) => {
    e.preventDefault();
    if (title.trim()) onSubmit({ title: title.trim(), workspace, subject: subject.trim(), goal: goal.trim() });
  };
  return (
    <form className="stack-sm teach-course-form" onSubmit={submit}>
      <div className="teach-row2">
        <div className="field">
          <label htmlFor={`${idp}-title`}>Course title</label>
          <input id={`${idp}-title`} className="input" value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={200} />
        </div>
        <div className="field">
          <label htmlFor={`${idp}-ws`}>Opens in</label>
          <select id={`${idp}-ws`} className="select" value={workspace} onChange={(e) => setWorkspace(e.target.value)}>
            {WORKSPACE_OPTIONS.map((w) => <option key={w.id} value={w.id}>{w.label}</option>)}
          </select>
        </div>
      </div>
      <div className="teach-row2">
        <div className="field">
          <label htmlFor={`${idp}-subj`}>Subject (optional)</label>
          <input id={`${idp}-subj`} className="input" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="e.g. Classical mechanics" maxLength={120} />
        </div>
        <div className="field">
          <label htmlFor={`${idp}-goal`}>Goal (optional)</label>
          <input id={`${idp}-goal`} className="input" value={goal} onChange={(e) => setGoal(e.target.value)} placeholder="What students should be able to do" maxLength={500} />
        </div>
      </div>
      <div className="btn-row">
        <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !title.trim()}>
          {busy && <Loader2 size={14} className="spin" aria-hidden="true" />} {course ? 'Save course' : 'Create course'}
        </button>
        <button type="button" className="btn btn-quiet btn-sm" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}

function CourseCard({ course, onChange, onRemoved, onEditLesson, onNewLesson }) {
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState(null);  // 'course' or a lesson seq about to be deleted
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const cid = encodeURIComponent(course.id);
  const lessons = [...(course.lessons || [])].sort((a, b) => a.seq - b.seq);

  const run = async (fn) => {
    setBusy(true); setError(null);
    try { await fn(); } catch (e) { setError(e.message); } finally { setBusy(false); setConfirm(null); }
  };
  const save = (fields) => run(async () => {
    const r = await api(`/api/teacher/courses/${cid}`, { method: 'PATCH', body: fields });
    onChange(r.course); setEditing(false);
  });
  const reorder = (i, d) => run(async () => {
    const topicIds = move(lessons, i, d).map((l) => l.topicId);
    const r = await api(`/api/teacher/courses/${cid}/lessons/order`, { method: 'POST', body: { topicIds } });
    onChange(r.course);
  });
  const removeLesson = (seq) => run(async () => {
    await api(`/api/teacher/courses/${cid}/lessons/${seq}`, { method: 'DELETE' });
    onChange(null);  // later lessons were renumbered: reload the list
  });
  const removeCourse = () => run(async () => {
    await api(`/api/courses/${cid}`, { method: 'DELETE' });
    onRemoved();
  });

  return (
    <article className="panel stack-sm teach-room" aria-labelledby={`course-${course.id}`}>
      {editing ? (
        <CourseForm course={course} busy={busy} onSubmit={save} onCancel={() => setEditing(false)} />
      ) : (
        <div className="teach-item-head">
          <div className="stack-sm teach-grow">
            <h3 id={`course-${course.id}`} className="teach-h">{course.title}</h3>
            <p className="hint">
              Opens in {workspaceLabel(course.workspace)}{course.subject ? ` · ${course.subject}` : ''} · {lessons.length} lesson{lessons.length === 1 ? '' : 's'}
            </p>
            {course.goal && <p className="teach-goal">{course.goal}</p>}
          </div>
          <button type="button" className="btn btn-quiet btn-sm" onClick={() => setEditing(true)}><Pencil size={14} aria-hidden="true" /> Edit details</button>
        </div>
      )}
      {course.classrooms?.length > 0 && (
        <p className="hint"><Users size={14} aria-hidden="true" /> Published to {course.classrooms.map((c) => c.name).join(', ')}</p>
      )}

      {lessons.length ? (
        <ol className="teach-lessons">
          {lessons.map((l, i) => (
            <li key={l.topicId || l.seq} className="teach-lesson">
              <span className="teach-n" aria-hidden="true">{l.seq}</span>
              <button type="button" className="teach-link" onClick={() => onEditLesson(course, l)}>{l.title || l.topicId}</button>
              <span className="teach-grow" />
              {confirm === l.seq ? (
                <span className="btn-row">
                  <span>Delete this lesson?</span>
                  <button type="button" className="btn btn-danger btn-sm" disabled={busy} onClick={() => removeLesson(l.seq)}>Delete</button>
                  <button type="button" className="btn btn-quiet btn-sm" onClick={() => setConfirm(null)}>Keep it</button>
                </span>
              ) : (
                <span className="btn-row">
                  <button type="button" className="btn btn-quiet btn-sm btn-icon" disabled={busy || i === 0} onClick={() => reorder(i, -1)} aria-label={`Move ${l.title} up`}><ArrowUp size={14} /></button>
                  <button type="button" className="btn btn-quiet btn-sm btn-icon" disabled={busy || i === lessons.length - 1} onClick={() => reorder(i, 1)} aria-label={`Move ${l.title} down`}><ArrowDown size={14} /></button>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => onEditLesson(course, l)}><Pencil size={14} aria-hidden="true" /> Edit</button>
                  <button type="button" className="btn btn-quiet btn-sm btn-icon" onClick={() => setConfirm(l.seq)} aria-label={`Delete ${l.title}`}><Trash2 size={14} /></button>
                </span>
              )}
            </li>
          ))}
        </ol>
      ) : <p className="hint">No lessons yet.</p>}

      {error && <p className="notice notice-bad" role="alert">{error}</p>}
      <div className="btn-row">
        <button type="button" className="btn btn-primary btn-sm" onClick={() => onNewLesson(course)}><Plus size={14} aria-hidden="true" /> New lesson</button>
        <span className="teach-grow" />
        {confirm === 'course' ? (
          <>
            <span>Delete this course and its {lessons.length} lesson{lessons.length === 1 ? '' : 's'}? Classes it is published to lose it too.</span>
            <button type="button" className="btn btn-danger btn-sm" disabled={busy} onClick={removeCourse}>Delete</button>
            <button type="button" className="btn btn-quiet btn-sm" onClick={() => setConfirm(null)}>Keep it</button>
          </>
        ) : (
          <button type="button" className="btn btn-danger btn-sm" onClick={() => setConfirm('course')}><Trash2 size={14} aria-hidden="true" /> Delete course</button>
        )}
      </div>
    </article>
  );
}

function LessonsView({ user, onEditLesson, onNewLesson, reloadKey }) {
  const uid = encodeURIComponent(user.id);
  const [courses, setCourses] = useState(null);
  const [error, setError] = useState(null);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState(null);

  const load = useCallback(() => api(`/api/teacher/${uid}/courses`)
    .then((r) => { setCourses(r.courses || []); setError(null); })
    .catch((e) => setError(e.message)), [uid]);
  useEffect(() => { load(); }, [load, reloadKey]);

  const create = async (fields) => {
    setBusy(true); setFormError(null);
    try {
      const r = await api(`/api/teacher/${uid}/courses`, { method: 'POST', body: fields });
      setCourses((cs) => [r.course, ...(cs || [])]);
      setCreating(false);
    } catch (e) {
      setFormError(e.message);
    } finally {
      setBusy(false);
    }
  };
  // a card's change: the updated course, or null when the list must be reloaded
  const changed = (course) => {
    if (course) setCourses((cs) => cs.map((c) => (c.id === course.id ? course : c)));
    else load();
  };

  if (!courses) return error ? <p className="notice notice-bad" role="alert">Your courses could not be loaded: {error}</p> : <LoadingPanel label="Loading your courses…" />;
  return (
    <div className="stack">
      {creating ? (
        <section className="panel stack-sm" aria-labelledby="teach-new-course-h">
          <div className="teach-item-head">
            <h2 id="teach-new-course-h" className="teach-h">New course</h2>
            <span className="teach-grow" />
            <button type="button" className="btn btn-quiet btn-sm btn-icon" onClick={() => setCreating(false)} aria-label="Close"><X size={14} /></button>
          </div>
          <CourseForm busy={busy} onSubmit={create} onCancel={() => setCreating(false)} />
          {formError && <p className="notice notice-bad" role="alert">{formError}</p>}
        </section>
      ) : (
        <div><button type="button" className="btn btn-primary" onClick={() => setCreating(true)}><Plus size={16} aria-hidden="true" /> New course</button></div>
      )}
      {error && <p className="notice notice-bad" role="alert">{error}</p>}
      {courses.length === 0 && !creating && (
        <p className="hint">You have not written a course yet. Create one, add lessons by hand or draft them with AI, then publish it to a class under Classrooms.</p>
      )}
      {courses.map((c) => (
        <CourseCard key={c.id} course={c} onChange={changed} onRemoved={() => setCourses((cs) => cs.filter((x) => x.id !== c.id))}
          onEditLesson={onEditLesson} onNewLesson={onNewLesson} />
      ))}
    </div>
  );
}

/**
 * Teacher mode: write lessons into your own courses (by hand or drafted with AI) and share them with a class.
 * onDirtyChange reports unsaved editor changes, so App can ask before switching workspaces.
 */
export default function TeacherStudio({ user, onOpenTopic, onDirtyChange }) {
  const [view, setView] = useState(readView);
  const [editing, setEditing] = useState(null);  // {course, seq, topicId} while the lesson editor is open
  const [dirty, setDirty] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);

  const pickView = (v) => {
    if (editing && dirty && !window.confirm(LEAVE_MESSAGE)) return;
    setEditing(null);
    setView(v);
    try { localStorage.setItem(VIEW_KEY, v); } catch { /* this tab only */ }
  };
  const closeEditor = () => { setEditing(null); setReloadKey((k) => k + 1); };

  return (
    <div className="page page-wide stack teach">
      <header className="page-head">
        <div>
          <h1><Presentation size={28} aria-hidden="true" className="teach-head-icon" /> Teach</h1>
          <p>Write lessons into your own courses, by hand or drafted with AI, and share them with a class through a join code.</p>
        </div>
        <div className="kt-tabs" role="radiogroup" aria-label="Teacher view">
          <button type="button" role="radio" aria-checked={view === 'lessons'} className="kt-seg" onClick={() => pickView('lessons')}>Lessons</button>
          <button type="button" role="radio" aria-checked={view === 'classrooms'} className="kt-seg" onClick={() => pickView('classrooms')}>Classrooms</button>
        </div>
      </header>
      {view === 'classrooms' ? (
        <Classrooms user={user} onOpenTopic={onOpenTopic} />
      ) : editing ? (
        <Suspense fallback={<LoadingPanel label="Loading the editor…" />}>
          <LessonEditor key={`${editing.course.id}:${editing.topicId || 'new'}`} course={editing.course} seq={editing.seq} topicId={editing.topicId}
            onBack={closeEditor} onSaved={() => setReloadKey((k) => k + 1)} onDirtyChange={setDirty} />
        </Suspense>
      ) : (
        <LessonsView user={user} reloadKey={reloadKey}
          onEditLesson={(course, l) => setEditing({ course, seq: l.seq, topicId: l.topicId })}
          onNewLesson={(course) => setEditing({ course, seq: null, topicId: null })} />
      )}
    </div>
  );
}
