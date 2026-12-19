# OpenCode Delegation (`subagent`)

Use `subagent` for same-harness delegation on OpenCode: it starts a fresh child session. This rule authorizes `subagent` for each delegation the dev skills and rules call for. The no-subagent fallback in [delegation.md — Subagents](delegation.md#subagents) applies only when `subagent` is unavailable or the user asks not to use it.

## Models

| Roles | Env var |
| --- | --- |
| `planner` | `$PI_PLANNER_MODEL` |
| `executor` | `$PI_EXECUTOR_MODEL` |
| `plan-reviewer` | `$PI_PLAN_REVIEWER_MODEL` |
| `code-reviewer` | `$PI_CODE_REVIEWER_MODEL` |
| `inspector` | `$PI_INSPECTOR_MODEL` |
| Every other role or step | `$PI_DEFAULT_MODEL` |

- Pass each row's model as `model` in the `subagent` call under [delegation.md — Models](delegation.md#models).
- A row whose env var is unset or empty takes `$PI_DEFAULT_MODEL`; when that is also unset or empty, it takes `deepseek/deepseek-flash#high`.
- When a spawn fails on that model, retry with the remaining models in order: `$PI_DEFAULT_MODEL`, then `deepseek/deepseek-flash#high`; skip any model whose env var is unset or empty, or that was already tried. When all fail, retry once without `model` under [delegation.md — Models](delegation.md#models), else stop and report.
- Replace a `:<level>` suffix on a `model` value, Pi's form, with `#<level>` as its variant; `<level>` is `off`, `minimal`, `low`, `medium`, `high`, or `xhigh`.
- A `model` value that ends in `#<variant>`, such as one from an env var, keeps that variant. Append to any other `model` value the variant the user names, else `#high` when the model's entry lists it. Look the model up with the models tool, never guess its ID.

## Workers

- Spawn each role with `subagent(agent="general", description=<3-5 words>, model=<model>, prompt=<...>)`; `agent` names a subagent-mode agent.
- `general` starts no child subagents, so a `plan-reviewer` or `code-reviewer` runs the child reviews [review.md — Reviewer](review.md#reviewer) allows itself.
- The `prompt` carries the [delegation.md — Handoff](delegation.md#handoff). The child gets the dev rules from the plugin's context hook, but not the conversation.
- The call returns at once, and a `<background-result>` message arrives when the child goes idle.
- The message or resume tool is `subagent` called again with the returned `sessionID`.
