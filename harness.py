"""Connect AI: the student's own AI command-line tools ("harnesses") on this computer.

Each tool signs in with its own OAuth in the browser (Google, ChatGPT, GitHub, Anthropic Console). &.edu never sees,
stores or forwards a token. It only finds the tool, asks the tool whether it is signed in, opens the tool's own
sign-in command in a terminal window, and runs it for one text answer at a time, in an empty folder, with the
tool's file, shell, web and MCP tools turned off and the app's own keys removed from its environment.

Personal computers only. server.py turns all of this off when accounts are on (SCIEDU_AUTH or the desktop app's
accounts), because a personal plan is for its owner's own supervised use. Claude Code is used only with an
Anthropic Console (API billing) sign-in or ANTHROPIC_API_KEY: Anthropic does not allow other products to use a
Claude Pro/Max subscription. User guide: docs/CONNECT_AI.md.
"""
import asyncio
import json
import os
import shlex
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any, Dict, List, Optional

PROVIDERS: Dict[str, Dict[str, Any]] = {
    "agy": {
        "name": "Google Antigravity (agy)",
        "account": "Personal Google account (free, Google AI Plus or Pro, student plan)",
        "bins": ["agy"], "paths": ["/opt/homebrew/bin/agy", "~/.local/bin/agy"], "env_bin": "AGY_BIN",
        "login": ["agy"],  # the first interactive run opens Google sign-in, then the token sits in the OS keyring
        "status": None,
        "install": {"mac": "curl -fsSL https://antigravity.google/cli/install.sh | bash",
                    "linux": "curl -fsSL https://antigravity.google/cli/install.sh | bash",
                    "windows": "irm https://antigravity.google/cli/install.ps1 | iex"},
        "docs": "https://antigravity.google/docs/install/?tab=cli",
        "note": "Use a personal Google account: school Google Workspace accounts do not include Antigravity. "
                "After signing in, type /exit or close the window.",
        "edits_lessons": True,
    },
    "codex": {
        "name": "OpenAI Codex CLI",
        "account": "ChatGPT account (Sign in with ChatGPT) or an OpenAI API key",
        "bins": ["codex"], "paths": ["/opt/homebrew/bin/codex", "~/.local/bin/codex"], "env_bin": "CODEX_BIN",
        "login": ["codex", "login"],
        "status": ["codex", "login", "status"],
        "install": {"mac": "npm install -g @openai/codex", "linux": "npm install -g @openai/codex",
                    "windows": "npm install -g @openai/codex"},
        "docs": "https://learn.chatgpt.com/docs/codex/cli",
        "note": "",
        "edits_lessons": False,
    },
    "copilot": {
        "name": "GitHub Copilot CLI",
        "account": "GitHub account with Copilot (free for verified students through GitHub Education)",
        "bins": ["copilot"], "paths": ["/opt/homebrew/bin/copilot", "~/.local/bin/copilot"], "env_bin": "COPILOT_BIN",
        "login": ["copilot", "login"],
        "status": None,
        "install": {"mac": "brew install --cask copilot-cli", "linux": "npm install -g @github/copilot",
                    "windows": "winget install GitHub.Copilot"},
        "docs": "https://docs.github.com/en/copilot/how-tos/set-up/install-copilot-cli",
        "note": "Needs Node.js 22 or later when installed with npm.",
        "edits_lessons": False,
    },
    "claude": {
        "name": "Claude Code (Anthropic Console)",
        "account": "Anthropic Console account (pay per use) or ANTHROPIC_API_KEY",
        "bins": ["claude"], "paths": ["/opt/homebrew/bin/claude", "~/.local/bin/claude", "~/.claude/local/claude"],
        "env_bin": "CLAUDE_BIN",
        "login": ["claude", "auth", "login", "--console"],
        "status": ["claude", "auth", "status", "--json"],
        "install": {"mac": "curl -fsSL https://claude.ai/install.sh | bash",
                    "linux": "curl -fsSL https://claude.ai/install.sh | bash",
                    "windows": "irm https://claude.ai/install.ps1 | iex"},
        "docs": "https://code.claude.com/docs/en/setup",
        "note": "Anthropic does not allow other apps to use a Claude Pro or Max subscription, so &.edu uses Claude Code "
                "only when it is signed in with an Anthropic Console account (API billing) or ANTHROPIC_API_KEY.",
        "edits_lessons": False,
    },
}

# The app's own secrets never reach a harness process (a prompt-injected tool could otherwise print them).
SECRET_ENV = {"api_KEY", "GEMINI_API_KEY", "GOOGLE_API_KEY", "ELEVENLABS_API_KEY", "ELEVEN_LABS_API_KEY", "XI_API_KEY",
              "ANDEDU_TOKEN"}
