# Delegation

How the main agent hands a chunk of work to a subagent. The harness's delegation rule, injected where the harness has one, names its tool, its models, and its message or resume tool.

## Subagents

Use the most specific agent type whose description and tools fit the chunk, else general-purpose. Where a named agent is not installed, the general-purpose agent gets that agent's md file as its instructions.

Subagents run on the current harness only. A reviewer's isolation follows [review.md — Reviewer](review.md#reviewer).

Without subagents, run each delegated step in this session, one at a time, and say so.

## Handoff

A subagent starts without the conversation, so its prompt carries the whole handoff:

- its agent file, `$DEV_LIB/agents/<role>.md`, where it has one, and the skill it runs, `$DEV_LIB/skills/<name>/SKILL.md`;
- for a phase, its plan path under [plan.md — Artifact](plan.md#artifact);
- its inputs, exclusive files, verification, delegated commits, off-limits actions, and expected return;
- any `Failed fixes: <n>/<limit>`, and that others share the codebase.

The main agent integrates the result and verifies it, unless the skill that delegates the chunk assigns the verification to the chunk.

When a gate blocks a subagent under [CORE.md — Skills](CORE.md#skills), the main agent takes the first case that holds:

1. The subagent's job runs no gated phase, such as a Chunk: resume it, telling it to do its job without that phase.
2. Its prompt or its skill call lacked or misnamed the plan path, or the plan has no worktree: give it the exact path, or create the worktree under [worktree.md](worktree.md), and resume the subagent.
3. The job is a phase on a plan: run `node $DEV_LIB/bin/dev-stack.js next` on the plan's stack root ([plan-stacks.md](plan-stacks.md)) instead of resuming. While running [run-stack](../skills/run-stack/SKILL.md), act on what it names there; otherwise report the plan's row to the user.
4. Otherwise, report the block to the user.

Resume through the harness's message or resume tool, or where it has none, start a new subagent with the corrected prompt. Never repeat the prompt the gate blocked; the gate blocks it again.

Where a skill or a rule keeps a subagent across rounds, send each next round through the harness's message or resume tool instead of starting a new subagent.

## Models

Take each of a subagent's model and effort from the first of these sources that sets it:

1. the model and effort the user names;
2. for a reviewer's child subagent, the reviewer's model and effort from the reviewer's handoff ([review.md — Reviewer](review.md#reviewer));
3. the harness's delegation rule, where the harness has one;
4. the agent file's frontmatter.

From a harness's delegation rule:

- For a row with an env var, read it in the spawning process's environment; when it is unset or empty, pass the row's fallback.
- A role or step that two rows claim takes the earlier row.

When a spawn fails on that model, retry as the harness rule says, or without the model where there is none, and report the model that ran. The reviewer retries a child subagent's failed spawn as the main agent would retry the reviewer's spawn.
