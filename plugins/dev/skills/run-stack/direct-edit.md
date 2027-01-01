# Direct edit

How [run-stack](SKILL.md) delivers one unit from its `edit.md` ([edit.md](../../rules/edit.md)). The main agent runs no `dev-stack.js` command on the unit.

The main agent records each choice a question settles in the `edit.md`'s Decisions.

When the user's request is not in this session, the `edit.md`'s Requirement stands for it, except for breaking a project rule ([project-rules.md — Conflicts with the work](../../rules/project-rules.md#conflicts-with-the-work)).

Each step below runs in a fresh subagent under [delegation.md — Handoff](../../rules/delegation.md#handoff), except reviewers kept under [review.md — Rounds](../../rules/review.md#rounds):

| Step | Agent, job | Inputs | Delegated | Off-limits | Returns |
|---|---|---|---|---|---|
| direct edit | [executor](../../agents/executor.md), Chunk | the `edit.md`'s absolute path; the rule list; exclusive files: its Edit Points and Test Files, each as its absolute path under the worktree; the worktree's absolute path and branch; the absolute path of each regression patch Evidence names and each script Measurement names; the verification in [Build](#build) | commits on that branch, in that worktree, and its rebuild under [Build](#build) | push, PRs, other branches, creating or removing worktrees; in the main root, any edit, command, or Git operation | files changed, commit SHAs, each check with its result, each Measurement's value, each failed fix-and-verify attempt with its failure, anything unresolved; each proof commit with its test command, test names, and stub paths, or for `config` its check, and any change that needs a file outside its exclusive files or, when `Route:` is `contained`, is not contained under [scope.md — Route](../../rules/scope.md#route), unfixed |
| review fixes | executor, Chunk | the blocking review findings with their evidence; the rule list; the absolute path of each script Measurement names; exclusive files: the direct edit's exclusive files plus each finding's cited files, each as its absolute path under the worktree; the `edit.md`'s absolute path; the worktree's absolute path and branch; the verification in [Review](#review) | commits on that branch in that worktree, including its test files named among the exclusive files, and its rebuild under [Build](#build) | push, merges, other branches, creating or removing worktrees; in the main root, any edit, command, or Git operation | as for direct edit, with each finding's rerun result; a finding whose fix needs a behavior, contract, or scope choice, unfixed, with options as in [design-feature.md — Brief the user](../design-feature/SKILL.md#2-brief-the-user) |
| review-change | [code-reviewer](../../agents/code-reviewer.md); review-change | worktree, branch, and Base; the `edit.md`'s Requirement, Measurement with the absolute path of each script it names, and Issue; each choice of the user's in its Decisions, with any project rule it permits breaking and without the rationale; the rule list, and each conflict between two rules in its Decisions; the user's request; the path of any run brief the Requirement cites, and the unit's directory name in its Units; from a grill-me brief, its Outcomes, Definitions, and Constraints (not Technical choices rationale); the reviewer's model and effort ([review.md — Reviewer](../../rules/review.md#reviewer)); for a re-review, the prior findings and the diff of the repair | nothing | any edit except the report file, commits, refs, posting | the report [review-change.md](../review-change/SKILL.md) specifies |
| project-instruction review | [code-reviewer](../../agents/code-reviewer.md); project-instruction review | worktree, branch, and Base; the change diff; the `edit.md`'s Requirement; the user's request; each user's choice in the `edit.md`'s Decisions that permits breaking a project rule; the rule list, and each conflict between two rules in its Decisions; the reviewer's model and effort and no author discussion ([review.md — Reviewer](../../rules/review.md#reviewer)); for a re-review, the prior findings and the diff of the repair | nothing | any edit except the report file, commits, refs, posting | blocking findings and notes citing the rule's file and `file:line` |

## Checkpoint

The main agent writes a [checkpoint](../handoff/SKILL.md#checkpoint) after [Worktree](#worktree), each chunk's return, each review round, each failed fix it counts, and [Push](#push). It records what [Stop](#stop) lists, with the last step finished and the step in progress in place of the step that stopped, and each review's round and open findings.

## Rerun

Once, before the unit's first step in a run, the main agent reads the unit's state:

1. Run `gh pr list --head <Branch> --state all --json number,state,url`. When it fails, stop the unit with its error. When either of the first two rows below matches, skip steps 2 and 3.
2. Run `git fetch origin +refs/heads/<Base>:refs/remotes/origin/<Base>`. When it fails, stop the unit: its PR needs Base on `origin`.
3. When `git ls-remote --exit-code --heads origin <Branch>` finds the branch and no local one exists, run `git fetch origin refs/heads/<Branch>:refs/heads/<Branch>`. `dev-worktree.js create` reattaches only a local branch.
4. Read the branch and its worktree from Git.

The first row that matches decides:

| State | Next |
|---|---|
| An open or merged PR | the unit is delivered; go to [Clean up](#clean-up) and report the PR |
| Only closed, unmerged PRs, and no answer from the user to deliver the unit again | stop the unit and ask |
| This session, its checkpoint, or a handoff the user gives records a later step in progress or stopped | recreate a missing worktree under [Worktree](#worktree), then continue at that step; at Build, resume it as below |
| Commits on the branch after its merge-base with `origin/<Base>`, or uncommitted changes in its worktree | ask the user as below; without a handoff, recreate a missing worktree under [Worktree](#worktree), then resume [Build](#build) as below |
| Otherwise | start at [Worktree](#worktree) |

For started work that no record covers, ask the user for the handoff's path, or to continue without it. Continuing without it grants fresh review rounds and fix attempts, since their counts are lost.

To resume Build, start a direct-edit chunk in the unit's worktree. Tell it that the existing commits and uncommitted changes are the unit's own, and that it finishes and commits what Build still lacks. It returns everything the direct edit row lists, for the existing commits too. This is not a fix attempt.

## Worktree

Whatever branch the checkout is on, create the unit's worktree under [worktree.md](../../rules/worktree.md), on the `edit.md`'s `Branch:`. Reuse the unit's worktree when it exists.

Then make the rule list under [project-rules.md — Rule list](../../rules/project-rules.md#rule-list) there, on the Edit Points and Test Files.

The run never commits to the checkout's branch or carries its uncommitted changes; a user who wants the change on that branch names it as Base.

## Build

The chunk builds the change by its Type, with the commit subjects of [plan-verification.md](../../rules/plan-verification.md):

1. `fix` or `feature`: a `test(red): <scope>` commit holding only tests (with each regression patch) and throwing stubs where a new API needs them; its tests fail for the missing behavior. The change follows in commits that change no test file. A change to an existing test goes in the `test(red)` commit or a later `test(update): <scope>` commit.
   - A new test that must pass both before and after the change goes in a `test(update): <scope>` commit before the change, and passes there.
2. `refactor`: a `test(baseline): <scope>` commit holding only tests, which pass before the change, then the change. A later test change goes in a `test(update): <scope>` commit that leaves the baseline's files alone.
3. `config`: the change, with a check that fails before it and passes after it, written under [plan-verification.md](../../rules/plan-verification.md), such as a lookup of the changed key.
4. `docs`: the change alone.

A file the change creates must keep its tests under a test path ([test-path.js](../../core/test-path.js)), since `dev-check.js` accepts in-source tests only in a file that exists before the proof commit.

While the branch is unpushed, the chunk may rebuild it from its merge-base with `origin/<Base>` when its history needs a change a new commit cannot make, such as a weak baseline test or a `sequence` failure on an existing commit. It recommits in its Type's order, and each rebuild counts as a fix attempt. After the push, [GIT.md — History](../../rules/GIT.md#history) applies.

Before returning, with every change committed, the chunk reruns these at its final tip, and each must pass: any original reproduction, each Measurement against its Target, the project's local checks, and the affected tests. Except on `Type: docs`, it also runs the `sequence` check from [Checks](#checks) there.

When `sequence --type config` blocks a file that is neither config nor docs, the chunk returns that block unfixed.

## Checks

Except on `Type: docs`, the main agent runs these checks in the worktree, after each chunk returns and before the push:

- `node $DEV_LIB/bin/dev-check.js sequence origin/<Base> --type <Type>`, adding `--test <path>` for each file holding in-source tests outside a test path and `--stub <path>` for each stub the chunk reports.
- For each `--test` path, the main agent reads its diff in each proof and `test(update)` commit; `dev-check.js` cannot tell test code below a file's first test from implementation.
- For each proof commit, `node $DEV_LIB/bin/dev-check.js red <commit> --type <Type> --expect <test name> -- <test command>`, with the chunk's test command and names, adding `--cwd <dir>` for a command that runs from a project directory. The main agent reads its output: a `test(red)` test must fail for the missing behavior, not at a fixture, import, or syntax error.
- For `config`, `node $DEV_LIB/bin/dev-check.js red origin/<Base> --type config -- <check>`, adding `--cwd <dir>` as for a test command.

The main agent checks the chunk's return:

- When the chunk returns a change unfixed for a file outside its exclusive files, or as not contained, the main agent looks for a narrower change. That change must fit the exclusive files and meet the whole requirement. The main agent returns it to the chunk as a fix attempt; when none exists, it stops the unit.
- When a check the chunk reports or the main agent runs fails, the main agent returns a change within its exclusive files to the chunk as a fix attempt. So does a report that lacks a proof commit's test command and names or a `config` check, or a proof commit that holds implementation.
- When `sequence --type config` blocks a file that is neither config nor docs, the main agent stops the unit instead of a fix attempt: the `edit.md` gives a code change `Type: config`. Once the user confirms the code Type, set it in the `edit.md` and resume [Build](#build) with a rebuild.

## Review

A Rule conflict that either review below reports stops the unit, before any repair.

Run brief evidence in review-change's report, `PASS` included, goes through [run-brief.md — Change](../../rules/run-brief.md#change) before any repair or push.

When the chunk's return passes [Checks](#checks) and the project's instructions require a review of the change, the main agent runs the `project-instruction review` row under [review.md — Reviewer](../../rules/review.md#reviewer) and returns its blocking findings to the chunk. The chunk repairs them as a review-fixes chunk does, and after the repair passes [Checks](#checks), the main agent reruns that review, counting rounds under [review.md — Rounds](../../rules/review.md#rounds). Blocking findings at the round limit stop the unit.

Then run [review-change](../review-change/SKILL.md) on the branch in a reviewer under [review.md](../../rules/review.md). A Unit of work finding stops the unit. Delegate the other blocking findings to a review-fixes chunk:

- Except on `Type: config` or `docs`, for each finding about code behavior, the chunk commits a test that fails without the fix as `test(red): <scope>`, then the fix in its own commit on the branch. A finding only about a test is fixed in a `test(update): <scope>` commit.
- On `Type: config`, the chunk fixes each finding in a config commit, with a check as in [Build](#build) item 3.
- On `Type: docs`, the chunk fixes each finding in a commit of its own.
- A finding a new commit cannot fix, such as one about a refactor's baseline test, is fixed by a rebuild.
- Before returning, the chunk reruns each finding's evidence and every check [Build](#build) runs at its final tip, which must pass.

For a finding the chunk returns with options, the main agent gets the decision under [run-stack — Questions](SKILL.md#questions) and returns the finding to the chunk with it. It returns a check failure the chunk reports or the main agent's checks find, or a proof commit's test command and names or a `config` check its report lacks, to the chunk as a fix attempt.

Then send the diff of the repair to the same reviewer for a re-review, and repeat until `PASS`. The main agent counts rounds under [review.md — Rounds](../../rules/review.md#rounds), and a `NEEDS CHANGES` at the round limit stops the unit. Notes are reported, not applied.

## Push

When nothing blocks, check the branch tip:

- When the tip, with no uncommitted or untracked changes, is the head SHA the passing round named and any checks the main agent runs pass there, push with `git push -u origin <branch>`. Open `gh pr create --base <Base>`, with `--draft` unless the user asks for ready, and a body under [GIT.md — Pull requests](../../rules/GIT.md#pull-requests).
- Otherwise send the diff since that SHA, with any uncommitted or untracked changes, to the same reviewer for a re-review.

## Clean up

Once the PR is open, remove the unit's worktree under [worktree.md](../../rules/worktree.md). Keep the `edit.md`.

Report the PR's URL, the review-change findings with their fixes, each decision taken, and each branch or worktree that removal kept, with its reason.

## Stop

A stop ends this unit only. A stop here is a step above that says so, fixes reaching their limit under [CORE.md — Work](../../rules/CORE.md#work), or a decision that waits for the user. The worktree and branch stay.

Report the reason, options, and a recommendation. Give also these, which a handoff records:

- the `edit.md`'s path, the worktree, the branch, and any PR;
- the step that stopped, and any `Failed fixes: <n>/<limit>`;
- each proof commit with its test command, test names, stub paths, and in-source test paths, or the `config` check;
- when [sent back to design-feature](#send-back-to-design-feature), its last finished step, the moved files' paths, and any `-direct` branch;
- which review stopped, its round, and its open blocking findings with their evidence.

The user's answer continues the unit at the step that stopped. After a Unit of work finding, it goes through [Send back to design-feature](#send-back-to-design-feature) instead.

A finding whose fixes reached their limit continues only when the answer grants more attempts, and a review at its round limit only when it grants more rounds.

## Send back to design-feature

When the user's answer sends the unit to plan-backed delivery, or splits it after a Unit of work finding, the main agent runs these steps in order. A step that fails stops the unit, and the next run continues from that step, never at [Rerun](#rerun):

1. Move the `edit.md`, any regression patch, and any Measurement script to the task's temporary directory, so the old unit can no longer be delivered. Keep them until the new units' files exist.
2. When the worktree exists, remove it under [worktree.md](../../rules/worktree.md). When it holds uncommitted changes, ask the user whether to commit or discard them first.
3. When the branch still exists locally, rename it to `<branch>-direct` with `git branch -m`, so no new unit's branch reattaches it.
4. Run [design-feature](../design-feature/SKILL.md) with the moved files, any run brief's path, and `<branch>` as a taken name. Give `plan-backed` as the user's route when the user chose it; for a split, give the finding and no route. Under autopilot, run autopilot's [Design](../autopilot/SKILL.md#2-design) on these inputs instead.
5. Report the new units, any kept branch and any PR the direct edit opened.
