# &.edu for ChatGPT, Gemini and Claude

A Chrome extension that brings &.edu to a chat subscription you already have. No API key and no local server:
ChatGPT, Gemini or Claude writes the material, and the extension turns it into an &.edu lesson or course that you
study in your browser.

- **Lessons**: key formulas, a concept map, the lesson text, a quiz, practice, flashcards, a speed round, a timeline,
  a simulation and a Socratic tutor, in the same components and design as the &.edu app.
- **Courses**: a short diagnostic quiz and a plan of classes, then one class at a time, written from your diagnostic
  and earlier quiz scores. A class quiz under 50% makes the next class easier; 90% or more makes it harder.
- **Review**: every quiz question you miss comes back after 1, 3, 7, 14 and 30 days.
- **Diagrams and drawings**: lessons come illustrated like a textbook page. The prompt asks the chat for Mermaid
  diagrams (flowcharts, sequence and state diagrams, mind maps, timelines, pie, bar and line charts), hand-drawn SVG
  pictures (apparatus, cells, circuits, force diagrams, graph sketches), tables, checklists and Note/Tip/Warning
  callouts. The studio draws them in place; **Enlarge** opens a picture full screen with zoom, and **Source** shows
  and copies what the chat wrote. The tutor and **Explain my answer** may add one picture too.
- **Practice**: 20 types the browser grades by itself, including fill in the blank, numeric, order steps, match pairs,
  cloze, sort, odd one out, spot the bug, categorize, cause and effect, source analysis, translation, word bank,
  listening and conjugation, plus map games on outline maps and conversations with a historical figure or a partner
  in another language (each turn goes through the chat).
- **Study desks**: the &.edu app's workspaces over the lessons in this browser. Math (graphing, a LaTeX notebook,
  practice whose numeric answers are recomputed before you see them, the simulation kit), History (map, primary
  sources, figures to talk to, daily games, crisis simulator, timeline), Languages (learning path, sessions, roleplay,
  stories, alphabets, dialogues, conjugation, grammar tips, word list, pronunciation, and the built-in German A1–A2
  course, installed with one click), Philosophy and ethics (thought experiments, informal fallacies, moral
  perspectives) and Psychology.

Everything you make stays in this browser profile.

## Install

You need Node.js 20 or newer, `npm` and `python3`.

```bash
npm install
npm run extension:build
```

1. Open `chrome://extensions` (Brave: `brave://extensions`).
2. Turn on **Developer mode**.
3. Click **Load unpacked** and choose the `extension/dist` folder.
4. The extension's details list permission to read clipboard data (**Paste reply** uses it, only inside the studio)
   and unlimited storage (for imported voice packs).
5. Open [ChatGPT](https://chatgpt.com/), [Gemini](https://gemini.google.com/app) or [Claude](https://claude.ai/new),
   sign in and reload the tab. The **&.edu** button appears at the bottom right.

After pulling new code: run `npm run extension:build`, click the reload icon on the extension's card, then refresh
the chat tab.

## Use

### Manual mode (default)

1. Click **&.edu**, type what you want to learn, add notes if you have them, and pick a subject.
2. Choose **One lesson** or **A course**, then **Create lesson** or **Start course**.
3. **Copy prompt**, then **Show ChatGPT** (or Gemini, Claude). Paste the prompt into a new chat and send it.
4. When the reply has finished, copy it with the chat's copy button.
5. Back in &.edu, click **Paste reply**.

A course takes one request for the diagnostic and the plan, then one per class. Math, science and any-subject lessons
come with their simulation in the same reply. If you close the studio while a request is open, it reopens on the same
prompt, so a reply you copy later still lands in the right place.

If the browser blocks clipboard reading on a site, click in the reply box and press Ctrl+V (⌘V on a Mac).

### Auto mode

Auto mode types the prompt into the open chat, presses Send and reads the reply for you. **It may break the
provider's terms of use, and the account can be suspended or banned.** Turning it on shows that warning and needs an
acknowledgement; a red notice stays on screen while it is on. See [docs/DETECTION.md](docs/DETECTION.md) for what a
site can see and how the extension behaves.

Auto mode only works in a new, empty chat. It stops instead of guessing when the chat has a draft or an attachment,
shows a dialog, an error, a usage limit or a sign-in page, or does not answer in time. Every failure offers
**Copy and paste instead**.

### Tutor, Explain my answer, Build a simulation, Explain it to me, More practice

These also go through the chat, one request each, in whichever mode you use. **Explain it to me** writes a guided
walkthrough that highlights the lesson's blocks with captions (and the browser's voice, if you press Play);
**More practice** and **More flashcards** add five new items after the ones you already did.

