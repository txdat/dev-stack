# Changelog

All notable changes to the `dev` plugin are recorded here. Versions follow the plugin manifests.

## [1.4.11] - 2027-01-02

### Changed

- **Direct edit or plan by risk:** a unit that fits one PR is `contained`, and takes a direct edit, unless its change is irreversible, or touches concurrency, security, payment calculation, the data schema, an incompatible or outside API contract, or a call to an external service when no test environment of it that the team manages can check the change. It used to be `contained` only within one module, with no change to a contract, data model, dependency, or rollout behavior (`rules/scope.md`).
- **Results kept by an optimization:** when a `fix`, `feature`, or `refactor` with a Measurement must keep results identical, its `edit.md` names a test that passes both before and after the change. A new one goes in a `test(update)` commit before the change.

## [1.4.10] - 2027-01-01

### Added

- **`autopilot-design`:** runs autopilot's triage, design, plan review, and auto-approval without delivering anything. A complete run ends with `READY_FOR_RUN_STACK: <unit> ...`, and `run-stack <unit> ... --auto-approve` delivers those units on the same harness or another. Given an `autopilot-design` handoff, `run-stack` reports `autopilot-design <handoff path>` as the way to continue.

## [1.4.9] - 2027-01-01

### Added

- **Run brief:** a request that `design-feature` splits into two or more units gets `docs/plans/<issue>_<slug>_brief.md`, the one source of its goal, outcomes, and what counts as done. Each plan and `edit.md` cites the outcomes it serves, and only the main agent edits the file (`rules/run-brief.md`).
- **Outcome check:** once every unit of a run brief is delivered, `run-stack` gives each outcome a result with its evidence. Units that share a Base are combined in a scratch and verified by a fresh reviewer. A failure stops for the user.

### Changed

- **Ambiguous outcomes:** `design-feature` and `autopilot` list a request's outcomes before splitting it, and ask about each one whose readings give the user different results. `autopilot` used to take the narrowest option.

## [1.4.8] - 2026-12-30

### Added

- **User-only approval command:** `dev-stack.js approve <plan> --user` and `/dev-stack-approve <spec file>` set `Status: approved` without an autopilot claim. It accepts a `ready` plan whose review by `review` still holds, or upgrades an `auto-approved` plan to `approved`, when its parent is `approved` or later; it logs `approve approved at <hash>` so `auto-reopen` treats it as the user's approval. Agents are blocked from running `approve --user` from bash, while `approve <plan>` keeps the autopilot `auto-approved` flow.

### Changed

- **`dev-stack.js next` output:** defaults to a JSON array of `{ plan, path, status, parent, action, reason }` objects (shortened names with the full plan `path`), keeps `--tree`, and removes `--tab` and `--md`; `/dev-stack-next` accepts only `--json` and `--tree`. `run-stack` reports the tree from `next <root> --tree`.

## [1.4.7] - 2026-12-30

### Changed

- **Pi delegation `workerExtensions` check:** `rules/delegation-pi.md` now accepts either `workerExtensions: "load"` or an explicit path array containing the dev Pi extension (`$DEV_LIB/pi/dev.js`) in `$HOME/.pi/agent/pi-swarm.json` (for `pi-swarm` 0.5.3+).

## [1.4.6] - 2026-12-30

### Changed

