---
name: review-code
description: "Independently review an implemented plan for TDD proof, test results, correctness, security, scope, and hygiene, and return the verdict the main agent records."
model: sonnet
effort: high
---

# /review-code — Verify the Implementation

Review an `implemented` plan's code independently under [artifact.md — Review](../../rules/artifact.md#review). Run every command in the round's scratch ([plan.md — Review rounds](../../rules/plan.md#review-rounds)), which holds the plan's Branch tip with the open findings' repros applied. A review-only request has no scratch: read the plan's worktree and run only commands that leave its `git status` unchanged. The review base is defined in [plan.md — Verification](../../rules/plan.md#verification).

## Behavior

A re-review covers only what [artifact.md — Review](../../rules/artifact.md#review) lists for a delta review.

- Derive the required outcome from the Goal and contracts before treating the tests as the oracle. Run the TC tests and affected tests yourself at the final tip.
- Trace each AC to assertions at the production boundary. A helper-level test cannot prove authorization, routing, or transaction behavior.
- Compare each test with its approved TC: fixture, distinguishing conditions, action, and expected result, which you check against the contract yourself. Apply the assertion rules in [plan.md — Verification](../../rules/plan.md#verification).
- Check each proof and `test(update)` commit with `dev-check.js proof`, reading the diff of each `--test` path for non-test changes. Every TC has its test in one of them, except under plan.md — Verification's `Type: config` rule.
- Rerun each TC's test at the proof or `test(update)` commit that holds it, except under plan.md — Verification's `Type: config` rule. Run `node $DEV_LIB/bin/dev-check.js red <commit> --plan <plan> --tc TC-<n> --expect <test name> -- <its command>`, adding `--refactor` for a refactor's baseline test and one `--tc` per TC the run proves. When the report gives no command, write one that runs only that test.
- A `red` `BLOCK` is a blocking `ran` finding. On a `PASS` without `--refactor`, read the output and confirm the test fails for the intended missing behavior; a failure for another reason, such as a load or fixture error, is a blocking `ran` finding.
- Passing tests do not override a violated obligation. Code that departs from an AC, TC, step, or DD blocks, including a change of another unit of work under [plan.md — Scope](../../rules/plan.md#scope); a needed spec change follows [plan.md — Changes](../../rules/plan.md#changes).
- Check rationale under [plan.md — Rationale](../../rules/plan.md#rationale). An ID of this plan that the diff adds to code, tests, or commit messages, a missing comment for an invariant a DD's `Why:` states, or a missing decision record that plan.md — Rationale requires, is `located` and blocks. A missing commit body is a note under plan.md — Rationale.
- Break the behavior, not only confirm it. Prove each runtime-behavior finding, including an AC violation, with a run: in the round's scratch, or, for a review-only request, an existing command with crafted inputs that changes no file or shared state. Give the command, its output, the output the contract requires, and the repro.
- Label each finding `ran`, `traced` (failure walked through cited code), `located` (cited `file:line`), or `asserted`; an `asserted` finding names the run that would settle it and never blocks. A step, DD, or TC departure visible in the plan or diff is `located`.

## Affected paths

- Security, data integrity, concurrency, compatibility, and failure paths, under [CODING.md — Impact](../../rules/CODING.md#impact).
- Unnecessary queries, repeated or unbounded work, reimplemented concepts, and shared code bent with flags. Report concrete impact; unbounded or repeated work on a production path, with a location and evidence, blocks.
- Project rules: run [review-change.md — Find](../review-change/SKILL.md#find)'s project-rules pass over the files the Branch changes from the review base; each broken rule, quoted, is `located` and blocks.
- Secrets and debug or conflict artifacts: run `node $DEV_LIB/bin/dev-check.js artifacts <review base> HEAD`, judge each line it lists for review, and read the diff.

Report your conclusion on each AC and the Goal, the decisive evidence, and findings with their label, location, and proof, split into blocking and notes. Return `PASS` when nothing blocks, else `NEEDS CHANGES`.

## Finalize

Unless the request is review-only, the main agent finalizes each round. On `PASS`, it first runs the local checks, TC tests, and affected tests at the Branch tip; a failure makes the verdict `needs-changes`, with the failure as a blocking `ran` finding. It records the verdict with `node $DEV_LIB/bin/dev-stack.js code-review <plan> pass|needs-changes` before repairing or finalizing; [plan.md — Review rounds](../../rules/plan.md#review-rounds) owns the round limit.

After a logged pass, the main agent leaves the worktree on the Branch, sets `Status: reviewed` and `Tip: <tip SHA>` to the SHA the pass names, and hands off to [create-pr.md](../create-pr/SKILL.md). A later change to the Branch returns the plan to `implemented` for another review.
