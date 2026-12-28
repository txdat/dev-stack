# DeepSeek Harness Delegation (`subagent`)

Use `subagent` for same-harness delegation on DSH: it starts a fresh child session. This rule authorizes `subagent` for each delegation the dev skills and rules call for. The no-subagent fallback in [delegation.md — Subagents](delegation.md#subagents) applies only when `subagent` is unavailable or the user asks not to use it.

## Reviewers

- Start a `plan-reviewer` or `code-reviewer` with `subagent`, never `subagent_fork`: the fork seeds the child with this conversation's completed turns, and [review.md — Reviewer](review.md#reviewer) requires a reviewer that has not seen it.
- At the Host's default maximum depth of `1`, a child cannot start subagents, so the reviewer performs any review it would delegate itself. Where the user raised that depth, the reviewer may start child subagents for those reviews under [review.md — Reviewer](review.md#reviewer).

## Models

| Roles | Env var |
| --- | --- |
| `planner` | `$PI_PLANNER_MODEL` |
| `executor` | `$PI_EXECUTOR_MODEL` |
| `plan-reviewer` | `$PI_PLAN_REVIEWER_MODEL` |
| `code-reviewer` | `$PI_CODE_REVIEWER_MODEL` |
| `inspector` | `$PI_INSPECTOR_MODEL` |
| Every other role or step | `$PI_DEFAULT_MODEL` |

- The `model` and `effort` in an agent file or a skill's frontmatter are Claude tiers, not DSH routes: omit them from the call.
- Pass each row's route as `provider`, `model`, and `reasoning_effort` in the `subagent` call under [delegation.md — Models](delegation.md#models).
- Split a model value at its first `/` into `provider` and `model`; a value without `/` is unavailable. A suffix `#<level>` or `:<level>` sets `reasoning_effort`; otherwise use the level the user names, else `high` when the model lists it.
- Use a route only when `list_subagent_models` lists its provider and model, and its effort when one is set. A route or effort it does not list is unavailable and falls back.
- A row whose env var is unset, empty, or unavailable takes `$PI_DEFAULT_MODEL`; when that is also unset, empty, or unavailable, omit the route fields so the child inherits the session route.
- When a spawn fails on a named route, retry with the remaining routes in order: `$PI_DEFAULT_MODEL`, then no route fields. Skip a route that is unset, empty, or already tried; when all fail, stop and report.

## Workers

- Spawn each role with `subagent(name=<role>-<n>, description=<3-5 words>, prompt=<...>)`; the name is unique among this agent's children, and the child starts in this agent's working directory.
- The `prompt` carries the [delegation.md — Handoff](delegation.md#handoff) and names the worktree path when the role works in one. The child gets the dev rules from this plugin's system-prompt section, and no conversation.
- Start independent delegations together in one assistant message and continue useful work while they run, within the limit `list_agents` reports.
- The call returns at once; a completion notice arrives when the child settles.
- When only waiting remains, the main agent ends the turn, never calling `wait_agent`. A reviewer waiting on its own children calls `wait_agent`, since [review.md — Reviewer](review.md#reviewer) has it return only after they do.
- The message or resume tool is `send_message` to the child's name; `list_agents` lists the tree and its capacity.
