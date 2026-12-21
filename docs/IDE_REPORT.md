# &.edu IDE: full inventory and problem report (for Gemini / agy)

Goal of this document: give an agent everything needed to design a fix. It describes what the IDE has
today, what is wrong with it, and what must not break. It does not prescribe code; it ends with questions
and acceptance criteria. Companion file: `docs/ide-rework-plan.md` (first-pass rework order).

Facts below were read from the code on branch `feat/desktop-0.0`; line numbers refer to
`src/components/EduStudioIDE.jsx` (3,950 lines, 15 commits, one default export `EduIDE`).

## 1. What the IDE is for

The navbar tab **IT** (`mode: code`) opens the IDE. It does three jobs with one component:
1. **Course class view**: when a generated course class has `workspace: code`, `App.jsx` opens it in the IDE
   (`classTopic`, `prevClass`, `nextClass`, `onHome`, `onOpenExercises`, `onOpenTools`). Topic JSON is turned
   into a curriculum by `buildCurriculumFromClassTopic` (l.609): `practice` items of type `code` (or with
   `starter` + `tests`) become coding problems, `quiz` items become question problems.
2. **Standalone studio**: no `classTopic`; built-in curriculum `DEFAULT_CODE_CURRICULUM` (l.36), plus
   AI-generated chapters/problems, uploads and "make harder".
3. **Math mode** (`appMode: math`, `DEFAULT_MATH_CURRICULUM`, l.246): same shell with formula slots and
   derivation block assembly. Math also has its own `MathLab.jsx`, so this is a duplicate surface.

Related files: `src/lib/pyodide.js` (77 lines, runner), `src/lib/explainError.js` (44, friendly tracebacks),
`src/components/PenguinShadow.jsx` (watermark), `src/practice/general.jsx` (code exercises in lessons also
use `runPython`), `src/lib/quizSession.js` (IDE test runs fire Commissar `quizStart/quizWin/quizLose/desert`),
`server.py` `/api/execute-code`, `/api/run-code`, `sandbox_preamble.py`.

## 2. Inventory of features

### 2.1 Layout (three resizable panels + bottom console)
- Course strip (l.2991): "Class N of M" title, Previous/Next class buttons.
- Left panel (l.3093, width 280, drag wall l.3392): chapter tree with problems, README entry, "Class
  Exercises (n)" list, new-chapter generator (l.3156), mode switcher, evaluation badge (l.3372).
- Center (l.3414): tab bar (exercise file, README.md Theory), XP + "Tier" chip, Hide mentor, Kit tools,
  Open lesson exercises; problem statement bar with "#n", Review Mentor Briefing button and a fake 3-step
  path "Theory First > Formulate Invariant > Verify Solution"; main canvas; bottom console with
  **Console** and **Variable Inspector** tabs (resizable, drag wall l.3715).
- Right panel (l.3851, width 340, drag wall l.3829): Socratic Mentor chat with briefings and guided
  action pills (l.3892).
- Sizes live in local state, not persisted. Widths are fixed pixels.

### 2.2 Problem types (render branches in `renderInteractiveCanvas`, l.2409)
| Branch | Type values | Mode | What it does |
| --- | --- | --- | --- |
| A | `slot_plugin`, `logic_problem` | math | drop an option into a formula slot |
| B | `block_builder` | math | order proof/derivation steps |
| C | `slot_plugin`, `syntax_problem`, `logic_problem` | code | fill a code slot (drag, paste, click) |
| D | `block_builder` | code | assemble code blocks, real indentation |
| E | `question` | both | multiple-choice concept quiz (`handleSelectQuizChoice`) |
| F | `code`, `code_blank`, `code_partial` | code | freeform editor + Wasm run + tests |
Each branch is a hundreds-of-lines JSX block with inline styles; branches A/C and B/D are near duplicates.

### 2.3 Editor
- A bare `<textarea>` (l.2917), monospace 13px. No syntax highlighting there, no line numbers, no
  auto-indent, no Tab handling, no bracket matching, no undo grouping, no autocomplete, single file only.
- Separate hand-written tokenizer components (`PythonToken` l.828, `HighlightedLine` l.861) are used for
  read-only highlighted code in plug-in/block branches, not for the editor.
- Buttons: Blank Canvas, Reset Starter. `starter_code` / `code_blank` / `code_partial` decide the start.

### 2.4 Running code
- `handleRunInPyodideKernel(testMode)` (l.2234) builds one script: `code + test_code + memory snippet +
  "__ALL_TESTS_PASSED__"` marker, runs it via `runPython` (Pyodide 0.26.4 loaded from jsdelivr in a Web
  Worker, 8 s timeout, 60 s first run, ~10 MB download, worker killed on timeout).
