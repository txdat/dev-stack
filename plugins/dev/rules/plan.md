# Plan-Backed Delivery

The shared contract for application plans. Phase skills say how to do each phase; this file owns what they share. [artifact.md](artifact.md) owns artifact naming, prose language, and how every review runs.

## Scope

The workflow applies when the user invokes a phase — design-feature, review-feature, execute-feature, review-code, or create-pr — or [run-stack](../skills/run-stack/SKILL.md), which runs review-feature through create-pr, or [autopilot](../skills/autopilot/SKILL.md), for the changes it routes plan-backed. It covers application code and developer tooling other than this dev flow, with their tests, including refactors.

Docs, declarative config, and this dev flow — its skills and its [scripts](../bin) with their tests — take the direct-edit path under [CORE.md — Work](CORE.md#work). Inside plan work, such a change of the plan's unit of work goes on the plan's Branch with its implementation, after its proof commit.

The exception is a `Type: config` plan: a declarative config change that must merge as its own PR within a stack, such as a flag a plan above it reads.

A mixed change follows the workflow for its code.

A unit of work is a set of changes connected by chains of needs: change X needs change Y when X fails to build, fails its ACs or tests, or is unsafe to merge without Y. A change that needs no other change, and that no other change needs, is its own unit. Sharing files or an issue is not a need.

Each unit takes its own plan-backed stack or direct edit, and its own PRs. A unit may span several plans of one stack, such as a refactor below the feature that needs it; no plan, stack, or PR holds two units.

A change is contained when it stays in one module and changes no contract, data model, dependency, or rollout behavior. fix-bug recommends a contained change for a direct edit and any other change the workflow covers for plan-backed delivery; [autopilot.md — Triage](../skills/autopilot/SKILL.md#1-triage) owns autopilot's routing.

A module is a package, a service, or, in a repository with neither, a top-level source directory. Every directory inside one module, such as `src/board/` and `src/extension/` of a single-package repository, is part of that module.

## Sequence

**design-feature → review-feature → user sets `Status: approved` (or run-stack `--auto-approve` sets `auto-approved`) → execute-feature → review-code → create-pr**

| Status | Set by |
|---|---|
| `planning` | design-feature, a revision before approval, the user's `dev-stack.js reopen`, or autopilot's `dev-stack.js auto-reopen` |
| `needs-changes`, `ready` | review-feature's verdict, recorded with `Spec:` |
| `approved` | the user only, from `ready` |
| `auto-approved` | `dev-stack.js approve`, from `ready`, on a stack that `dev-stack.js autopilot` claimed ([Changes](#changes)); gates treat it as `approved` |
| `implemented` | execute-feature, or the main agent after any change to a `reviewed` plan's Branch, such as a merge forward ([Worktree](#worktree)) |
| `reviewed` | the main agent, after a review-code pass that `dev-stack.js code-review` logged at the Branch tip, with `Tip:` set to that tip |
| `published` | create-pr's `dev-publish.js publish` |

A gate blocks each phase until its entry status holds, and blocks every gated phase on a stopped plan ([run-stack.md — Stops](../skills/run-stack/SKILL.md#stops)) or a frozen one ([Changes](#changes)). The create-pr gate also blocks a `reviewed` plan whose last logged review-code verdict is not a pass at its `Tip:`. No phase resumes or edits a published plan.

## Artifact

One plan delivers one PR. Plans live in the main working tree (`node $DEV_LIB/bin/dev-utils.js main-root`), never a linked worktree, at `docs/plans/<issue>_<slug>/pr<N>.spec.md`, the directory named under [artifact.md — Naming and language](artifact.md#naming-and-language). One directory holds one stack; a parent's number is below its children's.

Plans are never committed: the code, its tests, and the PR carry what ships ([Rationale](#rationale)). Git must ignore `docs/plans/` through the global excludes file or `.git/info/exclude`, never a committed `.gitignore`; the gates and `dev-stack.js check` block when Git does not ignore it. Never run `git clean -x`; it deletes plans.

Every phase takes exactly one plan path, absolute or under `~`, or a `@` file mention of one, `@<path>`, resolved in the caller's directory. So `@docs/plans/<issue>_<slug>/pr<N>.spec.md` resolves only from the main working tree; a phase running in a worktree takes the absolute path. Never pick a plan by slug or recency.

Prose follows [artifact.md — Naming and language](artifact.md#naming-and-language).

## Schema

Write these lines unfenced in the plan:

```text
# <title>
Status: planning
Spec: -
Tip: -
Type: feature|fix|refactor|config
Base: <branch>
Branch: <branch>
Issue: #N|none
Stacks On: pr<K>
## Goal
## Scope
<in / out>
## Design Decisions
DD-1 — <decision>
  Options: <considered> | Choice: <chosen, by whom> | Why: <rationale, derivation>
## Acceptance Criteria
AC-1 — <observable outcome>
  Source: <goal, contract, or requirement>
  Success: <observable result>
  Failure: <violating result>
## Test Cases
TC-1 — <scenario>
  Proves: AC-1
  Fixture: <concrete inputs and starting state>
  Action: <operation or event sequence>
  Expected: <exact result and final state, including what must not change>
## Implementation Steps
ST-1 — <change, files/symbols> — satisfies TC-1
  PC-1 — <fact about current code the step relies on> — Check: <command that fails when the fact is false>
```

The header is the `<Key>: <value>` lines between the title and the first `##` heading, outside code fences, one field per line, each key once. The review-feature gate blocks a repeated key, and other gates read only a key's first line.

`Spec:` binds the last verdict to the spec it judged, set by `node $DEV_LIB/bin/dev-stack.js review`; `Tip:` is the Branch tip review-code passed. Both start as `-` and change in place. `Branch:` is the plan's PR branch, never a protected branch; [CODING.md — Ownership](CODING.md#ownership) chooses Base and lists the protected branches. `Stacks On:` names the parent plan in this directory, numbered below this one; the root omits it. The PR targets the parent's Branch, or Base for the root.

Optional sections: `## Context`, `## Affected Existing Tests` (how to find them and the expected effect). Omit Design Decisions when there are none.

IDs are `AC`, `TC`, `ST`, `PC`, and `DD`, numbered from 1, never renumbered or reused. Declare each at the start of a line in its own section, outside code fences. List IDs one by one, never as ranges. Cite only this plan's IDs; refer to other artifacts by path. Each TC proves exactly one AC, and every AC, TC, and ST is linked.

The gate checks this shape at review-feature and review-code. At review-feature it also requires each AC's `Source:`, `Success:`, and `Failure:`, each TC's `Fixture:`, `Action:`, and `Expected:`, and each DD's `Options:`, `Choice:`, and `Why:`. Each of these fields must carry a value, on the lines after the declaration and before the next ID declaration, `##` heading, or unindented line that is not a field.

## Changes

After approval only `Status:` and `Tip:` change: the spec is frozen. The user approves by changing `ready` to `approved`, leaving `Spec:` as it is. Only autopilot, through run-stack `--auto-approve`, runs `dev-stack.js autopilot <root>`, which claims the stack in its log, and `dev-stack.js approve`, which sets `auto-approved` and refuses a plan of an unclaimed stack. Execution decides only details that are not design choices, such as names and internal structure.

A claim is a log row that starts with `stack: autopilot`. `dev-stack.js autopilot <root>` writes `stack: autopilot`, and a second claim changes nothing. `dev-stack.js release <root>` removes every claim row, an older build's `stack: autopilot <owner>` included.

[dev-stack.js](../bin/dev-stack.js) records each verdict, approval, stop, `resume`, `reopen`, `auto-reopen`, and autopilot claim in the stack directory's `log`, and `release` removes a claim. [dev-check.js](../bin/dev-check.js) records each `red` rerun there; only those two write the log. dev-stack.js binds each approval, the user's included, to the spec hash approved; `next` and `check` record the user's approval.

The gates and `next` block a plan whose spec, or a spec below it, changed since its approval, or whose Status went back below `approved`. A plan is unapproved when its Status is below `approved` and it has no approval since its last reopen.

The plugin's [gate](../core/gate-check.js) refuses an agent's call that:
- sets `approved`
- moves an unapproved plan to `approved` or later other than through `dev-stack.js approve`
- returns an approved plan below `approved` other than through `dev-stack.js auto-reopen`
- changes a frozen plan's spec or a published plan, or moves or deletes a plan the stack log names
- runs `dev-stack.js resume` or `reopen`, or writes to the stack log other than by running dev-stack.js or dev-check.js

It refuses an edit tool's call before it lands. Before a shell call, it snapshots the current repository's plans. After the call, it restores any plan or stack log changed in a way the list above refuses, judged by the stack log as it then stands. A lost log line goes back without dropping lines added meanwhile.

The gate catches mistakes and shortcuts, not an agent set on evading it:
- It cannot tell a verdict or claim that dev-stack.js logged from one no review or autopilot run backs.
- A claim no one releases stays, so `approve` then refuses nothing on that stack.
- A claim names no instance, so two autopilot runs on one stack share it, and the first `release` ends it for both. No check tells that a claim's holder is gone.
- A background job that changes plans after its call returns goes unchecked.
- A change the user makes to the same repository's plans while a shell call runs is kept when the stack log records it, such as a `reopen` and the approval after it. Any other such change is restored, so the user makes it again.
- It cannot tell the user's `resume` or `reopen` from a log line a shell command forged. A `resume` or `reopen` line written while a shell call runs stays, so the same call may revise and re-approve the plan; the call's report tells the main agent to tell the user.
- A shell command that only contains a stack-log write as text, such as test code in a heredoc, is refused too.

Edit a file that holds a stack-log write as text with an edit tool, never a shell command.

Each case in the table below, including a failed PC, needs a decision and stops the work it affects until the decision is taken. The main agent brings the user options, tradeoffs, and a recommendation; under autopilot, [autopilot.md — Decisions](../skills/autopilot/SKILL.md#decisions) decides instead unless it stops. The next step depends on the plan:

| Plan | Its spec cannot be met or followed as written, or it needs a contract from a plan below | New scope, a changed behavior, a different PR split, or a contract plans above it need |
|---|---|---|
| unapproved | set `planning`, revise, and re-review | the same |
| approved by the user, or `auto-approved` outside autopilot | stop; the user decides whether to run `dev-stack.js reopen <plan>` | the plan continues, with no stop recorded on it; the change goes to an unapproved plan above it, a new plan stacked on it, or a new plan inserted above it where [Stacks](#stacks) allows |
| whose approval is `auto-approved`, under autopilot | `dev-stack.js auto-reopen <plan>`, then revise and re-review | as for the user's approval |

[run-stack.md — Stops](../skills/run-stack/SKILL.md#stops) owns what `reopen` and `auto-reopen` change and when `auto-reopen` refuses. Until a reopen, an approved plan's Branch takes only code and test fixes that meet its ACs, TCs, and Goal as written, and its worktree stays.

## Stacks

When a goal needs several PRs, each gets its own plan, and the plans form a stack in one directory that shares the issue. Every plan but the root, the lowest-numbered, stacks on one parent; a parent may carry several children. A plan's parent, the parent's parent, and so on are the plans below it.

One issue may hold several stacks, one directory each, since each unit of work takes its own ([Scope](#scope)). Review enforces the unit rule; the gate reads no prose, so it cannot.

Two plans neither of which is below the other change disjoint files; when they cannot, stack one on the other. This applies only within one unit.

Units are peers: each starts on Base and proceeds independently, even when two units of one issue change a common file. The author of the PR that merges later resolves any conflict, as between any PRs; no phase does.

A contract between plans belongs to the plan that provides it, in its Design Decisions or a contract file it ships, proven by its ACs and TCs.

A child is designed against the specs below it as if implemented. It cites none of their IDs: it restates each contract fact it relies on as a PC. The PC's Check greps the providing plan's spec, by its absolute path, for the exact name relied on, such as a field or symbol, so a mismatched name fails before review.

A child uses the parent's Base. Its review requires the parent `approved` or later; its execution and code review require it `reviewed`. Its integration TCs exercise the real code below it; mocks of the contract do not prove integration.

The stack publishes at once as the last step: when every plan in it is `reviewed`, create-pr runs once, on the root, and publishes every plan. A published plan never becomes a parent; work that needs a published plan waits for its stack to merge and starts a new stack directory on Base.

The user, or autopilot, may split, merge, insert, or drop unapproved plans ([Changes](#changes)) whose Branch does not exist, that have no worktree, and that are not stopped. A plan executed once is revised instead, an approved plan stays as it is, and a stopped plan waits until its stop ends ([run-stack.md — Stops](../skills/run-stack/SKILL.md#stops)). A merge never combines a refactor plan with a feature or fix plan ([design-feature.md — Split PRs](../skills/design-feature/SKILL.md#5-split-prs)).

The main agent runs `node $DEV_LIB/bin/dev-stack.js` `renumber` and `drop`; the planner writes or folds the plans. The main agent removes a plan only through `drop`, which relabels its log lines.

- `renumber <root plan> <old>=<new> ...` renames plans with the `Stacks On:` lines and log lines naming them, keeping each parent's number below its children's.
- `drop <plan>` deletes a plan and stacks its children on its parent; for the root, its lowest-numbered child becomes the root and the others stack on it.

To split or insert, renumber the plans above the new one, write it, and stack the plan above it on it; to merge, fold one plan into the other, then drop it. Repoint every contract PC path that names a moved or dropped plan. Each reshaped plan returns to review-feature, since its spec changed.

## Worktree

Each plan has its own worktree at `~/wt/<repo>-<issue>_<slug>-pr<N>`, found by that path, never recorded.

- Create any worktree only with `node $DEV_LIB/bin/dev-worktree.js create <name> <branch> <target>`. A plan's is `create <issue>_<slug>-pr<N> <Branch> <target>`, where target is the PR target: `origin/<Base>` (local Base without one), or the parent plan's Branch for a stacked plan. On an existing Branch it reattaches that Branch as it is, so a worktree that went missing is recreated the same way.
- One phase runs in a worktree at a time, on the plan's own Branch. The worktree stays until create-pr removes it after publishing the whole stack.
- Remove any worktree `dev-worktree.js create` made, including a plan's, only with `node $DEV_LIB/bin/dev-worktree.js remove <worktree>`. It deletes a clean worktree, then its local branch only when `origin` has the same tip, and prints `deleted <branch>` or `kept <branch>`. When it lists ignored files, check them for unrelated work, then rerun it with `--ignored-checked`. Report each `kept <branch>` with its reason and each worktree it refuses, which stays; never discard its changes.
- `link-deps <worktree>` links installed dependencies from the main root. Before any command that changes a linked dependency directory, run `isolate-dep <worktree> <name>`; installing through the symlink corrupts the main root.
- Run code, tests, and branch Git operations in the worktree. Never stash, reset, or clean to get past unrelated changes in the worktree or the main root.
- Fix a plan on its own Branch. Then the main agent merges it forward into each child whose Branch exists, then each changed child into its children, each in its own worktree once no phase runs there. It reruns each merged-into plan's local checks, TC tests, and affected tests, and sets each that was `reviewed` to `implemented`, so review-code runs again. Never rebase, reset, or force-push. `dev-stack.js next` names this merge `merge-forward`.

## Review rounds

A verdict holds while the spec and the specs below it are unchanged: the spec hash ignores only the header's Status, Spec, and Tip lines, and [dev-stack.js](../bin/dev-stack.js) compares it with `Spec:`. The execute-feature, review-code, and create-pr gates require a current ready `Spec:`; create-pr requires one for every plan in the stack.

The main agent records each review-feature verdict with `dev-stack.js review <plan> ready|needs-changes` and each review-code verdict with `code-review <plan> pass|needs-changes`; each prints the round as `<k>/<limit>`. The limit starts at 3. A needs-changes verdict at or past the limit is a held stop; the table in [run-stack.md — Stops](../skills/run-stack/SKILL.md#stops) owns how `resume`, `reopen`, and `auto-reopen` change the counts.

A review-code pass ends its review phase, and the next one counts from 1 with limit 3. A ready verdict does not reset the count, so a plan ready at its limit, such as `3/3`, whose spec then changes is re-reviewed at `4/3`, where a needs-changes verdict stops it.

A needs-changes verdict counts as a round, never as a failed fix. A failed fix is a fix-and-verify attempt whose own verification fails, such as a review-code repair that fails before re-review.

The main agent logs each failed fix-and-verify attempt on a plan approved or later, its own or one a subagent returns, with `node $DEV_LIB/bin/dev-stack.js fix-failed <plan> "<failure>"`. It prints `Failed fixes: <n>/<limit>`:

- The logged count spans every failure on the plan. A stop reason's own `Failed fixes` text never counts.
- At the limit the plan is under a held stop until the user's `resume`, which grants three more.
- A review-code pass, `reopen`, or `auto-reopen` restarts the count with limit 3.

A review-code repair's verification runs the local checks and the plan's TC and affected tests at the repaired tip. When any blocking `ran` finding carries a repro, it also runs each such finding's command in one `scratch <issue>_<slug>-pr<N>-r<round>-fix <tip SHA> <repro> ...`. Whoever runs the verification creates that scratch and removes it with `scratch-remove` after the run; the main agent reruns that verification after a delegated repair.

Each scratch name in this section is the output of `node $DEV_LIB/bin/dev-worktree.js scratch-name <plan> <round> [<kind>]`, where `<kind>` is the suffix after `-r<round>-`, such as `fix` or `v2`. Never build a name by hand.

Outside a review-only request, each review-code round runs in a scratch the main agent creates from the plan's worktree with `node $DEV_LIB/bin/dev-worktree.js scratch <issue>_<slug>-pr<N>-r<round> <tip SHA> [<repro> ...]`, passing each open finding's saved repro. It gives the scratch's path to the reviewer, who runs every command there.

When the round's `scratch` reports a repro as not applying, the main agent retries without it and gives that finding to the reviewer to rebuild. On a tip that changes a dependency manifest, it runs `isolate-dep` and installs in each scratch it opens.

Each `ran` finding from the reviewer carries its repro from `scratch-diff <scratch> -- <its files>`, which the main agent saves under `/tmp` before ending the round with `scratch-remove`. A `ran` finding from the main agent's own tip check ([review-code.md — Finalize](../skills/review-code/SKILL.md#finalize)) carries no repro.

Before repairing, the main agent reruns the command of every blocking `ran` finding that carries a repro in one fresh `scratch <issue>_<slug>-pr<N>-r<round>-v <tip SHA> <repro> ...`, then removes it. The main agent removes each scratch below after its run:

- When `scratch` reports a repro as not applying, the main agent retries `-r<round>-v` without that repro. It reruns that finding alone in `scratch <issue>_<slug>-pr<N>-r<round>-v<k> <tip SHA> <repro>`, numbering `<k>` from 1. A repro that does not apply even alone counts as not reproducing.
- A finding that does not reproduce goes back to the reviewer once, in `scratch <issue>_<slug>-pr<N>-r<round>-f<k> <tip SHA>`, numbering `<k>` from 1. The main agent saves any rebuilt repro under `/tmp` before removing that scratch. The reviewer's answer is not a verdict and records no round.
  - The main agent then reruns the rebuilt repro in `scratch <issue>_<slug>-pr<N>-r<round>-v<k> <tip SHA> <repro>`, continuing the `<k>` numbering. If it still does not reproduce, the main agent relabels it `traced`, `located`, or `asserted` by the evidence left.

## Verification

The review base is where the Branch leaves its PR target: for Base, the merge-base with `origin/<Base>` (or local Base without one); for the parent plan's Branch, its tip (local, or `origin/<branch>`), which the Branch must contain.

Test-first:

1. **RED.** Turn each TC's fixture, action, and expected result into a test. Run it at the review base: it must fail for the intended missing behavior — fixture, import, and syntax failures do not count. A refactor instead gives each TC a test, new or edited from an existing one, that passes at the review base.
2. Commit only the tests, plus throwing stubs where a new API needs them, as `test(red): <scope>`, or `test: baseline <scope>` for a refactor. The gate counts these subjects. Run `node $DEV_LIB/bin/dev-check.js proof <commit> [--test <path>] [--stub <path>]` and read the diff.
3. **GREEN.** Implement, run the tests, and commit the implementation separately. When it is unclear whether an assertion really depends on the behavior, break the behavior briefly and confirm the test fails.

Rules:

- If a fixture cannot be built or an expected result would need invented semantics, stop under [Changes](#changes). Never take an expected result from production output, and never relax an obligation to make a test pass.
- Restructuring test code must keep each scenario's distinguishing conditions and expected result.
- Assertions must tell the required result from a plausible wrong one. Snapshots, mock-call checks, and mocked adapters standing in for queries or transactions are weak evidence.
- At the plan's tip, run the project's local checks (such as lint, build, and the checks CI runs), its TC tests, and affected tests, selected under [CODING.md — Tests](CODING.md#tests).
- execute-feature's per-TC report gives each TC's test file and name, the proof or `test(update)` commit holding it, and its result at the Branch tip. Where step 1 or the revised-plan rule below runs the test, the report adds the command and failing output (a refactor's passing). For a `Type: config` plan, it gives each TC check's command and result at the tip.
- Except for a `Type: config` plan, each TC's report entry also gives a command that runs only that test from the repository root; its output must name the test. review-code reruns it with `dev-check.js red` at the commit that holds the test ([review-code.md — Behavior](../skills/review-code/SKILL.md#behavior)).
- A revised plan re-executed on a Branch that already holds commits of an earlier revision proves only its new and changed TCs. Here an implementation commit is any commit other than a proof commit, a merge, or a `test(update): <scope>` commit; for a feature, fix, or refactor plan, the gate counts `test(update)` as neither proof nor implementation.
  - When the Branch's latest proof commit has no implementation commit after it, the new and changed TCs' tests go in a `test(update)` commit, with any throwing stubs step 2 allows. Those tests must fail (a refactor's pass) at that proof commit's parent.
  - Otherwise, the tests of TCs the Branch tip does not meet go in a new proof commit, failing there for the intended missing behavior, and the implementation follows. A refactor whose revision changes its implementation instead puts its new and changed TCs' tests in a new baseline commit, passing at the Branch tip, before that change.
  - Every other test change, including deleting the tests of removed TCs, goes in a `test(update)` commit.
  - A `Type: config` plan changes its config and reruns its TC checks.
- A `Type: config` plan skips RED and its commit: its TCs are checks of the config, such as schema validation or a lookup of each key, run at the tip. The gate requires only a commit of its own.

## Rationale

The plan is never committed, so execute-feature carries its reasons into what ships, from the RED commit on:

- Each test's name must state the behavior its AC requires.
- An invariant that a DD's `Why:` states, such as an ordering, a state invariant, or why a guard exists, must go in a comment where the code enforces it. Where the file format has no comments, write it in the body of the implementation or repair commit that applies it.
- Write a choice among a DD's options in the body of the implementation or repair commit that applies it: the choice, the options rejected, and why.
- A DD that sets a boundary, contract, or pattern beyond this plan must go in the project's decision records when the project's instructions or an existing directory, such as `docs/adr/`, name where they go. Otherwise write it in the body of the implementation or repair commit that applies it.

review-code reports a missing commit body as a note, never a block, since the Branch is never rewritten ([Worktree](#worktree)).

Never cite this plan's IDs in code, tests, or commits; the plan is never committed, so restate the reason.

## Git identity

Use the configured Git identity and active `gh` account. Never invent authors, switch accounts, or inject tokens; missing identity or auth blocks the operation.
