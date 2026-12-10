# OpenCode Delegation (`subagent`)

Use `subagent` for same-harness delegation on OpenCode: it starts a fresh child session. This rule authorizes `subagent` for each delegation the dev skills and rules call for. [artifact.md — Review](artifact.md#review)'s "no subagent available" fallback applies only when `subagent` is unavailable or the user asks not to use it.

## Models

| Roles | Model |
| --- | --- |
| `planner`, `executor`, and any other role or step that edits code or commits | `opencode-go/deepseek-v4.1-flash#high` |
| `plan-reviewer`, `code-reviewer`, `inspector`, and any other role or step that reviews | `opencode-go/glm-5.3-flash#high` |
| Every other role or step | `opencode-go/hy4-flash` |

- Pass the row's model as `model` in the `subagent` call, unless the user names another.
- A role or step claimed by two rows takes the earlier row.
- Append a `#<variant>` only when the model's entry lists that variant; look the model up with the models tool, never guess its ID.
- When a spawn fails on that model, retry with `opencode-go/deepseek-v4.1-flash`, then report the model that ran.

## Workers

- Spawn each role with `subagent(agent="general", description=<3-5 words>, model=<model>, prompt=<...>)`; `agent` names a subagent-mode agent.
- `general` starts no child subagents, so a `plan-reviewer` or `code-reviewer` runs the child reviews [artifact.md — Review](artifact.md#review) allows itself.
- The `prompt` carries the whole handoff. It holds the agent file (`$DEV_LIB/agents/<role>.md`), the phase skill path (`$DEV_LIB/skills/<phase>/SKILL.md`), the plan path, inputs, exclusive files, delegated commits, off-limits actions, and the expected return.
- The child gets the dev rules from the plugin's context hook, but not the conversation.
- Never poll: the call returns at once, and a `<background-result>` message arrives when the child goes idle; continue independent work meanwhile.
- Keep `planner`, `plan-reviewer`, and `code-reviewer` across rounds: call `subagent` again with the returned `sessionID` instead of spawning a new one.
