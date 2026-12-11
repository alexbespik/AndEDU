const studio = chrome.runtime.getURL('studio.html');
const debuggerEdition = chrome.runtime.getManifest().permissions.includes('debugger');
const chatOrigins = new Set(['https://chatgpt.com', 'https://gemini.google.com', 'https://claude.ai']);

// Only the top-level content script can ask for input. Never accept a target, a command or
// text from a caller: get the pending prompt from the same document after Chrome attaches.
async function insertPrompt(sender, requestId) {
  const target = { tabId: sender.tab.id };
  try {
    await chrome.debugger.attach(target, '1.3');
  } catch {
    return { error: 'Chrome could not attach the debugger. Check permissions and close DevTools, or use Auto without debugging.' };
  }
  try {
    const prompt = await chrome.tabs.sendMessage(target.tabId, { channel: 'andedu:confirm-input', requestId },
      { documentId: sender.documentId });
    if (typeof prompt !== 'string' || !prompt || prompt.length > 60_000) {
      return { error: 'The chat or its draft changed. Check the chat before trying again.' };
    }
    await chrome.debugger.sendCommand(target, 'Input.insertText', { text: prompt });
    return { status: 'done' };
  } finally {
    // Chrome may already have detached (Cancel on the banner, tab closed or DevTools opened).
    await chrome.debugger.detach(target).catch(() => {});
  }
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id || sender.tab?.id == null) return false;
  if (message?.channel === 'andedu:insert') {
    if (!debuggerEdition || sender.frameId !== 0 || !sender.documentId || !sender.tab.active ||
        !chatOrigins.has(sender.origin) || !/^[0-9a-f-]{36}$/.test(message.requestId)) return false;
    insertPrompt(sender, message.requestId).then(respond, () => {
      respond({ error: 'Debugger input was interrupted. Check the chat draft before trying again.' });
    });
    return true;
  }
  if (message?.channel !== 'andedu:chat' || sender.frameId === 0 || !sender.url?.startsWith(`${studio}?`)) return false;
  chrome.tabs.sendMessage(sender.tab.id, { ...message, studioUrl: sender.url }, { frameId: 0 }).then(respond, () => {
    respond({ status: 'error', error: 'The chat connection closed. Reload the tab and open &.edu again.' });
  });
  return true;
});
