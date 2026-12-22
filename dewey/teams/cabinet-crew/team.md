---
id: cabinet-crew
name: Cabinet Crew
kind: team
chief: dewey
agents: [huey, dewey, louie]
sub_teams: []
businesses: []
shared_allowed: false
max_depth: 4
budget: {tokens: null, cost: null}
version: 1
---
## Purpose
Three starter agents for any new Dewey. Dewey (Chief) keeps the cabinet and routes work, Huey plans, Louie makes.

## How work is split
- Questions about where something is, tidying folders and designing a workflow: Dewey.
- Goals, priorities, plans and briefs: Huey.
- Drafts and deliverables: Louie.

## Attaching to a business
This team works for a business only when that business's `bindings.json` lists `cabinet-crew` under `teams`. The Questionnaire adds that line when it creates a business folder. Remove the line to detach.
