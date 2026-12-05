# Gate

The gates and the stack log enforce [plan-changes.md](plan-changes.md).

A claim is a log row that starts with `stack: autopilot`. `dev-stack.js autopilot <root>` writes `stack: autopilot`, and a second claim changes nothing. `dev-stack.js release <root>` removes every claim row, an older build's `stack: autopilot <owner>` included.

[dev-stack.js](../bin/dev-stack.js) records each verdict, approval, stop, `resume`, `reopen`, `auto-reopen`, and autopilot claim in the stack directory's `log`, and `release` removes a claim. [dev-check.js](../bin/dev-check.js) records each `red` rerun there; only those two write the log. dev-stack.js binds each approval, the user's included, to the spec hash approved; `next` and `check` record the user's approval.

The plugin's [gate](../core/gate-check.js) refuses an agent's call that:
- sets `approved`
- moves an unapproved plan to `approved` or later other than through `dev-stack.js approve`
- returns an approved plan below `approved` other than through `dev-stack.js auto-reopen`
- changes a frozen plan's spec or a published plan, or moves or deletes a plan the stack log names
- runs `dev-stack.js resume` or `reopen`, or writes to the stack log other than by running dev-stack.js or dev-check.js

It refuses an edit tool's call before it lands. Before a shell call, it snapshots the current repository's plans. After the call, it restores any plan or stack log changed in a way the list above refuses, judged by the stack log as it then stands. A lost log line goes back without dropping lines added meanwhile.

The gate catches mistakes and shortcuts, not an agent set on evading it:
- It cannot tell a verdict or claim that dev-stack.js logged from one no review or autopilot run backs.
- A claim no one releases stays, so `approve` then refuses nothing on that stack.
- A claim names no instance, so two autopilot runs on one stack share it, and the first `release` ends it for both. No check tells that a claim's holder is gone.
- A background job that changes plans after its call returns goes unchecked.
- A change the user makes to the same repository's plans while a shell call runs is kept when the stack log records it, such as a `reopen` and the approval after it. Any other such change is restored, so the user makes it again.
- It cannot tell the user's `resume` or `reopen` from a log line a shell command forged. A `resume` or `reopen` line written while a shell call runs stays, so the same call may revise and re-approve the plan; the call's report tells the main agent to tell the user.
- A shell command that only contains a stack-log write as text, such as test code in a heredoc, is refused too.

Edit a file that holds a stack-log write as text with an edit tool, never a shell command.