STATUS_TIMEOUT = 15
MAX_PROMPT_CHARS = 60_000


def platform_key() -> str:
    return "mac" if sys.platform == "darwin" else "windows" if sys.platform.startswith("win") else "linux"


def find_bin(pid: str) -> Optional[str]:
    spec = PROVIDERS[pid]
    custom = os.environ.get(spec["env_bin"])
    if custom and Path(custom).exists():
        return custom
    for name in spec["bins"]:
        found = shutil.which(name)
        if found:
            return found
    for p in spec["paths"] + [str(Path(d) / n) for d in extra_bin_dirs() for n in spec["bins"]]:
        path = Path(p).expanduser()
        if path.exists():
            return str(path)
    return None


# Where installers put the tools. The desktop app starts its server with a bare PATH, so look here too, and give
# the tool a PATH with them (npm-installed tools start with "#!/usr/bin/env node").
EXTRA_BIN_DIRS = ["/opt/homebrew/bin", "/usr/local/bin", "~/.local/bin", "~/.npm-global/bin", "~/.volta/bin",
                  "~/.bun/bin", "~/.claude/local"]


def extra_bin_dirs() -> List[str]:
    return [str(Path(d).expanduser()) for d in EXTRA_BIN_DIRS]


def child_env(tool_path: Optional[str] = None) -> Dict[str, str]:
    env = {k: v for k, v in os.environ.items() if k not in SECRET_ENV and not k.startswith("SCIEDU_")}
    dirs = ([str(Path(tool_path).parent)] if tool_path else []) + env.get("PATH", "").split(os.pathsep) + extra_bin_dirs()
    env["PATH"] = os.pathsep.join(dict.fromkeys(d for d in dirs if d))
    return env


def _argv(pid: str, cmd: List[str]) -> Optional[List[str]]:
    """A fixed command with its first word replaced by the tool's absolute path."""
    path = find_bin(pid)
    return [path] + cmd[1:] if path else None


def login_command(pid: str) -> str:
    """What a person types in a terminal to sign in (shown in the app and in the guide)."""
    return shlex.join(PROVIDERS[pid]["login"])


def parse_status(pid: str, code: int, out: str) -> Dict[str, Any]:
    """signedIn: True | False | None (the tool has no status command); usable: &.edu may run it."""
    text = (out or "").strip()
    if pid == "codex":
        signed = code == 0 and "logged in" in text.lower() and "not logged in" not in text.lower()
        return {"signedIn": signed, "usable": signed, "detail": text.splitlines()[-1][:160] if text else ""}
    if pid == "claude":
        try:
            data = json.loads(text[text.find("{"):]) if "{" in text else {}
        except json.JSONDecodeError:
            data = {}
        if not data.get("loggedIn"):
            if os.environ.get("ANTHROPIC_API_KEY"):
                return {"signedIn": True, "usable": True, "detail": "Using ANTHROPIC_API_KEY"}
            return {"signedIn": False, "usable": False, "detail": "Not signed in"}
        method = str(data.get("authMethod") or "").lower()
        provider = str(data.get("apiProvider") or "firstParty")
        # allow-list: Console / API key, or a cloud provider's own billing. A subscription (claude.ai, setup-token
        # OAuth) or anything unknown is not used.
        usable = "console" in method or "api" in method or provider.lower() in ("bedrock", "vertex", "foundry")
        detail = ("Signed in with an Anthropic Console account" if usable else
                  "Signed in with a Claude subscription. Anthropic does not allow other apps to use it: "
                  "sign in with an Anthropic Console account instead (Sign in below).")
        return {"signedIn": True, "usable": usable, "detail": detail}
    return {"signedIn": None, "usable": True, "detail": "Checked the first time the assistant uses it"}


async def _run(argv: List[str], stdin: Optional[str] = None, timeout: float = STATUS_TIMEOUT,
               cwd: Optional[str] = None) -> Dict[str, Any]:
    try:
        proc = await asyncio.create_subprocess_exec(
            *argv, cwd=cwd, env=child_env(argv[0]),
            stdin=asyncio.subprocess.PIPE if stdin is not None else asyncio.subprocess.DEVNULL,
            stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.STDOUT)
    except OSError as e:
        return {"code": -1, "out": str(e)}
    try:
        out, _ = await asyncio.wait_for(proc.communicate(stdin.encode() if stdin is not None else None), timeout=timeout)
    except asyncio.TimeoutError:
        proc.kill()
        return {"code": -1, "out": "timed out"}
    return {"code": proc.returncode, "out": out.decode("utf-8", errors="replace")}


