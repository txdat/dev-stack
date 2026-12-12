# Changelog

All notable changes to the `dev` plugin are recorded here. Versions follow the plugin manifests.

## [1.2.0] - 2026-12-12

### Added

- **Audit criteria and automated checks:** `docs/audit.md` (linked from `AGENTS.md`) defines pass/fail criteria for prose, `core/`, adapters, and contract alignment. `test/prose.test.ts` now enforces at most one `such as` list per unit, zero `bin/<name>.ts` references under `plugins/dev/`, and BFS `P4` reachability for shared rules; `test/dist.test.ts` sweeps links and anchors across `dist/dev-agy` and `dist/dev-codex` as well as `dist/dev`.
- **Monorepo dependencies and `red --cwd`:** `dev-worktree.js link-deps` links dependencies beside each tracked manifest in a monorepo, and `dev-check.js red` accepts `--cwd <relative-dir>` for commands run from a project subdirectory.
- **Project-instruction review job:** `agents/code-reviewer.md` and `skills/autopilot/direct-edit.md` define an explicit `project-instruction review` job with fresh-reviewer isolation.
- **Protected-branch guard:** a best-effort guard refuses `git commit` while HEAD is a protected branch and `git push` to a protected destination; its own failure passes the call with a warning, like the record guard.

### Changed

- **Agent-owned `model` and `effort` across all harnesses:** removed review-skill model/effort overrides from `delegation-agy.md`, `delegation-codex.md`, `scripts/build-agy.ts`, `scripts/build-codex.ts`, and `README.md`; aligned `design-infra` and `review-infra` with `planner` and `plan-reviewer` (`opus`/`medium`). A reviewer's child subagents run on the reviewer's model and effort.
- **Pi thinking level:** `delegation-pi.md` sets worker thinking level via the `:<level>` model suffix (`pi-swarm` 0.3.9+).
- **Rules aligned with the hardened gate:** `plan-gate.md` lists the gate's new refusals (`published` only from `reviewed` with a logged pass, and commits or pushes to protected branches) and the limits it cannot catch, such as Git run through an alias or script and two plans sharing a Branch. `worktree.md` describes `remove`'s new refusals and Base-branch keeping. `review.md` leaves plan round counting to `plan-review-rounds.md`, and the "Starting <phase>" rule moved to `plan.md — Sequence`. fix-bug, rebase-pr-stack, create-issue, and handoff gained their missing failure branches.
- **Audit criteria refreshed:** `docs/audit.md` maps each automated check to its test in `test/prose.test.ts` or `test/dist.test.ts`, renames prose criteria to `PR1`–`PR7` and severities to `S0`–`S2`, extends scope to `scripts/` and all manifests, and adds `C9` (subprocess and input safety) and `X6` (skill and agent inventory). `AGENTS.md` and `README.md` now state that `npm run build` runs all three builds.
- **Tighter rules, skills, and agents:** `fix-bug` requires evidence for each ruled-out cause; `review-feature` blocks plans whose TC tests cannot run before implementation as well as Simplicity and sibling-file overlap defects; `autopilot` runs chunks without invoking gated phases and passes `review-change` only user request/outcomes/constraints; `review-change` passes target worktree/PR refs and rules to child subagents; `delegation-pi.md` and `delegation-agy.md` forbid `fork` and author discussion on public boards; closed P0/P1/P2 gaps across `plan-stops.md`, `plan-stacks.md`, `plan.md`, `plan-changes.md`, `plan-review-scratch.md`, `documents.md`, `review.md`, `worktree.md`, `CORE.md`, `CODING.md`, and `frontend-design.md`.

### Fixed

