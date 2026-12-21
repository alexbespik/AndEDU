<div align="center">

# &amp;.edu

**Turn your course materials into a course that adapts to you.**

Upload notes, slides or a problem set. &.edu places you with a short diagnostic, writes an ordered sequence
of classes, and rewrites the next class when a quiz shows you are struggling or bored.

![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue)
![React 19](https://img.shields.io/badge/React-19-61dafb)
![FastAPI](https://img.shields.io/badge/FastAPI-backend-009688)
![Gemini](https://img.shields.io/badge/Gemini-API-8e75b2)

<picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/home-dark.png"><img src="docs/images/home-light.png" alt="My courses: streak, daily XP goal, quests and the new course panel" width="900"></picture>

</div>

Started at &hacks (best Gemini API usage); continued from the original &EDU.

## Contents
- [What it does](#what-it-does)
- [Workspaces](#workspaces)
- [Quick start](#quick-start)
- [ChatGPT, Gemini, and Claude browser extension](#chatgpt-gemini-and-claude-browser-extension)
- [Use your own AI account (no API key)](#use-your-own-ai-account-no-api-key)
- [Desktop app (macOS and Linux, v0.3.0)](#desktop-app-macos-and-linux-v030)
- [Host it for a class or a university](#host-it-for-a-class-or-a-university)
- [For coding agents](#for-coding-agents)
- [Tests](#tests)
- [Where things are](#where-things-are)
- [Using it responsibly](#using-it-responsibly)
- [License](#license)

## What it does

```mermaid
flowchart LR
    A[Your materials<br/>notes · slides · problems] --> B[Diagnostic quiz]
    B --> C[Syllabus]
    C --> D[Class n<br/>lesson · simulation · quiz · practice]
    D --> E{Quiz score}
    E -- "under 50%" --> F[Next class rewritten<br/>easier, more support]
    E -- "90% or more" --> G[Next class rewritten<br/>harder]
    E -- otherwise --> H[Next class as planned]
    F --> D
    G --> D
    H --> D
```

- **Adaptive classes.** Each class has a lesson, a quiz, practice puzzles and often a simulation. Quiz results
  change the classes that come after it.
- **Checked answer keys.** A second model re-solves every diagnostic and class quiz. Each question is marked
  `verified`, `corrected`, `ambiguous` or `low-confidence`.
- **Course modes.** Learn a subject, prepare for an exam (`test_prep`), plan a whole semester (`semester`),
  work through your own problems step by step (`problem_sprint`), or continue a course with new materials.
- **Simulations as data.** Simulations are SimSpec v1 JSON (particles, graphs, math widgets, a chemistry kit).
  The browser runs them with its own small interpreter, so generated simulations never run as code.
- **Spaced review and streaks.** Every quiz question you miss comes back after 1, 3, 7, 14 and 30 days.
  XP, daily quests, badges and streak freezes are optional: Focus mode hides them.
- **Socratic tutor.** Gives short answers with one leading question, and never gives away answers to items
  you haven't tried yet.

## Workspaces

| | |
| --- | --- |
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/sim-dark.png"><img src="docs/images/sim-light.png" alt="Lab: rolling without slipping simulation" width="440"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/math-dark.png"><img src="docs/images/math-light.png" alt="Math: graphing with sliders" width="440"></picture> |
| **Lab**: physics and chemistry lessons, live simulations, quizzes, speed rounds and a tutor. | **Math**: graphing with sliders, a LaTeX notebook, checked practice and a simulation kit. |
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/language-dark.png"><img src="docs/images/language-light.png" alt="Languages: German A1-A2 learning path" width="440"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/code-dark.png"><img src="docs/images/code-light.png" alt="IDE: code slots and a Socratic mentor" width="440"></picture> |
| **Languages**: a path of units, listening and speaking drills, stories, dialogues and IPA. A German A1–A2 course is built in and works offline. | **IDE**: practice sets made from your materials, code slots, a console and a Socratic mentor. |
| <picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/history-dark.png"><img src="docs/images/history-light.png" alt="History workspace" width="440"></picture> | <picture><source media="(prefers-color-scheme: dark)" srcset="docs/images/advisor-dark.png"><img src="docs/images/advisor-light.png" alt="Course advisor: degree progress and planning cart" width="440"></picture> |
| **History**: a crisis simulator, primary sources, an offline map, figures to interview, daily games and a timeline. | **Advisor**: your course record, the catalog, readiness checks, and a planning cart for each term with a credit gauge and time conflicts. |

Screenshots follow your GitHub theme. The app itself has light, dark and system themes.

## Quick start

You need Python 3 and Node.js.

```bash
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
npm install

echo 'GEMINI_API_KEY=your-key' > .env   # api_KEY also works
# or an OpenAI (ChatGPT) or Anthropic (Claude) API key instead:
# echo 'OPENAI_API_KEY=sk-...' > .env       echo 'ANTHROPIC_API_KEY=sk-ant-...' > .env

scripts/start.sh   # backend on 127.0.0.1:8090, app on http://localhost:5173
```

Sign in with a name, choose **New course**, add files and a goal.

Any one key works: Gemini, OpenAI or Anthropic. With more than one in `.env`, `SCIEDU_PROVIDER=gemini|openai|anthropic`
picks one; `SCIEDU_OPENAI_MODELS` / `SCIEDU_ANTHROPIC_MODELS` replace the built-in model lists. In the desktop app each
account pastes its own key, and the app tells the provider from the key. With OpenAI and Anthropic, fact checks use the
provider's own web search instead of Google Search; everything else (lessons, quizzes, tutor, drawing checks, uploads)
works the same.

No API key? Sign in with an AI account you already have instead (see the next section).

## ChatGPT, Gemini, and Claude browser extension

The unpacked extension brings &.edu to a [ChatGPT](https://chatgpt.com/), [Gemini](https://gemini.google.com/app)
or [Claude](https://claude.ai/new) subscription, with no API key and no local server: lessons with key formulas, a concept
map, quiz, practice, flashcards, speed round, timeline, simulation and tutor; adaptive courses (diagnostic, planned classes,
easier or harder next class from your quiz score); and spaced review of missed questions.
Run `npm run extension:build` (Node.js and `python3` required). Open `chrome://extensions` in Chrome or
`brave://extensions` in Brave, enable **Developer mode**, and click **Load unpacked** to select `extension/dist`.
After rebuilding, click **Reload** on its card and refresh the chat tab.

Sign in to the provider and click **&.edu** at the bottom right. **Manual** mode (the default) shows each prompt to
copy into the chat yourself; **Paste reply** brings the answer back. **Auto** mode types the prompt and reads the reply
for you; it may break the provider's terms of use and can get the account banned, so it opens a warning first.

Your goal and notes are sent as chat text to the provider; don’t include confidential material.
Lessons, courses and quiz progress stay in this browser profile. The extension does not read credentials or run generated code.
Running Python, drawing checks, recorded voices, XP and the second-model answer check need the full app.
Details, development notes and what a chat site can detect: [extension/README.md](extension/README.md).

## Use your own AI account (no API key)

> [!TIP]
> **Students:** claim the free Google AI student plan at [gemini.google/students](https://gemini.google/students/)
> (until Dec 31, 2026; use a personal Gmail, not your school account), or free GitHub Copilot through
> [GitHub Education](https://education.github.com/pack). Then connect it below.

&.edu can run the AI tools on your own computer, each signed in with its own browser sign-in (OAuth):
**Google Antigravity** (`agy`), **OpenAI Codex CLI**, **GitHub Copilot CLI**, and **Claude Code** (Anthropic Console
accounts only). Open the account menu, choose **Connect AI…**, press **Sign in** on a tool, then pick it. &.edu never
sees your token. From a terminal: `python3 scripts/connect_ai.py`.

This is for **personal use on your own computer only**: plans belong to one person, so Connect AI is off on shared
servers. The full guide, with each company's rules: [`docs/CONNECT_AI.md`](docs/CONNECT_AI.md).

> [!NOTE]
> After you change backend code, restart the backend. A server that is already running keeps the old code.

<details>
<summary>Optional <code>.env</code> settings</summary>

| Variable | Effect |
| --- | --- |
| `SCIEDU_PLANNER_MODELS` | Models for the diagnostic, the syllabus and answer checking (bigger), comma-separated |
| `SCIEDU_LESSON_MODELS` | Models for lessons, quizzes and practice (lighter) |
| `SCIEDU_GROUNDED_CHECKS=0` | Turn off Google Search grounding when answer keys are checked |
| `SCIEDU_DAILY_MODEL_CALLS` | Gemini requests per day across all features (default 400) |
| `SCIEDU_ELEVENLABS=1` | ElevenLabs audio in Languages and narration (needs a server key; daily character budgets apply) |
| `AGY_CLI=1` | Route the in-app assistant through the Antigravity CLI (same as `SCIEDU_HARNESS=agy`) |
| `SCIEDU_HARNESS` | `agy`, `codex`, `copilot` or `claude`: the tool the assistant uses ([`docs/CONNECT_AI.md`](docs/CONNECT_AI.md)); the Connect AI dialog overrides it |
| `SCIEDU_HARNESS_DAILY_RUNS` | Runs per day for Codex, Copilot or Claude Code (default 100) |

</details>

## Desktop app (macOS and Linux, v0.3.0)
An early desktop build for your own computer: one app with its own Python inside, so nothing else needs installing.
macOS 12 or later has one build for Apple Silicon (`arm64`) and one for Intel Macs (`x64`); Linux has `x64` and `arm64`
builds (see [Linux](#linux) below). Windows is not supported.
Download from the [v0.3.0 release](https://github.com/alexbespik/AndEDU/releases/tag/v0.3.0).

**First launch (macOS).** The app has no Apple Developer ID signature yet, so macOS blocks it the first time.
1. Unzip `SciEdu-Studio-0.3.0-<arch>.zip` and move **SciEdu Studio** to Applications.
2. Open it once. When macOS says it cannot verify the developer, go to System Settings > Privacy & Security
   and choose **Open Anyway**.
3. Any account can **Sign in with your AI account** instead of pasting a key: Connect AI opens the tool's own browser
   sign-in (ChatGPT through Codex, Gemini through Antigravity, GitHub Copilot, or Claude Code with a Console sign-in).
   Each account chooses its own tool; a tool's sign-in belongs to the computer's user. Otherwise choose **Fast mode** or **Checked mode**, then your AI provider: Google Gemini, OpenAI (ChatGPT) or Anthropic
   (Claude). Fast mode skips the second AI check of quiz answers and web-search fact checks. A free Gemini key works
   for generation in Fast mode; the offline library works even without a key. Checked mode uses a paid key; it can
   take longer, and search depends on the provider's availability and quota. Get a key at
   [aistudio.google.com/apikey](https://aistudio.google.com/apikey), [platform.openai.com/api-keys](https://platform.openai.com/api-keys)
   or [console.anthropic.com/settings/keys](https://console.anthropic.com/settings/keys).
   Each account's key is encrypted on this computer. Change the mode, replace the key, or remove it later from
   the account menu > **AI key settings…**.

**Where things are.** Your data: `~/Library/Application Support/SciEdu Studio/` on macOS, `~/.config/SciEdu Studio/` on Linux (`content/` holds lessons and the
database, `logs/backend.log` the server log, `secrets/` the encrypted key). Deleting that folder resets the app.
The app's server listens only on `127.0.0.1` (a port from 38090-38190, kept between launches). **Connect AI** works in the
desktop app for every account (account menu > Sign in with your AI account): sign in to agy, Codex, Copilot or Claude Code
(Console) with each tool's own browser sign-in, and use it without an API key. Each account chooses its own tool or keeps
its own Gemini, OpenAI or Anthropic key. ElevenLabs audio and the MCP server are off in the desktop app. The IDE's code runner runs your code with your own
user permissions, as it does in the web version. The window's content security policy still allows `eval`, which the in-browser
Python runner (Pyodide) needs.

### Linux
Needs glibc 2.28 or later (Ubuntu 20.04, Debian 10, Fedora 29, RHEL 8 or newer). Two downloads per architecture:
an AppImage (`SciEdu-Studio-0.3.0-linux-x86_64.AppImage`, `...-linux-arm64.AppImage`) and a tar.gz
(`SciEdu-Studio-0.3.0-linux-x64.tar.gz`, `...-linux-arm64.tar.gz`). The Linux builds are made on a Mac and have not yet been
tried on a real Linux desktop; reports are welcome.
- **AppImage:** `chmod +x SciEdu-Studio-0.3.0-linux-x86_64.AppImage`, then run it. It uses the static AppImage runtime,
  so `libfuse2` is not needed; where FUSE is missing entirely (some containers), run it with `--appimage-extract-and-run`.
- **tar.gz:** unpack it and run `./sciedu-studio`.
- **API key:** stored with the system keyring (GNOME Keyring or KWallet, through Electron `safeStorage`). Without one
  the app refuses to save the key instead of keeping it in a weakly encrypted file; the library lessons and offline
  units still work. If the wrong keyring is picked, start the app with `--password-store=gnome-libsecret` (or `kwallet6`).
- **Ubuntu 23.10 and later** block the unprivileged user namespaces Chromium's sandbox uses, so the app quits at start
  with a `chrome-sandbox` message. Keep the sandbox and pick one fix: for the tar.gz, make the helper setuid root once
  (`sudo chown root:root chrome-sandbox && sudo chmod 4755 chrome-sandbox` in the unpacked folder), or, for either
  download, add an AppArmor profile that allows `userns` for the app's path, e.g. `/etc/apparmor.d/sciedu-studio`:
  ```
  abi <abi/4.0>,
  include <tunables/global>
  profile sciedu-studio /home/*/Applications/SciEdu-Studio*/sciedu-studio flags=(unconfined) {
    userns,
    include if exists <local/sciedu-studio>
  }
  ```
  (adjust the path; an AppImage runs from a `/tmp/.mount_*` folder, so the tar.gz is easier), then
  `sudo apparmor_parser -r /etc/apparmor.d/sciedu-studio`. `--no-sandbox` also starts it but turns the sandbox off; avoid
  switching the system-wide `kernel.apparmor_restrict_unprivileged_userns` setting.

**Build it** (on a Mac, from a clean checkout):
```bash
npm install
npm run desktop:stage      # frontend build, bundled Python 3.14 (checksum-pinned) + locked wheels for every target
                           # (mac-arm64 mac-x64 linux-x64 linux-arm64; pass some of them to stage fewer)
npm run desktop:dist       # dist-electron/SciEdu-Studio-0.3.0-{arm64,x64}.{dmg,zip}
npm run desktop:dist:linux # dist-electron/SciEdu-Studio-0.3.0-linux-{x86_64,arm64}.AppImage, -linux-{x64,arm64}.tar.gz
npm run desktop:dev        # or: run the shell against the repo's .venv (data in ~/Library/Application Support/andedu-lab, not seeded)
```
Locks: `desktop/requirements-<target>.lock` (`uv pip compile ... --generate-hashes`; Linux wheels are manylinux_2_28 or
older); the Intel Mac build pins `cryptography==48.0.1` (`desktop/constraints-mac-x64.txt`) because newer versions ship no
Intel macOS wheel. Design notes:
[`ARCHITECTURE.md`](ARCHITECTURE.md) section 5.4.

## Host it for a class or a university

The server refuses to start without accounts when other machines can reach it.

```bash
cp .env.example .env                        # fill in the Gemini key; SCIEDU_DOMAIN for HTTPS
cp Caddyfile.example Caddyfile
docker compose --profile tls up -d --build  # app + Caddy (automatic HTTPS on 80/443)
```

Put the domain in `SCIEDU_ALLOWED_HOSTS` in `docker-compose.yml`. Without `--profile tls` the app listens on
127.0.0.1:8090 only, so only the server itself can reach it.

Without Docker:

```bash
npm run build
SCIEDU_AUTH=1 SCIEDU_HOST=0.0.0.0 SCIEDU_ALLOWED_HOSTS=lab.example.edu python server.py
```

The backend serves the built app and the API on one port (8090). Data lives in `content/` (the SQLite
database, lessons and notes), or in the folder `SCIEDU_CONTENT_DIR` names.

## For coding agents

Agents can add lessons, quizzes, practice and simulations without touching frontend code. Every change is
validated and appears live in the UI.

- **MCP server:** [`mcp_server.py`](mcp_server.py) has no dependencies and talks to the running backend.
  Register it from the repo root:
  ```bash
  claude mcp add andedu -- python3 "$PWD/mcp_server.py"
  ```
- **CLI:** `python3 scripts/agent_add_topic.py --template` prints a starter topic, `--file topic.json` saves
  one, and `--sim-guide` prints the simulation format.
- **Contract:** [`AGENTS.md`](AGENTS.md) describes the topic JSON, SimSpec, practice types and every endpoint.

## Tests

```bash
.venv/bin/python -m unittest discover -s tests -v
```

The tests use a temporary data folder and make no Gemini or ElevenLabs calls.

## Where things are

| Path | What |
| --- | --- |
| `server.py` | FastAPI backend: courses, generation jobs, adaptation, answer checking, agent tools |
| `db.py` | SQLite: accounts, courses, classes, lessons, quiz attempts |
| `simspec.py`, `chemspec.py` | Validators for generated simulations |
| `engage.py` | XP, streaks, quests, badges, spaced review |
| `advisor*.py` | Course advisor, catalog, planning cart |
| `mcp_server.py`, `mcp_tools_*.py` | MCP tools for agents |
| `src/` | React app; `src/styles/lab.css` is the design system (light, dark, system) |
| `tests/` | Regression tests |
| `docs/` | Architecture notes and the original agent task specs |

[`PROJECT_GUIDE.md`](PROJECT_GUIDE.md) describes the earlier SciEdu Studio version and is kept for history.

## Using it responsibly

- **Honor codes:** problem sprints explain your own problems step by step. For graded work you must follow your
  school's honor code and your instructor's rules on outside help.
- **People:** History figures and roleplay partners are historical figures who have died, or fictional and generic
  characters. Impersonating real living people is not allowed.
- **Class schedules:** term section data (CRNs, meeting times, seats) is not included. If you run an instance, obtain
  it yourself by legitimate means and load it with `advisor.upsert_sections(rows)` (format in
  [`PRIVACY_AND_DEPLOYMENT.md`](PRIVACY_AND_DEPLOYMENT.md)).

## License

Copyright (C) 2026 Oleksii Besporochnyi. Licensed under the GNU Affero General Public License v3.0
([`LICENSE`](LICENSE)): you may use, change and share it, and anyone who runs a changed version as a network
service must offer its source to its users.

Contributions are accepted under the [Contributor License Agreement](CLA.md): contributors keep their copyright
and allow the project to be offered under other licenses as well. See [`CONTRIBUTING.md`](CONTRIBUTING.md).
