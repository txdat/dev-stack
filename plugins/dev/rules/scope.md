# Scope

The plan-backed workflow covers application code and developer tooling other than this dev flow, with their tests, including refactors. It applies in these cases:

- The user invokes [design-feature](../skills/design-feature/SKILL.md), or [autopilot](../skills/autopilot/SKILL.md) or [autopilot-design](../skills/autopilot-design/SKILL.md), which run it. Each unit is then routed under [Route](#route).
- The user invokes a later phase on a plan: review-feature, execute-feature, review-code, or create-pr.
- The user invokes [run-stack](../skills/run-stack/SKILL.md), which delivers routed units.

Docs, declarative config, and this dev flow — its skills and its [scripts](../bin) with their tests — take the direct-edit path. Without design-feature, that path is [CORE.md — Work](CORE.md#work). Inside plan work, such a change of the plan's unit goes on the plan's Branch with its implementation, after its proof commit.

The exception is a `Type: config` plan: a declarative config change that must merge as its own PR within a stack, such as a flag a plan above it reads.

A mixed change follows the workflow for its code.

## Units

A unit of work is a set of changes connected by chains of needs: change X needs change Y when X fails to build, fails its ACs or tests, or is unsafe to merge without Y. A change that needs no other change, and that no other change needs, is its own unit. Sharing files or an issue is not a need.

Each unit takes its own plan-backed stack or direct edit, and its own PRs; no plan, stack, or PR holds two units.

## Route

A unit takes one route as a whole. The agent that splits the work, the one running design-feature or autopilot's main agent, takes the first row whose condition holds:

| Row | Condition | Route |
|---|---|---|
| 1 | The unit needs a [design-system](../skills/design-system/SKILL.md) document that is not yet approved | stop for the user |
| 2 | The requested change itself needs a write to a shared environment outside Git | stop for the user |
| 3 | Every change in the unit is docs, declarative config, or this dev flow | direct edit |
| 4 | The unit needs more than one PR under [plan-stacks.md — Split](plan-stacks.md#split) | plan-backed |
| 5 | The unit is contained | direct edit |
| 6 | Otherwise | plan-backed |

The user may choose the other route for a unit that rows 4 to 6 decide.

A change is contained unless one of these holds. One that the agent cannot rule out counts as holding:

- **Irreversible:** when the change works as designed, reverting its PR still leaves something to repair in stored data or an external system.
- **Concurrency:** it adds or changes a lock, a transaction, or the handling of overlapping writes or jobs.
- **Security:** it changes authentication, secrets, or validation that guards a security boundary, adds or removes a permission the server enforces, or changes who holds one.
- **Payment:** it changes how an existing flow calculates what a customer pays or the tax on it, such as the order in which vouchers and service charge apply.
- **Data schema:** it needs a migration or backfill, adds a required field or unique index, or renames, retypes, removes, or redefines a stored field.
- **API contract:** it breaks a deployed version of another app, such as by rejecting a request that version can still send, or changes a contract used outside this repository.
- **External service:** it changes what is sent to, or how it calls, a service outside this repository or another deployment, and no test environment of that service that the project's own team manages can check the change. A mock, or a sandbox the provider runs, does not count, even through the team's own account or staging.

These do not by themselves meet the condition named:

- **Irreversible or Data schema:** a changed calculation of a stored value, or a changed cache.
- **Security:** filtering within permissions already held.
- **External service:** a call between this repository's services in one environment, or a call to the app's own database or cache.

A module is a package, a service, or, in a repository with neither, a top-level source directory. Every directory inside one module, such as `src/board/` and `src/extension/` of a single-package repository, is part of that module.
