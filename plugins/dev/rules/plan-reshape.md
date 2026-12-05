# Reshape

The user, or autopilot, may split, merge, insert, or drop unapproved plans ([plan-changes.md](plan-changes.md)) whose Branch does not exist, that have no worktree, and that are not stopped. A plan executed once is revised instead, an approved plan stays as it is, and a stopped plan waits until its stop ends ([plan-stops.md](plan-stops.md)). A merge never combines a refactor plan with a feature or fix plan ([plan-spec.md — Split PRs](plan-spec.md#split-prs)).

The main agent runs `node $DEV_LIB/bin/dev-stack.js` `renumber` and `drop`; the planner writes or folds the plans. The main agent removes a plan only through `drop`, which relabels its log lines.

- `renumber <root plan> <old>=<new> ...` renames plans with the `Stacks On:` lines and log lines naming them, keeping each parent's number below its children's.
- `drop <plan>` deletes a plan and stacks its children on its parent; for the root, its lowest-numbered child becomes the root and the others stack on it.

To split or insert, renumber the plans above the new one, write it, and stack the plan above it on it; to merge, fold one plan into the other, then drop it. Repoint every contract PC path that names a moved or dropped plan. Each reshaped plan returns to review-feature, since its spec changed.
