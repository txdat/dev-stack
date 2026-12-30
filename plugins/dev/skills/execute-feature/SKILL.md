---
name: execute-feature
description: "Implement an approved or auto-approved plan."
model: sonnet
effort: medium
---

# /execute-feature — Implement an Approved or Auto-Approved Plan

Implement an `approved` or `auto-approved` plan test-first under [plan-verification.md](../../rules/plan-verification.md), in the plan's worktree under [worktree.md — Plan worktrees](../../rules/worktree.md#plan-worktrees), with plan paths under [plan.md — Artifact](../../rules/plan.md#artifact).

1. Without the plan's worktree, create it under [worktree.md](../../rules/worktree.md). With one, resume in it on the plan's Branch: finish the RED then implementation commits, or for `Type: config` the change, and rerun the checks. When the Branch already holds commits of an earlier revision of the plan, update its tests under the revised-plan rule in [plan-verification.md](../../rules/plan-verification.md) before implementing.
2. Read each file on the rule list the task gives, and implement under it and the plan's record of rule conflicts. Without a list, make it under [project-rules.md — Rule list](../../rules/project-rules.md#rule-list) in the worktree, on the files the plan changes.
3. Before each step, run its PC Checks; a failure stops that step and everything depending on it under [plan-changes.md](../../rules/plan-changes.md). When running directly outside run-stack, record a stop under [plan-stops.md](../../rules/plan-stops.md) and stop without setting `Status: implemented`.
4. Follow [plan-verification.md](../../rules/plan-verification.md) and [plan-verification.md — Rationale](../../rules/plan-verification.md#rationale): RED commit, then implementation, or for `Type: config`, the change and its TC checks.

Only the main agent delegates chunks, using [executor](../../agents/executor.md) where installed; a subagent running this skill never starts further subagents. Whoever runs this skill owns the RED tests, their commit, and the plan; chunk workers never edit them. Give each chunk worker the DD invariants its files enforce.

Keep leftovers off the Branch under [plan-verification.md — Rationale](../../rules/plan-verification.md#rationale):

- Before the proof commit, check that no test name holds one of this plan's IDs.
- Before setting `Status: implemented`, run `node $DEV_LIB/bin/dev-check.js artifacts <review base> HEAD` and remove each leftover it lists, putting any test rename in a `test(update)` commit under [plan-verification.md](../../rules/plan-verification.md).

When the plan passes its checks, set `Status: implemented` and give the per-TC report under [plan-verification.md](../../rules/plan-verification.md). Then hand off to [review-code.md](../review-code/SKILL.md).
