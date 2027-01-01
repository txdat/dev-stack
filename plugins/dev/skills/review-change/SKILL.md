---
name: review-change
description: "Independently review a direct edit's change before its PR, or an open PR, for security, data integrity, correctness, missed requirements, cost, and project rules."
model: sonnet
effort: high
---

# /review-change — Review a Change

Review one change independently under [review.md](../../rules/review.md). Pass nothing to review the branch checked out in the worktree the task names, else in the current one, or a PR number to review that open PR. A plan-backed change before publication goes to [review-code](../review-code/SKILL.md) instead. The review is read-only: post nothing to GitHub, and run only commands that leave `git status` unchanged.

## Target

- **Branch:** the diff from `git merge-base <base ref> HEAD` to the working tree, plus each untracked file `git -c core.quotePath=false ls-files --others --exclude-standard` lists, read whole. `<base ref>` is `origin/<Base>` (or local Base without one), with Base chosen under [GIT.md — Branches](../../rules/GIT.md#branches); report the Base used when none is named. The changed-file list is `git -c core.quotePath=false diff --name-only $(git merge-base <base ref> HEAD)` plus those untracked files. The task's requirement or issue, and the commit messages, state the author's intent.
  - When the task names an issue number without its body, read it with `gh issue view <N>`.
- **PR:** `gh pr diff <PR>`, with the changed-file list from `gh pr diff <PR> --name-only` and intent from `gh pr view <PR>`: its title, body, and linked issue. Read code outside the diff at the PR's head, `headRefOid` from `gh pr view <PR> --json headRefOid`, with `gh api -H 'Accept: application/vnd.github.raw' 'repos/{owner}/{repo}/contents/<path>?ref=<headRefOid>'`.
  - When the PR is not checked out, the main agent first makes the scratch that [project-rules.md — Rule list](../../rules/project-rules.md#rule-list) describes.

## Find

A round uses at most two agents: the reviewer and one fresh child subagent, the finder, under [review.md — Reviewer](../../rules/review.md#reviewer). When a started finder fails or its return is incomplete, the reviewer never starts another; it does the missing work under [Verify](#verify).

Where you cannot start subagents, run the finder's steps here after step 2, and say so in the report.

1. **Rules:** the reviewer completes the rule list under [project-rules.md — Rule list](../../rules/project-rules.md#rule-list) on the changed files.
2. **Read:** the reviewer reads the whole changed-file list, the diff, the commit messages, the author's intent, and any run brief once. It lists as a suspect each defect it notices, and each of these:
   - The change holds more than one unit of work under [scope.md](../../rules/scope.md).
   - The change misses an outcome or measured target under [Blocking](#blocking)'s Requirement class. Check each outcome the requirement, the issue, the user's request, and the unit's part of each outcome in any run brief state for this change against any choices the task records as the user's.
   - With a run brief, the requirement disagrees with it or narrows the unit's part of an outcome ([run-brief.md — Use](../../rules/run-brief.md#use)).
   - The requirement demands what a project rule forbids: a Rule conflict under [project-rules.md — Conflicts with the work](../../rules/project-rules.md#conflicts-with-the-work).
   - A Measurement the task gives misses its Target. Run its command from the target's worktree as the working directory.
3. **Brief:** the reviewer starts the finder with the [brief](#brief).
4. **Passes:** the finder runs the three [passes](#passes) over every changed file. It may read any code beyond the brief.
5. **Suspects:** the finder then checks each suspect under [Verify](#verify), and marks it `confirmed`, `refuted`, or `unsettled` with its evidence.
6. **Return:** the finder returns its candidates, the result of every suspect, the status of every changed file, and each rule file it read. Each candidate gives its `file:line`, the defect, and the input or state that triggers it, or the rule it breaks, without the finder's reasoning.

In a re-review, the brief and the passes cover only what [review.md — Rounds](../../rules/review.md#rounds) allows. The brief also gives the diff of the repair, and lists each prior finding as a suspect.

### Brief

The brief gives, in this order:

- the finder's job, steps 4 to 6 of [Find](#find), with the child-subagent limits from [review.md — Reviewer](../../rules/review.md#reviewer);
- the target's worktree path or PR number, its base, and `headRefOid` for a PR;
- the author's intent, the user's request, any run brief's path and the unit's directory name in its Units, any issue body, each choice the task records as the user's, and any Measurement with its scripts;
- the paths of this file, [review.md](../../rules/review.md), [scope.md](../../rules/scope.md), [project-rules.md](../../rules/project-rules.md), and, with a run brief, [run-brief.md](../../rules/run-brief.md);
- every changed file, untracked files included, in reading order, with related files together, such as an interface and its implementations;
- the callers and contracts to read with them;
- the rule list, with the paths each file applies to and the checkout to read them from, and each conflict between two rules the task records;
- last, the suspects, each as its location and the suspected defect, without the reviewer's reasoning.

The brief never calls a file or part of the change correct or low-risk; that steers the finder away from it.

### Passes

1. **Diff bugs:** read only the diff. Report code that fails to build or parse, and logic that is wrong for every input the changed code can receive.
2. **Context bugs:** read the changed code with its callers, callees, and the contracts it relies on under [CODING.md — Impact](../../rules/CODING.md#impact). Report security, data-integrity, concurrency, and failure-path defects, a wrong result or crash for a concrete input or state the changed code can receive, and unbounded or repeated work on a production path.
3. **Project rules:** under [review.md — Code review](../../rules/review.md#code-review). The finder reads the rule files only now, after the first two passes.

When the diff exceeds one tool output, the finder reads it file by file.

Where the finder may write a report file, it records candidates and file statuses there as it goes, so a compacted context loses none.

The finder lists every changed file as `reviewed` once all three passes covered it, or as `skipped` with its reason. `skipped` applies only to a file with no source of its own to read, such as a binary or a file generated from another changed file. A file `skipped` for any other reason counts as left off the list.

### Never report

Never report these as a finding:

- an issue that exists before the change, or code the change does not touch or affect, other than an outcome missed under the Requirement class;
- style, naming, or preferences that no applicable project rule states;
- lint and format findings the project's linter or formatter reports;
- general advice, such as more tests or general hardening, unless an applicable project rule requires it;
- a rule the code silences explicitly, such as with a lint-ignore comment;
- code that looks wrong but is correct, once its context is read.

## Verify

The reviewer works in this order:

1. Run the passes on each file the finder left off its list, and the third pass with each rule file it did not read. Add any findings to the candidates. List each file the reviewer cannot read as `unreviewed`, with the reason.
2. Merge candidates and suspects that name the same defect at the same `file:line` into one, keeping the evidence of each.
3. Check each candidate.
4. Read the cited evidence of each suspect's result. Check the suspect itself when the result is `unsettled` or missing, or when the evidence does not support it.

A check, by the reviewer or the finder, follows these steps:

1. Read the cited code, and confirm that it does what the finding says and that the failure follows for a concrete input or state. For a project rule, confirm that the rule applies to the file, that the change breaks it, and that the user's words do not permit the break.
   - For a Unit of work finding, confirm from the code that no chain of needs under scope.md connects the two named changes, through the change's other changes or, for a PR, the PRs stacked on it. The finding cites one hunk of each change.
   - For a Requirement finding, confirm the missed outcome or rerun the Measurement from the target's worktree as the working directory, and confirm no recorded user choice narrows it. When the code misses the outcome only because it follows a rule, and the user's words do not permit breaking it, make the finding a Rule conflict.
   - For a Rule conflict, confirm that both quotes are exact and apply to the same code, and that the user's words do not permit the break.
2. Prove runtime behavior with a run where an existing command, such as an affected test with crafted inputs, shows it without changing a file or shared state. For a PR, run it only when the current checkout is at `headRefOid`; otherwise the finding is at most `traced`.
3. Label each finding `ran`, `traced`, `located`, or `asserted` as [review.md — Code review](../../rules/review.md#code-review) defines them.

The reviewer drops a candidate or suspect only when it falls under [Never report](#never-report), or when the check cites the `file:line`, rule file, or run that refutes it. One that the reviewer cannot settle is `asserted`.

## Blocking

A finding blocks when it has a location and evidence and is not `asserted`. Order blocking findings by class, then within a class by reach: a production path before others, then the more callers or users affected.

1. **Security:** a broken security boundary, such as missing authorization, injection, or a leaked secret.
2. **Data integrity:** data loss, corruption, or a race that leaves state inconsistent.
3. **Correctness:** a wrong result, a crash, or code that fails to build.
4. **Rule conflict:** the requirement demands what an applicable rule forbids, as [project-rules.md — Conflicts with the work](../../rules/project-rules.md#conflicts-with-the-work) defines it. Its location is the code the two disagree on.
5. **Requirement:** the change misses an outcome or a measured target that the requirement, the issue, the user's request, or the unit's part of each outcome in any run brief states for it.
   - The finding quotes the outcome and gives the run, measurement, or code that shows the miss. Its location is the code where the outcome belongs.
   - An outcome that the requirement narrows from the issue, the user's request, or the unit's part in the run brief blocks too, unless the task records that the user chose it.
   - Code that follows the requirement where it disagrees with the run brief blocks too, unless the task records that the user chose it.
   - An outcome is not a miss when the author's intent names another change that delivers it, or a PR stacked with this one delivers it.
6. **Cost:** unbounded or repeated work on a production path.
7. **Project rule:** a rule from a file on the rule list, quoted, that the change breaks, including a rule that governs style or wording.
8. **Unit of work:** the change holds more than one unit under scope.md. The finding names two of the changes and cites why no chain of needs connects them.

Every other finding is a note.

## Report

1. Name the target with its base SHA and its head SHA. For a branch, say whether it has uncommitted or untracked changes; for a PR, give `baseRefOid` and `headRefOid` from `gh pr view <PR> --json baseRefOid,headRefOid`.
2. List every blocking finding in the order above, none dropped or capped. Give each its class, `file:line`, the defect in one sentence, the failure scenario as the input or state and the wrong result, its evidence, and its label. A Unit of work finding gives the two changes and why no chain of needs connects them instead of a failure scenario.
3. List the notes.
4. List each file `skipped`, with its reason; each file left `unreviewed`, with its reason; and the number of changed files reviewed.
5. List the rule files and conflicts, as the project-rules pass in [review.md — Code review](../../rules/review.md#code-review) says.
6. List each candidate and suspect dropped under [Verify](#verify), with the evidence that refutes it or the Never report item it falls under.
7. With a run brief, give any evidence that [run-brief.md — Change](../../rules/run-brief.md#change) has an agent return.
8. When nothing blocks, say so and name the passes that ran.

Return `PASS` when nothing blocks, else `NEEDS CHANGES`.
