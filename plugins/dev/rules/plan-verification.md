# Verification

The review base is where the Branch leaves its PR target: for Base, the merge-base with `origin/<Base>` (or local Base without one); for the parent plan's Branch, its tip (local, or `origin/<branch>`), which the Branch must contain.

Test-first:

1. **RED.** Turn each TC's fixture, action, and expected result into a test. Run it at the review base: it must fail for the intended missing behavior — fixture, import, and syntax failures do not count. A refactor instead gives each TC a test, new or edited from an existing one, that passes at the review base.
2. Commit only the tests, plus throwing stubs where a new API or code not yet generated needs them, as `test(red): <scope>`, or, without stubs, `test(baseline): <scope>` for a refactor. The gate counts these subjects. Run `node $DEV_LIB/bin/dev-check.js proof <commit> [--test <path>] [--stub <path>]` and read the diff.
3. **GREEN.** Implement, run the tests, and commit the implementation separately. When it is unclear whether an assertion really depends on the behavior, break the behavior briefly and confirm the test fails.

Rules:

- If a fixture cannot be built or an expected result would need invented semantics, stop under [plan-changes.md](plan-changes.md). Never take an expected result from production output, and never relax an obligation to make a test pass.
- Never move a TC's test into a commit that also changes implementation to make it load; stub what it lacks under step 2, and when no stub makes it load, stop under [plan-changes.md](plan-changes.md).
- A refactor's baseline test must call only code present where it must pass, since a throwing stub would make it fail. When it cannot, stop under [plan-changes.md](plan-changes.md).
- A test change that no TC holds, new or existing, goes in a proof commit or a later `test(update)` commit, never in a commit that also changes implementation.
- Restructuring test code must keep each scenario's distinguishing conditions and expected result.
- Assertions must tell the required result from a plausible wrong one. Snapshots, mock-call checks, and mocked adapters standing in for queries or transactions are weak evidence.
- At the plan's tip, run the project's local checks (such as lint, build, and the checks CI runs), its TC tests, and affected tests, selected under [CODING.md — Tests](CODING.md#tests).
- execute-feature's per-TC report gives each TC's test file and name, the proof or `test(update)` commit holding it, and its result at the Branch tip. Where step 1 or the revised-plan rule below runs the test, the report adds the command and failing output (a refactor's passing). For a `Type: config` plan, it gives each TC check's command and its results at the review base and the tip.
- Except for a `Type: config` plan, each TC's report entry also gives a command that runs only that test from the repository root; its output must name the test. review-code reruns it with `dev-check.js red` at the commit that holds the test ([review-code.md — Behavior](../skills/review-code/SKILL.md#behavior)).
- A revised plan re-executed on a Branch that already holds commits of an earlier revision proves only its new and changed TCs. Here an implementation commit is any commit other than a proof commit, a merge, or a `test(update): <scope>` commit; for a feature, fix, or refactor plan, the gate counts `test(update)` as neither proof nor implementation.
  - When the Branch's latest proof commit has no implementation commit after it, the new and changed TCs' tests go in a `test(update)` commit, with any throwing stubs step 2 allows. Those tests must fail (a refactor's pass) at that proof commit's parent.
  - Otherwise, the tests of TCs the Branch tip does not meet go in a new proof commit, failing there for the intended missing behavior, and the implementation follows. A refactor whose revision changes its implementation instead puts its new and changed TCs' tests in a new baseline commit, passing at the Branch tip, before that change.
  - Every other test change, including deleting the tests of removed TCs, goes in a `test(update)` commit.
  - A `Type: config` plan changes its config and reruns its TC checks.
- A `Type: config` plan skips RED and its commit. Its TCs are checks of the config, such as a lookup of each key, and each must fail at the review base and pass at the Branch tip. A check that passes at both is a local check, not a TC; schema validation is one.
- A config check must read the config the way the application does, through its loader or the tool that consumes the file. Without either, it must parse the file and look up the key, such as with `jq` or `yq`; a line match proves no more than the diff.
- The gate requires a `Type: config` plan's commits to change only config files, known by extension or name, such as `.json`, `.yaml`, or `Dockerfile`, and docs, known by extension. A change to any other file takes its code Type.
- A dependency change, such as a version bump in a manifest or lockfile, takes its code Type, even where the gate cannot tell it from config.

## Rationale

The plan is never committed, so execute-feature carries its reasons into what ships, from the RED commit on:

- Each test's name must state the behavior its AC requires.
- An invariant that a DD's `Why:` states, such as an ordering, a state invariant, or why a guard exists, must go in a comment where the code enforces it. Where the file format has no comments, write it in the body of the implementation or repair commit that applies it.
- Write a choice among a DD's options in the body of the implementation or repair commit that applies it: the choice, the options rejected, and why.
- A DD that sets a boundary, contract, or pattern beyond this plan must go in the project's decision records when the project's instructions or an existing directory, such as `docs/adr/`, name where they go. Otherwise write it in the body of the implementation or repair commit that applies it.

review-code reports a missing commit body as a note, never a block, since review-code runs before publication, and [worktree.md — Plan worktrees](worktree.md#plan-worktrees) forbids rewriting the Branch until then.

Never cite this plan's IDs in code, tests, or commits; the plan is never committed, so restate the reason.
