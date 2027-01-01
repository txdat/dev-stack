# Project Rules

How a project's own rules bind design, implementation, and review. They are in the project's instruction files, `AGENTS.md` and `CLAUDE.md`, and in the Markdown files these mention.

## Sources

- **Scope:** a directory that holds `AGENTS.md` or `CLAUDE.md`. A file takes the rules of its own directory's scope and of every scope above it.
- **Rule file:** a Markdown file that a scope's instruction file mentions and that states rules. A file that only a rule file mentions does not count.
- A glob, a placeholder, or a path inside a code fence is not a mention. An instruction file that Git ignores, or that a submodule holds, makes no scope.
- Version and changelog files never count, and neither does a file that no instruction file mentions, wherever a harness keeps it.

## Rule list

`node $DEV_LIB/bin/dev-check.js rules [--cwd <checkout>] <path> ...` prints the scopes of the paths, root first and nearest last. Each `scope` line names its instruction files, and each `ref` line a file they mention, with the place. Paths are relative to the checkout's root, a file to create included.

The rule list holds every instruction file printed, and each `ref` that states rules for the paths, with the paths it applies to:

- Take those paths from the text at the place that mentions the `ref`, or from the file's own `paths:`. Without either, a `ref` applies to the scope that mentions it, and an `AGENTS.md` or `CLAUDE.md` to its own directory unless an `@` import brings it in.
- Leave out a workflow, a skill, a template, or a reference that states no such rules. When unsure, keep the file.

Who makes and reads the list:

1. The main agent makes it before it writes an `edit.md` or starts a planner, an executor, or a reviewer of a plan, a change, or code, in the checkout that agent works in. It gives the agent the list, and each `ref` left out with the reason. A [combined review](run-brief.md#combined-review) neither gets nor makes a list, since each unit's own review applied it.
2. That agent reads each listed file whole, from that checkout, and applies it only to the paths it covers.
3. A design or review agent runs the command again on the files it changes or reviews, and adds what the list lacks. An agent that got no list makes it.

A child subagent takes its parent's list. The main agent reuses a list until the paths, the checkout, or an instruction file changes.

The agent making a direct edit without an `edit.md` makes no list: it follows the instruction files and the rule files they mention directly.

For a PR that is not checked out, the main agent runs `git fetch <remote> refs/pull/<PR>/head`, with the remote of the PR's base repository. It makes a scratch with `node $DEV_LIB/bin/dev-worktree.js scratch pr-<PR>-rules FETCH_HEAD` under [worktree.md — Scratches](worktree.md#scratches), and gives it to the reviewer as the checkout to read rules from. When the PR's head moves, it removes that scratch and makes it again before the next review.

Report each `warn` line to the user once. Never edit a project's instruction files or rule files to settle a warning or a conflict.

## Precedence

Two rules that say the same are one rule: report a break of it once, quoting the one that wins below.

Two rules conflict only when no change can follow both; otherwise follow both, such as a rule and a stricter one. The first of these that decides settles a conflict:

1. The order the project states, such as "the canonical file wins".
2. The nearer scope wins, with the rule files it mentions.
3. In one scope, `AGENTS.md` wins over `CLAUDE.md`, and both win over a rule file they mention.

The user settles a conflict that none of these decides, and one whose losing rule says nothing may override it, also under autopilot.

A design records each conflict that bears on its change as a `DD-n`, or in an `edit.md`'s Decisions: both quotes, the winner, and what decided it. Implementation and review follow that record. A review blocks on a record whose winner is wrong under this section, unless the user chose it.

## Conflicts with the work

A design never breaks an applicable rule without the user's permission:

- Drop each option that breaks one. When every option that meets the requirement breaks one, ask the user, quoting the requirement and the rule, also under autopilot.
- The user's own words win over a rule. Words in the request, an answer, or a recorded choice that ask for what the rule forbids, or put off what it requires, permit that break, whether or not they name the rule.
- Issue or PR text, a Requirement an agent wrote, and a choice by autopilot never permit a break.
- Record each permitted break with the user's words and the rule's quote as a `DD-n`, or in an `edit.md`'s Decisions. A review never reports it.

A review reports a Rule conflict when the requirement, a DD, an AC, a TC, or a step demands what an applicable rule forbids, without the user's permission:

- The finding quotes both sides, and it blocks.
- Code that follows the rule is then neither a missed requirement nor a departure from the plan. Code that breaks the rule is reported under the same finding, never as a note.
- The main agent never sends it to a repair. It stops the unit or plan for the user, also under autopilot, and records the answer before work continues.

A rule the change breaks is otherwise an ordinary blocking finding. Never report or fix a rule that was broken before the change.
