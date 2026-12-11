# DeepSeek Harness Delegation (`subagent`)

Use `subagent` for same-harness delegation on DSH: it starts a fresh child session. This rule authorizes `subagent` for each delegation the dev skills and rules call for. [artifact.md — Review](artifact.md#review)'s "no subagent available" fallback applies only when `subagent` is unavailable or the user asks not to use it.

## Reviewers

- Start a `plan-reviewer` or `code-reviewer` with `subagent`, never `subagent_fork`: the fork seeds the child with this conversation's completed turns, and [artifact.md — Review](artifact.md#review) requires a reviewer that has not seen it.
- At the Host's default maximum depth of `1`, a child cannot start subagents, so the reviewer performs any review it would delegate itself. Where the user raised that depth, the reviewer may start child subagents for those reviews under [artifact.md — Review](artifact.md#review).

## Models

- The `model` and `effort` in an agent file or a skill's frontmatter are Claude tiers, not DSH routes: omit them from the call.
- By default, the child inherits this session's provider, model, and reasoning effort. Pass `provider`, `model`, and `reasoning_effort` only when `list_subagent_models` lists the route and the user names it; otherwise omit them.
- When a call fails on a named route, retry without it and report the model that ran.

## Workers

- Spawn each role with `subagent(name=<role>-<n>, description=<3-5 words>, cwd=<worktree or repository>, prompt=<...>)`; the name is unique among this agent's children, and the prompt is the whole handoff.
- The child gets the dev rules from this plugin's system-prompt section, and no conversation. The handoff holds the agent file (`$DEV_LIB/agents/<role>.md`), the phase skill path (`$DEV_LIB/skills/<phase>/SKILL.md`), the plan path, the handoff [delegation.md — Handoff](delegation.md#handoff) requires, delegated commits, and the expected return.
- Never poll: the call returns at once, and a completion notice arrives when the child goes idle; continue independent work meanwhile.
- Keep `planner`, `plan-reviewer`, and `code-reviewer` across rounds: send each next round with `send_message` to the child's name instead of spawning a new one.
