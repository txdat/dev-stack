---
name: run-stack
description: "Deliver the units design-feature routed: a stack of plans, or one plan, in dependency order through review-feature, execute-feature, review-code, and create-pr; and a direct-edit unit's edit.md through its edit, review-change, and PR."
model: sonnet
effort: medium
---

# /run-stack — Deliver Units to PRs

Deliver one or more units of work and stop where the user decides. Pass each unit as one path, then optionally `--auto-approve`, or pass one handoff path with any answers ([Resume](#resume)). The path's file name picks the unit's lane:

- **`edit.md`:** the direct-edit lane, [direct-edit.md](direct-edit.md).
- **`pr<N>.spec.md`, the root of a stack ([plan-stacks.md](../../rules/plan-stacks.md)) or one plan:** the plan-backed lane, [plan-backed.md](plan-backed.md).

An unknown or repeated option, a repeated path, or a path that is neither a unit nor a handoff is reported before any unit starts, and nothing starts.

Take the units in the order given, one at a time: start a unit only after the lane of the one before it ends. Units are independent, so when one stops, record its stop and go on to the next.

The user invoking or asking for run-stack authorizes each unit's pushes and pull requests, draft unless the user asks for ready.

This session is the main agent for every unit.

After the last unit, report each unit under its lane's report, stopped units first.

## Checkpoints

Write a [checkpoint](../handoff/SKILL.md#checkpoint) before the first unit starts and after each unit's lane ends. It records the units in order, each with its path and its state: delivered with its PRs, not started, in progress, or stopped with its reason.

When run-stack runs outside autopilot:

- Once every unit is delivered, delete the checkpoint under [handoff — Resume](../handoff/SKILL.md#resume).
- When a unit is left, keep the checkpoint and report its path; the user continues in a new session with [Resume](#resume).

## Resume

`run-stack <handoff path> [<answers>]` continues a run from its handoff, `docs/handoff/<session-id>.md`, with the answers labeled as the user's. It takes no unit path or option beside it.

1. When the handoff's `Skill:` lines name autopilot, report `autopilot <handoff path>` as the way to continue, and start nothing.
2. Check the state under [handoff — Resume](../handoff/SKILL.md#resume).
3. Take the units of `Current Plan` in its order, skipping each delivered one:
   - A unit not started or in progress runs in its lane.
   - A stopped unit continues with the user's answer, under [plan-backed.md — Continue after a stop](plan-backed.md#continue-after-a-stop) or [direct-edit.md — Stop](direct-edit.md#stop).
   - A unit stopped by a failed command, which waits for no answer, retries at the step that stopped.
   - A stopped unit without the answer it waits for stays stopped, and the report lists it again.
4. Once every unit is delivered, also delete the handoff it resumed from.

## Questions

A question goes to the user with options and a recommendation. Only [autopilot](../autopilot/SKILL.md) passes `--auto-approve`; [autopilot — Decisions](../autopilot/decisions.md) then decides each question unless it stops.
