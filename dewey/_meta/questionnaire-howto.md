# How to use the onboarding Questionnaire

The Questionnaire is how you tell Dewey about your life and your businesses once, so your folders and files fill themselves in.

## Quick start

1. Open the **Questionnaire** tab.
2. Press **Continue where I left off** (the first time it starts at the top).
3. Answer what you like. Skip the rest.
4. Press **Create my folders and files** and confirm.

## Details

- **Come back any time.** Every answer saves as you type to `_meta/questionnaire/progress.json`. Do not edit that file by hand.
- **Jump around.** Use the section list. The progress bar shows how much is answered.
- **Life or business.** The Scope box switches between personal sections and business sections.
- **Several businesses.** Type a name under Businesses and press Add. Each business gets `core/business/<name>/`. With two or more, a `fence.md` is added so businesses stay separate.
- **Private sections.** Health, money, relationships and similar sections are private by default. Agents cannot read private files unless you allow it.
- **What gets made.** Files under `core/personal/` and `core/business/<name>/`, plus a short block in `core/soul.md`. The confirm card lists every file first.
- **Your edits are safe.** If you changed a generated file, Dewey will not overwrite it. It puts the new version in the Review tray (`_proposed/`). Approve it or ignore it.
- **Answers and updates.** Change an answer and press Create again. Unedited files update. Edited files go to the Review tray.
- **Secrets.** If an answer looks like a key or password, it is not saved. Put keys on the **Secrets** screen.

## Huey, Dewey and Louie

Once the folders exist, the starter crew (Huey plans, Dewey keeps order, Louie makes) is attached to each business. They read your files and send changes to the Review tray. They never change protected files directly.

## Next: teach Dewey your skills

Use the **Skill Builder** tab to write a skill, judge its outputs on the Swipe Deck, and let your swipes improve it.
