---
name: autopilot
description: "Drive an issue or requirement through the whole dev flow with auto-approval: triage, fix-bug, create-issue, a direct edit reviewed by review-change or a plan-backed stack, and draft PRs, stopping where a decision needs the user."
model: opus
effort: medium
---

# /autopilot — Requirement to Draft PRs

Take one issue or requirement through triage and delivery to draft PRs. Pass the issue or requirement, or, after a stop, its handoff path and the user's answers ([Resume](#resume)); any other option or value is reported before triage, and nothing starts. Invoking it authorizes the issues it creates, pushes without force, draft PRs, and `auto-approved` plans; never set `Status: approved`, which is the user's.

This session is the main agent. It locates edit points, routes, decides under [Decisions](#decisions) every question the stack's planner does not, and runs run-stack, create-issue, create-pr, and every worktree, push, PR, and merge forward itself. Subagents commit and create or remove scratch worktrees only where their skill or step delegates it. `Status:` changes stay with the phase that owns them under [plan.md — Sequence](../../rules/plan.md#sequence).

Every other step runs in a subagent built from its row in [Handoffs](#handoffs):

- Each subagent is fresh, except that one planner serves the stack's design-feature and every revise step after it, and reviewers are kept under [artifact.md — Review](../../rules/artifact.md#review).
- Where an agent is not installed, the general-purpose agent gets that agent's md file as its instructions and the same row.

Without subagents, run each step here, one at a time, and say so.

## Handoffs

Each prompt names the agent's job, gives [CODING.md](../../rules/CODING.md), the row's inputs, delegated and off-limits actions, and expected return, says others share the codebase, and carries any `Failed fixes: <n>/<limit>`. The subagent runs on the model and effort in the frontmatter of the row's skill. A missing input is supplied before the subagent starts, never guessed; one no source has stops for the user. run-stack's phases take the inputs its step 2 and [artifact.md — Review](../../rules/artifact.md#review) list.

| Step | Agent, job; model of | Inputs | Delegated | Off-limits | Returns |
|---|---|---|---|---|---|
| fix-bug | [inspector](../../agents/inspector.md); fix-bug | report or issue, expected and actual behavior, where it was seen; that autopilot decides for the user under [Decisions](#decisions), so none needs confirming | fix-bug's scratch, `/tmp` | applying a fix, commits, refs, plan worktrees, shared-environment writes | whether it reproduced, mechanism support, the Proposal, regression patch path, with its other `/tmp` files removed |
| design-feature | [planner](../../agents/planner.md), Design; design-feature | requirement, `#N`, the triage type, for a bug `Type: fix` with the Proposal and patch path, the user's answers labeled as the user's, any branch names passed as taken, which the plan's `Branch:` must differ from, that it decides for the user under [Decisions](#decisions) | plan files at their [plan.md — Artifact](../../rules/plan.md#artifact) path | code, tests, Git, worktrees, `dev-stack.js` writes, `approved` or `auto-approved` | plan paths with Status, check results, each decision it took with its options and follow-ups, any `renumber` or `drop` a reshape needs, each question Decisions stops on with options and a recommendation |
| direct edit | [executor](../../agents/executor.md), Chunk; execute-feature | the change and chosen option; exclusive files: the edit points and test files from triage's Locate step, each as its absolute path under the worktree; the Route row that decided it; the worktree's absolute path and branch; for a bug, the regression patch; each other decision taken for it under [Decisions](#decisions); the verification in step 2 | commits on that branch, in that worktree; the revert-and-restore in step 2 | push, PRs, other branches, creating or removing worktrees; in the main root, any edit, command, or Git operation | files changed, commit SHAs, each check with its result, anything unresolved; for a direct edit only: for a code change, its revert-and-restore run, and any change that needs a file outside its exclusive files or, when Route row 5 decided it, is not contained under [plan.md — Scope](../../rules/plan.md#scope), unfixed |
| code repairs | executor, Chunk; execute-feature | each blocking review-code finding with any repro, exclusive files, each as its absolute path under the worktree, the worktree's absolute path, Branch, and round; verification under [plan.md — Review rounds](../../rules/plan.md#review-rounds) | commits on that Branch, the verification's `-fix` scratch | the plan and its tests, push, merges, creating or removing worktrees other than the `-fix` scratch; in the main root, any edit, command, or Git operation | as for direct edit, with each finding's rerun result |
| review fixes | executor, Chunk; execute-feature | the direct edit's blocking review-change findings with their evidence; exclusive files: the direct edit's exclusive files plus each finding's cited files, each as its absolute path under the worktree; the worktree's absolute path and branch; each decision passed to the direct edit or to an earlier review-fixes chunk; the verification in step 2 | commits on that branch in that worktree, including its test files named among the exclusive files; the revert-and-restore in step 2 | push, merges, other branches, creating or removing worktrees; in the main root, any edit, command, or Git operation | as for direct edit, with each finding's rerun result and, for a finding about code behavior, its revert-and-restore run; a finding whose fix needs a behavior, contract, or scope choice, unfixed, with options as in [design-feature.md — Brief the user](../design-feature/SKILL.md#2-brief-the-user) |
| review-change | [code-reviewer](../../agents/code-reviewer.md); review-change | worktree, branch, and Base; the requirement and `#N`; for a re-review, the prior findings and the diff of the repair | nothing | any edit, commits, refs, posting | the report [review-change.md](../review-change/SKILL.md) specifies |

## 1. Triage

1. **Input.** Read an issue (`#N` or URL) with `gh issue view`; anything else is the requirement as written.
2. **Bug or feature.** A bug is existing behavior that departs from expected, documented, or earlier behavior; anything else is a feature.
   - For a request that reads either way, check the docs, tests, and Git history for the expected behavior. When they establish it and current behavior departs from it, the request is a bug; otherwise, including when the evidence conflicts, it is a feature. The evidence, or its absence, is the type's reason.
   - An input holding several units of work under [plan.md — Scope](../../rules/plan.md#scope) is split: triage and deliver each unit in turn, bugs first, then in input order. Every unit keeps the input issue, or the one create-issue makes.
3. **Bug.** Run fix-bug. Stop if the bug does not reproduce, its mechanism stays unsupported, no fix option removes the root cause, or ongoing impact puts containment first under [fix-bug.md — Proposal](../fix-bug/SKILL.md#proposal); otherwise take the option [Decisions](#decisions) selects. When that option needs behavior no source establishes, the input is a feature from Locate on, and every input and Locate source this file gives for a bug still applies to it except `Type: fix`; design-feature picks the plan's Type.
   - A sibling defect the request covers and that option does not fix becomes its own unit, directly after the bug's unit, under [fix-bug.md — Proposal](../fix-bug/SKILL.md#proposal). Its requirement goes in the report with its `Triage` section, never in the issue.
4. **Locate.** Before routing, name every edit point as a file and symbol, or, for a file or symbol the change creates, its path confirmed absent. For a bug whose first fix option is taken, the edit points come from fix-bug's Proposal; otherwise, the main agent reads the code under [explore.md](../explore/SKILL.md). A question reading cannot settle goes to [Decisions](#decisions).
   - For a code change, also name its test files: for a bug, the regression patch's; otherwise, the file its failing test goes in.
   - When an edit point or test file is in a file that an earlier unit's unmerged PR changes, this unit waits under [plan.md — Stacks](../../rules/plan.md#stacks): stop under [Decisions](#decisions), leaving it and every later unit undelivered.
5. **Route.** The first row that matches decides, for a bug and a feature alike, before any planning or coding; nothing later changes the route except the user's answer on resume.

   | Row | Condition | Route |
   |---|---|---|
   | 1 | The change needs a [design-system](../design-system/SKILL.md) document | stop under [Decisions](#decisions) |
   | 2 | The requested change itself needs a write to a shared environment outside Git | stop under [Decisions](#decisions) |
   | 3 | [plan.md — Scope](../../rules/plan.md#scope) sends the change to the direct-edit path | direct edit |
   | 4 | The change is not contained under [plan.md — Scope](../../rules/plan.md#scope) | plan-backed |
   | 5 | Otherwise | direct edit |

6. **Issue.** Without an input issue, run create-issue once, at the first unit, with each of the input's units: its requirement, or for a bug its problem and expected outcome, as the input states them. Add the first unit's `Triage` section and, for a bug, its diagnosis evidence, and use its `#N` from here on. Give every other `Triage` section, with a later bug's diagnosis evidence, in the report. With an input issue, give every `Triage` section in the report.
   - The `Triage` section gives the type with its reason, the route with the row that decided it, and the edit points. A unit that waits at Locate has route `pending`.
   - For a bug, it also lists fix-bug's sibling defects the request does not cover and fix-bug's remediation as follow-ups.

## 2. Deliver

**Plan-backed.** Run design-feature with the current unit's requirement, the issue, and for a bug `Type: fix` with the proposal and its regression patch. It decides its own questions under [Decisions](#decisions) and returns the stack; a question it returns is a stop under Decisions. Keep it for run-stack's revise steps.

Run [run-stack](../run-stack/SKILL.md) `<root> --auto-approve`, which publishes the stack as draft PRs and removes its worktrees once every plan is `reviewed`.

Plan-backed delivery also handles these cases:

- When the planner returns a reshape, run its `renumber` or `drop` and resume it.
- Before the unit's first run-stack, the main agent checks every plan of the stack for a file that an earlier unit's unmerged PR changes. A hit makes this unit wait as in [Triage](#1-triage) Locate, with its plans saved in `planning`; run-stack does not start.
- A later review-feature finding on the root that it changes a file an earlier unit's unmerged PR changes also makes the unit wait. The main agent records the verdict as run-stack does, then `dev-stack.js stop <root> "waits on <PR URLs>"` before rerunning `next`. On a stacked plan, the finding stops for the user under [Decisions](#decisions).
- For a change in the third column of the [plan.md — Changes](../../rules/plan.md#changes) table on an approved plan, pass the choice to the planner, which revises an unapproved plan above it or writes a new plan ([plan.md — Stacks](../../rules/plan.md#stacks)). Then rerun run-stack.
- When run-stack ends with a plan stopped under [plan.md — Changes](../../rules/plan.md#changes), apply [Decisions](#decisions), and pass each choice, labeled as autopilot's, to run-stack's revise step under [Resume](#resume)'s revise rules. Then rerun run-stack; [Finish](#3-finish)'s stop applies only when Decisions stops.

**Direct edit.** On Base, the default branch unless the issue names one, create a worktree and link its dependencies under [plan.md — Worktree](../../rules/plan.md#worktree). Name it `<issue>_<slug>`, on a branch named by the project's convention, with target `origin/<Base>`. Delegate the change with the edit points and test files from triage's Locate step as its exclusive files, and commits on that branch.

The chunk builds the change:

1. A code change starts with a failing test (for a bug, from the regression patch), shown failing and committed, then the change, shown passing. A docs or declarative config change, such as this dev flow's skills ([plan.md — Scope](../../rules/plan.md#scope)), is the change alone.
2. Before returning, with every change committed, the chunk reruns any original reproduction and the project's local checks and affected tests at its final tip, which must pass.
3. For a code change, before returning, the chunk also runs the revert-and-restore, below.

The revert-and-restore runs with every change committed: `node $DEV_LIB/bin/dev-worktree.js revert-check <worktree> <test SHA> -- <test command>`. It reverts each non-test file changed since the test commit, runs the tests, and restores those files, leaving `git status` clean. It exits 0 only when the tests fail; report its output.

- Pass each test file whose path has no test directory or test name, such as `_test.` or `.spec.`, with `--keep <path>`, so it stays.
- Never revert by hand, stash, or reset.

The main agent checks the chunk's return:

- When the chunk returns a change unfixed because it needs a file outside its exclusive files, or, when Route row 5 decided it, is not contained, the main agent looks for a narrower change. That change must fit the exclusive files and meet the whole requirement. The main agent returns it to the chunk as a fix attempt; when none exists, it stops under [Decisions](#decisions).
- When a check the chunk reports fails, or a code change's report lacks the revert-and-restore run, the main agent returns a change within its exclusive files to the chunk as a fix attempt.

Otherwise, when the project's instructions require a review of the change, the main agent runs it in a fresh subagent and returns its blocking findings to the chunk. The chunk repairs them as a review-fixes chunk does, and the main agent reruns that review on the repair, counting rounds under [artifact.md — Review](../../rules/artifact.md#review). Blocking findings at the round limit stop under [Decisions](#decisions).

Then run [review-change](../review-change/SKILL.md) on the branch in a reviewer under [artifact.md — Review](../../rules/artifact.md#review). Delegate its blocking findings, except a Unit of work finding, which stops under [Decisions](#decisions), to a review-fixes chunk:

- For each finding about code behavior, the chunk commits a test that fails without the fix, then the fix in its own commit on the branch, with the finding's evidence rerun and the local checks and affected tests passing.
- Before returning, the chunk reruns the checks at its final tip and runs the revert-and-restore for each such finding, with that finding's test commit as `<test SHA>` and `--to <fix SHA>`, so only that fix's files revert.

The main agent decides a finding the chunk returns with options under [Decisions](#decisions), records the choice in the report, and returns the finding to the chunk. It returns a check failure the chunk reports, or a revert-and-restore run its report lacks, to the chunk as a fix attempt.

Then send the diff of the repair to the same reviewer for a re-review, and repeat until `PASS`. The main agent counts rounds under [artifact.md — Review](../../rules/artifact.md#review), and a `NEEDS CHANGES` at the round limit stops under [Decisions](#decisions). Notes are reported, not applied.

When nothing blocks, check the branch tip:

- When the tip, with no uncommitted or untracked changes, is the head SHA the passing round named, push with `git push -u origin <branch>`. Open `gh pr create --draft --base <Base>` with a body under the PR body rules in [create-pr.md](../create-pr/SKILL.md).
- Otherwise send the diff since that SHA, with any uncommitted or untracked changes, to the same reviewer for a re-review.

## 3. Finish

When every step the run includes completes, remove, under [plan.md — Worktree](../../rules/plan.md#worktree), each worktree the direct edit created that is still registered, and, on a resumed run, delete the handoff it resumed from under [handoff.md](../handoff/SKILL.md).

Any other outcome is a stop and ends the run with its worktrees kept. That covers a stop under [Decisions](#decisions), fixes reaching their limit under [CORE.md — Work](../../rules/CORE.md#work), a resume's failed `remove` or `git branch -m`, or run-stack ending with a plan not `published`.

On a stop, write a [handoff](../handoff/SKILL.md) recording the input, the options, the type and route with their reasons, the step that stopped, and any `Failed fixes: <n>/<limit>`. Also record:

- for a plan-backed run, the root plan path, or, before any plan is saved, the planner's open questions with their options;
- for a direct edit, its edit points and test files, worktree, branch, any PR, its review-change round, and its open blocking findings with their evidence;
- for a resume's failed `remove` or `git branch -m`, that step, whether `remove` succeeded, and the route as plan-backed by the user's answer;
- for a split input, the issue's `#N`, the undelivered units, and each delivered unit's worktree, branch, and PR;
- for a waiting unit, any root plan path and the URL of every PR of each earlier unit it waits on;
- after a route switch on resume, any kept `<branch>-direct` branch and any draft PR the direct edit opened.

Report:

- the issue, and each unit's `Triage` section;
- after a route switch on resume, any kept `<branch>-direct` branch and any draft PR the direct edit opened;
- each PR's URL, and each branch or worktree that removal kept, with its reason;
- the review-change findings with their fixes, and run-stack's report when it ran.

List every decision taken for the user in one table for the user to audit, with columns Decision, Options, Why, and Plan. The table lists each `DD-*` whose Choice ends `by autopilot`, from every plan in the stack, then each decision recorded only in the report.

Then list what needs the user: each stop's reason, options, and recommendation, with any round such as `3/3` and any `Failed fixes: <n>/<limit>`, and the handoff path. CI follows CORE.md — Work: cite known results or report it unverified.

## Decisions

The stack's planner, or this session without subagents, applies this section to the questions its design-feature and revise steps raise; the main agent applies it to every other.

On a question from triage, a subagent, or a review, or a stop under [plan.md — Changes](../../rules/plan.md#changes):

- For a bug fix, take fix-bug's first fix option that includes every fix the user states as a constraint. When none does, stop under "no option meets the whole requirement".
- For any other question, take the narrowest option that meets the whole requirement under [design-feature.md — Keep it simple](../design-feature/SKILL.md#4-keep-it-simple), and the recommended one among equally narrow options.
- A fix the requirement proposes follows [design-feature.md — Understand](../design-feature/SKILL.md#1-understand).

Never drop or narrow what the requirement asks for. Report each wider option as a follow-up, and record the choice as autopilot's: in a DD as `Choice: <option>, by autopilot` while the plan is unapproved ([plan.md — Changes](../../rules/plan.md#changes)), otherwise in the report.

This covers behavior, scope, contracts, the data model, dependencies, cost, and the PR split, including splitting, merging, inserting, or dropping plans under [plan.md — Stacks](../../rules/plan.md#stacks). An approved plan follows the [plan.md — Changes](../../rules/plan.md#changes) table; after its `auto-reopen`, revise the plan under [Resume](#resume)'s revise rules and rerun step 2's run-stack.

Stop for the user only when:

- a needs-changes verdict lands at or past a review's round limit, such as `3/3`, or fixes reach their limit, such as `Failed fixes: 3/3`;
- no option meets the whole requirement;
- the change needs a design-system document, whose approval is the user's;
- a bug does not reproduce, its mechanism stays unsupported, no fix option removes the root cause, or ongoing impact puts containment first;
- the requested change itself would write to a shared environment outside Git; a live operation that only remediates after the fix is a follow-up;
- an input no source has is missing ([Handoffs](#handoffs));
- a unit waits for an earlier unit's PRs to merge ([Triage](#1-triage) Locate);
- review-feature finds that a stacked plan, whose parent is approved, changes a file an earlier unit's unmerged PR changes;
- review-change finds that a direct edit holds more than one unit of work, which no review-fixes chunk can split;
- an approved plan's AC, TC, PC, or step cannot be met or followed as written, or it needs a contract from below, and `auto-reopen` refuses it.

## Resume

A resume is `/dev:autopilot <handoff path> <answers>`. It takes the options and state from the handoff and checks them against Git, `gh`, and, for a plan-backed run with a saved root, `dev-stack.js next <root>`; a mismatch is reported, and nothing starts. Otherwise it continues at the step that stopped, with the answers labeled as the user's:

- **Triage:** rerun step 1 on the stopped unit of a split input, or on the input, skipping create-issue when the handoff has `#N`.
- **Split input:** after the stopped unit completes, start each undelivered unit at step 1 in turn, skipping create-issue.
- **Waiting unit:** when every PR it waits on has merged, revise each saved plan of the unit under [run-stack.md — Continue after a stop](../run-stack/SKILL.md#continue-after-a-stop): the planner records the merged PRs in its `Scope` and reruns its PC Checks against Base. Then run step 2's run-stack on its saved root, or start it at step 1 when it has none, then each undelivered unit in turn; each skips create-issue. Otherwise report the unmerged PRs and stop.
- **Plan-backed, before any plan is saved:** resume design-feature, or rerun it with the answers when its planner is gone.
- **Plan-backed, before publication:** run-stack's revise step, under the rules below.
- **Direct edit:** continue at the step that stopped, reusing its worktree, branch, and any PR. An answer that chooses plan-backed instead switches the route in these steps, in order:
  1. Remove the worktree under [plan.md — Worktree](../../rules/plan.md#worktree).
  2. When `remove` reports the branch kept, rename it to `<branch>-direct` with `git branch -m`, so no plan Branch reattaches it.
  3. Report any kept branch, any draft PR the direct edit opened, and the new route labeled as the user's answer, and record them for [Finish](#3-finish).
  4. Run step 2's plan-backed delivery, passing `<branch>` to design-feature as taken.

  A failed step 1 or 2 is a stop under [Finish](#3-finish); resuming it reruns the switch from the failed step.
- **Direct-edit review:** continue on the open review-change findings, reusing the worktree; a finding whose fixes reached their limit continues only when the answers grant more attempts, and a review at its round limit only when they grant more rounds.

Before publication, approved plans stay frozen under [plan.md — Changes](../../rules/plan.md#changes). Run run-stack's revise step on the stopped plan and each plan above it that the answers change, where unapproved. Give it the stop's findings, the user's answers, and the main agent's choices from [Decisions](#decisions) labeled as autopilot's, stating that the planner decides the rest for the user under Decisions.

A revision ends a stop only as [run-stack.md — Stops](../run-stack/SKILL.md#stops) says. Then run step 2's run-stack, which re-reviews, auto-approves, and publishes them.

An answer that changes a plan the user approved, or one `auto-reopen` refused, comes with the user's `dev-stack.js reopen <plan>`. A user's answer that changes no plan, such as more review rounds or fix attempts, comes with that `resume` and goes straight to run-stack.
