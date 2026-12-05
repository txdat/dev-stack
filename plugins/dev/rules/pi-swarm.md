# Pi Delegation (`swarm`)

Use `swarm` for same-harness delegation on Pi: it is this harness's subagent mechanism, so [artifact.md — Review](artifact.md#review)'s "no subagent available" fallback never applies while pi-swarm is loaded. Pi delegation requires pi-swarm 0.2.1 or later, where a post that names a member whose turn ended wakes it.

## Models

| Roles | Model |
| --- | --- |
| `planner`, `executor`, and any other role or step that edits code or commits | `opencode-go/deepseek-v4.1-flash` |
| `plan-reviewer`, `code-reviewer`, `inspector`, and any other role or step that reviews | `opencode-go/glm-5.3-flash` |
| Every other role or step, such as `explorer` | `opencode-go/mimo-v2.6-flash` |

- Pass the row's model as `model` in `swarm(action="add")`, unless the user names another entry from `swarm(action="models")`.
- A role or step claimed by two rows takes the earlier row.
- When a spawn or a turn fails on that model, retry with `opencode-go/deepseek-v4.1-flash`, then `deepseek/deepseek-flash`, and report the model that ran.
- Every worker must run at thinking level `high`. `swarm` takes no effort argument, so a worker resolves `defaultThinkingLevel` from `settings.json`, which must set it to `high`.

## Workers

- Spawn each delegated role with `swarm(action="add", name=<role-or-step>, workspace="inherit", brief=<...>)`. The `add` starts the swarm and turns the board tools on.
- Spawn an `explorer` for a read-only action, such as reading files or listing paths, instead of running it in your own session; this is the exception to [CODING.md — Ownership](CODING.md#ownership)'s rule to work directly by default. It has no agent file, so its `brief` states the request and that it changes nothing outside `/tmp`.
- Use `workspace: "inherit"` for all workers, since `dev-worktree.js` isolates each plan or direct-edit branch in its own worktree under `~/wt/`. An `executor` works in the worktree path the main agent passes.
- A `plan-reviewer` or `code-reviewer` worker may start the child subagents [artifact.md — Review](artifact.md#review) allows with `swarm`, at most one level. The main agent never messages or kills a worker a reviewer started.
- Because a worker starts fresh without conversation history, the `brief` carries the whole handoff:
  - the agent file (`$DEV_LIB/agents/<role>.md`), the phase skill path (`$DEV_LIB/skills/<phase>/SKILL.md`), and [CODING.md](CODING.md), where the role has them;
  - the plan path, as `docs/plans/<issue>_<slug>/pr<N>.spec.md`: the gate reads the plan the latest message names, and the `brief` is that message;
  - inputs, exclusive files, delegated commits, off-limits actions, and expected return;
  - that the worker's result post must open with a mention of the member that spawned it: `@coordinator` for the main agent's workers.
- Coordinate on the board, which is where a worker's result arrives: `post_message` to post, `read_board` to collect results, `swarm_wait` to park instead of ending a turn. The main agent, the board member `coordinator`, posts `[done]` when the run ends.
- `swarm_wait` parks with `mentions_only: true` by default, which wakes a member only on a post that mentions it or `@all`. A result post without the mention wakes only a member parked with `mentions_only: false`.
- While the main agent or a reviewer waits on the result of a worker it spawned, it parks with `swarm_wait({ since, mentions_only: false })`, so a result post that lacks the mention still wakes it. When the post that woke it is not the awaited result, it parks again from the latest post it read.
- A worker that expects another round posts its result, then calls `swarm_wait` in the same turn and never ends the turn unparked: the park is the worker's own hand-over to the next mention.
- A worker that ends its turn unparked leaves its next round to the runtime's post observer, which reaches only a live member. A reload re-parks it at the last post it could see, so a mention posted while its session was down never wakes it.
- Keep `planner`, `plan-reviewer`, and `code-reviewer` workers alive across rounds by messaging them on the board, where a worker that parked in `swarm_wait` wakes on the mention; `kill` workers only after their work lands or the run ends.