- **Phase gates, record guard, patch modeling, and hooks:** restored `Status: approved` / `auto-approved` edits on already-approved plans in `guard-snapshot.ts` and anchored `LOG_VERBS` to plan prefixes; added `edit_file` `Edits` array support, canonical `read_file` skill checks, fail-closed `try/catch`, and latin1 `Append` in `agy-hook.ts`; canonicalized `skillRead` paths and prioritized gated phases in `codex-hook.ts`; hardened `guard-shell.ts` and `serial-check.ts` parsers and fixed `$DEV_LIB`/`sed --in-place` false positives; fixed symlink resolution, latin1 encoding, and CRLF handling in `patch.ts`/`record-guard.ts`; fixed non-ASCII repo path lookup and slug casing in `skill-read.ts`.
- **Shell reads, log writes, and harness adapters:** on Codex and Antigravity, a shell read of a gated phase's `SKILL.md` resolves `cd`, pushd, globs, and variables, and a read the gate cannot resolve is refused; where the issuing message is known, it must name the plan. Pi, DSH, and OpenCode share `core/adapter.ts` for phase entry, continuation, and fail-closed errors, and DSH refuses a phase load without an agent session. The record guard reads shell words unquoted, after runners and keywords, with `cd` tracked, so quoting or a relative path no longer hides a user verb or a stack log write; a log path and a write tool must share a segment, and heredoc bodies are data unless a shell or interpreter runs them. After a shell call, stack log lines in no dev CLI's shape are removed. `published` passes only from `reviewed` with a logged review-code pass at the plan's `Tip`, and a stack directory reached through a symlink is still judged.
- **Helper commands:** `dev-check` patches ignore the user's color, external diff, textconv, and `-diff` attributes, and refs reach Git as resolved SHAs. `dev-worktree remove` keeps a plan's `Base:` branch and refuses locked worktrees and ones outside the worktrees root. A timed-out run ends its whole process group. `renumber` and `drop` roll every plan back on any failure. `Stacks On:` needs its colon, `setHeader` keeps CRLF, patch anchors trim ASCII space only, the log lock treats an odd error as unheld and moves a stale lock aside by rename, and usage errors exit 2 in every `dev-*.js`.
- **Core utilities and harness adapters:** added `-z`/`--root` and Git exit-code checks across `check.ts` plus `trimSpace`, `b(os.tmpdir())`, `finally` fd cleanup, and `inlineTest` deletion checks; kept protected branches in `worktree.ts` `remove` and rejected non-plain refs in `create`; fixed `hashObject`/`docHash` error propagation, `reopenable`/`next` unknown-status handling, `passedAtTip` reset on reopen, numeric `pr*.spec.md` filtering, and `idReport` edge cases; added error boundaries in `pi/dev.ts`, `opencode/index.ts`, and `dsh/index.ts`, `workdir`/`dispose` fixes in OpenCode, and `~/` expansion in `hooks/commands.ts`.

## [1.1.1] - 2026-12-12

### Added

- **grill-me to autopilot in one session:** autopilot invoked after a grill-me brief in the same session takes that brief under `grill-me — Using the brief`, deciding for the user under autopilot's Decisions. With no input the brief is the requirement; with an issue it adds to the issue and wins where they conflict; a requirement text replaces it. autopilot passes the brief verbatim to fix-bug, design-feature, the direct edit, and review-change, and records it in a stop's handoff for resume.
- **grill-me offers autopilot:** when the recommended next step is fix-bug, design-feature, or a direct edit, grill-me also offers autopilot in the same session.

### Changed

- **Deferred brief questions under autopilot:** before delegating a direct edit, the main agent decides each deferred question it relies on; fix-bug's inspector returns them as open questions; design-feature's planner decides its own. fix-bug handles a deferred question under `grill-me — Using the brief` instead of restating it.

## [1.1.0] - 2026-12-11

### Added

- **Git rules:** `rules/GIT.md`, injected on every harness with `CORE.md` and `CODING.md`, owns ownership, protected branches, history, post-task cleanup, and pull requests. When a task completes, the agent removes the worktrees `dev-worktree.js` made and deletes the local branches the task created or fetched, keeping any whose change would be lost, protected and checked-out branches, an unpublished plan's Branch, and everything on a stop or handoff. Only rebase-pr-stack rewrites pushed history, and agents never merge a PR.
- **Review rules:** `rules/review.md`, loaded for any review, owns the reviewer, its rounds, findings, and code review, moved out of `artifact.md`. The main agent owns repairing each blocking finding; notes are reported.
- **Delegation rules:** `rules/delegation.md`, loaded before delegating, owns the subagent choice, the handoff, and where each subagent's model and effort come from; without subagents, each delegated step runs in the session one at a time.
- **Autopilot lanes:** `skills/autopilot/direct-edit.md` and `plan-backed.md` hold each route's handoff rows and steps, so a run loads only its own lane.
- **Stacks and documents:** `plan-stacks.md` gains Split (from `plan-spec.md`) and Merge forward; `documents.md` gains Revise; `plan-stops.md` stops a plan when a revise returns a question for the user.
- **AGENTS.md Goal:** every prose unit must be obvious, thin, easy to follow, loaded on demand, and never restated, and a reviewer blocks on a unit that fails one.

