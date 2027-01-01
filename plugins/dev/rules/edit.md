# Direct-Edit Units

The `edit.md` of a unit that [scope.md — Route](scope.md#route) sends to a direct edit. The agent running design-feature, or autopilot's main agent, writes it, and [run-stack](../skills/run-stack/SKILL.md) delivers it as one PR. A direct edit made without either has none.

## Location

The file is `docs/plans/<issue>_<slug>/edit.md`, in the main working tree under [plan.md — Artifact](plan.md#artifact), which also owns why it is never committed. Its directory is named under [artifact.md — Naming and language](artifact.md#naming-and-language) and holds one `edit.md` or one stack's plans, never both.

No gate reads an `edit.md`, so before writing one, run `git check-ignore -q docs/plans/<issue>_<slug>/edit.md` in the main root. When it fails, write nothing and report that Git does not ignore `docs/plans/`.

## Schema

```text
# <title>
Type: feature|fix|refactor|config|docs
Base: <branch>
Branch: <branch>
Issue: #N|none
Route: contained|exempt|user
## Requirement
<the outcome, what counts as done, the user's constraints, and what is out of scope>
## Edit Points
- <path> — <symbol, or "new">
## Test Files
- <path>
## Measurement
- <what is measured> — Run: <command and workload> | Base: <value> | Target: <value, and its source>
## Decisions
- <question> — Options: <considered> | Choice: <chosen, by whom> | Why: <reason>
## Evidence
<for each fix-bug Proposal: cause, fix option, original reproduction, and the regression patch's path>
```

- `Type:` is `fix` for a bug, `feature` for new or changed behavior, and `refactor` for a code change that keeps behavior. It is `config` for a config change under [plan-verification.md](plan-verification.md), and `docs` for a change that touches only docs.
  - When a unit mixes them, take the first that applies of `fix`, `feature`, `refactor`, `config`, and `docs`.
- `Branch:` is a new branch under [worktree.md](worktree.md); [GIT.md — Branches](GIT.md#branches) chooses Base.
- `Route:` is `contained` for row 5 of the Route table, `exempt` for row 3, and `user` when the user chose the route.
- Edit Points and Test Files give paths from the repository root. Omit Test Files for `config` and `docs`, Evidence without a Proposal, and Decisions when there are none.
- When a run brief lists the unit, the Requirement follows [run-brief.md — Use](run-brief.md#use).
- When another unit delivers an outcome of the issue, the Requirement's out-of-scope part names the outcome and that unit.
- Include Measurement when an outcome is speed or resource use, such as documents read per call; omit it otherwise.
  - Its workload shows the cost the requirement names. Any script it needs stays beside the `edit.md` and loads the code under test from the working directory.
  - When a `fix`, `feature`, or `refactor` must keep results identical, Test Files include a test that passes both before and after it.
  - Target is the one the requirement states, unchanged. When it states none, Target is a value better than Base by more than repeated runs vary.
- Each regression patch is `regression-<n>.patch`, numbered from 1, beside the `edit.md`.

An `edit.md` holds no ACs, TCs, or status. Git and `gh` show its progress under [direct-edit.md — Rerun](../skills/run-stack/direct-edit.md#rerun).

## Changes

Once the unit's delivery starts, only the main agent changes its `edit.md`:

- It adds each decision taken to Decisions, with who took it.
- It changes `Type:`, Edit Points, or Test Files when a decision taken requires it.
- It sets `Route: user` when the user accepts a change that is not contained.
- It changes the Requirement or a Measurement's Target only on the user's decision.
