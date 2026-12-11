# Artifacts and Review

What plans ([plan.md](plan.md)), runbooks, and architecture documents ([documents.md](documents.md)) share: naming, prose language, pseudo code in plans and architecture documents, and how every review skill runs.

## Naming and language

A plan's stack directory, a runbook's directory, and an architecture document's file stem are named `<issue>_<slug>`: `<issue>` is the issue number or `0`, and `<slug>` lowercase words joined by hyphens.

Write plan, document, PR, and review prose in the linked issue's primary language, or English without one. Keep headings, field names, statuses, IDs, code, and paths as the artifact's owner writes them.

## Pseudo code

Pseudo code is control flow in non-executable notation. Exact data shapes, schemas, signatures, and commands are not pseudo code.

Pseudo code may illustrate only a `CT-n` whose delivery or failure semantics depend on ordering, atomicity, or concurrency, or a `DD-n` that chooses an algorithm.

Comment each operation whose reason is not obvious with the invariant or failure mode it guards. A missing comment never blocks.

The CT's or DD's prose must state every obligation its pseudo code shows; the pseudo code adds none. Pseudo code is planned implementation, which a TC's expected result never derives from ([plan-spec.md — Write the spec](plan-spec.md#write-the-spec)).

In a plan, put pseudo code in a fenced code block after its DD's fields. An architecture document follows [design-system.md — Format](../skills/design-system/SKILL.md#format). A plan that implements a `CT-n` names its document by path in the `Source:` of each AC that the `CT-n` sources, never copies its pseudo code.

## Review

These rules apply to every review skill. When this session wrote the artifact, run the review in a subagent that has not seen the conversation, on the model and effort [delegation.md — Models](delegation.md#models) sets for a reviewer. Where installed, that is the [code-reviewer](../agents/code-reviewer.md) agent for review-code and review-change and the [plan-reviewer](../agents/plan-reviewer.md) agent for the other review skills. If no subagent is available, the fallback in [delegation.md — Subagents](delegation.md#subagents) applies.

Give the reviewer only:

- the review skill and the files that skill links directly;
- the artifact path, the user's request, and the worktree and refs it needs;
- for review-code, execute-feature's per-TC report and, outside a review-only request, its round's scratch path ([plan-review-scratch.md](plan-review-scratch.md));
- for a re-review, the prior findings and the diff of the repair.

A stacked plan's reviewer also reads the plans below it.

The main agent keeps one reviewer for each of these and sends each next plan or round to it under [delegation.md — Handoff](delegation.md#handoff):

- a stack's review-feature rounds, its plans in dependency order;
- one plan's review-code rounds;
- one review-change target's rounds.

The main agent starts a fresh reviewer, given the same inputs, where the harness has no message or resume tool, the reviewer's context is full, or another review is still running in it.

Preferences and style never block, except that in review-change and review-code a rule quoted from an applicable instruction file blocks ([review-change.md — Blocking](../skills/review-change/SKILL.md#blocking)).

The reviewer may read, run tests, and inspect Git. It edits files only in its review-code round's scratch and under `/tmp`, never inside a linked dependency, and never commits, touches refs, the stash, or status, or installs dependencies. Its one other write is the stack-log line a `dev-check.js red` run records ([review-code.md — Behavior](../skills/review-code/SKILL.md#behavior)).

The main agent repairs. A review-only request gets no scratch, returns findings, and changes nothing except the `red` record.

The reviewer may start one level of child subagents, at most three levels in total from the main agent. When it does:

- It tells each child subagent it never starts further subagents.
- It manages its child subagents; the main agent never messages or stops one.
- It returns only after each child subagent it started has returned, instead of reporting them as pending and ending the turn under [CORE.md — Work](CORE.md#work).

Round 1 covers the whole artifact. A re-review is a delta review; it checks these and nothing else:

- the prior findings, the changed text, what cites or depends on it, and the PC Checks of changed PCs;
- in review-code, also the repair diff with the TC and affected tests at the new tip.

A review has 3 rounds: round 1 and two re-reviews. For a plan, dev-stack.js counts them under [plan-review-rounds.md](plan-review-rounds.md). For an architecture document, a runbook, or a review-change target, the main agent counts them, and a NEEDS CHANGES verdict on the round at its limit goes to the user, who decides whether to grant three more rounds.

## Code review

review-code and review-change share these rules.

Label each finding `ran`, `traced` (failure walked through cited code), `located` (cited `file:line`), or `asserted`; an `asserted` finding names the run that would settle it and never blocks. A step, DD, or TC departure visible in the plan or diff is `located`.

Project rules pass: read the project's instruction files, such as AGENTS.md and CLAUDE.md, in each changed file's directory and its parents, for a PR at `headRefOid` as in [review-change.md — Target](../skills/review-change/SKILL.md#target); a file applies only to the files under its directory. Report each rule the change breaks, quoting the rule.