### Changed

- **Harness rules renamed:** `pi-swarm.md`, `opencode-agents.md`, `dsh-agents.md`, `agy-swarm.md`, and `codex-agents.md` are now `delegation-<harness>.md`, each linking `delegation.md` instead of restating it.
- **Pi and OpenCode models:** every role falls back to `opencode-go/deepseek-v4.1-flash`, at `#high` on OpenCode; a failed spawn retries the row's fallback, then `deepseek/deepseek-flash` (`#high` on OpenCode), skipping any model already tried.
- **Worktrees:** `worktree.md` is split into Commands, Scratches, and Plan worktrees (moved from `plan.md`); until a plan is `published`, its Branch is never rewritten, even before a push. Gate messages cite `worktree.md#plan-worktrees` and `plan-stacks.md#merge-forward`.
- **design-feature:** Write the spec, Keep it simple, and Split PRs fold into 3. Write the plan; Finish and Revise are now sections 4 and 5.
- **Thinner skills and agents:** skills, agents, and harness rules link the policy's owner instead of restating it, and every skill and agent description states only when to use it.
- **README:** the layout lists `GIT.md`, `delegation.md`, `review.md`, and the `delegation-<harness>.md` files.

## [1.0.7] - 2026-12-10

### Changed

- **Env-var models for Pi and OpenCode:** `rules/pi-swarm.md` and `rules/opencode-agents.md` read each role's model from an env var: `planner` from `$PI_PLANNER_MODEL`, `executor` from `$PI_EXECUTOR_MODEL`, `plan-reviewer` from `$PI_PLAN_REVIEWER_MODEL`, `code-reviewer` from `$PI_CODE_REVIEWER_MODEL`, `inspector` from `$PI_INSPECTOR_MODEL`, and every other role or step from `$PI_DEFAULT_MODEL`. The previous hardcoded model is the fallback when the var is unset or empty, and a failed spawn retries through the remaining models in order. OpenCode appends `#high` to a model value with no variant when the model's entry lists that variant, because an env var defines the model only, not its effort.
- **README:** the Pi and OpenCode agent model and effort rows describe reading each role's model from its `$PI_*_MODEL` env var, with the rule's fallback when unset.

## [1.0.6] - 2026-12-10

### Added

- **Pseudo code:** `artifact.md — Pseudo code` allows pseudo code only for a `CT-n` whose semantics depend on ordering, atomicity, or concurrency, or a `DD-n` that chooses an algorithm. The prose states every obligation the pseudo code shows. design-system gives its `<pre class="pseudo">` format, plan-schema allows it after a DD's fields, review-system and review-feature block on pseudo code that contradicts its prose, adds an obligation, or is used where it is not allowed, review-feature also blocks a plan's pseudo code that copies a `CT-n`'s, and review-code treats a difference from a DD's pseudo code alone as no departure.

## [1.0.5] - 2026-12-10

### Added

- **DSH delegation:** `rules/dsh-agents.md` keeps a reviewer on `subagent`, never the conversation-seeding `subagent_fork`, and has each role inherit the session's route: the `model` and `effort` of agent files and skills are Claude tiers, so a route is passed only where `list_subagent_models` allows it and the user names one. It states the fresh child's full handoff, the background completion, `send_message` continuity across rounds, and the default depth that keeps child reviews in the reviewer. The DSH adapter injects the rule; the Antigravity and Codex builds drop it.

### Changed

- **README:** DSH's agent model and effort row names `rules/dsh-agents.md`, and the Agents paragraph gives DSH its own delegation rule.
- **Review model wording:** `artifact.md` states the reviewer's model and effort as what the harness sets for a reviewer, and autopilot and run-stack defer the same way, instead of each claiming the skill's frontmatter.

## [1.0.4] - 2026-12-10

### Added

- **OpenCode delegation:** `rules/opencode-agents.md` gives `subagent` each role's model, with the model's effort variant where it lists one, and states the handoff a fresh child needs. It covers the background result and the `sessionID` follow-up, and that the built-in `general` agent runs a reviewer's child reviews itself. The OpenCode adapter injects the rule; the Antigravity and Codex builds drop it.

### Changed

- **README:** OpenCode's agent model and effort row names `rules/opencode-agents.md`, and the Agents paragraph gives OpenCode its own delegation rule.

## [1.0.3] - 2026-12-10

### Added