### Diagrams and drawings

Diagrams are written in Mermaid inside `~~~mermaid` fences and drawings in SVG inside `~~~svg` fences (tildes, so they
can't end the chat's JSON code block early). A drawing is shown as an image, which the browser renders without
scripts, links or downloads; a diagram Mermaid can't draw, or an SVG that isn't valid, is shown as its source instead.
In the dark theme both are inverted, like the concept map. Lessons may be up to 60,000 characters of Markdown.

### Commissar mode

Press the backtick key (`` ` ``) in the studio to open the console and type `yarrik`. The studio turns to the
Commissar's colours, a chip in the header names the voice (mute and off buttons), and the tutor answers in a stern
coach's tone (tone only; facts and answer keys don't change). Type `yarrik` again, or use the chip, to turn it off.
Console commands: `help`, `voices`, `voice <id|auto>`, `rough 0-3`, `mute`, `unmute`, `clear`, `exit`.

The mode is silent until you import a voice pack: **Voice packs** in the sidebar (shown while the mode is on) takes a
folder in the format of &.edu's `content/voice_packs/<pack>/` (audio clips plus `manifest.json`). A folder named
`commissar` is the Commissar's own voice and plays through the rough filter; another pack can name its own console
word with `summon`. Clips play on quiz starts and results, each graded answer, walking out of a quiz, switching views
and review being due. No pack ships with the extension, and there is no browser text-to-speech fallback.

## What needs the full &.edu app

Running Python (the IDE and code exercises), checking drawings, ElevenLabs narration (the browser voice reads lessons
instead), labelled diagrams, the logic workbench and argument analyzer, philosopher dialogues, kit tools, the course
advisor, campus events, and the second model that re-checks every answer key. With a Gemini, OpenAI or Anthropic API
key, the [&.edu app](../README.md) does all of this.

## Privacy

- Your goal and notes go to the chat provider as chat text, like anything you type there. Don't include confidential
  material.
- Lessons, courses, quiz answers, review dates and imported voice packs are stored with `chrome.storage.local` in this
  browser profile. The Commissar switch, voice and mute setting are in the studio's `localStorage`.
- The extension makes no network requests of its own (`connect-src 'self'`: it reads only its own bundled files, such
  as the outline maps), never reads sign-in data, and never runs code the model writes.

## Develop

| Command | What it does |
|---|---|
| `npm run extension:build` | builds `extension/dist` (studio page, then the content script) |
| `npm run test:extension` | prompt, reply-parsing, course and chat-runner tests (`node --test`) |
| `npx eslint extension` | lint |

Files:

| File | Role |
|---|---|
| `content.js` | the launcher button and studio frame on the chat page; runs auto-mode requests |
| `chat.js`, `providers.js` | auto mode: per-site page selectors, sending, waiting for a finished reply |
| `public/background.js` | relays messages between the studio frame and the content script |
| `Studio.jsx` | the studio shell: library, composer, mode switch, request queue and resume |
| `ChatRequest.jsx` | one request: manual steps or the auto run |
| `TopicView.jsx`, `CourseView.jsx` | a lesson with its tabs; a course with its classes |
| `lesson.js`, `course.js`, `asks.js` | prompts and reply parsing for lessons, courses, tutor, explanations, simulations |
| `topic.js` | the server's practice, flashcard and timeline checks, ported to JavaScript |
| `lessonServices.js` | walkthrough, more practice, roleplay, math practice and German-course requests and replies |
| `apiShim.js` | stands in for `src/lib/api.js`: the app components' server calls go through the chat or bundled data |
| `StudyDesks.jsx` | the app's Math, History, Languages, Philosophy and Psychology workspaces over local lessons |
| `progress.js`, `Progress.jsx` | XP, daily goal, streaks and badges kept in this browser (stands in for `src/lib/engage.js`) |
| `store.js` | storage keys and the review schedule |
| `voicePacks.js`, `VoicePacks.jsx` | Commissar voice packs: folder checks (as `voice_packs.py`), storage, the import page |
| `extract_prompt.py` | copies the app's prompts from `server.py` and `simspec.py` at build time |
| `extract_tools.py` | copies the offline content (psychology units, moral dilemmas, the German course) at build time |

The studio imports the app's components from `../src` (quiz, practice, activities, Markdown, simulations, styles).
Plans for a separate repository: [docs/SPLIT_PLAN.md](docs/SPLIT_PLAN.md).
