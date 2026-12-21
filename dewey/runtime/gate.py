#!/usr/bin/env python3
"""Deterministic Dewey gate. Standard library only."""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path
from urllib.parse import urlparse


def words(text: str) -> list[str]:
    return [w for w in text.strip().split() if w]


def validate_schema(value, schema) -> bool:
    if not schema:
        return True
    t = schema.get("type")
    if t == "object":
        if not isinstance(value, dict):
            return False
        for key in schema.get("required") or []:
            if key not in value:
                return False
        for key, sub in (schema.get("properties") or {}).items():
            if key in value and not validate_schema(value[key], sub):
                return False
        return True
    if t == "array":
        if not isinstance(value, list):
            return False
        return all(validate_schema(v, schema.get("items") or {}) for v in value)
    if t == "string" and not isinstance(value, str):
        return False
    if t == "number" and not isinstance(value, (int, float)):
        return False
    if "enum" in schema and value not in schema["enum"]:
        return False
    if "pattern" in schema and not re.search(schema["pattern"], str(value)):
        return False
    return True


def run_check(check, output, ctx=None) -> bool:
    text = output or ""
    kind = check.get("type")
    if kind == "min_words":
        return len(words(text)) >= int(check["value"])
    if kind == "max_words":
        return len(words(text)) <= int(check["value"])
    if kind == "max_chars":
        return len(text) <= int(check["value"])
    if kind == "must_match":
        return re.search(check["pattern"], text) is not None
    if kind == "must_not_match":
        return re.search(check["pattern"], text) is None
    if kind == "banned_words":
        low = text.lower()
        return not any(str(w).lower() in low for w in check.get("list") or [])
    if kind == "required_sections":
        return all(s in text for s in check.get("list") or [])
    if kind == "links_resolve":
        for href in re.findall(r"\[[^\]]*\]\(([^)]+)\)", text):
            if href.startswith("http://") or href.startswith("https://"):
                parsed = urlparse(href)
                if not parsed.scheme or not parsed.netloc:
                    return False
            elif ctx and ctx.get("files") is not None and href not in ctx["files"] and not href.startswith("#"):
                return False
        return True
    if kind == "json_schema":
        try:
            return validate_schema(json.loads(text), check.get("schema"))
        except Exception:
            return False
    if kind == "no_secrets":
        return "-----BEGIN" not in text and "sk-" not in text
    if kind == "fence_clean":
        terms = (ctx or {}).get("fenced_terms") or []
        low = text.lower()
        return not any(str(t).lower() in low for t in terms)
    return False


def run_gate(cases, output, ctx=None):
    results = []
    ok_all = True
    for case in cases or []:
        for check in case.get("checks") or []:
            ok = run_check(check, output, ctx)
            results.append({"case": case.get("id"), "type": check.get("type"), "ok": ok})
            if not ok:
                ok_all = False
    return {"deterministic": "pass" if ok_all else "fail", "results": results}


def load_cases(skill_dir: Path):
    path = skill_dir / "test_cases.jsonl"
    cases = []
    if path.exists():
        for line in path.read_text(encoding="utf-8").splitlines():
            if line.strip():
                cases.append(json.loads(line))
    return cases


def main(argv: list[str]) -> int:
    if len(argv) < 2:
        print("usage: gate.py skills/<name> [--output file] [--held-back] | --check-all | --shared file", file=sys.stderr)
        return 2
    if argv[1] == "--shared":
        payload = json.loads(Path(argv[2]).read_text(encoding="utf-8"))
        print(json.dumps(run_gate(payload["cases"], payload["output"], payload.get("ctx"))))
        return 0
    skill = Path(argv[1])
    output = ""
    if "--output" in argv:
        output = Path(argv[argv.index("--output") + 1]).read_text(encoding="utf-8")
    result = run_gate(load_cases(skill), output)
    print(json.dumps(result))
    return 0 if result["deterministic"] == "pass" else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))
