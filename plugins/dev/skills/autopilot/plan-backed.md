# Plan-backed

How [autopilot](SKILL.md) delivers a unit its Triage routes to plan-backed delivery. These rows follow the prompt and missing-input rules in [SKILL.md — Handoffs](SKILL.md#handoffs). run-stack's phases take the inputs its [step 2](../run-stack/SKILL.md) and [review.md — Reviewer](../../rules/review.md#reviewer) list.

| Step | Agent, job | Inputs | Delegated | Off-limits | Returns |
|---|---|---|---|---|---|
| design-feature | [planner](../../agents/planner.md), Design; design-feature | requirement, `#N`, the brief under [SKILL.md — Grill-me brief](SKILL.md#grill-me-brief), the triage kind, for a bug `Type: fix` with the Proposal and patch path, the user's answers labeled as the user's, any branch names passed as taken, which the plan's `Branch:` must differ from, that it decides for the user under [Decisions](decisions.md) | plan files at their [plan.md — Artifact](../../rules/plan.md#artifact) path | code, tests, Git mutations, worktrees, `dev-stack.js` writes, `approved` or `auto-approved` | each stack's root and plan paths with Status, check results, each decision it took with its options and follow-ups, any `renumber` or `drop` a reshape needs, each question Decisions stops on with options and a recommendation |
| code repairs | executor, Chunk | each blocking review-code finding with any repro, exclusive files, each as its absolute path under the worktree, the worktree's absolute path, Branch, and round; verification under [plan-review-scratch.md](../../rules/plan-review-scratch.md) and failed-fix reporting under [plan-review-rounds.md](../../rules/plan-review-rounds.md) | commits on that Branch, the verification's `-fix` scratch | the plan and its tests, push, merges, creating or removing worktrees other than the `-fix` scratch; in the main root, any edit, command, or Git operation | files changed, commit SHAs, each check with its result, each failed fix-and-verify attempt with its failure, anything unresolved, and each finding's rerun result |

Run design-feature with the current unit's requirement, the issue, any grill-me brief, and for a bug `Type: fix` with the proposal and its regression patch. Pass design-feature, as taken, each branch an earlier unit of this input created. It decides its own questions under [Decisions](decisions.md) and returns one stack per unit of work it finds ([scope.md](../../rules/scope.md)); a question it returns is a stop under Decisions.

Keep design-feature's planner only until it returns its stacks and finishes any reshape.

For each stack in the order design-feature returns them, run [run-stack](../run-stack/SKILL.md) `<root> --auto-approve`. It publishes that stack as draft PRs and removes its worktrees once every plan is `reviewed`. Each stack is its own unit of work, which triage did not split out; it keeps the current unit's `Triage` section and route and is not triaged again.

Plan-backed delivery also handles these cases:

- When design-feature's planner returns a reshape, run its `renumber` or `drop` and resume it.
- For a change in the third column of the [plan-changes.md](../../rules/plan-changes.md) table on an approved plan, pass the choice to run-stack's revise step for the unapproved plan above it, or to a fresh planner that writes a new plan ([plan-stacks.md — Reshape](../../rules/plan-stacks.md#reshape)). Then rerun run-stack.
- When run-stack ends with a plan stopped under [plan-changes.md](../../rules/plan-changes.md), apply [Decisions](decisions.md), then handle the plan by its approval:
  - When the user approved it, stop for the user's `dev-stack.js reopen <plan>` under [Decisions](decisions.md).
  - When its approval is `auto-approved`, first run `node $DEV_LIB/bin/dev-stack.js auto-reopen <plan>`; if it refuses, record the stop under [plan-stops.md](../../rules/plan-stops.md) and stop for the user.
  - Once unapproved or auto-reopened, pass each choice, labeled as autopilot's, to run-stack's revise step under [Resume](resume.md)'s revise rules, then rerun run-stack; [Finish](SKILL.md#3-finish)'s stop applies only when Decisions stops.
