# Stacks

When a goal needs several PRs, each gets its own plan, and the plans form a stack in one directory that shares the issue. Every plan but the root, the lowest-numbered, stacks on one parent; a parent may carry several children. A plan's parent, the parent's parent, and so on are the plans below it.

One issue may hold several stacks, one directory each, since each unit of work takes its own ([scope.md](scope.md)). Review enforces the unit rule; the gate reads no prose, so it cannot.

Two plans neither of which is below the other change disjoint files; when they cannot, stack one on the other. This applies only within one unit.

Units are peers: each starts on Base and proceeds independently, even when two units of one issue change a common file. The author of the PR that merges later resolves any conflict, as between any PRs; no phase does.

A contract between plans belongs to the plan that provides it, in its Design Decisions or a contract file it ships, proven by its ACs and TCs.

A child is designed against the specs below it as if implemented. It cites none of their IDs: it restates each contract fact it relies on as a PC. The PC's Check greps the providing plan's spec, by its absolute path, for the exact name relied on, such as a field or symbol, so a mismatched name fails before review.

A child uses the parent's Base. Its review requires the parent `approved` or later; its execution and code review require it `reviewed`. Its integration TCs exercise the real code below it; mocks of the contract do not prove integration.

The stack publishes at once as the last step: when every plan in it is `reviewed`, create-pr runs once, on the root, and publishes every plan. A published plan never becomes a parent; work that needs a published plan waits for its stack to merge and starts a new stack directory on Base.

[plan-reshape.md](plan-reshape.md) owns splitting, merging, inserting, and dropping plans.
