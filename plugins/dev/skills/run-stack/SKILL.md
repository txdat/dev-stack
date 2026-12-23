---
name: run-stack
description: "Deliver the units design-feature routed: a stack of plans, or one plan, in dependency order through review-feature, execute-feature, review-code, and create-pr; and a direct-edit unit's edit.md through its edit, review-change, and PR."
model: sonnet
effort: medium
---

# /run-stack — Deliver Units to PRs

Deliver one or more units of work and stop where the user decides. Pass each unit as one path, then optionally `--auto-approve`. The path's file name picks the unit's lane:

- **`edit.md`:** the direct-edit lane, [direct-edit.md](direct-edit.md).
- **`pr<N>.spec.md`, the root of a stack ([plan-stacks.md](../../rules/plan-stacks.md)) or one plan:** the plan-backed lane, [Plan-backed lane](#plan-backed-lane).

An unknown or repeated option, a repeated path, or a path of neither form is reported before any unit starts, and nothing starts.

Take the units in the order given. Units are independent, so when one stops, record its stop and go on to the next.

The user invoking or asking for run-stack authorizes each unit's pushes and pull requests, draft unless the user asks for ready.

Only [autopilot](../autopilot/SKILL.md) passes `--auto-approve`: the main agent then approves plans and decides for the user under [autopilot — Decisions](../autopilot/decisions.md).

After the last unit, report each unit under its lane's report, stopped units first.

## Plan-backed lane

Take the stack through review-feature, execute-feature, review-code, and create-pr. `node $DEV_LIB/bin/dev-stack.js next <root>` prints each plan's next action; a phase it names runnable has passed its gate. Its plan column names each plan by `pr<N>` in `<root>`'s directory; join the two for a `<plan>` path below. If `next` fails, report its error and stop the unit.

[plan-stops.md](../../rules/plan-stops.md) owns when a plan stops, how this session records the stop, and how it ends.

Under `--auto-approve`:

- Before step 1, run `dev-stack.js autopilot <root>`. If it fails, report its error and stop the unit.
- Before step 4's report, or before stopping early, run `dev-stack.js release <root>` when that claim succeeded. If `release` fails, report its error.
- At each `wait-user`, run `dev-stack.js approve <plan>` and rerun `next`. If `approve` fails, record its error as the plan's stop.

1. Run `dev-stack.js next <root>`.
2. Start every runnable phase, each in its own subagent except create-pr, and run here each `merge-forward` `next` names. This session is the main agent for every plan:
   - **review-feature:** the stack's reviewer under [review.md](../../rules/review.md). Record its verdict with `dev-stack.js review <plan> ready|needs-changes`.
   - **revise:** `next` names it after a needs-changes verdict, or on a plan back in `planning` with its ready review still holding, such as after a reopen. The plan's planner revises it under [design-feature.md — Revise](../design-feature/SKILL.md#5-revise-after-review):
     - The main agent keeps one [planner](../../agents/planner.md), where installed, for each plan's revisions, and never reuses it for another plan. It also starts a fresh one for the same plan wherever [review.md — Rounds](../../rules/review.md#rounds) starts a fresh reviewer.
     - Give it the plan's path, the review's or stop's findings, and the user's answers, labeled as the user's. Give each planner the main agent starts also the paths of the plans below the plan in the stack. If the findings are lost, run review-feature again to get them.
     - Under `--auto-approve`, also give it the main agent's choices, labeled as autopilot's, and the statement that it decides for the user under [autopilot — Decisions](../autopilot/decisions.md).
     - Record a question the planner returns as the plan's stop under [plan-stops.md](../../rules/plan-stops.md).
     - For a reshape the planner returns, run its `renumber` or `drop`, resume the planner, then rerun `next`.
   - **execute-feature:** this session first creates the plan's worktree and links its dependencies (`dev-worktree.js link-deps`) under [worktree.md](../../rules/worktree.md) when it has none. A subagent, [executor](../../agents/executor.md) where installed, then invokes `execute-feature <plan>` in that worktree, with its Branch commits delegated. Log each failed fix-and-verify attempt it returns under [plan-review-rounds.md](../../rules/plan-review-rounds.md), and record any [plan-changes.md](../../rules/plan-changes.md) stop it returns with `dev-stack.js stop <plan> "<reason>"` under [plan-stops.md](../../rules/plan-stops.md).
   - **review-code:** the plan's review-code reviewer under [review.md](../../rules/review.md). Finalize each round under [review-code.md — Finalize](../review-code/SKILL.md#finalize), which records the verdict.
     - On a pass, end the round. Otherwise follow [plan-review-scratch.md](../../rules/plan-review-scratch.md) for the round's scratches, then repair in the plan's worktree, verify the repair under plan-review-scratch.md, and re-review.
     - Code repairs go to an executor chunk; a repair to the plan's tests stays here:
       - Its inputs are each blocking finding with any repro, the worktree's absolute path, the Branch, the round, and that verification. Its exclusive files are the files the repairs touch, each as its absolute path under the worktree.
       - Branch commits and the verification's `-fix` scratch are delegated.
       - Off-limits are the plan and its tests, pushes, merges, creating or removing any other worktree, and, in the main root, any edit, command, or Git operation.
       - It returns the files changed, commit SHAs, each check with its result, each finding's rerun result, and anything unresolved. Log each failed fix-and-verify attempt it returns under [plan-review-rounds.md](../../rules/plan-review-rounds.md).
   - **merge-forward:** after a fix to a plan's Branch, and on each plan `next` names `merge-forward`, merge forward here under [plan-stacks.md — Merge forward](../../rules/plan-stacks.md#merge-forward).
   - **create-pr:** `next` names it on the root once every plan is `reviewed`. Invoke `create-pr <root>` here, and follow [create-pr.md](../create-pr/SKILL.md) through its last step.

   Invoke each phase skill under [CORE.md — Skills](../../rules/CORE.md#skills).
3. As each subagent or merge forward returns, finish its step, rerun `next`, and start what became runnable. The lane ends when nothing is running and step 2 has nothing to start.
4. Report the tree from `dev-stack.js next <root> --tree` in a text block, or the table from `--md` when the user asks for one. Then group the plans as: for the user, blocked with the reason, waiting on a parent, and done.
   - Under "for the user", list each approval to give, and each decision on a plan that is not stopped, with options and a recommendation.
   - Also list there each stopped plan with its reason, any decision it awaits with options and a recommendation, any round such as `3/3`, and its open blocking findings. Give how it continues under [Continue after a stop](#continue-after-a-stop), with the exact command and full plan path.
   - After create-pr, also list each PR's URL, draft or ready, and, under "for the user", each branch and worktree it kept with its reason, and, under `--auto-approve`, each auto-approved plan.

### Continue after a stop

The user continues a stopped plan in one of three ways, each changing the stop as [plan-stops.md](../../rules/plan-stops.md)'s table says, then the main agent reruns run-stack on the root.

- **Answer a decision on an unapproved plan** in the conversation: the main agent runs revise on the plan with the answers, labeled as the user's; under a held stop, the user also runs `dev-stack.js resume <plan>`. `next` then names review-feature.
- **Reopen an approved plan:** the user runs `dev-stack.js reopen <plan>` and answers what the revision needs; `next` then names revise.
- **Grant more rounds or fix attempts, or retry with nothing to change:** the user runs `dev-stack.js resume <plan>`.
