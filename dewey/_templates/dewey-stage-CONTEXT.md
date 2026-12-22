# {NN}_{stage-name} - {the job in five words}

One job: {the single thing this stage does}.

## Inputs
- {core/personal/goals/goals.md}
- {run:../01_previous/output/file.md}

## Do NOT load
- {anything an eager agent would wrongly pull in, for example another business's folder}

## Process
1. If an input is missing or empty, stop and say which.
2. {Transform, following the reference constraints.}
3. {Hard limits worth restating: length, count, format.}

## Outputs
- {file.md} -> output/

## Check
{One concrete check: a person reads it, a script confirms it, or a different model answers one question. A check that is not a person writes check.md beside the output, first line `pass` or `fail: <why>`.}
