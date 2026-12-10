import React, { useState } from 'react';
import { KeyRound } from 'lucide-react';
import { api } from '../lib/api';

const STORE = {
  darwin: 'your macOS Keychain',
  linux: 'your system keyring (GNOME Keyring or KWallet)',
};

const TITLES = {
  choose: 'Do you have a paid Gemini API key?',
  missing: 'Add your Gemini API key',
  rejected: 'Google rejected your Gemini API key',
  locked: "Your Gemini key can't be opened here",
  unreadable: "Your Gemini key couldn't be read",
  manage: 'Gemini settings',
  legacy: 'Use the key saved on this computer?',
};

// The old desktop app kept one key for the whole computer; the shell deletes that file once the backend has an answer.
// Only right after an answer (adopt or decline): {ok: false} means the file stays, and the offer comes back.
function removeLegacyFile() {
  Promise.resolve(window.sciedu?.removeLegacyKey?.()).catch(() => {});
}

// Accounts on this computer (desktop app, or SCIEDU_LOCAL_ACCOUNTS in a browser): the signed-in account's own key.
// The backend stores each account's mode and seals its key; only the key's last four characters come back.
export default function DesktopKeySetup({ reason = 'missing', account, onClose, onDone }) {
  const [view, setView] = useState(reason);
  const [mode, setMode] = useState(() => reason === 'missing' ? account?.geminiMode ?? null : null);
  const [key, setKey] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const hasKey = account?.keyState && account.keyState !== 'none';
  const canReuse = account?.keyState === 'ok' && !account.keyInvalid && (view === 'choose' || view === 'manage');
  const choose = (next) => { setMode(next); setKey(''); setError(''); setConfirmRemove(false); };

  const saved = (res) => {
    const end = res?.hint ? ` (ending in ${res.hint})` : '';
    onDone?.(res?.verified === false
      ? `Key saved${end}, but Google couldn't be reached to check it. If new lessons fail, replace it from the account menu.`
      : `Gemini key saved${end}.`);
  };

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const res = await api('/api/me/gemini-key', { method: 'PUT', body: { mode, ...(key.trim() ? { key: key.trim() } : {}) } });
      if (res.status === 'mode_saved') onDone?.(mode === 'fast' ? 'Fast mode is on.' : 'Checked mode is on.');
      else saved(res);
    } catch (err) {
      setError(err.message || 'The key could not be saved.');
      setSaving(false);
    }
  };

  const remove = async () => {
    setSaving(true);
    setError('');
    try {
      await api('/api/me/gemini-key', { method: 'DELETE' });
      onDone?.('Gemini key removed from this account.');
    } catch (err) {
      setError(err.message || 'The key could not be removed.');
      setSaving(false);
    }
  };

  const adoptLegacy = async () => {
    setSaving(true);
    setError('');
    try {
      saved(await api('/api/me/gemini-key', { method: 'PUT', body: { adoptLegacy: true } }));
    } catch (err) {
      setError(err.message || 'The saved key could not be used.');
      setView(hasKey ? 'manage' : 'missing');  // paste a key instead
      setSaving(false);
    } finally {
      removeLegacyFile();
    }
  };

  const declineLegacy = async () => {
    setSaving(true);
    setError('');
    try {
      await api('/api/me/legacy-key', { method: 'DELETE' });
      if (hasKey && account?.geminiMode) { onClose?.(); return; }
      setView('choose');
    } catch (err) {
      setError(err.message || 'Try again in a moment.');
    } finally {
      removeLegacyFile();
    }
    setSaving(false);
  };

  const store = STORE[window.sciedu?.platform] || "your system's credential store";
  const getKey = (
    <>Get a key at <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">aistudio.google.com/apikey</a>.</>
  );
  return (
    <aside className="desktop-key-card" data-reason={view} aria-labelledby="desktop-key-title">
      <h2 id="desktop-key-title"><KeyRound size={18} aria-hidden="true" /> {TITLES[view] || TITLES.missing}</h2>
      {view === 'legacy' ? (
        <>
          <p>An older version of &amp;.edu saved a Gemini key for this whole computer. Use it for your account? Either way,
            the computer-wide copy is deleted afterwards, and other accounts add their own key.</p>
          {error && <p className="desktop-key-error" role="alert">{error}</p>}
          <div className="desktop-key-actions">
            <button type="button" className="btn btn-sm btn-primary" disabled={saving} onClick={adoptLegacy}>
              {saving ? 'Checking with Google…' : 'Yes, use it'}
            </button>
            <button type="button" className="btn btn-sm btn-quiet" disabled={saving} onClick={declineLegacy}>No</button>
          </div>
        </>
      ) : (
        <>
          {view === 'rejected' && <p>Google no longer accepts your saved key. You can replace or remove it.</p>}
          {view === 'locked' && <p>Your saved key can't be opened here. Paste it again to keep using it.</p>}
          {view === 'unreadable' && <p>Your saved key couldn't be read. Paste it again or remove it.</p>}
          {view === 'manage' && account?.geminiMode && (
            <p>Current mode: <strong>{account.geminiMode === 'checked' ? 'Checked' : 'Fast'}</strong>.</p>
          )}
          {!mode ? (
            <>
              {view !== 'choose' && <p><strong>Do you have a paid Gemini API key?</strong></p>}
              <p><strong>Yes — Checked mode.</strong> A second AI pass double-checks quiz answers. Google Search
                grounding uses web sources when available. Plan for about 90% longer waits; actual times vary, and
                grounding isn't guaranteed when Google is busy or quota runs out.</p>
              <p><strong>No — Fast mode.</strong> AI answers won't be grounded in Google Search, and quiz answers
                won't get a second AI check. You can use a free Gemini key for generation.</p>
              <div className="desktop-key-actions">
                <button type="button" className="btn btn-sm btn-quiet" disabled={saving} onClick={() => choose('checked')}>Yes, I have a paid key</button>
                <button type="button" className="btn btn-sm btn-primary" disabled={saving} onClick={() => choose('fast')}>No, use Fast mode</button>
              </div>
            </>
          ) : (
            <form onSubmit={save}>
              {mode === 'checked' ? (
                <p>Use a Gemini API key from a project with billing enabled. {canReuse && 'Leave the field blank to use your saved paid key.'} {getKey}</p>
              ) : (
                <p>Fast mode skips Google Search grounding and the second AI quiz check. Add a free key if you want
                  Gemini generation. {canReuse ? 'Leave the field blank to keep your saved key.' : 'Without a key, the offline library still works. The admin can also use a supported tool through Connect AI.'} {getKey}</p>
              )}
              <input
                className="input"
                type="password"
                autoComplete="off"
                spellCheck={false}
                placeholder={mode === 'fast' ? 'Free key (optional)' : canReuse ? 'New paid key (optional)' : 'Paste your paid key'}
                aria-label="Gemini API key"
                value={key}
                onChange={(e) => setKey(e.target.value)}
                disabled={saving}
              />
              <p className="desktop-key-note">
                Your key is sent to Google to check it and stored encrypted on this computer, sealed
                with {account?.hasPassword ? 'your account password' : `a key in ${store}`}.
              </p>
              <div className="desktop-key-actions">
                <button type="submit" className="btn btn-sm btn-primary" disabled={saving || (mode === 'checked' && !key.trim() && !canReuse)}>
                  {saving ? 'Saving…' : mode === 'fast' ? 'I understand — continue in Fast mode' : 'Use Checked mode'}
                </button>
                <button type="button" className="btn btn-sm btn-quiet" disabled={saving} onClick={() => choose(null)}>Back</button>
              </div>
            </form>
          )}
          {error && <p className="desktop-key-error" role="alert">{error}</p>}
          <div className="desktop-key-actions">
            {hasKey && (confirmRemove ? (
              <button type="button" className="btn btn-sm desktop-key-remove-confirm" disabled={saving} onClick={remove}>Yes, remove the saved key</button>
            ) : (
              <button type="button" className="btn btn-sm btn-quiet" disabled={saving} onClick={() => setConfirmRemove(true)}>Remove key</button>
            ))}
            {(confirmRemove || view !== 'choose') && (
              <button type="button" className="btn btn-sm btn-quiet" disabled={saving} onClick={() => (confirmRemove ? setConfirmRemove(false) : onClose?.())}>
                {confirmRemove ? 'Keep it' : view === 'manage' ? 'Close' : 'Later'}
              </button>
            )}
          </div>
        </>
      )}
    </aside>
  );
}
