# Dewey build log

## Phase 1: Core folder, database, app shell

Date: Monday 21 December 2026, 3:43 PM Eastern Time.

Commands:

- `node scripts/make-template.js`
- `node scripts/build.js`
- `node scripts/size-check.js`
- `node tests/p1.js`
- `node tests/p1-browser.js`
- `node tests/p1-flow.js`

Result: all Phase 1 acceptance tests passed.

| ID | Result | Notes |
|---|---|---|
| P1-01 | pass | shipped folder 2,671,330 bytes (2.548 MB), under 5 MB |
| P1-02 | pass | content files UTF-8 text |
| P1-03 | pass | CLAUDE.md and GEMINI.md are regular pointer files; no symlinks |
| P1-04 | pass | reserved names, trailing dot, non-ASCII, case collision, length |
| P1-05 | pass | SQLite WASM 3.55.0 FTS5 `bm25()` |
| P1-06 | pass | exact term ranks first |
| P1-07 | pass | `"`, `*`, `(`, `NEAR`, `OR` queries do not throw |
| P1-08 | pass | int8 dequantization error 0.0038; dims mismatch refused |
| P1-09 | pass | exact cosine matches reference order |
| P1-10 | pass | RRF k=60 matches hand-computed scores |
| P1-11 | pass | BM25-only note when no embedding model |
| P1-12 | pass | one-note edit rechunks only that note; move keeps hash |
| P1-13 | pass | model switch marks chunks stale; old vectors kept until replaced |
| P1-14 | pass | rebuild restores the same search hit |
| P1-15 | pass | zip export/import hashes match |
| P1-16 | pass | flipped byte rejected |
| P1-17 | pass | `../`, absolute, drive letter, case collision, oversized note, missing manifest rejected |
| P1-18 | pass | `.cache/` and `vendor/models/` excluded from export |
| P1-19 | pass | Chrome served origin used OPFS; note survived reload |
| P1-20 | pass | `file://` open loaded the database (IndexedDB working copy) |

Main flow in Chrome: open `dewey.html`, edit `core/notes/welcome.md`, save, search the new token, hit the same note.

## Phase 2: Decision-model-first AI engine, privacy and secrets

Date: Monday 21 December 2026, 3:56 PM Eastern Time.

Commands:

- `node tests/p2.js`

Result: all Phase 2 acceptance tests passed.

| ID | Result | Notes |
|---|---|---|
| P2-01 | pass | provider presets configurable; failures reported |
| P2-01a | pass | decision backends report test results |
| P2-01b | pass | invalid answers rejected |
| P2-01c | pass | fallback to rules |
| P2-01d | pass | meta_route and route_skill decisions |
| P2-01e | pass | flags force ask |
| P2-01f | pass | private skipped cloud Jev |
| P2-02 | pass | schema rejects invalid payloads |
| P2-03 | pass | bands |
| P2-04 | pass | high risk never proceed |
| P2-05 | pass | decision logged |
| P2-06 | pass | private request rerouted |
| P2-07 | pass | private chunk skipped |
| P2-08 | pass | intake stopped |
| P2-09 | pass | dotenv round trip |
| P2-09a | pass | placeholders only |
| P2-10 | pass | scrubbed |
| P2-11 | pass | quoted wrapper holds |
| P2-12 | pass | worker ledger recorded |
| P2-13 | pass | only configured hosts and loopback |

## Phase 3: Workflows, gate, quarantine, evals

Date: Monday 21 December 2026, 3:56 PM Eastern Time.

Commands:

- `node tests/p3.js`

Result: all Phase 3 acceptance tests passed.

