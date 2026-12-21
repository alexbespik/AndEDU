import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { fromMarkdown } from 'mdast-util-from-markdown';
import remarkCallouts from '../src/lib/remarkCallouts.js';
import { LIMITS, buildLessonPrompt, findEnvelope, parseLessonReply, promptMarkdown } from './lesson.js';
import { buildTutorPrompt } from './asks.js';

const prompts = JSON.parse(execFileSync('python3', [fileURLToPath(new URL('./extract_prompt.py', import.meta.url))], { encoding: 'utf8' }));
const requestId = 'visual-71c2';
const DRAWING = "~~~svg\n<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 400 200'><title>Forces on a block</title>"
  + "<rect x='150' y='80' width='100' height='60' fill='#c6d8cd' stroke='#0b0f0d'/><text x='170' y='115' font-size='14'>block</text></svg>\n~~~";
const lesson = (markdownContent) => ({
  title: 'Forces', summary: 'Why a block stays put.', markdownContent,
  quiz: Array.from({ length: 3 }, (_, i) => ({ question: `Q${i}?`, options: ['a', 'b', 'c', 'd'], correctAnswer: i })),
});

function callouts(markdown) {
  const tree = fromMarkdown(markdown);
  remarkCallouts()(tree);
  return tree.children;
}

test('a [!TYPE] blockquote becomes a titled callout; other blockquotes stay quotes', () => {
  const [tip, custom, warning, quote] = callouts('> [!TIP]\n> Check the **units** first.\n\n> [!note] Read this twice\n> Body.\n\n> [!WARNING]\n>\n> Next paragraph.\n\n> Plain [!TIP] quote');
  assert.equal(tip.data.hName, 'aside');
  assert.deepEqual(tip.data.hProperties.className, ['callout', 'callout-tip']);
  assert.equal(tip.children[0].children[0].value, 'Tip');
  assert.equal(tip.children[1].children[0].value, 'Check the ');
  assert.equal(custom.data.hProperties.className[1], 'callout-note');
  assert.equal(custom.children[0].children[0].value, 'Read this twice');
  assert.equal(custom.children[1].children[0].value, 'Body.');
  assert.equal(warning.children.length, 2, 'the emptied marker paragraph is removed');
  assert.equal(warning.children[1].children[0].value, 'Next paragraph.');
  assert.equal(quote.data, undefined);
});

test('lesson prompts ask for diagrams, drawings and callouts and stay under the auto-mode prompt cap', () => {
  for (const subject of ['', 'math', 'lab', 'code', 'history', 'language']) {
    const prompt = buildLessonPrompt(prompts, { requestId, goal: 'Static friction', notes: 'n'.repeat(LIMITS.notes), subject });
    assert.match(prompt, /~~~mermaid/);
    assert.match(prompt, /~~~svg/);
    assert.match(prompt, /\[!TIP\]/);
    assert.ok(prompt.indexOf('VISUALS:') < prompt.indexOf('BROWSER STUDIO OUTPUT'), 'the reply format stays last');
    assert.ok(prompt.length <= 60_000, `${subject || 'any'} prompt is ${prompt.length} characters`);
  }
});

test('a reply with an SVG drawing and a Mermaid chart parses, and long illustrated lessons fit', () => {
  const chart = '~~~mermaid\nxychart-beta\n  title "Friction"\n  x-axis [1, 2, 3]\n  bar [2, 4, 6]\n~~~';
  const body = `# Friction\n\n${DRAWING}\n\n${chart}\n\n> [!TIP]\n> Draw the forces first.`;
  const raw = `\`\`\`json\n${JSON.stringify({ requestId, result: lesson(body) })}\n\`\`\``;
  assert.equal(parseLessonReply(raw, requestId).markdownContent, body);

  const long = `${body}\n\n${'Static friction matches the push. '.repeat(1100)}`;
  assert.ok(long.length > 25_000 && long.length <= LIMITS.lesson);
  assert.equal(parseLessonReply(JSON.stringify({ requestId, result: lesson(long) }), requestId).markdownContent, long.trim());
  assert.throws(() => parseLessonReply(JSON.stringify({ requestId, result: lesson('x'.repeat(LIMITS.lesson + 1)) }), requestId), /lesson text/);
  assert.ok(findEnvelope(JSON.stringify({ requestId, result: lesson(long) }), requestId));
});

test('follow-up prompts replace SVG source with the drawing title and keep diagrams', () => {
  const markdown = `Intro.\n\n${DRAWING}\n\n\`\`\`svg\n<svg viewBox='0 0 10 10'><circle r='4'/></svg>\n\`\`\`\n\n~~~mermaid\nflowchart LR\n  A["push"] --> B["friction"]\n~~~`;
  const stripped = promptMarkdown(markdown);
  assert.match(stripped, /\[Drawing: Forces on a block\]/);
  assert.match(stripped, /\[Drawing\]/);
  assert.match(stripped, /A\["push"\]/);
  assert.doesNotMatch(stripped, /<svg|<rect/);
  const tutor = buildTutorPrompt(prompts, { topic: lesson(markdown), history: [], message: 'Why does it not slide?' }, requestId);
  assert.match(tutor, /\[Drawing: Forces on a block\]/);
  assert.doesNotMatch(tutor, /<rect/);
  assert.match(tutor, /~~~svg fence/);
});
