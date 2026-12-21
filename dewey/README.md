# Dewey — Your AI File Cabinet

One folder. Markdown is the truth. Copy `dewey/` to any device.

## Open it

**Phone first**  
Open `dewey.html`. Use the bottom bar for Files, Note, and Search. Use More for Retire, folder, zip, and rebuild. The screen tabs open Created, Storage, Voice, Agents, Outside AI, Secrets, Deck, Onboarding, Review, Chat, and Settings.

**Windows, macOS, Linux**  
Double-click `dewey.html`. If the browser blocks local storage, Dewey runs in memory and asks you to export a `.dewey.zip` before closing.

For a more reliable open, serve this folder over localhost and open `dewey.html`. Then you can also use **Open folder** to keep the working copy on disk. When Dewey is served over http or https, the browser can add it to the home screen and open the page offline.

Mode B: run `python runtime/os.py` or the launchers in `runtime/`. That serves Dewey at `http://127.0.0.1:8765` and the page writes straight to the folder. MCP stdio is `python runtime/os.py --mcp`. Loopback MCP is `http://127.0.0.1:8765/mcp`. Command line: `python runtime/os.py check`, `index`, `search "query"`, `pack --profile backup --out backup.dewey.zip`, and `unpack backup.dewey.zip --into <empty-folder>`.

**Chromebook**  
Chrome: open `dewey.html`, then Open folder, or import a `.dewey.zip`.

**Android phone or tablet**  
Chrome: open `dewey.html`, import a `.dewey.zip`, export before closing if asked.

**iPhone / iPad**  
Safari: open `dewey.html`, import a zip from Files, export or share the zip. Directory picking is not available.

## What travels

- Notes, skills, workflows, `AGENTS.md`, `_meta/`, `created/_index.jsonl`
- `_secrets/.env` travels with Dewey by the owner's choice, except in `blank-template`
- `.cache/` and `vendor/models/` never travel

## Sync tools

Exclude `.cache/`. Git also ignores `_secrets/.env` through `.gitignore`. Drive, Syncthing and similar tools copy whatever is in the folder, including `_secrets/.env`.

## Secrets

Secrets live in plain `_secrets/.env`. Anyone with a copy of Dewey can read them. Do not put keys in notes.