| ID | Result | Notes |
|---|---|---|
| P3-01 | pass | 10 isolated run folders |
| P3-02 | pass | contract loaded 4 inputs |
| P3-03 | pass | do_not_load skipped |
| P3-04 | pass | missing input reported |
| P3-05 | pass | budget stop |
| P3-06 | pass | later stage stale |
| P3-07 | pass | JS and Python gate agree |
| P3-08 | pass | deterministic fail wins |
| P3-09 | pass | same model refused |
| P3-10 | pass | calibration thresholds |
| P3-11 | pass | eval locked |
| P3-12 | pass | proposals only |
| P3-13 | pass | quarantine |
| P3-14 | pass | protected-write |
| P3-15 | pass | outside change flagged |
| P3-16 | pass | ask card waits then swipe |
| P3-17 | pass | touch gestures |
| P3-18 | pass | keyboard |
| P3-19 | pass | reject without choice creates no label |
| P3-20 | pass | only confirmed owner labels |
| P3-21 | pass | undo keeps history |

## Phase 4: Merge, travel packs, fences, onboarding

Date: Monday 21 December 2026, 3:56 PM Eastern Time.

Commands:

- `node tests/p4.js`

Result: all Phase 4 acceptance tests passed.

| ID | Result | Notes |
|---|---|---|
| P4-01 | pass | one-side change copied |
| P4-02 | pass | auto-merge |
| P4-03 | pass | keep both |
| P4-04 | pass | clock unused |
| P4-05 | pass | restored delete |
| P4-06 | pass | archive move |
| P4-07 | pass | no base keep both |
| P4-08 | pass | lock held and stale reported |
| P4-09 | pass | fence retrieval |
| P4-10 | pass | fenced term found |
| P4-11 | pass | profiles |
| P4-11a | pass | export includes .env notice |
| P4-11b | pass | gitignore excludes .env |
| P4-11c | pass | .env merge keeps conflict comment |
| P4-11d | pass | union of swipe lines |
| P4-12 | pass | one-business fence refuse |
| P4-13 | pass | secret scan hits |
| P4-14 | pass | proposals only |
| P4-15 | pass | save only on Save |
| P4-16 | pass | dictation unavailable message; typing still works |

## Phase 5: Mode B and cross-device verification

Date: Monday 21 December 2026, 3:56 PM Eastern Time.

Commands:

- `node tests/p5.js`

Result: P5-* and X-01 passed. X-02 through X-07 recorded as not tested.

| ID | Result | Notes |
|---|---|---|
| P5-01 | pass | stdlib imports |
| P5-02 | pass | bound via 127.0.0.1 request |
| P5-03 | pass | 401, 403, 403, 200 |
| P5-04 | pass | stale write 409 |
| P5-05 | pass | path escape 400 |
| P5-06 | pass | proxy 403 |
| P5-07 | pass | privacy 403 |
| P5-08 | pass | secret names only |
| P5-09 | pass | outside edit visible |
| P5-10 | pass | decision_train fit/calibrate |
| P5-11 | pass | calibration threshold 10 |
| P5-12 | pass | Jev export source confirmed non-private |
| X-01 | pass | Windows Mode B open/list/read |
| X-02 | not tested | macOS device class not run |
| X-03 | not tested | Linux device class not run |
| X-04 | not tested | Chromebook not run |
| X-05 | not tested | Android not run |
| X-06 | not tested | iPhone/iPad Safari not run |
| X-07 | not tested | Firefox/Safari desktop not run |

## Phase 6: created/ and the Universal Storage Layer

Date: Monday 21 December 2026, 3:56 PM Eastern Time.

Commands:

- `node tests/p6.js`

Result: all Phase 6 acceptance tests passed.

