import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { safeMermaid } from '../src/lib/mermaidSafety.js';
import { dialogueRequest, germanLessons, mathPracticeRequest, personaRequest, recheckNumeric } from './lessonServices.js';
import { normalizePractice } from './topic.js';

const run = (script) => JSON.parse(execFileSync('python3', [fileURLToPath(new URL(script, import.meta.url))], { encoding: 'utf8', maxBuffer: 1 << 26 }));
const prompts = run('./extract_prompt.py');
const data = run('./extract_tools.py');
const id = 'svc-91';
const reply = (result) => JSON.stringify({ requestId: id, result });
const topic = { title: 'The fall of Rome', difficulty: 'Intermediate', summary: 'Why the west fell.', markdownContent: 'Rome fell in 476.' };

test('map games, figure conversations and dialogues survive normalization; broken ones are dropped', () => {
  const items = normalizePractice([
    { type: 'map_pins', prompt: 'Place them', map: 'mediterranean', pins: [{ label: 'Rome', x: 0.45, y: 0.4 }, { label: 'Carthage', x: '0.42', y: 0.6, tolerance: 2 }] },
    { type: 'map_pins', prompt: 'Off the map', map: 'mars', pins: [{ label: 'Rome', x: 0.4, y: 0.4 }] },
    { type: 'map_pins', prompt: 'Twice', map: 'world', pins: [{ label: 'A', x: 0.1, y: 0.1 }, { label: 'A', x: 0.2, y: 0.2 }] },
    { type: 'roleplay', prompt: 'Talk', persona: 'Augustus', era: 'Rome', goal: 'Ask about the principate' },
    { type: 'roleplay', prompt: 'No goal', persona: 'Nero' },
    { type: 'dialogue', prompt: 'Order', persona: 'Waiter', setting: 'A café', goal: 'Order a coffee', lang: 'de' },
    { type: 'dialogue', prompt: 'No language', persona: 'Waiter', setting: 'A café', goal: 'Order', lang: 'German!' },
  ]);
  assert.deepEqual(items.map((p) => p.type), ['map_pins', 'roleplay', 'dialogue']);
  assert.equal(items[0].pins[1].x, 0.42);
  assert.equal(items[0].pins[1].tolerance, 0.3);
  assert.equal(items[2].level, 'A2');
});

test('a figure conversation becomes one chat request and answers like /api/tutor/lesson', () => {
  const history = [{ role: 'assistant', content: 'Ave.' }, { role: 'user', content: 'Who are you?' }, { role: 'assistant', content: 'Augustus.' }];
  const spec = personaRequest(prompts, topic, { mode: 'persona', persona: 'Augustus', era: 'Rome', message: 'Why did you rule alone?', history });
  const prompt = spec.prompt(id);
  assert.match(prompt, /<<<PERSONA\nAugustus\nPERSONA>>>/);
  assert.match(prompt, /"student":"Who are you\?","partner":"Augustus\."/);
  assert.match(prompt, /Rome fell in 476/);
  assert.deepEqual(spec.parse(reply({ reply: 'For order.', context: 'He held many offices.' }), id), { reply: 'For order.\n\n*He held many offices.*' });
  assert.throws(() => personaRequest(prompts, topic, { mode: 'chat', persona: 'X' }), /figure/);
});

test('a language dialogue keeps only corrections that quote the student', () => {
  const spec = dialogueRequest(prompts, null, {
    persona: 'Waiter', setting: 'A café', goal: 'Order a coffee', lang: 'de', level: 'A1', user_message: 'Ich möchte ein Kaffee',
    history: [{ role: 'model', text: 'Hallo! Was möchten Sie?' }],
  }, () => 'German');
  assert.match(spec.prompt(id), /<<<TARGET_LANGUAGE\nGerman\nTARGET_LANGUAGE>>>/);
  const out = spec.parse(reply({
    reply: 'Gern!', translation: 'Gladly!', context: 'Say "einen" for masculine nouns.', suggested_replies: ['Danke'],
    corrections: [{ said: 'ein Kaffee', better: 'einen Kaffee', why: 'Accusative' }, { said: 'not said', better: 'x', why: 'y' }],
  }), id);
  assert.deepEqual(out.corrections, [{ said: 'ein Kaffee', better: 'einen Kaffee', why: 'Accusative' }]);
  assert.equal(out.feedback.tip, 'Say "einen" for masculine nouns.');
  assert.equal(out.translation, 'Gladly!');
});

test('math practice recomputes every numeric answer and drops the ones that do not match', () => {
  assert.equal(recheckNumeric({ compute: 'sqrt(2)*3 + 1/4', answer: 4.49 }), 4.492641);
  assert.equal(recheckNumeric({ compute: '2**10', answer: 1000 }), null);
  assert.equal(recheckNumeric({ compute: 'alert(1)', answer: 1 }), null);
  const spec = mathPracticeRequest(prompts, { topic: 'powers', level: 'high school', count: 50 });
  assert.match(spec.prompt(id), /Write 10 math practice problems/);
  const out = spec.parse(reply({ title: 'Powers', practice: [
    { type: 'numeric', prompt: '2^10?', answer: 1024, compute: '2**10', tolerance: 0, explanation: '' },
    { type: 'numeric', prompt: '3^3?', answer: 28, compute: '3**3', explanation: '' },
    { type: 'true_false', prompt: '2^0 = 1', answer: true, explanation: '' },
  ] }), id);
  assert.deepEqual([out.items.length, out.dropped, out.items[0].answer], [2, 1, 1024]);
  assert.throws(() => spec.parse(reply({ practice: [{ type: 'numeric', prompt: 'x', answer: 2, compute: '3' }] }), id), /answer check/);
  assert.throws(() => mathPracticeRequest(prompts, { topic: 'x' }), /practise/);
});

test('the built-in German course installs as lessons with gradable practice', () => {
  const lessons = germanLessons(data.german);
  assert.equal(lessons.length, 10);
  for (const l of lessons) {
    assert.match(l.id, /^de-\d\d-/);
    assert.equal(l.workspace, 'language');
    assert.ok(l.practice.length > 0 && l.flashcards.length > 0, l.id);
  }
  assert.ok(data.psychology.units.length && data.moral.dilemmas.length);
});

test('diagrams with links, HTML or settings are not drawn', () => {
  for (const bad of ['flowchart LR\n A --> B\n click A href "https://x"', 'graph TD; A["<img src=x>"]', '%%{init: {}}%%\ngraph TD; A', '---\ntitle: x\n---\ngraph TD; A']) {
    assert.equal(safeMermaid(bad), false, bad);
  }
  assert.ok(safeMermaid('pie title Shares\n "a" : 1'));
  assert.ok(safeMermaid('graph TD; A["one<br>two"] --> B'));
});
