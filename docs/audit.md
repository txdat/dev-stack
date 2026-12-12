# Repository Audit Criteria

Use this checklist for read-only audits of `dev-stack` prose, `plugins/dev/core/` TypeScript, harness adapters, and their contract alignment. Existing authoring and code rules remain owned by [AGENTS.md](../AGENTS.md); this document adds the pass/fail audit criteria and evidence tests without restating those rules.

## 1. Automated baseline

Run before manual inspection so mechanical failures are separated from design findings:

1. `npm run check` ([AGENTS.md — Commands](../AGENTS.md#commands)), which covers `typecheck`, `lint`, `test`, `test:engine`, and `build` of all three outputs (`dist/dev/`, `dist/dev-agy/`, `dist/dev-codex/`).
2. Where Codex is installed, `npm run check:codex-agents`; otherwise report it as unrun.
3. Grep `README.md` and the injected rule text in `plugins/dev/hooks/commands.ts`, `scripts/build-agy.ts`, `scripts/build-codex.ts`, and `plugins/dev/bin/codex-hook.ts` for bare `bin/<name>.ts` references; the automated check below covers Markdown under `plugins/dev/` only.

The tests below already enforce these checks; a manual audit cites their result instead of repeating them:

| Check | Test |
|---|---|
| Relative links, anchors, and `$DEV_LIB/bin/*` paths in `dist/dev/`, `dist/dev-agy/`, and `dist/dev-codex/`; anchors cited in `core/` | [test/dist.test.ts](../test/dist.test.ts) |
| No `.ts` import specifier left in `dist/dev/`; the modules `hooks/hooks.json` lists exist in `dist/dev/`; `.claude-plugin/marketplace.json` and the root `package.json` `pi`, `dsh`, and `exports` fields point at `dist/dev/` | [test/dist.test.ts](../test/dist.test.ts) |
| `.agents/plugins/marketplace.json` points at `dist/dev-codex/`; commands in `codex/hooks.json` | [test/codex.test.ts](../test/codex.test.ts) |
| Commands in `agy/hooks.json` | [test/agy.test.ts](../test/agy.test.ts) |
| Banned words, Length limits against `test/prose-baseline.json`, one `such as` list per unit | [test/prose.test.ts](../test/prose.test.ts) |
| No bare `bin/<name>.ts` in Markdown under `plugins/dev/` | [test/prose.test.ts](../test/prose.test.ts) |
| PR4 reachability of non-uppercase shared rules by link | [test/prose.test.ts](../test/prose.test.ts) |
| The four lanes [AGENTS.md — Adding a harness](../AGENTS.md#adding-a-harness) requires, per harness | [test/autopilot-e2e.test.ts](../test/autopilot-e2e.test.ts) |

## 2. Prose criteria

Scope: the prose set defined in [AGENTS.md — Changing rules](../AGENTS.md#changing-rules) step 2.

| ID | Criterion | Pass | Fail |
|---|---|---|---|
| **PR1** | Complete rule structure | Every rule or step states trigger, actor, observable action, and failure consequence (`blocks`, `stops`, `report`, or retry limit). | Missing trigger, passive voice hiding the actor when more than one can act, or no failure path. |
| **PR2** | Closed branches | Skills and workflows cover happy path, block/fail, partial state, stop condition, and exit criteria. | Dangling steps or unstated recovery when a gate denies, a subagent fails, or input is missing. |
| **PR3** | Single owner and `rules/` vs `skills/` boundary | `rules/` owns policy; `skills/` orchestrates steps and links to the owning rule ([AGENTS.md — Writing rules](../AGENTS.md#writing-rules)). | Policy buried inside one skill that other paths need, or restated with drift across files. |
| **PR4** | Reachable on demand | Link reachability is automated (section 1). Manually check that each skill and agent links every rule it depends on at the step that needs it. | A skill or agent assuming a rule that no trigger or link loads at that step. |
| **PR5** | Observable actions | Requirements specify concrete files, states, outputs, or `node $DEV_LIB/bin/<name>.js` calls. | Aspirational phrasing that cannot distinguish done from not done. |
| **PR6** | Style, wording, length, harness neutrality | Satisfies [AGENTS.md — Wording](../AGENTS.md#wording), [Length](../AGENTS.md#length), and harness-neutral phrasing. | Banned or hedged words, synonyms for defined terms, emphasis, or harness-specific tool names outside `delegation-<harness>.md`. |
| **PR7** | Live links and anchors | Automated for Markdown (section 1). Manually check links and CLI paths inside injected rule text and README. | Broken path, stale heading anchor, or `.ts` CLI reference. |

### Evidence tests for [AGENTS.md — Goal](../AGENTS.md#goal)

Reject subjective findings ("feels long" or "unclear"). Every finding against a Goal property must include its test proof:

- **Obvious:** (1) *Cold-read test* — reading only the unit, name which of trigger, actor, action, or consequence cannot be determined. (2) *Two-interpretation test* — state one concrete edge case and two conflicting readings that both fit the wording.
- **Thin:** (1) *Deletion test* — name the sentence or clause whose removal leaves agent behavior unchanged, and confirm it is background or filler rather than a guardrail models commonly skip. (2) *Reason test* — flag a reason clause only when it does not help decide an unlisted case.
- **Easy to follow:** check the non-automated structure rules in [AGENTS.md — Length](../AGENTS.md#length) beyond [test/prose.test.ts](../test/prose.test.ts): conditions per sentence, one rule per unit, and trigger-action-consequence order.
- **Loaded on demand:** for uppercase injected files (`CORE.md`, `CODING.md`, `GIT.md`), ask whether a small direct-edit session without plans needs the unit; for other rules, check PR4.
- **Never restated:** pair-check high-risk topics (statuses, review rounds, `fix-failed`, failed-fix count, worktrees, protected branches, cleanup, temporary files, CI monitoring, delegation, skill invocation) for duplicate policy statements instead of links.

## 3. Core TS criteria

Scope: `plugins/dev/core/`, `plugins/dev/bin/`, harness adapters (`hooks/`, `pi/`, `dsh/`, `opencode/`, `bin/agy-hook.ts`, `bin/codex-hook.ts`), `scripts/*.ts`, and the manifests: `plugins/dev/plugin.json`, `plugins/dev/.claude-plugin/plugin.json`, `plugins/dev/opencode/package.json`, `plugins/dev/package.json`, `plugins/dev/agy/`, `plugins/dev/codex/`, `plugins/dev/hooks/hooks.json`, `.claude-plugin/marketplace.json`, `.agents/plugins/marketplace.json`, the `pi`, `dsh`, and `exports` fields of the root `package.json`, and `cordis.patch.yml`.

Group `core/` and `bin/` inspection into four subsystems:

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
| **C5** | Git and filesystem safety | Never mutates protected branches; preserves subprocess error causes; partial failure leaves no corrupted state or unrelated deletions; plan and state writes are atomic (temp file plus rename) or detect a concurrent writer. | Swallowed `stderr`/exit codes, writes outside worktree/scratch, unsafe branch/worktree cleanup, or a torn write when two sessions touch one plan or worktree. |
| **C6** | Thin adapter parity | Matches [AGENTS.md — Adding a harness](../AGENTS.md#adding-a-harness): `core/hook-input.ts` mapping without duplicating gate policy, and a driver with all four lanes in `test/autopilot-e2e.test.ts` per harness. | Policy logic duplicated in one adapter, behavior diverging across Claude, Pi, DSH, OpenCode, Antigravity, and Codex, or a harness missing a lane. |
| **C7** | Build and manifest parity | `dist/dev`, `dist/dev-agy`, `dist/dev-codex`, and every manifest in scope stay in sync with source files and `scripts/build*.ts`; manifests without a test in section 1 are checked manually; `version` agrees across `plugins/dev/plugin.json`, `plugins/dev/.claude-plugin/plugin.json`, `plugins/dev/codex/plugin.json`, and `plugins/dev/opencode/package.json`. | Source file omitted from one harness build, stale manifest entry, `.ts` specifier left in output, or mismatched versions. |
| **C8** | Failure-path test coverage | Deny branches, error paths, and parser edge cases have behavioral tests; tests leave no files under `/tmp` outside their temp dir. | Happy-path-only tests, over-mocked assertions, or leaked temp files. |
| **C9** | Subprocess and input safety | Subprocesses run with argument arrays and no shell; refs, branch names, and paths from input or plan headers pass after `--` or are validated; plan, handoff, and worktree paths resolve inside their allowed root. | Argument injection (such as a branch named `-D`), shell interpolation of input, or path traversal out of the repository, worktree root, or scratch. |

## 4. Prose <-> Core contract alignment

| ID | Criterion | Check |
|---|---|---|
| **X1** | State machine 1-1 | Every status, transition, header-freeze rule, entry/exit requirement, review-round limit, and `fix-failed` count in `rules/plan*.md` matches `plan-lib.ts`, `stack.ts`, `gate-check.ts`, `check.ts`, `record-guard.ts`, and `guard-snapshot.ts`. |
| **X2** | CLI and flags 1-1 | Every `bin/<name>.js` CLI (`dev-*.js` and `handoff-path.js`), subcommand, flag, and exit behavior named in `rules/` and `skills/` matches `core/` and `bin/`. |
| **X3** | Block messages <-> anchors 1-1 | Anchor existence is automated (section 1). Manually check that each target section explains the exact block condition. |
| **X4** | Enforcement gaps explicit | Distinguish gate-enforced rules from prose-only rules; flag core safety, phase-order, protected-branch, or review-independence rules that lack code enforcement. |
| **X5** | Reviewer and subagent isolation | Every reviewer delegation path in `skills/` and `delegation-*.md` enforces fresh context without author discussion and passes required inputs. |
| **X6** | Skill and agent inventory | Per [AGENTS.md — Adding or renaming a skill or agent](../AGENTS.md#adding-or-renaming-a-skill-or-agent): each frontmatter `name` matches its folder or file; each skill and agent has a README row; `GATED_PHASES` in `hooks/commands.ts` matches the gated skills; each agent's `tools` covers what its skills require. A reviewer agent holds `Edit` and `Write` only for the scratch and `/tmp` writes, and `Agent` only for the child subagents, that [review.md — Reviewer](../plugins/dev/rules/review.md#reviewer) allows. |

## 5. Execution and severity

Run full audits read-only. Where subagents are available, split the audit into parallel shards under [delegation.md](../plugins/dev/rules/delegation.md): prose by group, `core/` and `bin/` by subsystem, one shard for the adapters, `scripts/*.ts`, and manifests (C6, C7), plus one cross-check pass for X1-X6. Otherwise run the shards in sequence. Deduplicate findings and report before editing. Keep code fixes and prose fixes separate; prose edits follow [AGENTS.md — Changing rules](../AGENTS.md#changing-rules).

Each shard reports every finding with these fields, so findings merge without rework:

| Field | Content |
|---|---|
| Criterion | ID from sections 2-4, such as `PR1`, `C5`, or `X2` |
| Location | `file:line` |
| Severity | `S0`, `S1`, or `S2` |
| Evidence | The evidence test proof (section 2), command output, or failing input |
| Fix | Proposed change, or the decision the user must make |

Severity levels:

- **S0 (Blocking):** Prose <-> Core policy mismatch, phase-gate bypass or fail-open bug, broken `Load on demand` chain hiding a required rule, broken link or anchor, contradicting rules across files, or a failing automated baseline step.
- **S1 (Tightening):** Missing trigger, actor, failure path, or exit criteria; policy duplication violating single-owner; missing edge-case test; or `Thin` removal backed by a deletion test (present for user approval before cutting).
- **S2 (Note):** Structural polish, tighter wording that does not change enforcement, units still listed in `test/prose-baseline.json` (report the count), or candidates to promote into automated tests.

## 6. Accepted exceptions

Record here each finding the user decided to keep, with its criterion, location, and reason. An audit skips a finding that matches an entry whose location is unchanged, and reports an entry whose location changed.

- **PR6 / never restated — `plugins/dev/rules/delegation-agy.md` and `plugins/dev/rules/delegation-pi.md`:** near-duplicate `swarm` delegation text. Kept: each is injected on its own harness only, so no session loads both and they cannot conflict in one context.
