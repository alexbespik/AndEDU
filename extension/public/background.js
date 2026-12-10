const studio = chrome.runtime.getURL('studio.html');

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.channel !== 'andedu:chat' || sender.id !== chrome.runtime.id ||
      sender.url !== studio || sender.frameId === 0 || sender.tab?.id == null) return false;
  chrome.tabs.sendMessage(sender.tab.id, message, { frameId: 0 }).then(respond, () => {
    respond({ status: 'error', error: 'The chat connection closed. Reload the tab and open &.edu again.' });
  });
  return true;
});
