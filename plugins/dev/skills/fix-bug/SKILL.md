---
name: fix-bug
description: "Diagnose a bug from evidence, propose fix options, and hand a requested fix to design-feature."
model: opus
effort: medium
---

# /fix-bug — Diagnose, Propose, Hand Off

Diagnose a bug from runtime evidence, propose a fix, and hand a requested fix to design-feature. Diagnosis makes no lasting change: it writes only in its scratch, its report file under [delegation.md — Return](../../rules/delegation.md#return), and under `/tmp`.

Establish expected behavior, actual behavior, and any tracking issue. A fix the report proposes is a hypothesis under [design-principles.md — Understand](../../rules/design-principles.md#understand). For a comparison base without a plan, use `node $DEV_LIB/bin/dev-utils.js diagnostic-base`.

When the task carries a grill-me brief, take it under [grill-me — Using the brief](../grill-me/SKILL.md#4-using-the-brief). Its Definitions and Outcomes state the expected behavior, and its Constraints and non-goals bound the fix options. The brief never replaces reproduction or diagnosis. Before the fix relies on a deferred question, handle it under grill-me — Using the brief. When that section asks the user, ask with [Hand off](#hand-off)'s question when Hand off asks one. Without a fix request, name it in Hand off's decision needed.

## Reproduce

Reproduce the bug where it was reported — test, CLI, API, or UI — before ranking causes. If it does not reproduce, build the trigger, narrow the conditions, or add logging. After three consecutive attempts that add no new evidence, stop reproducing and say so: later claims are unconfirmed.

When the reported surface is out of reach, reproduce on an equivalent surface reachable now, such as an existing build or test harness. When none exists, ask the user for access to the reported surface. An unreachable device or proxy never blocks reproduction while an equivalent surface exists.

When the bug was seen in a client, ask the user for the reporter's client evidence: a network capture, HAR file, or screenshot.

Write the reproduction test and any logging in `node $DEV_LIB/bin/dev-worktree.js scratch bug-<slug> <ref> [<patch>]`:

- For a bug in uncommitted tracked changes, `<ref>` is `HEAD`. Run `scratch` from the worktree holding the changes (the main root or a plan's worktree), with `git diff --binary HEAD` saved in the task's temporary directory as the patch.
- Otherwise, `<ref>` is the reported commit or the diagnostic base.

Run `isolate-dep` before changing a dependency.

Run a command that would write to a shared environment or data only when the user allows, naming the access it needs.

When diagnosis ends, keep the test as `scratch-diff <scratch> -- <test path>`, saved in the task's temporary directory, then run `scratch-remove <scratch>`. A session that ends with a handoff before diagnosis ends saves `scratch-diff <scratch>` there first, then removes the scratch under [worktree.md](../../rules/worktree.md).

## Diagnose

Rank plausible causes and test the strongest with focused runtime evidence. If causality stays uncertain, run the next check that tells the causes apart under [CORE.md — Work](../../rules/CORE.md#work). Propose no root-cause fix until the mechanism is supported; ongoing impact may justify a labeled containment step such as a rollback or flag-off.

Rule out a cause only by citing the command, test, or log whose result contradicts it; report an exclusion without one as `unverified`. Never rank causes or fix options on an `unverified` exclusion.

## Proposal

- **Causes:** each ranked cause with its verdict and the command, test, or log behind it, or `unverified` for an exclusion without one.
- **Fix options:** up to three that remove the root cause and leave no way back in, or none when nothing does. Labeled mitigations follow them. Each names where it changes and why it ranks there; the first is the recommendation.
  - Rank the fix options narrowest first under [design-principles.md — Keep it simple](../../rules/design-principles.md#keep-it-simple), then by blast radius, rollout risk, and effort; a wider option ranks first only when that section's rule keeps it.
  - An option that carries a cost, such as unbounded or repeated work on a production path, ranks below one without it.
- **Regression test:** the reproduction as a test, with its level, its `scratch-diff` patch, and its failing output; below the reported surface it must still exercise the failure.
- **Sibling defects:** other paths with the same faulty pattern. A sibling whose fix changes its own path's code is its own change, whose unit [scope.md — Units](../../rules/scope.md#units) decides:
  - When the request does not cover it, it is a follow-up.
  - When the request covers it, pass it to design-feature as its own change.
  - A root-cause fix in shared code that the sibling path also calls already covers the sibling, which stays with the bug's change.
- **Remediation:** data, state, or user impact the fix will not repair, such as a backfill or cache purge. Live operations go in a separate [design-infra.md](../design-infra/SKILL.md) runbook.
- **Edit points:** for the first option, each file and symbol it changes, or, for a file or symbol it creates, its path confirmed absent. State whether the option is contained under [scope.md — Route](../../rules/scope.md#route), with the reason.

With ongoing impact, containment comes first; remediation follows whatever stops new damage.

## Hand off

Without a fix request, end with the proposal and the decision needed.

A requested fix starts [design-feature](../design-feature/SKILL.md) with `Type: fix`, the Proposal, its regression patch, and the option the user confirms; design-feature routes it. Ask first when the user named no option.

When the user asks for the fix without design-feature, make it here as a direct edit under [CORE.md — Work](../../rules/CORE.md#work). That fix applies the regression test from its patch, shows it failing then passing, and reruns the original reproduction on the same surface; one it cannot reach is reported as unrun.
