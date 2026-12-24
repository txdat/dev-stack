---
name: autopilot
description: "Drive an issue, a requirement, or this session's grill-me brief, auto-approving its plans, through triage, fix-bug for a bug, create-issue, design-feature, and run-stack to draft PRs, stopping where a decision needs the user."
model: sonnet
effort: high
---

# /autopilot — Requirement to Draft PRs

Take one issue or requirement to draft PRs in one line: triage, create-issue, design-feature, run-stack. Pass the issue or requirement, nothing, or, after a stop or a lost session, its handoff path and any answers from the user ([Resume](resume.md)); a grill-me brief from this session applies under [Grill-me brief](#grill-me-brief). Any other option or value is reported before triage, and nothing starts.

Invoking it authorizes the issue it creates, pushes without force, draft PRs, and `auto-approved` plans; never set `Status: approved`, which is the user's.

This session is the main agent. It triages, decides under [Decisions](decisions.md) every question the planner does not, and runs create-issue and run-stack itself, with every worktree, push, PR, and merge forward they need. Subagents commit and create or remove scratch worktrees only where their skill or step delegates it. `Status:` changes stay with the phase that owns them under [plan.md — Sequence](../../rules/plan.md#sequence).

fix-bug and design-feature each run in a fresh subagent built from its row in [Handoffs](#handoffs); [run-stack](../run-stack/SKILL.md) owns the subagents of its lanes.

## Grill-me brief

When the user invokes autopilot after a [grill-me](../grill-me/SKILL.md) brief in this session, the main agent takes that brief under [grill-me — Using the brief](../grill-me/SKILL.md#4-using-the-brief), deciding for the user under [Decisions](decisions.md):

- With no input, the brief's Goal, Scope, and Outcomes are the requirement.
- With an issue, the brief adds to the issue's text and takes precedence where the two conflict.
- A requirement text replaces the brief.
- Triage and design-feature's Route decide by their own rules; the brief's Next step never decides them.
- fix-bug's inspector returns the deferred questions its fix relies on; design-feature's planner decides its own.
- Pass the brief verbatim to each subagent whose row lists it.

With no input and no brief, report it and start nothing.

## Handoffs

Each prompt follows [delegation.md — Handoff](../../rules/delegation.md#handoff) with its row's job, inputs, delegated and off-limits actions, and return, plus any wake mention the harness's delegation rule requires.

| Step | Agent, job | Inputs | Delegated | Off-limits | Returns |
|---|---|---|---|---|---|
| fix-bug | [inspector](../../agents/inspector.md); fix-bug | report or issue, expected and actual behavior, where it was seen; the brief under [Grill-me brief](#grill-me-brief); that the main agent, not the inspector, decides for the user under [Decisions](decisions.md), so the inspector confirms nothing and returns each open question | fix-bug's scratch, the task's temporary directory, its report file | applying a fix, commits, refs, plan worktrees, shared-environment writes | whether it reproduced, mechanism support, the Proposal, regression patch path, each evidence or access need, each open question with its options, including each deferred brief question the fix relies on |
| design-feature | [planner](../../agents/planner.md), Design; design-feature | every item's requirement and kind, `#N`, the brief under [Grill-me brief](#grill-me-brief), for each item with a Proposal, that Proposal, its chosen fix option, and patch path, the user's answers labeled as the user's, any branch names passed as taken, that it decides for the user under [Decisions](decisions.md) | plan files and `edit.md` files, with their regression patches and Measurement scripts, at the paths [plan.md — Artifact](../../rules/plan.md#artifact) and [edit.md](../../rules/edit.md) give; design-feature's measurement scratch | code, tests, Git mutations, any other worktree, `dev-stack.js` writes, `approved` or `auto-approved` | each unit with its changes, needs with reasons, route with its deciding condition, and root plan or `edit.md` path; each plan's Status and check results; each unit that stops for the user, with its reason; each decision it took with its options and follow-ups; any `renumber` or `drop` a reshape needs; each question Decisions stops on with options and a recommendation |

## 1. Triage

1. **Input.** Read an issue (`#N` or URL) with `gh issue view`; anything else is the requirement as written.
2. **Items.** List each separately requested change as one item. design-feature, not triage, finds the units.
3. **Kind.** An item's kind is `bug` when existing behavior departs from expected, documented, or earlier behavior; anything else is `non-bug`.
   - For an item that reads either way, check the docs, tests, and Git history for the expected behavior. When they establish it and current behavior departs from it, the item is a bug; otherwise, including when the evidence conflicts, it is a non-bug. The evidence, or its absence, is the kind's reason.
4. **Bug.** Run fix-bug on each bug.
   - Stop if the bug does not reproduce, its mechanism stays unsupported, no fix option removes the root cause, or ongoing impact puts containment first under [fix-bug.md — Proposal](../fix-bug/SKILL.md#proposal).
   - Otherwise take the option [Decisions](decisions.md) selects. When that option needs behavior no source establishes, the item becomes a non-bug that keeps its Proposal and patch.
   - A sibling defect the request covers and that option does not fix becomes its own item, directly after the bug, under fix-bug.md — Proposal, and runs from step 3.
5. **Merit.** Check each item under [design-principles.md — Question the request](../../rules/design-principles.md#question-the-request), reading the code it touches under [explore.md](../explore/SKILL.md).
   - When a reason holds, stop under [Decisions](decisions.md), unless the user's answer on resume or a brief decision the user chose settles each reason that holds.
   - When the user chose no change, the item ends here. When no item is left, go to [Finish](#4-finish) without an issue.
6. **Issue.** Without an input issue, run create-issue once with every remaining item: its requirement, or for a bug its problem and expected outcome, as the input states them. Use its `#N` thereafter. Add each item's `Triage` section, which with an input issue goes in the report instead:
   - the kind with its reason;
   - each reason that held under Merit, with its evidence and the user's choice;
   - for a bug, its diagnosis evidence, and as follow-ups fix-bug's remediation and each sibling defect the request does not cover.

## 2. Design

Run design-feature once with every remaining item, so it sees the needs between them; bugs come first, then the rest in input order.

- When the planner returns a reshape, run its `renumber` or `drop` and resume it.
- When it returns a unit that stops for the user, or a question [Decisions](decisions.md) stops on, record that stop and deliver the other units.
- Keep the planner only until it returns every unit and finishes any reshape.

Then write a [checkpoint](../handoff/SKILL.md#checkpoint) that records what [Finish](#4-finish) lists for a stop.

## 3. Deliver

For each Base a plan-backed unit names, run `git fetch origin +refs/heads/<Base>:refs/remotes/origin/<Base>`. When it fails, stop those units under [Decisions](decisions.md): a draft PR needs Base on `origin`.

Then run [run-stack](../run-stack/SKILL.md) `<root plan or edit.md> ... --auto-approve` with every unit that has a file and that this run has not stopped, in the order design-feature returned them. When none remains, go to [Finish](#4-finish) without running it.

Autopilot also handles these cases on a plan-backed unit:

- For a change in the third column of the [plan-changes.md](../../rules/plan-changes.md) table on an approved plan, pass the choice to [plan-backed.md](../run-stack/plan-backed.md)'s revise step for the unapproved plan above it. Without one, pass it to a fresh planner that writes a new plan ([plan-stacks.md — Reshape](../../rules/plan-stacks.md#reshape)). Then rerun run-stack on that root.
- When run-stack ends with a plan stopped under [plan-changes.md](../../rules/plan-changes.md), apply [Decisions](decisions.md), then handle the plan by its approval:
  - When the user approved it, stop for the user's `dev-stack.js reopen <plan>` under [Decisions](decisions.md).
  - When its approval is `auto-approved`, first run `node $DEV_LIB/bin/dev-stack.js auto-reopen <plan>`; if it refuses, record the stop under [plan-stops.md](../../rules/plan-stops.md) and stop for the user.
  - Once unapproved or auto-reopened, pass each choice, labeled as autopilot's, to [plan-backed.md](../run-stack/plan-backed.md)'s revise step under [Resume](resume.md)'s revise rules, then rerun run-stack on that root; [Finish](#4-finish)'s stop applies only when Decisions stops.

## 4. Finish

The run is complete when every item ended with no change or every unit is delivered: each plan of its stack `published`, or its direct-edit PR open. Then delete this session's checkpoint and, on a resumed run, the handoff it resumed from, under [handoff.md](../handoff/SKILL.md).

Any other outcome is a stop, with its unit's worktrees kept. A stop in Triage ends the run there. Any other stop ends its unit, and the run stops once no other unit can go on.

On a stop, write a [handoff](../handoff/SKILL.md) recording:

- the input, any brief verbatim, the options, the issue's `#N`, and each item with its kind, `Triage` section, and any choice of no change;
- for each item with a Proposal, that Proposal, its chosen fix option, and its patch's path, kept under [CORE.md — Temporary files](../../rules/CORE.md#temporary-files);
- the step that stopped, the items that finished it, and any `Failed fixes: <n>/<limit>`;
- each unit with its route, its root plan or `edit.md` path, and its state: delivered with its PRs, not started, in progress, or stopped with its reason;
- each decision taken for the user that no plan or `edit.md` records;
- before a unit has a file, the planner's open questions on it with their options;
- for a stopped direct-edit unit, what [direct-edit.md — Stop](../run-stack/direct-edit.md#stop) lists;
- for a Merit stop, each reason with its evidence;
- for a bug stop, each evidence or access need fix-bug returned.

Report:

- the issue, if any, and each item's `Triage` section that the issue does not hold;
- each unit with its changes, needs, and route with its deciding condition;
- run-stack's report, with its plans grouped and without its trees;
- for the plan-backed units, the trees from `node $DEV_LIB/bin/dev-stack.js tree <issue>` in one text block, and below it each stack directory this run worked on and any error `tree` prints.

List every decision taken for the user in one table for the user to audit, with columns Decision, Options, Why, and Unit. The table lists each `DD-*` and each `edit.md` decision whose Choice ends `by autopilot`, from every unit this run worked on, then each decision recorded only in the report.

Then list what needs the user: each stop's reason, options, and recommendation, with any round such as `3/3` and any `Failed fixes: <n>/<limit>`; each evidence or access need a bug stop asks for; and the handoff path. CI follows [CORE.md — Work](../../rules/CORE.md#work).
