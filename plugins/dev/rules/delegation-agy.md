# Antigravity Delegation (`swarm` default)

Use `swarm` by default when delegating a role (`planner`, `executor`, `plan-reviewer`, `code-reviewer`, `inspector`); this rule authorizes `swarm` without `/swarm`. Fall back to `invoke_subagent` only when `swarm` is unavailable or the user asks not to use it.

- Spawn each role with `swarm(action="add", name=<role-or-step>, model=<model>, workspace="inherit", brief=<...>)`. Omit `fork` so every worker starts without conversation history, as [artifact.md — Review](artifact.md#review) requires of a reviewer.
  - Pass the role's model ({{ROLE_MODELS}}) under [delegation.md — Models](delegation.md#models). A `plan-reviewer` or `code-reviewer` gets its review skill's model instead ({{REVIEW_MODELS}}).
  - When `swarm` refuses a model, spawn without `model`. On quota or capacity errors, switch a waiting worker with `swarm(action="model")`.
  - Keep `workspace="inherit"` for every worker, since `dev-worktree.js` isolates each plan or direct-edit branch in its own worktree under `~/wt/`. An `executor` works directly in the worktree path the main agent passes.
  - A `plan-reviewer` or `code-reviewer` worker may start the child subagents [artifact.md — Review](artifact.md#review) allows with `swarm` (on its own model) or `invoke_subagent`.
- `SessionStart` injects `$DEV_LIB` and the rules [CORE.md — Authority](CORE.md#authority) names into each worker. The `brief` carries the [delegation.md — Handoff](delegation.md#handoff). Keep reviewer briefs free of author discussion, because board messages are public.
- The message or resume tool is a board message that mentions the worker. `kill` workers only after their work lands or the run ends.
- Keep each board post a summary: name commit SHAs, file paths, and earlier posts by their number. Point to a log or diff by its path instead of pasting it: every member that reads the board carries the post in its context.
- Read only board posts after the last one read, never rereading posts already handled.
