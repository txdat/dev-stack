# Plan-backed

How [run-stack](SKILL.md) delivers one unit from its root plan: take the stack through review-feature, execute-feature, review-code, and create-pr. `node $DEV_LIB/bin/dev-stack.js next <root>` prints each plan's next action; a phase it names runnable has passed its gate. Its plan column names each plan by `pr<N>` in `<root>`'s directory; join the two for a `<plan>` path below. If `next` fails, report its error and stop the unit.

[plan-stops.md](../../rules/plan-stops.md) owns when a plan stops, how this session records the stop, and how it ends.

## Deliver

Under `--auto-approve`:

- Before step 1, run `dev-stack.js autopilot <root>`. If it fails, report its error and stop the unit.
- Before step 4's report, or before stopping early, run `dev-stack.js release <root>` when that claim succeeded. If `release` fails, report its error.
- At each `wait-user`, run `dev-stack.js approve <plan>` and rerun `next`. If `approve` fails, record its error as the plan's stop.

1. Run `dev-stack.js next <root>`.
2. Start every runnable phase, each in its own subagent except create-pr, and carry out each `revise` and `merge-forward` `next` names as its item says:
   - **review-feature:** the stack's reviewer under [review.md](../../rules/review.md). Record its verdict with `dev-stack.js review <plan> ready|needs-changes`.
     - On a Rule conflict, record it as the plan's stop under [plan-stops.md](../../rules/plan-stops.md) instead of revising.
   - **revise:** `next` names it after a needs-changes verdict, or on a plan back in `planning` with its ready review still holding, such as after a reopen. The stack's planner revises it under [design-feature.md — Revise](../design-feature/SKILL.md#5-revise-after-review):
     - The main agent keeps one [planner](../../agents/planner.md), where installed, for every revision in the stack, and never reuses it for another stack. Under autopilot, it is the planner that designed the stack; otherwise the main agent starts one at the first revise.
     - While the planner works on one plan, the next plan's revise waits for it.
     - The main agent starts a fresh planner only when the harness has no message or resume tool, or the kept one can no longer continue. A planner whose context was compacted stays.
     - Give it the plan's path, the review's or stop's findings, and the user's answers, labeled as the user's. Give a planner started here also the path of every plan in the stack. If the findings are lost, run review-feature again to get them.
     - Under `--auto-approve`, also give it the main agent's choices, labeled as autopilot's, and the statement that it decides for the user under [autopilot — Decisions](../autopilot/decisions.md).
     - Record a question the planner returns as the plan's stop under [plan-stops.md](../../rules/plan-stops.md).
     - For a reshape the planner returns, run its `renumber` or `drop`, resume the planner, then rerun `next`.
   - **execute-feature:** this session first creates the plan's worktree under [worktree.md](../../rules/worktree.md) when it has none, and makes the rule list under [project-rules.md — Rule list](../../rules/project-rules.md#rule-list) there. A subagent, [executor](../../agents/executor.md) where installed, then invokes `execute-feature <plan>` in that worktree, with its Branch commits delegated and the rule list as input. Log each failed fix-and-verify attempt it returns under [plan-review-rounds.md](../../rules/plan-review-rounds.md), and record any [plan-changes.md](../../rules/plan-changes.md) stop it returns with `dev-stack.js stop <plan> "<reason>"` under [plan-stops.md](../../rules/plan-stops.md).
   - **review-code:** the plan's review-code reviewer under [review.md](../../rules/review.md). Finalize each round under [review-code.md — Finalize](../review-code/SKILL.md#finalize), which records the verdict.
     - When `next`'s reason names `needs-changes` at the current Branch tip, continue that round's repair below before re-reviewing. If the findings are lost, run review-code again under [review.md — Rounds](../../rules/review.md#rounds). When no blocking finding is left, such as after a relabel under [plan-review-scratch.md](../../rules/plan-review-scratch.md), re-review at the same tip.
     - On a Rule conflict, stop the plan for the user under [project-rules.md — Conflicts with the work](../../rules/project-rules.md#conflicts-with-the-work), before any repair.
     - On a pass, end the round. Otherwise follow [plan-review-scratch.md](../../rules/plan-review-scratch.md) for the round's scratches, then repair in the plan's worktree, verify the repair under plan-review-scratch.md, and re-review.
     - Code repairs go to an executor chunk under [Code repair](#code-repair); a repair to the plan's tests stays here. Log each failed fix-and-verify attempt it returns under [plan-review-rounds.md](../../rules/plan-review-rounds.md).
   - **merge-forward:** after a fix to a plan's Branch, and on each plan `next` names `merge-forward`, merge forward here under [plan-stacks.md — Merge forward](../../rules/plan-stacks.md#merge-forward).
   - **create-pr:** `next` names it on the root once every plan is `reviewed`. Invoke `create-pr <root>` here, and follow [create-pr.md](../create-pr/SKILL.md) through its last step.

   Invoke each phase skill under [CORE.md — Skills](../../rules/CORE.md#skills).
3. As each subagent or merge forward returns, finish its step, rerun `next`, and start what became runnable. The lane ends when nothing is running and step 2 has nothing to start.
4. Report the tree from `dev-stack.js next <root> --tree` in a text block, or the table from `--md` when the user asks for one. Then group the plans as: for the user, blocked with the reason, waiting on a parent, and done.
   - Under "for the user", list each approval to give, and each decision on a plan that is not stopped, with options and a recommendation.
   - Also list there each stopped plan with its reason, any decision it awaits with options and a recommendation, any round such as `3/3`, and its open blocking findings. Give how it continues under [Continue after a stop](#continue-after-a-stop), with the exact command and full plan path.
   - After create-pr, also list each PR's URL, draft or ready, and, under "for the user", each branch and worktree it kept with its reason, and, under `--auto-approve`, each auto-approved plan.

## Code repair

The repair chunk's prompt follows [delegation.md — Handoff](../../rules/delegation.md#handoff) with this row:

| Agent, job | Inputs | Delegated | Off-limits | Returns |
|---|---|---|---|---|
| [executor](../../agents/executor.md), Chunk | each blocking finding with any repro; the rule list; the worktree's absolute path, the Branch, and the round; the verification in [plan-review-scratch.md](../../rules/plan-review-scratch.md); exclusive files: the files the repairs touch, each as its absolute path under the worktree | Branch commits; the verification's `-fix` scratch | the plan and its tests, pushes, merges, creating or removing any other worktree; in the main root, any edit, command, or Git operation | files changed, commit SHAs, each check with its result, each finding's rerun result, each failed fix-and-verify attempt with its failure, anything unresolved |

## Continue after a stop

The user continues a stopped plan in one of three ways, each changing the stop as [plan-stops.md](../../rules/plan-stops.md)'s table says, then the main agent reruns run-stack on the root.

- **Answer a decision on an unapproved plan** in the conversation: the main agent runs revise on the plan with the answers, labeled as the user's; under a held stop, the user also runs `dev-stack.js resume <plan>`. `next` then names review-feature.
- **Reopen an approved plan:** the user runs `dev-stack.js reopen <plan>` and answers what the revision needs; `next` then names revise.
- **Grant more rounds or fix attempts, or retry with nothing to change:** the user runs `dev-stack.js resume <plan>`.
