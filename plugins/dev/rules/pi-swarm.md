# Pi Delegation (`swarm`)

Use `swarm` for same-harness delegation on Pi: it is this harness's subagent mechanism, so [artifact.md — Review](artifact.md#review)'s "no subagent available" fallback never applies while pi-swarm is loaded. Cross-harness work still goes through `dev-mcp`.

- Spawn each delegated role with `swarm(action="add", name=<role-or-step>, workspace="inherit", brief=<...>)`. The `add` starts the swarm and turns the board tools on.
- Omit `model` so a worker runs on your model; pass the entry the user names, from `swarm(action="models")`, when the user asks for another.
- Use `workspace: "inherit"` for all workers, since `dev-worktree.js` isolates each plan or direct-edit branch in its own worktree under `~/wt/`. An `executor` works in the worktree path the main agent passes.
- A `plan-reviewer` or `code-reviewer` worker may start the child subagents [artifact.md — Review](artifact.md#review) allows with `swarm`, at most one level. The main agent never messages or kills a worker a reviewer started.
- Because a worker starts fresh without conversation history, the `brief` carries the whole handoff:
  - the agent file (`$DEV_LIB/agents/<role>.md`), the phase skill path (`$DEV_LIB/skills/<phase>/SKILL.md`), and [CODING.md](CODING.md);
  - the plan path, as `docs/plans/<issue>_<slug>/pr<N>.spec.md`: the gate reads the plan the latest message names, and the `brief` is that message;
  - inputs, exclusive files, delegated commits, off-limits actions, and expected return;
  - that the worker calls no `dev-mcp` tools, which the host also loads into its session.
- Coordinate on the board, which is where a worker's result arrives: `post_message` to the coordinator, `read_board` to collect results, `swarm_wait` to park instead of ending a turn. Post `[done]` when the run ends.
- Keep `planner`, `plan-reviewer`, and `code-reviewer` workers alive across rounds by messaging them on the board; `kill` workers only after their work lands or the run ends.
