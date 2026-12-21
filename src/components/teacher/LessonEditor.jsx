import React, { Suspense, lazy, useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { ChevronLeft, Save, Eye, Pencil, WandSparkles, ArrowUp, ArrowDown, Trash2, Plus, Loader2, Check } from 'lucide-react';
import { api } from '../../lib/api';
import Md, { MdInline } from '../Md';
import LoadingPanel from '../LoadingPanel';
import PracticeEditor from './PracticeEditor';
import DraftPanel from './DraftPanel';
import { LEAVE_MESSAGE, LEVELS, move, nextId, workspaceLabel } from './format';
import { blankQuestion, blankTopic, buildTopic, draftSig, parseSim, splitTopic } from './lessonDraft';

const StudentPreview = lazy(() => import('./StudentPreview'));

const SECTIONS = [
  { id: 'basics', label: 'Basics' },
  { id: 'text', label: 'Lesson text' },
  { id: 'formulas', label: 'Formulas', list: 'cheatSheet' },
  { id: 'quiz', label: 'Quiz', list: 'quiz' },
  { id: 'practice', label: 'Practice', list: 'practice' },
  { id: 'cards', label: 'Flashcards', list: 'flashcards' },
  { id: 'simulation', label: 'Simulation' },
];

function RowTools({ i, n, onMove, onRemove, what }) {
  return (
    <span className="btn-row">
      <button type="button" className="btn btn-quiet btn-sm btn-icon" disabled={i === 0} onClick={() => onMove(i, -1)} aria-label={`Move ${what} ${i + 1} up`}><ArrowUp size={14} /></button>
      <button type="button" className="btn btn-quiet btn-sm btn-icon" disabled={i === n - 1} onClick={() => onMove(i, 1)} aria-label={`Move ${what} ${i + 1} down`}><ArrowDown size={14} /></button>
      <button type="button" className="btn btn-danger btn-sm btn-icon" onClick={() => onRemove(i)} aria-label={`Remove ${what} ${i + 1}`}><Trash2 size={14} /></button>
    </span>
  );
}

function Basics({ draft, set }) {
  return (
    <div className="stack-sm">
      <div className="field">
        <label htmlFor="le-title">Title</label>
        <input id="le-title" className="input" value={draft.title} onChange={(e) => set({ title: e.target.value })} maxLength={200} />
      </div>
      <div className="teach-row2">
        <div className="field">
          <label htmlFor="le-cat">Category</label>
          <input id="le-cat" className="input" value={draft.category} onChange={(e) => set({ category: e.target.value })} placeholder="e.g. Classical Mechanics" />
        </div>
        <div className="field">
          <label htmlFor="le-diff">Difficulty</label>
          <input id="le-diff" className="input" list="le-levels" value={draft.difficulty} onChange={(e) => set({ difficulty: e.target.value })} />
          <datalist id="le-levels">{LEVELS.map((l) => <option key={l} value={l} />)}</datalist>
        </div>
      </div>
      <div className="field">
        <label htmlFor="le-sum">Summary (one or two sentences under the title)</label>
        <textarea id="le-sum" className="textarea teach-short" value={draft.summary} onChange={(e) => set({ summary: e.target.value })} />
      </div>
      {draft.id && <p className="hint">Lesson id: <code>{draft.id}</code></p>}
    </div>
  );
}

function LessonText({ value, onChange }) {
  const shown = useDeferredValue(value);
  return (
    <div className="teach-split">
      <div className="field">
        <label htmlFor="le-md">Markdown (LaTeX in $…$ and $$…$$)</label>
        <textarea id="le-md" className="textarea teach-code teach-md" value={value} onChange={(e) => onChange(e.target.value)} spellCheck />
      </div>
      <div className="teach-md-preview" aria-label="Live preview">
        <span className="label">Preview</span>
        {shown.trim() ? <Md className="prose">{shown}</Md> : <p className="hint">The lesson text appears here as you write.</p>}
      </div>
    </div>
  );
}

function Formulas({ rows, onChange }) {
  const set = (i, patch) => onChange(rows.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  return (
    <div className="stack-sm">
      {rows.length === 0 && <p className="hint">Key formulas appear in a grid above the lesson text, with a copy button.</p>}
      {rows.map((r, i) => (
        <div key={i} className="teach-item teach-formula">
          <div className="field">
            <label htmlFor={`le-fl-${i}`}>Label</label>
            <input id={`le-fl-${i}`} className="input" value={r.label || ''} onChange={(e) => set(i, { label: e.target.value })} />
          </div>
          <div className="field">
            <label htmlFor={`le-ff-${i}`}>Formula (LaTeX, no $)</label>
            <input id={`le-ff-${i}`} className="input teach-code" value={r.formula || ''} onChange={(e) => set(i, { formula: e.target.value })} spellCheck={false} />
          </div>
          <div className="teach-formula-tex" aria-label="Formula preview">{r.formula ? <MdInline>{`$${r.formula}$`}</MdInline> : null}</div>
          <RowTools i={i} n={rows.length} what="formula" onMove={(k, d) => onChange(move(rows, k, d))} onRemove={(k) => onChange(rows.filter((_, j) => j !== k))} />
        </div>
      ))}
      <div><button type="button" className="btn btn-secondary btn-sm" onClick={() => onChange([...rows, { label: '', formula: '' }])}><Plus size={14} aria-hidden="true" /> Add formula</button></div>
    </div>
  );
}

function QuizEditor({ quiz, onChange }) {
  // a reviewer's verdict (check) no longer applies once the question, options or answer key change
  const set = (i, patch) => onChange(quiz.map((q, k) => {
    if (k !== i) return q;
    const { check: _check, ...rest } = q;
    return 'hint' in patch || 'explanation' in patch ? { ...q, ...patch } : { ...rest, ...patch };
  }));
  return (
    <div className="stack">
      {quiz.length === 0 && <p className="hint">Quiz answers are graded and recorded; in a classroom they make up the scores you see.</p>}
      {quiz.map((q, i) => {
        const key = `le-q-${q.id || i}`;
        const options = Array.isArray(q.options) ? q.options : [];
        return (
          <section key={q.id || i} className="teach-item stack-sm" aria-label={`Question ${i + 1}`}>
            <div className="teach-item-head">
              <strong>Question {i + 1}</strong>
              <span className="teach-grow" />
              <RowTools i={i} n={quiz.length} what="question" onMove={(k, d) => onChange(move(quiz, k, d))} onRemove={(k) => onChange(quiz.filter((_, j) => j !== k))} />
            </div>
            <div className="field">
              <label htmlFor={`${key}-q`}>Question</label>
              <textarea id={`${key}-q`} className="textarea teach-short" value={q.question || ''} onChange={(e) => set(i, { question: e.target.value })} />
            </div>
            <fieldset className="teach-list">
              <legend className="label">Options (mark the correct one)</legend>
              {options.map((o, k) => (
                <div key={k} className="teach-list-row">
                  <input type="radio" name={`${key}-correct`} checked={Number(q.correctAnswer) === k} onChange={() => set(i, { correctAnswer: k })}
                    aria-label={`Option ${k + 1} is correct`} />
                  <input className="input" value={o} aria-label={`Option ${k + 1}`} onChange={(e) => set(i, { options: options.map((x, j) => (j === k ? e.target.value : x)) })} />
                  <button type="button" className="btn btn-quiet btn-sm btn-icon" disabled={options.length <= 2} aria-label={`Remove option ${k + 1}`}
                    onClick={() => {
                      const c = Number(q.correctAnswer);
                      set(i, { options: options.filter((_, j) => j !== k), correctAnswer: c === k ? 0 : c > k ? c - 1 : c });
                    }}><Trash2 size={14} /></button>
                </div>
              ))}
              {options.length < 6 && (
                <div><button type="button" className="btn btn-quiet btn-sm" onClick={() => set(i, { options: [...options, ''] })}><Plus size={14} aria-hidden="true" /> Add option</button></div>
              )}
            </fieldset>
            <div className="field">
              <label htmlFor={`${key}-h`}>Hint (optional)</label>
              <input id={`${key}-h`} className="input" value={q.hint || ''} onChange={(e) => set(i, { hint: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor={`${key}-e`}>Explanation (shown after an answer)</label>
              <textarea id={`${key}-e`} className="textarea teach-short" value={q.explanation || ''} onChange={(e) => set(i, { explanation: e.target.value })} />
            </div>
          </section>
        );
      })}
      <div><button type="button" className="btn btn-secondary btn-sm" onClick={() => onChange([...quiz, blankQuestion(nextId(quiz, 'q'))])}><Plus size={14} aria-hidden="true" /> Add question</button></div>
    </div>
  );
}

function Flashcards({ cards, onChange }) {
  const set = (i, patch) => onChange(cards.map((c, k) => (k === i ? { ...c, ...patch } : c)));
  return (
    <div className="stack-sm">
      {cards.length === 0 && <p className="hint">Flashcards give students a quick self-check deck (and feed spaced review).</p>}
      {cards.map((c, i) => (
        <div key={i} className="teach-item teach-flash">
          <div className="field">
            <label htmlFor={`le-cf-${i}`}>Front</label>
            <textarea id={`le-cf-${i}`} className="textarea teach-short" value={c.front || ''} onChange={(e) => set(i, { front: e.target.value })} />
          </div>
          <div className="field">
            <label htmlFor={`le-cb-${i}`}>Back</label>
            <textarea id={`le-cb-${i}`} className="textarea teach-short" value={c.back || ''} onChange={(e) => set(i, { back: e.target.value })} />
          </div>
          <RowTools i={i} n={cards.length} what="card" onMove={(k, d) => onChange(move(cards, k, d))} onRemove={(k) => onChange(cards.filter((_, j) => j !== k))} />
        </div>
      ))}
      <div><button type="button" className="btn btn-secondary btn-sm" onClick={() => onChange([...cards, { front: '', back: '' }])}><Plus size={14} aria-hidden="true" /> Add card</button></div>
    </div>
  );
}

function Simulation({ text, onChange, builtin }) {
  const [check, setCheck] = useState(null);  // {valid, errors, spec} from the server, or {errors} for bad JSON
  const [busy, setBusy] = useState(false);
  const validate = async () => {
    const parsed = parseSim(text);
    if (parsed.error) { setCheck({ valid: false, errors: [parsed.error] }); return; }
    if (!parsed.spec) { setCheck({ valid: false, errors: ['There is no simulation to check: paste a SimSpec JSON object first.'] }); return; }
    setBusy(true);
    try {
      setCheck(await api('/api/simulations/validate', { method: 'POST', body: parsed.spec }));
    } catch (e) {
      setCheck({ valid: false, errors: [e.message] });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="stack-sm">
      {builtin && <p className="notice notice-info">This lesson also uses the built-in simulation <code>{builtin}</code>; a SimSpec below replaces it.</p>}
      <div className="field">
        <label htmlFor="le-sim">Simulation (SimSpec JSON; leave empty for none)</label>
        <textarea id="le-sim" className="textarea teach-code teach-md" spellCheck={false} value={text}
          onChange={(e) => { onChange(e.target.value); setCheck(null); }} placeholder='{"version": 1, ...}' />
      </div>
      <p className="hint">The format is described at <code>GET /api/simulations/guide</code>. Invalid simulations are dropped on save with a warning.</p>
      <div className="btn-row">
        <button type="button" className="btn btn-secondary btn-sm" onClick={validate} disabled={busy}>
          {busy ? <Loader2 size={14} className="spin" aria-hidden="true" /> : <Check size={14} aria-hidden="true" />} Validate
        </button>
        {check?.valid && check.spec && JSON.stringify(check.spec, null, 2) !== text && (
          <button type="button" className="btn btn-quiet btn-sm" onClick={() => { onChange(JSON.stringify(check.spec, null, 2)); setCheck({ ...check }); }}>Use the cleaned spec</button>
        )}
      </div>
      {check && (check.valid
        ? <p className="notice notice-ok" role="status">The simulation is valid.</p>
        : (
          <div className="notice notice-bad" role="alert">
            <p>The simulation has problems:</p>
            <ul className="teach-errors">{(check.errors || []).map((e, i) => <li key={i}>{e}</li>)}</ul>
          </div>
        ))}
    </div>
  );
}

/**
 * Writes one lesson of an authored course: loads it with GET /api/topics/{id} (or starts blank), edits every part of
 * the topic, and saves it with POST /api/teacher/courses/{id}/lessons (with seq once the lesson has one).
 */
export default function LessonEditor({ course, seq: startSeq, topicId, onBack, onSaved, onDirtyChange }) {
  const [ed, setEd] = useState(() => (topicId ? null : splitTopic(blankTopic(course))));
  const [baseline, setBaseline] = useState(() => (ed ? draftSig(ed.draft, ed.simText) : ''));
  const [loadErr, setLoadErr] = useState(null);
  const [seq, setSeq] = useState(startSeq ?? null);
  const [section, setSection] = useState('basics');
  const [preview, setPreview] = useState(false);
  const [showDraft, setShowDraft] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveErr, setSaveErr] = useState(null);
  const [problems, setProblems] = useState([]);
  const [warnings, setWarnings] = useState([]);
  const [aiNotice, setAiNotice] = useState(null);  // {warnings} after an AI draft loaded
  const [saved, setSaved] = useState(false);

  const adopt = useCallback((topic) => {
    const s = splitTopic(topic);
    setEd(s);
    setBaseline(draftSig(s.draft, s.simText));
  }, []);

  useEffect(() => {
    if (!topicId) return undefined;
    let live = true;
    api(`/api/topics/${encodeURIComponent(topicId)}`).then((t) => live && adopt(t)).catch((e) => live && setLoadErr(e.message));
    return () => { live = false; };
  }, [topicId, adopt]);

  const dirty = useMemo(() => Boolean(ed) && draftSig(ed.draft, ed.simText) !== baseline, [ed, baseline]);
  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);
  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
  useEffect(() => { if (dirty) setSaved(false); }, [dirty]);

  const fallbackCategory = course.subject || workspaceLabel(course.workspace);
  const built = useMemo(() => (preview && ed ? buildTopic(ed.draft, ed.simText, fallbackCategory).topic : null), [preview, ed, fallbackCategory]);

  if (loadErr) {
    return (
      <div className="page stack">
        <p className="notice notice-bad" role="alert">This lesson could not be loaded: {loadErr}</p>
        <div><button type="button" className="btn btn-quiet" onClick={onBack}><ChevronLeft size={16} aria-hidden="true" /> Back to lessons</button></div>
      </div>
    );
  }
  if (!ed) return <LoadingPanel page label="Loading the lesson…" />;

  const { draft } = ed;
  const set = (patch) => setEd((e) => ({ ...e, draft: { ...e.draft, ...patch } }));
  const setList = (name) => (list) => set({ [name]: list });

  const back = () => { if (!dirty || window.confirm(LEAVE_MESSAGE)) onBack(); };

  const save = async () => {
    const { topic, errors } = buildTopic(ed.draft, ed.simText, fallbackCategory);
    setProblems(errors);
    if (errors.length) { setPreview(false); return; }
    setSaving(true); setSaveErr(null);
    try {
      const r = await api(`/api/teacher/courses/${encodeURIComponent(course.id)}/lessons`, {
        method: 'POST', body: { topic, ...(seq != null ? { seq } : {}) },
      });
      adopt(r.topic || { ...topic, id: r.topicId });
      setSeq(r.seq);
      setWarnings(r.warnings || []);
      setAiNotice(null);
      setSaved(true);
      onSaved?.(r);
    } catch (e) {
      setSaveErr(e.message);
    } finally {
      setSaving(false);
    }
  };

  const loadDraft = (topic, draftWarnings) => {
    if (dirty && !window.confirm('Replace what is in the editor with the AI draft? Your unsaved changes will be lost.')) return;
    const { id: _aiId, source: _src, ...rest } = topic || {};
    const s = splitTopic({ ...rest, ...(draft.id ? { id: draft.id } : {}) });  // an existing lesson keeps its id
    setEd(s);
    setAiNotice({ warnings: draftWarnings });
    setWarnings([]); setProblems([]); setShowDraft(false); setSection('basics'); setPreview(false);
  };

  const count = (s) => (s.list ? draft[s.list].length : 0);

  return (
    <div className="page page-wide stack teach-editor">
      <header className="teach-editor-head">
        <div className="stack-sm">
          <nav className="crumbs" aria-label="Breadcrumb">
            <button type="button" onClick={back}>Lessons</button><span aria-hidden="true">/</span>
            <span>{course.title}</span><span aria-hidden="true">/</span>
            <span>{seq != null ? `Lesson ${seq}` : 'New lesson'}</span>
          </nav>
          <h1 className="teach-title">{draft.title.trim() || (seq != null ? 'Untitled lesson' : 'New lesson')}</h1>
        </div>
        <div className="btn-row">
          <span className="hint" role="status">{dirty ? 'Unsaved changes' : saved ? 'Saved' : ''}</span>
          <button type="button" className="btn btn-quiet btn-sm" onClick={back}><ChevronLeft size={14} aria-hidden="true" /> Back</button>
          <button type="button" className="btn btn-quiet btn-sm" aria-expanded={showDraft} onClick={() => setShowDraft((v) => !v)}>
            <WandSparkles size={14} aria-hidden="true" /> Draft with AI
          </button>
          <button type="button" className="btn btn-secondary btn-sm" aria-pressed={preview} onClick={() => setPreview((v) => !v)}>
            {preview ? <><Pencil size={14} aria-hidden="true" /> Back to editing</> : <><Eye size={14} aria-hidden="true" /> Preview as student</>}
          </button>
          <button type="button" className="btn btn-primary btn-sm" onClick={save} disabled={saving}>
            {saving ? <Loader2 size={14} className="spin" aria-hidden="true" /> : <Save size={14} aria-hidden="true" />} Save
          </button>
        </div>
      </header>

      {showDraft && (
        <DraftPanel workspace={course.workspace} initialTitle={draft.title} initialLevel={draft.difficulty}
          onDraft={loadDraft} onClose={() => setShowDraft(false)} />
      )}
      {aiNotice && (
        <div className="notice notice-info" role="status">
          <p><strong>AI draft loaded, not saved.</strong> Review it before saving: check every quiz answer key, numeric answer, hint and fact. Press Save when it is right.</p>
          {aiNotice.warnings.length > 0 && <ul className="teach-errors">{aiNotice.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>}
        </div>
      )}
      {problems.length > 0 && (
        <div className="notice notice-bad" role="alert">
          <p>Fix these before saving:</p>
          <ul className="teach-errors">{problems.map((p, i) => <li key={i}>{p}</li>)}</ul>
        </div>
      )}
      {saveErr && <p className="notice notice-bad" role="alert">{saveErr}</p>}
      {warnings.length > 0 && (
        <div className="notice notice-info" role="status">
          <p>Saved with warnings (the server dropped or changed these parts):</p>
          <ul className="teach-errors">{warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
        </div>
      )}

      {preview && built ? (
        <Suspense fallback={<LoadingPanel compact label="Loading the preview…" />}>
          <StudentPreview topic={built} />
        </Suspense>
      ) : (
        <>
          <div className="tabs" role="tablist" aria-label="Lesson parts">
            {SECTIONS.map((s) => (
              <button key={s.id} type="button" role="tab" id={`le-tab-${s.id}`} aria-selected={section === s.id} aria-controls="le-panel"
                className="tab" onClick={() => setSection(s.id)}>
                {s.label}{count(s) > 0 && <span className="count">{count(s)}</span>}
              </button>
            ))}
          </div>
          <div role="tabpanel" id="le-panel" aria-labelledby={`le-tab-${section}`}>
            {section === 'basics' && <Basics draft={draft} set={set} />}
            {section === 'text' && <LessonText value={draft.markdownContent} onChange={(markdownContent) => set({ markdownContent })} />}
            {section === 'formulas' && <Formulas rows={draft.cheatSheet} onChange={setList('cheatSheet')} />}
            {section === 'quiz' && <QuizEditor quiz={draft.quiz} onChange={setList('quiz')} />}
            {section === 'practice' && <PracticeEditor items={draft.practice} onChange={setList('practice')} />}
            {section === 'cards' && <Flashcards cards={draft.flashcards} onChange={setList('flashcards')} />}
            {section === 'simulation' && <Simulation text={ed.simText} builtin={draft.simulationType} onChange={(simText) => setEd((e) => ({ ...e, simText }))} />}
          </div>
        </>
      )}
    </div>
  );
}
