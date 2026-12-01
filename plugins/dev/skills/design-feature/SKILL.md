---
name: design-feature
description: "Design a feature, fix, or refactor plan before implementation: decisions, acceptance criteria, concrete test cases, ordered steps, and a stack of plans when the work needs several PRs."
model: opus
effort: medium
---

# /design-feature — Write a Plan

Write a plan another agent can implement test-first without inventing behavior. Follow [plan.md](../../rules/plan.md) for the schema and shared rules. Use [design-system.md](../design-system/SKILL.md) when system boundaries change and [frontend-design.md](../../rules/frontend-design.md) for UI work.

## 1. Understand

Inspect the relevant code, contracts, and conventions; for work from an architecture document's `DC-n`, check the document first under [documents.md](../../rules/documents.md). Pick the Base branch: the default branch unless the user names one, or the parent's for a stacked plan. Name the plan's own Branch after the project's convention.

Resolve what the requirement means before writing:

- Define every term, value, and derivation the outcome depends on. "Rank by percentage" must say what is ranked and what the numerator and denominator are.
- Existing code shows current behavior, not necessarily intended behavior.
- Treat a fix or mechanism the request proposes as a hypothesis unless the user states it as a constraint; design for the outcome it protects.
- Never write a plan around TBDs or assumptions. If ambiguity appears later, stop, resolve it, and revise everything it affects.

## 2. Brief the user

Before creating the plan file, send one brief and wait for the answer:

- **Goal:** <intended outcome>
- **Scope:** in <…>; out <…>
- **Outcomes:**
  1. <one observable outcome per future AC>
- **Decisions:**

  | # | Choice | Options | Tradeoffs | Recommendation |
  |---|--------|---------|-----------|----------------|
- **Units of work:** <each unit of work and its outcome; omit for one>
- **Stack:** <prN — branch — parent — outcome, root first; omit for one PR>

