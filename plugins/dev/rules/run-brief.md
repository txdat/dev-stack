# Run Brief

The one source of the goal, and of what counts as done, for a request split into two or more units. Each unit's plan or `edit.md` is written from it, and the delivered units are checked against it. A request with one unit has none: its plan's Goal and ACs, or its `edit.md`'s Requirement, hold both.

## Write

The agent that splits the whole request under [design-feature — Split](../skills/design-feature/SKILL.md#split) writes it, after any answer from the user and before any unit's file. An agent whose task gives one unit never writes one.

A request never gets a second run brief. When a later split changes the units of a request that has one, the main agent updates its Units instead, whatever the number of units.

The file is `docs/plans/<issue>_<slug>_brief.md` in the main working tree, with `<issue>_<slug>` named under [artifact.md — Naming and language](artifact.md#naming-and-language). First run `git check-ignore -q` on that path in the main root. When it fails, write nothing and report that Git does not ignore `docs/plans/`.

```text
# Brief: <title>
## Goal
<the result the request must reach>
## Scope
<in / out>
## Outcomes
O-1 — <one observable outcome> — Done when: <a check with its expected result>
## Definitions
<each term, value, and derivation the user defined>
## Constraints and Non-Goals
<what the user locked in or ruled out>
## Decisions
<each question the user decided, with the chosen option and no rationale>
## Units
<unit's directory name> — <each O-n it serves, with its part of a shared one>
```

- A Done when names a behavior with its input and result, a measurement with its target, or what must stay unchanged. When only a person can judge the outcome, write `user-check:` and the steps to judge it.
- Number outcomes from `O-1`; never renumber or reuse an ID. Write `none` under an empty heading.
- List under Units each unit that serves an outcome. An outcome that something stays unchanged belongs to each unit that could break it. When any other outcome has no unit, a change is missing: add it and split again.

## Use

- Cite an outcome as the run brief's path followed by the `O-n`: a plan in the `Source:` of each AC that serves it, an `edit.md` in its Requirement.
- The ACs of a unit's plans together, or its Requirement, must meet the unit's part of each outcome Units gives it, never a narrower one.
- When a plan or an `edit.md` disagrees with the run brief, the run brief holds. An answer of the user's that disagrees with it shows that the run brief is wrong.

## Change

Once written, only the main agent changes the run brief. It updates Units when the split changes, and every other section only on the user's decision.

An agent that finds the run brief wrong, incomplete, or ambiguous in a way that changes the result for the user returns the evidence. The main agent then stops each undelivered unit that serves what is in doubt, a plan under [plan-stops.md](plan-stops.md), and asks the user.

After a change outside Units, the main agent checks every unit, delivered or not, against the changed text before any unit continues:

- A new outcome, or one that no unit serves any longer, goes through [design-feature — Split](../skills/design-feature/SKILL.md#split).
- In an undelivered unit, a plan that no longer meets the run brief follows [plan-changes.md](plan-changes.md), and an `edit.md` follows [edit.md — Changes](edit.md#changes). An `edit.md` changed after its Build started resumes at [Build](../skills/run-stack/direct-edit.md#build).
- A delivered unit that no longer meets the run brief stays as it is; the change it needs becomes a new unit through the same Split.

## Check the outcomes

A unit is delivered when each plan of its stack is `published`, or its direct-edit PR is open or merged.

Once every unit under Units is delivered, the main agent gives each outcome the first result below that applies, with its evidence:

- `accepted`: the user accepted it as it is, as Decisions records.
- `user-check`: its Done when says so; give the user its steps.
- `met`: the reviews of every unit that serves it passed the ACs or Requirement citing it, and each [Combined review](#combined-review) that checked it reports it `met`.
- `unmet`: anything else, missing evidence included.

The check stops for the user, since the units' PRs are already open, on each of these that the user has not accepted:

- an `unmet` outcome;
- a finding of a combined review, or a combined review that cannot start;
- a Goal that can still fail with every outcome `met`, since the run brief is then incomplete.

The user's answer settles each one:

- **Accepted as it is:** record it in the run brief's Decisions. For a combined review that could not start, report the outcomes as not checked together.
- **A change:** it becomes a new unit under [Change](#change). When it needs code of an open PR, record it under the handoff's Blockers instead, until the user merges that PR and resumes. While any change waits this way, the check stays stopped and does not run again.

### Combined review

When two or more delivered units share a Base, a fresh [code-reviewer](../agents/code-reviewer.md) checks their code together, one review per Base. Units on different Bases are never combined; report each outcome they share as not checked together.

The main agent prepares each review:

1. Run `git fetch --prune origin`.
2. Read each PR with `gh pr view <PR> --json state,baseRefName,headRefOid`. A merged PR needs no patch, since Base already holds its change; its unit still counts as in the scratch. Save its diff with `gh pr diff <PR>` for the reviewer to read, never to apply. When a PR is closed without a merge, the review cannot start.
3. Save one patch per open PR in the task's temporary directory, with `git diff --binary --no-color --no-ext-diff --no-textconv --src-prefix=a/ --dst-prefix=b/ origin/<baseRefName>...<headRefOid>`.
4. Run `node $DEV_LIB/bin/dev-worktree.js scratch <issue>_<slug>-combined-<k> origin/<Base> <patch> ...`, numbering the Bases `<k>` from 1, each stack's patches parents first. Before a repeat, remove a leftover scratch of that name by its path with `dev-worktree.js scratch-remove <scratch>`.
5. When a patch changes a dependency manifest, run `dev-worktree.js isolate-dep <scratch> <path>` and install there.
6. Start the reviewer under [delegation.md — Handoff](delegation.md#handoff) with the row below, and remove the scratch with `scratch-remove` once it returns.

| Agent, job | Inputs | Delegated | Off-limits | Returns |
|---|---|---|---|---|
| code-reviewer, combined review | the run brief's path; the scratch's path; each unit in the scratch with its patches, any merged PR's diff, and its affected tests' commands; the reviewer's model and effort ([review.md — Reviewer](review.md#reviewer)) | commands in the scratch, and check scripts under `/tmp` | any other edit except the report file, commits, refs, posting | the report the reviewer's last step below gives |

A patch that does not apply means that its PR conflicts with Base or with a PR whose patch came before it. Start no reviewer, and give the user that PR and the command's error.

The reviewer works in this order, and runs no project-rules pass:

1. Read the run brief, and take the outcomes that a unit in the scratch serves. Write a check for each from its Done when before reading any patch or diff.
2. Run each check and the units' affected tests in the scratch.
3. Read the patches and the merged PRs' diffs together for a change in one unit that breaks another, and for a change outside Scope or against a constraint.
4. Report each of those outcomes as `met` with the command and its output, `user-check`, or `unmet` with the failure. Report each break and each Scope or constraint violation as a finding with its `file:line`. Reading code alone never makes an outcome `met`. When part of an outcome belongs to a unit outside the scratch, judge only the part in it.

The main agent reports the SHA of `origin/<Base>` and each PR's `headRefOid` with the result, which holds for those commits only.
