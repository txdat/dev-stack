# Repository Audit Criteria

Use this checklist for read-only audits of `dev-stack` prose, `plugins/dev/core/` TypeScript, harness adapters, and their contract alignment. Existing authoring and code rules remain owned by [AGENTS.md](../AGENTS.md); this document adds the pass/fail audit criteria and evidence tests without restating those rules.

## 1. Automated baseline

Run before manual inspection so mechanical failures are separated from design findings:

1. `npm run check` ([AGENTS.md — Commands](../AGENTS.md#commands)), which covers `typecheck`, `lint`, `test` (including [test/prose.test.ts](../test/prose.test.ts), [test/dist.test.ts](../test/dist.test.ts), and [test/autopilot-e2e.test.ts](../test/autopilot-e2e.test.ts)), `test:engine`, and `build`.
2. Remaining link and reference sweep: [test/dist.test.ts](../test/dist.test.ts) already checks `dist/dev/` relative links and anchors, `$DEV_LIB/bin/*` paths, and `core/` anchor citations. Sweep `dist/dev-agy/` and `dist/dev-codex/` (including `delegation-agy.md` and `delegation-codex.md`) for broken relative links or anchors, and grep prose for bare `bin/<name>.ts` references.

## 2. Prose criteria

Scope: the prose set defined in [AGENTS.md — Changing rules](../AGENTS.md#changing-rules) step 2.

| ID | Criterion | Pass | Fail |
|---|---|---|---|
| **P1** | Complete rule structure | Every rule or step states trigger, actor, observable action, and failure consequence (`blocks`, `stops`, `report`, or retry limit). | Missing trigger, passive voice hiding the actor when more than one can act, or no failure path. |
| **P2** | Closed branches | Skills and workflows cover happy path, block/fail, partial state, stop condition, and exit criteria. | Dangling steps or unstated recovery when a gate denies, a subagent fails, or input is missing. |
| **P3** | Single owner and `rules/` vs `skills/` boundary | `rules/` owns policy; `skills/` orchestrates steps and links to the owning rule ([AGENTS.md — Writing rules](../AGENTS.md#writing-rules)). | Policy buried inside one skill that other paths need, or restated with drift across files. |
| **P4** | Reachable on demand | Every non-uppercase file in `plugins/dev/rules/` is reachable from `CORE.md` or a link at the step that needs it; skills and agents link every rule they depend on. | Orphan rule file, or a skill assuming a rule no trigger loads. |
| **P5** | Observable actions | Requirements specify concrete files, states, outputs, or `node $DEV_LIB/bin/<name>.js` calls. | Aspirational phrasing that cannot distinguish done from not done. |
| **P6** | Style, wording, length, harness neutrality | Satisfies [AGENTS.md — Wording](../AGENTS.md#wording), [Length](../AGENTS.md#length), and harness-neutral phrasing. | Banned or hedged words, synonyms for defined terms, emphasis, or harness-specific tool names outside `delegation-<harness>.md`. |
| **P7** | Live links and anchors | All relative links and `#anchor` targets resolve in their target build (`dist/dev/`, `dist/dev-agy/`, or `dist/dev-codex/`); CLI references use `bin/<name>.js`. | Broken path, stale heading anchor, or `.ts` CLI reference. |

### Evidence tests for [AGENTS.md — Goal](../AGENTS.md#goal)

Reject subjective findings ("feels long" or "unclear"). Every finding against a Goal property must include its test proof:

- **Obvious:** (1) *Cold-read test* — reading only the unit, name which of trigger, actor, action, or consequence cannot be determined. (2) *Two-interpretation test* — state one concrete edge case and two conflicting readings that both fit the wording.
- **Thin:** (1) *Deletion test* — name the sentence or clause whose removal leaves agent behavior unchanged, and confirm it is background or filler rather than a guardrail models commonly skip. (2) *Reason test* — flag a reason clause only when it does not help decide an unlisted case.
- **Easy to follow:** check the non-automated structure rules in [AGENTS.md — Length](../AGENTS.md#length) beyond [test/prose.test.ts](../test/prose.test.ts).
- **Loaded on demand:** for uppercase injected files (`CORE.md`, `CODING.md`, `GIT.md`), ask whether a small direct-edit session without plans needs the unit; for other rules, check the reachability graph from `CORE.md`, `skills/`, and `agents/`.
- **Never restated:** pair-check high-risk topics (statuses, review rounds, `fix-failed`, worktrees, protected branches, delegation, skill invocation) for duplicate policy statements instead of links.

## 3. Core TS criteria

Scope: `plugins/dev/core/`, `plugins/dev/bin/`, harness adapters (`hooks/`, `pi/`, `dsh/`, `opencode/`, `bin/agy-hook.ts`, `bin/codex-hook.ts`), harness manifests (`agy/`, `codex/`, `plugin.json`), and `scripts/build*.ts`. Group `core/` and `bin/` inspection into four subsystems:

- **Gate and Guard:** `gate-check.ts`, `record-guard.ts`, `guard-*.ts`, `serial-check.ts`, `bin/hook.ts`, `bin/agy-hook.ts`, `bin/codex-hook.ts`.
- **Plan and Stack:** `stack.ts`, `plan-lib.ts`, `doc.ts`, `stack-doc.ts`, `stack-view.ts`, `id-report.ts`, `patch.ts`.
- **Check, Worktree, and Publish:** `check.ts`, `worktree.ts`, `publish.ts`, `proof.ts`, `test-path.ts`, `handoff-path.ts`.
- **Shared Infrastructure and CLI entry points:** `bytes.ts`, `cli.ts`, `config-path.ts`, `hook-input.ts`, `skill-read.ts`, `stack-command.ts`, `sys.ts`, `utils.ts`, `bin/dev-*.ts`, `bin/handoff-path.ts`.

| ID | Criterion | Pass | Fail |
|---|---|---|---|
| **C1** | Fail-closed vs fail-open boundaries | Matches the fail-closed phase gate, fail-open guard/serial-check, and adapter-warning rules in [AGENTS.md — Code](../AGENTS.md#code). | Exception lets a gated phase pass, or a guard error blocks normal tool calls. |
| **C2** | Parser bypass and false-positive safety | Shell (`guard-shell.ts`, `serial-check.ts`), path/worktree (`worktree.ts`, `guard-snapshot.ts`), and skill-read (`skill-read.ts`) parsers handle quoting, chaining, relative paths, symlinks, and ASCII case-insensitive branch names. | Trivial bypass via quoting/chaining/path form, or false blocks on valid commands. |
| **C3** | Byte and ASCII invariants | Matches the latin1 byte and ASCII-only regex rules in [AGENTS.md — Code](../AGENTS.md#code) (`core/bytes.ts`). | UTF-8 re-encoding altering hashes, or locale-sensitive `\s`/case folding. |
| **C4** | Pure core and state isolation | Matches the no-`process.exit`, no-`chdir`, explicit-`cwd`, and no-cache rules in [AGENTS.md — Code](../AGENTS.md#code). | Implicit `process.cwd()` dependency or cross-call state leak in long-lived hosts (Pi, DSH, tests). |
| **C5** | Git and filesystem safety | Never mutates protected branches; preserves subprocess error causes; partial failure leaves no corrupted state or unrelated deletions. | Swallowed `stderr`/exit codes, writes outside worktree/scratch, or unsafe branch/worktree cleanup. |
| **C6** | Thin adapter parity | Matches [AGENTS.md — Adding a harness](../AGENTS.md#adding-a-harness) (`core/hook-input.ts` mapping without duplicating gate policy). | Policy logic duplicated in one adapter or behavior diverging across Claude, Pi, DSH, OpenCode, Antigravity, and Codex. |
| **C7** | Build and manifest parity | `dist/dev`, `dist/dev-agy`, `dist/dev-codex`, `plugin.json`, and marketplace manifests stay in sync with source files and `scripts/build*.ts`. | Source file omitted from one harness build, stale manifest entry, or `.ts` specifier left in output. |
| **C8** | Failure-path test coverage | Deny branches, error paths, and parser edge cases have behavioral tests; tests leave no files under `/tmp` outside their temp dir. | Happy-path-only tests, over-mocked assertions, or leaked temp files. |

## 4. Prose <-> Core contract alignment

| ID | Criterion | Check |
|---|---|---|
| **X1** | State machine 1-1 | Every status, transition, header-freeze rule, entry/exit requirement, review-round limit, and `fix-failed` count in `rules/plan*.md` matches `plan-lib.ts`, `stack.ts`, `gate-check.ts`, `check.ts`, `record-guard.ts`, and `guard-snapshot.ts`. |
| **X2** | CLI and flags 1-1 | Every `bin/<name>.js` CLI (`dev-*.js` and `handoff-path.js`), subcommand, flag, and exit behavior named in `rules/` and `skills/` matches `core/` and `bin/`. |
| **X3** | Block messages <-> anchors 1-1 | Every anchor cited in `core/` block messages exists and the target section explains the exact block condition. |
| **X4** | Enforcement gaps explicit | Distinguish gate-enforced rules from prose-only rules; flag core safety, phase-order, protected-branch, or review-independence rules that lack code enforcement. |
| **X5** | Reviewer and subagent isolation | Every reviewer delegation path in `skills/` and `delegation-*.md` enforces fresh context without author discussion and passes required inputs. |

## 5. Execution and severity

Run full audits read-only in parallel shards (prose by group, `core/` and `bin/` by subsystem, plus one cross-check pass for X1-X5), deduplicate findings, and report before editing. Keep code fixes and prose fixes separate; prose edits follow [AGENTS.md — Changing rules](../AGENTS.md#changing-rules).

- **P0 (Blocking):** Prose <-> Core policy mismatch, phase-gate bypass or fail-open bug, broken `Load on demand` chain hiding a required rule, broken link or anchor, or contradicting rules across files.
- **P1 (Tightening):** Missing trigger, actor, failure path, or exit criteria; policy duplication violating single-owner; missing edge-case test; or `Thin` removal backed by a deletion test (present for user approval before cutting).
- **P2 (Note):** Structural polish, tighter wording that does not change enforcement, or candidates to promote into automated tests (such as P4 reachability, `dist/dev-agy/` and `dist/dev-codex/` link checks, and bare `bin/<name>.ts` prose checks).
