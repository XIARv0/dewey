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

## Tell Dewey about you (Questionnaire)

Open the **Questionnaire** screen. It asks about your life (about you, values, goals, health, family, money, home, work, routines, interests, voice and how you want to work with AI) and about each business you add (basics, strategy, offers, customers, brand, marketing, sales, clients, operations, team, finance, legal, and AI). Every question is optional. Answers save as you type in `_meta/questionnaire/progress.json`, so you can stop and come back at any time and pick up with **Continue where I left off**.

When you press **Create my folders and files**, Dewey shows you the list first. On Save it writes `core/personal/...` and `core/business/<business>/...` as plain Markdown, adds a short block to `core/soul.md`, and attaches the Cabinet Crew to each business. A file you edited yourself is never overwritten: the new version goes to the Review tray as a proposal. Sections about health, family, money and similar topics start as private (`private: true`) and stay on your device.

## Huey, Dewey and Louie

A new Dewey starts with three agents in one team, `cabinet-crew`: **Dewey** (Chief, keeps the files straight and designs workflows), **Huey** (plans and writes the daily brief) and **Louie** (drafts and makes things). None of them can see private notes until you allow it on the Agents screen. Edit or delete them like any other agent.

## Tools and templates

- `_tools/` has three read-only checks (`links.py`, `index.py`, `quotes.py`). See `_tools/CONTEXT.md`.
- `_templates/` has blank starters for stages, workflows and records.
- `skills/icm-architect/` is a pinned copy of a public skill that helps an agent design a workflow or tidy a folder. See `skills/icm-architect/PROVENANCE.md`.
- `workflows/weekly-review/` is a small worked example of a workflow. Delete it any time.

New files appear in a cabinet that is created fresh or imported from a new template. An existing cabinet keeps what it has, and only gains the Questionnaire screen.

## What travels

- Notes, skills, workflows, `AGENTS.md`, `_meta/`, `created/_index.jsonl`
- `_secrets/.env` travels with Dewey by the owner's choice, except in `blank-template`
- `.cache/` and `vendor/models/` never travel

## Sync tools

Exclude `.cache/`. Git also ignores `_secrets/.env` through `.gitignore`. Drive, Syncthing and similar tools copy whatever is in the folder, including `_secrets/.env`.

## Secrets

Secrets live in plain `_secrets/.env`. Anyone with a copy of Dewey can read them. Do not put keys in notes.

## Skill Builder and NVIDIA NIM

The **Skill Builder** tab helps you write a skill, then improve it from your own judgment. Outputs go to the Swipe Deck as cards. Confirm the good ones, reject the bad ones and say why. **Show what I have taught it** then sends a small change to the Review tray. Nothing changes until you approve it.

To use NVIDIA NIM, add `NVIDIA_API_KEY` on the Secrets screen, choose **NVIDIA NIM (cloud API)** in Settings, press **Test connection**, pick a model and save. A NIM container on your own PC is **NVIDIA NIM (container on this PC)**. See `_meta/questionnaire-howto.md` for the onboarding guide.
