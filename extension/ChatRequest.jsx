import React, { useEffect, useRef, useState } from 'react';
import { ClipboardPaste, Copy, MessageSquare } from 'lucide-react';
import { generateChatReply } from './studioTransport.js';
import { LIMITS } from './lesson.js';

export function PageHead({ crumb, title, headingRef }) {
  return (
    <div className="page-head">
      <div>
        <p className="crumbs"><span>{crumb}</span></p>
        <h1 ref={headingRef} tabIndex={headingRef ? -1 : undefined}>{title}</h1>
      </div>
    </div>
  );
}

function useHeadingFocus() {
  const heading = useRef(null);
  useEffect(() => heading.current?.focus(), []);
  return heading;
}

/** Manual mode: the student copies the prompt into the chat and pastes the reply back. */
function ManualSteps({ provider, task, onResult, onCancel, onShowChat }) {
  const [reply, setReply] = useState('');
  const [copyNote, setCopyNote] = useState('');
  const [error, setError] = useState('');
  const heading = useHeadingFocus();
  const details = useRef(null);
  const promptText = useRef(null);
  const replyText = useRef(null);

  async function copyPrompt() {
    try {
      await navigator.clipboard.writeText(task.prompt);
      setCopyNote('Prompt copied.');
    } catch {
      details.current.open = true;
      promptText.current.focus();
      promptText.current.select();
      setCopyNote('Copying was blocked here. The prompt is selected below: press Ctrl+C (⌘C on a Mac).');
    }
  }

  function build(text) {
    let result;
    try {
      result = task.parse(text);
    } catch (failure) {
      setError(`${failure.message} Copy ${provider}’s whole reply to this prompt after it finishes, then paste again.`);
      return;
    }
    onResult(result);
  }

  /** Reads the clipboard here, in the studio; nothing on the chat page is touched. */
  async function pasteReply() {
    setError('');
    let text = '';
    try {
      text = await navigator.clipboard.readText();
    } catch { /* the chat site's frame policy can block it; the paste command below still may work */ }
    if (!text.trim()) {
      replyText.current.focus();
      replyText.current.select();
      try { document.execCommand('paste'); } catch { /* not allowed here */ }
      text = replyText.current.value;
    }
    if (!text.trim()) {
      setError('This browser blocked reading the clipboard here. Click in the box below and press Ctrl+V (⌘V on a Mac).');
      return;
    }
    setReply(text);
    build(text);
  }

  function finish(event) {
    event.preventDefault();
    build(reply);
  }

  return (
    <section className="stack" aria-label={task.title}>
      <PageHead crumb={task.crumb} title={task.title} headingRef={heading} />
      {task.resumed && (
        <p className="notice notice-info">This request was still open when &amp;.edu closed. If {provider} already answered it, skip to step 3 and paste that reply.</p>
      )}
      <ol className="studio-steps">
        <li className="panel stack-sm">
          <h2>Copy the prompt</h2>
          <div className="btn-row">
            <button type="button" className="btn btn-primary" onClick={copyPrompt}><Copy size={16} aria-hidden="true" />Copy prompt</button>
            <span className="hint" role="status">{copyNote}</span>
          </div>
          <details ref={details}>
            <summary className="hint">Show prompt</summary>
            <textarea ref={promptText} className="textarea studio-prompt" readOnly value={task.prompt} rows={8} aria-label="Prompt" />
          </details>
        </li>
        <li className="panel stack-sm">
          <h2>Send it in {provider}</h2>
          <p>Open a new chat, paste the prompt and send it. Wait until the reply has finished.</p>
          <div className="btn-row">
            <button type="button" className="btn btn-secondary" onClick={onShowChat}>
              <MessageSquare size={16} aria-hidden="true" />Show {provider}
            </button>
          </div>
        </li>
        <li className="panel">
          <form className="stack-sm" onSubmit={finish}>
            <h2>Bring the reply back</h2>
            <p className="hint">Copy {provider}’s whole reply with the copy button under it, then:</p>
            <div className="btn-row">
              <button type="button" className="btn btn-primary" onClick={pasteReply}>
                <ClipboardPaste size={16} aria-hidden="true" />Paste reply
              </button>
              <button type="button" className="btn btn-quiet" onClick={onCancel}>Cancel</button>
            </div>
            {error && <p className="notice notice-bad" role="alert">{error}</p>}
            <label className="hint" htmlFor="studio-reply">Or paste it here yourself</label>
            <textarea id="studio-reply" ref={replyText} className="textarea" rows={4} value={reply} maxLength={LIMITS.reply}
              onChange={(event) => { setReply(event.target.value); setError(''); }} />
            {reply.trim() && (
              <div className="btn-row">
                <button type="submit" className="btn btn-secondary">{task.submitLabel || 'Continue'}</button>
              </div>
            )}
          </form>
        </li>
      </ol>
    </section>
  );
}

