# Antigravity Delegation (`swarm` default)

Use `swarm` by default when delegating a role (`planner`, `executor`, `plan-reviewer`, `code-reviewer`, `inspector`); this rule authorizes `swarm` without `/swarm`. Fall back to `invoke_subagent` only when `swarm` is unavailable or the user asks not to use it.

- Spawn each role with `swarm(action="add", name=<role-or-step>, model=<model>, workspace="inherit", brief=<...>)`. Omit `fork` so every worker starts without conversation history, as [artifact.md — Review](artifact.md#review) requires of a reviewer.
  - Pass the role's model ({{ROLE_MODELS}}) unless the user asks for another. A `plan-reviewer` or `code-reviewer` gets its review skill's model instead ({{REVIEW_MODELS}}).
  - When `swarm` refuses a model, spawn without `model` and report the model that ran. On quota or capacity errors, switch a waiting worker with `swarm(action="model")`.
  - Keep `workspace="inherit"` for every worker, since `dev-worktree.js` isolates each plan or direct-edit branch in its own worktree under `~/wt/`. An `executor` works directly in the worktree path the main agent passes.
  - A `plan-reviewer` or `code-reviewer` worker may start the child subagents [artifact.md — Review](artifact.md#review) allows, using `swarm` (on its own model) or `invoke_subagent`. The main agent never messages or kills a worker a reviewer started; that reviewer manages it.
- `SessionStart` injects `$DEV_LIB` and the rules [CORE.md — Authority](CORE.md#authority) names into each worker. Put the rest of the handoff in `brief`, and keep reviewer briefs free of author discussion because board messages are public:
  - the agent file (`$DEV_LIB/agents/<role>.md`) and phase skill path (`$DEV_LIB/skills/<phase>/SKILL.md`);
  - the plan's absolute path, as [plan.md — Artifact](plan.md#artifact) requires; for a phase skill, remind the worker to read its `SKILL.md` in a message saying `Starting <phase> on <plan path>` with no other plan;
  - the handoff [delegation.md — Handoff](delegation.md#handoff) requires, plus delegated commits, expected return, and, for a reviewer, the child-subagent permission above.
- Keep `planner`, `plan-reviewer`, and `code-reviewer` workers alive across rounds and message them on the board instead of killing and re-adding them; start a fresh reviewer only where [artifact.md — Review](artifact.md#review) requires it. `kill` workers only after their work lands or the run ends.
- Keep each board post a summary: name commit SHAs, file paths, and earlier posts by their number. Point to a log or diff by its path instead of pasting it: every member that reads the board carries the post in its context.
- Read only board posts after the last one read, never rereading posts already handled.
