---
name: create-qa-checklist
description: "Write a QA checklist from an issue, a PR, or a plan: plain-language scenarios a newcomer can test by hand, with notes run-qa-checklist uses to test them."
model: sonnet
effort: high
---

# /create-qa-checklist — Write a QA Checklist

Pass an issue number, a PR number, or a plan path, and optionally `--comment`. The skill writes one checklist for acceptance testing on a running app; it never writes test code or runs tests. [run-qa-checklist](../run-qa-checklist/SKILL.md) runs the checklist.

## Sources

- **Issue:** `gh issue view <N> --comments`.
- **PR:** `gh pr view <PR> --json title,body,closingIssuesReferences`, `gh pr diff <PR>`, and the checklist's issue. Read the changed code's callers under [CODING.md — Impact](../../rules/CODING.md#impact) to find flows the change can break.
- **Plan:** its Goal and ACs, and the issue its `Issue:` field names.

For every source:

- Read the existing code, and for a PR its diff, to find the screen and field names the app shows, and to write the agent notes' `Check`, `Setup`, and `Cleanup`.
- For behavior absent from that code, write the steps and `Expected` from the requirement, and write the agent notes' `Check` as `none`, and `Setup` and `Cleanup` as `none` except as the items below require.
- When reaching `Before you start` needs data the app's screens cannot create, `Setup` must create it on each target or name the records it uses by ID, such as a store or an order. When `Setup` can do neither, write `Setup: none` and `Expected: open — see Questions`, and ask for the data under `## Questions`.
- In `Setup`, list record IDs under each target's URL or name, as `## Environment` gives it, or `local` for a local run.
- When `Setup` creates data, the agent notes' `Cleanup` removes it.
- In `Setup`, `Check`, and `Cleanup`, name the account each API call uses, by its `## Environment` role, when it differs from the scenario's.
- When a scenario needs a login, a user-ID read, or a database the code does not show how to use, leave that login, user-ID read, or database out of the agent paragraph. Write `Expected: open — see Questions` and ask for it under `## Questions`.
- When neither that code nor the requirement names a screen or field a step needs, describe it in plain words in the step, write `Expected: open — see Questions`, and ask for the name under `## Questions`.

The checklist's issue is the issue passed, or the plan's `Issue:`. For a PR, it is the first issue the body mentions, as `#N` or an issue URL in the same repository, else the first of its `closingIssuesReferences`. A mentioned number is an issue only when `gh issue view <N> --json url` returns a URL containing `/issues/`.

## Location

Write `docs/qa-checklist/<issue>_<slug>/checklist.md`, named and written in the language [artifact.md — Naming and language](../../rules/artifact.md#naming-and-language) prescribes, `<issue>` being the checklist's issue.

When the checklist exists:

- Update it in place and report what changed.
- Keep each scenario's `QA-<n>` ID. Number a new scenario one above the highest `QA-<n>` in the checklist or any report under `log`, so earlier reports still point to the right scenario.
- Rewrite `## Smoke` under [Scenarios](#scenarios).
- Never write to the `log` directory beside it, which run-qa-checklist owns.

Commit the checklist only when the user asks.

## Plain language

The reader knows neither the codebase nor test techniques:

- Write short sentences, one action per step, at most seven steps per scenario; split a longer scenario.
- Name screens, buttons, and fields in bold, with the words the app shows, or the requirement's words for behavior not built yet.
- Put the scenario's account in `Before you start` by its `## Environment` role, or `logged out`.
- Write a switch to another account or to `logged out` as its own step, naming that account's role.
- Keep a scenario that tests login by typing a secret; run-qa-checklist marks it `blocked` for a tester to run.
- Give concrete test data, such as "enter `abc@` in **Email**", never a category of values.
- Outside `## Environment` and agent notes, leave out code, file paths, internal names, test-technique terms, and plan IDs.
- Explain each domain term a step needs once, under `## Terms`.

## Expected results

Each `Expected` states what the tester sees or can check, and must follow from a source. State an exact message, value, or limit only when a source gives it.

When no source settles an `Expected`, or a scenario rests on behavior a source implies but never states, keep the scenario with `Expected: open — see Questions`. Write the question under `## Questions` instead of guessing; the scenario stays open until create-qa-checklist runs again with the user's answer.

## Scenarios

Find scenarios from each of these, without naming the technique in the checklist:

- the main flow of each stated requirement;
- invalid input, and values at, just below, and just above each stated limit;
- each combination of conditions that changes the result;
- state changes, such as draft to published;
- each role's permissions;
- the empty, loading, and error states of each changed screen;
- data created before the change;
- flows the changed code's callers serve;
- concurrency, retries, and turning off a feature flag, when the change touches them.

Write one scenario per behavior that differs, never a matrix of every combination. Each requirement maps to at least one scenario; list each requirement left untested under `## Not tested`, with its reason.

`Priority` is `High` when a failure breaks a main flow, data, money, or security, `Medium` for a secondary flow with a workaround, and `Low` otherwise. `## Smoke` lists up to eight `High` scenarios that together cover the main flows, or `none` when no scenario is `High`.

## Format

`Priority` values, `none`, and `open — see Questions` stay as written here; [artifact.md — Naming and language](../../rules/artifact.md#naming-and-language) owns the rest.

````markdown
# QA — <title>

Issue: #N|none
PR: #M|none

## Summary

<What changed, for whom, and what is risky, in up to five sentences.>

## Environment

<Where to test: a URL, or a start command for a local run. Test accounts as environment variable names, with each account's role, never secret values.>

<Agent paragraph: how to log in without the login screen, such as an API call and the session fields a page needs; how to read the logged-in user's ID; the build source, where the target reports its build, or `none` when the code does not show it; and the database name and CLI a `Check`, `Setup`, or `Cleanup` uses. Give each item per target where targets differ.>

## Terms

- **<term>:** <meaning>

## Smoke

QA-1, QA-4

## Scenarios

### QA-1 — <what the tester checks>

Priority: High|Medium|Low
Before you start: <state, account, data>
Steps:
1. <one action>
Expected: <what the tester sees, or open — see Questions>
Cleanup: <how to remove the scenario's data, or none>

<details><summary>Agent notes</summary>

Source: <issue quote, PR line, or file:line>
Check: <a machine check for each Expected, such as an HTTP status, a database row, or a UI selector, or none>
Setup: <API calls or data that reach the Before you start state, or the IDs, per target, of existing records it uses, or none>
Cleanup: <API calls or commands that remove the scenario's data, or none>

</details>

## Questions

- <what is unclear, and the scenario it blocks>

## Not tested

- <requirement or area, and why>
````

## Comment

With `--comment`, after writing the file, post it with `gh issue comment <N> --body-file <checklist>` to the checklist's issue. Without an issue, post it with `gh pr comment <PR> --body-file <checklist>` to the PR passed, or to the open PR whose head is the plan's `Branch:` (`gh pr list --head <Branch> --state open --json number`). With neither, post nothing and report that.

Return the checklist path, the number of scenarios and questions, and the comment URL.
