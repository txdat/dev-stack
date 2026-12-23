---
name: run-stack
description: "Deliver the units design-feature routed: a stack of plans, or one plan, in dependency order through review-feature, execute-feature, review-code, and create-pr; and a direct-edit unit's edit.md through its edit, review-change, and PR."
model: sonnet
effort: medium
---

# /run-stack — Deliver Units to PRs

Deliver one or more units of work and stop where the user decides. Pass each unit as one path, then optionally `--auto-approve`. The path's file name picks the unit's lane:

- **`edit.md`:** the direct-edit lane, [direct-edit.md](direct-edit.md).
- **`pr<N>.spec.md`, the root of a stack ([plan-stacks.md](../../rules/plan-stacks.md)) or one plan:** the plan-backed lane, [plan-backed.md](plan-backed.md).

An unknown or repeated option, a repeated path, or a path of neither form is reported before any unit starts, and nothing starts.

Take the units in the order given, one at a time: start a unit only after the lane of the one before it ends. Units are independent, so when one stops, record its stop and go on to the next.

The user invoking or asking for run-stack authorizes each unit's pushes and pull requests, draft unless the user asks for ready.

This session is the main agent for every unit.

After the last unit, report each unit under its lane's report, stopped units first.

## Questions

A question goes to the user with options and a recommendation. Only [autopilot](../autopilot/SKILL.md) passes `--auto-approve`; [autopilot — Decisions](../autopilot/decisions.md) then decides each question unless it stops.
