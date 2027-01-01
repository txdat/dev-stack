---
name: design-feature
description: "Design a feature, fix, or refactor before implementation: split it into units of work, route each to a direct edit or plan-backed delivery, and write its edit.md or its stack of plans."
model: opus
effort: medium
---

# /design-feature — Split, Route, and Design

Split the work into units, route each, and write what [run-stack](../run-stack/SKILL.md) delivers: a stack of plans, or an `edit.md`. Write a plan another agent can implement test-first without inventing behavior.

- [plan-schema.md](../../rules/plan-schema.md) owns a plan's schema, and [plan.md — Sequence](../../rules/plan.md#sequence) and [plan.md — Artifact](../../rules/plan.md#artifact) its statuses and place.
- [plan-verification.md](../../rules/plan-verification.md) owns how each TC is proved, including a refactor's baseline.
- [edit.md](../../rules/edit.md) owns a direct-edit unit's file.
- Use [design-system.md](../design-system/SKILL.md) when system boundaries change and [frontend-design.md](../../rules/frontend-design.md) for UI work.

## 1. Understand

Inspect the relevant code, contracts, and conventions; for work from an architecture document's `DC-n`, check the document first under [documents.md](../../rules/documents.md). Pick Base under [GIT.md — Branches](../../rules/GIT.md#branches). Name the Branch of each plan and `edit.md` after the project's convention, as a new branch under [worktree.md](../../rules/worktree.md).

