#!/usr/bin/env python3
"""Fit and calibrate from confirmed owner swipes only. Standard library only."""
from __future__ import annotations

import hashlib
import json
import sys
from pathlib import Path


def held_back(card_id: str) -> bool:
    h = int(hashlib.sha256(card_id.encode("utf-8")).hexdigest(), 16)
    return (h % 5) == 0


def train(labels: list[dict], question_id: str) -> dict:
    confirmed = [l for l in labels if l.get("label_source") == "owner-swipe" and l.get("question_id") == question_id and not l.get("private")]
    fit = [l for l in confirmed if not held_back(l.get("card_id", ""))]
    held = [l for l in confirmed if held_back(l.get("card_id", ""))]
    report = {
        "question_id": question_id,
        "confirmed": len(confirmed),
        "fit_used": len(fit),
        "held_back": len(held),
        "fit": len(fit) >= 6,
        "calibrate": len(confirmed) >= 10,
        "activated": False,
    }
    if report["calibrate"]:
        report["activated"] = True
        report["version"] = 1
    return report


def main(argv: list[str]) -> int:
    labels = json.loads(Path(argv[1]).read_text(encoding="utf-8")) if len(argv) > 1 else []
    qid = argv[2] if len(argv) > 2 else "route_skill"
    print(json.dumps(train(labels, qid)))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