| ID | Result | Notes |
|---|---|---|
| S-01 | pass | created tree |
| S-02 | pass | deliverable in created/notes; run pointer recorded |
| S-03 | pass | catalog line fields |
| S-04 | pass | catalog search including external location |
| S-05 | pass | catalog travels without heavy created files |
| S-06 | pass | catalog union; Needs your eye on conflicting last lines |
| S-07 | pass | agent zone |
| S-08 | pass | secret scan and fence stop created writes |
| S-09 | pass | suffixed name and supersedes |
| S-10 | pass | routing |
| S-11 | pass | internal offline |
| S-12 | pass | quota banner |
| S-13 | pass | external local folder ops |
| S-14 | pass | folder handle ops |
| S-15 | pass | iOS storage offers |
| S-16 | pass | no device paths in settings |
| S-17 | pass | S3 SigV4 |
| S-18 | pass | WebDAV |
| S-19 | pass | custom REST |
| S-20 | pass | OAuth PKCE mock for Drive, OneDrive, Dropbox |
| S-21 | pass | rclone optional and not bundled |
| S-22 | pass | test() probe and failing-step reasons |
| S-23 | pass | pending-upload then retry |
| S-24 | pass | private deliverable kept internal; local allowed; override recorded |
| S-25 | pass | size report |
| S-26 | pass | catalog in profiles; heavy files switch |
| S-27 | pass | no storage keys in settings or catalog |

## Phase 7: Pluggable voice layer

Date: Monday 21 December 2026, 3:56 PM Eastern Time.

Commands:

- `node tests/p7.js`

Result: all Phase 7 acceptance tests passed.

| ID | Result | Notes |
|---|---|---|
| V-01 | pass | TTS and STT interfaces |
| V-02 | pass | global settings use secret placeholders |
| V-03 | pass | skill override wins over agent, agent over global |
| V-04 | pass | ElevenLabs mock test phrase |
| V-05 | pass | Fish Audio mock |
| V-06 | pass | OpenAI-compatible speech |
| V-07 | pass | custom REST TTS |
| V-08 | pass | browser system voice and unavailable message |
| V-09 | pass | Mode B OS voice available / not available |
| V-10 | pass | local hosted TTS |
| V-11 | pass | cloud STT fixture transcript |
| V-12 | pass | custom REST STT |
| V-13 | pass | browser STT vendor notice |
| V-14 | pass | local hosted STT |
| V-15 | pass | in-browser models off by default |
| V-16 | pass | voice keys stay out of settings and voices.json |
| V-17 | pass | fallback to system voice |
| V-18 | pass | private TTS stays local or muted |
| V-19 | pass | private STT stays local; typing still works |
| V-20 | pass | saved clip in created/audio; private clip kept internal |

## Phase 8: Agent roster, nested teams and multi-business org chart

Date: Monday 21 December 2026, 3:56 PM Eastern Time.

Commands:

- `node tests/p8.js`

Result: all Phase 8 acceptance tests passed.

| ID | Result | Notes |
|---|---|---|
| A-01 | pass | agent.md fields round-trip, unknown keys kept |
| A-02 | pass | confirm-before-save; nothing written without Save |
| A-03 | pass | roster protection |
| A-04 | pass | agent LLM settings and tier fallback |
| A-05 | pass | decision override / inherit |
| A-06 | pass | agent voice and muted |
| A-07 | pass | skill allow-list |
| A-08 | pass | created categories |
| A-09 | pass | privacy clearance |
| A-10 | pass | nested teams, Chiefs, standalone agents |
| A-11 | pass | org chart data |
| A-12 | pass | talk to any node |
| A-13 | pass | reusable team loads only the active business |
| A-14 | pass | shared content only when allowed |
| A-15 | pass | unattached team refused |
| A-16 | pass | explicit secret mapping |
| A-17 | pass | convention lookup |
| A-18 | pass | no shared fallback by default |
| A-19 | pass | allowed shared fallback |
| A-20 | pass | no cross-business credentials |
| A-21 | pass | delegate_to options and review card |
| A-22 | pass | cycles and depth |
| A-23 | pass | shared budget and fence on brief |
| A-24 | pass | private tree blocked; no self-approval; trace recorded |

## Phase 9: Connecting outside AIs

Date: Monday 21 December 2026, 3:56 PM Eastern Time.

Commands:

- `node tests/p9.js`

