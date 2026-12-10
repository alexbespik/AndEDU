import assert from 'node:assert/strict';
import test from 'node:test';
import { createReplyTracker, generateChatReply } from './chat.js';
import { providerForHost } from './providers.js';

const requestId = 'lesson-this-request';
const lesson = { title: 'Crossing a river', markdownContent: 'Imagine steady rain.\nNow trace where the water goes.' };
const json = JSON.stringify({ requestId, result: lesson }, null, 2);
const fenced = `\`\`\`json\n${json}\n\`\`\``;

function inSameMessage(track) {
  const message = {};
  return (text, now, state) => track({ message, text, ...state }, now);
}

test('ignores a different request ID and incomplete JSON, then returns the matching text unchanged', () => {
  const sample = inSameMessage(createReplyTracker(requestId));
  const unrelated = JSON.stringify({ requestId: 'another-request', result: { title: requestId } });
  assert.equal(sample(unrelated, 0), undefined);
  assert.equal(sample(unrelated, 10_000), undefined);

  const incomplete = json.slice(0, -1);
  assert.equal(sample(incomplete, 10_001), undefined);
  assert.equal(sample(incomplete, 20_000), undefined);
  assert.equal(sample(fenced, 20_001), undefined);
  assert.equal(sample(fenced, 25_000), fenced);
});

test('waits for streaming to end and for the whole message to settle, not just its code block', () => {
  const sample = inSameMessage(createReplyTracker(requestId));
  assert.equal(sample(json, 0, { streaming: true }), undefined);
  assert.equal(sample(json, 10_000, { streaming: true }), undefined);

  const initialDisplay = `JSON\nCopy code\n${json}`;
  assert.equal(sample(json, 10_001, { renderedText: initialDisplay }), undefined);
  const updatedDisplay = `${initialDisplay}\nA final line is still arriving.`;
  assert.equal(sample(json, 12_000, { renderedText: updatedDisplay }), undefined);
  assert.equal(sample(json, 16_000, { renderedText: updatedDisplay }), json);
});

test('rejects malformed output once the provider is observably done', () => {
  const sample = inSameMessage(createReplyTracker(requestId));
  const malformed = `{"requestId":"${requestId}","result":`;
  assert.equal(sample(malformed, 0, { streaming: true }), undefined);
  assert.equal(sample(malformed, 5_000), undefined);
  assert.throws(() => sample(malformed, 10_000), /complete reply.*open a new chat/);
});

test('ChatGPT and Claude require completion evidence even when the JSON is already complete', () => {
  for (const host of ['chatgpt.com', 'claude.ai']) {
    const sample = inSameMessage(createReplyTracker(requestId, providerForHost(host)));
    assert.equal(sample(json, 0), undefined, host);
    assert.equal(sample(json, 10_000), undefined, host);
    assert.equal(sample(json, 10_001, { explicitlyIdle: true }), json, host);
  }
});

test('honors cancellation before interacting with any chat page', async () => {
  for (const host of ['gemini.google.com', 'chatgpt.com', 'claude.ai']) {
    await assert.rejects(generateChatReply(providerForHost(host), 'Do not submit', requestId, { signal: AbortSignal.abort() }), {
      name: 'AbortError',
    });
  }
});
