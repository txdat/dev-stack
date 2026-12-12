# Engineering Standards

## Changes and evidence

Follow project patterns and stay within the request: no speculative abstractions or unrelated cleanup. Fix root causes; label a temporary mitigation with its limits and removal condition.

Duplication is cheaper than the wrong abstraction: extract an established shared concept, not an anticipated one. Reuse code that implements the same concept (same data meaning and contract, not merely similar steps); never bend shared code with flags to serve a different concept, which couples unrelated callers.

Verify changed calls, fields, imports, and assumptions against actual definitions or runtime evidence. Design failure paths deliberately and preserve error causes. Comment only non-obvious reasons or invariants. UI work follows [frontend-design.md](frontend-design.md).

Before relying on a flag, limit, or toggle read from storage, name the code that resolves it or measure it at runtime; the stored value is not the runtime value.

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

Database MCP: where a Database MCP is installed, read the schema and existing indexes of every target, including join targets, with its tools before writing any query or aggregation pipeline. Shape the query to those fields, types, and indexes. If no index supports it, report that; never create indexes.
