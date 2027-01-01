---
name: handoff
description: "Write or read a session handoff snapshot so a fresh session can continue without the old conversation."
model: haiku
effort: medium
---

# /handoff — Session Snapshot

Write when requested, ending a session with work remaining, or when context is nearing its limit; save before compaction rather than waiting for it. Use a snapshot rather than a running log.

Write the snapshot only to the path `node $DEV_LIB/bin/handoff-path.js` prints, `docs/handoff/<session-id>.md` in the main working tree, never a linked worktree.

The snapshot is never committed: Git must ignore `docs/handoff/` through the global excludes file or `.git/info/exclude`.

`handoff-path.js` reads `CLAUDE_CODE_SESSION_ID` or `PI_SESSION_ID`; on other platforms pass the platform's session id as the argument. When it fails, such as without a session id, outside a repository, or with `docs/handoff/` not ignored, report its error instead of inventing a path.

Create the directory if needed, overwrite only this session's snapshot, and report its path.

## Template

Every snapshot, a checkpoint included, takes this form:

```text
# Handoff: <task>
Updated: <date and time>
Kind: checkpoint|handoff
## Goal
<the request, the user's constraints, any brief verbatim, and any run brief's path>
## Current State
- Issue: #N
- Temporary directory: <absolute path>
- Skill: <name and arguments>
- Step: <skill or unit> — finished: <last step finished>; in progress|stopped: <step>
- Outcome: O-<n> — met|unmet|user-check|accepted — <evidence>
- Worktree: <unit> — <absolute path>, <branch> at <SHA>
- Check: <unit> — <command> — pass|fail|unrun
- Proof: <unit> — <commit> — <test command, test names, stub paths, in-source test paths, or the config check>
- Review: <unit> — <review> — round <k>/<limit>; open findings: <report path, or each finding>
- Failed fixes: <unit> — <n>/<limit> — <failure>
- Subagent: <name or ID> — <unit> — <job> — running|kept
- Report: <absolute path> — <what it holds, and the step that reads it>
## Current Plan
| Unit | Route | File | State |
|---|---|---|---|
| <unit> | <plan-backed or direct edit> | <path> | <not written, not started, in progress, delivered: <PR URLs>, or stopped: <reason>> |
## Decisions
- <question> — Choice: <chosen, by whom> | Why: <reason>
## Blockers
- <blocker, with its options and recommendation>
## Remaining Work
1. <next action>
```

- Keep every heading, in this order, and write `none` under an empty one.
- Repeat a `Current State` line for each value it has, and omit one that has none. Write the task's name for `<unit>` when the task has no units.
- Replace the `Current Plan` table with a list of steps when the task has no units.
- Add under the heading it belongs to anything else that a skill's stop or checkpoint lists, such as an autopilot item with its `Triage` section and Proposal.
- For a direct-edit unit in progress or stopped, record under `Current State` what [direct-edit.md — Stop](../run-stack/direct-edit.md#stop) lists.
- Under `Decisions`, record only what no plan or `edit.md` holds.
- Mark assumptions and omit secrets.

## Resume

On resume, read the snapshot path or session id the user supplies; when the user supplies neither, ask for one. A new session has a different id, so never derive the path from the current session or guess from modification time. Reconcile it with the user's latest instructions. The session that finishes or abandons the work deletes the matching snapshot and its sibling report directory, `docs/handoff/<session-id>/`.

Before continuing, check its state against current files, Git, `gh`, `dev-stack.js next <root>` for each stack, and [direct-edit.md — Rerun](../run-stack/direct-edit.md#rerun) for each `edit.md`:

- A snapshot is evidence, not authority over newer facts. Where one of these is ahead of it, take the newer state.
- For a unit whose snapshot records an unfinished [send-back](../run-stack/direct-edit.md#send-back-to-design-feature), check the moved files instead of Rerun, and continue at the send-back's next step.
- Report any other mismatch, and start nothing.

The resumed session's first snapshot carries over everything in the old one that still holds, including each count and decision.

## Checkpoint

A checkpoint is a snapshot the main agent writes while it goes on working, at the points [autopilot](../autopilot/SKILL.md#2-design), [autopilot-design](../autopilot-design/SKILL.md#2-review-and-approve), [run-stack](../run-stack/SKILL.md#checkpoints), and [direct-edit.md](../run-stack/direct-edit.md) name. It fills the whole [Template](#template), with what those files list.

Give the path of a plan or an `edit.md` instead of repeating what it or its stack log holds. Each checkpoint keeps what earlier ones recorded and still holds.

When `handoff-path.js` fails, report its error once and go on without checkpoints.

## After compaction

The main agent restores its state in this order:

1. Read the snapshot at the path `handoff-path.js` prints, when that file exists. The session is the same, so the user supplies no path. Without that file, take the running skills and their arguments from the compacted context.
2. Read each running skill's file again, with the files its current step links.
3. For each stack in progress, run `node $DEV_LIB/bin/dev-stack.js next <root>`.
4. Before starting a subagent, find out whether one is already on that job, from the harness's agent listing or the compacted context:
   - Wait for a running one, and collect the result of a finished one.
   - When neither source settles it, ask the user before starting one that writes any file outside a scratch, a report file, and `/tmp`. Start any other job afresh.
