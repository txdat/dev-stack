# Direct edit

How [autopilot](SKILL.md) delivers a unit its Triage routes to a direct edit. These rows follow the prompt and missing-input rules in [SKILL.md — Handoffs](SKILL.md#handoffs). A stop here ends the run under [Finish](SKILL.md#3-finish).

| Step | Agent, job | Inputs | Delegated | Off-limits | Returns |
|---|---|---|---|---|---|
| direct edit | [executor](../../agents/executor.md), Chunk | the change and chosen option; the brief under [SKILL.md — Grill-me brief](SKILL.md#grill-me-brief); exclusive files: the edit points and test files from triage's Locate step, each as its absolute path under the worktree; the Route row that decided it; its Type; the worktree's absolute path and branch; for a bug, the regression patch; each other decision taken for it under [Decisions](decisions.md); the verification in [Build](#build) | commits on that branch, in that worktree, and its rebuild under [Build](#build) | push, PRs, other branches, creating or removing worktrees; in the main root, any edit, command, or Git operation | files changed, commit SHAs, each check with its result, each failed fix-and-verify attempt with its failure, anything unresolved; each proof commit with its test command, test names, and stub paths, or for `config` its check, and any change that needs a file outside its exclusive files or, when [Route](SKILL.md#1-triage) row 5 decided it, is not contained under [scope.md](../../rules/scope.md), unfixed |
| review fixes | executor, Chunk | the direct edit's blocking review-change findings with their evidence; exclusive files: the direct edit's exclusive files plus each finding's cited files, each as its absolute path under the worktree; the worktree's absolute path and branch; each decision passed to the direct edit, including the Route row and Type, or to an earlier review-fixes chunk; the verification in [Review](#review) | commits on that branch in that worktree, including its test files named among the exclusive files, and its rebuild under [Build](#build) | push, merges, other branches, creating or removing worktrees; in the main root, any edit, command, or Git operation | as for direct edit, with each finding's rerun result; a finding whose fix needs a behavior, contract, or scope choice, unfixed, with options as in [design-feature.md — Brief the user](../design-feature/SKILL.md#2-brief-the-user) |
| review-change | [code-reviewer](../../agents/code-reviewer.md); review-change | worktree, branch, and Base; the requirement and `#N`; the user's request, Outcomes, Definitions, and Constraints from [SKILL.md — Grill-me brief](SKILL.md#grill-me-brief) (not Technical choices rationale); the reviewer's model and effort ([review.md — Reviewer](../../rules/review.md#reviewer)); for a re-review, the prior findings and the diff of the repair | nothing | any edit, commits, refs, posting | the report [review-change.md](../review-change/SKILL.md) specifies |
| project-instruction review | [code-reviewer](../../agents/code-reviewer.md); project-instruction review | worktree, branch, and Base; the applicable project instruction files and the change diff; the reviewer's model and effort and no author discussion ([review.md — Reviewer](../../rules/review.md#reviewer)); for a re-review, the prior findings and the diff of the repair | nothing | any edit, commits, refs, posting | blocking findings and notes citing the instruction file and `file:line` |

## Worktree

Whatever branch the checkout is on, create a worktree for each unit and link its dependencies under [worktree.md](../../rules/worktree.md). Name it `<issue>_<slug>`, on a branch named by the project's convention, with target `origin/<Base>`.

The main agent names its branch as a new branch under [worktree.md](../../rules/worktree.md), and its slug must differ from earlier units' of this input. A resume reuses the worktree and branch instead.

The run never commits to the checkout's branch or carries its uncommitted changes; a user who wants the change on that branch names it as Base.

## Build

The chunk builds the change by its Type, with the commit subjects of [plan-verification.md](../../rules/plan-verification.md):

1. `fix` or `feature`: a `test(red): <scope>` commit holding only tests (for a bug, the regression patch) and throwing stubs where a new API needs them; its tests fail for the missing behavior. The change follows in commits that change no test file. A change to an existing test goes in the `test(red)` commit or a later `test(update): <scope>` commit.
2. `refactor`: a `test(baseline): <scope>` commit holding only tests, which pass before the change, then the change. A later test change goes in a `test(update): <scope>` commit that leaves the baseline's files alone.
3. `config`: the change, with a check that fails before it and passes after it, written under [plan-verification.md](../../rules/plan-verification.md), such as a lookup of the changed key.
4. A docs change, such as this dev flow's skills ([scope.md](../../rules/scope.md)), is the change alone.

A file the change creates must keep its tests under a test path ([test-path.js](../../core/test-path.js)), since `dev-check.js` accepts in-source tests only in a file that exists before the proof commit.

While the branch is unpushed, the chunk may rebuild it from its merge-base with `origin/<Base>` when its history needs a change a new commit cannot make, such as a weak baseline test or a `sequence` failure on an existing commit. It recommits in its Type's order, and each rebuild counts as a fix attempt. After the push, [GIT.md — History](../../rules/GIT.md#history) applies.

Before returning, with every change committed, the chunk reruns any original reproduction and the project's local checks and affected tests at its final tip, which must pass.

## Checks

For a direct edit with a Type, the main agent runs these checks in the worktree, after each chunk returns and before the push:

- `node $DEV_LIB/bin/dev-check.js sequence origin/<Base> --type <Type>`, adding `--test <path>` for each file holding in-source tests outside a test path and `--stub <path>` for each stub the chunk reports.
- For each `--test` path, the main agent reads its diff in each proof and `test(update)` commit; `dev-check.js` cannot tell test code below a file's first test from implementation.
- For each proof commit, `node $DEV_LIB/bin/dev-check.js red <commit> --type <Type> --expect <test name> -- <test command>`, with the chunk's test command and names, adding `--cwd <dir>` for a command that runs from a project directory. The main agent reads its output: a `test(red)` test must fail for the missing behavior, not at a fixture, import, or syntax error.
- For `config`, `node $DEV_LIB/bin/dev-check.js red origin/<Base> --type config -- <check>`, adding `--cwd <dir>` as for a test command.

The main agent checks the chunk's return:

- When the chunk returns a change unfixed because it needs a file outside its exclusive files, or, when Route row 5 decided it, is not contained, the main agent looks for a narrower change. That change must fit the exclusive files and meet the whole requirement. The main agent returns it to the chunk as a fix attempt; when none exists, it stops under [Decisions](decisions.md).
- When a check the chunk reports or the main agent runs fails, the main agent returns a change within its exclusive files to the chunk as a fix attempt. So does a report that lacks a proof commit's test command and names or a `config` check, or a proof commit that holds implementation.
- When `sequence --type config` blocks a file that is neither config nor docs, the main agent stops under [Decisions](decisions.md) instead of a fix attempt: triage gave a code change `config`.

## Review

When the chunk's return passes [Checks](#checks) and the project's instructions require a review of the change, the main agent runs the `project-instruction review` row under [review.md — Reviewer](../../rules/review.md#reviewer) and returns its blocking findings to the chunk. The chunk repairs them as a review-fixes chunk does, and after the repair passes [Checks](#checks), the main agent reruns that review, counting rounds under [review.md — Rounds](../../rules/review.md#rounds). Blocking findings at the round limit stop under [Decisions](decisions.md).

Then run [review-change](../review-change/SKILL.md) on the branch in a reviewer under [review.md](../../rules/review.md). Delegate its blocking findings, except a Unit of work finding, which stops under [Decisions](decisions.md), to a review-fixes chunk:

- Except on a `config` direct edit, for each finding about code behavior, the chunk commits a test that fails without the fix as `test(red): <scope>`, then the fix in its own commit on the branch. A finding only about a test is fixed in a `test(update): <scope>` commit.
- On a `config` direct edit, the chunk fixes each finding in a config commit, with a check as in [Build](#build) item 3.
- A finding a new commit cannot fix, such as one about a refactor's baseline test, is fixed by a rebuild.
- Before returning, the chunk reruns each finding's evidence and the local checks and affected tests at its final tip, which must pass.

The main agent decides a finding the chunk returns with options under [Decisions](decisions.md), records the choice in the report, and returns the finding to the chunk. It returns a check failure the chunk reports or the main agent's checks find, or a proof commit's test command and names or a `config` check its report lacks, to the chunk as a fix attempt.

Then send the diff of the repair to the same reviewer for a re-review, and repeat until `PASS`. The main agent counts rounds under [review.md — Rounds](../../rules/review.md#rounds), and a `NEEDS CHANGES` at the round limit stops under [Decisions](decisions.md). Notes are reported, not applied.

## Push

When nothing blocks, check the branch tip:

- When the tip, with no uncommitted or untracked changes, is the head SHA the passing round named and any checks the main agent runs pass there, push with `git push -u origin <branch>`. Open `gh pr create --draft --base <Base>` with a body under [GIT.md — Pull requests](../../rules/GIT.md#pull-requests).
- Otherwise send the diff since that SHA, with any uncommitted or untracked changes, to the same reviewer for a re-review.
