import React, { useCallback, useEffect, useState } from 'react';
import { Copy, Check, Plus, Trash2, Users, LogOut, BookOpen, X, Loader2, ChevronDown, ChevronRight } from 'lucide-react';
import { api } from '../../lib/api';
import { gradeStyle } from '../../lib/gradeColor';
import LoadingPanel from '../LoadingPanel';
import { scorePercent, workspaceLabel } from './format';

/** busy/error state around one async action; run() resolves to the action's result, or undefined when it failed. */
function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const run = useCallback(async (fn) => {
    setBusy(true); setError(null);
    try { return await fn(); } catch (e) { setError(e.message); return undefined; } finally { setBusy(false); }
  }, []);
  return { busy, error, run, setError };
}

function CopyCode({ code }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(code); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* the code stays visible */ }
  };
  return (
    <span className="teach-code-chip">
      <span className="hint">Join code</span>
      <code className="teach-join">{code}</code>
      <button type="button" className="btn btn-quiet btn-sm btn-icon" onClick={copy} aria-label={copied ? 'Copied' : `Copy the join code ${code}`}>
        {copied ? <Check size={14} /> : <Copy size={14} />}
      </button>
    </span>
  );
}

function ScoreCell({ cell }) {
  const pct = scorePercent(cell?.score);
  if (pct === null) return <td className="teach-score teach-score-none" title="Not attempted">–</td>;
  const detail = `${cell.answered ?? 0} answered${cell.attempts != null ? ` · ${cell.attempts} attempt${cell.attempts === 1 ? '' : 's'}` : ''}`;
  return <td className="teach-score" style={gradeStyle(pct)} title={detail}>{pct}%</td>;
}

