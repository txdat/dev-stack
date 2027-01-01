# Plan-Backed Delivery

The shared contract for application plans. Phase skills say how to do each phase; this file and the files it lists own what they share. [artifact.md](artifact.md) owns artifact naming and prose language, [review.md](review.md) how every review runs, and [worktree.md — Plan worktrees](worktree.md#plan-worktrees) each plan's worktree.

Read only the files a step needs:

- [scope.md](scope.md): when the workflow applies, units of work, and each unit's route.
- [plan-schema.md](plan-schema.md): the plan's header, sections, IDs, and fields.
- [plan-spec.md](plan-spec.md): writing ACs, TCs, steps, and PCs, and which decisions belong to the user.
- [plan-changes.md](plan-changes.md): what may change after approval, and the decision a spec that cannot be followed needs.
- [plan-gate.md](plan-gate.md): what the gates and the stack log refuse, and what they cannot catch.
- [plan-stacks.md](plan-stacks.md): splitting work into PRs, plans stacked across them, merging a fix forward, and splitting, merging, inserting, or dropping plans.
- [plan-verification.md](plan-verification.md): test-first proof, the per-TC report, and the rationale that ships.
- [plan-review-rounds.md](plan-review-rounds.md): review rounds and failed fixes.
- [plan-review-scratch.md](plan-review-scratch.md): review-code round scratches, repros, and a repair's verification.
- [plan-stops.md](plan-stops.md): when a plan stops and how a stop ends.

## Sequence

design-feature → review-feature → user sets `Status: approved` or runs `dev-stack.js approve --user` (or run-stack `--auto-approve` or autopilot-design sets `auto-approved`) → execute-feature → review-code → create-pr

| Status | Set by |
|---|---|
| `planning` | design-feature, a revision before approval, the user's `dev-stack.js reopen`, or autopilot's `dev-stack.js auto-reopen` |
| `needs-changes`, `ready` | review-feature's verdict, recorded with `Spec:` |
| `approved` | the user only, from `ready` or `auto-approved`, with `dev-stack.js approve --user` or by editing the plan |
| `auto-approved` | `dev-stack.js approve`, from `ready`, on a stack that `dev-stack.js autopilot` claimed ([plan-gate.md](plan-gate.md)); gates treat it as `approved` |
| `implemented` | execute-feature, or the main agent after any change to a `reviewed` plan's Branch, such as a merge forward ([plan-stacks.md — Merge forward](plan-stacks.md#merge-forward)) |
| `reviewed` | `dev-stack.js code-review <plan> pass <reviewed SHA>`, from `implemented`, which logs the pass and sets `Tip:` to the Branch tip |
| `published` | create-pr's `dev-publish.js publish` |

A gate blocks each phase until its entry status holds, and blocks every gated phase on a stopped plan ([plan-stops.md](plan-stops.md)) or a frozen one ([plan-changes.md](plan-changes.md)). The create-pr gate also blocks a `reviewed` plan whose last logged review-code verdict is not a pass at its `Tip:`. No phase resumes or edits a published plan.

Without a Skill tool, read a gated phase's skill (review-feature, execute-feature, review-code, or create-pr) as [CORE.md — Skills](CORE.md#skills) says, in a message that says `Starting <phase> on <plan path>` and names no other plan.

## Artifact

One plan delivers one PR. Plans live in the main working tree (`node $DEV_LIB/bin/dev-utils.js main-root`), never a linked worktree, at `docs/plans/<issue>_<slug>/pr<N>.spec.md`, named under [artifact.md — Naming and language](artifact.md#naming-and-language). One directory holds one stack; a parent's number is below its children's. A direct-edit unit's directory holds an `edit.md` instead ([edit.md](edit.md)).

Any Measurement script a plan's AC runs stays beside the plan in that directory and loads the code under test from the working directory.

Plans are never committed: the code, its tests, and the PR carry what ships ([plan-verification.md — Rationale](plan-verification.md#rationale)). Git must ignore `docs/plans/` through the global excludes file or `.git/info/exclude`, never a committed `.gitignore`; the gates and `dev-stack.js check` block when Git does not ignore it. Never run `git clean -x`; it deletes plans.

Every phase takes exactly one plan path, absolute or under `~`, or a `@` file mention of one, `@<path>`, resolved in the caller's directory. So `@docs/plans/<issue>_<slug>/pr<N>.spec.md` resolves only from the main working tree; a phase running in a worktree takes the absolute path. Never pick a plan by slug or recency.

