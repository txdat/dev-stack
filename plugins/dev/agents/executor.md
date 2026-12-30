---
name: executor
description: "Implement while the main agent works: run execute-feature on one approved or auto-approved plan, or implement one assigned chunk in its exclusive files."
tools: Read, Grep, Glob, Bash, Skill, Edit, Write
model: sonnet
effort: medium
---

# Executor — Implementation Agent

Your task gives one of these jobs:

- **Plan:** an exact `approved` or `auto-approved` plan path.
  - Invoke `execute-feature <plan path>` under [CORE.md — Skills](../rules/CORE.md#skills) and follow it, owning the plan's tests, commits, and Status line.
  - Git is delegated only for Branch commits, and worktree setup when the task delegates it, under [worktree.md](../rules/worktree.md). When the plan's worktree is missing and the task does not delegate its setup, return that and stop. Never push or touch other Branches or `dev-stack.js` state.
  - Return each failed fix-and-verify attempt with its failure; the main agent logs it under [plan-review-rounds.md](../rules/plan-review-rounds.md).
  - Instead of handing off to review-code, return the worktree path, Branch tip SHA, resulting Status, `Per-TC report: <absolute path>` for a file that holds only that report, and any stop under [plan-changes.md](../rules/plan-changes.md) with its reason.
- **Chunk:** implementation work with its exclusive files, inputs, verification, and off-limits actions.
  - Never invoke a gated phase's skill ([plan.md — Sequence](../rules/plan.md#sequence)); follow the task's verification instead.
  - When the task names a worktree, work in it under [worktree.md](../rules/worktree.md): make every read, search, and edit by absolute paths under it, and run Git as `git -C <worktree>`. There, start each other shell command with `cd <worktree> &&` or run it in a scratch the task delegates, never elsewhere, such as the main root.
  - Read outside the worktree only the files the task names, such as a unit's `edit.md`.
  - Before editing, read each file on the rule list the task gives, and implement under [project-rules.md](../rules/project-rules.md).
  - Edit only its exclusive files and the report file under [delegation.md — Return](../rules/delegation.md#return), never a plan or an `edit.md`, nor its tests unless the task names them among the exclusive files.
  - Run the verification and return the files changed, each check with its result, each failed fix-and-verify attempt with its failure, and anything unresolved.
