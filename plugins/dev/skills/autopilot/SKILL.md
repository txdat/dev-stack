---
name: autopilot
description: "Drive an issue, a requirement, or this session's grill-me brief, auto-approving its plans, from triage through fix-bug, create-issue, and either a direct edit reviewed by review-change or a plan-backed stack to draft PRs, stopping where a decision needs the user."
model: sonnet
effort: high
---

# /autopilot — Requirement to Draft PRs

Take one issue or requirement through triage and delivery to draft PRs. Pass the issue or requirement, nothing, or, after a stop, its handoff path and the user's answers ([Resume](resume.md)); a grill-me brief from this session applies under [Grill-me brief](#grill-me-brief). Any other option or value is reported before triage, and nothing starts. Invoking it authorizes the issues it creates, pushes without force, draft PRs, and `auto-approved` plans; never set `Status: approved`, which is the user's.

This session is the main agent. It locates edit points, routes, decides under [Decisions](decisions.md) every question the planner does not, and runs run-stack, create-issue, create-pr, and every worktree, push, PR, and merge forward itself. Subagents commit and create or remove scratch worktrees only where their skill or step delegates it. `Status:` changes stay with the phase that owns them under [plan.md — Sequence](../../rules/plan.md#sequence).

Every other step runs in a subagent built from its row in a handoff table: this file's or the one opening [direct-edit.md](direct-edit.md) or [plan-backed.md](plan-backed.md). Each subagent is fresh, except design-feature's planner, kept under [plan-backed.md](plan-backed.md), each plan's planner, kept under [run-stack](../run-stack/SKILL.md), and reviewers kept under [review.md — Rounds](../../rules/review.md#rounds).

## Grill-me brief

When the user invokes autopilot after a [grill-me](../grill-me/SKILL.md) brief in this session, the main agent takes that brief under [grill-me — Using the brief](../grill-me/SKILL.md#4-using-the-brief), deciding for the user under [Decisions](decisions.md):

- With no input, the brief's Goal, Scope, and Outcomes are the requirement.
- With an issue, the brief adds to the issue's text and takes precedence where the two conflict.
- A requirement text replaces the brief.
- Triage's Kind and Route decide by their own rules; the brief's Next step never decides them.
- Where Locate reads the code, it starts from the brief's Codebase facts and confirms each edit point.
- Before delegating a direct edit, the main agent decides each deferred question it relies on under Decisions and passes each choice as a decision taken for it. fix-bug's inspector returns the deferred questions its fix relies on; design-feature's planner decides its own.
- Pass the brief verbatim to each subagent whose row lists it. When the input splits, name the other units as out of scope.

With no input and no brief, report it and start nothing.

## Handoffs

Each prompt follows [delegation.md — Handoff](../../rules/delegation.md#handoff) with its row's job, inputs, delegated and off-limits actions, and return, plus any wake mention the harness's delegation rule requires.

A missing input is supplied before the subagent starts, never guessed; one no source has stops for the user.

| Step | Agent, job | Inputs | Delegated | Off-limits | Returns |
|---|---|---|---|---|---|
| fix-bug | [inspector](../../agents/inspector.md); fix-bug | report or issue, expected and actual behavior, where it was seen; the brief under [Grill-me brief](#grill-me-brief); that the main agent, not the inspector, decides for the user under [Decisions](decisions.md), so the inspector confirms nothing and returns each open question | fix-bug's scratch, the task's temporary directory | applying a fix, commits, refs, plan worktrees, shared-environment writes | whether it reproduced, mechanism support, the Proposal, regression patch path, each evidence or access need, each open question with its options, including each deferred brief question the fix relies on |

## 1. Triage

1. **Input.** Read an issue (`#N` or URL) with `gh issue view`; anything else is the requirement as written.
2. **Kind.** The kind is `bug` when existing behavior departs from expected, documented, or earlier behavior; anything else is `non-bug`.
   - For a request that reads either way, check the docs, tests, and Git history for the expected behavior. When they establish it and current behavior departs from it, the request is a bug; otherwise, including when the evidence conflicts, it is a non-bug. The evidence, or its absence, is the kind's reason.
   - An input holding several units of work under [scope.md](../../rules/scope.md) is split: triage and deliver each unit in turn, bugs first, then in input order. Every unit keeps the input issue, or the one create-issue makes.
3. **Bug.** Run fix-bug. Stop if the bug does not reproduce, its mechanism stays unsupported, no fix option removes the root cause, or ongoing impact puts containment first under [fix-bug.md — Proposal](../fix-bug/SKILL.md#proposal); otherwise take the option [Decisions](decisions.md) selects. When that option needs behavior no source establishes, the input is a non-bug from Locate on, and every input and Locate source this file gives for a bug still applies to it except `Type: fix`; design-feature picks the plan's Type.
   - A sibling defect the request covers and that option does not fix becomes its own unit, directly after the bug's unit, under [fix-bug.md — Proposal](../fix-bug/SKILL.md#proposal). Its requirement goes in the report with its `Triage` section, never in the issue.
4. **Locate.** Before routing, name every edit point as a file and symbol, or, for a file or symbol the change creates, its path confirmed absent. For a bug whose first fix option is taken, the edit points come from fix-bug's Proposal; otherwise, the main agent reads the code under [explore.md](../explore/SKILL.md). A question reading cannot settle goes to [Decisions](decisions.md).
   - For a code change, also name its test files: for a bug, the regression patch's; otherwise, the file its failing test goes in.
5. **Merit.** Check the unit under [design-principles.md — Question the request](../../rules/design-principles.md#question-the-request). When a reason holds, stop under [Decisions](decisions.md), unless the user's answer on resume or a brief decision the user chose settles each reason that holds. When the user chose no change, the unit ends with no change: it skips Route and Issue, and the report gives its `Triage` section.
6. **Route.** The first row that matches decides, for a bug and a non-bug alike, before any planning or coding; nothing later changes the route except the user's answer on resume.

   | Row | Condition | Route |
   |---|---|---|
   | 1 | The change needs a [design-system](../design-system/SKILL.md) document | stop under [Decisions](decisions.md) |
   | 2 | The requested change itself needs a write to a shared environment outside Git | stop under [Decisions](decisions.md) |
   | 3 | [scope.md](../../rules/scope.md) sends the change to the direct-edit path | direct edit |
   | 4 | The change is not contained under [scope.md](../../rules/scope.md) | plan-backed |
   | 5 | Otherwise | direct edit |

   The main agent gives a direct edit a Type, which decides its proof under [direct-edit.md — Build](direct-edit.md#build). A bug is `fix`. A non-bug is `feature` for new or changed behavior, `refactor` for a code change that keeps behavior, or `config` for a config change under [plan-verification.md](../../rules/plan-verification.md). A docs change has no Type.

7. **Issue.** Without an input issue, run create-issue once, at the first unit that reaches Issue, with each of the input's units: its requirement, or for a bug its problem and expected outcome, as the input states them. Add that unit's `Triage` section and, for a bug, its diagnosis evidence, and use its `#N` thereafter. Give every other `Triage` section, with a later bug's diagnosis evidence, in the report. With an input issue, give every `Triage` section in the report.
   - The `Triage` section gives the kind with its reason, the route with the row that decided it, a direct edit's Type, and the edit points.
   - It also gives each reason that held under Merit, with its evidence and the user's choice.
   - For a bug, it also lists fix-bug's sibling defects the request does not cover and fix-bug's remediation as follow-ups.

## 2. Deliver

Before delivering each unit, run `git fetch origin +refs/heads/<Base>:refs/remotes/origin/<Base>`, so `origin/<Base>` exists. When it fails, stop under [Decisions](decisions.md): a draft PR needs Base on `origin`.

Deliver a plan-backed unit under [plan-backed.md](plan-backed.md), and a direct edit under [direct-edit.md](direct-edit.md).

## 3. Finish

When every step the run includes completes, remove, under [worktree.md](../../rules/worktree.md), each worktree the direct edit created that is still registered, and, on a resumed run, delete the handoff it resumed from under [handoff.md](../handoff/SKILL.md).

Any other outcome is a stop and ends the run with its worktrees kept. That covers a stop under [Decisions](decisions.md), fixes reaching their limit under [CORE.md — Work](../../rules/CORE.md#work), a resume's failed `remove` or `git branch -m`, or run-stack ending with a plan not `published`.

On a stop, write a [handoff](../handoff/SKILL.md) recording the input, any brief verbatim, the options, the kind and route with their reasons, the step that stopped, and any `Failed fixes: <n>/<limit>`. Also record:

- for a plan-backed run, each stack's root plan path, marking the roots run-stack has not run on, or, before any plan is saved, the planner's open questions with their options;
- for a direct edit, its Type, edit points and test files, proof commits with their test commands, worktree, branch, any PR, which review stopped (project-instruction review or review-change), its round, and its open blocking findings with their evidence;
- for a resume's failed `remove` or `git branch -m`, that step, whether `remove` succeeded, and the route as plan-backed by the user's answer;
- for a Merit stop, each reason with its evidence;
- for a bug stop, each evidence or access need fix-bug returned;
- for a split input, the issue's `#N`, the undelivered units, each unit that ended with no change, and each delivered unit's worktrees, branches, and PRs;
- after a route switch on resume, any kept `<branch>-direct` branch and any draft PR the direct edit opened.

Report:

- the issue, if any, and each unit's `Triage` section;
- after a route switch on resume, any kept `<branch>-direct` branch and any draft PR the direct edit opened;
- each PR's URL, and each branch or worktree that removal kept, with its reason;
- the review-change findings with their fixes;
- when run-stack ran, each run-stack's report with its plans grouped, without its tree;
- when run-stack ran, the trees from `node $DEV_LIB/bin/dev-stack.js tree <issue>` in one text block:
  - list below it each stack directory this run worked on, and any error `tree` prints;
  - direct-edit units have no stack, so they are not in it.

List every decision taken for the user in one table for the user to audit, with columns Decision, Options, Why, and Plan. The table lists each `DD-*` whose Choice ends `by autopilot`, from every plan in each stack this run worked on, then each decision recorded only in the report.

Then list what needs the user: each stop's reason, options, and recommendation, with any round such as `3/3` and any `Failed fixes: <n>/<limit>`; each evidence or access need a bug stop asks for; and the handoff path. CI follows [CORE.md — Work](../../rules/CORE.md#work).
