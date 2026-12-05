# Changes

After approval only `Status:` and `Tip:` change: the spec is frozen. The user approves by changing `ready` to `approved`, leaving `Spec:` as it is. Only autopilot, through run-stack `--auto-approve`, runs `dev-stack.js autopilot <root>`, which claims the stack in its log, and `dev-stack.js approve`, which sets `auto-approved` and refuses a plan of an unclaimed stack. Execution decides only details that are not design choices, such as names and internal structure.

The gates and `next` block a plan whose spec, or a spec below it, changed since its approval, or whose Status went back below `approved`. A plan is unapproved when its Status is below `approved` and it has no approval since its last reopen.

[plan-gate.md](plan-gate.md) owns how the gates and the stack log enforce this.

Each case in the table below, including a failed PC, needs a decision and stops the work it affects until the decision is taken. The main agent brings the user options, tradeoffs, and a recommendation; under autopilot, [autopilot — Decisions](../skills/autopilot/decisions.md) decides instead unless it stops. The next step depends on the plan:

| Plan | Its spec cannot be met or followed as written, or it needs a contract from a plan below | New scope, a changed behavior, a different PR split, or a contract plans above it need |
|---|---|---|
| unapproved | set `planning`, revise, and re-review | the same |
| approved by the user, or `auto-approved` outside autopilot | stop; the user decides whether to run `dev-stack.js reopen <plan>` | the plan continues, with no stop recorded on it; the change goes to an unapproved plan above it, a new plan stacked on it, or a new plan inserted above it where [plan-stacks.md — Reshape](plan-stacks.md#reshape) allows |
| whose approval is `auto-approved`, under autopilot | `dev-stack.js auto-reopen <plan>`, then revise and re-review | as for the user's approval |

[plan-stops.md](plan-stops.md) owns what `reopen` and `auto-reopen` change and when `auto-reopen` refuses. Until a reopen, an approved plan's Branch takes only code and test fixes that meet its ACs, TCs, and Goal as written, and its worktree stays.
