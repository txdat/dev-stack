---
name: review-feature
description: "Independently review a planning-stage plan before the user's approval."
model: sonnet
effort: high
---

# /review-feature — Break the Plan

Review a `planning` plan independently under [review.md](../../rules/review.md), against the rules in [plan-schema.md](../../rules/plan-schema.md), [plan-spec.md](../../rules/plan-spec.md), and [design-principles.md](../../rules/design-principles.md). The goal is to find what would make a correct-looking plan deliver the wrong thing.

## 1. Derive first

On a re-review, a kept reviewer skips this section and a fresh one runs it first; both apply section 2 only to what [review.md — Rounds](../../rules/review.md#rounds) has a re-review cover.

Before reading the plan's decisions, ACs, and TCs, derive from the Goal, the request, the unit's outcomes in any run brief, and the source contracts: the required outcomes, prohibited outcomes, failure conditions, and ambiguous terms. Reduce any proposed fix that is not a stated constraint to the outcome it protects. Sketch the simplest design that meets them, reusing existing code for the same concepts.

## 2. Check the plan

- **Obligations.** Compare your derivation with the ACs and `Scope`. Could every AC pass while the Goal fails, or would an AC reject valid behavior? Report missing, unsupported, or conflicting obligations, and requested items dropped or narrowed without a DD. An unrequested item excluded in `Scope` under [plan-spec.md — Write the spec](../../rules/plan-spec.md#write-the-spec) never blocks.
  - For an unresolved interpretation, show a concrete scenario where the readings differ; it goes back to the user, or under autopilot to the planner, which decides for the user, never to your own guess. An ambiguous run brief outcome follows [run-brief.md — Change](../../rules/run-brief.md#change) instead.
- **Decisions.** A choice that belongs to the user under [plan-spec.md — Decisions](../../rules/plan-spec.md#decisions) blocks without a DD, or with a DD whose `Choice:` does not name the user or autopilot as its chooser. Never relitigate a DD; check that the plan applies it consistently.
  - For a DD that rests on an external claim, check the claim's evidence under [design-principles.md — Understand](../../rules/design-principles.md#understand); that check is not relitigation. A `Choice:` that names the user is not acceptance of an `unverified` claim; the DD's `Why:` must record that acceptance.
- **Project rules.** Complete the rule list under [project-rules.md — Rule list](../../rules/project-rules.md#rule-list) on the files the plan changes. Compare each rule in its files with the DDs, ACs, TCs, and steps, and report each Rule conflict under [Conflicts with the work](../../rules/project-rules.md#conflicts-with-the-work). Check each recorded conflict between two rules under [Precedence](../../rules/project-rules.md#precedence). The report lists what the project-rules pass in [review.md — Code review](../../rules/review.md#code-review) lists.
- **Tests.** Resolve each fixture, derive its expected result from the contract yourself, and check that `Proves:` matches the TC's real purpose. Challenge the set with plausible wrong implementations. To propose a missing scenario, name the obligation it protects, why it is reachable, the wrong behavior current TCs would accept, and a distinguishing fixture with its expected result. Redundant TCs call for consolidation, not a block.
- **Delivery.** Check step order against the contracts and invariants, step-to-TC mapping, and impacts under [CODING.md — Impact](../../rules/CODING.md#impact). Each PC meets the PC rules of [plan-spec.md — Write the spec](../../rules/plan-spec.md#write-the-spec) and [design-feature.md — Finish](../design-feature/SKILL.md#4-finish); run the Checks yourself in one batch, `node $DEV_LIB/bin/dev-check.js pcs <plan> --cwd <checkout>`.
  - Except for a `Type: config` plan, check that each TC's test can run where [plan-verification.md](../../rules/plan-verification.md) runs it, with only the throwing stubs the plan names under [plan-spec.md — Write the spec](../../rules/plan-spec.md#write-the-spec). There it must give the result that plan-verification.md step 1 or its revised-plan rule requires.
  - For a stacked plan, check its contract PCs against the specs below it under [plan-stacks.md](../../rules/plan-stacks.md), and that it changes no file that a plan of its stack neither below nor above it changes.
  - Check that the stack holds one unit of work under [scope.md](../../rules/scope.md).
  - Check that no plan holds both a refactor and a feature or fix, and that each refactor plan sits below the feature or fix plan that needs it, under [plan-stacks.md — Split](../../rules/plan-stacks.md#split).
  - Check that each plan is safe to merge after the plans below it alone, under plan-stacks.md — Split.
  - How one unit is otherwise divided into PRs is the user's choice, or, under autopilot, the planner's; do not review it.
- **Simplicity.** Compare with your sketch. A decision your sketch omits must name a reachable failure it prevents. A narrower variant that meets the same ACs blocks until the plan adopts it or records why it falls short. A reimplemented concept or shared code bent with flags is a finding.

## 3. Classify and report

A finding blocks when the defect is in the contract or design:

- a missing, conflicting, or undecidable obligation;
- a fixture that cannot reach its action;
- an invalid PC;
- an untraced user decision;
- a Rule conflict (section 2);
- a DD that rests on an external claim with neither evidence nor the user's recorded acceptance (section 2);
- a refactor in the same plan as a feature or fix, or a refactor plan not below the feature or fix plan that needs it;
- a plan not safe to merge after the plans below it alone, or changing a file that a sibling plan changes (section 2);
- a narrower variant that meets the same ACs without adopting it or recording why it falls short (section 2);
- a plan or stack holding more than one unit of work (section 2);
- a wrong implementation that every TC accepts;
- a TC whose test cannot run as the Delivery check in section 2 requires;
- pseudo code that contradicts its DD's prose, an AC, or a TC, shows an obligation the prose omits, copies a `CT-n`'s pseudo code, or illustrates what [artifact.md — Pseudo code](../../rules/artifact.md#pseudo-code) does not allow.

An implementation mistake that an existing TC would catch during test-first execution is a non-blocking risk; name that TC. Optional hardening and redundant TCs never block.

Complete every check the round covers and report all its findings at once, each with location, consequence, and required correction. Verdict: `READY` when nothing blocks, otherwise `NEEDS CHANGES`. READY ends the review. Unless the request is review-only, the main agent records the verdict with `node $DEV_LIB/bin/dev-stack.js review <plan> ready|needs-changes`, which sets `Status:` and `Spec:` in place and logs the round.