async def status(pid: str) -> Dict[str, Any]:
    spec = PROVIDERS[pid]
    path = find_bin(pid)
    base = {"id": pid, "name": spec["name"], "account": spec["account"], "installed": bool(path),
            "loginCommand": login_command(pid), "install": spec["install"].get(platform_key()),
            "docs": spec["docs"], "note": spec["note"], "editsLessons": spec["edits_lessons"]}
    if not path:
        return {**base, "signedIn": False, "usable": False, "detail": "Not installed"}
    if not spec["status"]:
        return {**base, **parse_status(pid, 0, "")}
    res = await _run(_argv(pid, spec["status"]))
    return {**base, **parse_status(pid, res["code"], res["out"])}


def run_argv(pid: str, prompt: str, workdir: str) -> Optional[List[str]]:
    """Text-only runs: no file, shell, web or MCP tools, nothing saved, in an empty folder. The prompt goes in on
    stdin (or as --prompt=..., which can't be read as a flag), never through a shell."""
    path = find_bin(pid)
    if not path:
        return None
    if pid == "codex":
        return [path, "exec", "--sandbox", "read-only", "--skip-git-repo-check", "--ephemeral", "--ignore-user-config",
                "--ignore-rules", "--color", "never", "-C", workdir,
                "--output-last-message", str(Path(workdir) / "reply.txt"), "-"]
    if pid == "copilot":
        if sys.platform.startswith("win") and Path(path).suffix.lower() in (".cmd", ".bat"):
            return None  # cmd.exe would re-parse the prompt argument; the winget install is a real .exe
        return [path, f"--prompt={prompt}", "-s", "--no-ask-user", "--deny-tool=shell", "--deny-tool=write",
                "--deny-tool=read", "--deny-tool=url", "--deny-tool=memory"]
    if pid == "claude":
        return [path, "-p", "--tools", "", "--disallowedTools", "mcp__*", "--strict-mcp-config",
                "--no-session-persistence", "--output-format", "text", "--permission-mode", "default"]
    return None


async def run_text(pid: str, prompt: str, timeout: float = 180) -> str:
    """One answer from a non-agy harness; "" when it is missing, not usable, fails or times out."""
    if pid not in PROVIDERS or pid == "agy":
        return ""
    st = await status(pid)
    if not st.get("usable"):
        return ""
    prompt = prompt[:MAX_PROMPT_CHARS]
    with tempfile.TemporaryDirectory(prefix="andedu-harness-") as workdir:
        argv = run_argv(pid, prompt, workdir)
        if not argv:
            return ""
        res = await _run(argv, stdin=None if pid == "copilot" else prompt, timeout=timeout, cwd=workdir)
        if res["code"] != 0:
            print(f"[HARNESS] {pid} exited {res['code']}: {res['out'][-300:]}")
            return ""
        reply_file = Path(workdir) / "reply.txt"
        if pid == "codex" and reply_file.exists():
            return reply_file.read_text(encoding="utf-8", errors="replace").strip()
        return res["out"].strip()


def open_login_terminal(pid: str) -> Dict[str, Any]:
    """Opens the tool's own sign-in in a new terminal window (the browser opens from there). The command is fixed
    per provider; nothing from the request reaches it. Returns {opened, command}; when no terminal can be opened the
    page shows the command to copy."""
    argv = _argv(pid, PROVIDERS[pid]["login"])
    command = login_command(pid)
    if not argv:
        return {"opened": False, "command": command}
    name = PROVIDERS[pid]["name"]
    line = shlex.join(argv)
    try:
        if sys.platform == "darwin":
            script = Path(tempfile.mkdtemp(prefix="andedu-signin-")) / f"sign-in-{pid}.command"
            script.write_text("#!/bin/bash\n"
                              f"echo {shlex.quote('&.edu: signing in to ' + name + '. A browser window opens; follow it.')}\n"
                              f"{line}\n"
                              "echo\necho 'Done. Go back to &.edu and press Check again.'\n"
                              "read -n 1 -s -r -p 'Press any key to close this window.'\n", encoding="utf-8")
            script.chmod(0o700)
            subprocess.Popen(["open", "-a", "Terminal", str(script)])
            return {"opened": True, "command": command}
        if sys.platform.startswith("win"):
            subprocess.Popen(["cmd", "/c", "start", "", "cmd", "/k", subprocess.list2cmdline(argv)])
            return {"opened": True, "command": command}
        inner = f"{line}; echo; echo 'Done. Go back to &.edu and press Check again.'; read -r -p 'Press Enter to close.'"
        for term in (["x-terminal-emulator", "-e"], ["gnome-terminal", "--"], ["konsole", "-e"], ["xterm", "-e"]):
            if shutil.which(term[0]):
                subprocess.Popen(term + ["bash", "-c", inner])
                return {"opened": True, "command": command}
    except OSError as e:
        print(f"[HARNESS] could not open a terminal for {pid}: {e}")
    return {"opened": False, "command": command}
