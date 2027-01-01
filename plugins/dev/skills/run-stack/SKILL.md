---
name: run-stack
description: "Deliver routed units of work: a stack of plans, or one plan, in dependency order through review-feature, execute-feature, review-code, and create-pr; and a direct-edit unit's edit.md through its edit, review-change, and PR."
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

After the last unit, run [Check the outcomes](#check-the-outcomes), then report each unit under its lane's report, stopped units first.

## Check the outcomes

When the units' files cite a [run brief](../../rules/run-brief.md) and every unit it lists is delivered, check the delivered units against it under [run-brief.md — Check the outcomes](../../rules/run-brief.md#check-the-outcomes). Report its path and a table with columns Outcome, Units, Result, and Evidence, `user-check` steps included. When a unit it lists is not delivered, report the outcomes as unchecked and name that unit.

While a change waits on a merge under that section, never run the check; report it as still stopped, with each such change and its PR.

## Checkpoints

Write a [checkpoint](../handoff/SKILL.md#checkpoint) before the first unit starts and after each unit's lane ends, and after the outcome check with its results. It records the units in order, each with its path and its state: delivered with its PRs, not started, in progress, or stopped with its reason.

When run-stack runs outside autopilot:

- Once every unit is delivered and the outcome check is not stopped, delete the checkpoint under [handoff — Resume](../handoff/SKILL.md#resume).
- When a unit is left or the outcome check is stopped, keep the checkpoint and report its path; the user continues in a new session with [Resume](#resume).

## Resume

`run-stack <handoff path> [<answers>]` continues a run from its handoff, `docs/handoff/<session-id>.md`, with the answers labeled as the user's. It takes no unit path or option beside it, and keeps `--auto-approve` when the handoff's `Skill:` line for run-stack records it.

1. When the handoff's `Skill:` lines name autopilot or autopilot-design, report that skill with the handoff path, such as `autopilot-design <handoff path>`, as the way to continue, and start nothing.
2. Check the state under [handoff — Resume](../handoff/SKILL.md#resume). An answer that changes the run brief goes through [run-brief.md — Change](../../rules/run-brief.md#change) before any unit continues.
3. Take the units of `Current Plan` in its order, skipping each delivered one:
   - A unit not started or in progress runs in its lane.
   - A stopped unit continues with the user's answer, under [plan-backed.md — Continue after a stop](plan-backed.md#continue-after-a-stop) or [direct-edit.md — Stop](direct-edit.md#stop).
   - A unit stopped by a failed command, which waits for no answer, retries at the step that stopped.
   - A stopped unit without the answer it waits for stays stopped, and the report lists it again.
4. When the outcome check had stopped, this step replaces the check after the last unit. Settle the stop with the answer under [run-brief.md — Check the outcomes](../../rules/run-brief.md#check-the-outcomes). Run [design-feature](../design-feature/SKILL.md) on each change that waits on no merge, with the run brief's path, add the new unit to `Current Plan`, and run its lane. Then, unless a change still waits on a merge, run [Check the outcomes](#check-the-outcomes) again.
5. Once every unit is delivered and the outcome check is not stopped, also delete the handoff it resumed from.

## Questions

A question goes to the user with options and a recommendation. Under `--auto-approve`, [autopilot — Decisions](../autopilot/decisions.md) decides it instead, unless it stops.

Only these pass `--auto-approve`:

- [autopilot](../autopilot/SKILL.md);
- a handover: the user invokes run-stack, or asks an agent to, on the units [autopilot-design](../autopilot-design/SKILL.md) printed.

In a handover, an `auto-approved` plan follows the "outside autopilot" row of the [plan-changes.md](../../rules/plan-changes.md) table.