Decisions that affect behavior, scope, contracts, the data model, dependencies, or cost belong to the user. List each with one recommendation and its options, among them the narrowest variant that meets the whole requirement under [Keep it simple](#4-keep-it-simple), even when you do not recommend it. Dropping or narrowing anything the user asked for also needs the user's decision.

Other technical choices are yours; record the non-obvious ones as DDs with their rationale.

When the task says you decide for the user under [autopilot.md — Decisions](../autopilot/SKILL.md#decisions), send no brief and wait for no answer. In that case, decide each decision this step gives the user under that section, which never drops or narrows what the user asked for, and return each decision with its options.

Record every decision as a `DD-n` and cite it rather than repeating it.

## 3. Write the spec

**ACs.** Write ACs before TCs. Each states one observable outcome, its source, and Success and Failure results decidable without reading a TC. Describe behavior, not mechanism, unless a mechanism is a stated constraint. Make subjective requirements decidable with a measure or a concrete scenario. Then ask: could every AC pass while the Goal still fails? Fix the gap before writing TCs.

For each new boundary, stored state, or asynchronous result, cover each applicable item with an AC or list it as out in `Scope`:

- **Boundary:** who may call it, and the result for a caller who may not.
- **Asynchronous result:** where the client reads the result, and what it reads while the work is pending.
- **Stored state:** how long it lives, and what happens after.
- **Failure path:** what happens on failure, including partial work.

**TCs.** Give each TC a concrete fixture, action, and expected result:

- The fixture holds enough data to derive the expected result. Use exact values; express allowed variability as a set, tolerance, or invariant.
- Compute the expected result from the contract, not from the planned implementation; show the calculation when it decides the outcome.
- Cover a case only when a requirement demands it or a reachable input, state, or failure could violate an obligation. Do not invent capabilities, impossible states, or limits, and do not assume a guard exists — inspect it.
- Keep the set focused: one scenario per materially different behavior or failure mechanism, no category matrix. Optional hardening is a follow-up suggestion, not an AC.
- Challenge the set: name plausible wrong implementations, and make sure some TC fails each one.

**Steps.** Order steps by dependency. For new state, record its invariant and initialization in the DD that introduces it. Turn performance, security, and other non-functional commitments into measurable ACs.

Do not write facts that unrelated merges can falsify: line numbers, counts, "the only caller", current config values. When the design depends on a fact about current code, record it as a `PC-n` under the first step that relies on it, with a Check that fails when the fact is false:

- A Check tests structure, never a count: a definition with `grep -q`, or a forbidden use with `! grep -q`. The gate refuses a count of matches, such as `grep -c`, `rg -c`, or `wc -l`, and a Check that is not on the PC's own line.
- A rule over a class of entities or states depends on finding every site that reads or writes that class: make that search a Check.

A contract of a plan below this one follows [plan.md — Stacks](../../rules/plan.md#stacks).

Before removing an existing guard or behavior, find out why it exists.

## 4. Keep it simple

Reuse code that implements the same concept, per [CODING.md — Changes and evidence](../../rules/CODING.md#changes-and-evidence), and handle cases the contract treats alike through one path.

For each decision that adds abstraction, a scan or unbounded read, state, a dependency, or coordination, its DD names the failure that would occur without it and why a narrower variant would not do; drop the decision otherwise. Of options that meet the same requirement, the narrowest adds the fewest of these, then changes the fewest files. Count every place that must separately enforce a new rule as a cost. Name the code the change deletes.

## 5. Split PRs

A request holding several units of work under [plan.md — Scope](../../rules/plan.md#scope) gives each unit of work its own route; each plan-backed one gets its own stack from its own design-feature run. Name them in the brief, design the one the user picks, and report the undesigned units of work. When you decide for the user, design the unit of work the supplied issue describes, else the first in [autopilot.md — Triage](../autopilot/SKILL.md#1-triage)'s order, and return the undesigned units of work.

The stack links the supplied issue only when it describes the stack's unit of work. Report or return each undesigned unit of work with the supplied issue when it describes only that unit of work, else with none; design-feature never runs create-issue.

Within a unit of work, use one plan and one PR unless review needs separable parts or the work holds both a refactor and a feature or fix. Judge by distinct behaviors, contracts, and migration risks, not line count.

A refactor is a restructuring of existing code that preserves behavior and could merge alone on Base. When the work holds both a refactor and a feature or fix, the refactor is its own `Type: refactor` plan, below the feature or fix plan that needs it; never put both in one plan. Removing code that the feature or fix replaces or leaves unused belongs to the feature or fix plan.

Each further PR is a plan stacked on the one it needs, correct and safe to merge after its parent alone, with incomplete behavior unexposed. The stack is dependency order and merge order.

Propose the stack in the brief; beyond the refactor split, the user chooses the split, or you when the task says you decide for the user. Write its plans root first under [plan.md — Stacks](../../rules/plan.md#stacks); a later split, merge, insert, or drop follows that section.

## 6. Finish

Link the issue [Split PRs](#5-split-prs) assigns the stack, or record `Issue: none` and `0` in the directory name. Before handoff, run every PC Check in one batch, `node $DEV_LIB/bin/dev-check.js pcs <plan> --cwd <checkout>`, against the inspected branch: the PR target, or Base while that branch does not exist. A Check may fail only when an earlier step establishes its fact; read each FAIL against that step. Save the plan at its [plan.md — Artifact](../../rules/plan.md#artifact) path with `Status: planning`.

Then, from the repository, run `node $DEV_LIB/bin/dev-stack.js check <root plan>`: the review-feature gate, minus its parent-approval and stop checks, on every plan in the stack not yet approved. Fix each reported block within the recorded DDs and rerun until every plan passes, under the attempt limit in [CORE.md — Work](../../rules/CORE.md#work). A pass proves shape, not correctness. Hand the stack to [review-feature.md](../review-feature/SKILL.md) only after it passes.

## 7. Revise after review

Revise only an unapproved plan; an approved plan follows [plan.md — Changes](../../rules/plan.md#changes). On NEEDS CHANGES or a stop's findings:

1. Correct each blocking finding within the recorded DDs and the user's answers.
   - A finding that a plan or the stack holds another unit of work needs a decision under the paragraph below: which unit of work the stack keeps. When you decide for the user, keep the unit of work the stack's `Issue:` and requirement describe, or, when they describe several, the first in [autopilot.md — Triage](../autopilot/SKILL.md#1-triage)'s order.
   - Then edit each other unit of work out of a plan that also holds the kept one, or return a `drop` for plans that hold only it. Report each removed unit of work to the user, or return it when a task gave you this job.
   - When a plan holding only another unit of work cannot be dropped under [plan.md — Stacks](../../rules/plan.md#stacks), the stack keeps that unit of work instead. When plans of more than one unit of work cannot be dropped, or an approved plan holds more than one, stop and report it as a decision.
   - When the stack's `Issue:` describes a removed unit of work and not the kept one, stop and report it as a decision. Otherwise each removed unit of work follows the issue rule in [Split PRs](#5-split-prs).
2. Rerun the PC Checks the change touches with `dev-check.js pcs <plan> --cwd <checkout> PC-<n> ...`, and the stack check from step 6.
3. Re-review under [artifact.md — Review](../../rules/artifact.md#review).

A finding that needs a new or changed decision goes to the user with options as in [Brief the user](#2-brief-the-user). When the task says you decide for the user, decide it under [autopilot.md — Decisions](../autopilot/SKILL.md#decisions) and return it with its options.

After a reopen, the revision takes the user's answers, or after `auto-reopen` the choices labeled autopilot's. On a plan executed before, execute-feature updates its tests ([execute-feature.md](../execute-feature/SKILL.md)).