Once the edit points are known, complete the rule list under [project-rules.md — Rule list](../../rules/project-rules.md#rule-list) and read its files. Choose every design, and write every Requirement, under [project-rules.md — Conflicts with the work](../../rules/project-rules.md#conflicts-with-the-work).

Resolve the requirement under [design-principles.md — Understand](../../rules/design-principles.md#understand) before writing.

For an item that carries a [fix-bug — Proposal](../fix-bug/SKILL.md#proposal), take its cause and chosen fix option as given, and diagnose nothing again. Take its edit points only when the chosen option is the first; for another option, find them in the code. When the code contradicts one, take that back to the user with the evidence.

When an option autopilot chose breaks a project rule, take another Proposal option that meets the requirement and breaks none. Without one, ask the user under [project-rules.md — Conflicts with the work](../../rules/project-rules.md#conflicts-with-the-work).

Still verify each external claim that the fix option rests on, under design-principles.md — Understand. When the evidence contradicts one, take that back to the user too.

When an outcome is speed or resource use, measure it at Base before choosing a design:

1. Run the measurement in `node $DEV_LIB/bin/dev-worktree.js scratch measure-<slug> origin/<Base>` (local Base without one), then run `scratch-remove` on it.
2. Record it as [edit.md — Schema](../../rules/edit.md#schema)'s Measurement, or in a plan as an AC with the same command, Base value, and target, keeping any script beside the plan under [plan.md — Artifact](../../rules/plan.md#artifact).
3. When it cannot run, does not show the cost the requirement names, or no design meets the target, ask the user with the evidence.

### Split

Unless the task gives one unit, first list the request's outcomes, each with a check that shows it is done. An outcome is ambiguous when its readings give the user different results and no code, doc, or test settles which holds. Ask about each ambiguous outcome as a Decisions row in [Brief the user](#2-brief-the-user).

Frame the work as one graph:

1. **Changes.** List each change with its edit points: a file and symbol, or, for one it creates, its path confirmed absent. Name each code change's test files too.
2. **Needs.** Record each need between two changes under [scope.md — Units](../../rules/scope.md#units), with its reason, such as "B calls the endpoint A adds".
3. **Units.** Changes joined by a chain of needs form one unit.
4. **PRs.** Split each unit under [plan-stacks.md — Split](../../rules/plan-stacks.md#split).
5. **Route.** Route each unit under [scope.md — Route](../../rules/scope.md#route). A unit that stops for the user gets no file.

When the task gives one unit that autopilot's main agent [split](../autopilot/SKILL.md#split), take its changes, needs, route, and reserved names as given. Find its edit points and test files, and split it into PRs. Return these cases with their evidence instead of writing a file:

- **Wrong split:** the unit holds more than one unit, or needs a change of another unit.
- **Other route:** row 1, 2, or 3 of the Route table decides the unit, or row 5 does and the user did not choose the route. For a direct edit, also return its edit points, its test files, and any Measurement taken.

## 2. Brief the user

Before creating a plan or `edit.md`, send one brief and wait for the answer:

- **Goal:** <intended outcome>
- **Scope:** in <…>; out <…>
- **Outcomes:**
  1. <one observable outcome per future AC, or per direct-edit unit; for two or more units, each outcome [Split](#split) listed, with its check>
- **Units:**

  | Unit | Changes | Needs, each with its reason | Route and the condition that decides it |
  |---|---|---|---|
- **Decisions:**

  | # | Choice | Options | Tradeoffs | Recommendation |
  |---|--------|---------|-----------|----------------|
- **Stack:** <per plan-backed unit: its name, then prN — branch — parent — outcome, root first; omit the plan list for a one-PR unit>

The user may change a unit's route as [scope.md — Route](../../rules/scope.md#route) allows, and chooses the split beyond the unit and refactor splits. The answer to the brief approves each direct-edit unit's design; a plan still needs its own approval.

List each decision [plan-spec.md — Decisions](../../rules/plan-spec.md#decisions) gives the user with one recommendation and its options, among them the narrowest variant that meets the whole requirement under [Keep it simple](../../rules/design-principles.md#keep-it-simple), even when you do not recommend it.

List each conflict that [project-rules.md](../../rules/project-rules.md) gives the user as a Decisions row to ask, quoting both sides.

List each `unverified` claim under [design-principles.md — Understand](../../rules/design-principles.md#understand) as a Decisions row to ask, with its probe command and the options that accepting or rejecting it leaves.

When the task carries a grill-me brief, take it under [grill-me — Using the brief](../grill-me/SKILL.md#4-using-the-brief). Its Definitions go into the DDs and ACs that depend on them, its Outcomes into Outcomes, and its Constraints and non-goals into Scope. For a direct-edit unit, all of these go into the `edit.md`'s Requirement.

List each decision or Technical choices entry the user chose as a Decisions row whose Recommendation is the chosen option followed by `(chosen by the user)`. List each deferred question as a Decisions row to ask.

When the task says you decide for the user under [autopilot — Decisions](../autopilot/decisions.md), send no brief and wait for no answer. In that case, decide each decision [plan-spec.md — Decisions](../../rules/plan-spec.md#decisions) gives the user that the user's answers leave open, and each question grill-me — Using the brief hands to autopilot, under autopilot — Decisions. Return each decision with its options and follow-ups, and return each question Decisions stops on with options and a recommendation.

When a returned question affects only some units, write the other units' files first.

Record every decision as a `DD-n` in a plan, and cite it rather than repeating it. In an `edit.md`, record it in Decisions.

## 3. Write each unit

When the split gives two or more units, or the request already has a run brief, first follow [run-brief.md — Write](../../rules/run-brief.md#write). Write each unit a run brief lists under [run-brief.md — Use](../../rules/run-brief.md#use).

Record an external claim's evidence in the `Why:` of the decision that rests on it. When the user accepted an `unverified` claim, record there the probe command and that acceptance.

For a direct-edit unit, write its `edit.md` under [edit.md](../../rules/edit.md). Copy each regression patch beside the file.

For a plan-backed unit, write each plan's spec under [plan-spec.md — Write the spec](../../rules/plan-spec.md#write-the-spec), keeping the design to [design-principles.md — Keep it simple](../../rules/design-principles.md#keep-it-simple).

Write one stack per unit, its plans root first under [plan-stacks.md](../../rules/plan-stacks.md); a later split, merge, insert, or drop follows [plan-stacks.md — Reshape](../../rules/plan-stacks.md#reshape).

## 4. Finish

Link the issue the user supplied, or record `Issue: none` and `0` in the directory name.

For each `edit.md`, confirm that each edit point still resolves: its path and symbol exist, or its path is absent when marked `new`.

Save each plan at its [plan.md — Artifact](../../rules/plan.md#artifact) path with `Status: planning`. Before handoff, run every PC Check in one batch, `node $DEV_LIB/bin/dev-check.js pcs <plan> --cwd <checkout>`, against the inspected branch: the PR target, or Base while that branch does not exist. Read each FAIL under [plan-spec.md — Write the spec](../../rules/plan-spec.md#write-the-spec).

Then, from the repository, run `node $DEV_LIB/bin/dev-stack.js check <root plan>` for each stack: the review-feature gate, minus its parent-approval and stop checks, on every plan in the stack not yet approved. Fix each reported block within the recorded DDs and rerun until every plan passes, under the attempt limit in [CORE.md — Work](../../rules/CORE.md#work). A pass proves shape, not correctness.

Hand off a stack only after it passes. Report any run brief's path and each unit with its route and file, then the command that delivers them, `run-stack <root plan or edit.md> ...`, naming a stack by its root. A user who runs the phases one by one starts a stack at [review-feature](../review-feature/SKILL.md).

## 5. Revise after review

This section covers plans; [edit.md — Changes](../../rules/edit.md#changes) covers an `edit.md`.

Revise only an unapproved plan; an approved plan follows [plan-changes.md](../../rules/plan-changes.md). On NEEDS CHANGES or a stop's findings:

1. Set `Status: planning`, then correct each blocking finding within the recorded DDs and the user's answers.
2. Rerun the PC Checks the change touches with `dev-check.js pcs <plan> --cwd <checkout> PC-<n> ...`, and the stack check from step 4.
3. Re-review under [review.md](../../rules/review.md).

A finding that needs a new or changed decision goes to the user with options as in [Brief the user](#2-brief-the-user). When the task says you decide for the user, decide it under [autopilot — Decisions](../autopilot/decisions.md) and return it with its options and follow-ups, or return any question Decisions stops on with options and a recommendation.

After a reopen, the revision takes the user's answers, or after `auto-reopen` the choices labeled autopilot's. On a plan executed before, execute-feature updates its tests ([execute-feature.md](../execute-feature/SKILL.md)).
