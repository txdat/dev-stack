# Resume

A resume invokes autopilot with `<handoff path> <answers>`. It takes the options, any brief, and state from the handoff and labels the answers as the user's. It checks the state against Git, `gh`, `dev-stack.js next <root>` for each stack, and [direct-edit.md — Rerun](../run-stack/direct-edit.md#rerun) for each `edit.md`. A mismatch is reported, and nothing starts. Otherwise it continues at the step that stopped:

- **Triage:** continue [Triage](SKILL.md#1-triage) at the step that stopped, on each item that has not finished it. Then run each later step on every item, skipping create-issue when the handoff has `#N`, and continue to [Design](SKILL.md#2-design).
- **Design, for a unit without a file:** resume design-feature with the answers, or rerun it on those units when its planner is gone. Pass each unit that has a file as out of scope, and its branches as taken.
- **Delivery:** run [Deliver](SKILL.md#3-deliver) on each undelivered unit. A stack follows the revise rules below, and a direct-edit unit continues under direct-edit.md — Rerun and [Stop](../run-stack/direct-edit.md#stop) with the handoff's state.
- **Sent back:** when an answer changes a direct-edit unit's route or splits it, or the handoff records an unfinished send-back, run [direct-edit.md — Send back to design-feature](../run-stack/direct-edit.md#send-back-to-design-feature), with design-feature as its row in [Handoffs](SKILL.md#handoffs). Its state check reads the moved files. Then deliver every unit it returns.

Before publication, approved plans stay frozen under [plan-changes.md](../../rules/plan-changes.md). Run [plan-backed.md](../run-stack/plan-backed.md)'s revise step on the stopped plan and each plan above it that the answers change, where unapproved. Give it the stop's findings, the user's answers, and the main agent's choices from [Decisions](decisions.md) labeled as autopilot's, stating that the planner decides the rest for the user under Decisions.

A revision ends a stop only as [plan-stops.md](../../rules/plan-stops.md) says. Then run [run-stack](../run-stack/SKILL.md) `--auto-approve`, which re-reviews, auto-approves, and publishes them.

An answer that changes a plan the user approved, or one `auto-reopen` refused, comes with the user's `dev-stack.js reopen <plan>`. A user's answer that changes no plan, such as more review rounds or fix attempts, comes with that `resume` and goes straight to run-stack.
