# &.edu browser extension progress

- Mapped &.edu’s shared lesson prompt, Markdown/math renderer, and quiz engine for reuse without starting the backend.
- Inspected the public Gemini composer in Chromium without sending a message. The extension will use the visible composer and send button in a fresh chat, not a Gemini API key or private endpoint.
- Added lesson prompt extraction and validation for Markdown lessons, four-option quizzes, and optional static coding exercises. Generated code will never run inside the extension.
- Added the Gemini DOM adapter and the full-page studio. The studio runs in an extension-origin frame; displaying it does not send anything to Gemini.
- Implemented a local library, quiz grading, and a spot-the-bug exercise with line selection and a solution. **Show Gemini** returns to the native chat; the extension refuses to send into a chat with a draft or existing messages.
- Built the unpacked extension at `extension/dist`. Developer mode → **Load unpacked** in `chrome://extensions`; open a fresh Gemini chat and select **Open &.edu**.
- `npm run test:extension`: 8 passed. Targeted ESLint: 0 errors, 6 existing warnings in shared components.
- Chromium: verified the overlay and native-chat toggle on the public Gemini page, including a narrow viewport. An offline fixture verified one native send, streaming completion, safe rendering, quiz/coding grading, local persistence, draft protection, missing composer, malformed responses, and Stop waiting.
- Not yet verified: a signed-in request to the live Gemini model. No prompt was sent to Google during verification, and nothing was published.

## ChatGPT

- Inspected the public ChatGPT landing page. Its signed-out composer differs from the regular signed-in chat; lesson generation targets the signed-in chat and does not send from the signed-out form.
- Added a shared chat runner with separate ChatGPT and Gemini DOM adapters. The studio labels and native-chat toggle follow the current site. The same local lesson library works on both without copying prompts between them.
- Built the updated unpacked extension. All 9 extension tests pass, and targeted extension lint is clean.
- Chromium fixtures verified both providers send one prompt, capture the finished reply, and share saved lessons. ChatGPT fixture coverage also includes quiz/coding grading, draft and attachment protection, the signed-out form, existing threads, malformed output, and Stop waiting.
- Verified the overlay and native-chat toggle on public Gemini. The live ChatGPT tab in the extension browser stopped at a provider challenge; no challenge was bypassed and no live signed-in prompt was sent.

## Claude

- Inspected the public entry: `claude.ai/new` redirects to sign-in without an account. Used the [published Claude DOM observations](https://github.com/JoonJ14/ai-conversation-navigator/blob/main/DOM-REFERENCE.md#claude) for the signed-in composer, message, and streaming hooks.
- Added Claude to the existing browser extension. Generation starts in a fresh `/new` chat and uses the same lesson validation, grading, and local library as ChatGPT and Gemini.
- Built the unpacked extension at `extension/dist`. All 9 extension tests passed; targeted ESLint reported no issues.
- Brave fixtures verified generation and native-chat switching on all three providers, a shared library, and Claude streaming, quiz/coding grading, draft and attachment protection, existing-chat rejection, provider alerts, malformed replies, and Stop waiting.
- The live Claude chat requires sign-in. The isolated Brave session hit a provider challenge; no challenge was bypassed and no live prompt was sent.

## &.edu look

- The studio now uses the &.edu design system (`src/styles/lab.css`): black masthead with the gold ampersand, green sidebar of saved lessons, Plex type, square panels, and the same quiz styling as the app. The lesson form is a single chat-style box.
- `content.js` reads the chat site's background colour and light/dark theme each time the studio opens. The reading surface uses that colour, so opening &.edu keeps the page's tone.

## Manual mode

- Manual is the default: **Get prompt** shows three steps (copy the prompt, send it in the chat yourself, paste the reply back). Nothing is typed or read on the chat page. A reply copied with a sentence around the JSON is accepted.
- Auto mode is an opt-in per site. Turning it on opens a warning that it may break OpenAI's, Google's or Anthropic's terms and the account could be banned; it needs a checked acknowledgement, and a red notice stays under the form while it is on.

## &.edu features in the extension (0.4.0)

- Lessons now carry the full &.edu topic: key formulas, concept map, lesson, quiz, practice, flashcards, speed round, timeline and tutor tabs, rendered by the app's own components. The server's lesson prompt and subject extras (math, science, programming, history, language) are reused; `topic.js` ports the server's practice normalizers for the 20 types the browser grades by itself.
- Courses: a diagnostic quiz, a planned syllabus, then one class at a time written from the diagnostic and earlier quiz scores. A class quiz under 50% makes the next class easier; 90% or more makes it harder.
- Review: missed quiz questions return after 1, 3, 7, 14 and 30 days.
- Simulation tab: the chat designs a SimSpec (math widget or physics scene) from the app's format guide, played by the app's simulation player.
- Tutor and "Explain my answer" go through the same chat request (manual or auto).
- Not available without the &.edu server: running Python, drawing checks, recorded voices (the browser voice reads instead), roleplay, labelled diagrams, map pins, XP and streaks, and the second-model answer check.

## Faster manual mode

- **Paste reply** reads the clipboard inside the studio (permission `clipboardRead`) and builds the lesson in one click; if the browser blocks it, the reply box takes focus for Ctrl+V. Nothing on the chat page is touched.
- A new course asks for the diagnostic and the class plan in one prompt. Math, science and any-subject lessons ask for their simulation in the same reply.
- A lesson, course plan or class request stays pending in storage: closing the studio and opening it again shows the same prompt, so a reply copied later still lands in the right place. A resumed request always uses copy and paste, so auto mode never sends it twice.
