import { findEnvelope } from './lesson.js';

const BUSY = '[aria-busy="true"], [data-is-streaming="true"]';
const SETTLE_MS = 1200;
const MALFORMED_SETTLE_MS = 2500;

const NO_COMPOSER = 'The prompt box is not available. Show the chat, sign in, and open a new chat.';
const NOT_EMPTY = 'Start in a new, empty chat before sending a request.';
const DRAFT = 'This chat already has a draft. Show the chat and clear it or open a new chat before trying again.';
const WORKING = 'The chat is busy. Show the chat, wait for the current reply to finish, and open a new chat.';
const INTERRUPTED = 'The chat needs your attention. Show the chat and check the message there before trying again.';
const INPUT_CHANGED = 'The prompt could not be entered or has changed. Show the chat and check the draft before trying again.';
const NO_SEND = 'The Send button did not become available. Show the chat and check the draft before trying again.';
const OTHER_CHAT = 'The conversation changed while waiting for the reply. Open a new chat before trying again.';
const NO_LESSON = 'The model did not return a complete reply for this request. Review the reply, then open a new chat to try again.';
const REPLY_TIMEOUT = 'The model did not finish replying in time. Show the chat before trying again.';

function visible(element) {
  return !element.closest('[aria-hidden="true"], [inert]') &&
    element.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true }) &&
    element.getClientRects().length > 0;
}

function onlyVisible(root, selector) {
  let match = null;
  for (const element of root.querySelectorAll(selector)) {
    if (!visible(element)) continue;
    if (match) return null;
    match = element;
  }
  return match;
}

function available(control) {
  return !control.matches(':disabled') && !control.closest('[aria-disabled="true"]') &&
    getComputedStyle(control).pointerEvents !== 'none';
}

function someVisible(root, selector) {
  for (const element of root.querySelectorAll(selector)) {
    if (visible(element)) return true;
  }
  return false;
}

function busy(provider, inputArea, response) {
  return Boolean(inputArea?.closest(BUSY) || inputArea?.querySelector(BUSY) ||
    response?.closest(BUSY) || response?.querySelector(BUSY) || someVisible(document, provider.stop));
}

function providerNeedsAttention(provider) {
  if (someVisible(document, 'dialog[open], [role="dialog"][aria-modal="true"]')) return true;
  const alerts = provider.alert ? `[role="alert"], ${provider.alert}` : '[role="alert"]';
  for (const alert of document.querySelectorAll(alerts)) {
    const message = alert.textContent.trim();
    if (!message || !visible(alert)) continue;
    if (alert.closest(`${provider.composerRoot}, ${provider.assistant}`) ||
      /^(?:something went wrong|couldn[’']t generate a response|you(?: have|[’']ve) reached .+ limit)\b/i.test(message)) return true;
  }
  return false;
}

// Only continue a conversation this launcher started and saw finish. Never adopt an
// existing chat on reload, after a navigation, or after a user adds another turn.
function turns(provider) {
  return document.querySelectorAll(`${provider.user}, ${provider.assistant}`);
}

function samePrefix(current, previous) {
  return current.length >= previous.length && Array.prototype.every.call(previous, (node, i) => current[i] === node);
}

function preflight(provider, previous, expectedComposer) {
  if (providerNeedsAttention(provider)) throw new Error(INTERRUPTED);
  const composer = onlyVisible(document, provider.composer);
  const inputArea = composer?.closest(provider.composerRoot);
  if (busy(provider, inputArea, null)) throw new Error(WORKING);
  const current = turns(provider);
  if (previous) {
    if (location.pathname !== previous.path || current.length !== previous.nodes.length ||
        !samePrefix(current, previous.nodes) || previous.message.innerText !== previous.text ||
        !previous.message.isConnected) throw new Error(OTHER_CHAT);
  } else if (current.length || !provider.isNewChat(location.pathname)) throw new Error(NOT_EMPTY);
  if (!inputArea || !available(composer) || composer.readOnly || (expectedComposer && composer !== expectedComposer)) {
    throw new Error(NO_COMPOSER);
  }
  if (provider.hasDraft?.(inputArea)) throw new Error(DRAFT);
  return composer;
}

