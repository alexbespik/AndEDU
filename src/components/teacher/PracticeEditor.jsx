import React, { useEffect, useState } from 'react';
import { ArrowUp, ArrowDown, Trash2, Plus } from 'lucide-react';
import { api } from '../../lib/api';
import { EXTRA_LABEL } from '../../practice/registry';
import { move, nextId } from './format';
import { STRUCTURED_PRACTICE, jsonFieldsOf, practiceTemplate } from './lessonDraft';

const LABEL = {
  true_false: 'True or false', fill_blank: 'Fill in the blank', numeric: 'Calculate (number)', order_steps: 'Put steps in order',
  code: 'Write the code', match_pairs: 'Match the pairs', draw: 'Draw it', ...EXTRA_LABEL,
};
const labelOf = (t) => LABEL[t] || t;

// GET /api/practice/guide once per page load: {type: field docs}
let guidePromise = null;
function usePracticeGuide() {
  const [guide, setGuide] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    let live = true;
    if (!guidePromise) guidePromise = api('/api/practice/guide').catch((e) => { guidePromise = null; throw e; });
    guidePromise.then((g) => live && setGuide(g || {})).catch((e) => live && setError(e.message));
    return () => { live = false; };
  }, []);
  return { guide, error };
}

function ListField({ label, values, onChange, min, max, placeholder, ordered }) {
  const set = (i, v) => onChange(values.map((x, k) => (k === i ? v : x)));
  return (
    <fieldset className="teach-list">
      <legend className="label">{label}</legend>
      {values.map((v, i) => (
        <div key={i} className="teach-list-row">
          <span className="teach-n" aria-hidden="true">{i + 1}</span>
          <input className="input" value={v} placeholder={placeholder} aria-label={`${label} ${i + 1}`} onChange={(e) => set(i, e.target.value)} />
          {ordered && (
            <>
              <button type="button" className="btn btn-quiet btn-sm btn-icon" disabled={i === 0} onClick={() => onChange(move(values, i, -1))} aria-label={`Move ${i + 1} up`}><ArrowUp size={14} /></button>
              <button type="button" className="btn btn-quiet btn-sm btn-icon" disabled={i === values.length - 1} onClick={() => onChange(move(values, i, 1))} aria-label={`Move ${i + 1} down`}><ArrowDown size={14} /></button>
            </>
          )}
          <button type="button" className="btn btn-quiet btn-sm btn-icon" disabled={values.length <= min} onClick={() => onChange(values.filter((_, k) => k !== i))} aria-label={`Remove ${label.toLowerCase()} ${i + 1}`}><Trash2 size={14} /></button>
        </div>
      ))}
      <div><button type="button" className="btn btn-quiet btn-sm" disabled={values.length >= max} onClick={() => onChange([...values, ''])}><Plus size={14} aria-hidden="true" /> Add</button></div>
    </fieldset>
  );
}

function TypeFields({ item, update, guide }) {
  const id = `pr-${item.id}`;
  if (item.type === 'true_false') {
    return (
      <fieldset className="btn-row">
        <legend className="label">The statement is</legend>
        {[true, false].map((v) => (
          <label key={String(v)} className="check-row">
            <input type="radio" name={`${id}-tf`} checked={item.answer === v} onChange={() => update({ answer: v })} /> {v ? 'True' : 'False'}
          </label>
        ))}
      </fieldset>
    );
  }
  if (item.type === 'fill_blank') {
    const options = Array.isArray(item.options) ? item.options : [];
    const setOption = (i, v) => update({
      options: options.map((o, k) => (k === i ? v : o)),
      ...(options[i] === item.answer ? { answer: v } : {}),
    });
    return (
      <fieldset className="teach-list">
        <legend className="label">Choices (mark the one that fills the blank)</legend>
        {options.map((o, i) => (
          <div key={i} className="teach-list-row">
            <input type="radio" name={`${id}-fb`} checked={o !== '' && o === item.answer} onChange={() => update({ answer: o })} aria-label={`Choice ${i + 1} is correct`} />
            <input className="input" value={o} aria-label={`Choice ${i + 1}`} onChange={(e) => setOption(i, e.target.value)} />
            <button type="button" className="btn btn-quiet btn-sm btn-icon" disabled={options.length <= 2}
              onClick={() => update({ options: options.filter((_, k) => k !== i), ...(o === item.answer ? { answer: '' } : {}) })} aria-label={`Remove choice ${i + 1}`}><Trash2 size={14} /></button>
          </div>
        ))}
        <div><button type="button" className="btn btn-quiet btn-sm" disabled={options.length >= 6} onClick={() => update({ options: [...options, ''] })}><Plus size={14} aria-hidden="true" /> Add choice</button></div>
      </fieldset>
    );
  }
  if (item.type === 'numeric') {
    return (
      <div className="teach-row3">
        <div className="field">
          <label htmlFor={`${id}-ans`}>Answer</label>
          <input id={`${id}-ans`} className="input" inputMode="decimal" value={item.answer ?? ''} onChange={(e) => update({ answer: e.target.value })} />
        </div>
        <div className="field">
          <label htmlFor={`${id}-tol`}>Tolerance (relative)</label>
          <input id={`${id}-tol`} className="input" inputMode="decimal" value={item.tolerance ?? ''} placeholder="0.02 = 2%" onChange={(e) => update({ tolerance: e.target.value })} />
        </div>
        <div className="field">
          <label htmlFor={`${id}-unit`}>Unit</label>
          <input id={`${id}-unit`} className="input" value={item.unit ?? ''} onChange={(e) => update({ unit: e.target.value })} />
        </div>
      </div>
    );
  }
  if (item.type === 'order_steps') {
    return <ListField label="Steps in the correct order (3 to 8)" values={Array.isArray(item.steps) ? item.steps : []} min={3} max={8} ordered
      onChange={(steps) => update({ steps })} />;
  }
  const text = item._json ?? JSON.stringify(jsonFieldsOf(item), null, 2);
  const doc = guide?.[item.type];
  return (
    <div className="field">
      <label htmlFor={`${id}-json`}>Fields for this type (JSON, besides the prompt and explanation)</label>
      <textarea id={`${id}-json`} className="textarea teach-code" spellCheck={false} value={text} aria-invalid={Boolean(item._jsonError)}
        onChange={(e) => {
          const raw = e.target.value;
          try {
            const parsed = JSON.parse(raw || '{}');
            if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Write one JSON object: { "field": value, … }');
            const keep = { id: item.id, type: item.type, prompt: item.prompt, explanation: item.explanation, ...(item.concept ? { concept: item.concept } : {}) };
            update({ ...parsed, ...keep, _json: raw, _jsonError: undefined }, true);
          } catch (err) {
            update({ _json: raw, _jsonError: err.message });
          }
        }} />
      {item._jsonError && <p className="hint err" role="alert">{item._jsonError}</p>}
      {doc && (
        <details className="teach-guide">
          <summary>Fields for {labelOf(item.type)}</summary>
          <pre>{doc}</pre>
        </details>
      )}
      <p className="hint">Answer keys of server-graded types stay on the server: leave them out to keep the saved ones.</p>
    </div>
  );
}

