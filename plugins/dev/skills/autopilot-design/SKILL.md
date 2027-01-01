---
name: autopilot-design
description: "Run autopilot's design half without delivery: take an issue, a requirement, or this session's grill-me brief through triage, design, plan review, and auto-approval, then print the units for run-stack --auto-approve to deliver, on this harness or another."
model: opus
effort: medium
---

# /autopilot-design — Requirement to Approved Designs

Run [autopilot](../autopilot/SKILL.md) up to delivery, and leave delivery to [run-stack](../run-stack/SKILL.md) `--auto-approve`. It takes autopilot's inputs, with no options: an issue, a requirement, this session's grill-me brief, or a handoff path with any answers from the user. Any other option or value is reported before triage, and nothing starts.

This session is the main agent. It follows autopilot's files as autopilot, records its choices as `by autopilot`, and differs only as this file says. Where those files run [Deliver](../autopilot/SKILL.md#3-deliver) or run-stack, run [Review and approve](#2-review-and-approve) instead.

Two parts of Deliver still apply: its case for a change in the third column of the [plan-changes.md](../../rules/plan-changes.md) table, and, for an unapproved plan, its case for a plan stopped under that file.

Each checkpoint and handoff records `autopilot-design` with its arguments under `Skill:`, never autopilot, and a ready unit's state as `not started`.

## Limits

Invoking it authorizes only:

- the issue it creates;
- scratch worktrees for fix-bug and design-feature's measurement;
- each unit's files and the run brief under `docs/plans/`, and checkpoint, handoff, and report files;
- files in the task's temporary directory, and the checks design-feature runs;
- `git fetch` of each plan-backed unit's Base;
- `dev-stack.js` `next`, `check`, `tree`, `review`, `stop`, `renumber`, `drop`, `autopilot`, `approve`, and `release`.

Never deliver any part of a unit, a direct edit included: no application code, plan or direct-edit worktree, execute-feature, review-code, review-change, run-stack, push, or PR. Never set `Status: approved`, which is the user's.

`auto-reopen` is not authorized. When an `auto-approved` plan needs a change that [plan-changes.md](../../rules/plan-changes.md) answers with it, stop that plan for the user's `dev-stack.js reopen <plan>`.

## 1. Triage and design

Follow autopilot's [Grill-me brief](../autopilot/SKILL.md#grill-me-brief), [Handoffs](../autopilot/SKILL.md#handoffs), [Triage](../autopilot/SKILL.md#1-triage), and [Design](../autopilot/SKILL.md#2-design), deciding under [Decisions](../autopilot/decisions.md). A direct-edit unit is ready once its `edit.md` is written and no stop is open on it.

Before a unit's first review, or before counting a direct-edit unit ready, check that the unit outlives this session. Its directory must hold each regression patch and script it needs, and its files must cite no path in the task's temporary directory or the report directory. Return a miss in a plan to its planner, and fix one in an `edit.md` here.

A handoff path continues under [Resume](../autopilot/resume.md), with these differences:

- When the handoff's `Skill:` lines do not name autopilot-design, report the skill they name as the way to continue, and start nothing.
- Leave a unit whose delivery another run started as it is: one with a plan `implemented` or later, or with a PR on its `Branch:`. It counts as ready, but section 2 skips it and the `READY_FOR_RUN_STACK:` line omits it. Report it.
- Never run [direct-edit.md — Rerun](../run-stack/direct-edit.md#rerun) or another step of that file, since no direct-edit unit's delivery starts here. When an answer changes such a unit's route or splits it, apply the Wrong split item of [Write the units](../autopilot/SKILL.md#write-the-units) instead.

## 2. Review and approve

Take each plan-backed unit that has a root plan and that this run has not stopped, in [Split](../autopilot/SKILL.md#split)'s order, through [plan-backed.md — Deliver](../run-stack/plan-backed.md#deliver) as under `--auto-approve`, its claim and `release` included, with these limits:

- Start only the review-feature and `revise` actions `next` names, and approve at each `wait-user`. Leave every other phase unstarted.
- The unit is ready once every plan in its stack is `approved` or `auto-approved` and `next` shows none `stopped` or `blocked`. The lane ends there, or when nothing is running and no permitted action is left.

For [Decisions](../autopilot/decisions.md) and [Resume](../autopilot/resume.md), a unit's delivery has not started while this skill reviews it. A wrong split found here therefore follows the Wrong split item of [Write the units](../autopilot/SKILL.md#write-the-units). When that item changes a unit holding an `approved` or `auto-approved` plan, stop that unit for the user's `dev-stack.js reopen <plan>` instead.

Write a [checkpoint](../handoff/SKILL.md#checkpoint) after each unit's lane ends.

## 3. Finish

Once every unit is ready and no stop or question is open, fetch each Base a plan-backed unit names, with the command in autopilot's [Deliver](../autopilot/SKILL.md#3-deliver). A failed fetch is a stop.

The run is complete when every unit is ready, no stop or question is open, and each fetch passed, or when every item ended with no change. Then:

1. Delete this session's checkpoint and, on a resumed run, the handoff it resumed from, under [handoff — Resume](../handoff/SKILL.md#resume).
2. Report what autopilot's [Finish](../autopilot/SKILL.md#4-finish) lists, without run-stack's report.
3. When at least one ready unit is left to deliver, end the report with this line, outside any code block. It gives each such unit's root plan or `edit.md`, relative to the main root, in Split's order, separated by spaces:

```text
READY_FOR_RUN_STACK: docs/plans/10_foo/pr1.spec.md docs/plans/10_bar/edit.md
```

Any other outcome is a stop: write the handoff and report what autopilot's [Finish](../autopilot/SKILL.md#4-finish) lists for one. Never print a `READY_FOR_RUN_STACK:` line, even when some units are ready.
