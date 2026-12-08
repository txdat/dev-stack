---
name: autopilot
description: "Drive an issue or requirement through the whole dev flow with auto-approval: triage, fix-bug, create-issue, a direct edit reviewed by review-change or a plan-backed stack, and draft PRs, stopping where a decision needs the user."
model: opus
effort: medium
---

# /autopilot — Requirement to Draft PRs

Take one issue or requirement through triage and delivery to draft PRs. Pass the issue or requirement, or, after a stop, its handoff path and the user's answers ([Resume](resume.md)); any other option or value is reported before triage, and nothing starts. Invoking it authorizes the issues it creates, pushes without force, draft PRs, and `auto-approved` plans; never set `Status: approved`, which is the user's.

This session is the main agent. It locates edit points, routes, decides under [Decisions](decisions.md) every question the planner does not, and runs run-stack, create-issue, create-pr, and every worktree, push, PR, and merge forward itself. Subagents commit and create or remove scratch worktrees only where their skill or step delegates it. `Status:` changes stay with the phase that owns them under [plan.md — Sequence](../../rules/plan.md#sequence).

Every other step runs in a subagent built from its row in [Handoffs](#handoffs):

- Each subagent is fresh, except that one planner serves each design-feature run and every revise step on the stacks it returns, and reviewers are kept under [artifact.md — Review](../../rules/artifact.md#review).
- Where an agent is not installed, the general-purpose agent gets that agent's md file as its instructions and the same row.

Without subagents, run each step here, one at a time, and say so.

## Handoffs

Each prompt:

- names the agent's job and gives [CODING.md](../../rules/CODING.md), the row's inputs, and its delegated and off-limits actions;
- gives the expected return, with any wake mention the harness's delegation rule requires;
- says others share the codebase, and carries any `Failed fixes: <n>/<limit>`.

The subagent runs on the model and effort in the frontmatter of the row's skill. A missing input is supplied before the subagent starts, never guessed; one no source has stops for the user. run-stack's phases take the inputs its step 2 and [artifact.md — Review](../../rules/artifact.md#review) list.

| Step | Agent, job; model of | Inputs | Delegated | Off-limits | Returns |
|---|---|---|---|---|---|
| fix-bug | [inspector](../../agents/inspector.md); fix-bug | report or issue, expected and actual behavior, where it was seen; that autopilot decides for the user under [Decisions](decisions.md), so none needs confirming | fix-bug's scratch, `/tmp` | applying a fix, commits, refs, plan worktrees, shared-environment writes | whether it reproduced, mechanism support, the Proposal, regression patch path, with its other `/tmp` files removed |
| design-feature | [planner](../../agents/planner.md), Design; design-feature | requirement, `#N`, the triage kind, for a bug `Type: fix` with the Proposal and patch path, the user's answers labeled as the user's, any branch names passed as taken, which the plan's `Branch:` must differ from, that it decides for the user under [Decisions](decisions.md) | plan files at their [plan.md — Artifact](../../rules/plan.md#artifact) path | code, tests, Git mutations, worktrees, `dev-stack.js` writes, `approved` or `auto-approved` | each stack's root and plan paths with Status, check results, each decision it took with its options and follow-ups, any `renumber` or `drop` a reshape needs, each question Decisions stops on with options and a recommendation |
| direct edit | [executor](../../agents/executor.md), Chunk; execute-feature | the change and chosen option; exclusive files: the edit points and test files from triage's Locate step, each as its absolute path under the worktree; the Route row that decided it; its Type; the worktree's absolute path and branch; for a bug, the regression patch; each other decision taken for it under [Decisions](decisions.md); the verification in step 2 | commits on that branch, in that worktree, and its rebuild under [Deliver](#2-deliver) | push, PRs, other branches, creating or removing worktrees; in the main root, any edit, command, or Git operation | files changed, commit SHAs, each check with its result, anything unresolved; for a direct edit only: each proof commit with its test command, test names, and stub paths, or for `config` its check, and any change that needs a file outside its exclusive files or, when Route row 5 decided it, is not contained under [scope.md](../../rules/scope.md), unfixed |
| code repairs | executor, Chunk; execute-feature | each blocking review-code finding with any repro, exclusive files, each as its absolute path under the worktree, the worktree's absolute path, Branch, and round; verification under [plan-review-scratch.md](../../rules/plan-review-scratch.md) | commits on that Branch, the verification's `-fix` scratch | the plan and its tests, push, merges, creating or removing worktrees other than the `-fix` scratch; in the main root, any edit, command, or Git operation | as for direct edit, with each finding's rerun result |
| review fixes | executor, Chunk; execute-feature | the direct edit's blocking review-change findings with their evidence; exclusive files: the direct edit's exclusive files plus each finding's cited files, each as its absolute path under the worktree; the worktree's absolute path and branch; each decision passed to the direct edit or to an earlier review-fixes chunk; the verification in step 2 | commits on that branch in that worktree, including its test files named among the exclusive files, and its rebuild under [Deliver](#2-deliver) | push, merges, other branches, creating or removing worktrees; in the main root, any edit, command, or Git operation | as for direct edit, with each finding's rerun result and, for a finding about code behavior, its `test(red)` commit with test command and test names; a finding whose fix needs a behavior, contract, or scope choice, unfixed, with options as in [design-feature.md — Brief the user](../design-feature/SKILL.md#2-brief-the-user) |
| review-change | [code-reviewer](../../agents/code-reviewer.md); review-change | worktree, branch, and Base; the requirement and `#N`; for a re-review, the prior findings and the diff of the repair | nothing | any edit, commits, refs, posting | the report [review-change.md](../review-change/SKILL.md) specifies |

## 1. Triage

1. **Input.** Read an issue (`#N` or URL) with `gh issue view`; anything else is the requirement as written.
2. **Kind.** The kind is `bug` when existing behavior departs from expected, documented, or earlier behavior; anything else is `non-bug`.
   - For a request that reads either way, check the docs, tests, and Git history for the expected behavior. When they establish it and current behavior departs from it, the request is a bug; otherwise, including when the evidence conflicts, it is a non-bug. The evidence, or its absence, is the kind's reason.
   - An input holding several units of work under [scope.md](../../rules/scope.md) is split: triage and deliver each unit in turn, bugs first, then in input order. Every unit keeps the input issue, or the one create-issue makes.
3. **Bug.** Run fix-bug. Stop if the bug does not reproduce, its mechanism stays unsupported, no fix option removes the root cause, or ongoing impact puts containment first under [fix-bug.md — Proposal](../fix-bug/SKILL.md#proposal); otherwise take the option [Decisions](decisions.md) selects. When that option needs behavior no source establishes, the input is a non-bug from Locate on, and every input and Locate source this file gives for a bug still applies to it except `Type: fix`; design-feature picks the plan's Type.
   - A sibling defect the request covers and that option does not fix becomes its own unit, directly after the bug's unit, under [fix-bug.md — Proposal](../fix-bug/SKILL.md#proposal). Its requirement goes in the report with its `Triage` section, never in the issue.
4. **Locate.** Before routing, name every edit point as a file and symbol, or, for a file or symbol the change creates, its path confirmed absent. For a bug whose first fix option is taken, the edit points come from fix-bug's Proposal; otherwise, the main agent reads the code under [explore.md](../explore/SKILL.md). A question reading cannot settle goes to [Decisions](decisions.md).
   - For a code change, also name its test files: for a bug, the regression patch's; otherwise, the file its failing test goes in.
5. **Route.** The first row that matches decides, for a bug and a non-bug alike, before any planning or coding; nothing later changes the route except the user's answer on resume.

   | Row | Condition | Route |
   |---|---|---|
   | 1 | The change needs a [design-system](../design-system/SKILL.md) document | stop under [Decisions](decisions.md) |
   | 2 | The requested change itself needs a write to a shared environment outside Git | stop under [Decisions](decisions.md) |
   | 3 | [scope.md](../../rules/scope.md) sends the change to the direct-edit path | direct edit |
   | 4 | The change is not contained under [scope.md](../../rules/scope.md) | plan-backed |
   | 5 | Otherwise | direct edit |

   The main agent gives a direct edit a Type, which decides its proof under [Deliver](#2-deliver). A bug is `fix`. A non-bug is `feature` for new or changed behavior, `refactor` for a code change that keeps behavior, or `config` for a config change under [plan-verification.md](../../rules/plan-verification.md). A docs change has no Type.

6. **Issue.** Without an input issue, run create-issue once, at the first unit, with each of the input's units: its requirement, or for a bug its problem and expected outcome, as the input states them. Add the first unit's `Triage` section and, for a bug, its diagnosis evidence, and use its `#N` from here on. Give every other `Triage` section, with a later bug's diagnosis evidence, in the report. With an input issue, give every `Triage` section in the report.
   - The `Triage` section gives the kind with its reason, the route with the row that decided it, a direct edit's Type, and the edit points.
   - For a bug, it also lists fix-bug's sibling defects the request does not cover and fix-bug's remediation as follow-ups.

## 2. Deliver

Before delivering each unit, run `git fetch origin +refs/heads/<Base>:refs/remotes/origin/<Base>`, so `origin/<Base>` exists. When it fails, stop under [Decisions](decisions.md): a draft PR needs Base on `origin`.

**Plan-backed.** Run design-feature with the current unit's requirement, the issue, and for a bug `Type: fix` with the proposal and its regression patch. Pass design-feature, as taken, each branch an earlier unit of this input created. It decides its own questions under [Decisions](decisions.md) and returns one stack per unit of work it finds ([plan-spec.md — Split PRs](../../rules/plan-spec.md#split-prs)); a question it returns is a stop under Decisions. Keep it for run-stack's revise steps.

For each stack in the order design-feature returns them, run [run-stack](../run-stack/SKILL.md) `<root> --auto-approve`. It publishes that stack as draft PRs and removes its worktrees once every plan is `reviewed`. Each stack is its own unit of work, which triage did not split out; it keeps the current unit's `Triage` section and route and is not triaged again.

Plan-backed delivery also handles these cases:

- When the planner returns a reshape, run its `renumber` or `drop` and resume it.
- For a change in the third column of the [plan-changes.md](../../rules/plan-changes.md) table on an approved plan, pass the choice to the planner, which revises an unapproved plan above it or writes a new plan ([plan-stacks.md — Reshape](../../rules/plan-stacks.md#reshape)). Then rerun run-stack.
- When run-stack ends with a plan stopped under [plan-changes.md](../../rules/plan-changes.md), apply [Decisions](decisions.md), and pass each choice, labeled as autopilot's, to run-stack's revise step under [Resume](resume.md)'s revise rules. Then rerun run-stack; [Finish](#3-finish)'s stop applies only when Decisions stops.

**Direct edit.** Whatever branch the checkout is on, create a worktree for each unit and link its dependencies under [worktree.md](../../rules/worktree.md). Name it `<issue>_<slug>`, on a branch named by the project's convention, with target `origin/<Base>`. Delegate the change with the edit points and test files from triage's Locate step as its exclusive files, and commits on that branch.

The main agent names its branch as a new branch under [worktree.md](../../rules/worktree.md), and its slug must differ from earlier units' of this input. A resume reuses the worktree and branch instead.

The run never commits to the checkout's branch or carries its uncommitted changes; a user who wants the change on that branch names it as Base.

The chunk builds the change by its Type, with the commit subjects of [plan-verification.md](../../rules/plan-verification.md):

1. `fix` or `feature`: a `test(red): <scope>` commit holding only tests (for a bug, the regression patch) and throwing stubs where a new API needs them; its tests fail for the missing behavior. The change follows in commits that change no test file. A change to an existing test goes in the `test(red)` commit or a later `test(update): <scope>` commit.
2. `refactor`: a `test(baseline): <scope>` commit holding only tests, which pass before the change, then the change. A later test change goes in a `test(update): <scope>` commit that leaves the baseline's files alone.
3. `config`: the change, with a check that fails before it and passes after it, written under [plan-verification.md](../../rules/plan-verification.md), such as a lookup of the changed key.
4. A docs change, such as this dev flow's skills ([scope.md](../../rules/scope.md)), is the change alone.

A file the change creates must keep its tests under a test path ([test-path.js](../../core/test-path.js)), since `dev-check.js` accepts in-source tests only in a file that exists before the proof commit.

While the branch is unpushed, the chunk may rebuild it from its merge-base with `origin/<Base>` when its history needs a change a new commit cannot make, such as a weak baseline test or a `sequence` failure on an existing commit. It recommits in its Type's order, and each rebuild counts as a fix attempt. After the push, never rewrite the branch; fix it with new commits.

Before returning, with every change committed, the chunk reruns any original reproduction and the project's local checks and affected tests at its final tip, which must pass.

For a direct edit with a Type, the main agent runs these checks in the worktree, after each chunk returns and before the push:

- `node $DEV_LIB/bin/dev-check.js sequence origin/<Base> --type <Type>`, adding `--test <path>` for each file holding in-source tests outside a test path and `--stub <path>` for each stub the chunk reports.
- For each `--test` path, the main agent reads its diff in each proof and `test(update)` commit; `dev-check.js` cannot tell test code below a file's first test from implementation.
- For each proof commit, `node $DEV_LIB/bin/dev-check.js red <commit> --type <Type> --expect <test name> -- <test command>`, with the chunk's test command and names. The main agent reads its output: a `test(red)` test must fail for the missing behavior, not at a fixture, import, or syntax error.
- For `config`, `node $DEV_LIB/bin/dev-check.js red origin/<Base> --type config -- <check>`.

The main agent checks the chunk's return:

- When the chunk returns a change unfixed because it needs a file outside its exclusive files, or, when Route row 5 decided it, is not contained, the main agent looks for a narrower change. That change must fit the exclusive files and meet the whole requirement. The main agent returns it to the chunk as a fix attempt; when none exists, it stops under [Decisions](decisions.md).
- When a check the chunk reports or the main agent runs fails, the main agent returns a change within its exclusive files to the chunk as a fix attempt. So does a report that lacks a proof commit's test command and names or a `config` check, or a proof commit that holds implementation.
- When `sequence --type config` blocks a file that is neither config nor docs, the main agent stops under [Decisions](decisions.md) instead of a fix attempt: triage gave a code change `config`.

Otherwise, when the project's instructions require a review of the change, the main agent runs it in a fresh subagent and returns its blocking findings to the chunk. The chunk repairs them as a review-fixes chunk does, and the main agent reruns that review on the repair, counting rounds under [artifact.md — Review](../../rules/artifact.md#review). Blocking findings at the round limit stop under [Decisions](decisions.md).

Then run [review-change](../review-change/SKILL.md) on the branch in a reviewer under [artifact.md — Review](../../rules/artifact.md#review). Delegate its blocking findings, except a Unit of work finding, which stops under [Decisions](decisions.md), to a review-fixes chunk:

- Except on a `config` direct edit, for each finding about code behavior, the chunk commits a test that fails without the fix as `test(red): <scope>`, then the fix in its own commit on the branch. A finding only about a test is fixed in a `test(update): <scope>` commit.
- On a `config` direct edit, the chunk fixes each finding in a config commit, with a check as in item 3.
- A finding a new commit cannot fix, such as one about a refactor's baseline test, is fixed by a rebuild.
- Before returning, the chunk reruns each finding's evidence and the local checks and affected tests at its final tip, which must pass.

The main agent decides a finding the chunk returns with options under [Decisions](decisions.md), records the choice in the report, and returns the finding to the chunk. It returns a check failure the chunk reports or the main agent's checks find, or a proof commit's test command and names or a `config` check its report lacks, to the chunk as a fix attempt.

Then send the diff of the repair to the same reviewer for a re-review, and repeat until `PASS`. The main agent counts rounds under [artifact.md — Review](../../rules/artifact.md#review), and a `NEEDS CHANGES` at the round limit stops under [Decisions](decisions.md). Notes are reported, not applied.

When nothing blocks, check the branch tip:

- When the tip, with no uncommitted or untracked changes, is the head SHA the passing round named and any checks the main agent runs pass there, push with `git push -u origin <branch>`. Open `gh pr create --draft --base <Base>` with a body under [CODING.md — Pull requests](../../rules/CODING.md#pull-requests).
- Otherwise send the diff since that SHA, with any uncommitted or untracked changes, to the same reviewer for a re-review.

## 3. Finish

When every step the run includes completes, remove, under [worktree.md](../../rules/worktree.md), each worktree the direct edit created that is still registered, and, on a resumed run, delete the handoff it resumed from under [handoff.md](../handoff/SKILL.md).

Any other outcome is a stop and ends the run with its worktrees kept. That covers a stop under [Decisions](decisions.md), fixes reaching their limit under [CORE.md — Work](../../rules/CORE.md#work), a resume's failed `remove` or `git branch -m`, or run-stack ending with a plan not `published`.

On a stop, write a [handoff](../handoff/SKILL.md) recording the input, the options, the kind and route with their reasons, the step that stopped, and any `Failed fixes: <n>/<limit>`. Also record:

- for a plan-backed run, each stack's root plan path, marking the roots run-stack has not run on, or, before any plan is saved, the planner's open questions with their options;
- for a direct edit, its Type, edit points and test files, proof commits with their test commands, worktree, branch, any PR, its review-change round, and its open blocking findings with their evidence;
- for a resume's failed `remove` or `git branch -m`, that step, whether `remove` succeeded, and the route as plan-backed by the user's answer;
- for a split input, the issue's `#N`, the undelivered units, and each delivered unit's worktrees, branches, and PRs;
- after a route switch on resume, any kept `<branch>-direct` branch and any draft PR the direct edit opened.

Report:

- the issue, and each unit's `Triage` section;
- after a route switch on resume, any kept `<branch>-direct` branch and any draft PR the direct edit opened;
- each PR's URL, and each branch or worktree that removal kept, with its reason;
- the review-change findings with their fixes;
- when run-stack ran, each run-stack's report with its plans grouped, without its tree;
- when run-stack ran, the trees from `node $DEV_LIB/bin/dev-stack.js tree <issue>` in one text block:
  - list below it each stack directory this run worked on, and any error `tree` prints;
  - direct-edit units have no stack, so they are not in it.

List every decision taken for the user in one table for the user to audit, with columns Decision, Options, Why, and Plan. The table lists each `DD-*` whose Choice ends `by autopilot`, from every plan in each stack this run worked on, then each decision recorded only in the report.

Then list what needs the user: each stop's reason, options, and recommendation, with any round such as `3/3` and any `Failed fixes: <n>/<limit>`, and the handoff path. CI follows CORE.md — Work: cite known results or report it unverified.