function emptyComposer(composer) {
  if (composer.localName === 'textarea') return composer.value === '';
  if (composer.textContent !== '') return false;
  if (!composer.childElementCount) return true;
  if (composer.childElementCount !== 1) return false;
  const block = composer.firstElementChild;
  return block.localName === 'br' || (block.matches('p, div') &&
    (!block.childElementCount || (block.childElementCount === 1 && block.firstElementChild.localName === 'br')));
}

function composerHasPrompt(composer, prompt) {
  if (composer.localName === 'textarea') return composer.value === prompt;
  if (composer.querySelector('[contenteditable="false"], img, video, audio, iframe, embed, object')) return false;
  const expected = prompt.replaceAll('\u00a0', ' ');
  if (composer.innerText.replaceAll('\u00a0', ' ') === expected) return true;
  // Chromium leaves the first line as a text node and wraps subsequent lines in divs.
  // Quill can instead put every line in a paragraph; innerText adds extra breaks at empty blocks.
  const lines = [];
  for (const node of composer.childNodes) {
    if (node.nodeType === Node.TEXT_NODE && lines.length === 0) lines.push(node.nodeValue);
    else if (node.nodeType === Node.ELEMENT_NODE && node.matches('p, div')) {
      lines.push(node.textContent === '' ? '' : node.innerText);
    } else return false;
  }
  return lines.join('\n').replaceAll('\u00a0', ' ') === expected;
}

async function insertPrompt(check, composer, prompt, signal, debugInsert) {
  function confirm() {
    signal?.throwIfAborted();
    check();
    if (document.activeElement !== composer || !emptyComposer(composer)) throw new Error(INPUT_CHANGED);
    return prompt;
  }
  composer.focus({ preventScroll: true });
  confirm();
  if (debugInsert) {
    await debugInsert(confirm);
    signal?.throwIfAborted();
  } else {
    document.execCommand('insertText', false, prompt);
  }
  if (!debugInsert && composer.localName === 'textarea' && composer.value === '') {
    confirm();
    composer.setRangeText(prompt, 0, 0, 'end');
    composer.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertText', data: prompt }));
  }
  if (!composerHasPrompt(composer, prompt)) throw new Error(INPUT_CHANGED);
}

function sendButton(provider, composer, prompt, check) {
  check();
  if (!composerHasPrompt(composer, prompt)) throw new Error(INPUT_CHANGED);
  const button = onlyVisible(composer.closest(provider.composerRoot), provider.send);
  return button && available(button) ? button : undefined;
}

function waitFor(probe, { signal, timeout, interval, timeoutError }) {
  return new Promise((resolve, reject) => {
    const deadline = performance.now() + timeout;
    let timer;

    function finish(settle, value) {
      clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
      settle(value);
    }

    function cancel() {
      finish(reject, signal.reason);
    }

    function poll() {
      try {
        signal?.throwIfAborted();
        const now = performance.now();
        const ready = probe(now);
        if (ready !== undefined) return finish(resolve, ready);
        if (now >= deadline) return finish(reject, new Error(timeoutError()));
        timer = setTimeout(poll, Math.min(interval, deadline - now));
      } catch (error) {
        finish(reject, error);
      }
    }

    signal?.addEventListener('abort', cancel, { once: true });
    poll();
  });
}

// Undefined means continue waiting; a returned string is the unchanged reply text.
export function createReplyTracker(requestId, { requireIdle = false } = {}) {
  let previousMessage;
  let previousText;
  let previousRenderedText;
  let stableSince;
  let belongsToRequest;
  let sawBusy = false;

  return ({ message, text, renderedText = text, streaming, explicitlyIdle }, now) => {
    if (streaming || !message) {
      sawBusy ||= streaming;
      previousMessage = undefined;
      return undefined;
    }
    if (message !== previousMessage || text !== previousText || renderedText !== previousRenderedText) {
      previousMessage = message;
      previousText = text;
      previousRenderedText = renderedText;
      stableSince = now;
      belongsToRequest = undefined;
    }
    if (now - stableSince < SETTLE_MS) return undefined;
    const observedCompletion = sawBusy || explicitlyIdle;
    if (requireIdle && !observedCompletion) return undefined;
    belongsToRequest ??= Boolean(text && findEnvelope(text, requestId));
    if (belongsToRequest) return text;
    if (observedCompletion && now - stableSince >= MALFORMED_SETTLE_MS) throw new Error(NO_LESSON);
    return undefined;
  };
}

