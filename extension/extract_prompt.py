"""Copy the static course prompts into the extension bundle; don't start or import the backend."""

import ast
import json
import sys
from pathlib import Path
from string import Formatter
from typing import cast

ROOT = Path(__file__).resolve().parent.parent
TEMPLATES = {"class": "CLASS_PROMPT", "diagnostic": "DIAGNOSTIC_PROMPT", "syllabus": "SYLLABUS_PROMPT",
             "mathPractice": "MATH_PRACTICE_PROMPT"}
EXTRAS = ("math", "code", "lab", "history", "language")


def parts(template: str) -> list[tuple[str, str | None]]:
    """The template as (literal, field) pairs; {{ and }} come back as single braces."""
    out: list[tuple[str, str | None]] = []
    for literal, field, format_spec, conversion in Formatter().parse(template):
        if format_spec or conversion:
            raise ValueError(f"Unsupported prompt field format: {field}")
        out.append((literal, field))
    return out


def export_prompt() -> dict[str, object]:
    source = ROOT / "server.py"
    wanted = {*TEMPLATES.values(), "DATA_NOTICE", "WORKSPACE_EXTRAS", "TUTOR_RULES", "ASSISTANT_STYLES"}
    nodes = {
        node.targets[0].id: node.value
        for node in ast.parse(source.read_text(encoding="utf-8")).body
        if isinstance(node, ast.Assign) and len(node.targets) == 1
        and isinstance(node.targets[0], ast.Name) and node.targets[0].id in wanted
    }
    extras = cast(dict[str, str], ast.literal_eval(nodes["WORKSPACE_EXTRAS"]))
    # simspec is standard library only (no server import): its format guides teach the model the SimSpec shape
    sys.path.insert(0, str(ROOT))
    import simspec  # noqa: E402

    return {
        "templates": {name: parts(cast(str, ast.literal_eval(nodes[const]))) for name, const in TEMPLATES.items()},
        "notice": cast(str, ast.literal_eval(nodes["DATA_NOTICE"])),
        "tutorRules": cast(str, ast.literal_eval(nodes["TUTOR_RULES"])),
        "styles": cast(dict[str, str], ast.literal_eval(nodes["ASSISTANT_STYLES"])),
        "extras": {name: extras[name] for name in EXTRAS},
        "simGuide": cast(str, simspec.SPEC_GUIDE),
        "mathGuide": cast(str, simspec.MATH_GUIDE),
    }


if __name__ == "__main__":
    print(json.dumps(export_prompt()))
