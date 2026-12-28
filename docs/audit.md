# Repository Audit Criteria

Use this checklist for read-only audits of `dev-stack` prose, `plugins/dev/core/` TypeScript, harness adapters, the `claude-acp` package, and their contract alignment. Existing authoring and code rules remain owned by [AGENTS.md](../AGENTS.md); this document adds the pass/fail audit criteria and evidence tests without restating those rules.

Every audit checks against two goals: [AGENTS.md — Goal](../AGENTS.md#goal) for prose, and the thinnest footprint and fastest tool call in [AGENTS.md — Code](../AGENTS.md#code) for code.

## 1. Automated baseline

Run before manual inspection so mechanical failures are separated from design findings:

1. `npm run check` ([AGENTS.md — Commands](../AGENTS.md#commands)), which covers `typecheck`, `lint`, `test`, `test:engine`, and `build` of all three outputs (`dist/dev/`, `dist/dev-agy/`, `dist/dev-codex/`).
2. Where Codex is installed, `npm run check:codex-agents`; otherwise report it as unrun.
3. Record the footprint baseline in the audit report: the words of the shared rules injected on every harness, `cat plugins/dev/rules/{CORE,CODING,GIT}.md | wc -w`, and the code lines, `find plugins/dev -name '*.ts' -not -name '*.test.ts' | xargs cat | wc -l`.
4. Grep `README.md` and the injected rule text in `plugins/dev/hooks/commands.ts`, `scripts/build-agy.ts`, `scripts/build-codex.ts`, and `plugins/dev/bin/codex-hook.ts` for bare `bin/<name>.ts` references; the automated check below covers Markdown under `plugins/dev/` only.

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
- **Cache-stable:** run each adapter's injection entry point for two sessions of one install with the same loaded tools that differ in working directory, date, and branch, and diff the injected text. The entry points are `prompt.context` in `hooks/register.ts`, `before_agent_start` in `pi/dev.ts`, the `dev-stack:rules` section in `dsh/index.ts`, the `context` hook in `opencode/index.ts`, and `SessionStart` in `bin/agy-hook.ts` and `bin/codex-hook.ts`. Any difference other than a read-error message fails.
- **Never restated:** pair-check high-risk topics (statuses, review rounds, `fix-failed`, failed-fix count, worktrees, protected branches, cleanup, temporary files, CI monitoring, delegation, skill invocation) for duplicate policy statements instead of links.

## 3. Core TS criteria

Scope: `plugins/dev/core/`, `plugins/dev/bin/`, harness adapters (`hooks/`, `pi/`, `dsh/`, `opencode/`, `bin/agy-hook.ts`, `bin/codex-hook.ts`), `scripts/*.ts`, and the manifests: `plugins/dev/plugin.json`, `plugins/dev/.claude-plugin/plugin.json`, `plugins/dev/opencode/package.json`, `plugins/dev/package.json`, `plugins/dev/agy/`, `plugins/dev/codex/`, `plugins/dev/hooks/hooks.json`, `.claude-plugin/marketplace.json`, `.agents/plugins/marketplace.json`, the `pi`, `dsh`, and `exports` fields of the root `package.json`, and `cordis.patch.yml`.

Group `core/` and `bin/` inspection into four subsystems:

- **Gate and Guard:** `adapter.ts`, `gate-check.ts`, `record-guard.ts`, `guard-*.ts`, `serial-check.ts`, `bin/hook.ts`, `bin/agy-hook.ts`, `bin/codex-hook.ts`.
- **Plan and Stack:** `stack.ts`, `plan-lib.ts`, `doc.ts`, `stack-doc.ts`, `stack-view.ts`, `id-report.ts`, `patch.ts`.
- **Check, Worktree, and Publish:** `check.ts`, `worktree.ts`, `publish.ts`, `proof.ts`, `test-path.ts`, `handoff-path.ts`.
- **Shared Infrastructure and CLI entry points:** `bytes.ts`, `cli.ts`, `config-path.ts`, `hook-input.ts`, `skill-read.ts`, `stack-command.ts`, `sys.ts`, `utils.ts`, `bin/dev-*.ts`, `bin/handoff-path.ts`.

| ID | Criterion | Pass | Fail |
|---|---|---|---|
| **C1** | Fail-closed vs fail-open boundaries | Matches the fail-closed phase gate, fail-open guard/serial-check, and adapter-warning rules in [AGENTS.md — Code](../AGENTS.md#code). | Exception lets a gated phase pass, or a guard error blocks normal tool calls. |
| **C2** | Parser mistake coverage and false-positive safety | Shell (`guard-shell.ts`, `serial-check.ts`), path/worktree (`worktree.ts`, `guard-snapshot.ts`), and skill-read (`skill-read.ts`) parsers read the forms an agent writes by mistake or as a shortcut: quoting, chaining, relative paths, and ASCII case-insensitive branch names. Evasion, such as `eval`, globs, or links, is out of scope ([plan-gate.md](../plugins/dev/rules/plan-gate.md)). | A mistaken or shortcut command passes, or a valid command is blocked. |
| **C3** | Byte and ASCII invariants | Matches the latin1 byte and ASCII-only regex rules in [AGENTS.md — Code](../AGENTS.md#code) (`core/bytes.ts`). | UTF-8 re-encoding altering hashes, or locale-sensitive `\s`/case folding. |
| **C4** | Pure core and state isolation | Matches the no-`process.exit`, no-`chdir`, explicit-`cwd`, and no-cache rules in [AGENTS.md — Code](../AGENTS.md#code). | Implicit `process.cwd()` dependency or cross-call state leak in long-lived hosts (Pi, DSH, tests). |
| **C5** | Git and filesystem safety | Never mutates protected branches; preserves subprocess error causes; partial failure leaves no corrupted state or unrelated deletions; plan and state writes are atomic (temp file plus rename) or detect a concurrent writer. | Swallowed `stderr`/exit codes, writes outside worktree/scratch, unsafe branch/worktree cleanup, or a torn write when two sessions touch one plan or worktree. |
| **C6** | Thin adapter parity | Matches [AGENTS.md — Adding a harness](../AGENTS.md#adding-a-harness): `core/hook-input.ts` mapping without duplicating gate policy, and a driver with all four lanes in `test/autopilot-e2e.test.ts` per harness. | Policy logic duplicated in one adapter, behavior diverging across Claude, Pi, DSH, OpenCode, Antigravity, and Codex, or a harness missing a lane. |
| **C7** | Build and manifest parity | `dist/dev`, `dist/dev-agy`, `dist/dev-codex`, and every manifest in scope stay in sync with source files and `scripts/build*.ts`; manifests without a test in section 1 are checked manually; `version` agrees across `plugins/dev/plugin.json`, `plugins/dev/.claude-plugin/plugin.json`, `plugins/dev/codex/plugin.json`, and `plugins/dev/opencode/package.json`. | Source file omitted from one harness build, stale manifest entry, `.ts` specifier left in output, or mismatched versions. |
| **C8** | Failure-path test coverage | Deny branches, error paths, and parser edge cases have behavioral tests; tests leave no files under `/tmp` outside their temp dir. | Happy-path-only tests, over-mocked assertions, or leaked temp files. |
| **C9** | Subprocess and input safety | Subprocesses run with argument arrays and no shell; refs, branch names, and paths from input or plan headers pass after `--` or are validated; plan, handoff, and worktree paths resolve inside their allowed root. | Argument injection (such as a branch named `-D`), shell interpolation of input, or path traversal out of the repository, worktree root, or scratch. |
| **C10** | Thinnest footprint | Meets the thinnest footprint in [AGENTS.md — Code](../AGENTS.md#code). Each removal candidate names the tests that prove behavior is unchanged and its net line count. | Code of a kind the owner lists, such as an unused export. |
| **C11** | Fastest tool call | Meets the fastest tool call in [AGENTS.md — Code](../AGENTS.md#code). A latency claim cites a timed run of the same calls before and after. | A tool call, given as hook input, that starts a process or reads a file although its tool name and arguments rule it out. |

### The `claude-acp` package

Scope: `plugins/claude-acp/`, whose consumer is the ACP client of pi-swarm (`src/runtime/acp-*.ts` in a pi-swarm checkout). Its baseline is the package's own commands in [AGENTS.md — Commands](../AGENTS.md#commands), since `npm run check` only lints it, and its code lines, `cat plugins/claude-acp/src/*.ts | wc -l`.

| ID | Criterion | Pass | Fail |
|---|---|---|---|
| **A1** | Turn and process lifecycle | Every prompt gets one answer, a cancel reaches only its own turn, and no process outlives a close or a kill, except the limits its README lists. | A lost or double answer, usage counted twice, or a surviving process outside those limits. |
| **A2** | Cache-stable prefix | Within a session, each request keeps the previous request's tools, system prompt, and messages as its prefix, across turns, effort and model switches, added prompts, and a resume. Workers in different directories send identical tools and system prompts. | Any byte that differs before the appended messages. |
| **A3** | Smallest prompt | The first request holds only what a worker uses, within the limit in `test/e2e/prompt.test.ts`. | A tool, skill, or instruction that no worker task needs. |
| **A4** | Footprint and speed | C10 holds, with the Claude Agent SDK as the only runtime dependency. A latency claim cites repeated runs of `dist/` before and after. | Code of a kind C10 fails, or an unmeasured speed claim. |

Prove A2 and A3 with the request bodies that `test/e2e/fake-api.ts` records. They show what the CLI sends, not that the real cache hits; report a claim about real hits as unverified without the `cachedReadTokens` of a live run.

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

Run full audits read-only, with one agent, the auditor, for the whole audit. The auditor never delegates to a subagent, so every finding rests on evidence it gathered itself and the audit report has one writer. It covers the groups in this order and reports any criterion it left unchecked:

1. Section 1, the automated baseline.
2. Prose (section 2).
3. `core/` and `bin/`, one subsystem at a time (section 3).
4. The adapters, `scripts/*.ts`, and manifests (C6, C7, C11).
5. The `claude-acp` package (A1-A4).
6. The cross-checks X1-X6 and C10, which span every subsystem.

The audit report is one deduplicated list: before filing a finding, the auditor matches it against the report and the accepted exceptions in section 6. One root cause is one finding; a symptom of a filed cause extends that finding. Report before editing. Keep code fixes and prose fixes separate; prose edits follow [AGENTS.md — Changing rules](../AGENTS.md#changing-rules).

The audit report gives every finding these fields:

| Field | Content |
|---|---|
| Criterion | ID from sections 2-4, such as `PR1`, `C5`, or `X2` |
| Location | `file:line` |
| Severity | `S0`, `S1`, or `S2` |
| Scenario | How it happens in practice: a tool call, a user prompt, a gate denial, a crash, two sessions on one plan, or, for prose, the session in which an agent misreads the unit |
| Evidence | The evidence test proof (section 2), command output, or failing input |
| Fix | Kind (`delete`, `restructure` with its sub-kind, `guard`, or `decision` when the user must choose), the proposed change or the decision, and its diff size per unit, such as `+12 −30 lines, +0 −45 words` |

Evidence ranks as an executable probe, then a measured number, then `file:line`. A finding against C1, C2, C9, or X4 must carry a probe, such as hook JSON piped to `bin/hook.js`. Never infer coverage from test counts.

Fix the class of a defect, not the instance: the design that let the defect exist lets its siblings exist too.

Choose the first fix kind that applies, and record it. Within Restructure, the sub-kinds are labels, not an order:

1. **Delete:** remove the rule, clause, path, or option that no goal in [AGENTS.md](../AGENTS.md) and no harness needs. Narrow the rule or contract that promised it in the same change.
2. **Restructure** so the defect cannot recur:
   - **Enforce:** move a prose-only check into code, so a gate or a test fails where an agent could forget.
   - **Derive:** give a value with two owners one owner, such as a policy and its paraphrase, or a plan header field and state kept beside it; the others read or link to it.
   - **Merge:** merge two paths that implement one concept, such as the adapters' copies of one loader, so a fix lands once.
3. **Guard:** add a local check or sentence, only when 1 and 2 do not apply. The finding states why, and a code guard carries a comment naming the invariant it protects.

A fix for a defect whose root cause already has a finding extends that finding; it never adds a second guard beside the first.

Each fix must be the smallest diff that removes the root cause: among the fixes its kind allows, the fewest lines changed in code and prose together, tests excluded. Other instances of the same class belong to the fix; unrelated cleanup never rides along with it.

A test protects observable behavior: what the gate returns, or what a plan, a worktree, or the disk shows after a call. When a restructure makes a case impossible, replace the test that pinned that case with one that asserts the outcome. Never keep a guard only because a test reaches into it.

The footprint numbers from section 1 show the trend across audits; they are not a limit. After the user-approved fixes, the agent that applies them measures them again and reports the change.

A finding must name a scenario that happens in practice, or it is at most `S2`. A broken link or anchor, a failing baseline step, and contradicting rules need no scenario. Severity levels:

- **S0 (Blocking):** Prose <-> Core policy mismatch, phase-gate bypass or fail-open bug, broken `Load on demand` chain hiding a required rule, broken link or anchor, contradicting rules across files, or a failing automated baseline step.
- **S1 (Tightening):** Missing trigger, actor, failure path, or exit criteria; policy duplication violating single-owner; missing edge-case test; or `Thin` removal backed by a deletion test (present for user approval before cutting).
- **S2 (Note):** Structural polish, tighter wording that does not change enforcement, units still listed in `test/prose-baseline.json` (report the count), or candidates to promote into automated tests.

## 6. Accepted exceptions

Record here each finding the user decided to keep, such as one whose cheapest fix costs more than its impact, with its criterion, location, scenario, and reason. An audit skips a finding that matches an entry, and reopens the entry only with new evidence, such as a changed location or a scenario the entry did not weigh. The audit report lists each reopened entry with that evidence.

- **PR6 / never restated — `plugins/dev/rules/delegation-agy.md` and `plugins/dev/rules/delegation-pi.md`:** near-duplicate `swarm` delegation text. Kept: each is injected on its own harness only, so no session loads both and they cannot conflict in one context. Scenario: a Pi or Antigravity session, which loads only its own file.
