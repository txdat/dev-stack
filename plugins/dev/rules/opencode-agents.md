# OpenCode Delegation (`subagent`)

Use `subagent` for same-harness delegation on OpenCode: it starts a fresh child session. This rule authorizes `subagent` for each delegation the dev skills and rules call for. [artifact.md — Review](artifact.md#review)'s "no subagent available" fallback applies only when `subagent` is unavailable or the user asks not to use it.

## Models

| Roles | Env var | Fallback |
| --- | --- | --- |
| `planner` | `$PI_PLANNER_MODEL` | `opencode-go/deepseek-v4.1-flash#high` |
| `executor` | `$PI_EXECUTOR_MODEL` | `opencode-go/deepseek-v4.1-flash#high` |
| `plan-reviewer` | `$PI_PLAN_REVIEWER_MODEL` | `opencode-go/glm-5.3-flash#high` |
| `code-reviewer` | `$PI_CODE_REVIEWER_MODEL` | `opencode-go/glm-5.3-flash#high` |
| `inspector` | `$PI_INSPECTOR_MODEL` | `opencode-go/glm-5.3-flash#high` |
| Every other role or step | `$PI_DEFAULT_MODEL` | `opencode-go/hy4-flash` |

- Read the row's env var in the spawning process's environment and pass its value as `model` in the `subagent` call, unless the user names another.
- When the env var is unset or empty, pass the row's fallback as `model`.
- A role or step claimed by two rows takes the earlier row.
- Append `#high` to a `model` value with no variant when the model's entry lists that variant; an env var defines the model only, not its effort. Look the model up with the models tool, never guess its ID.
- When a spawn fails on that model, retry with the remaining models in order: the row's fallback, then `opencode-go/deepseek-v4.1-flash`; skip any model already tried and report the model that ran.

## Workers

- Spawn each role with `subagent(agent="general", description=<3-5 words>, model=<model>, prompt=<...>)`; `agent` names a subagent-mode agent.
- `general` starts no child subagents, so a `plan-reviewer` or `code-reviewer` runs the child reviews [artifact.md — Review](artifact.md#review) allows itself.
- The `prompt` carries the whole handoff. It holds the agent file (`$DEV_LIB/agents/<role>.md`), the phase skill path (`$DEV_LIB/skills/<phase>/SKILL.md`), the plan path, the handoff [delegation.md — Handoff](delegation.md#handoff) requires, delegated commits, and the expected return.
- The child gets the dev rules from the plugin's context hook, but not the conversation.
- Never poll: the call returns at once, and a `<background-result>` message arrives when the child goes idle; continue independent work meanwhile.
- Keep `planner`, `plan-reviewer`, and `code-reviewer` across rounds: call `subagent` again with the returned `sessionID` instead of spawning a new one.
