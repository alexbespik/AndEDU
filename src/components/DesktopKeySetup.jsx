import React, { useRef, useState } from 'react';
import { KeyRound, LogIn } from 'lucide-react';
import { api } from '../lib/api';
import ConnectAI from './ConnectAI';

const STORE = {
  darwin: 'your macOS Keychain',
  linux: 'your system keyring (GNOME Keyring or KWallet)',
};

const TITLES = {
  choose: 'Do you have a paid AI API key?',
  missing: 'Add your AI API key',
  rejected: 'Your AI provider rejected your API key',
  locked: "Your API key can't be opened here",
  unreadable: "Your API key couldn't be read",
  manage: 'AI key settings',
  legacy: 'Use the key saved on this computer?',
};

// The backend tells the provider from the key itself (model_providers.provider_for_key): Anthropic "sk-ant-", OpenAI "sk-".
const PROVIDERS = {
  gemini: { name: 'Google Gemini', company: 'Google', url: 'https://aistudio.google.com/apikey', host: 'aistudio.google.com/apikey' },
  openai: { name: 'OpenAI (ChatGPT)', company: 'OpenAI', url: 'https://platform.openai.com/api-keys', host: 'platform.openai.com/api-keys' },
  anthropic: { name: 'Anthropic (Claude)', company: 'Anthropic', url: 'https://console.anthropic.com/settings/keys', host: 'console.anthropic.com/settings/keys' },
};
function providerForKey(key) {
  const k = key.trim();
  if (k.startsWith('sk-ant-')) return 'anthropic';
  return k.startsWith('sk-') ? 'openai' : 'gemini';
}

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
  const [provider, setProvider] = useState(account?.keyProvider || 'gemini');
  const [key, setKey] = useState('');
  const keyProvider = key.trim() ? providerForKey(key) : provider;
  const mismatch = key.trim() && keyProvider !== provider ? `This looks like ${PROVIDERS[keyProvider].company === 'Google' ? 'a' : 'an'} ${PROVIDERS[keyProvider].company} key.` : '';
  const company = PROVIDERS[provider].company;
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [connectOpen, setConnectOpen] = useState(false);
  const connectBtn = useRef(null);
  // Every account on this computer can sign in with an AI account instead of pasting a key (Connect AI: each tool's
  // own browser sign-in, OAuth). Each account chooses its own tool; the tools' sign-ins belong to the computer's user.
  const canConnect = Boolean(account?.user);
  const hasKey = account?.keyState && account.keyState !== 'none';
  const canReuse = account?.keyState === 'ok' && !account.keyInvalid && (view === 'choose' || view === 'manage');
  const choose = (next) => { setMode(next); setKey(''); setError(''); setConfirmRemove(false); };

  const saved = (res) => {
    const end = res?.hint ? ` (ending in ${res.hint})` : '';
    const who = PROVIDERS[res?.provider] || PROVIDERS.gemini;
    onDone?.(res?.verified === false
      ? `Key saved${end}, but ${who.company} couldn't be reached to check it. If new lessons fail, replace it from the account menu.`
      : `${who.name} key saved${end}.`);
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
      onDone?.('API key removed from this account.');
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

  // Back from Connect AI: with a tool chosen, no key is needed, so Fast mode is saved and the card closes.
  const connectClosed = async () => {
    setConnectOpen(false);
    try {
      const h = await api('/api/harness');
      const tool = h.active && h.providers.find((p) => p.id === h.active);
      if (!tool) return;
      if (!account?.geminiMode) await api('/api/me/gemini-key', { method: 'PUT', body: { mode: 'fast' } });
      onDone?.(`Signed in: the assistant uses ${tool.name}.`);
    } catch (err) {
      setError(err.message || 'Connect AI could not be checked.');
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
    <>Get a key at <a href={PROVIDERS[provider].url} target="_blank" rel="noreferrer">{PROVIDERS[provider].host}</a>.</>
  );
  const providerPicker = (
    <fieldset className="desktop-key-providers">
      <legend>AI provider</legend>
      {Object.entries(PROVIDERS).map(([id, p]) => (
        <label key={id}>
          <input type="radio" name="key-provider" value={id} checked={provider === id} disabled={saving}
            onChange={() => { setProvider(id); setError(''); }} /> {p.name}
        </label>
      ))}
    </fieldset>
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
          {view === 'rejected' && <p>{PROVIDERS[account?.keyProvider]?.company || 'Your provider'} no longer accepts your saved key. You can replace or remove it.</p>}
          {view === 'locked' && <p>Your saved key can't be opened here. Paste it again to keep using it.</p>}
          {view === 'unreadable' && <p>Your saved key couldn't be read. Paste it again or remove it.</p>}
          {view === 'manage' && account?.geminiMode && (
            <p>Current mode: <strong>{account.geminiMode === 'checked' ? 'Checked' : 'Fast'}</strong>
              {PROVIDERS[account?.keyProvider] && <>, with your {PROVIDERS[account.keyProvider].name} key</>}.</p>
          )}
          {!mode ? (
            <>
              {canConnect && (
                <div className="desktop-key-connect">
                  <p><strong>Sign in with an AI account you already have.</strong> No key to paste: sign in through the
                    tool's own browser page (OAuth) with ChatGPT (Codex), Gemini (Antigravity), GitHub Copilot or Claude Code
                    (Console). The sign-in is kept for this computer's user, so other accounts here that choose the same
                    tool use it too.</p>
                  <div className="desktop-key-actions">
                    <button type="button" ref={connectBtn} className="btn btn-sm btn-primary" disabled={saving} onClick={() => setConnectOpen(true)}>
                      <LogIn size={14} aria-hidden="true" /> Sign in with your AI account
                    </button>
                  </div>
                  <p className="desktop-key-note">Or use an API key:</p>
                </div>
              )}
              {view !== 'choose' && <p><strong>Do you have a paid AI API key?</strong></p>}
              <p>&amp;.edu works with a key from Google Gemini, OpenAI (ChatGPT) or Anthropic (Claude).</p>
              <p><strong>Yes — Checked mode.</strong> A second AI pass double-checks quiz answers, and fact checks
                search the web (Google Search with Gemini, the provider's own web search with OpenAI and Anthropic).
                Plan for about 90% longer waits; actual times vary, and search isn't guaranteed when the provider is
                busy or quota runs out.</p>
              <p><strong>No — Fast mode.</strong> AI answers won't be checked against web sources, and quiz answers
                won't get a second AI check. A free Gemini key is enough for generation.</p>
              <div className="desktop-key-actions">
                <button type="button" className="btn btn-sm btn-quiet" disabled={saving} onClick={() => choose('checked')}>Yes, I have a paid key</button>
                <button type="button" className={`btn btn-sm ${canConnect ? 'btn-quiet' : 'btn-primary'}`} disabled={saving} onClick={() => choose('fast')}>No, use Fast mode</button>
              </div>
            </>
          ) : (
            <form onSubmit={save}>
              {providerPicker}
              {mode === 'checked' ? (
                <p>{provider === 'gemini' ? 'Use a Gemini API key from a project with billing enabled.' : `Use an ${company} API key with billing set up.`}
                  {' '}{canReuse && 'Leave the field blank to use your saved paid key.'} {getKey}</p>
              ) : (
                <p>Fast mode skips web-search checks and the second AI quiz check. {provider === 'gemini' ? 'Add a free key if you want Gemini generation.' : `${company} keys are always paid.`}
                  {' '}{canReuse ? 'Leave the field blank to keep your saved key.' : 'Without a key, the offline library still works. The admin can also use a supported tool through Connect AI.'} {getKey}</p>
              )}
              <input
                className="input"
                type="password"
                autoComplete="off"
                spellCheck={false}
                placeholder={mode === 'fast' ? (provider === 'gemini' ? 'Free key (optional)' : 'Key (optional)') : canReuse ? 'New paid key (optional)' : 'Paste your paid key'}
                aria-label={`${PROVIDERS[provider].name} API key`}
                aria-describedby={mismatch ? 'desktop-key-mismatch' : undefined}
                value={key}
                onChange={(e) => setKey(e.target.value)}
                disabled={saving}
              />
              {mismatch && (
                <p className="desktop-key-error" id="desktop-key-mismatch" role="status">
                  {mismatch} <button type="button" className="btn btn-quiet btn-sm" onClick={() => setProvider(keyProvider)}>Use {PROVIDERS[keyProvider].name}</button>
                </p>
              )}
              <p className="desktop-key-note">
                Your key is sent to {PROVIDERS[keyProvider].company} to check it and stored encrypted on this computer, sealed
                with {account?.hasPassword ? 'your account password' : `a key in ${store}`}.
              </p>
              <div className="desktop-key-actions">
                <button type="submit" className="btn btn-sm btn-primary" disabled={saving || Boolean(mismatch) || (mode === 'checked' && !key.trim() && !canReuse)}>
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
      {canConnect && <ConnectAI open={connectOpen} onClose={connectClosed} returnFocus={connectBtn} />}
    </aside>
  );
}
