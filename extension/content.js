import { generateChatReply } from './chat.js';
import { providerForHost } from './providers.js';

const frameCss = `
  :host { all: initial; color-scheme: light dark; }
  .andedu-launch {
    position: fixed; right: 20px; bottom: 20px; z-index: 2147483646;
    display: inline-flex; align-items: baseline; gap: 1px;
    border: 1px solid rgb(201 162 74 / .45); border-radius: 4px; background: #0b0f0d; color: #fff;
    padding: 9px 14px; cursor: pointer; font: 600 15px/1 "IBM Plex Mono", "JetBrains Mono", Menlo, Consolas, monospace;
    box-shadow: 0 1px 2px rgb(0 0 0 / .25);
  }
  .andedu-launch:hover { background: #000; }
  .andedu-launch:focus-visible { outline: 2px solid #c9a24a; outline-offset: 2px; }
  .andedu-launch b { color: #c9a24a; font-size: 18px; }
  .andedu-frame { position: fixed; inset: 0; z-index: 2147483647; width: 100%; height: 100%; border: 0; }
`;

// The site's own canvas colour, read where the chat draws it, so the studio can take the same tone.
function pageLook() {
  for (const element of [document.body, document.documentElement]) {
    if (!element) continue;
    const match = getComputedStyle(element).backgroundColor.match(/^rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)$/);
    if (!match || (match[4] !== undefined && Number(match[4]) < 0.9)) continue;
    const [r, g, b] = match.slice(1, 4).map(Number);
    return { dark: 0.2126 * r + 0.7152 * g + 0.0722 * b < 128, background: `rgb(${r}, ${g}, ${b})` };
  }
  return { dark: matchMedia('(prefers-color-scheme: dark)').matches, background: null };
}

const provider = providerForHost(location.hostname);
if (provider) mountStudio(provider);

function mountStudio(provider) {
  const host = document.createElement('andedu-chat');
  const shadow = host.attachShadow({ mode: 'closed' });
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(frameCss);
  shadow.adoptedStyleSheets = [sheet];

  const launcher = document.createElement('button');
  launcher.className = 'andedu-launch';
  launcher.type = 'button';
  launcher.setAttribute('aria-label', 'Open &.edu');
  launcher.append(Object.assign(document.createElement('b'), { textContent: '&' }), '.edu');
  shadow.append(launcher);
  const frame = document.createElement('iframe');
  frame.className = 'andedu-frame';
  frame.title = '&.edu Studio';
  frame.referrerPolicy = 'no-referrer';
  frame.hidden = true;
  frame.allow = 'clipboard-read; clipboard-write';
  launcher.addEventListener('click', () => {
    frame.style.background = pageLook().background ?? '';
    if (!frame.isConnected) {
      // Only relay messages from this launcher, not another copy of the web-accessible frame.
      frame.src = `${chrome.runtime.getURL('studio.html')}?${crypto.randomUUID()}`;
      shadow.append(frame);
    }
    launcher.hidden = true;
    frame.hidden = false;
    frame.focus();
  });

  let job;
  const session = {};
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== chrome.runtime.id || !frame.isConnected) return false;
    if (message?.channel === 'andedu:confirm-input') {
      if (job?.confirm && job.requestId === message.requestId && !frame.hidden && document.hasFocus()) {
        const confirm = job.confirm;
        job.confirm = null;
        try { respond(confirm()); } catch { respond(null); } // cancelled or preflight no longer holds
      }
      return false;
    }
    if (message?.channel !== 'andedu:chat' || message.studioUrl !== frame.src) return false;
    const { action, prompt, requestId } = message;
    if (action === 'provider') {
      respond({ label: provider.label, ...pageLook() });
    } else if (action === 'show') {
      frame.hidden = true;
      launcher.hidden = false;
      launcher.focus();
      respond({ status: 'done' });
    } else if (action === 'start') {
      if (!frame.isConnected || frame.hidden || typeof prompt !== 'string' || prompt.length > 60_000 ||
          typeof requestId !== 'string' || !/^[0-9a-f-]{36}$/.test(requestId)) {
        respond({ status: 'error', error: 'Open &.edu in the chat to create a lesson.' });
      } else if (job?.result.status === 'waiting') {
        respond({ status: 'error', error: 'A lesson request is already in progress.' });
      } else {
        const current = { requestId, controller: new AbortController(), result: { status: 'waiting' } };
        job = current;
        async function debugInsert(confirm) {
          current.confirm = confirm;
          try {
            const result = await chrome.runtime.sendMessage({ channel: 'andedu:insert', requestId });
            if (result?.status !== 'done') throw new Error(result?.error || 'Debugger input is unavailable. Keep this tab active or use standard Auto.');
          } finally {
            current.confirm = null;
          }
        }
        void generateChatReply(provider, prompt, requestId, {
          signal: current.controller.signal, session, readOnly: message.readOnly,
          debugInsert: message.debuggerInput ? debugInsert : null,
          onStatus(update, phase) {
            current.result.update = update;
            if (!frame.hidden && phase === 'waiting') frame.focus();
          },
        }).then(
          (raw) => { current.result = { status: 'done', raw }; },
          (error) => {
            current.result = { status: 'error', error: error.message || 'The model could not create a lesson.' };
            if (!frame.hidden) frame.focus();
          },
        );
        respond(current.result);
      }
    } else if (job && job.requestId === requestId) {
      if (action === 'cancel') {
        job.controller.abort();
        job = undefined;
        respond({ status: 'cancelled' });
        return false;
      }
      respond(job.result);
      if (job.result.status !== 'waiting') job = undefined;
    } else {
      respond({ status: 'error', error: 'This lesson request is no longer active.' });
    }
    return false;
  });

  document.documentElement.append(host);
}
