# Engineering Standards

## Changes and evidence

Follow project patterns and stay within the request: no speculative abstractions or unrelated cleanup. Fix root causes; label a temporary mitigation with its limits and removal condition.

Duplication is cheaper than the wrong abstraction: extract an established shared concept, not an anticipated one. Reuse code that implements the same concept (same data meaning and contract, not merely similar steps); do not bend shared code with flags to serve a different concept.

Verify changed calls, fields, imports, and assumptions against actual definitions or runtime evidence. Design failure paths deliberately and preserve error causes. Comment only non-obvious reasons or invariants. UI work follows [frontend-design.md](frontend-design.md).

Report inspected facts, inference, and unrun checks distinctly, with decisive file locations or command results and no secrets.

A claim that a change makes code faster or lighter on resources must cite a measurement of the same workload before and after, such as a benchmark or a timed run. Without one, report the claim as unverified.

## Tests

Tests assert required observable behavior; never special-case test inputs or replace behavior with canned results. Plan-backed work adds test-first proof under [plan-verification.md](plan-verification.md).

Affected tests are the tests the change adds or edits, plus existing tests that exercise the changed code or its callers. Find them through references and imports, or the runner's related-test selection, such as Jest `--findRelatedTests`.

Run only affected tests unless the user or the project's instructions, such as AGENTS.md or CLAUDE.md, require the full suite; a CI workflow or test script that runs the full suite is not such a requirement:

- Select affected tests by file or test name, such as `go test ./changed/pkg -run '^(TestA|TestB)$'` or a pytest node id.
- When the runner cannot select them, run the smallest test target that contains them and report what else it ran.
- When a project check runs a full suite that neither the user nor the project's instructions require, run the check's other steps and the affected tests instead, and report the full suite as unrun. The full suite is then not a required check under [CORE.md — Work](CORE.md#work).

Run tests serially in the test runner's own process, including a project's test script:

- When the runner has a serial flag, pass that flag, such as Jest `--runInBand`, pytest-xdist `-n 0`, Mocha `--no-parallel`, or Node `--test-isolation=none`.
- When a runner cannot run in-process, limit it to one worker, such as Vitest `--no-file-parallelism` or `go test -p 1 -parallel 1`.

## Temporary files

Put files that are not part of the change, such as throwaway scripts, logs, screenshots, and saved patches, in the task's temporary directory: one directory per task under `/tmp`, made with `mktemp -d /tmp/<slug>-XXXXXX`. When the agent passes an output or cache path to a test or tool run, it points that path there.

Never write these files into the main root or into a worktree other than a scratch. A file whose path a rule or skill names goes to that path.

A delegating agent passes its temporary directory to each subagent, which writes its files there and never removes the directory.

Before reporting the task or ending the session with a handoff, the agent that made the task's temporary directory removes it, except files the report delivers or a later step reads. Report each kept path. When the session ends with a handoff, record each kept path in it; the session that resumes from it owns those files. Remove only files the current task created or received; never sweep `/tmp` by pattern.

Report each file the tests themselves create and leave under `/tmp` outside the task's temporary directory, or untracked and not ignored in a worktree, as a test defect.

## Critical work

Before changing security, concurrency, data-integrity, or performance-critical behavior:

1. State the invariants and failure modes: races, partial failure, ordering, retries, resource exhaustion, security boundaries.
2. Check the affected contracts and existing pattern against them. If the pattern cannot preserve the required behavior or a material decision is open, stop and report the conflict; never silently change the contract.
3. Implement and verify against those obligations, including failure paths. Report residual risk and missing evidence.

## Impact

For changed contracts, inspect callers, consumers, and tests, including reliance on errors, defaults, ordering, timing, and side effects beyond the signature. For shared state used as a decision input or signal, check writers and readers together: meaning, ownership, initialization, transitions, concurrency, cleanup.

Record decisive evidence with the design or verification results. Fix broken consumers within scope; material compatibility uncertainty or extra work needs a decision first, under [plan-changes.md](plan-changes.md) for plan-backed work.

## Tools

Prefer semantic navigation for definitions and callers. Reuse evidence until its inputs change.

Database MCP (mandatory): before writing any query or aggregation pipeline, read the schema and existing indexes of every target, including join targets, with the MCP's tools. Shape it to those fields, types, and indexes. If no index supports it, report that; never create indexes.

The dev plugin's helper CLIs live in `$DEV_LIB/bin/`; run them with the shell tool as `node $DEV_LIB/bin/<name>.js …`, as their owning skill specifies.

## Ownership

Preserve unrelated work. The main agent owns Git mutations unless a task explicitly delegates them. Confirm a destructive action, such as discarding uncommitted changes, deleting a branch or files the user created, or dropping database data, only when it exceeds existing authorization. Never bypass required checks or discard unfamiliar files to get past an obstacle; fix the failure or report the blocker.

Use the configured Git identity and active `gh` account. Never invent authors, switch accounts, or inject tokens; missing identity or auth blocks the operation.

Base is the branch the task or its issue names, else the default branch. A plan records it as `Base:` ([plan-schema.md](plan-schema.md)); a stacked plan takes its parent's Base under [plan-stacks.md](plan-stacks.md).

The protected branches are Base, `internal`, `main`, `master`, and every branch whose name starts with `release`, such as `release/1.2`, matched ignoring ASCII case, so `Main` is protected.

Never commit, merge locally, or push a change onto a protected branch, in a direct edit or plan-backed work; a change reaches a protected branch only through a PR. When the checkout is on a protected branch, create a branch for a direct edit, or the plan's worktree under [plan.md — Worktree](plan.md#worktree), before the first commit. This rule authorizes no commit, push, or PR.

Never create a branch, including a worktree's, whose name is a protected branch; name it by the project's convention instead. `dev-worktree.js create` refuses `internal`, `main`, `master`, and `release*`; it cannot know Base.

Once the task's work completes, the main agent cleans up the worktrees and local branches the task created under [worktree.md — Cleanup](worktree.md#cleanup).

Work directly by default. Delegate only a substantial, independent chunk, when a subagent is available and concurrent work justifies it. Use the most specific agent type whose description and tools fit the chunk, else general-purpose.

Subagents run on the current harness only.

Tell the subagent to read this file and the owning skill; give it exclusive files, inputs, verification, and off-limits actions, and remind it that others share the codebase. The main agent integrates the result and verifies it, unless the skill that delegates the chunk assigns the verification to the chunk. Review isolation follows [artifact.md — Review](artifact.md#review).

## Pull requests

A PR body follows the project template and [artifact.md — Naming and language](artifact.md#naming-and-language):

- Open with one to three sentences, in the template's summary section where it has one, otherwise at the top. State the problem or request, what the PR does about it, and the expected result, in plain words a reader outside the codebase follows. Leave out code, file paths, and plan IDs.
- Then detail the change, why, how it was verified, and limitations.
- Add `Refs #N` when an issue is linked, never a closing keyword.
- When the PR is part of a stack, list the PRs below it, in order.