Result: all Phase 9 acceptance tests passed.

| ID | Result | Notes |
|---|---|---|
| E-01 | pass | AGENTS.md discovery and write boundaries |
| E-02 | pass | MCP stdio initialize, ping, tools/list, tools/call |
| E-03 | pass | loopback HTTP MCP with bearer token |
| E-04 | pass | missing token, revoked token, foreign Origin, non-loopback Host refused |
| E-05 | pass | MCP stdlib only; P5 still passes |
| E-06 | pass | seven tools; dewey_decide absent when disallowed |
| E-07 | pass | search notes and catalog |
| E-08 | pass | dewey_read blocks secrets and .cache |
| E-09 | pass | business fence and private hard-stop |
| E-10 | pass | roster |
| E-11 | pass | created list including external items |
| E-12 | pass | access levels |
| E-13 | pass | save created; secret and fence stop |
| E-14 | pass | propose edit leaves core/ unchanged |
| E-15 | pass | decide returns answer, band, and no label |
| E-16 | pass | policy file defaults and allow_private rule |
| E-17 | pass | context brief budget and pack strips private and .env |
| E-18 | pass | import routes deliverables, proposals, secret hits; audit log |

## Mobile-first layout

Date: Monday 21 December 2026, 3:56 PM Eastern Time.

Commands:

- `node scripts/build.js`
- `node tests/mobile-flow.js`

Result: phone width 390 and desktop width 1280 both opened Dewey, saved an edit to `core/notes/welcome.md`, and found the new token in search. Theme colors stayed `--bg #f4efe6`, `--accent #8b3a2a`, `--ink #1d2430`.

Shipped folder after rebuild: 2,912,684 bytes (2.778 MB), under 5 MB.

## Horizontal overflow fix

Date: Monday 21 December 2026, 3:59 PM Eastern Time.

Commands:

- `node scripts/build.js`
- `node tests/overflow-flow.js`
- `node tests/mobile-flow.js`

Cause: the screen tab row used `overflow-x: auto` and nowrap buttons. At 390px the row was 549px wide, so Agents and Outside AI sat past the viewport and the strip showed a horizontal scrollbar.

Change: screen tabs wrap onto a second row. Long paths, results, and code wrap. Grid columns can shrink. Theme colors and the mobile-first layout stayed.

Result: Chrome at 390 and 1280 opened Dewey, switched Files, Note, and Search, opened More and the other screens, and found no horizontal scrollbar and no clipped screen tabs. Edit, save, and search still passed.

## Plan screens still required after the engine tests

Date: Monday 21 December 2026, 4:03 PM Eastern Time.

Commands:

- `node scripts/build.js`
- `node tests/screens-flow.js`
- `node tests/overflow-flow.js`
- `node tests/mobile-flow.js`

The earlier phase tests covered the engines. The shipped app still needed the plan screens that those tests did not open. Added Secrets, Swipe Deck, Onboarding, Review tray, Chat, and Settings, and filled Storage, Voice, Agents, and Outside AI with the plan controls.

Result: Chrome at 390 and 1280 opened every screen, saved a secret name, drafted and saved an agent, built an outside-AI brief, confirmed an onboarding draft, edited and saved a note, and searched the new token. No horizontal scrollbar. Theme colors stayed.

Still not tested, because this Windows machine does not have the device, client, or software: X-02 through X-07, a real Google Drive / OneDrive / Dropbox OAuth client, rclone, live voice API keys, and VegaML.

## Mode B live folder, CLI, and remaining plan screens

Date: Monday 21 December 2026, 4:15 PM Eastern Time.

Commands:

- `node scripts/build.js`
- `node tests/p5.js`
- `node tests/p9.js`
- `python dewey/runtime/os.py search cabinet`
- `python dewey/runtime/os.py pack --profile backup --out %TEMP%\dewey-backup-test.dewey.zip`
- `node tests/screens-flow.js`
- `node tests/overflow-flow.js`
- `node tests/modeb-flow.js`

