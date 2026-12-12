---
name: design-feature
description: "Design a feature, fix, or refactor plan before implementation, as a stack of plans when the work needs several PRs."
model: opus
effort: medium
---

# /design-feature — Write a Plan

Write a plan another agent can implement test-first without inventing behavior. Follow [plan-schema.md](../../rules/plan-schema.md) for the schema, and [plan.md — Sequence](../../rules/plan.md#sequence) and [plan.md — Artifact](../../rules/plan.md#artifact) for the statuses and where plans live. [plan-verification.md](../../rules/plan-verification.md) owns how each TC is proved, including a refactor's baseline. Use [design-system.md](../design-system/SKILL.md) when system boundaries change and [frontend-design.md](../../rules/frontend-design.md) for UI work.

## 1. Understand

Inspect the relevant code, contracts, and conventions; for work from an architecture document's `DC-n`, check the document first under [documents.md](../../rules/documents.md). Pick Base under [GIT.md — Branches](../../rules/GIT.md#branches). Name the plan's own Branch after the project's convention, as a new branch under [worktree.md](../../rules/worktree.md).

Resolve the requirement under [design-principles.md — Understand](../../rules/design-principles.md#understand) before writing.

## 2. Brief the user

Before creating the plan file, send one brief and wait for the answer:

- **Goal:** <intended outcome>
- **Scope:** in <…>; out <…>
- **Outcomes:**
  1. <one observable outcome per future AC>
- **Decisions:**

  | # | Choice | Options | Tradeoffs | Recommendation |
  |---|--------|---------|-----------|----------------|
- **Stack:** <per unit of work: its name, then prN — branch — parent — outcome, root first; omit the plan list for a one-PR unit>

List each decision [plan-spec.md — Decisions](../../rules/plan-spec.md#decisions) gives the user with one recommendation and its options, among them the narrowest variant that meets the whole requirement under [Keep it simple](../../rules/design-principles.md#keep-it-simple), even when you do not recommend it.

When the task carries a grill-me brief, take it under [grill-me — Using the brief](../grill-me/SKILL.md#4-using-the-brief). Its Definitions go into the DDs and ACs that depend on them, its Outcomes into Outcomes, and its Constraints and non-goals into Scope. List each decision or Technical choices entry the user chose as a Decisions row whose Recommendation is the chosen option followed by `(chosen by the user)`. List each deferred question as a Decisions row to ask.

When the task says you decide for the user under [autopilot — Decisions](../autopilot/decisions.md), send no brief and wait for no answer. In that case, decide each decision [plan-spec.md — Decisions](../../rules/plan-spec.md#decisions) gives the user that the user's answers leave open, and each question grill-me — Using the brief hands to autopilot, under autopilot — Decisions. Return each decision with its options and follow-ups, and return each question Decisions stops on with options and a recommendation.

Record every decision as a `DD-n` and cite it rather than repeating it.

## 3. Write the plan

Write the spec under [plan-spec.md — Write the spec](../../rules/plan-spec.md#write-the-spec), keeping the design to [design-principles.md — Keep it simple](../../rules/design-principles.md#keep-it-simple).

Split the work into units under [scope.md](../../rules/scope.md), one stack per unit, then split each unit under [plan-stacks.md — Split](../../rules/plan-stacks.md#split).

Propose the stack in the brief; beyond the unit and refactor splits, the user chooses the split, or you when the task says you decide for the user. Write its plans root first under [plan-stacks.md](../../rules/plan-stacks.md); a later split, merge, insert, or drop follows [plan-stacks.md — Reshape](../../rules/plan-stacks.md#reshape).

## 4. Finish

Link the issue the user supplied, or record `Issue: none` and `0` in the directory name. Save the plan at its [plan.md — Artifact](../../rules/plan.md#artifact) path with `Status: planning`. Before handoff, run every PC Check in one batch, `node $DEV_LIB/bin/dev-check.js pcs <plan> --cwd <checkout>`, against the inspected branch: the PR target, or Base while that branch does not exist. A Check may fail only when an earlier step establishes its fact; read each FAIL against that step.

Then, from the repository, run `node $DEV_LIB/bin/dev-stack.js check <root plan>` for each unit's stack: the review-feature gate, minus its parent-approval and stop checks, on every plan in the stack not yet approved. Fix each reported block within the recorded DDs and rerun until every plan passes, under the attempt limit in [CORE.md — Work](../../rules/CORE.md#work). A pass proves shape, not correctness.

Hand each stack to [review-feature.md](../review-feature/SKILL.md) only after it passes.

## 5. Revise after review

Revise only an unapproved plan; an approved plan follows [plan-changes.md](../../rules/plan-changes.md). On NEEDS CHANGES or a stop's findings:

1. Set `Status: planning`, then correct each blocking finding within the recorded DDs and the user's answers.
2. Rerun the PC Checks the change touches with `dev-check.js pcs <plan> --cwd <checkout> PC-<n> ...`, and the stack check from step 4.
3. Re-review under [review.md](../../rules/review.md).

A finding that needs a new or changed decision goes to the user with options as in [Brief the user](#2-brief-the-user). When the task says you decide for the user, decide it under [autopilot — Decisions](../autopilot/decisions.md) and return it with its options and follow-ups, or return any question Decisions stops on with options and a recommendation.

After a reopen, the revision takes the user's answers, or after `auto-reopen` the choices labeled autopilot's. On a plan executed before, execute-feature updates its tests ([execute-feature.md](../execute-feature/SKILL.md)).
