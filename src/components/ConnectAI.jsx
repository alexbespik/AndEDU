import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, ExternalLink, GraduationCap, LogIn, Plug, RefreshCw, X } from 'lucide-react';
import { api } from '../lib/api';
import { useModalFocus } from '../lib/useModalFocus';

// Student offers shown first: the plan is what makes the tools free. Keep in step with docs/CONNECT_AI.md.
const STUDENT_STEPS = [
  { key: 'google', text: 'Google (for agy): college students 18+ can claim a free year of a Google AI plan until Dec 31, 2026. Sign in with a personal Gmail account: school Google Workspace accounts do not include Antigravity.', href: 'https://gemini.google/students/' },
  { key: 'github', text: 'GitHub (for Copilot CLI): verified students get Copilot free through GitHub Education.', href: 'https://education.github.com/pack' },
];

function CopyLine({ text }) {
  const [done, setDone] = useState(false);
  if (!text) return null;
  const copy = () => navigator.clipboard?.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); }).catch(() => {});
  return (
    <div className="connect-cmd">
      <code>{text}</code>
      <button type="button" className="btn btn-quiet btn-sm btn-icon" onClick={copy} aria-label={'Copy ' + text}>
        {done ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
      </button>
    </div>
  );
}

function statusOf(p) {
  if (!p.installed) return { state: 'off', label: 'Not installed' };
  if (p.signedIn === false) return { state: 'off', label: 'Not signed in' };
  if (!p.usable) return { state: 'warn', label: 'Signed in, not usable here' };
  if (p.signedIn === null) return { state: 'maybe', label: 'Installed' };
  return { state: 'ok', label: 'Signed in' };
}

/** Connect AI: sign in to your own AI tools (each with its own browser sign-in) and pick the one the assistant uses. */
export default function ConnectAI({ open, onClose, returnFocus }) {
  const panel = useRef(null);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(null);
  const [notes, setNotes] = useState({});  // per tool: what happened after Sign in
  useModalFocus(open, panel, onClose, returnFocus);

  const load = useCallback(() => {
    setBusy('check'); setError(null);
    api('/api/harness').then(setData).catch((e) => setError(e.message)).finally(() => setBusy(null));
  }, []);
  useEffect(() => { if (open) { setNotes({}); load(); } }, [open, load]);

  if (!open) return null;

  const signIn = async (p) => {
    setBusy(p.id); setError(null);
    try {
      const res = await api('/api/harness/' + encodeURIComponent(p.id) + '/login', { method: 'POST', body: {} });
      setNotes((n) => ({ ...n, [p.id]: res.opened
        ? 'A terminal window opened. Finish the sign-in in your browser, then press Check again.'
        : 'Open a terminal and run the command below, then press Check again.' }));
    } catch (e) { setError(e.message); }
    setBusy(null);
  };

  const choose = async (id) => {
    setBusy('choose'); setError(null);
    try {
      await api('/api/harness/active', { method: 'PUT', body: { id } });
      window.dispatchEvent(new Event('andedu:harness-changed'));
      load();
    } catch (e) { setError(e.message); setBusy(null); }
  };

  return createPortal(
    <div className="privacy-scrim" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={panel} className="panel privacy-dialog connect-ai" role="dialog" aria-modal="true" aria-labelledby="connect-title" tabIndex={-1}>
        <div className="privacy-head">
          <h2 id="connect-title"><Plug size={18} aria-hidden="true" /> Connect AI</h2>
          <button type="button" className="btn btn-quiet btn-sm btn-icon" onClick={onClose} aria-label="Close Connect AI">
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <section className="connect-students stack-sm" aria-labelledby="connect-students-h">
          <h3 id="connect-students-h"><GraduationCap size={16} aria-hidden="true" /> Students: get the free plan first</h3>
          <ul>
            {STUDENT_STEPS.map((s) => (
              <li key={s.key}>{s.text} <a href={s.href} target="_blank" rel="noreferrer">{s.href.replace('https://', '')}</a></li>
            ))}
          </ul>
          <p className="hint">Personal use only: sign in on your own computer, never share a sign-in, and never connect one on
            a shared server (&amp;.edu turns this off when accounts are on). Each company's terms apply to its tool.</p>
        </section>

        <p className="hint">Each tool signs in with its own browser page. &amp;.edu never sees your password or token: it only
          runs the tool on this computer, in an empty folder, with its file, shell and web tools turned off.</p>

        {error && <p className="hint err" role="alert">{error}</p>}
        {!data && !error && <p className="hint">Looking for AI tools on this computer…</p>}

        {data && (
          <div className="connect-list" role="radiogroup" aria-label="Tool the assistant uses">
            <label className="connect-card" data-active={data.active === null}>
              <input type="radio" name="connect-active" checked={data.active === null} onChange={() => choose(null)} disabled={Boolean(busy)} />
              <div className="stack-sm">
                <strong>API key only</strong>
                <span className="hint">{data.geminiConfigured ? `Key in .env: ${data.modelProvider}.` : 'No API key is set (Gemini, OpenAI or Anthropic): generation needs a connected tool or a key.'}</span>
              </div>
            </label>
            {data.providers.map((p) => {
              const st = statusOf(p);
              return (
                <div key={p.id} className="connect-card" data-active={data.active === p.id}>
                  <input type="radio" name="connect-active" checked={data.active === p.id} onChange={() => choose(p.id)}
                    disabled={Boolean(busy) || !p.installed || !p.usable} aria-label={'Use ' + p.name + ' for the assistant'} />
                  <div className="stack-sm connect-body">
                    <div className="connect-title">
                      <strong>{p.name}</strong>
                      <span className="connect-pill" data-state={st.state}>{st.label}</span>
                    </div>
                    <span className="hint">{p.account}</span>
                    {p.detail && p.installed && <span className="hint">{p.detail}</span>}
                    {p.note && <span className="hint">{p.note}</span>}
                    {p.editsLessons
                      ? <span className="hint">Can also write lessons (checked by page-guard before they are saved).</span>
                      : <span className="hint">Answers in text; lesson building stays with agy or Gemini.</span>}
                    {!p.installed && (<><span className="hint">Install it in a terminal:</span><CopyLine text={p.install} /></>)}
                    {p.installed && (
                      <div className="btn-row">
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => signIn(p)} disabled={Boolean(busy)}>
                          <LogIn size={14} aria-hidden="true" /> {busy === p.id ? 'Opening…' : p.signedIn ? 'Sign in again' : 'Sign in'}
                        </button>
                        <a className="btn btn-quiet btn-sm" href={p.docs} target="_blank" rel="noreferrer">
                          <ExternalLink size={14} aria-hidden="true" /> Docs
                        </a>
                      </div>
                    )}
                    {notes[p.id] && (<><p className="hint" role="status">{notes[p.id]}</p><CopyLine text={p.loginCommand} /></>)}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="btn-row">
          <button type="button" className="btn btn-secondary btn-sm" onClick={load} disabled={Boolean(busy)}>
            <RefreshCw size={14} aria-hidden="true" className={busy === 'check' ? 'spin' : undefined} /> Check again
          </button>
          {data && <span className="hint">Runs left today: {data.active === 'agy' ? data.agyRunsLeftToday : data.runsLeftToday}</span>}
        </div>
        <p className="hint">Step-by-step guide: <code>docs/CONNECT_AI.md</code></p>
      </div>
    </div>,
    document.body,
  );
}
