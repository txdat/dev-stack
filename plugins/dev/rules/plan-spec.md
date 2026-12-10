# Plan Spec

## Decisions

Decisions that affect behavior, scope, contracts, the data model, dependencies, or cost belong to the user. Dropping or narrowing anything the user asked for also needs the user's decision.

Other technical choices belong to the agent running design-feature, which records the non-obvious ones as DDs with their rationale.

## Write the spec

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

**Pseudo code.** Pseudo code follows [artifact.md — Pseudo code](artifact.md#pseudo-code).

**Steps.** Order steps by dependency. For new state, record its invariant and initialization in the DD that introduces it. Turn performance, security, and other non-functional commitments into measurable ACs.

Do not write facts that unrelated merges can falsify: line numbers, counts, "the only caller", current config values. When the design depends on a fact about current code, record it as a `PC-n` under the first step that relies on it, with a Check that fails when the fact is false:

- A Check tests structure, never a count: a definition with `grep -q`, or a forbidden use with `! grep -q`. The gate refuses a count of matches, such as `grep -c`, `rg -c`, or `wc -l`, and a Check that is not on the PC's own line.
- A rule over a class of entities or states depends on finding every site that reads or writes that class: make that search a Check.

A contract of a plan below this one follows [plan-stacks.md](plan-stacks.md).

Before removing an existing guard or behavior, find out why it exists.

## Split PRs

A request holding several units of work under [scope.md](scope.md) gets one stack per unit, each in its own directory. design-feature names the units in its brief ([design-feature — Brief the user](../skills/design-feature/SKILL.md#2-brief-the-user)), or, under autopilot, in the stacks it returns. Within one unit, use one plan and one PR unless review needs separable parts or the work holds both a refactor and a feature or fix; judge by distinct behaviors, contracts, and migration risks, not line count.

A refactor is a restructuring of existing code that preserves behavior and could merge alone on Base. A refactor that a feature or fix needs stays in that unit, as its own `Type: refactor` plan below the feature or fix plan; never put both in one plan. A refactor nothing else needs is its own unit. Removing code that the feature or fix replaces or leaves unused belongs to the feature or fix plan.

Each further PR is a plan stacked on the one it needs, correct and safe to merge after its parent alone, with incomplete behavior unexposed. The stack is dependency order and merge order.
