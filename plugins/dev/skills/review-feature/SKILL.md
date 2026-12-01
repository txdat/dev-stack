---
name: review-feature
description: "Independently review a planning-stage plan for missing obligations, untraced decisions, weak test cases, delivery order, and simpler designs before the user's approval."
model: opus
effort: medium
---

# /review-feature — Break the Plan

Review a `planning` plan independently under [artifact.md — Review](../../rules/artifact.md#review), against the rules in [design-feature.md](../design-feature/SKILL.md). The goal is to find what would make a correct-looking plan deliver the wrong thing.

## 1. Derive first

On a re-review, a kept reviewer skips this section and a fresh one runs it first; both apply section 2 only to what [artifact.md — Review](../../rules/artifact.md#review) lists for a delta review.

Before reading the plan's decisions, ACs, and TCs, derive from the Goal, the request, and the source contracts: the required outcomes, prohibited outcomes, failure conditions, and ambiguous terms. Reduce any proposed fix that is not a stated constraint to the outcome it protects. Sketch the simplest design that meets them, reusing existing code for the same concepts.

## 2. Check the plan

- **Obligations.** Compare your derivation with the ACs and `Scope`. Could every AC pass while the Goal fails, or would an AC reject valid behavior? Report missing, unsupported, or conflicting obligations, and requested items dropped or narrowed without a DD. An unrequested item excluded in `Scope` under [design-feature.md — Write the spec](../design-feature/SKILL.md#3-write-the-spec) never blocks.
  - For an unresolved interpretation, show a concrete scenario where the readings differ; it goes back to the user, or under autopilot to the planner, which decides for the user, never to your own guess.
- **Decisions.** A choice that belongs to the user under [design-feature.md — Brief](../design-feature/SKILL.md#2-brief-the-user) blocks without a DD, or with a DD whose `Choice:` does not name the user or autopilot as its chooser. Never relitigate a DD; check that the plan applies it consistently.
- **Tests.** Resolve each fixture, derive its expected result from the contract yourself, and check that `Proves:` matches the TC's real purpose. Challenge the set with plausible wrong implementations. To propose a missing scenario, name the obligation it protects, why it is reachable, the wrong behavior current TCs would accept, and a distinguishing fixture with its expected result. Redundant TCs call for consolidation, not a block.
- **Delivery.** Check step order against the contracts and invariants, step-to-TC mapping, and impacts under [CODING.md — Impact](../../rules/CODING.md#impact). Each PC meets design-feature's PC rules (sections 3 and 6); run the Checks yourself in one batch, `node $DEV_LIB/bin/dev-check.js pcs <plan> --cwd <checkout>`.
  - For a stacked plan, check its contract PCs against the specs below it under [plan.md — Stacks](../../rules/plan.md#stacks), and that it changes no file that a plan of its stack neither below nor above it changes.
  - Check that the stack holds one unit of work under [plan.md — Scope](../../rules/plan.md#scope).
  - Check that no plan changes a file that another unit of the same issue changes while that unit is in delivery, under [plan.md — Stacks](../../rules/plan.md#stacks). A unit is in delivery while it has a plan past `ready` that is not `published`, or an open PR. Report another unit's PR closed unmerged for the user. With `Issue: none`, skip this check.
  - Read the Status of each plan in the other `docs/plans/<issue>_*` directories. List the open PRs of the issue's units with `gh pr list --state open --search "Refs #<issue>" --limit 200 --json number,body,files`, keeping only PRs whose body has the line `Refs #<issue>`.
  - Check that no plan holds both a refactor and a feature or fix, and that each refactor plan sits below the feature or fix plan that needs it, under [design-feature.md — Split PRs](../design-feature/SKILL.md#5-split-prs).
  - Check that each plan is safe to merge after the plans below it alone, under design-feature.md — Split PRs.
  - How one unit is otherwise divided into PRs is the user's choice, or, under autopilot, the planner's; do not review it.
- **Simplicity.** Compare with your sketch. A decision your sketch omits must name a reachable failure it prevents. A narrower variant that meets the same ACs blocks until the plan adopts it or records why it falls short. A reimplemented concept or shared code bent with flags is a finding.

## 3. Classify and report

A finding blocks when the defect is in the contract or design:

- a missing, conflicting, or undecidable obligation;
- a fixture that cannot reach its action;
- an invalid PC;
- an untraced user decision;
- a refactor in the same plan as a feature or fix, or a refactor plan not below the feature or fix plan that needs it;
- a plan not safe to merge after the plans below it alone;
- a plan or stack holding more than one unit of work, or changing a file that another unit in delivery changes (section 2);
- a wrong implementation that every TC accepts.

An implementation mistake that an existing TC would catch during test-first execution is a non-blocking risk; name that TC. Optional hardening and redundant TCs never block.

Complete every check the round covers and report all its findings at once, each with location, consequence, and required correction. Verdict: `READY` when nothing blocks, otherwise `NEEDS CHANGES`. READY ends the review. Unless the request is review-only, the main agent records the verdict with `node $DEV_LIB/bin/dev-stack.js review <plan> ready|needs-changes`, which sets `Status:` and `Spec:` in place and logs the round.