- **Temporary files:** `CODING.md — Temporary files` owns where throwaway files go and who removes them. Each task keeps scripts, logs, screenshots, saved patches, and the output or cache paths it passes to a test or tool run in one `mktemp -d /tmp/<slug>-XXXXXX` directory, never in a worktree other than a scratch or the main root. A subagent writes into its delegator's directory and never removes it. The agent that made the directory removes it before reporting or ending the session with a handoff, keeping only delivered or still-needed files, which it reports and records in any handoff. It never sweeps `/tmp` by pattern, and reports files the tests themselves leave as a test defect.
- **Scratch cleanup:** `worktree.md` removes each scratch the task created that `git worktree list` still shows before reporting or ending the session with a handoff, never one a running agent uses, after saving `scratch-diff` when a later step reads its changes. fix-bug saves its scratch's diff before a mid-diagnosis handoff.

### Changed

- **Temporary paths:** diagrams.md, frontend-design.md, plan-review-scratch.md, fix-bug, the inspector, create-pr, autopilot, split-pr-atomic, and rebase-pr-stack write their throwaway files, such as repros, patches, rendered SVGs, screenshots, and PR bodies, in the task's temporary directory instead of loose under `/tmp`.

### Fixed

- **Leftover run files:** split-pr-atomic's slice patches and PR bodies, and rebase-pr-stack's extraction directory, were never removed; their cleanup steps now remove the files the run put there.
- **Stack view alignment:** `dev-stack.js next --tree` and `--md` marked statuses and actions with emoji, which terminals draw two cells wide, so columns misaligned. They now use single-cell text symbols, such as `○` planning, `◇` approved, `▸` a runnable phase, and `✓` done.

## [1.0.2] - 2026-12-09

### Changed

- **grill-me asks every open choice that matters:** it asks each open definition, each decision `plan-spec.md — Decisions` gives the user, and each technical choice with two or more viable options that shapes the architecture, the database (schema, indexes, queries, transactions, consistency), a contract, a dependency, concurrency behavior, or code outside one module. It decides every other choice and lists it in the brief's Technical choices.
- **grill-me questions:** one question per turn, or up to four independent ones; each offers two to four options, the narrowest among them, compared in a tradeoff table with a recommendation.
- **grill-me stops only when settled:** it writes no brief while a question stays open. A deferral means decide later: the next step asks the user again, or decides it under autopilot.
- **grill-me brief:** adds Definitions, Outcomes, Technical choices, and Next step, and a "no change" route.

### Added

- **Using the brief:** `grill-me — Using the brief` owns how a next step takes a brief: the user's answers are not asked again, deferred questions are asked before the step relies on them, and an answer shown to rest on a false premise goes back to the user. design-feature, design-system, design-infra, and fix-bug link to it and map the brief into their own artifacts; the planner follows it under autopilot.

## [1.0.1] - 2026-12-09

### Fixed

- **Pi delegation authorization:** `rules/pi-swarm.md` said artifact.md's no-subagent fallback never applies while pi-swarm is loaded, while pi-swarm's `swarm` tool forbids starting a swarm the user did not ask for. An agent that obeyed the tool had no valid path. The rule now authorizes `swarm` without `/swarm` for each delegation the dev skills and rules call for, as `rules/agy-swarm.md` does, and the fallback applies when `swarm` is unavailable or the user declines it.
- **Test scratch cleanup:** the test helpers now remove every scratch directory they create under `/tmp` when the test process exits; repeated `npm test` runs had filled `/tmp`.
- **Worker gates on Pi:** pi-swarm's default `workerExtensions: "none"` keeps the dev extension, its rules, and its gates out of every worker. `rules/pi-swarm.md` now requires `workerExtensions: "load"` in `pi-swarm.json`.

### Changed

- **pi-swarm 0.3.5 or later:** the waiting rules follow 0.3.5. `swarm_wait` returns at once, with the posts that would wake the member or with `parked`; on `parked`, the member ends its turn. The runtime parks an idle worker that has no park, and a reload returns workers as stopped, revived by the next post that would wake them.
- **Worker thinking level:** set `workerThinkingLevel: "high"` in `pi-swarm.json`; `defaultThinkingLevel` in `settings.json` applies only without it.
- **README:** Pi is described with and without pi-swarm instead of as a harness without subagents.

## [1.0.0] - 2026-12-08

- Test-first proof for autopilot's direct edit, checked by `dev-check.js sequence` and `dev-check.js red`; autopilot creates each direct edit's worktree from `origin/<Base>` (#97).
