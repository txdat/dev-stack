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

Check that each environment variable `## Environment` names is set without printing it, such as with `[ -n "$QA_ADMIN_PASSWORD" ]`. A missing variable blocks each scenario that needs it.

Keep every secret value, such as a password, token, or cookie, out of the conversation, the report, and evidence:

- Never write a secret's value into a browser tool, a script, or a command; pass it to a shell command only as its variable, such as `"$QA_ADMIN_PASSWORD"`.
- Never print or view auth headers, cookies, a saved session, or a login response body, such as through a browser tool's network-request details. Never save a secret field of a response in evidence; check a response by its status and the content a step needs.

Before the first scenario, log in once with each account whose variables are set, through a shell command. It reads the account's variables, logs in the way `## Environment` describes, and saves the session in the task's temporary directory. It saves one file for the HTTP client and, where a browser tool is installed, one file in the format it reads. It prints only the login status and the logged-in user's ID, read the way `## Environment` describes.

Before each scenario whose `Before you start` names an account, load that account's browser session file into the browser tool where installed, by its path. Before a scenario whose `Before you start` is `logged out`, clear the browser tool's cookies and storage.

When a step switches to another account, load that account's browser session file by its path where a browser tool is installed. A switch to `logged out` clears the browser tool's cookies and storage. Later steps use the new account until the next switch step. Never log in through the login screen.

Send each HTTP request in `Setup`, `Check`, and `Cleanup` with the HTTP session file of the account its agent notes name, else the scenario's account. Send each HTTP request in a step with the file of the account the last switch step loaded, else the scenario's account, and with none while that account is `logged out`. When a session expires, rerun that account's login command and reload its browser session file.

A scenario that tests the login screen runs on it only with test data that is not a secret; one that types a secret is `blocked`.

Mark each scenario that needs an account `blocked` when one of these holds:

- `## Environment` describes no login or no way to read the user ID, or the login of an account the scenario uses fails;
- an account the scenario uses shares its user ID with an account that `## Environment` gives a different role;
- the scenario needs the account in the installed browser tool, and that tool cannot load the session file.

Before reading the schema or running any other database query, confirm which tool connects to the database `## Environment` names for the target: the Database MCP, else the database CLI `## Environment` names. Use only that tool. When `## Environment` names no database for the target, or neither tool connects to it, query nothing and mark each scenario whose `Check`, `Setup`, or `Cleanup` needs the database `blocked`.

Record the tested build: the commit or version the target reports at the build source `## Environment` names. When it names none or the source does not answer, record `git rev-parse HEAD` for a local target, else `unknown`. Suffix a `git rev-parse HEAD` build with `-dirty` when `git status --porcelain --untracked-files=no` prints anything.

## Run

Run each selected scenario not already `blocked` one at a time, in checklist order, since they share the target's state. For each scenario:

1. When `Setup` lists record IDs but none under the target's `## Environment` name or URL, or under `local` for a local target, mark the scenario `blocked` and go to the next scenario without running steps 2 to 4. Otherwise reach `Before you start` with its agent notes' `Setup`, or through the app's screens when `Setup` is `none`. When this fails, mark the scenario `blocked` and run step 4.
2. Do each screen step in a browser tool where installed. When no browser tool is installed, or it cannot do a screen step, do the step through the API the screen calls and name the API call in the scenario's `Note`. Do any other step with HTTP requests or the CLI the step names.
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
