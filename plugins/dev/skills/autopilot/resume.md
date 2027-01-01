# Resume

A resume invokes autopilot with `<handoff path> <answers>`, or with the path alone when the handoff awaits no answer, such as a checkpoint of a lost session. It takes the options, any brief, and state from the handoff and labels the answers as the user's.

An answer that changes the run brief goes through [run-brief.md — Change](../../rules/run-brief.md#change) first.

It checks the state under [handoff — Resume](../handoff/SKILL.md#resume), then continues at the step that stopped, or the step a checkpoint has in progress:

- **Triage:** continue [Triage](SKILL.md#1-triage) at the step that stopped, on each item that has not finished it. Then run each later step on every item, skipping create-issue when the handoff has `#N`, and continue to [Design](SKILL.md#2-design).
- **Design:** when the handoff lists no units, run [Split](SKILL.md#split) on every item. Otherwise take each unit without a finished `edit.md` or stack, whether not written or stopped, with the answers:
  - When a [Route](../../rules/scope.md#route) row stopped it, run [Split](SKILL.md#split) on it again.
  - When a wrong split stopped it, apply the Wrong split item of [Write the units](SKILL.md#write-the-units) with the answers, on every unit the evidence names.
  - Then continue [Write the units](SKILL.md#write-the-units) on it.
  - When its planner is gone, start a fresh one. Tell it that any plan files in the unit's directory are the unit's own, and that it finishes them.
- **Delivery:** run [Deliver](SKILL.md#3-deliver) on each undelivered unit. A stack follows the revise rules below, and a direct-edit unit continues under direct-edit.md — Rerun and [Stop](../run-stack/direct-edit.md#stop) with the handoff's state.
- **Wrong split in delivery:** when a wrong split stopped a plan-backed unit after its delivery started, the evidence decides:
  - **The unit holds another unit's changes:** the revise step below removes them from the stopped plan. Run [Split](SKILL.md#split) and [Write the units](SKILL.md#write-the-units) on them, and deliver the units that result.
  - **The unit needs a change of a unit whose delivery has not started:** the revise step adds that change to the stack. Then update the other unit under the Wrong split item of [Write the units](SKILL.md#write-the-units).
  - **The unit needs a change of a unit whose delivery has started:** the plan stays stopped until that unit's PRs merge into Base and the user resumes the run. The revise step then plans against the merged change.
- **Outcome check:** when the check in [run-stack](../run-stack/SKILL.md#check-the-outcomes) stopped the run, settle it with the answer under [run-brief.md — Check the outcomes](../../rules/run-brief.md#check-the-outcomes). Each change that waits on no merge goes through [Split](SKILL.md#split), [Write the units](SKILL.md#write-the-units), and [Deliver](SKILL.md#3-deliver). Unless a change still waits on a merge, Deliver's run-stack then runs the check again. When no change went through Deliver and none waits on a merge, run the check here.
- **Sent back:** when an answer changes a direct-edit unit's route or splits it, or the handoff records an unfinished send-back, run [direct-edit.md — Send back to design-feature](../run-stack/direct-edit.md#send-back-to-design-feature). Then deliver every unit it returns.

Before publication, approved plans stay frozen under [plan-changes.md](../../rules/plan-changes.md). Run [plan-backed.md](../run-stack/plan-backed.md)'s revise step on the stopped plan and each plan above it that the answers change, where unapproved. Give it the stop's findings, the user's answers, and the main agent's choices from [Decisions](decisions.md) labeled as autopilot's, stating that the planner decides the rest for the user under Decisions.

A revision ends a stop only as [plan-stops.md](../../rules/plan-stops.md) says. Then run [run-stack](../run-stack/SKILL.md) `--auto-approve`, which re-reviews, auto-approves, and publishes them.

An answer that changes a plan the user approved, or one `auto-reopen` refused, comes with the user's `dev-stack.js reopen <plan>`. A user's answer that changes no plan, such as more review rounds or fix attempts, comes with that `resume` and goes straight to run-stack.
