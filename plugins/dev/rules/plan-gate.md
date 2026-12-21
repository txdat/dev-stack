# Gate

The gates and the stack log enforce [plan-changes.md](plan-changes.md).

A claim is a log row that starts with `stack: autopilot`. `dev-stack.js autopilot <root>` writes `stack: autopilot`, and a second claim changes nothing. `dev-stack.js release <root>` removes every claim row, an older build's `stack: autopilot <owner>` included.

Only [dev-stack.js](../bin/dev-stack.js) and [dev-check.js](../bin/dev-check.js) write the stack directory's `log`. dev-stack.js records each verdict, approval, stop, `fix-failed`, `resume`, `reopen`, `auto-reopen`, and autopilot claim, relabels lines on `renumber` and `drop`, and `release` removes a claim. dev-check.js records each `red` rerun.

dev-stack.js binds each approval, the user's included, to the spec hash approved; `next` and `check` record the user's approval.

The plugin's [gate](../core/gate-check.js) refuses an agent's call that:
- sets `approved`
- moves an unapproved plan to `approved` or later other than through `dev-stack.js approve`
- returns an approved plan below `approved` other than through `dev-stack.js auto-reopen`
- changes a frozen plan's spec or a published plan, or moves or deletes a plan the stack log names
- sets `published` on a plan that is not `reviewed` with a logged review-code pass at its `Tip:`
- runs `dev-stack.js resume` or `reopen`, or writes to the stack log other than by running dev-stack.js or dev-check.js
- commits, merges, pulls, cherry-picks, reverts, or runs `git am` while the checkout is on a protected branch, or pushes to one ([GIT.md — Branches](GIT.md#branches)); a merge or pull from a remote branch named like the checked-out branch passes

It refuses an edit tool's call before it lands. Before a shell call, it snapshots the current repository's plans. After the call, it restores any plan or stack log changed in a way the list above refuses, judged by the stack log as it then stands. A lost log line other than a claim row goes back without dropping lines added meanwhile, and an added line in no shape dev-stack.js or dev-check.js writes is removed.

The gate catches mistakes and shortcuts, not an agent set on evading it:
- It cannot tell a verdict or claim that dev-stack.js logged from one no review or autopilot run backs.
- A claim no one releases stays, so `approve` then refuses nothing on that stack.
- A claim names no instance, so two autopilot runs on one stack share it, and the first `release` ends it for both. No check tells that a claim's holder is gone.
- A lost claim row triggers no restore, since `release` removes it; when another lost log line triggers a restore in the same call, the claim row comes back with the rest.
- A background job that changes plans after its call returns goes unchecked.
- A change the user makes to the same repository's plans while a shell call runs is kept when the stack log records it, such as a `reopen`. An approval that `next` or `check` logs is kept, and reported for the user to confirm, only when the call names neither dev-stack.js nor dev-check.js. Any other such change is restored, so the user makes it again.
- It cannot tell the user's `resume` or `reopen` from a log line a shell command forged. A `resume` or `reopen` line written while a shell call runs stays, so the same call may revise and re-approve the plan; the call's report tells the main agent to tell the user.
- A shell command whose stack-log write is only text is refused too, such as a log path in a heredoc fed to `python3`.
- A heredoc fed to a command that neither runs nor writes it, such as `git commit`, is data.
- It cannot tell whether autopilot runs `auto-reopen`, which needs no claim; [plan-stops.md](plan-stops.md) owns `auto-reopen`'s refusals.
- The protected-branch check reads the command's words. It misses Git run through an alias, a variable, a script, or a hook. It knows Base only when Base's name is itself protected. After a `cd` or branch switch it cannot resolve, it checks only pushes that name a protected branch in that command.
- It reads no prose, so it cannot enforce the unit rule in [plan-stacks.md](plan-stacks.md); review does.
- It checks `Branch:` uniqueness only between a child and its direct parent, so it misses siblings, non-parent ancestors, and other stacks ([worktree.md — Commands](worktree.md#commands)).

Edit a file that holds a stack-log write as text with an edit tool, never a shell command.
