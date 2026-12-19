---
name: run-qa-checklist
description: "Convert a manual QA checklist from create-qa-checklist into automated tests, run them against a running app, and write a report with evidence, without changing application code."
model: sonnet
effort: high
---

# /run-qa-checklist — Run a QA Checklist

Pass a checklist path from [create-qa-checklist](../create-qa-checklist/SKILL.md), and optionally `--env <URL or name>`, `--only QA-1,QA-3` or `--smoke`, and `--comment`. The skill converts automatable scenarios into automated tests under `autotest/` beside the checklist, runs them against a running app, and writes a report under `log/`. It never changes application code, commits, or adds tracked files to the repository; [fix-bug](../fix-bug/SKILL.md) takes a failure when the user asks.

## Select

Select scenarios before starting anything: `--only` selects the IDs it lists, `--smoke` the `## Smoke` list, and without either, every scenario.

Stop without writing to `autotest` or `log`, and tell the user why, when `--only` and `--smoke` are both given. Stop the same way when the selected list is `none` or missing, or names an ID the checklist lacks.

## Target

Read `--env`, the checklist's `## Environment`, and repository configuration, such as `package.json`, `.env.example`, or an existing test runner config, to learn the target, start command, and test environment variables.

Ask the user before classifying when either of these is missing or unclear:

- the target URL or name;
- whether to run against production, when `## Environment` or the user calls the target production and the user has not named it in the current task.

## Classify

Inspect the codebase to map each selected scenario to the app's screens, selectors, routes, API endpoints, and installed test runner.

Mark a selected scenario `manual` before generating tests when:

- the target is production and the scenario mutates data;
- the scenario performs an irreversible action, such as sending a real email, charging a real payment, or changing or deleting existing data it did not create, unless the target mocks or isolates that effect;
- the scenario requires human judgment, a physical device, or an external service with no test sandbox.

Mark a selected scenario `blocked` before generating tests when:

- its `Expected` is `open — see Questions`;
- its `Expected` is UI-only and no browser runner is installed;
- a non-browser tool its generated test needs, such as a database CLI or driver, is missing.

## Prepare

