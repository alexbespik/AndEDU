// The app's components reach the &.edu server through src/lib/api.js; vite.config.js points their `../lib/api` imports
// here. The studio has no server, so the calls it can answer are answered here and the app's workspaces run unchanged:
// - through the open chat (one request each, manual or auto mode): talking to a historical figure, a conversation
//   partner in another language, checked math practice;
// - from the offline content bundled at build time (extract_tools.py): psychology units, moral dilemmas, and the
//   German course, which is installed into this browser's library.
// Every other call fails with a clear message.
import prompts from 'virtual:andedu-lesson-prompt';
import data from 'virtual:andedu-study-data';
import { languageName } from '../src/lib/speech.js';
import { dialogueRequest, germanLessons, mathPracticeRequest, personaRequest } from './lessonServices.js';

export * from '../src/lib/api.js';

const ROUTES = {
  'POST /api/tutor/lesson': (body, studio) => studio.chat(personaRequest(prompts, studio.topic(body.topicId), body)),
  'POST /api/language/roleplay': (body, studio) => studio.chat(dialogueRequest(prompts, studio.topic(body.topicId), body, languageName)),
  'POST /api/math/practice': (body, studio) => studio.chat(mathPracticeRequest(prompts, body)),
  'GET /api/psychology/units': () => data.psychology,
  'GET /api/philosophy/moral-dilemmas': () => data.moral,
  'POST /api/language/seed': (body, studio) => {
    if ((body.lang || 'de') !== 'de') throw new Error('Only the German course is built in.');
    return studio.install(germanLessons(data.german));
  },
};

let studio = null;  // {ask, topic(id), install(lessons)} from the studio shell

/** The studio shell lends its chat request (Studio.jsx `ask`), its lesson lookup and a way to add lessons. */
export function connectStudio(handlers) {
  studio = {
    ...handlers,
    topic: (id) => (id ? handlers.topic(id) : null),
    async chat(spec) {
      try {
        return await handlers.ask({ crumb: 'chat', title: spec.title, submitLabel: 'Use the reply', prompt: spec.prompt, parse: spec.parse });
      } catch (err) {
        throw err?.message === 'cancelled' ? new Error('The chat request was cancelled.') : err;
      }
    },
  };
  const mine = studio;
  return () => { if (studio === mine) studio = null; };
}

export async function api(path, { method = 'GET', body } = {}) {
  const route = ROUTES[`${method.toUpperCase()} ${String(path).split('?')[0]}`];
  if (!route) throw new Error('This needs the full &.edu app; the studio works without a server.');
  if (!studio) throw new Error('Open the &.edu studio on a chat page first.');
  return route(body || {}, studio);
}