- **DSH delegation:** `rules/delegation-dsh.md` reads each role's model from its `$PI_*_MODEL` env var, else `$PI_DEFAULT_MODEL`, else the session's route, converts a `#<level>` or `:<level>` suffix to `reasoning_effort`, and uses a route only where `list_subagent_models` lists it. The worker template drops the nonexistent `cwd` argument, starts independent delegations together, and states completion and `wait_agent` waiting.
- **No `sleep` in shell commands:** `rules/CORE.md` bans `sleep`, even once, outside a readiness probe for a service the current step needs, and that probe must stop at a fixed attempt count or timeout. Before, only looping on it was banned. On DSH, the main agent ends its turn instead of calling `wait_agent`; only a reviewer waiting on its own children calls it.
- **External claims need evidence:** a claim about an external CLI, protocol, API, or SDK that rules out an option or justifies a workaround needs a probe of the claimed behavior, or the authoritative spec or source for that version (`rules/design-principles.md`). Without either it is `unverified`, and only the user may accept it: `design-feature` asks, `review-feature` blocks a decision that lacks both, and `autopilot` stops.
- **`review-change` uses at most two agents per round:** the reviewer writes a brief and starts one finder, which runs all three passes over every file and checks the reviewer's suspects. The reviewer then verifies the finder's candidates and gives the verdict, and the report lists what was dropped and why. Before, each pass, each group of 10 files, and each candidate took its own subagent, with no cap (#170).
- **Project rules bind design, implementation, and review:** `design-feature`, the executors, and the reviews read the project's `AGENTS.md`, `CLAUDE.md`, and the rule files they mention (`rules/project-rules.md`). `dev-check.js rules` lists them for a set of paths, and the main agent gives each subagent the same list. A design that breaks a rule needs the user's own words, also under `autopilot`. A requirement that demands what a rule forbids is a Rule conflict, which stops the work for the user instead of blocking code that follows the rule. Before, design was never told to read these files, and reviews ranked the requirement above them (#169).

### Fixed

- **Serial check:** `vitest --maxWorkers=1` and `--maxWorkers 1` pass, as they already did for Jest.
- **Pi 1.11+ path handling:** `read`, `edit`, and `write` tool paths keep a leading `@`, so the Pi adapter resolves the same path Pi does. The adapter now requires Pi 1.11 or later.

## [1.4.5] - 2026-12-25

### Changed

- **`autopilot` splits the work itself and gives each plan-backed unit its own planner:** the main agent splits and routes the units and writes each `edit.md`. The planners design their units in parallel, and delivery starts once every unit is written or stopped. Before, one planner designed every unit. A planner returns a unit that was split wrongly, or that fits a direct edit, instead of writing it.
- **`run-stack` keeps one planner per stack for its revisions,** under autopilot the one that designed the stack, instead of one per plan as since 1.2.3.
- **A kept reviewer or planner stays after its context is compacted;** the main agent starts a fresh one only when the kept one can no longer continue.
- **`explain` always writes an HTML page with the whole explanation:** it fills `explain/template.html`, which has a contents list, numbered steps, and phone and print layouts. The conversation gets only a short brief and the page's path. Before, the page was written only for three or more steps or on request, and held only the diagrams.
- **`design-system` writes its document from a template:** `design-system/template.html` gives every architecture document the same light layout, with its header, sections, and IDs in place.

## [1.4.4] - 2026-12-24

### Changed

- **`dev-stack.js next` shows open repairs on `review-code`:** after a review-code `needs-changes`, `review-code`'s reason names the round and the reviewed SHA until the Branch changes, then the next round. `execute-feature` and `review-code` also show `Failed fixes: <n>/<limit>`, so a session that lost its context sees that a repair is open.
- **Pi delegation requires pi-swarm 0.4.7 or later:** a worker opens its result post with `[done]`, so the runtime can stop it when live slots run out and revive it on the next mention. A reviewer waits on its own children with `swarm_wait({ from: [...] })`, so no other member's post wakes it.
- **Subagents write long returns to a file:** a return keeps its fixed lines, a new `Report: <path>` line, and at most three sentences. The detail goes to a file under `docs/handoff/<session-id>/` beside the session's handoff (falling back to the task's temporary directory), so it survives compaction and `/tmp` cleanup while the main agent reads only what its next step needs. An executor writes the per-TC report to a file of its own, which the reviewer gets by path.

### Added

- **Handoff template:** every snapshot takes one fixed form, with the running skill and step, reviews, failed fixes, subagents, units, and decisions.
- **`run-stack <handoff path>`:** run-stack continues its own run from a handoff, as autopilot does: it skips delivered units and picks each other unit up in its lane.
- **Checkpoints:** autopilot and run-stack write the session's handoff snapshot after design, after each unit, and at each step of a direct-edit unit, not only on a stop. After compaction, the main agent restores from that snapshot and `dev-stack.js next`, and checks for running subagents before it starts one.

## [1.4.3] - 2026-12-23

### Changed

- **`dev-worktree.js create` links dependencies itself,** so no skill runs `link-deps` after it. When linking fails, it removes the worktree and any branch it made, so a rerun starts clean. `link-deps` stays for other paths and reused worktrees.
- **`dev-stack.js code-review <plan> pass` takes the reviewed SHA** and refuses when it is not the Branch tip, so a pass never covers a commit the review did not read. `needs-changes` is unchanged.
- **Subagent returns open with fixed lines** (`Verdict:`, `Stopped:`, `Tip:`, `Commits:`, `Check:`, `Failed fix:`), under the new Return section of `delegation.md`. Prompts give files by path and never paste them. `run-stack`'s code repair handoff is now a table.
- **`dev-stack.js code-review <plan> pass` sets `Status: reviewed` and `Tip:`** after it logs the pass, so the main agent no longer edits either line.
- **`review-change` blocks a missed requirement:** a new Requirement class covers an outcome or measured target the change misses, including one the `edit.md` narrowed without the user.
- **Speed and resource work is measured before design:** `edit.md` gains a Measurement section with the command, the value at Base, and the target. The chunk reruns it at its final tip, and autopilot stops when Base does not show the cost.
- **`run-stack` delivers one unit at a time.** A direct-edit chunk runs `dev-check.js sequence` before it returns.
- **`dev-check.js artifacts` lists plan-like IDs** in added lines, and `execute-feature` runs it before `implemented`.

## [1.4.2] - 2026-12-23

### Changed

- **`run-stack` keeps each lane in its own file:** the plan-backed lane moved from `SKILL.md` to `run-stack/plan-backed.md`, beside `direct-edit.md`, so a run loads only the lanes its units use. `SKILL.md` keeps what both share: the paths, the lane choice, and who decides.

### Fixed

- **`autopilot`:** Deliver no longer passes `run-stack` a unit it just stopped, such as when the fetch of its Base failed, and skips `run-stack` when no unit remains.
- **`run-stack` direct-edit lane:** a rerun without a handoff recreates a missing worktree before it resumes the edit, fetches Base before it compares the branch with it, and takes up a branch that is only on `origin` with its commits.

## [1.4.1] - 2026-12-23

### Added

- **`edit.md`, the work order of a direct-edit unit (`rules/edit.md`):** `design-feature` writes it at `docs/plans/<issue>_<slug>/edit.md`, with the requirement, edit points, decisions, and bug evidence. It has no ACs, TCs, or status, and no gate reads it.
- **`skills/README.md`:** a diagram of the whole flow from a request to PRs, driven by the user or by autopilot. It replaces `skills/autopilot/README.md`.

### Changed

- **`design-feature` splits and routes all work:** it records each need between changes, groups changes into units, and routes each unit to a direct edit or plan-backed delivery under the new table in `scope.md`. The brief shows units, needs, and routes, and the user can change a route the table does not fix. Before, it wrote plans for every unit.
- **`run-stack` delivers both lanes:** it takes one or more paths, each a root plan or an `edit.md`, and a stopped unit no longer holds back the others. The direct-edit lane moved from autopilot to `run-stack/direct-edit.md`, and can resume an interrupted edit or send a unit back to `design-feature`.
- **`autopilot` is one line:** triage, create-issue, `design-feature`, `run-stack`. It creates the issue before routing, so the route is in the report instead of the issue. `autopilot/plan-backed.md` is gone.
- **`fix-bug` hands a requested fix to `design-feature`,** unless the user asks for the fix without it.
- **`delegation.md` owns the missing-input rule:** a missing input is supplied before a subagent starts, never guessed.
- **`explain` runs at high effort.**
- **Pi delegation requires pi-swarm 0.4.6 or later:** the floor rises from 0.3.9, so the `swarm_wait` delivery fixes (no repeated delivered posts, a capped wait advances past omitted posts) and the authorization hardening are covered, and Pi 1.10.0 or later comes with it through pi-swarm 0.4.0. `delegation-pi.md` no longer says `add` turns the board tools on, since they are active from the start since pi-swarm 0.4.1.

### Fixed

- **`dev-stack.js tree`:** it skips a directory that holds an `edit.md` and no plans, instead of reporting a broken stack.

## [1.4.0] - 2026-12-21

### Changed

- **The gate's scope is mistakes and shortcuts, not deliberate evasion:** checks that only stopped an agent set on evading the gate are removed. These are refusals of symlinked plans, of globbed or unresolvable `SKILL.md` reads, and of heredoc scripts or inline interpreter code naming a stack log. Also removed: `eval` unwrapping, fake dev-CLI copy detection, brace expansion of log paths, and snapshot link replacement. The check after each shell call still restores a stack log or plan changed outside dev-stack. `plan-gate.md`, `plan.md`, and `docs/audit.md` C2 state the narrower scope.
- **A stop no longer keys on `Tip:`:** editing only a plan's `Tip:` line no longer ends an ordinary stop. A stop recorded before 1.4.0 keyed on `Tip:` too, so each such stop ends once after the upgrade; `dev-stack.js stop` records it again where it still holds.
- **`AGENTS.md` and `docs/audit.md`:** prose must be cache-stable, and code keeps the thinnest footprint and fastest tool call. The audit uses one auditor, a footprint baseline, criteria C10 and C11, and fix kinds with the smallest diff.

### Fixed

- **Protected-branch guard:**
  - It refuses merge, pull, cherry-pick, revert, and `am` onto a protected branch. A merge or pull from the remote branch named like the checked-out branch syncs it and passes (`GIT.md`).
  - It judges each command at the directory and HEAD it sees, following `switch -c`, `checkout -b`, `--detach`, and `cd ~`. After an unknown `cd` it skips HEAD checks but still refuses a push naming a protected branch.
  - `-n` means no-commit only for cherry-pick and revert, and option values are no longer read as refs.
- **Shell guard:** `cp`, `install`, and `ln` write only their destination. A `$(` inside double quotes no longer hides the commands after the quote, so `echo "built $(date)" && git commit` on `main` is refused. After a refused move, the copy and any empty log the call created are removed.
- **Concurrent verdicts:** `review`, `code-review`, and `fix-failed` check the stop and count the round under the stack log's lock, so parallel verdicts count each round once and stop at the limit. When the lock cannot be taken, they record nothing and ask for a retry.
- **Gate:** consecutive proof commits are allowed. On Pi, DSH, and OpenCode, a blocked phase load gets the "Starting <phase> on <plan path>" hint with up to three runnable plans. A relative plan mention that exists gets its full path in the refusal. The post-call check keeps the user's approval that `dev-stack.js next` or `check` logged during a call naming no dev CLI.
- **Serial check:** `--listTests`, `--showConfig`, and `--list` pass.
- **Cleanup:** removed the dead `recent-issues` and `recent-prs` utilities, `SPACE`, and `docHash`; prompt matchers use ASCII-only space classes; `delegation-pi.md` updated.

## [1.3.0] - 2026-12-19

### Changed

- **`create-qa-checklist` and `run-qa-checklist` cleanly separate manual QA from autotests:** `create-qa-checklist` now writes a pure manual QA checklist without agent notes, target record IDs, or runtime paragraphs. `run-qa-checklist` converts automatable scenarios into reusable automated tests under the gitignored `autotest/` directory beside the checklist, asks the user for missing run inputs (target, account env vars, existing data, or local start command), classifies irreversible/production-mutating/human-judgment scenarios as `manual`, reads secrets only from environment variables inside generated tests, and writes evidence reports under `log/`.
- **`AGENTS.md` prose workflow:** prose edits that change meaning now start with a short pre-edit design check (stopping for user approval on cross-unit coupling or open scope tradeoffs), `Check consistency` stops on unapproved policy contradictions instead of silently rewriting another file's policy, and re-reviews keep the same reviewer for delta re-reviews under `review.md — Rounds`.

### Fixed

- **Gate, guard, and parser hardening (audit S0 & S1):**
  - `bin/agy-hook.ts` now fails closed on `run_command` skill-read mapping errors, propagates `args.Cwd` into `gateCheck` (Pre/PostToolUse), encodes `conversationId` reversibly, and expands `~/` on `write_file` with `Append: true`.
  - `guard-snapshot.ts` now preserves event-suffix multisets for protected log lines (catching in-place verdict rewrites such as `needs-changes` → `pass`), restores deleted `cleared` and `reopened` lines, enforces frozen `Spec:` headers alongside `record-guard.ts`, and makes `restoreFile`/`linkCandidates` atomic with preserved error causes.
  - `record-guard.ts` and `patch.ts` now check both lexical and `realpathM` paths for symlinked runbooks/plans, resolve `*** Update File:` targets via `realpathM`, splice anchored pure-add hunks at their anchor, and chain multiple updates to the same file.
  - `skill-read.ts` now uses quote-aware tokenization with `#` comment stripping, catches `${!...}`/`printenv`/ancestor-glob bypasses, fixes false blocks on spaced plugin roots and non-path `SKILL` arguments, and follows symlinked `docs/plans` directories.
  - `plan-lib.ts` splits on `│` outside the byte stop class (fixing UTF-8 paths containing bytes `0xE2`, `0x94`, or `0x82`), accepts 64-char SHA-256 `Tip:` hashes, and hardens `lockLog` stale-lock recovery.
  - `guard-shell.ts`, `guard-git.ts`, and `serial-check.ts` close wrapper flag-arg, `sh -c`/`bash -c`, unquoted heredoc, `--repo`, `--dry-run` option-value, `awk -iinplace`, `python3.x`, `eval`, `npm exec -c`, and discrete serial-flag bypasses while eliminating quoted-redirect and `--version` false positives.
  - `dsh/index.ts` resets `state.phase` on ungated skill loads and passing typed phases, clears `state.assistant` on new user messages, and decodes `verdict.block`/`postBlock` as UTF-8; `pi/dev.ts` preserves non-UTF-8 bytes in `piEdited`; `hook.ts`/`agy-hook.ts`/`codex-hook.ts` isolate `serialCheck` errors and `codex-hook.ts` propagates `workdir` into `gateCheck`.
  - `doc.ts`, `id-report.ts`, `stack.ts`, `stack-doc.ts`, `gate-check.ts`, `config-path.ts`, `worktree.ts`, `check.ts`, `publish.ts`, `utils.ts`, and `sys.ts` fix HTML comment/same-line `<pre>` parsing, `\bsatisfies\b` boundaries, frozen `ready` plan reopening, case-insensitive lockfile and parent-branch checks, symlinked scratch/plan containment, `--end-of-options`/`--flag=` argument safety, and `replaceBytes` `EEXIST` safety.
- **Prose and contract alignment (audit S0 & S1):** fixed `autopilot/plan-backed.md` approval-state routing on `plan-changes.md` stops, aligned `autopilot/{decisions,SKILL,resume}.md`, `plan-gate.md`, `plan-stops.md`, `delegation-{pi,opencode,agy}.md`, `design-principles.md`, `run-stack`, `review-code`, `review-change`, `rebase-pr-stack`, `design-system`, and `planner.md`.

## [1.2.10] - 2026-12-19

### Fixed

- **`run-qa-checklist` keeps secrets out of the conversation:** it checks account variables without printing them, logs in once per account with a shell command that saves session files in the task's temporary directory and prints only the status and user ID, and loads those files into the browser tool and HTTP requests. It never types a secret, nor views auth headers, cookies, sessions, or login bodies; a scenario that would is `blocked`. Account switches within a scenario and `logged out` scenarios have defined sessions.
- **`run-qa-checklist` checks the target before running:** each account's login and user ID are verified, and two roles resolving to the same user block their scenarios. Before any database query, it confirms that the Database MCP or the named database CLI connects to the target's database, else it queries nothing. The build is read from the build source `## Environment` names.
- **`run-qa-checklist` does screen steps in the browser:** the API fallback applies only when no browser tool is installed or it cannot do the step, and is named in the scenario's `Note`.
- **`create-qa-checklist` writes what the run needs:** `## Environment` records each account's role and an agent paragraph (login, user-ID read, build source, database and CLI, per target). `Setup` creates data the screens cannot, with a matching `Cleanup`, or lists record IDs per target; otherwise the scenario is open. The account goes in `Before you start`, and an account switch is its own step.

## [1.2.9] - 2026-12-19

### Changed

- **Antigravity uses `gemini-helium` for `haiku` and `sonnet` roles:** `scripts/build-agy.ts` maps `haiku` and `sonnet` to `gemini-helium` instead of `gemini-4-hydrogen` (matching `agy models`, which exposes `gemini-helium-{low,medium,high,xhigh}` without `-4-`). `test/agy.test.ts` and `README.md` are updated to match.

## [1.2.8] - 2026-12-18

### Fixed

- **QA checklist skills close their open branches:** a scenario whose expected result no source settles stays in the checklist as `Expected: open — see Questions`, and `run-qa-checklist` marks it `blocked` without running it. Agent notes gain a machine `Cleanup`, and `Check`, `Setup`, and `Cleanup` may be `none` for behavior not built yet. A failed start command, setup, or cleanup now has a defined result: `blocked`, or the new `not run`, with the reason in the report's `Stopped early:` line. A `blocked` result is never overwritten.
- **`run-qa-checklist` selects before it starts anything:** `--only`, `--smoke`, or every scenario. Both options together, a list naming a missing ID, or a `## Smoke` of `none` stop the run without writing a log, as do a missing target and a production target the user has not named.
- **Checklists stay stable across updates:** `QA-<n>` IDs are kept and new ones never reuse an earlier number, `## Smoke` is rewritten on update, and `create-qa-checklist` reads the existing code (and a PR's diff) for screen names and agent notes. A local build is marked `-dirty` when tracked files have uncommitted changes. `artifact.md` now owns the language of QA run reports too.

## [1.2.7] - 2026-12-18

### Added

- **`create-qa-checklist` and `run-qa-checklist`:** the first writes `docs/qa-checklist/<issue>_<slug>/checklist.md` from an issue, a PR, or a plan, as plain-language scenarios a newcomer can test by hand, with agent notes for automated runs. The second runs a checklist against a running app, without changing code, and writes a report with evidence under the checklist's uncommitted `log/`. With `--comment`, each posts its result to the issue, else the PR.

### Changed

- **A runbook is now `docs/runbook/<issue>_<slug>/runbook.md`, renamed from `rb.md`:** the gate, `doc-check`, and `doc-review` no longer recognize `rb.md`. Rename each existing runbook with `git mv docs/runbook/<dir>/rb.md docs/runbook/<dir>/runbook.md`.

## [1.2.6] - 2026-12-17

### Fixed

- **Pi keeps the cached prompt prefix when the system prompt changes mid-session:** the Pi extension now adds the rules as a `dev_rules` system-prompt section instead of returning a whole `systemPrompt`. A returned prompt made Pi fold every system message into the request head, so a skill, tool, or context-file change dropped the provider's whole cached prefix, even on models that accept mid-conversation system messages. The extension still chains onto the prompt as before on a Pi without `systemPromptOptions`, or when an earlier extension forced the prompt.

## [1.2.5] - 2026-12-17

### Changed

- **`dev-stack.js next` views cut only the plan prefix every plan shares:** the default `--tab` rows now shorten plan paths as `--md` and `--tree` already did, and all three views cut only the directory prefix their rows share — down to `pr<N>` when one directory holds every plan, and no further when they span directories. All plans in a stack share the root's directory, so `run-stack` joins that directory to the name for the plan path its steps take.

## [1.2.4] - 2026-12-16

### Changed

- **Cheaper default models:** steps that orchestrate or check against code drop from Opus to Sonnet. `run-stack` and `rebase-pr-stack` run on `sonnet` at `medium`; `autopilot`, `review-feature`, `plan-reviewer`, `design-infra`, and `review-infra` run on `sonnet` at `high`. Design, bug diagnosis, architecture review, `grill-me`, and `split-pr-atomic` stay on Opus. The Codex and Antigravity builds map `plan-reviewer` to their Sonnet-tier model.

## [1.2.3] - 2026-12-16

### Changed

- **One planner per plan:** run-stack's revise steps no longer share one planner across the whole stack. The main agent keeps one planner for each plan's revision rounds, never reuses it for another plan, and starts a fresh one for the same plan wherever `review.md — Rounds` starts a fresh reviewer. Each planner it starts gets the plan's path and the paths of the plans below it. autopilot keeps design-feature's planner only until it returns its stacks and finishes any reshape. Reviewers are unchanged.

## [1.2.2] - 2026-12-16

### Added

- **Question the request:** `design-principles.md — Question the request` lists five reasons against doing a request as asked, each needing evidence such as a `file:line`, a doc, a commit, an issue, or a PR: already met, symptom only, disproportionate, reverses a decision, and duplicate. When one holds, the main agent asks the user one question that cannot be deferred: the change as asked, a narrower change or the fix of the cause, or no change. grill-me asks it first, or as soon as a reason holds, and a choice of no change ends the interview with Next step No change. autopilot gains a Merit triage step that stops for the user. A unit the user drops ends with no change, skips Route and Issue, and is reported with its `Triage` section.

## [1.2.1] - 2026-12-14

### Changed

- **No Pi SDK dependency:** the Pi extension imports only types from `@earendil-works/pi-coding-agent`, declared in `types/pi.d.ts`, and inlines the two guards it used, so the build emits no import of the SDK and the package no longer installs it. Pi no longer loads a second copy of the SDK when it starts the extension: `pi --mode rpc --no-session` went from about 1.2 s to about 490 ms with two other packages installed, and the extension alone now adds about 25 ms. `test/dist.test.ts` fails if a built file imports the SDK or `package.json` depends on it.

### Fixed

- **Pi workers return results on the board:** `delegation-pi.md` states that a worker returns its result in a board post that mentions its spawner, since its final reply reaches no one. Every spawner, a reviewer starting child subagents included, says so in the `brief` and never asks for the result as a final reply; a worker posts its result even when its brief says otherwise. A reviewer's children had replied instead of posting, and the review stalled ([txdat/pi-swarm#142](https://github.com/txdat/pi-swarm/issues/142)).

## [1.2.0] - 2026-12-12

### Added

- **Protected-branch guard:** before a shell call, the record guard refuses `git commit` while HEAD is a protected branch, and `git push` to a protected destination, including `--all`, `--branches`, and `--mirror`. It reads the command's words, so Git run through an alias, a variable, or a script is not caught, and it knows Base only when Base's name is itself protected. Like the rest of the record guard, a failure of the guard itself passes the call with a warning.
- **Monorepo dependencies and `red --cwd`:** `dev-worktree.js link-deps` links installed dependencies at the root and beside each tracked manifest, such as `api/node_modules`. `link-deps` and `isolate-dep` take paths relative to the worktree, and nothing writes through a linked parent. `dev-check.js red --cwd <dir>` runs the proof command from a project subdirectory.
- **Diagnosis needs evidence:**
  - `CORE.md — Work`: before running a diagnostic check, state how its result differs between the open hypotheses, and never run one whose every result fits all of them.
  - `CODING.md`: a flag, limit, or toggle read from storage is not its runtime value; name the code that resolves it, or measure it.
  - fix-bug rules out a cause only by citing a command, test, or log, and reports any other exclusion as `unverified`. It reproduces on an equivalent reachable surface when the reported one is out of reach, and asks for the reporter's client evidence. Its Proposal lists each cause with its verdict.
  - The inspector and autopilot return the evidence or access a diagnosis needs; autopilot's bug stop asks the user for it and records it in the handoff.
- **Project-instruction review:** `agents/code-reviewer.md` gains a `project-instruction review` job. autopilot runs it in a fresh reviewer on a direct edit when the project's instructions require a review. Its rounds count under `review.md — Rounds`, and blocking findings at the third round go to the user.
- **Audit guide and automated prose checks:** `docs/audit.md`, linked from `AGENTS.md`, defines the criteria for auditing prose (`PR1`–`PR7`), `core/` and adapters (`C1`–`C9`), and their contract alignment (`X1`–`X6`), with severities `S0`–`S2`, a finding format, and accepted exceptions. `test/prose.test.ts` enforces at most one `such as` list per unit, no `bin/<name>.ts` name in Markdown under `plugins/dev/`, and that every shared rule is reachable by a link. `test/dist.test.ts` checks links and anchors in all three builds.

### Changed

- **Agents own their `model` and `effort`:** every harness takes a subagent's model and effort from its agent file. Review skills no longer override them in `delegation-agy.md`, `delegation-codex.md`, or the Antigravity and Codex builds. `design-infra` and `review-infra` match `planner` and `plan-reviewer`. A reviewer's child subagents run on the reviewer's model and effort, which its handoff carries, and a retried child uses the reviewer's row.
- **Thinking level by model suffix:** Pi delegation requires pi-swarm 0.3.9 or later and sets a worker's thinking level with a `:<level>` suffix on its model: the suffix already there, else the level the user names, else `:high`. `pi-swarm.json` no longer needs `workerThinkingLevel`. OpenCode follows the same order with `#<variant>`. Because both read the `$PI_*_MODEL` variables, each converts the other's suffix first.
- **TC tests must run before their implementation:** a plan names the throwing stubs a TC's test needs under the step that adds the code, and review-feature blocks a TC whose test cannot run where `plan-verification.md` runs it, such as one needing a regenerated client.
- **Usage errors exit 2:** every `dev-*.js` CLI, `dev-check.js` and `dev-utils.js` included, exits 2 on a usage error; 1 still means a block or a failure.
- **Rules match the gate:**
  - `plan-gate.md` lists the gate's new refusals and what it cannot catch, such as two plans that share a Branch.
  - `worktree.md` describes `remove`'s refusals and that it keeps a plan's Base branch.
  - `plan-stops.md` names the counts `reopen` and `auto-reopen` restart.
  - `review.md` takes the reviewer's agent file as an input, and leaves plan round counting to `plan-review-rounds.md`.
  - The `Starting <phase> on <plan path>` rule moved from `CORE.md` to `plan.md — Sequence`, and the PC Check FAIL rule moved to `plan-spec.md`.
- **Tighter rules, skills, and agents:**
  - fix-bug, rebase-pr-stack, create-issue, and handoff gain their missing failure branches.
  - review-feature also blocks Simplicity defects and plans that overlap a sibling's files.
  - review-change passes its target's worktree, PR refs, and rules to child subagents.
  - `delegation-pi.md` and `delegation-agy.md` forbid `fork` and author discussion on public boards.
  - Restated policy is replaced by links to its owner across the rules, skills, and agents.
- **Contributor docs:** `npm run build` runs `build:claude`, `build:agy`, and `build:codex`, and the gated phase list lives in `GATED_PHASES` in `hooks/commands.ts`.

### Fixed

- **autopilot chunks no longer blocked:** autopilot's direct-edit, review-fixes, and code-repair chunks told the executor to run execute-feature, which the gate refuses without an approved plan. Chunks now never invoke a gated phase.
- **Gated skill reads:**
  - On Codex and Antigravity, a shell read of a gated phase's `SKILL.md` resolves `cd`, `pushd`, globs, variables, `~/`, `$HOME`, `$PLUGIN_ROOT`, and symlinks. A read the gate cannot resolve is refused, and where the issuing message is known, it must name the plan.
  - Pi, DSH, and OpenCode share one adapter for phase entry, continuation, and fail-closed errors. DSH refuses a phase load without an agent session.
  - Each hook process denies when the phase gate fails, and Antigravity's hook handles `edit_file` edit arrays.
- **Record guard:**
  - Quoting, a relative path, a runner, or a shell keyword no longer hides a user verb or a stack-log write, and `cd` is tracked.
  - A heredoc body is data unless a shell, an interpreter, or a writing tool such as `tee` or `sed` takes it, and `$DEV_LIB` and `sed --in-place` no longer cause false blocks.
  - After a shell call, a stack-log line in no shape a dev CLI writes is removed.
  - A stack directory reached through a symlink is still judged.
  - `published` passes only from `reviewed` with a logged review-code pass at the plan's `Tip:`.
  - Re-saving `Status: approved` or `auto-approved` on an approved plan is no longer refused.
- **Helper commands:**
  - `dev-check` reads patches with the user's color, external diff, textconv, and `-diff` settings off, so none hides a conflict marker, and passes refs to Git as resolved SHAs.
  - `dev-worktree remove` keeps protected branches and a plan's Base branch, and refuses locked worktrees, scratches, and worktrees outside the worktrees root. `create` rejects refs that are not plain branch names.
  - A timed-out run ends its whole process group, and a program a signal kills exits 128 plus the signal.
  - `renumber` and `drop` put every plan back when any step fails, and `stack` reports a leftover `.renumber-*` file.
  - Only a `Stacks On:` line with its colon is a header; `setHeader` keeps CRLF line breaks; patch anchors match non-ASCII text.
  - The stack-log lock treats an unexpected error as unheld and moves a stale lock aside safely.
  - Changing Status between unapproved statuses ends an ordinary stop, as `plan-stops.md` states.
- **Core utilities and adapters:**
  - Git calls check their exit codes, and hash and diff failures propagate instead of passing silently.
  - Reopen resets the logged pass.
  - Only numeric `pr<N>.spec.md` files count as plans.
  - The ID report parses range boundaries and table rows correctly.
  - Paths with non-ASCII characters resolve.
  - The OpenCode, Pi, and DSH adapters gained error boundaries; OpenCode honors a shell call's `workdir`.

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
