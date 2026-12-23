# Codex Delegation (`spawn_agent`)

Delegate each role (`planner`, `executor`, `plan-reviewer`, `code-reviewer`, `inspector`) to a subagent started with `spawn_agent`, which gets the agent file as its instructions. The no-subagent fallback in [delegation.md — Subagents](delegation.md#subagents) applies only when `spawn_agent` is unavailable or the user asks not to use it.

- Spawn each role with `spawn_agent(task_name=<role-or-step>, agent_type="dev-<role>", fork_turns="none", model=<model>, reasoning_effort=<effort>, message=<...>)`:
  - Pass `agent_type` only when `spawn_agent` offers `dev-<role>`, a role the user links into Codex's agents directory from the build's `codex/agents/`; without it, the agent file's path in `message` carries the role.
  - Pass the role's model and effort ({{ROLE_SETTINGS}}) under [delegation.md — Models](delegation.md#models).
  - When `spawn_agent` refuses the model or the agent type, such as on an account without that model, spawn again without `model` and `agent_type`.
  - `fork_turns: "none"` starts the subagent without the conversation, as [review.md — Reviewer](review.md#reviewer) requires of a reviewer. The plugin injects `$DEV_LIB` and the rules [CORE.md — Authority](CORE.md#authority) names into it at its start.
- The `message` carries the [delegation.md — Handoff](delegation.md#handoff).
- A `plan-reviewer` or `code-reviewer` may start the child subagents [review.md — Reviewer](review.md#reviewer) allows with `spawn_agent`.
- The message or resume tool is `followup_task`.
