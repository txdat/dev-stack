# Resume

A resume invokes autopilot with `<handoff path> <answers>`. It takes the options, any brief, and state from the handoff and checks them against Git, `gh`, and, for a plan-backed run with saved roots, `dev-stack.js next <root>` on each; a mismatch is reported, and nothing starts. Otherwise it continues at the step that stopped, with the answers labeled as the user's:

- **Triage:** rerun [Triage](SKILL.md#1-triage) on the stopped unit of a split input, or on the input, skipping create-issue when the handoff has `#N`.
- **Split input:** after the stopped unit completes, including its remaining stacks, start each undelivered unit at [Triage](SKILL.md#1-triage) in turn, skipping create-issue.
- **Plan-backed, before any plan is saved:** resume [plan-backed.md](plan-backed.md)'s design-feature, or rerun it with the answers when its planner is gone.
- **Plan-backed, before publication:** run-stack's revise step, under the rules below.
- **Several stacks:** after the stopped stack is published, run [plan-backed.md](plan-backed.md)'s run-stack on each root the handoff marks as one run-stack has not run on, in turn.
- **Direct edit:** continue at the [direct-edit.md](direct-edit.md) step that stopped, reusing its worktree, branch, and any PR. An answer that chooses plan-backed instead switches the route in these steps, in order:
  1. Remove the worktree under [worktree.md](../../rules/worktree.md).
  2. When `remove` reports the branch kept, rename it to `<branch>-direct` with `git branch -m`, so no plan Branch reattaches it.
  3. Report any kept branch, any draft PR the direct edit opened, and the new route labeled as the user's answer, and record them for [Finish](SKILL.md#3-finish).
  4. Run [plan-backed.md](plan-backed.md)'s delivery, passing `<branch>` to design-feature as taken.

  A failed `remove` or `git branch -m` is a stop under [Finish](SKILL.md#3-finish); resuming it reruns the switch from the failed step.
- **Direct-edit review:** continue on the open project-instruction review or review-change findings under [direct-edit.md — Review](direct-edit.md#review), reusing the worktree. A finding whose fixes reached their limit continues only when the answers grant more attempts, and a review at its round limit only when they grant more rounds.

Before publication, approved plans stay frozen under [plan-changes.md](../../rules/plan-changes.md). Run run-stack's revise step on the stopped plan and each plan above it that the answers change, where unapproved. Give it the stop's findings, the user's answers, and the main agent's choices from [Decisions](decisions.md) labeled as autopilot's, stating that the planner decides the rest for the user under Decisions.

A revision ends a stop only as [plan-stops.md](../../rules/plan-stops.md) says. Then run [plan-backed.md](plan-backed.md)'s run-stack, which re-reviews, auto-approves, and publishes them.

An answer that changes a plan the user approved, or one `auto-reopen` refused, comes with the user's `dev-stack.js reopen <plan>`. A user's answer that changes no plan, such as more review rounds or fix attempts, comes with that `resume` and goes straight to run-stack.