When no runnable scenario remains after [Classify](#classify), skip [Convert](#convert) and [Run](#run) and go to [Log](#log).

Otherwise, ask the user for any missing input the runnable scenarios need, such as account environment variable names, a database URL, existing records a scenario cannot create, or the start command when a local target is not already running. Mark each runnable scenario whose needed existing data the user does not supply `manual`.

Check that each required environment variable is set without printing it, such as with `[ -n "$QA_ADMIN_PASSWORD" ]`. Mark each runnable scenario that needs a missing variable `blocked`. When no runnable scenario remains, skip [Convert](#convert) and [Run](#run) and go to [Log](#log).

Keep every secret value out of the conversation, generated tests, reports, and evidence:

- Reference secrets in generated tests only through environment variables, such as `process.env.QA_ADMIN_PASSWORD`, never literal values.
- Never print, log, or save auth headers, cookies, tokens, or login response bodies in test output, traces, or evidence; check responses by status and the non-secret fields a scenario needs.

When the target is local and not already running, start it with the start command and wait with a bounded readiness probe. Stop what it started before [Log](#log), regardless of how the run ends. When the start command fails or the probe times out, record each remaining runnable scenario as `not run`, give the reason in `Stopped early:`, and skip [Convert](#convert) and [Run](#run).

## Convert

Write generated tests to `autotest/` beside the checklist, mapping each runnable scenario one-to-one by its `QA-<n>` ID.

Never commit `autotest`; keep it ignored through Git's exclude file. Before its first write, run `git check-ignore -q <autotest>`; when that fails, add `/docs/qa-checklist/*/autotest` to the file `git rev-parse --git-path info/exclude` names.

When `autotest/` already holds a test for a runnable `QA-<n>`, reuse it; update it only when the checklist scenario or app interface changed.

Use the repository's installed test runner and dependencies, or the runtime's built-in runner, such as `node --test`, when none is installed. Keep any runner config needed to execute `autotest/` inside `autotest/`. Never edit the repository's config, manifest, or lockfile, or install packages into the repository; mark a scenario that needs an unavailable runner `blocked`, and skip [Run](#run) when no runnable scenario remains.

- Use an installed browser runner, such as Playwright or Cypress, for scenarios with screen steps. When no browser runner is installed, convert API-verifiable steps to HTTP requests and note that UI was not tested in the scenario's `Note`.
- Use HTTP or CLI tests for non-screen scenarios, and read-only database checks only when verifying `Expected` requires them.
- When a scenario on a non-production target needs test data, its generated test must create that data and remove it in a teardown hook, such as `afterEach` or `finally`, even after a failure.
- Never create or mutate data in a read-only scenario; inspect existing state only.

## Run

Run each runnable scenario's generated test one at a time, serially under [CODING.md — Tests](../../rules/CODING.md#tests), in checklist order, since scenarios share the target's state.

Never weaken an assertion or change `Expected` to match the app; record an `Expected` that looks wrong under `## Questions`.

When a generated test fails, inspect its failure evidence before recording `fail`:

- When the failure is a defect in the generated test, such as a wrong selector, missing wait, or broken setup, fix the test under `autotest/` and rerun it.
- After three failed test-fix attempts on the same scenario (instead of stopping the whole run under [CORE.md — Work](../../rules/CORE.md#work)), stop fixing it, mark the scenario `blocked`, and report the test defect under `## Questions`.
- When the test faithfully ran the scenario and the app failed `Expected`, rerun the scenario once; when the rerun passes, keep `fail` and note it as unstable.

When a scenario's teardown fails, the target's state is unknown: keep that scenario's result with the teardown failure in `Note`, and stop the run. Record each remaining runnable scenario as `not run`, and give the reason in `Stopped early:`.

Each scenario gets one result:

- `pass`: every `Expected` was verified by the automated test and met.
- `fail`: the automated test faithfully ran the scenario and an `Expected` was not met.
- `manual`: the scenario requires a human tester.
- `blocked`: the run could not automate or execute the scenario, such as an open question, a missing variable, a UI-only `Expected` without a browser runner, or an unfixed test defect. Never record it as `pass`; list its blocker under `## Questions`.
- `not run`: the run stopped before reaching the scenario.

## Log

Write each run to `log/<UTC time as YYYYMMDD-HHMMSS>/` beside the checklist: `report.md`, and each evidence file, such as failure logs, screenshots, traces, or redacted response bodies.

Never commit `log`; keep it ignored through Git's exclude file. Before its first write, run `git check-ignore -q <log>`; when that fails, add `/docs/qa-checklist/*/log` to the file `git rev-parse --git-path info/exclude` names.

Record `Autotest:` as the `autotest/` path, or `none` when no test was written or run.

Record `Build:` as `git rev-parse HEAD` for a local target, suffixed with `-dirty` when `git status --porcelain --untracked-files=no` prints anything, or for a remote target as the commit or version the target or user reports, else `unknown`.

`report.md` has a section for each `fail` or `blocked` scenario and lists each `manual` scenario with its reason, written under [artifact.md — Naming and language](../../rules/artifact.md#naming-and-language); `Result` values, `unknown`, `none`, and `no` stay as written here.

````markdown
# QA run — <checklist title>

Checklist: <path>
Autotest: <autotest path, or none>
Target: <URL or name>
Build: <commit, version, or unknown>
Started: <UTC time>
Stopped early: <the reason, or no>

| Scenario | Result | Note |
|---|---|---|
| QA-1 — <title> | pass | |

## QA-2 — <title>: fail

Test: <file and test name under autotest/>
Step: <the step that failed>
Expected: <from the checklist>
Actual: <what happened>
Evidence: <file names in this directory, and the commands with their output>

## Manual checks

- QA-3 — <title>: <why a human tester must run it>

## Questions

- <question or blocker for the user, and the scenario it blocks>
````

## Comment

With `--comment`, post `report.md` with `gh issue comment <N> --body-file <report.md>` to the checklist's `Issue:`, else with `gh pr comment <M> --body-file <report.md>` to its `PR:`; with neither, post nothing and report that. Evidence files and `autotest/` stay local; the comment names them.

Return the report path, the autotest path or `none`, the count of each result, and the comment URL.
