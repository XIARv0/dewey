# {workflow-name} - the pipeline

The flow in one line: {plan it, make it, check it, in your words}.

| Stage | Job |
|---|---|
| 01_{name} | {five words} |
| 02_{name} | {five words} |

Factory (stable, every run): {notes this workflow always reads}
Product (new each run): `runs/<yyyymmdd>_<id>/` and each stage's `output/`

Status is whatever exists on disk: a stage is done when its output exists and any `check.md` there says `pass`.
