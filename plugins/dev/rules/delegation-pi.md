# Pi Delegation (`swarm`)

Use `swarm` for same-harness delegation on Pi: it is this harness's subagent mechanism. This rule authorizes `swarm` without `/swarm` for each delegation the dev skills and rules call for. The no-subagent fallback in [delegation.md — Subagents](delegation.md#subagents) applies only when `swarm` is unavailable or the user asks not to use it.

Pi delegation requires pi-swarm 0.4.7 or later, whose waiting guidance matches [Workers](#workers) and whose `model` takes a `:<level>` suffix.

## Models

| Roles | Env var |
| --- | --- |
| `planner` | `$PI_PLANNER_MODEL` |
| `executor` | `$PI_EXECUTOR_MODEL` |
| `plan-reviewer` | `$PI_PLAN_REVIEWER_MODEL` |
| `code-reviewer` | `$PI_CODE_REVIEWER_MODEL` |
| `inspector` | `$PI_INSPECTOR_MODEL` |
| Every other role or step | `$PI_DEFAULT_MODEL` |

- Pass each row's model as `model` in `swarm(action="add")` under [delegation.md — Models](delegation.md#models); a model the user names comes from `swarm(action="models")`.
- A row whose env var is unset or empty takes `$PI_DEFAULT_MODEL`; when that is also unset or empty, it takes `deepseek/deepseek-flash:high`.
- When a spawn or a turn fails on that model, retry with the remaining models in order: `$PI_DEFAULT_MODEL`, then `deepseek/deepseek-flash:high`; skip any model whose env var is unset or empty, or that was already tried. When all fail, retry once without `model` under [delegation.md — Models](delegation.md#models), else stop and report.
- Replace a `#<level>` suffix on a `model` value, OpenCode's form, with `:<level>`; `<level>` is `off`, `minimal`, `low`, `medium`, `high`, or `xhigh`.
- A `model` value that ends in `:<level>`, such as one from an env var, keeps that thinking level. Append to any other `model` value the level the user names, else `:high`. The suffix overrides `workerThinkingLevel`, so `pi-swarm.json` needs none.
- Before every worker spawn, the main agent checks `$HOME/.pi/agent/pi-swarm.json` for `workerExtensions: "load"` or an array containing the dev Pi extension (`$DEV_LIB/pi/dev.js`), so each worker loads the dev extension with its rules and gates; the default `"none"` leaves a worker ungated. When that file is missing or `workerExtensions` neither is `"load"` nor lists the dev Pi extension, stop and ask the user to set it.

## Workers

- Spawn each delegated role with `swarm(action="add", name=<role-or-step>, model=<model>, workspace="inherit", brief=<...>)`. Omit `fork` so every worker starts without conversation history, as [review.md — Reviewer](review.md#reviewer) requires of a reviewer. The `add` starts the swarm.
- Use `workspace: "inherit"` for all workers, since `dev-worktree.js` isolates each plan or direct-edit branch in its own worktree under `~/wt/`. An `executor` works in the worktree path the main agent passes.
- A `plan-reviewer` or `code-reviewer` worker may start the child subagents [review.md — Reviewer](review.md#reviewer) allows with `swarm`.
- The `brief` carries the [delegation.md — Handoff](delegation.md#handoff); the gate reads the plan the latest message names, and the `brief` is that message. Keep reviewer briefs and board posts free of author discussion, because board messages are public.
- A worker returns its result, the handoff's expected return, in a board post that opens with `[done]` and a mention of the member that spawned it: `[done] @coordinator` for the main agent's workers. Its final reply reaches no one. Every spawner, a reviewer included, tells each worker this in its `brief`; never tell a worker to return its result as its final reply or to post nothing. A worker posts its result even when its brief says otherwise.
- When a spawn or a revival finds no free live slot, the runtime stops idle workers whose last post opens with `[done]`. A later mention revives such a worker with its conversation.
- A worker opens a post with `[done]` only when the post is its result. The lines of [delegation.md — Return](delegation.md#return) follow that prefix.
- Coordinate on the board, which is where a worker's result arrives: `post_message` to post, `read_board` to collect results, `swarm_wait` to park. The main agent, the board member `coordinator`, posts `[done]` when the run ends.
- `swarm_wait` defaults to `mentions_only: true`, under which a post wakes the member only when it mentions the member, its group prefix, or `@all`, or is a `[done]` post from a worker it spawned. With `from`, the default is `mentions_only: false`, and only posts from the listed members wake it.
- `swarm_wait` returns at once, with the posts after `since` that would wake the member, or with `parked`. On `parked`, end the turn; the next post that wakes the member starts a new turn.
- While the main agent waits on the result of a worker it spawned, it parks with `swarm_wait({ since })`, never with `from`, so a mention from any member wakes it. When it wakes for another reason, such as the user's prompt, and the awaited result has not arrived, it reads the board from `since`. A result from that worker that lacks `[done]` or the mention still counts.
- A reviewer waiting on its own children parks with `swarm_wait({ since, from: [<each child still awaited>] })`, so any post from them wakes it, with or without a mention, and no other member's does. When the post that woke it is not an awaited result, it parks again from the latest post it read.
- A mention from a member outside `from` never wakes that reviewer. Each time it wakes, it also calls `read_board({ since, addressed_only: true })` with the `since` of its park, so it sees such a mention.
- Keep each post a summary: name commit SHAs, file paths, and earlier posts by `#seq`. Point to a log or diff by its path instead of pasting it: every member that reads the board carries the post in its context.
- Call `read_board` with `since`, the `#seq` of the last post read, and a small `limit`, never rereading posts already handled. A fresh reviewer starts `since` at its brief's `#seq` so it never reads earlier author posts. A `since` read returns the oldest posts after `since`, so while a read returns `limit` posts, read again from its last `#seq`.
- A worker that expects another round posts its result and ends its turn. The runtime parks a worker that settles idle without a park with `mentions_only: true` from the board's latest post, so the next mention wakes it without a trailing `swarm_wait`.
- `swarm(action="status")` lists the workers and their states.
- A reload returns each live worker as stopped; the next post that would wake it revives it with its conversation.
- The message or resume tool is a board post that mentions the worker, which wakes it from its park unless it parked with `from`. `kill` workers only after their work lands or the run ends.
