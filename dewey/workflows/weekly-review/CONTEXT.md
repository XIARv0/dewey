# weekly-review - the pipeline (example workflow)

The flow in one line: gather the week, plan the next one, write a one-page brief.

This is a worked example of a Dewey workflow. Copy this folder (or `_templates/dewey-workflow-CONTEXT.md`) to start your own. Delete this one when you no longer want it.

| Stage | Job |
|---|---|
| 01_gather | pull the week's facts together |
| 02_plan | choose next week's priorities |
| 03_brief | write the one-page brief |

Factory (stable, every run): `core/personal/goals/goals.md`, `core/personal/ai/hand-off.md`
Product (new each run): `runs/<yyyymmdd>_<id>/`, one file per stage

## How to run it
1. Make a run folder `workflows/weekly-review/runs/<yyyymmdd>_<id>/`.
2. Write what happened this week into `inputs.md` in that folder (bullet points are fine).
3. Ask Huey to run stage 01, read the result, then run 02 and 03. A person reads each stage's output before the next stage starts.

Status is whatever exists: a stage is done when its file exists in the run folder and any `check.md` says `pass`.
