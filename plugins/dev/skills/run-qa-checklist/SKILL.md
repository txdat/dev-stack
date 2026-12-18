---
name: run-qa-checklist
description: "Run a QA checklist from create-qa-checklist against a running app and write a report with evidence, without changing code."
model: sonnet
effort: high
---

# /run-qa-checklist — Run a QA Checklist

Pass a checklist path from [create-qa-checklist](../create-qa-checklist/SKILL.md), and optionally `--env <URL or name>`, `--only QA-1,QA-3` or `--smoke`, and `--comment`. The run tests a running app as a tester would. It never changes code, commits, or adds tests to the repository; [fix-bug](../fix-bug/SKILL.md) takes a failure when the user asks.

## Target

The target is `--env`, else the checklist's `## Environment`; without either, stop and ask. Never run against production unless the user names it as the target in the current task.

When the target is local and `## Environment` gives a start command, run it and wait with a bounded readiness probe. Stop what it started after the run.

Read test accounts from the environment variables `## Environment` names. A missing variable blocks each scenario that needs it. Never write a secret value into the report or evidence.

Record the tested build: the commit or version the target reports, else `git rev-parse HEAD` for a local target, else `unknown`.

## Run

Run the selected scenarios one at a time, in checklist order, since they share the target's state. `--smoke` selects the `## Smoke` list. For each scenario:

1. Reach `Before you start` with its agent notes' `Setup`.
2. Do each step in a browser tool where installed, with HTTP requests such as `curl`, or with the CLI the step names.
3. Check each `Expected` with its agent notes' `Check` and what the step shows, and save the evidence.
4. Run `Cleanup`, also after a failure.

Before a step that cannot be undone or reaches outside the target, such as a real email, a payment, or deleting data the scenario did not create, mark the scenario `blocked` and ask the user in the report.

Each scenario gets one result:

- `pass`: every `Expected` was checked and met.
- `fail`: an `Expected` was not met. Rerun the scenario once; when the rerun passes, keep `fail` and note it as unstable.
- `blocked`: the run could not do a step or check an `Expected`, such as a missing account, a UI `Expected` without a browser tool, or an `Expected` that `## Questions` leaves open. Never record it as `pass`.

Never change an `Expected` to match what the app does; an `Expected` that looks wrong is a question for the user.

## Log

Write each run to `log/<UTC time as YYYYMMDD-HHMMSS>/` beside the checklist: `report.md`, and each evidence file, such as a screenshot, a response body, or command output.

The `log` is never committed. Before its first write, run `git check-ignore -q <log>`; when that fails, add `/docs/qa-checklist/*/log` to the file `git rev-parse --git-path info/exclude` names.

`report.md` is in the checklist's language, with a section for each `fail` or `blocked` scenario:

````markdown
# QA run — <checklist title>

Checklist: <path>
Target: <URL or name>
Build: <commit, version, or unknown>
Started: <UTC time>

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