- Worker locks `fetch`, `XMLHttpRequest`, `importScripts`, sockets; only the Pyodide CDN is allowed.
- Pass = marker present in output; +100 XP once per problem (`reportXp('ide_solved')`).
- Friendly error text via `explainError` using line offsets of the concatenated script.
- Server-side runner `/api/execute-code` still exists (subprocess sandbox with PEP 578 hook); disabled when
  `SCIEDU_AUTH=1`. The IDE UI does not use it any more (only Wasm), so it is likely dead for the IDE.
- Kernel status badge says "Python 3.12 Ready" (hard-coded wording; Pyodide 0.26 is Python 3.12).

### 2.4.1 Variable Inspector
`VariableInspector` (l.518, exported): the run appends a snippet that dumps `locals()` as JSON
(`__MEM_TRACE__...`), parsed from stdout. Shows type, repr, sequence items. Breaks if user code prints
the marker, redefines names, or runs long (snippet is part of the timed script). Only top-level names.

### 2.5 Mentor (Socratic tutor)
- `sendMentorQuery` (l.2324) -> `/api/tutor-chat`; `deliverProblemBriefing` (l.1227) -> `/api/tutor-brief`.
  Chat history filtered per problem (`problemKey`). Rules: theory first, leading question, no spoilers.
- Does not get the editor selection or the last run output as structured context (only what the client
  string-builds; verify).

### 2.6 Generation and uploads (client side orchestration)
`handleGenerate` (`/api/generate-curriculum`), `handleMakeHarder` (`/api/make-harder`),
`handleGenerateNewChapter` (`/api/generate-chapter`), `handleGenerateProblem` (`/api/generate-problem`),
`handleMultiFileUpload` (`/api/upload-multimodal`). The left panel now says materials belong in My courses,
so part of this is legacy. `injectProblemIntoCurriculum` (l.1905) merges generated problems into state.

### 2.7 Voiceover ("lecture")
`handleGenerateVoiceover` (l.1594) -> `/api/elevenlabs-voiceover`, browser speech fallback
(l.1571), and **a direct browser call to api.elevenlabs.io using a key typed into the UI and stored in
`localStorage` (`andedu_elevenlabs_key`, l.1176, l.1646)**. See risk R9.

### 2.8 Gamification and persistence
`totalXp` (+100 per solved), "Tier" (`currentLevel`), completion map, `STORAGE_KEY 'andedu_studio_v5'`
local storage of curriculum/state, `reportXp` to the server engagement engine, Commissar quiz events.
The local XP counter and the server XP can disagree (local always +100; server pays once per day or ever).

### 2.9 Other
- `PenguinShadow` Linux watermark centered behind the editor, ~40% of the canvas.
- `MathFormula` / `InlineMathText` (l.721, l.788): a hand-rolled KaTeX wrapper with a word-token heuristic
  to decide if a string is math; separate from the shared `Md.jsx`. `VSCodeMarkdown` (l.913): a third
  markdown renderer for README. `findMatchingOption` (l.975): fuzzy matching of an answer to options.
- Styling: 242 inline `style={{}}` blocks, 280 `theme.*` reads (`src/theme.js`), almost no classes.
- 42 `useState`, 9 `useEffect` inside one component; most handlers are closures over all of it.
- Tests: **none for the IDE** (no test names it; server sandbox covered elsewhere).

## 3. Problems (ranked)

| # | Problem | Evidence | Effect |
| --- | --- | --- | --- |
| R1 | God component | 3,950 lines, 42 states, 17 handlers | unmaintainable, every change risks regression, nobody can test pieces |
| R2 | Editor is a textarea | l.2917 | no indent/Tab, no line numbers, no highlight, no completion; feels broken for a "code" tab |
| R3 | Run model is one concatenated script | l.2234 | tracebacks offset, tests share globals with user code, user can fake the pass marker (`print("__ALL_TESTS_PASSED__")`), no per-test results |
| R4 | No stdin, no packages | `pyodide.js` | `input()` fails; numpy/pandas not loadable though course says "Pandas DataFrames" (the screenshot problem needs pandas) |
| R5 | Styling system split | inline + `theme.js` vs `lab.css` tokens | skins (dark, Commissar) and layout fixes need per-element edits; mono display font leaked into buttons |
| R6 | Layout not responsive | fixed px widths, `minWidth` | mentor/side panels overflow in narrow windows, toolbar did not wrap |
| R7 | Prompt text unrendered | raw backticks / `$\text{}$` | partly patched with `MdInline`; math mode still has its own renderer |
| R8 | Three markdown/math renderers | `Md.jsx`, `MathFormula`, `VSCodeMarkdown` | inconsistent output |
| R9 | Client-side ElevenLabs key | l.1176, l.1646 | breaks the project rule "never a client key"; key in localStorage; bypasses server budget `SCIEDU_TTS_DAILY_CHARS` |
| R10 | Dead/duplicate paths | `/api/execute-code` unused by UI, legacy upload/generate controls, math mode duplicates `MathLab` | confusion, attack surface |
| R11 | Fake progress cues | "Theory First > Formulate Invariant > Verify" is static text; "Tier" and local XP are cosmetic | misleads students |
| R12 | Mixed concerns in state | persistence, generation, voice, chat, run in one place | impossible to cache or resume cleanly |
| R13 | Accessibility | divs with click handlers, drag-only interactions, color-only status, no focus order | keyboard and screen reader users blocked |
| R14 | Heavy first run | ~10 MB Pyodide from CDN each session | needs offline story (desktop app) and a visible loading state |
| R15 | Performance | all panels re-render on each keystroke (state in one component) | lag on long files |

