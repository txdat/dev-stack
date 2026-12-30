---
name: review-code
description: "Independently review an implemented plan before create-pr."
model: sonnet
effort: high
---

# /review-code — Verify the Implementation

Review an `implemented` plan's code independently under [review.md](../../rules/review.md). Run every command in the round's scratch ([plan-review-scratch.md](../../rules/plan-review-scratch.md)), which holds the plan's Branch tip with the open findings' repros applied. A review-only request has no scratch: read the plan's worktree and run only commands that leave its `git status` unchanged. The review base is defined in [plan-verification.md](../../rules/plan-verification.md).

## Behavior

[review.md — Rounds](../../rules/review.md#rounds) owns what a re-review covers.

- Derive the required outcome from the Goal and contracts before treating the tests as the oracle. Run the TC tests and affected tests yourself at the final tip.
- Trace each AC to assertions at the production boundary. A helper-level test cannot prove authorization, routing, or transaction behavior.
- Compare each test with its approved TC: fixture, distinguishing conditions, action, and expected result, which you check against the contract yourself. Apply the assertion rules in [plan-verification.md](../../rules/plan-verification.md).
- Check each proof and `test(update)` commit with `dev-check.js proof`, reading the diff of each `--test` path for non-test changes. Every TC has its test in one of them, except under plan-verification.md's `Type: config` rule.
- Rerun each TC's test at the proof or `test(update)` commit that holds it, except under plan-verification.md's `Type: config` rule. Run `node $DEV_LIB/bin/dev-check.js red <commit> --plan <plan> --tc TC-<n> --expect <test name> -- <its command>`, adding `--refactor` for a refactor's baseline test, one `--tc` per TC the run proves, and `--cwd <dir>` for a command that runs from a project directory. When the report gives no command, write one that runs only that test.
  - For a test renamed in a later `test(update)` commit, run `red` at its proof commit under [plan-verification.md](../../rules/plan-verification.md).
- For a `Type: config` plan, rerun each TC's check with `node $DEV_LIB/bin/dev-check.js red <review base> --plan <plan> --tc TC-<n> -- <its check>`, adding `--cwd <dir>` as for a test. It requires the check to fail at the review base and pass at the Branch tip.
- A `red` `BLOCK` is a blocking `ran` finding. On a `PASS` without `--refactor`, read the output and confirm the test fails for the intended missing behavior; a failure for another reason, such as a load or fixture error, is a blocking `ran` finding.
- Passing tests do not override a violated obligation. Code that departs from an AC, TC, step, or DD blocks, including a change of another unit of work under [scope.md](../../rules/scope.md); a needed spec change follows [plan-changes.md](../../rules/plan-changes.md). A difference from a DD's pseudo code alone is no departure ([artifact.md — Pseudo code](../../rules/artifact.md#pseudo-code)).
- Check rationale under [plan-verification.md — Rationale](../../rules/plan-verification.md#rationale). Each of these is `located` and blocks: an ID of this plan added to code, tests, or commit messages; a missing invariant comment from a DD's `Why:` where the format allows comments; or a missing required decision record. A missing commit body or commit-body invariant in a commentless format is a note.
- Break the behavior, not only confirm it. Prove each runtime-behavior finding, including an AC violation, with a run: in the round's scratch, or, for a review-only request, an existing command with crafted inputs that changes no file or shared state. Give the command, its output, the output the contract requires, and the repro.
- Label each finding under [review.md — Code review](../../rules/review.md#code-review).

## Affected paths

- Security, data integrity, concurrency, compatibility, and failure paths, under [CODING.md — Impact](../../rules/CODING.md#impact).
- Unnecessary queries, repeated or unbounded work, reimplemented concepts, and shared code bent with flags. Report concrete impact; unbounded or repeated work on a production path, with a location and evidence, blocks.
- Project rules: run the [review.md — Code review](../../rules/review.md#code-review) project-rules pass over the files the Branch changes from the review base; each broken rule, quoted, is `located` and blocks. Where the plan demands what a rule forbids, report a Rule conflict instead, under [project-rules.md — Conflicts with the work](../../rules/project-rules.md#conflicts-with-the-work).
- Secrets and debug or conflict artifacts: run `node $DEV_LIB/bin/dev-check.js artifacts <review base> HEAD`, judge each line it lists for review, and read the diff.

Report the reviewed Branch tip SHA, your conclusion on each AC and the Goal, the decisive evidence, and findings with their label, location, and proof, split into blocking and notes, and the rule files and conflicts the project-rules pass lists. Return `PASS` when nothing blocks, else `NEEDS CHANGES`.

## Finalize

Unless the request is review-only, the main agent finalizes each round. On `PASS`, it first runs the local checks, TC tests, and affected tests at the Branch tip; a failure makes the verdict `needs-changes`, with the failure as a blocking `ran` finding. It records the verdict with `node $DEV_LIB/bin/dev-stack.js code-review <plan> pass <reviewed SHA>`, the SHA the report names, or `code-review <plan> needs-changes`, before repairing or finalizing. [plan-review-rounds.md](../../rules/plan-review-rounds.md) owns the round limit.

A pass is refused when that SHA is not the Branch tip. Send the diff between them to the same reviewer for a re-review; never pass the new tip's SHA instead.

The logged pass sets `Status: reviewed` and `Tip:`. The main agent then leaves the worktree on the Branch and hands off to [create-pr.md](../create-pr/SKILL.md). A later change to the Branch returns the plan to `implemented` for another review.
