# Provenance — icm-architect

- Source: https://github.com/RinDig/icm-architect (MIT, Copyright (c) 2026 Jake Van Clief)
- Pinned commit: `8bc2f5610d3843b3ffa31a142effe6b6337fef3c` (2026-10-23)
- Copied byte for byte from that commit, without the `.git` folder. The upstream files in this folder are not edited. If you want to change one, copy it elsewhere first.
- `SKILL.md` sha256 (first 16): `c9b2e527558963d6`
- Licence: `LICENSE` in this folder, kept as published.

## How it fits Dewey

- The skill is written to the Agent Skills format. In Dewey it is a normal skill, so only the owner changes it, and agents write proposals into `_proposed/`.
- The skill says workspaces use `_tools/`, `_templates/`, `_shared/` and `AGENTS.md`. Dewey already has `AGENTS.md`, `_meta/` and `_proposed/`. Where the skill and Dewey's `AGENTS.md` disagree, Dewey's `AGENTS.md` wins (for example: Dewey keeps its inputs as plain paths in a `## Inputs` list and its "do not load" list under `## Do NOT load`, because `workflows` code reads that shape).
- `scripts/links.py`, `scripts/index.py` and `scripts/quotes.py` are also copied to `_tools/`. `scripts/viz.py` is only kept here, because it loads a chart library from the internet when you open its page.