/** Auto mode: the content script sends the prompt in the open chat and returns the finished reply. */
function AutoRun({ provider, task, debuggerInput, onResult, onCancel, onManual, onShowChat }) {
  const [status, setStatus] = useState('');
  const [error, setError] = useState(task.resumed ? 'Unfinished request. Look for its reply first to avoid sending it twice.' : '');
  const [attempt, setAttempt] = useState(task.resumed ? null : { readOnly: false });
  const running = useRef(null);
  const heading = useHeadingFocus();
  const latest = useRef(onResult);
  latest.current = onResult;

  useEffect(() => {
    if (!attempt) return;
    const controller = new AbortController();
    running.current = controller;
    setError('');
    setStatus('Preparing…');
    generateChatReply(task.prompt, task.requestId, {
      signal: controller.signal, debuggerInput, readOnly: attempt.readOnly,
      onStatus: (message) => { if (!controller.signal.aborted) setStatus(message); },
    }).then((text) => {
      if (controller.signal.aborted) return;
      running.current = null;
      let result;
      try {
        result = task.parse(text);
      } catch (failure) {
        setError(failure.message);
        return;
      }
      latest.current(result);
    }, (failure) => {
      if (controller.signal.aborted) return;
      running.current = null;
      setError(failure instanceof Error ? failure.message : `${provider} did not answer.`);
    });
    return () => controller.abort();
  }, [attempt, task, provider, debuggerInput]);

  function stop() {
    running.current?.abort();
    running.current = null;
    setError(`Stopped waiting. ${provider} may still be replying; use Show ${provider} to stop it there.`);
  }

  return (
    <section className="stack" aria-label={task.title}>
      <PageHead crumb={task.crumb} title={task.title} headingRef={heading} />
      <div className="panel stack-sm">
        {error ? (
          <>
            <p className="notice notice-bad" role="alert">{error}</p>
            <div className="btn-row">
              <button type="button" className="btn btn-primary" onClick={() => setAttempt({ readOnly: true })}>Read latest reply</button>
              <button type="button" className="btn btn-secondary" onClick={() => setAttempt({ readOnly: false })}>Send again</button>
              <button type="button" className="btn btn-secondary" onClick={onManual}>Copy and paste instead</button>
              <button type="button" className="btn btn-quiet" onClick={onShowChat}>Show {provider}</button>
              <button type="button" className="btn btn-quiet" onClick={onCancel}>Cancel</button>
            </div>
          </>
        ) : (
          <div className="btn-row" role="status">
            <span className="status status-working">{status}</span>
            <button type="button" className="btn btn-quiet btn-sm" onClick={stop}>Stop waiting</button>
          </div>
        )}
        <p className="hint">Keep this tab open. Auto uses a new chat or continues the conversation it started here.
          {debuggerInput && ' Chrome debugger attaches only while entering the prompt.'}</p>
      </div>
    </section>
  );
}

export default function ChatRequest({ provider, mode, task, onResult, onCancel, onShowChat }) {
  // A settings change in another tab must never restart an in-flight request.
  const [transport, setTransport] = useState(mode);
  const props = { provider, task, onResult, onCancel, onShowChat };
  return transport === 'manual' ? <ManualSteps {...props} />
    : <AutoRun {...props} debuggerInput={transport === 'debugger'} onManual={() => setTransport('manual')} />;
}