function replySnapshot(provider, inputArea, baseline, readOnly) {
  if (providerNeedsAttention(provider)) throw new Error(INTERRUPTED);
  const current = turns(provider);
  const offset = baseline.length;
  if (!readOnly && (!samePrefix(current, baseline) || current.length > offset + 2 ||
      (current[offset] && !current[offset].matches(provider.user)) ||
      (current[offset + 1] && !current[offset + 1].matches(provider.assistant)))) throw new Error(OTHER_CHAT);
  const last = current[current.length - 1];
  const response = (readOnly || current.length > offset) && last?.matches(provider.assistant) ? last : null;
  const streaming = busy(provider, inputArea, response);
  if (streaming || !response) return { streaming };
  const message = onlyVisible(response, provider.message);
  if (!message) return { streaming };
  const renderedText = message.innerText;
  // Language labels and copy controls are outside the actual code.
  const code = onlyVisible(message, 'pre code, pre:not(:has(code))');
  return {
    message, nodes: current,
    text: code ? code.innerText : renderedText,
    renderedText,
    streaming,
    explicitlyIdle: Boolean(response.matches('[aria-busy="false"]') ||
      message.matches('[aria-busy="false"]') || provider.finished?.(response)),
  };
}

export async function generateChatReply(provider, prompt, requestId, {
  signal, onStatus, session = {}, debugInsert, readOnly = false,
} = {}) {
  signal?.throwIfAborted();
  let inputArea;
  let baseline = [];
  if (!readOnly) {
    onStatus?.(debugInsert ? `Connecting Chrome debugger to ${provider.label} for text input…` : `Preparing the prompt in ${provider.label}…`, 'preparing');
    const previous = provider.isNewChat(location.pathname) && !turns(provider).length ? null : session.previous;
    const composer = preflight(provider, previous);
    if (!emptyComposer(composer)) throw new Error(DRAFT);
    const check = () => preflight(provider, previous, composer);
    const expectedPrompt = prompt.replace(/\r\n?/g, '\n');
    await insertPrompt(check, composer, expectedPrompt, signal, debugInsert);
    const findSend = () => sendButton(provider, composer, expectedPrompt, check);
    await waitFor(findSend, { signal, timeout: 5000, interval: 100, timeoutError: () => NO_SEND });

    onStatus?.(`Sending the prompt to ${provider.label}…`, 'sending');
    signal?.throwIfAborted();
    const button = findSend();
    if (!button) throw new Error(NO_SEND);
    baseline = previous?.nodes ?? [];
    session.previous = null;
    inputArea = composer.closest(provider.composerRoot);
    button.click();
  }

  onStatus?.(readOnly ? `Looking for this reply in ${provider.label}…` : `Waiting for ${provider.label}’s reply…`, 'waiting');
  const track = createReplyTracker(requestId, provider);
  let lastSnapshot;
  return waitFor((now) => {
    const scope = inputArea?.isConnected ? inputArea : onlyVisible(document, provider.composer)?.closest(provider.composerRoot);
    lastSnapshot = replySnapshot(provider, scope, baseline, readOnly);
    const result = track(lastSnapshot, now);
    if (result && !readOnly) {
      session.previous = {
        path: location.pathname, nodes: lastSnapshot.nodes, message: lastSnapshot.message, text: lastSnapshot.renderedText,
      };
    }
    return result;
  }, {
    signal, timeout: readOnly ? 8000 : 180_000, interval: 180, timeoutError: () => lastSnapshot?.text ? NO_LESSON : REPLY_TIMEOUT,
  });
}