## 4. Constraints that must stay true
- Code runs **in the browser worker only** with network blocked; never on the server when `SCIEDU_AUTH=1`.
- Answer keys/tests for kit practice stay server-side; IDE tests that ship in topic JSON are client-visible
  today (accepted for IDE only, but do not extend).
- Backend binds 127.0.0.1:8090; Vite proxies `/api`. No new always-on services.
- Spending guards apply (`SCIEDU_DAILY_MODEL_CALLS`, ElevenLabs budgets).
- Course workspace contract: `workspace: code` classes open here; `classNav` prev/next, `onOpenExercises`,
  `onOpenTools` props keep working. Topic JSON format in `AGENTS.md` unchanged.
- Light, dark, system and Commissar skins must work (tokens in `lab.css`).
- Quiz-session hooks (`quizSession.js`) and XP reporting (`reportXp('ide_solved')`) keep firing.
- Desktop app bundles root `*.py` only; frontend must build with `vite build`.
- `python3 -m unittest discover -s tests` (use `.venv`) stays green.

## 5. Questions the fixer must answer
1. Keep one IDE for both Python and Math, or move math tasks fully to `MathLab` and delete branches A/B?
2. Which editor: CodeMirror 6 (small, mobile friendly) or Monaco (heavy)? Must work offline in the desktop app.
3. Test model: keep appended asserts, or run tests in a second isolated Pyodide scope and return a
   structured result `{name, passed, expected, got}` per test (needs a topic-format extension; keep old
   format working)?
4. Packages: ship numpy/pandas via Pyodide `loadPackage` (large; cache in desktop app) or restrict
   problems to the standard library and rewrite pandas lessons?
5. `input()` support: pre-supplied stdin per problem, or interactive prompt?
6. Remove the client ElevenLabs path entirely (recommended) and keep only the server route?
7. Which generation controls remain in the IDE vs My courses?
8. What replaces the fake 3-step path: real status (read theory, attempt, tests pass)?

## 6. Suggested target structure (starting point)
`src/ide/`: `IdeShell.jsx` (layout), `useIdeSession.js` (state, persistence), `ProblemBar.jsx`, `Prompt.jsx`
(markdown + KaTeX), `CodeEditor.jsx`, `RunBar.jsx`, `TestResults.jsx`, `Console.jsx`, `VarInspector.jsx`,
`Mentor.jsx`, `Tree.jsx`, `problems/{SlotPlugin,BlockBuilder,Question,Freeform}.jsx`, `runner.js`
(worker protocol with per-test results), `ide.css` (tokens only). Math branches either move under
`src/ide/math/` or are removed.

## 7. Acceptance criteria
- Same behaviours as section 2 on every existing problem type, verified on the built-in curricula and on a
  generated course class (e.g. "Pandas DataFrames Diagnostic Assessment").
- Editor: line numbers, Python highlighting, Tab/auto-indent, undo, keyboard-only use.
- A solution cannot pass by printing a marker; each test reports separately with expected vs got.
- Window widths 900 to 2400 px: nothing clipped, mentor collapses to a drawer when narrow.
- All four skins readable; no inline color literals in new code.
- No file over ~400 lines; per-component smoke tests; existing Python tests still pass.
- Network stays blocked inside the worker (test it); no client-side API keys anywhere in the IDE.
- First-run Pyodide load shows progress and a clear offline error.

## 8. Rollout order
1. Characterise: add tests that snapshot current behaviour (run, pass, fail, timeout, upload to curriculum).
2. Extract runner and result protocol (R3, R4) behind the existing UI.
3. Extract components without visual change; move styles to `ide.css` (R1, R5, R6, R12).
4. New editor (R2), test results panel, responsive layout.
5. Remove dead paths (R9, R10, R11), math decision (Q1).
Each step its own PR, behaviour-preserving until step 4.
