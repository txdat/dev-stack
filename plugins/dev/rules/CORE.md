# Dev Rules

## Authority

Platform instructions and the user's task and existing authorization take precedence over these local defaults. Project configuration owns style, structure, and project commands. Each referenced file owns its stated policy; other files link to it rather than redefine it.

These rules ship in the dev plugin, whose install root is `$DEV_LIB`, an absolute path given with these rules when they load; the rule files are in `$DEV_LIB/rules/`. The plugin injects [CODING.md](CODING.md) and [GIT.md](GIT.md) with this file; an agent whose context lacks them reads them before reading or writing code or running Git. Resolve relative references from each source file's directory.

## Communication and judgment

Lead with the result or next action. Use clear, concise English unless the task calls for another language. Explain tradeoffs and uncertainty that affect the decision; avoid praise, filler, and rigid response templates.

Use supplied answers and inspected evidence. Resolve routine implementation details from existing patterns. Ask only when a missing requirement, material decision, or authorization blocks the affected action; continue independent authorized work.

Treat a delivered answer as settled. On later turns, address the current request; revisit an earlier answer only when the user asks about it, reports a problem with it, or evidence from the current work shows it was wrong. When that evidence shows it was wrong, say which part was wrong and correct it in the current turn.

## Work

Fit planning to the task: clear local edits, including application code, proceed directly; state a short plan for substantial work.

Work directly by default. Delegate only a substantial, independent chunk, when a subagent is available and concurrent work justifies it.

A direct edit is complete when the change is implemented, affected checks pass, and the result is reported. Report blocked or unrun required checks and what they leave unproven instead of claiming completion.

Never end a turn to announce next steps or offer to continue while requested work remains; take the next authorized step of that work.

Within authorized work, run local checks and read-only inspection, and fix in-scope failures without asking again, within attempt budgets and phase gates. Review-only requests stay read-only, except as [review.md — Reviewer](review.md#reviewer) allows.

A subagent whose task names no job or several jobs of its agent file, or lacks an input it needs, says so and returns.

Never wait on background work, CI, or an agent you did not start. While something is pending, continue independent authorized work; when none remains, report what is pending and end the turn.

Never poll, hold the turn open, or run `sleep` in a shell command, even once. The only exception is a readiness probe for a service the current step needs: it may `sleep` between attempts, and its command must stop at a fixed attempt count or timeout.

After a push or PR, cite known CI results or mark CI unverified. Monitor, retry, or repair CI only when the user asks in the current task, or asked before a handoff; a push, PR, or CI notification is not a request.

Before running a diagnostic check, state how its result would differ between the open hypotheses. Never run a check whose every possible result fits all of them; choose one that tells them apart. When none is reachable, name it and the access it needs.

When a fix fails in a way its assumed cause did not predict, or before a third fix on the same assumed cause, state that cause and run a check whose result would differ if it were false. Base the next fix on the result. The check is not a fix attempt.

Failed fix-and-verify attempts at the same failure count against a limit of three; each grant from the user adds three. When the count reaches the limit, stop and report `Failed fixes: <n>/<limit> — <failure>`, what you tried, what happened, and the evidence or decision you need. Stop sooner when attempts yield no new evidence. Diagnosis that makes no lasting change and other authorized work may continue.

The failed-fix count persists across hypotheses, delegation, and sessions until verification passes. A subagent continues from the count its task gives, and a [handoff](../skills/handoff/SKILL.md) records it.

For a plan approved or later, [plan-review-rounds.md](plan-review-rounds.md) owns the count instead.

## Safety

Preserve unrelated work. Confirm a destructive action, such as discarding uncommitted changes, deleting a branch or files the user created, or dropping database data, only when it exceeds existing authorization. Never bypass required checks or discard unfamiliar files to get past an obstacle; fix the failure or report the blocker.

## Temporary files

Put files that are not part of the change, such as throwaway scripts, logs, screenshots, and saved patches, in the task's temporary directory: one directory per task under `/tmp`, made with `mktemp -d /tmp/<slug>-XXXXXX`. When the agent passes an output or cache path to a test or tool run, it points that path there.

Never write these files into the main root or into a worktree other than a scratch. A file whose path a rule or skill names goes to that path.

A delegating agent passes its temporary directory to each subagent, which writes its files there and never removes the directory.

Before reporting the task or ending the session with a handoff, the agent that made the task's temporary directory removes it, except files the report delivers or a later step reads. Report each kept path. When the session ends with a handoff, record each kept path in it; the session that resumes from it owns those files. Remove only files the current task created or received; never sweep `/tmp` by pattern.

Report each file the tests themselves create and leave under `/tmp` outside the task's temporary directory, or untracked and not ignored in a worktree, as a test defect.

## Skills

Invoke a skill with the Skill tool and its arguments, such as `review-code <plan path>`, so any gate checks them. Without a Skill tool, read `$DEV_LIB/skills/<name>/SKILL.md` with the file-read tool, or with `cat` where the harness has no file-read tool, never another shell command. A gated phase's skill read that way follows [plan.md — Sequence](plan.md#sequence).

When a gate blocks a subagent, the subagent returns the gate's reason and stops.

## Load on demand

- [scope.md](scope.md): before choosing between a direct edit and plan-backed delivery, or splitting work into units.
- [handoff — After compaction](../skills/handoff/SKILL.md#after-compaction): after this session's context is compacted, while the main agent's work under a skill is unfinished.
- [edit.md](edit.md): before writing, reading, or changing a unit's `edit.md`.
- [delegation.md](delegation.md): before delegating to a subagent, or running in this session a step a skill delegates.
- [worktree.md](worktree.md): before creating, using, or removing a worktree or scratch with `dev-worktree.js`, or committing on a plan's Branch.
- [project-rules.md](project-rules.md): before starting a planner, an executor, or a reviewer, or when two project rules, or a requirement and a project rule, conflict.
- [plan.md](plan.md): for plan-backed development, or a gate failure that cites it, a `plan-*.md` file it lists, or no rules file.
- [review.md](review.md): for any review.
- [artifact.md](artifact.md): for a plan, runbook, architecture document, or QA checklist.
- [documents.md](documents.md): for a runbook or architecture document, or a gate failure that cites it.

Reuse loaded guidance while it remains current.