Finished without user secrets or extra installs: Mode B page store and polling, CLI `check` / `index` / `search` / `pack` / `unpack`, export profile card with the `.env` notice, bring-back proposals, review approve/skip, Needs your eye, outside-AI policy save, chat through the decision path, internal storage test, and Mode B OS voice / roster / train endpoints that report when VegaML is absent.

Result: P5 and P9 still passed. CLI search found `welcome.md`. Chrome at 390 and 1280 opened Mode A and Mode B, saved to disk in Mode B, searched, and showed no horizontal scrollbar.

## Desktop pane stacking

Date: Monday 21 December 2026, 4:27 PM Eastern Time.

Commands:

- `node scripts/build.js`
- `node tests/stack-flow.js`

The 800px rule showed the editor with `display: flex` and no column direction, so an empty note pane laid its controls in side-by-side strips. The 1100px rule did the same for Search. Both rules now set `flex-direction: column`. Theme colors and the no-horizontal-scroll rules were left as they were.

Result: Chrome at 390, 800, and 1280 stacked Search and the empty editor, opened `welcome.md`, saved an edit, found it in search, and did not scroll sideways.

## Gap pass

Date: Monday 21 December 2026, 6:05 PM Eastern Time.

Commands: `node tests/p1.js` through `node tests/p9.js`, then `node scripts/build.js` and `node tests/stack-flow.js`.

Filled the Mode B paths that were still stubs: secret substitution on the proxy, OAuth start and callback, rclone operations, and swipe training through `decision_train.py`. Each one says it is not configured when the secret or tool is absent. A stale save now merges. Storage, voice, and provider screens report the same.

Result: P1 through P9, S, V, A, and E passed. Chrome at 390, 800, and 1280 still stacked Search and the empty editor, saved a note, searched, and did not scroll sideways. Shipped folder 2.867 MB.

## Questionnaire, starter crew and ICM tools

Date: Tuesday 22 December 2026.

Commands:

- `node scripts/build.js`
- `node tests/p1.js` through `node tests/p10.js`
- `node tests/questionnaire-flow.js`
- `node tests/p1-browser.js`, `p1-flow.js`, `mobile-flow.js`, `overflow-flow.js`, `screens-flow.js`, `stack-flow.js`, `modeb-flow.js`

What was added, without changing any earlier screen or rule:

- **Questionnaire screen** (`src/questionnaire.js`, `src/questionnaire-data.js`): 47 personal sections and 29 business sections (484 questions) in 12 and 13 groups. Every question is optional. Answers save as you type in `_meta/questionnaire/progress.json` and survive a reload. Creating the files shows a confirm card first. Files the owner edited are never overwritten: the new version goes to the Review tray as a proposal. Sections on health, family, money and similar topics start private. An answer that looks like a key is not saved.
- **Starter crew:** agents `huey`, `dewey` (Chief) and `louie` plus team `cabinet-crew`. The questionnaire attaches the team to each business through `bindings.json`.
- **ICM material:** `skills/icm-architect/` (pinned copy, MIT, `PROVENANCE.md`), `_tools/` (`links.py`, `index.py`, `quotes.py`), `_templates/` (stage, workflow and record starters), and the worked example `workflows/weekly-review/`.
- AGENTS.md rule 15 and short notes in the folder `CONTEXT.md` files.

Small fixes made on the way:

- `src/frontmatter.js`: frontmatter with Windows (CRLF) line endings was treated as invalid, which also meant `private: true` was not seen. It now parses.
- `src/workflow.js`: a stage contract saved with CRLF line endings returned no inputs. It now loads.
- `.keep` files in the empty template folders, so a fresh clone has the folders the tests and the app expect.
- `tests/modeb-flow.js` waits for the export summary instead of a fixed 200 ms, because the export now has more files.

