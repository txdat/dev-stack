---
name: run-stack
description: "Drive a stack of plans, or one plan, through the design loop (review-feature and revise until ready), the execute loop (execute-feature, review-code, and repair until reviewed), and create-pr in dependency order, then report the PRs and what needs the user."
model: opus
effort: medium
---

# /run-stack — Drive a Stack to Publication

Take a stack ([plan-stacks.md](../../rules/plan-stacks.md)), or one plan, through review-feature, execute-feature, review-code, and create-pr, and stop where the user decides. Pass the root, then optionally `--auto-approve`. `node $DEV_LIB/bin/dev-stack.js next <root>` prints each plan's next action; a phase it names runnable has passed its gate. If `next` fails, report its error and stop.

[plan-stops.md](../../rules/plan-stops.md) owns when a plan stops, how this session records the stop, and how it ends.

The user invoking or asking for run-stack authorizes create-pr's pushes and pull requests, draft unless the user asks for ready. An unknown or repeated option is reported before step 1, and nothing starts.

`--auto-approve`, passed only by [autopilot](../autopilot/SKILL.md), approves for the user:

- Once the options pass, before step 1, run `dev-stack.js autopilot <root>`. If it fails, report its error and stop.
- Before step 4's report, or before stopping early, run `dev-stack.js release <root>` when that claim succeeded. If `release` fails, report its error.
- At each `wait-user`, run `dev-stack.js approve <plan>` and rerun `next`. If `approve` fails, record its error as the plan's stop.

1. Run `dev-stack.js next <root>`.
2. Start every runnable phase, each in its own subagent except create-pr, and run here each `merge-forward` `next` names; where a named agent is not installed, the general-purpose agent gets its md file as its instructions. This session is the main agent for every plan:
   - **review-feature:** the stack's reviewer under [artifact.md — Review](../../rules/artifact.md#review), with the paths of the plans below it. Record its verdict with `dev-stack.js review <plan> ready|needs-changes`.
   - **revise:** `next` names it after a needs-changes verdict, or on a plan back in `planning` with its ready review still holding, such as after a reopen. The stack's planner revises the plan under [design-feature.md — Revise](../design-feature/SKILL.md#7-revise-after-review):
     - The planner is one [planner](../../agents/planner.md) where installed, kept for every revision in the stack the way artifact.md — Review keeps its reviewer, on the model and effort the harness sets for the planner.
     - Give it the review's or stop's findings and the user's answers, labeled as the user's. If the findings are lost, run review-feature again to get them.
     - Under `--auto-approve`, also give it the main agent's choices, labeled as autopilot's, and the statement that it decides for the user under [autopilot — Decisions](../autopilot/decisions.md).
     - A finding that needs a decision stops the plan, except under `--auto-approve`, where the planner takes it under autopilot — Decisions unless that section stops it.
     - For a reshape the planner returns, run its `renumber` or `drop`, resume the planner, then rerun `next`.
   - **execute-feature:** this session first creates the plan's worktree under [worktree.md](../../rules/worktree.md) when it has none. A subagent, [executor](../../agents/executor.md) where installed, on the model and effort the harness sets for the executor, then invokes `execute-feature <plan>` in that worktree, with its Branch commits delegated, and returns without starting review-code.
   - **review-code:** the plan's review-code reviewer under artifact.md — Review, with its review-code inputs and round scratch ([plan-review-scratch.md](../../rules/plan-review-scratch.md)). Finalize each round under [review-code.md — Finalize](../review-code/SKILL.md#finalize), which records the verdict.
     - On a pass, end the round. Otherwise follow plan-review-scratch.md for the round's scratches, then repair in the plan's worktree, verify the repair under plan-review-scratch.md, and re-review.
     - Code repairs go to an executor chunk, with the plan's worktree's absolute path, the files they touch, each as its absolute path under it, that verification with its `-fix` scratch, and Branch commits delegated. A repair to the plan's tests stays here.
   - **merge-forward:** after a fix to a plan's Branch, and on each plan `next` names `merge-forward`, merge forward here under plan.md — Worktree.
   - **create-pr:** `next` names it on the root once every plan is `reviewed`. Invoke `create-pr <root>` here and follow [create-pr.md](../create-pr/SKILL.md) through its last step. CI follows [CORE.md — Work](../../rules/CORE.md#work).

   Invoke each phase skill with the Skill tool, `<phase> <plan path>`, so its gate checks the plan. Without a Skill tool, read `../<phase>/SKILL.md` with the file-read tool, or with `cat` where the harness has no file-read tool, never another shell command, in a message that says `Starting <phase> on <plan path>` and names no other plan. Without subagents, run the phases one at a time here, reviewing directly and saying so.
3. As each subagent or merge forward returns, finish its step, rerun `next`, and start what became runnable. Never poll; the run ends when nothing is running and step 2 has nothing to start.
4. Report the tree from `dev-stack.js next <root> --tree` in a text block, or the table from `--md` when the user asks for one. Then group the plans as: for the user, blocked with the reason, waiting on a parent, and done.
   - Under "for the user", list each approval to give, and each decision with options and a recommendation.
   - Also list there each stopped plan with its reason, any round such as `3/3`, its open blocking findings, and how it continues under [Continue after a stop](#continue-after-a-stop), with the exact command and full plan path.
   - After create-pr, also list each PR's URL, draft or ready, and, under "for the user", each branch and worktree it kept with its reason, and, under `--auto-approve`, each auto-approved plan.

## Continue after a stop

The user continues a stopped plan in one of three ways, then the main agent reruns run-stack on the root.

- **Answer a decision on an unapproved plan** in the conversation: the main agent runs revise on the plan with the answers, labeled as the user's. Revise is not gated, and the revision changes the spec, which ends an ordinary stop; `next` then names review-feature.
- **Reopen an approved plan:** the user runs `dev-stack.js reopen <plan>` and answers what the revision needs; `next` then names revise.
- **Grant more rounds or fix attempts, or retry with nothing to change:** the user runs `dev-stack.js resume <plan>`.

A revision ends only an ordinary stop ([plan-stops.md](../../rules/plan-stops.md)), so a revision under a held stop also needs the user's `resume`.
