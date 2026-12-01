#!/usr/bin/env python3
"""Connect AI from a terminal (docs/CONNECT_AI.md): list the AI tools on this computer, run one's own sign-in, or pick
the one &.edu's assistant uses. Personal computers only.

  python3 scripts/connect_ai.py              status of every tool
  python3 scripts/connect_ai.py login agy    run agy's own sign-in here (agy | codex | copilot | claude)
  python3 scripts/connect_ai.py use codex    the assistant uses Codex (use none for Gemini only)
"""
import asyncio
import json
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import harness  # noqa: E402

STUDENT_NOTE = ("Students: claim the free Google AI student plan at https://gemini.google/students/ (sign in to agy with a\n"
                "personal Gmail, not a school account) or free Copilot through https://education.github.com/pack.\n"
                "Personal use only: never connect a tool on a shared server.\n")


def state_file() -> Path:
    return Path(os.environ.get("SCIEDU_CONTENT_DIR") or ROOT / "content") / "harness.json"


def show() -> int:
    print(STUDENT_NOTE)
    active = None
    if state_file().exists():
        active = json.loads(state_file().read_text(encoding="utf-8")).get("active")
    for pid in harness.PROVIDERS:
        st = asyncio.run(harness.status(pid))
        mark = "*" if pid == active else " "
        state = ("not installed" if not st["installed"] else "signed in" if st["signedIn"] else
                 "installed" if st["signedIn"] is None else "not signed in")
        print(f"{mark} {pid:8} {st['name']:34} {state}")
        if st["installed"] and not st["usable"] and st.get("detail"):
            print(f"           {st['detail']}")
        if not st["installed"]:
            print(f"           install: {st['install']}")
    print("\n* = the tool the assistant uses" if active else "\nThe assistant uses Gemini (choose a tool with: use <id>).")
    return 0


def login(pid: str) -> int:
    path = harness.find_bin(pid)
    if not path:
        print(f"{pid} is not installed. Install it with:\n  {harness.PROVIDERS[pid]['install'][harness.platform_key()]}")
        return 1
    print(f"Running {harness.login_command(pid)} - a browser window opens; follow it.")
    if harness.PROVIDERS[pid]["note"]:
        print(harness.PROVIDERS[pid]["note"])
    return subprocess.call([path] + harness.PROVIDERS[pid]["login"][1:])


def use(pid: str) -> int:
    choice = None if pid == "none" else pid
    state_file().parent.mkdir(parents=True, exist_ok=True)
    state_file().write_text(json.dumps({"active": choice}), encoding="utf-8")
    print(f"The assistant now uses {harness.PROVIDERS[choice]['name'] if choice else 'Gemini only'}. "
          "A running backend picks this up on its next message.")
    return 0


def main(argv) -> int:
    if not argv:
        return show()
    if len(argv) == 2 and argv[0] in ("login", "use") and (argv[1] in harness.PROVIDERS or (argv[0] == "use" and argv[1] == "none")):
        return login(argv[1]) if argv[0] == "login" else use(argv[1])
    print(__doc__)
    return 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
