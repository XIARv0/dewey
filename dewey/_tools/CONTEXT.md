# _tools/

One job: small checks the owner or an agent can run on this folder. Standard-library Python 3 only. Nothing here runs by itself and nothing here changes a note.

Run from the Dewey folder (the one that holds `AGENTS.md`):

| Command | What it does |
|---|---|
| `python -I _tools/links.py --skip icm-architect` | lists every relative link and every `## Inputs` path that does not resolve; exit 1 if any (`--skip icm-architect` leaves out the pinned skill, whose sample templates contain placeholder links) |
| `python -I _tools/index.py FOLDER ...` | writes `_index.md` in each folder named, built from the notes in it (never edit `_index.md` by hand) |
| `python -I _tools/quotes.py` | for knowledge built from transcripts: fails any quote not found word for word in its raw source |

These are unmodified copies of the scripts in `skills/icm-architect/scripts/` (see `skills/icm-architect/PROVENANCE.md`). The drawing script `viz.py` is not copied here because its page loads a library from the internet.