function Scores({ room, onMembersChanged }) {
  const [data, setData] = useState(null);
  const [confirm, setConfirm] = useState(null);  // student id about to be removed
  const { busy, error, run } = useAction();
  const load = useCallback(() => run(async () => setData(await api(`/api/classrooms/${encodeURIComponent(room.id)}/scores`))), [room.id, run]);
  useEffect(() => { load(); }, [load]);

  const remove = async (studentId) => {
    const ok = await run(() => api(`/api/classrooms/${encodeURIComponent(room.id)}/members/${encodeURIComponent(studentId)}`, { method: 'DELETE' }).then(() => true));
    setConfirm(null);
    if (ok) { load(); onMembersChanged(); }
  };

  if (!data) return error ? <p className="notice notice-bad" role="alert">{error}</p> : <LoadingPanel compact label="Loading scores…" />;
  const { students = [], lessons = [], cells = {} } = data;
  const courseTitle = (id) => room.courses.find((c) => c.id === id)?.title || '';
  return (
    <div className="stack-sm">
      {error && <p className="notice notice-bad" role="alert">{error}</p>}
      {!students.length ? <p className="hint">No students yet. Share the join code: students enter it under Teach → Classrooms.</p>
        : !lessons.length ? <p className="hint">Publish a course to this class to see quiz scores here.</p>
          : (
            <div className="teach-table-wrap">
              <table className="teach-table">
                <caption className="visually-hidden">Quiz scores in {room.name}: students by lessons</caption>
                <thead>
                  <tr>
                    <th scope="col">Student</th>
                    {lessons.map((l) => (
                      <th key={`${l.courseId}:${l.seq}`} scope="col" title={`${courseTitle(l.courseId)} · lesson ${l.seq}`}>
                        <span className="teach-th">{l.title}</span>
                      </th>
                    ))}
                    <th scope="col">Average</th>
                    <th scope="col"><span className="visually-hidden">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {students.map((s) => {
                    const row = cells[s.id] || {};
                    const done = lessons.map((l) => row[l.topicId]?.score).filter((v) => typeof v === 'number');
                    const avg = done.length ? scorePercent(done.reduce((a, b) => a + b, 0) / done.length) : null;
                    return (
                      <tr key={s.id}>
                        <th scope="row">{s.name}</th>
                        {lessons.map((l) => <ScoreCell key={`${l.courseId}:${l.seq}`} cell={row[l.topicId]} />)}
                        <td className="teach-score" style={gradeStyle(avg)}>{avg === null ? '–' : `${avg}%`}</td>
                        <td>
                          {confirm === s.id ? (
                            <span className="btn-row teach-nowrap">
                              <button type="button" className="btn btn-danger btn-sm" disabled={busy} onClick={() => remove(s.id)}>Remove</button>
                              <button type="button" className="btn btn-quiet btn-sm" onClick={() => setConfirm(null)}>Keep</button>
                            </span>
                          ) : (
                            <button type="button" className="btn btn-quiet btn-sm btn-icon" onClick={() => setConfirm(s.id)} aria-label={`Remove ${s.name} from the class`}><X size={14} /></button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
      <p className="hint">Score: share of the lesson's quiz questions answered correctly (latest answer to each question).</p>
    </div>
  );
}

function TeachingCard({ room, authored, onChanged }) {
  const [pick, setPick] = useState('');
  const [showScores, setShowScores] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { busy, error, run } = useAction();
  const path = `/api/classrooms/${encodeURIComponent(room.id)}`;
  const published = new Set(room.courses.map((c) => c.id));
  const choices = (authored || []).filter((c) => !published.has(c.id));

  const act = async (fn) => { const ok = await run(async () => { await fn(); return true; }); if (ok) onChanged(); };
  const publish = () => pick && act(() => api(`${path}/courses`, { method: 'POST', body: { courseId: pick } })).then(() => setPick(''));

  return (
    <article className="panel stack-sm teach-room" aria-labelledby={`room-${room.id}`}>
      <div className="teach-item-head">
        <h3 id={`room-${room.id}`} className="teach-h">{room.name}</h3>
        <span className="hint"><Users size={14} aria-hidden="true" /> {room.memberCount} student{room.memberCount === 1 ? '' : 's'}</span>
        <span className="teach-grow" />
        <CopyCode code={room.joinCode} />
      </div>

      <div className="stack-sm">
        <span className="label">Published courses</span>
        {room.courses.length ? (
          <ul className="teach-chips">
            {room.courses.map((c) => (
              <li key={c.id} className="chip">
                <span>{c.title}</span><span className="hint">{workspaceLabel(c.workspace)}</span>
                <button type="button" className="btn btn-quiet btn-sm btn-icon" disabled={busy} aria-label={`Unpublish ${c.title}`}
                  onClick={() => act(() => api(`${path}/courses/${encodeURIComponent(c.id)}`, { method: 'DELETE' }))}><X size={12} /></button>
              </li>
            ))}
          </ul>
        ) : <p className="hint">Nothing published yet: students in this class see the courses you publish here.</p>}
        {choices.length > 0 ? (
          <div className="btn-row">
            <label className="visually-hidden" htmlFor={`pub-${room.id}`}>Course to publish</label>
            <select id={`pub-${room.id}`} className="select teach-type" value={pick} onChange={(e) => setPick(e.target.value)}>
              <option value="">Choose a course…</option>
              {choices.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
            </select>
            <button type="button" className="btn btn-secondary btn-sm" disabled={!pick || busy} onClick={publish}><Plus size={14} aria-hidden="true" /> Publish</button>
          </div>
        ) : authored && !authored.length && <p className="hint">Write a course under Lessons first, then publish it here.</p>}
      </div>

      {error && <p className="notice notice-bad" role="alert">{error}</p>}

      <div className="btn-row">
        <button type="button" className="btn btn-quiet btn-sm" aria-expanded={showScores} onClick={() => setShowScores((v) => !v)}>
          {showScores ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />} Students and scores
        </button>
        <span className="teach-grow" />
        {!confirmDelete ? (
          <button type="button" className="btn btn-danger btn-sm" onClick={() => setConfirmDelete(true)}><Trash2 size={14} aria-hidden="true" /> Delete class</button>
        ) : (
          <>
            <span>Delete {room.name}? Students lose access to its courses; your courses stay.</span>
            <button type="button" className="btn btn-danger btn-sm" disabled={busy} onClick={() => act(() => api(path, { method: 'DELETE' }))}>Delete</button>
            <button type="button" className="btn btn-quiet btn-sm" onClick={() => setConfirmDelete(false)}>Keep it</button>
          </>
        )}
      </div>
      {showScores && <Scores room={room} onMembersChanged={onChanged} />}
    </article>
  );
}

function EnrolledCard({ room, userId, onOpenTopic, onChanged }) {
  const [confirmLeave, setConfirmLeave] = useState(false);
  const { busy, error, run } = useAction();
  const leave = async () => {
    const ok = await run(() => api(`/api/classrooms/${encodeURIComponent(room.id)}/members/${encodeURIComponent(userId)}`, { method: 'DELETE' }).then(() => true));
    if (ok) onChanged();
  };
  return (
    <article className="panel stack-sm teach-room" aria-labelledby={`enr-${room.id}`}>
      <div className="teach-item-head">
        <h3 id={`enr-${room.id}`} className="teach-h">{room.name}</h3>
        {room.teacherName && <span className="hint">Teacher: {room.teacherName}</span>}
      </div>
      {room.courses.length ? room.courses.map((c) => (
        <section key={c.id} className="stack-sm" aria-label={c.title}>
          <h4 className="teach-course-h">{c.title} <span className="hint">· {workspaceLabel(c.workspace)}</span></h4>
          {c.lessons?.length ? (
            <ol className="teach-lessons">
              {c.lessons.map((l) => {
                const pct = scorePercent(l.score);
                return (
                  <li key={l.seq} className="teach-lesson">
                    <span className="teach-n" aria-hidden="true">{l.seq}</span>
                    <button type="button" className="teach-link" onClick={() => onOpenTopic(l.topicId)}>{l.title}</button>
                    <span className="teach-grow" />
                    {pct === null ? <span className="hint">Not started</span> : <span className="teach-score" style={gradeStyle(pct)} title="Quiz score">{pct}%</span>}
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => onOpenTopic(l.topicId)} aria-label={`Open ${l.title}`}><BookOpen size={14} aria-hidden="true" /> Open</button>
                  </li>
                );
              })}
            </ol>
          ) : <p className="hint">No lessons in this course yet.</p>}
        </section>
      )) : <p className="hint">Your teacher has not published a course to this class yet.</p>}
      {error && <p className="notice notice-bad" role="alert">{error}</p>}
      <div className="btn-row">
        {!confirmLeave ? (
          <button type="button" className="btn btn-quiet btn-sm" onClick={() => setConfirmLeave(true)}><LogOut size={14} aria-hidden="true" /> Leave class</button>
        ) : (
          <>
            <span>Leave {room.name}? Your answers stay in your own record.</span>
            <button type="button" className="btn btn-danger btn-sm" disabled={busy} onClick={leave}>Leave</button>
            <button type="button" className="btn btn-quiet btn-sm" onClick={() => setConfirmLeave(false)}>Stay</button>
          </>
        )}
      </div>
    </article>
  );
}

/** Classrooms: classes the user teaches (join code, published courses, scores) and classes they joined with a code. */
export default function Classrooms({ user, onOpenTopic }) {
  const uid = encodeURIComponent(user.id);
  const [data, setData] = useState(null);
  const [loadErr, setLoadErr] = useState(null);
  const [authored, setAuthored] = useState(null);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [joined, setJoined] = useState(null);
  const create = useAction();
  const join = useAction();

  const load = useCallback(() => api(`/api/classrooms/${uid}`)
    .then((d) => { setData(d); setLoadErr(null); })
    .catch((e) => setLoadErr(e.message)), [uid]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    let live = true;
    api(`/api/teacher/${uid}/courses`).then((r) => live && setAuthored(r.courses || [])).catch(() => live && setAuthored([]));
    return () => { live = false; };
  }, [uid]);

  const submitCreate = async (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    const r = await create.run(() => api(`/api/classrooms/${uid}`, { method: 'POST', body: { name: name.trim() } }));
    if (r) { setName(''); load(); }
  };
  const submitJoin = async (e) => {
    e.preventDefault();
    const clean = code.replace(/\s+/g, '').toUpperCase();
    if (!clean) return;
    setJoined(null);
    const r = await join.run(() => api(`/api/classrooms/${uid}/join`, { method: 'POST', body: { code: clean } }));
    if (r) { setCode(''); setJoined(r.classroom?.name || 'the class'); load(); }
  };

  if (!data) return loadErr ? <p className="notice notice-bad" role="alert">Classrooms could not be loaded: {loadErr}</p> : <LoadingPanel label="Loading classrooms…" />;
  const { teaching = [], enrolled = [] } = data;

  return (
    <div className="stack">
      <section className="stack" aria-labelledby="teach-enrolled-h">
        <div className="teach-section-head">
          <h2 id="teach-enrolled-h" className="teach-h2">Classes I'm in</h2>
          <form className="btn-row" onSubmit={submitJoin}>
            <label className="visually-hidden" htmlFor="teach-join-code">Join code</label>
            <input id="teach-join-code" className="input teach-join-input" value={code} maxLength={8} autoComplete="off" spellCheck={false}
              placeholder="Join code" onChange={(e) => setCode(e.target.value.toUpperCase())} />
            <button type="submit" className="btn btn-secondary btn-sm" disabled={join.busy || !code.trim()}>
              {join.busy ? <Loader2 size={14} className="spin" aria-hidden="true" /> : <Plus size={14} aria-hidden="true" />} Join
            </button>
          </form>
        </div>
        {join.error && <p className="notice notice-bad" role="alert">{join.error}</p>}
        {joined && <p className="notice notice-ok" role="status">You joined {joined}.</p>}
        {enrolled.length ? enrolled.map((r) => <EnrolledCard key={r.id} room={r} userId={user.id} onOpenTopic={onOpenTopic} onChanged={load} />)
          : <p className="hint">Got a code from your teacher? Enter it above to see the class's lessons here.</p>}
      </section>

      <section className="stack" aria-labelledby="teach-teaching-h">
        <div className="teach-section-head">
          <h2 id="teach-teaching-h" className="teach-h2">Classes I teach</h2>
          <form className="btn-row" onSubmit={submitCreate}>
            <label className="visually-hidden" htmlFor="teach-new-class">Class name</label>
            <input id="teach-new-class" className="input teach-name-input" value={name} maxLength={120} placeholder="New class name"
              onChange={(e) => setName(e.target.value)} />
            <button type="submit" className="btn btn-primary btn-sm" disabled={create.busy || !name.trim()}>
              {create.busy ? <Loader2 size={14} className="spin" aria-hidden="true" /> : <Plus size={14} aria-hidden="true" />} Create class
            </button>
          </form>
        </div>
        {create.error && <p className="notice notice-bad" role="alert">{create.error}</p>}
        {teaching.length ? teaching.map((r) => <TeachingCard key={r.id} room={r} authored={authored} onChanged={load} />)
          : <p className="hint">Create a class, share its join code with your students, then publish courses you wrote to it.</p>}
      </section>
    </div>
  );
}
