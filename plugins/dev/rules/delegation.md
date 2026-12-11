# Delegation

How the main agent hands a chunk of work to a subagent. The harness's own delegation rule, injected where the harness has one, names its tool and models.

## Subagents

Use the most specific agent type whose description and tools fit the chunk, else general-purpose.

Subagents run on the current harness only. A reviewer's isolation follows [artifact.md — Review](artifact.md#review).

## Handoff

Tell the subagent to read its agent file, where it has one, and the owning skill. Give it exclusive files, inputs, verification, and off-limits actions, and remind it that others share the codebase.

The main agent integrates the result and verifies it, unless the skill that delegates the chunk assigns the verification to the chunk.
