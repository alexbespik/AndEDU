const INTERVAL = 500;
const CHANNEL = 'andedu:chat';

async function send(action, data = {}) {
  try {
    const result = await chrome.runtime.sendMessage({ channel: CHANNEL, action, ...data });
    if (result) return result;
  } catch { /* the content script can disappear on navigation */ }
  return { status: 'error', error: 'The chat connection closed. Reload the tab and open &.edu again.' };
}

export function getChatProvider() {
  return send('provider');
}

export function showChat() {
  return send('show');
}

function nextPoll(signal) {
  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', finish);
      resolve();
    };
    const timer = setTimeout(finish, INTERVAL);
    if (signal?.aborted) finish();
    else signal?.addEventListener('abort', finish, { once: true });
  });
}

export async function generateChatReply(prompt, requestId, { signal, onStatus, debuggerInput = false, readOnly = false } = {}) {
  signal?.throwIfAborted();
  const cancel = () => { void send('cancel', { requestId }); };
  signal?.addEventListener('abort', cancel, { once: true });
  try {
    let result = await send('start', { prompt, requestId, debuggerInput, readOnly });
    while (result.status === 'waiting') {
      signal?.throwIfAborted();
      if (result.update) onStatus?.(result.update);
      await nextPoll(signal);
      signal?.throwIfAborted();
      result = await send('status', { requestId });
    }
    signal?.throwIfAborted();
    if (result.status === 'done') return result.raw;
    throw new Error(result.error);
  } finally {
    signal?.removeEventListener('abort', cancel);
  }
}
