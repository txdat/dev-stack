# Stacks

When a goal needs several PRs, each gets its own plan, and the plans form a stack in one directory that shares the issue. Every plan but the root, the lowest-numbered, stacks on one parent; a parent may carry several children. A plan's parent, the parent's parent, and so on are the plans below it.

One issue may hold several stacks, one directory each, since each unit of work takes its own ([scope.md](scope.md)). Review enforces the unit rule ([plan-gate.md](plan-gate.md)).

Two plans neither of which is below the other change disjoint files; when they cannot, stack one on the other. This applies only within one unit.

Units are peers: each starts on Base and proceeds independently, even when two units of one issue change a common file. The author of the PR that merges later resolves any conflict, as between any PRs; no phase does.

A contract between plans belongs to the plan that provides it, in its Design Decisions or a contract file it ships, proven by its ACs and TCs.

A child is designed against the specs below it as if implemented. It cites none of their IDs: it restates each contract fact it relies on as a PC. The PC's Check greps the providing plan's spec, by its absolute path, for the exact name relied on, such as a field or symbol, so a mismatched name fails before review.

A child uses the parent's Base. Its review requires the parent `approved` or later; its execution and code review require it `reviewed`. Its integration TCs exercise the real code below it; mocks of the contract do not prove integration.

The stack publishes at once as the last step: when every plan in it is `reviewed`, create-pr runs once, on the root, and publishes every plan. A published plan never becomes a parent; work that needs a published plan waits for its stack to merge and starts a new stack directory on Base.

## Split

Within one unit, use one plan and one PR unless review needs separable parts or the work holds both a refactor and a feature or fix; judge by distinct behaviors, contracts, and migration risks, not line count.

A refactor is a restructuring of existing code that preserves behavior and could merge alone on Base. A refactor that a feature or fix needs stays in that unit, as its own `Type: refactor` plan below the feature or fix plan; never put both in one plan. A refactor nothing else needs is its own unit. Removing code that the feature or fix replaces or leaves unused belongs to the feature or fix plan.

A plan has one parent. When a plan needs two plans and neither is below the other, stack one of those two on the other, and the plan on the upper one. Changes that need each other go in one plan.

Each further PR is a plan stacked on the one it needs, correct and safe to merge after its parent alone, with incomplete behavior unexposed. The stack is dependency order and merge order.

## Merge forward

After a fix on a plan's Branch, the main agent merges that Branch forward into each child whose Branch exists, then each changed child into its children, each in its own worktree once no phase runs there. It reruns each merged-into plan's local checks, TC tests, and affected tests, and sets each that was `reviewed` to `implemented`, so review-code runs again. `dev-stack.js next` names this merge `merge-forward`.

## Reshape

The user, or autopilot, may split, merge, insert, or drop unapproved plans ([plan-changes.md](plan-changes.md)) that were not auto-reopened, have no Branch or worktree, and are not stopped. An executed or auto-reopened plan is revised instead, an approved plan stays as it is, and a stopped plan waits until its stop ends ([plan-stops.md](plan-stops.md)). A merge never combines a refactor plan with a feature or fix plan ([Split](#split)).

The main agent runs `node $DEV_LIB/bin/dev-stack.js` `renumber` and `drop`; the planner writes or folds the plans. The main agent removes a plan only through `drop`, which relabels its log lines.

- `renumber <root plan> <old>=<new> ...` renames plans with the `Stacks On:` lines and log lines naming them, keeping each parent's number below its children's.
- `drop <plan>` deletes a plan and stacks its children on its parent; for the root, its lowest-numbered child becomes the root and the others stack on it.

To split or insert, renumber the plans above the new one, write it, and stack the plan above it on it; to merge, fold one plan into the other, then drop it. Repoint every contract PC path that names a moved or dropped plan. Each reshaped plan returns to review-feature, since its spec changed.
