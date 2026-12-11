import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { MAX_FILE_BYTES, MAX_PACK_BYTES, checkPack } from './voicePacks.js';
import { buildTutorPrompt } from './asks.js';

const manifest = (data) => JSON.stringify(data);

test('a pack keeps only listed clips that sit directly in its folder', () => {
  const pack = checkPack([
    { path: 'commissar/manifest.json', size: 120 },
    { path: 'commissar/on1.mp3', size: 1000 },
    { path: 'commissar/fail.ogg', size: 2000 },
    { path: 'commissar/big.mp3', size: MAX_FILE_BYTES + 1 },
    { path: 'commissar/sub/deep.mp3', size: 10 },
  ], manifest({
    name: 'Commissar',
    summon: 'help',  // a console command can't be taken
    events: {
      on: ['on1.mp3', 'missing.mp3', '../on1.mp3', 'big.mp3'],
      quizFail: ['fail.ogg', 'sub/deep.mp3', 'manifest.json'],
      unknownEvent: ['on1.mp3'],
    },
  }));
  assert.deepEqual(pack, { id: 'commissar', name: 'Commissar', events: { on: ['on1.mp3'], quizFail: ['fail.ogg'] }, files: ['on1.mp3', 'fail.ogg'] });
});

test('a valid summon word is kept', () => {
  const pack = checkPack([{ path: 'drill/a.wav', size: 5 }], manifest({ summon: 'sergeant', events: { tab: ['a.wav'] } }));
  assert.equal(pack.summon, 'sergeant');
  assert.equal(pack.name, 'drill');
});

test('bad packs are refused with a reason', () => {
  const clip = [{ path: 'pack/a.mp3', size: 5 }];
  assert.throws(() => checkPack([{ path: 'My Pack/a.mp3', size: 5 }], manifest({ events: { on: ['a.mp3'] } })), /folder name/);
  assert.throws(() => checkPack(clip, undefined), /no manifest/);
  assert.throws(() => checkPack(clip, '{not json'), /not valid JSON/);
  assert.throws(() => checkPack(clip, manifest({ events: ['a.mp3'] })), /"events" object/);
  assert.throws(() => checkPack(clip, manifest({ events: { on: ['b.mp3'] } })), /No clip/);
  const huge = Array.from({ length: 13 }, (_, i) => ({ path: `pack/c${i}.mp3`, size: MAX_FILE_BYTES }));
  assert.ok(huge.reduce((n, e) => n + e.size, 0) > MAX_PACK_BYTES);
  assert.throws(() => checkPack(huge, manifest({ events: { on: huge.map((e) => e.path.split('/')[1]) } })), /larger than 60 MB/);
});

test('the tutor gets the Commissar tone only when asked for it', () => {
  const prompts = JSON.parse(execFileSync('python3', [fileURLToPath(new URL('./extract_prompt.py', import.meta.url))], { encoding: 'utf8' }));
  const topic = { title: 'Loops', summary: 'Counting.', markdownContent: '# Loops', quiz: [] };
  const ask = { topic, history: [], message: 'Why?', focus: null };
  const plain = buildTutorPrompt(prompts, ask, 'tutor-1');
  const styled = buildTutorPrompt(prompts, { ...ask, style: 'commissar' }, 'tutor-1');
  assert.ok(!plain.includes(prompts.styles.commissar));
  assert.ok(styled.includes(prompts.styles.commissar));
  assert.equal(buildTutorPrompt(prompts, { ...ask, style: 'toString' }, 'tutor-1'), plain);
});
