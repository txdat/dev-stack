---
name: autopilot
description: "Drive an issue, a requirement, or this session's grill-me brief, auto-approving its plans, through triage, fix-bug for a bug, create-issue, design-feature, and run-stack to draft PRs, stopping where a decision needs the user."
model: opus
effort: medium
---

# /autopilot — Requirement to Draft PRs

Take one issue or requirement to draft PRs in one line: triage, create-issue, design-feature, run-stack. Pass the issue or requirement, nothing, or, after a stop or a lost session, its handoff path and any answers from the user ([Resume](resume.md)); a grill-me brief from this session applies under [Grill-me brief](#grill-me-brief). Any other option or value is reported before triage, and nothing starts.

Invoking it authorizes the issue it creates, pushes without force, draft PRs, and `auto-approved` plans; never set `Status: approved`, which is the user's.

This session is the main agent. It triages, decides under [Decisions](decisions.md) every question the planner does not, and runs create-issue and run-stack itself, with every worktree, push, PR, and merge forward they need. It also splits the work into units and writes each direct-edit unit's `edit.md`. Subagents commit and create or remove scratch worktrees only where their skill or step delegates it. `Status:` changes stay with the phase that owns them under [plan.md — Sequence](../../rules/plan.md#sequence).

fix-bug runs in a fresh subagent for each bug, and design-feature in one planner for each plan-backed unit, each built from its row in [Handoffs](#handoffs); [run-stack](../run-stack/SKILL.md) owns the subagents of its lanes.

## Grill-me brief

When the user invokes autopilot after a [grill-me](../grill-me/SKILL.md) brief in this session, the main agent takes that brief under [grill-me — Using the brief](../grill-me/SKILL.md#4-using-the-brief), deciding for the user under [Decisions](decisions.md):

- With no input, the brief's Goal, Scope, and Outcomes are the requirement.
- With an issue, the brief adds to the issue's text and takes precedence where the two conflict.
- A requirement text replaces the brief.
- Triage and [Split](#split) decide by their own rules; the brief's Next step never decides them.
- fix-bug's inspector returns the deferred questions its fix relies on; each planner decides those of its unit that the main agent has not decided, and the main agent every other.
- Pass the brief verbatim to each subagent whose row lists it.

With no input and no brief, report it and start nothing.

## Handoffs

Each prompt follows [delegation.md — Handoff](../../rules/delegation.md#handoff) with its row's job, inputs, delegated and off-limits actions, and return, plus any wake mention the harness's delegation rule requires.

| Step | Agent, job | Inputs | Delegated | Off-limits | Returns |
|---|---|---|---|---|---|
| fix-bug | [inspector](../../agents/inspector.md); fix-bug | report or issue, expected and actual behavior, where it was seen; the brief under [Grill-me brief](#grill-me-brief); that the main agent, not the inspector, decides for the user under [Decisions](decisions.md), so the inspector confirms nothing and returns each open question | fix-bug's scratch, the task's temporary directory, its report file | applying a fix, commits, refs, plan worktrees, shared-environment writes | whether it reproduced, mechanism support, the Proposal, regression patch path, each evidence or access need, each open question with its options, including each deferred brief question the fix relies on |
| explore | general-purpose; explore | the items' requirements, the modules to read, and the questions [Split](#split) leaves open | nothing | any edit except the report file, Git mutations, deciding the split | each fact with its `file:line`, and each question it could not settle |
| design-feature | [planner](../../agents/planner.md), Design; design-feature | one plan-backed unit: its changes, needs with reasons, route with its deciding condition, and reserved directory and branch names; the rule list; the kind and requirement of each item it serves, the requirement labeled as the user's own words or as issue text; each other unit's changes, as out of scope, and reserved names, as taken; `#N`; any [run brief](../../rules/run-brief.md)'s path; the brief under [Grill-me brief](#grill-me-brief), with each deferred question the main agent decided, its choice labeled as autopilot's; for each of its items with a Proposal, that Proposal, its chosen fix option, and patch path; the user's answers labeled as the user's; that it decides for the user under [Decisions](decisions.md) | the unit's plan files, with their regression patches and Measurement scripts, at the paths [plan.md — Artifact](../../rules/plan.md#artifact) gives; design-feature's measurement scratch | code, tests, Git mutations, any other worktree, other units' files, the run brief, `dev-stack.js` writes, `approved` or `auto-approved` | the root plan's path; each plan's Status and check results; a wrong split or another route with what [design-feature — Split](../design-feature/SKILL.md#split) returns for it; each decision it took with its options and follow-ups; any `renumber` or `drop` a reshape needs; each question Decisions stops on with options and a recommendation |

## 1. Triage

1. **Input.** Read an issue (`#N` or URL) with `gh issue view`; anything else is the requirement as written.
2. **Items.** List each separately requested change as one item. [Split](#split), not triage, finds the units.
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

The main agent splits the work, then each unit is written on its own.

### Split

The main agent splits every remaining item at once into units and routes them under [design-feature — Split](../design-feature/SKILL.md#split), bugs first, then the rest in input order. It reads only the code that settles the changes, the needs between them, and the routes, and leaves a plan-backed unit's edit points, test files, and PRs to its planner:

- When that reading spans more than one module, the main agent may delegate it under the explore row in [Handoffs](#handoffs). It decides the split itself from the facts returned.
- When the reading leaves open which of rows 4 to 6 of the [Route](../../rules/scope.md#route) table holds, route the unit plan-backed.
- When a row stops a unit for the user, record that stop and go on with the other units.

Reserve for each unit a directory name under [artifact.md — Naming and language](../../rules/artifact.md#naming-and-language) and a new branch name under [worktree.md — Commands](../../rules/worktree.md#commands). A stack that needs more branches names each after the reserved one with a suffix.

When the split gives two or more units, or the request already has a run brief, follow [run-brief.md — Write](../../rules/run-brief.md#write). First decide each deferred question an outcome rests on.

Then write a [checkpoint](../handoff/SKILL.md#checkpoint) that records each unit with its changes, needs, route, reserved names, state, and whether a wrong split already split it again.

### Write the units

First make the rule list in [project-rules.md — Rule list](../../rules/project-rules.md#rule-list) on the directories the units touch.

- **Direct-edit unit:** the main agent writes its `edit.md` in this session under design-feature's [Understand](../design-feature/SKILL.md#1-understand), [Write each unit](../design-feature/SKILL.md#3-write-each-unit), and [Finish](../design-feature/SKILL.md#4-finish). It sends no brief and decides under [Decisions](decisions.md). Handle these as a wrong split below: a unit that row 5 routed and that turns out not to be contained, and any unit that needs another unit's change.
- **Plan-backed unit:** start its planner under the design-feature row in [Handoffs](#handoffs), the planners of all units at once.

Handle what each planner returns. Where the harness has no message or resume tool, a fresh planner takes each follow-up, with the unit's files and the earlier return:

- **Reshape:** run its `renumber` or `drop` and resume the planner.
- **Question [Decisions](decisions.md) stops on:** record it as the unit's stop and go on with the other units.
- **Other route:** for a direct edit, write the `edit.md` from the returned edit points; for a row that stops for the user, record that stop. The planner's work ends.
- **Wrong split:** unless [Decisions](decisions.md) stops the unit, wait until the planner of each unit the evidence names has returned, then run [Split](#split) again on those units:
  1. For each unit that is gone or changed route, end its planner and remove its old files: each plan with `dev-stack.js drop`, or the `edit.md`. Move any regression patch or Measurement script a remaining unit needs to that unit's directory, and delete the rest.
  2. Write each new or changed unit as above, sending a plan-backed unit's change to its planner where it has one.

Keep each unit's planner for [plan-backed.md](../run-stack/plan-backed.md)'s revise step.

Once every unit is written or stopped, write a [checkpoint](../handoff/SKILL.md#checkpoint) that records what [Finish](#4-finish) lists for a stop.

## 3. Deliver

For each Base a plan-backed unit names, run `git fetch origin +refs/heads/<Base>:refs/remotes/origin/<Base>`. When it fails, stop those units under [Decisions](decisions.md): a draft PR needs Base on `origin`.

Then run [run-stack](../run-stack/SKILL.md) `<root plan or edit.md> ... --auto-approve` with every unit that has a file and that this run has not stopped, in [Split](#split)'s order. When none remains, go to [Finish](#4-finish) without running it.

Autopilot also handles these cases on a plan-backed unit:

- For a change in the third column of the [plan-changes.md](../../rules/plan-changes.md) table on an approved plan, pass the choice to [plan-backed.md](../run-stack/plan-backed.md)'s revise step for the unapproved plan above it. Without one, pass it to the stack's planner, which writes a new plan ([plan-stacks.md — Reshape](../../rules/plan-stacks.md#reshape)). Then rerun run-stack on that root.
- When run-stack ends with a plan stopped under [plan-changes.md](../../rules/plan-changes.md), apply [Decisions](decisions.md), then handle the plan by its approval:
  - When the user approved it, stop for the user's `dev-stack.js reopen <plan>` under [Decisions](decisions.md).
  - When its approval is `auto-approved`, first run `node $DEV_LIB/bin/dev-stack.js auto-reopen <plan>`; if it refuses, record the stop under [plan-stops.md](../../rules/plan-stops.md) and stop for the user.
  - Once unapproved or auto-reopened, pass each choice, labeled as autopilot's, to [plan-backed.md](../run-stack/plan-backed.md)'s revise step under [Resume](resume.md)'s revise rules, then rerun run-stack on that root; [Finish](#4-finish)'s stop applies only when Decisions stops.

## 4. Finish

The run is complete when every item ended with no change or every unit is delivered, as [run-brief.md — Check the outcomes](../../rules/run-brief.md#check-the-outcomes) defines it, and no outcome check stopped. Once the run is complete, delete this session's checkpoint and, on a resumed run, the handoff it resumed from, under [handoff.md](../handoff/SKILL.md).

Any other outcome is a stop, with its unit's worktrees kept. A stop in Triage, or in Split on an ambiguous outcome, ends the run there. Any other stop ends its unit, and the run stops once no other unit can go on.

On a stop, write a [handoff](../handoff/SKILL.md) recording:

- the input, any brief verbatim, any run brief's path, the options, the issue's `#N`, and each item with its kind, `Triage` section, and any choice of no change;
- for each item with a Proposal, that Proposal, its chosen fix option, and its patch's path, kept under [CORE.md — Temporary files](../../rules/CORE.md#temporary-files);
- the step that stopped, the items that finished it, and any `Failed fixes: <n>/<limit>`;
- each unit with its route, its root plan or `edit.md` path, and its state: not written, not started, in progress, delivered with its PRs, or stopped with its reason;
- the results of any outcome check;
- each decision taken for the user that no plan or `edit.md` records;
- each unit already split again after a wrong split;
- for a unit without a finished `edit.md` or stack, whether not written or stopped, its changes, needs, and reserved names, and any open questions on it with their options;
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
