---
name: run-qa-checklist
description: "Run a QA checklist from create-qa-checklist against a running app and write a report with evidence, without changing code."
model: sonnet
effort: high
---

# /run-qa-checklist — Run a QA Checklist

Pass a checklist path from [create-qa-checklist](../create-qa-checklist/SKILL.md), and optionally `--env <URL or name>`, `--only QA-1,QA-3` or `--smoke`, and `--comment`. The run tests a running app as a tester would. It never changes code, commits, or adds tests to the repository; [fix-bug](../fix-bug/SKILL.md) takes a failure when the user asks.

## Select

Select scenarios before starting anything: `--only` selects the IDs it lists, `--smoke` the `## Smoke` list, and without either, every scenario.

Stop without writing a log, and tell the user why, when `--only` and `--smoke` are both given. Stop the same way when the list the given option selects is `none` or missing, or names an ID the checklist lacks.

Mark each selected scenario with an `Expected` of `open — see Questions` as `blocked` without running it.

## Target

The target is `--env`, else the checklist's `## Environment`; without either, stop without writing a log and ask.

When the target is production and the user has not named it as the target in the current task, stop without writing a log and ask. A target is production when `## Environment` or the user calls it production.

When the target is local and `## Environment` gives a start command, run it and wait with a bounded readiness probe; stop what it started after the run.

When the start command fails or the probe times out, stop what it started, record every selected scenario not already `blocked` as `not run`, and give the reason in `Stopped early:`.

Read test accounts from the environment variables `## Environment` names. A missing variable blocks each scenario that needs it. Never write a secret value into the report or evidence.

Record the tested build: the commit or version the target reports, else `git rev-parse HEAD` for a local target, else `unknown`. Suffix a `git rev-parse HEAD` build with `-dirty` when `git status --porcelain --untracked-files=no` prints anything.

## Run

Run each selected scenario not already `blocked` one at a time, in checklist order, since they share the target's state. For each scenario:

1. Reach `Before you start` with its agent notes' `Setup`, or through the app's screens when `Setup` is `none`. When this fails, mark the scenario `blocked` and run step 4.
2. Do each step in a browser tool where installed, with HTTP requests such as `curl`, or with the CLI the step names.
3. Check each `Expected` with its agent notes' `Check` and what the step shows, or only what the step shows when `Check` is `none`, and save the evidence.
4. Remove the scenario's data with the agent notes' `Cleanup`, or by following the tester's `Cleanup` when the agent notes' `Cleanup` is `none`, also after a failure.

When step 4 fails, the target's state is no longer known: stop the run, record each remaining scenario not already `blocked` as `not run`, and give the reason in `Stopped early:`.

Before a step that cannot be undone or reaches outside the target, such as a real email, a payment, or deleting data the scenario did not create, mark the scenario `blocked` and ask the user in the report. Then run step 4.

Each scenario gets one result:

- `pass`: every `Expected` was checked and met.
- `fail`: an `Expected` was not met. Rerun the scenario once; when the rerun passes, keep `fail` and note it as unstable.
- `blocked`: the run could not do a step or check an `Expected`, such as a missing account, a UI `Expected` without a browser tool, or an `Expected` of `open — see Questions`. Never record it as `pass`.
- `not run`: the run stopped before reaching the scenario.

Never change an `Expected` to match what the app does; an `Expected` that looks wrong is a question for the user.

## Log

Write each run to `log/<UTC time as YYYYMMDD-HHMMSS>/` beside the checklist: `report.md`, and each evidence file, such as a screenshot, a response body, or command output.

The `log` is never committed. Before its first write, run `git check-ignore -q <log>`; when that fails, add `/docs/qa-checklist/*/log` to the file `git rev-parse --git-path info/exclude` names.

`report.md` has a section for each `fail` or `blocked` scenario, written under [artifact.md — Naming and language](../../rules/artifact.md#naming-and-language); `Result` values, `unknown`, and `no` stay as written here.

````markdown
# QA run — <checklist title>

Checklist: <path>
Target: <URL or name>
Build: <commit, version, or unknown>
Started: <UTC time>
Stopped early: <the reason, or no>

| Scenario | Result | Note |
|---|---|---|
| QA-1 — <title> | pass | |

## QA-2 — <title>: fail

Step: <the step that failed>
Expected: <from the checklist>
Actual: <what happened>
Evidence: <file names in this directory, and the commands with their output>

## Questions

- <question for the user, and the scenario it blocks>
````

## Comment

With `--comment`, post `report.md` with `gh issue comment <N> --body-file <report.md>` to the checklist's `Issue:`, else with `gh pr comment <M> --body-file <report.md>` to its `PR:`; with neither, post nothing and report that. Evidence files stay local; the comment names them.

Return the report path, the count of each result, and the comment URL.