export default function PracticeEditor({ items, onChange }) {
  const { guide, error } = usePracticeGuide();
  const types = [...new Set([...STRUCTURED_PRACTICE, ...Object.keys(guide || {})])];
  const [newType, setNewType] = useState('true_false');

  const setItem = (i, next) => onChange(items.map((it, k) => (k === i ? next : it)));
  const add = () => onChange([...items, { id: nextId(items, 'p'), type: newType, prompt: '', explanation: '', ...practiceTemplate(newType) }]);
  const retype = (i, type) => {
    const it = items[i];
    setItem(i, { id: it.id, type, prompt: it.prompt || '', explanation: it.explanation || '', ...(it.concept ? { concept: it.concept } : {}), ...practiceTemplate(type) });
  };

  return (
    <div className="stack">
      {error && <p className="notice notice-info">The list of practice types could not be loaded ({error}); the four basic types still work.</p>}
      {items.length === 0 && <p className="hint">No practice items yet. Practice is ungraded: students try as often as they like.</p>}
      {items.map((it, i) => {
        const update = (patch, replace = false) => setItem(i, replace ? patch : { ...it, ...patch });
        const pid = `pr-${it.id}`;
        return (
          <section key={it.id || i} className="teach-item stack-sm" aria-label={`Practice item ${i + 1}`}>
            <div className="teach-item-head">
              <strong>{i + 1}.</strong>
              <label className="visually-hidden" htmlFor={`${pid}-type`}>Type</label>
              <select id={`${pid}-type`} className="select teach-type" value={it.type} onChange={(e) => retype(i, e.target.value)}>
                {(types.includes(it.type) ? types : [it.type, ...types]).map((t) => <option key={t} value={t}>{labelOf(t)}</option>)}
              </select>
              <span className="teach-grow" />
              <button type="button" className="btn btn-quiet btn-sm btn-icon" disabled={i === 0} onClick={() => onChange(move(items, i, -1))} aria-label={`Move item ${i + 1} up`}><ArrowUp size={14} /></button>
              <button type="button" className="btn btn-quiet btn-sm btn-icon" disabled={i === items.length - 1} onClick={() => onChange(move(items, i, 1))} aria-label={`Move item ${i + 1} down`}><ArrowDown size={14} /></button>
              <button type="button" className="btn btn-danger btn-sm btn-icon" onClick={() => onChange(items.filter((_, k) => k !== i))} aria-label={`Remove item ${i + 1}`}><Trash2 size={14} /></button>
            </div>
            <div className="field">
              <label htmlFor={`${pid}-prompt`}>Prompt{it.type === 'fill_blank' ? ' (write ___ for the blank)' : ''}</label>
              <textarea id={`${pid}-prompt`} className="textarea teach-short" value={it.prompt || ''} onChange={(e) => update({ prompt: e.target.value })} />
            </div>
            <TypeFields item={it} update={update} guide={guide} />
            <div className="field">
              <label htmlFor={`${pid}-expl`}>Explanation (shown after an answer)</label>
              <textarea id={`${pid}-expl`} className="textarea teach-short" value={it.explanation || ''} onChange={(e) => update({ explanation: e.target.value })} />
            </div>
          </section>
        );
      })}
      <div className="btn-row">
        <label className="visually-hidden" htmlFor="pr-new-type">Type of the new item</label>
        <select id="pr-new-type" className="select teach-type" value={newType} onChange={(e) => setNewType(e.target.value)}>
          {types.map((t) => <option key={t} value={t}>{labelOf(t)}</option>)}
        </select>
        <button type="button" className="btn btn-secondary btn-sm" onClick={add}><Plus size={14} aria-hidden="true" /> Add practice item</button>
      </div>
    </div>
  );
}