| ID | Result | Notes |
|---|---|---|
| Q-01 | pass | question bank: unique ids, files and questions; all paths valid |
| Q-02 | pass | files built for personal and two businesses; unique business slugs |
| Q-03 | pass | private sections flagged; lists become bullets; frontmatter parses |
| Q-04 | pass | owner can flip private either way |
| Q-05 | pass | soul block, bindings attach team, fence for two businesses |
| Q-06 | pass | nothing changed means nothing written |
| Q-07 | pass | unedited generated file is updated |
| Q-08 | pass | edited file is kept; proposal made |
| Q-09 | pass | soul block replaceable and idempotent |
| Q-10 | pass | existing bindings keep secrets and agents |
| Q-11 | pass | stats, resume and JSON round trip |
| Q-12 | pass | key-like answers caught; generated files clean |
| Q-13 | pass | fence file parses; agents cannot write core/personal |
| Q-14 | pass | roster validates; team attaches to a business |
| Q-15 | pass | agents start without private access |
| Q-16 | pass | icm-architect copied, MIT, provenance |
| Q-17 | pass | `_tools` match upstream and compile |
| Q-18 | pass | `links.py` finds no broken link or input |
| Q-19 | pass | weekly-review loads with the contract loader |
| Q-20 | pass | rules 1 to 14 unchanged; rule 15 added |
| Q-21 | pass | CRLF frontmatter parses |
| Q-22 | pass | CRLF contract loads |

Browser flow (`tests/questionnaire-flow.js`, Chrome at 390 and 1280): starter files seeded, agents listed, answers autosave, a key-like answer is refused, reload resumes, a business can be added, no horizontal scroll, confirm card, files written with correct privacy, no false "Needs your eye" after reload, edits kept and proposals approved from the Review tray.

Not done on purpose: the guided Build/Restructure interview and walk test (they run inside the skill, by an agent), `viz.py` (loads a chart library from the internet), eval files for `icm-architect`, and changing existing cabinets in place.

## NVIDIA NIM, onboarding how-to and Skill Builder

| Item | What was added |
|---|---|
| NIM cloud | Preset `nvidia` (`https://integrate.api.nvidia.com/v1`, key `NVIDIA_API_KEY`), host added to `runtime/os.py` allow-list, `nvapi-` keys caught by the secret scanner. |
| NIM on this PC | Preset `nim-local` (`http://127.0.0.1:8000/v1`, loopback only, no key). |
| Settings | Both presets in the provider list, a Model box, and **Test connection** now lists the provider's real models. |
| `src/llmclient.js` | One call path for OpenAI-style providers. Mode B sends `{{secret:NAME}}` through the proxy; plain-file mode calls directly. Refuses private work for cloud providers, stops text containing keys, plain error messages. |
| Questionnaire how-to | In-app "How to use the Questionnaire" panel plus `dewey/_meta/questionnaire-howto.md`. |
| Swipe Deck | New `skill-output` card (input, output, why-rejected reasons, note, learned-check result). Skill cards never count as decision-model training labels. |
| `src/skillbuilder.js` + Skill Builder tab | Write a skill from plain questions; get outputs by pasting or by running a saved provider; judge them on the Swipe Deck; "learn" sends a small SKILL.md change (12 lines or fewer) to the Review tray, saves approved examples to `test_cases.jsonl`, rejections to `lessons.pending.md` (owner merges), and learned `max_words`/`min_words` checks that never fail an approved output. Private cards are kept out of saved files. |
| Ledger fix | In-app writes to protected files (including the existing swipe log and settings) now update the "Needs your eye" ledger, so normal use no longer flags itself after a reload. |

Tests: `tests/p11.js` (29 checks N-01..N-14, S-01..S-15) and `tests/skillbuilder-flow.js` (browser). Full run: p1-p11 = 238 passed, 0 failed; all browser flows pass.

Not added: automatic merging of lessons, automatic training from skill swipes, streaming replies, NIM embeddings or speech models.
