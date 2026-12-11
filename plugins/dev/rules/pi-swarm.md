# Pi Delegation (`swarm`)

Use `swarm` for same-harness delegation on Pi: it is this harness's subagent mechanism. This rule authorizes `swarm` without `/swarm` for each delegation the dev skills and rules call for. [artifact.md — Review](artifact.md#review)'s "no subagent available" fallback applies only when `swarm` is unavailable or the user asks not to use it.

Pi delegation requires pi-swarm 0.3.5 or later, whose waiting guidance matches [Workers](#workers).

## Models

| Roles | Env var | Fallback |
| --- | --- | --- |
| `planner` | `$PI_PLANNER_MODEL` | `opencode-go/deepseek-v4.1-flash` |
| `executor` | `$PI_EXECUTOR_MODEL` | `opencode-go/deepseek-v4.1-flash` |
| `plan-reviewer` | `$PI_PLAN_REVIEWER_MODEL` | `opencode-go/glm-5.3-flash` |
| `code-reviewer` | `$PI_CODE_REVIEWER_MODEL` | `opencode-go/glm-5.3-flash` |
| `inspector` | `$PI_INSPECTOR_MODEL` | `opencode-go/glm-5.3-flash` |
| Every other role or step | `$PI_DEFAULT_MODEL` | `opencode-go/hy4-flash` |

- Read the row's env var in the spawning process's environment and pass its value as `model` in `swarm(action="add")`, unless the user names another entry from `swarm(action="models")`.
- When the env var is unset or empty, pass the row's fallback as `model`.
- A role or step claimed by two rows takes the earlier row.
- When a spawn or a turn fails on that model, retry with the remaining models in order: the row's fallback, `opencode-go/deepseek-v4.1-flash`, then `deepseek/deepseek-flash`; skip any model already tried and report the model that ran.
- Every worker must run at thinking level `high`. `swarm` takes no effort argument, so set `workerThinkingLevel: "high"` in `pi-swarm.json`. Without it, a worker takes `defaultThinkingLevel` from `settings.json`, which must then be `high`.
- `pi-swarm.json` must set `workerExtensions: "load"`, so each worker loads the dev extension with its rules and gates; the default `"none"` leaves a worker ungated.

## Workers

- Spawn each delegated role with `swarm(action="add", name=<role-or-step>, workspace="inherit", brief=<...>)`. The `add` starts the swarm and turns the board tools on.
- Use `workspace: "inherit"` for all workers, since `dev-worktree.js` isolates each plan or direct-edit branch in its own worktree under `~/wt/`. An `executor` works in the worktree path the main agent passes.
- A `plan-reviewer` or `code-reviewer` worker may start the child subagents [artifact.md — Review](artifact.md#review) allows with `swarm`, at most one level. The main agent never messages or kills a worker a reviewer started.
- Because a worker starts fresh without conversation history, the `brief` carries the whole handoff:
  - the agent file (`$DEV_LIB/agents/<role>.md`) and the phase skill path (`$DEV_LIB/skills/<phase>/SKILL.md`), where the role has them;
  - the plan path, as `docs/plans/<issue>_<slug>/pr<N>.spec.md`: the gate reads the plan the latest message names, and the `brief` is that message;
  - the handoff [delegation.md — Handoff](delegation.md#handoff) requires, plus delegated commits and expected return;
  - that the worker's result post must mention the member that spawned it: `@coordinator` for the main agent's workers.
- Coordinate on the board, which is where a worker's result arrives: `post_message` to post, `read_board` to collect results, `swarm_wait` to park. The main agent, the board member `coordinator`, posts `[done]` when the run ends.
- `swarm_wait` defaults to `mentions_only: true`, under which only a post that mentions the member, its group prefix, or `@all` wakes it. A result post without the mention wakes only a member parked with `mentions_only: false`.
- `swarm_wait` returns at once, with the posts after `since` that would wake the member, or with `parked`. On `parked`, end the turn; the next post that wakes the member starts a new turn.
- While the main agent waits on the result of a worker it spawned, it parks with `swarm_wait({ since })`, so only a post that mentions it or `@all` wakes it. When it wakes for another reason, such as the user's prompt, and the awaited result has not arrived, it reads the board from `since`. A post from that worker that lacks the mention counts as its result.
- A reviewer waiting on its own child parks with `swarm_wait({ since, mentions_only: false })`, since no user prompt wakes it. When the post that woke it is not the awaited result, it parks again from the latest post it read.
- Keep each post a summary: name commit SHAs, file paths, and earlier posts by `#seq`. Point to a log or diff by its path instead of pasting it: every member that reads the board carries the post in its context.
- Call `read_board` with `since`, the `#seq` of the last post read, and a small `limit`, never rereading posts already handled. A `since` read returns the oldest posts after `since`, so while a read returns `limit` posts, read again from its last `#seq`.
- A worker that expects another round posts its result and ends its turn. The runtime parks a worker that settles idle without a park with `mentions_only: true` from the board's latest post, so the next mention wakes it without a trailing `swarm_wait`.
- A reload returns each live worker as stopped; the next post that would wake it revives it with its conversation.
- Keep `planner`, `plan-reviewer`, and `code-reviewer` workers alive across rounds by messaging them on the board, where a parked worker wakes on the mention; `kill` workers only after their work lands or the run ends.
