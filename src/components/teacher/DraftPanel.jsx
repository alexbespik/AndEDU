import React, { useState } from 'react';
import { WandSparkles, Loader2, X } from 'lucide-react';
import { api } from '../../lib/api';
import { LEVELS } from './format';

const PARTS = [
  { id: 'quiz', label: 'Quiz' },
  { id: 'practice', label: 'Practice' },
  { id: 'flashcards', label: 'Flashcards' },
  { id: 'simulation', label: 'Simulation' },
];

/** "Draft with AI": one model call writes a whole lesson from the teacher's outline; the result only fills the editor. */
export default function DraftPanel({ workspace, initialTitle, initialLevel, onDraft, onClose }) {
  const [title, setTitle] = useState(initialTitle || '');
  const [outline, setOutline] = useState('');
  const [level, setLevel] = useState(LEVELS.includes(initialLevel) ? initialLevel : 'Undergraduate');
  const [parts, setParts] = useState(() => new Set(['quiz', 'practice', 'flashcards', ...(workspace === 'lab' ? ['simulation'] : [])]));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const toggle = (id) => setParts((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const submit = async (e) => {
    e.preventDefault();
    if (!title.trim() || !outline.trim() || busy) return;
    setBusy(true); setError(null);
    try {
      const r = await api('/api/teacher/draft', {
        method: 'POST',
        body: { title: title.trim(), outline: outline.trim(), workspace, level, parts: PARTS.map((p) => p.id).filter((id) => parts.has(id)) },
      });
      onDraft(r.topic, r.warnings || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="panel stack-sm teach-draft" onSubmit={submit} aria-labelledby="teach-draft-h">
      <div className="teach-item-head">
        <h2 id="teach-draft-h" className="teach-h"><WandSparkles size={18} aria-hidden="true" /> Draft with AI</h2>
        <span className="teach-grow" />
        <button type="button" className="btn btn-quiet btn-sm btn-icon" onClick={onClose} aria-label="Close the AI draft panel"><X size={14} /></button>
      </div>
      <p className="hint">One model call writes a full lesson from your outline (it counts toward today's model budget). The draft fills the editor; nothing is saved until you press Save.</p>
      <div className="teach-row2">
        <div className="field">
          <label htmlFor="td-title">Lesson title</label>
          <input id="td-title" className="input" value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={200} />
        </div>
        <div className="field">
          <label htmlFor="td-level">Level</label>
          <select id="td-level" className="select" value={level} onChange={(e) => setLevel(e.target.value)}>
            {LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}
          </select>
        </div>
      </div>
      <div className="field">
        <label htmlFor="td-outline">Outline</label>
        <textarea id="td-outline" className="textarea" value={outline} onChange={(e) => setOutline(e.target.value)} required
          placeholder={'What the lesson must cover, in order. For example:\n- definition and intuition\n- worked example with numbers\n- common mistakes'} />
      </div>
      <fieldset className="btn-row">
        <legend className="label">Include</legend>
        {PARTS.map((p) => (
          <label key={p.id} className="check-row"><input type="checkbox" checked={parts.has(p.id)} onChange={() => toggle(p.id)} /> {p.label}</label>
        ))}
      </fieldset>
      {error && <p className="notice notice-bad" role="alert">{error}</p>}
      <div className="btn-row">
        <button type="submit" className="btn btn-primary" disabled={busy || !title.trim() || !outline.trim()}>
          {busy ? <><Loader2 size={16} className="spin" aria-hidden="true" /> Writing the draft…</> : <><WandSparkles size={16} aria-hidden="true" /> Write the draft</>}
        </button>
      </div>
    </form>
  );
}
