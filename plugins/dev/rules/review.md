# Review

How every review skill runs: the reviewer, its rounds, and its findings.

## Reviewer

When this session wrote the artifact, run the review in a subagent that has not seen the conversation, on the model and effort [delegation.md — Models](delegation.md#models) sets for a reviewer. Where installed, that is the [code-reviewer](../agents/code-reviewer.md) agent for review-code and review-change and the [plan-reviewer](../agents/plan-reviewer.md) agent for the other review skills. If no subagent is available, the fallback in [delegation.md — Subagents](delegation.md#subagents) applies.

Give the reviewer only:

- its agent file, under [delegation.md — Handoff](delegation.md#handoff);
- the review skill and the files that skill links directly;
- the artifact path, the user's request, and the worktree and refs it needs;
- the path of any [run brief](run-brief.md) the plan or `edit.md` cites, and the unit's directory name in its Units;
- each answer or choice of the user's that permits breaking a project rule ([project-rules.md — Conflicts with the work](project-rules.md#conflicts-with-the-work));
- for a plan, a change, or code, the rule list, with each `ref` left out ([project-rules.md — Rule list](project-rules.md#rule-list)), and each conflict between two rules the design recorded;
- the model and effort it runs on, which its child subagents take under [delegation.md — Models](delegation.md#models);
- for review-code, execute-feature's per-TC report, by its file's path where an executor wrote it, and, outside a review-only request, its round's scratch path ([plan-review-scratch.md](plan-review-scratch.md));
- for a re-review, the prior findings and the diff of the repair.

A stacked plan's reviewer also reads the plans below it.

The reviewer may read, run tests, and inspect Git. It edits files only in its review-code round's scratch, its report file under [delegation.md — Return](delegation.md#return), and under `/tmp`, never inside a linked dependency, and never commits, touches refs, the stash, or status, or installs dependencies. Its one other write is the stack-log line a `dev-check.js red` run records ([review-code.md — Behavior](../skills/review-code/SKILL.md#behavior)).

The main agent repairs each blocking finding, itself or through the subagent a skill assigns the repair to. A review-only request gets no review-code scratch, returns findings, and changes nothing except the `red` record.

The reviewer may start one level of child subagents, at most three levels in total from the main agent. When it does:

- It tells each child subagent it never starts further subagents.
- It manages its child subagents; the main agent never messages or stops one.
- It returns only after each child subagent it started has returned, instead of reporting them as pending under [CORE.md — Work](CORE.md#work).

## Rounds

The main agent keeps one reviewer for each of these and sends each next plan or round to it under [delegation.md — Handoff](delegation.md#handoff):

- a stack's review-feature rounds, its plans in dependency order;
- one plan's review-code rounds;
- one review-change target's rounds;
- one change's project-instruction review rounds ([code-reviewer](../agents/code-reviewer.md)).

The main agent starts a fresh reviewer, given the same inputs, where the harness has no message or resume tool, the reviewer can no longer continue, or another review is still running in it. A reviewer whose context was compacted stays.

Round 1 covers the whole artifact, and so does a round whose prior findings are lost. Any other re-review is a delta review; it checks these and nothing else:

- the prior findings, the changed text, what cites or depends on it, and the PC Checks of changed PCs;
- in review-code, also the repair diff with the TC and affected tests at the new tip.

For a plan, [plan-review-rounds.md](plan-review-rounds.md) owns the round count and its limit.

For an architecture document, a runbook, a review-change target, or a project-instruction review, the main agent counts 3 rounds: round 1 and two re-reviews. A NEEDS CHANGES verdict, or a project-instruction review's blocking findings, at the limit goes to the user to grant three more rounds. If the user declines, stop and report the open findings.

## Findings

Preferences and style never block, with two exceptions:

- In review-change, review-code, and a project-instruction review, a broken rule quoted from a file on the rule list ([project-rules.md](project-rules.md#rule-list)) blocks.
- In those and in review-feature, a Rule conflict under [project-rules.md — Conflicts with the work](project-rules.md#conflicts-with-the-work) blocks.

## Code review

review-code and review-change share these rules.

Label each finding `ran`, `traced` (failure walked through cited code), `located` (cited `file:line`), or `asserted`; an `asserted` finding names the run that would settle it and never blocks. A step, DD, or TC departure visible in the plan or diff is `located`.

Project rules pass, on the [rule list](project-rules.md#rule-list) for the changed files:

1. Read each listed file whole.
2. Take its rules one by one, and compare each with every added or edited line it applies to.
3. Report each rule the change breaks, quoting the rule and naming the file it comes from, unless the user's words permit the break ([project-rules.md](project-rules.md#conflicts-with-the-work)).

The review's report lists each rule file read, each `ref` left out with the reason, and each conflict between two rules it met with the winner.
