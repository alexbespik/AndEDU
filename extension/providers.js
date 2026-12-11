const gemini = {
  label: 'Gemini',
  composer: 'input-area-v2 rich-textarea .ql-editor[contenteditable="true"][aria-label="Enter a prompt for Gemini"], input-area-v2 textarea[aria-label="Enter a prompt for Gemini"]',
  composerRoot: 'input-area-v2',
  send: 'button.send-button',
  stop: 'button.stop-button, button[aria-label="Stop response" i], button[aria-label="Stop generating" i], button[aria-label="Stop generation" i]',
  user: 'user-query',
  assistant: 'model-response',
  message: 'message-content',
  alert: 'model-response .error-message',
  isNewChat: (path) => /^(?:\/u\/\d+)?\/app\/?$/.test(path),
  hasDraft: (area) => Boolean(area.querySelector('file-preview, attachment-preview, button[aria-label^="Remove file" i], button[aria-label^="Remove attachment" i]')),
};

const chatgpt = {
  label: 'ChatGPT',
  // The signed-in chat uses ProseMirror. The public landing page has a different composer and turn renderer.
  composer: 'div#prompt-textarea[contenteditable="true"], textarea#prompt-textarea',
  composerRoot: 'form',
  send: 'button[data-testid="send-button"], button#composer-submit-button[aria-label="Send prompt" i], button#composer-submit-button[aria-label="Send message" i]',
  stop: 'button[data-testid="stop-button"], button#composer-submit-button[aria-label^="Stop" i]',
  user: '[data-message-author-role="user"]',
  assistant: '[data-message-author-role="assistant"]',
  message: '.markdown',
  isNewChat: (path) => path === '/',
  hasDraft: (form) => Boolean(form.querySelector('[data-testid="file-attachment"], [data-testid^="attachment-pill"], button[aria-label^="Remove file" i], button[aria-label^="Remove attachment" i]')),
  requireIdle: true,
  finished: (reply) => Boolean(reply.closest('[data-testid^="conversation-turn-"], [data-turn="assistant"]')
    ?.querySelector('[data-testid="copy-turn-action-button"]')),
};

const claude = {
  label: 'Claude',
  composer: 'div.ProseMirror[data-testid="chat-input"][contenteditable="true"]',
  composerRoot: 'fieldset',
  send: 'button[aria-label="Send message" i], button[data-testid="send-button"]',
  stop: 'button[aria-label="Stop response" i], button[aria-label="Stop generation" i], button[aria-label="Stop generating" i], button[data-testid="stop-button"]',
  user: '[data-testid="user-message"]',
  assistant: '[data-testid="assistant-message"]',
  message: '.standard-markdown',
  isNewChat: (path) => path === '/new' || path === '/new/',
  hasDraft: (fieldset) => Boolean(fieldset.querySelector('[data-testid="file-attachment"], button[aria-label="Remove" i], button[aria-label^="Remove file" i], button[aria-label^="Remove attachment" i]')),
  requireIdle: true,
  finished: (reply) => reply.matches('[data-is-streaming="false"]'),
};

export function providerForHost(hostname) {
  switch (hostname) {
    case 'gemini.google.com': return gemini;
    case 'chatgpt.com': return chatgpt;
    case 'claude.ai': return claude;
    default: return null;
  }
}
