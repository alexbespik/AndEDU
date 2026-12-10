# What a chat site can detect, and what the extension does about it

Auto mode acts on the chat page for the student: it types the prompt, presses Send and reads the reply. ChatGPT, Gemini
and Claude can see that, and their terms restrict automated access. This file lists every way a site can notice or
stop auto mode, and the fix for each.

**Rule for every fix: never hide the automation.** The extension does not imitate a person, disguise its traffic, get
past a challenge, or route around a limit. A fix may make auto mode more reliable, stop it sooner, or send the student
to manual mode. It never makes auto mode harder to see. Manual mode involves no automation on the chat page: the student
pastes, sends and copies, and the studio only reads its own clipboard.

This is not legal advice. Whether a provider allows a tool like this is that provider's decision.

## 1. Signals that show a request was automated

These stay as they are. Each row says why, and what a student can do instead.

| Signal | Where it comes from | What we do |
|---|---|---|
| Typing events not made by a person (`isTrusted: false`) | `chat.js` inserts the prompt with `execCommand('insertText')` or an `InputEvent` | Leave as is. Making them look trusted needs the debugger API or OS-level input, which is disguise. Use manual mode. |
| Send pressed by a script (`button.click()`, no pointer movement) | `chat.js` | Leave as is. Same reason. |
| The whole prompt appears at once and Send follows immediately | `chat.js` | Leave as is. No fake typing speed or random delays. |
| A long, fixed prompt format (`BROWSER STUDIO OUTPUT`, a request ID, `<<<LABEL` fences) | `lesson.js`, `course.js`, `asks.js` | Leave as is. The format is how a reply gets matched to its request. It looks the same in manual mode, where pasting text a tool wrote is ordinary chat use. |
| Extension on the page: an `<andedu-chat>` element, a full-page frame, `studio.html` listed as web-accessible | `content.js`, `manifest.json` | Leave as is. The shadow root and frame keep the page's CSS out of the studio; they are not there to hide it. |
| Many new chats with large prompts in a short time | Student use | Already capped: one request per click and one at a time (`content.js` refuses a second). Planned: a per-day auto cap (section 3). |
| Unusual request patterns on the provider's servers | The provider's own logs | Out of the extension's reach. |

## 2. Ways a site stops or breaks auto mode

Each of these is reliability or safety work, never evasion.

| Problem | How it shows up | Fix |
|---|---|---|
| The site changes its page (composer, Send, Stop, message or streaming markers) | `NO_COMPOSER`, `NO_SEND`, `REPLY_TIMEOUT`, or the wrong reply captured | Keep the selectors in `providers.js`, with a fixture test per site in `chat.test.js`. **Planned:** a check before sending that finds exactly one composer, one Send button and the message list, and otherwise says "this site changed; use copy and paste". Always fail closed. |
| The editor ignores inserted text (ProseMirror, Quill) | `INPUT_CHANGED`: the composer text differs from the prompt | Already compares the composer text with the prompt and stops. Offer **Copy and paste instead** (built). No trusted-input injection. |
| Send stays disabled after the text is inserted | `NO_SEND` | Stop and offer manual mode (built). |
| A challenge page or "verify you are human" box | Composer missing, or a dialog | Stop and tell the student to finish it themselves in the chat. Never solve, skip or retry around it. **Planned:** name the challenge in the error instead of the generic "prompt box not available". |
| Signed out, or the signed-out landing form | `NO_COMPOSER`; ChatGPT's signed-out composer is excluded on purpose | Stop and ask the student to sign in. |
| A usage cap or rate limit ("You've reached your limit") | `providerNeedsAttention` matches the alert | Stop; no automatic retry. Show the site's message and suggest coming back later or using manual mode. |
| A dialog or modal (cookies, upgrade, new features) | `providerNeedsAttention` sees an open dialog | Stop and show the chat. Never close the site's dialogs. |
| The chat already has a draft, an attachment or earlier messages | `DRAFT`, `NOT_EMPTY` | Refuse to send (built). Only a new, empty chat is used, so nothing the student wrote is overwritten. |
| The conversation changes mid-reply (another tab, a regenerate) | `OTHER_CHAT` | Stop (built). |
| The reply never finishes, or stops streaming partway | `REPLY_TIMEOUT` after 180 s, or `NO_LESSON` | Stop and keep the reply visible in the chat. **Planned:** if the chat already shows a finished reply, offer **Paste reply** with the request still open. |
| The site renders the JSON without its code fence, or adds a sentence around it | — | `findEnvelope` accepts a fenced block, a bare object, or an object inside text (built). |
| The tab is in the background and its timers slow down | Late completion, timeouts | Keep the chat tab open; the studio shows the wait. No keep-alive tricks. |
| Clipboard blocked by the site's frame policy (manual mode) | **Paste reply** cannot read | Focus the reply box for Ctrl+V (built). |

## 3. Planned work

1. **Selector health check** before every auto send, plus clearer errors ("site changed", "challenge", "signed out",
   "usage limit"), each with **Copy and paste instead**.
2. **Per-day auto cap**, stored per site (default 20 requests), shown next to the Auto switch. It protects the student's
   usage limits and keeps the extension a convenience, not a bulk tool. Not a disguise: requests are not spread out or
   randomised.
3. **Resume after a timeout**: keep the request open so a reply that finished later can be pasted.
4. **Fixture refresh**: when a site changes, add the new page shape to `chat.test.js` before changing `providers.js`.
5. **Clear wording**: the warning screen and this file state that auto mode can be seen and may break the terms.

## 4. Won't build

- Trusted input through the `debugger` permission, `chrome.input`, native messaging or OS-level automation, when its
  purpose is to look human.
- Simulated typing, random delays, cursor movement or other fake human behaviour.
- Rewording or randomising the prompt format so it isn't recognised.
- Hiding the extension's element, frame or files from the page.
- Solving or skipping challenges, switching accounts, or retrying around limits.

For automation a provider allows, use its official API, which is what the full &.edu app does.
