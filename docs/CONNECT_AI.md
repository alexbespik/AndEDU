# Connect your own AI account (no API key needed)

> [!IMPORTANT]
> **Students: get the free plan first, then sign in.**
> - **Google, for Antigravity (agy, recommended):** college students aged 18 or older can claim a free year of a
>   Google AI plan at [gemini.google/students](https://gemini.google/students/) until **December 31, 2026**. The page
>   currently names **Google AI Plus**. Google asks for a payment method, and the plan renews as a paid plan after a
>   year unless you cancel it. Antigravity also works on the free Google tier, with a quota that refreshes each week.
>   Sign in with a **personal Gmail account**. School Google Workspace accounts do not include Antigravity.
> - **GitHub, for Copilot CLI:** verified students get GitHub Copilot free through
>   [GitHub Education](https://education.github.com/pack). Verify with your school email or proof of enrollment.
> - Offers change. Check each page before you rely on it.

&.edu can use the AI tools you already have on your own computer instead of a Gemini API key. Each tool signs you
in through its own browser page (OAuth). &.edu never sees your password or token. It only:

1. finds the tool on this computer and asks it whether you are signed in,
2. opens the tool's own sign-in command in a terminal window when you press **Sign in**,
3. sends the tool one question at a time. Each run happens in an empty folder with the tool's file, shell, web and
   MCP tools turned off, and without the app's own keys in its environment.

| Tool | Sign in with | What it does in &.edu |
| --- | --- | --- |
| **Google Antigravity** (`agy`) | Personal Google account | Runs the assistant and can write lessons. Every draft is checked by `page-guard` and validated before it is saved. It also backs up course generation. |
| **OpenAI Codex CLI** (`codex`) | ChatGPT account, or an OpenAI API key | Runs the assistant (text only) and backs up course generation |
| **GitHub Copilot CLI** (`copilot`) | GitHub account with Copilot | Runs the assistant (text only) and backs up course generation |
| **Claude Code** (`claude`) | **Anthropic Console account (API billing) only** | Runs the assistant (text only) and backs up course generation |

## Personal use only: read this before you connect

- **Only on your own computer, only for yourself.** A Google, ChatGPT or GitHub plan belongs to one person.
  Don't share a sign-in, and never connect a tool on a server that other people use. &.edu enforces this: Connect AI
  is off on a server with accounts (`SCIEDU_AUTH=1`). In the desktop app every account may connect a tool and chooses
  its own; a tool's sign-in is kept for the computer's user, so accounts that choose the same tool share it.
- **Claude:** Anthropic does not allow other apps to use a Claude Pro or Max subscription. &.edu therefore uses Claude
  Code only when it is signed in with an **Anthropic Console** account (pay per use) or has `ANTHROPIC_API_KEY` set.
  If you are signed in with a Claude subscription, the card says so and &.edu does not use it.
- **Google Antigravity:** Antigravity's terms come from Google's Terms of Service
  ([antigravity.google/terms](https://antigravity.google/terms)). &.edu runs `agy` only for your own supervised work:
  one run at a time, at most `AGY_DAILY_RUNS` (15) runs a day, and never with accounts on.
- **Each company's terms apply to its own tool.** Read them. If a company changes its rules, follow the new rules.
- Daily caps protect your plan's quota: `AGY_DAILY_RUNS` (default 15) for agy, and `SCIEDU_HARNESS_DAILY_RUNS`
  (default 100) for the other tools. When a tool is capped, busy or fails, the Gemini key answers instead, if you
  have one.

## Step by step

### 1. Run &.edu on your computer
Follow the [Quick start](../README.md#quick-start). You can leave out the Gemini key line if you will use a connected tool.

**Desktop app (0.3.0 and later):** every account can sign in with an AI account: **Sign in with your AI account** on the
first-launch key card, or the same item in the account menu. Each account chooses its own tool. The tools sign in as
your computer user, so accounts on the same computer that choose the same tool use the same sign-in; an account can
still use its own Gemini, OpenAI or Anthropic key instead.

### 2. Install one tool
Copy one command into a terminal. The Connect AI dialog shows the right command for your system.

| Tool | macOS / Linux | Windows (PowerShell) |
| --- | --- | --- |
| Antigravity | `curl -fsSL https://antigravity.google/cli/install.sh \| bash` | `irm https://antigravity.google/cli/install.ps1 \| iex` |
| Codex | `npm install -g @openai/codex` | `npm install -g @openai/codex` |
| Copilot | `brew install --cask copilot-cli` or `npm install -g @github/copilot` (Node 22+) | `winget install GitHub.Copilot` |
| Claude Code | `curl -fsSL https://claude.ai/install.sh \| bash` | `irm https://claude.ai/install.ps1 \| iex` |

Official pages: [Antigravity](https://antigravity.google/docs/install/?tab=cli),
[Codex](https://learn.chatgpt.com/docs/codex/cli),
[Copilot CLI](https://docs.github.com/en/copilot/how-tos/set-up/install-copilot-cli),
[Claude Code](https://code.claude.com/docs/en/setup).

### 3. Sign in from the app
1. Open the account menu (your name, top right), then **Connect AI (agy, Codex, Copilot)…**.
2. On the tool's card, press **Sign in**. A terminal window opens and runs the tool's own sign-in:

   | Tool | Command it runs | What you do |
   | --- | --- | --- |
   | Antigravity | `agy` | Choose **Google OAuth** and sign in with your personal Google account in the browser. Then type `/exit`. |
   | Codex | `codex login` | Choose **Sign in with ChatGPT** in the browser. |
   | Copilot | `copilot login` | Approve the device in the browser with your GitHub account. |
   | Claude Code | `claude auth login --console` | Sign in to the Anthropic **Console** (not claude.ai). |

3. Back in &.edu, press **Check again**. The card should say **Signed in** (Antigravity and Copilot say
   **Installed**, because they have no status command; their first answer confirms the sign-in).
4. Pick the tool with the round button on its card. The assistant's header now names it.

If no terminal window opens (for example on a Linux system without a terminal emulator), the card shows the command:
run it yourself in any terminal, then press **Check again**.

### Without the browser app: the terminal helper
```bash
python3 scripts/connect_ai.py            # which tools are installed and signed in
python3 scripts/connect_ai.py login agy  # run a tool's own sign-in here in this terminal
python3 scripts/connect_ai.py use agy    # pick the tool the assistant uses (none = Gemini only)
```
You can also set `SCIEDU_HARNESS=agy` (or `codex`, `copilot`, `claude`) in `.env`. A choice made in the app or
with `use` takes priority. `AGY_CLI=1` still works and means `SCIEDU_HARNESS=agy`.

## What works without a Gemini key
- **The assistant** answers through the connected tool.
- **Course and class generation:** the steps that ask for structured JSON go to the connected tool when there is no
  Gemini key, or when Gemini fails.
- Features that need Gemini itself stay off without a key. These include reading photos and scanned PDFs,
  spoken narration, drawing checks, and fact checks grounded in Google Search. The library lessons and the offline German and history units
  work with neither a key nor a tool.

## Troubleshooting
| Problem | Fix |
| --- | --- |
| "Not installed" but you installed it | Open a new terminal and restart the backend, so the server can find the tool on `PATH`. Or set `AGY_BIN`, `CODEX_BIN`, `COPILOT_BIN` or `CLAUDE_BIN` to the tool's full path. |
| Claude: "Signed in with a Claude subscription" | Press **Sign in again**, which runs `claude auth login --console`, or set `ANTHROPIC_API_KEY`. |
| Antigravity keeps sending you to the browser | Run `agy` once in a terminal and finish the sign-in there. Headless runs use the saved sign-in. |
| The assistant still says "Powered by Gemini" | The tool is capped for today, busy, or failed. See the backend log (`[HARNESS]` or `[AGY RUNNER]` lines). |
| Connect AI is missing from the menu | On a server with accounts (`SCIEDU_AUTH=1`) it is off by design. In the desktop app every account has it. |
| Desktop app: "Not installed" | The app looks in `/opt/homebrew/bin`, `/usr/local/bin`, `~/.local/bin`, `~/.npm-global/bin`, `~/.volta/bin` and `~/.bun/bin`. A tool installed elsewhere isn't found yet. |
