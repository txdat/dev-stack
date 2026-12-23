# Worktrees

## Commands

- Create any worktree only with `node $DEV_LIB/bin/dev-worktree.js create <name> <branch> <target>`. A plan's is `create <issue>_<slug>-pr<N> <Branch> <target>`, where target is the PR target: `origin/<Base>` (local Base without one), or the parent plan's Branch for a stacked plan. A direct-edit unit's is `create <issue>_<slug> <Branch> origin/<Base>`. On an existing Branch it reattaches that Branch as it is, so a worktree that went missing is recreated the same way.
- When the `Branch:` of a plan or an `edit.md` is first set, the name must be new, since `create` reattaches an existing branch with its commits:
  - It must exist neither locally nor on `origin`, checked with `git ls-remote --exit-code --heads origin <branch>`.
  - It must differ from the `Branch:` of every other plan and `edit.md` under `docs/plans`.
  - When the convention's name is taken, pick another under the convention.
- Remove any worktree `dev-worktree.js create` made, including a plan's, only with `node $DEV_LIB/bin/dev-worktree.js remove <worktree>`:
  - It refuses a locked worktree, a scratch, and one outside the worktrees root.
  - It deletes a clean worktree, then its local branch only when `origin` has the same tip and no plan names the branch as `Base:`. It prints `deleted <branch>` or `kept <branch>`.
  - When it lists ignored files, check them for unrelated work. When none is unrelated work, rerun it with `--ignored-checked`; otherwise keep the worktree and report it.
  - Report each `kept <branch>` with its reason and each refused worktree; never discard its changes.
- `create` links installed dependencies from the main root, at the root and beside each tracked manifest, such as `api/node_modules` in a monorepo. When linking fails, it removes the worktree and any branch it made.
- To link a dependency at any other path, run `dev-worktree.js link-deps <worktree> <path>`. For a reused worktree that lacks its links, run `dev-worktree.js link-deps <worktree>`.
- Before any command that changes a linked dependency directory, run `dev-worktree.js isolate-dep <worktree> <path>`; installing through the symlink corrupts the main root.
- Run code, tests, and branch Git operations in the worktree. Never stash, reset, or clean to get past unrelated changes in the worktree or the main root.

## Scratches

Scratches are never resumed. Before reporting the task or ending the session with a handoff, remove each scratch the task created that `git worktree list` still shows, with `node $DEV_LIB/bin/dev-worktree.js scratch-remove <scratch>`. Never remove a scratch a running agent still uses. When a later step reads a scratch's uncommitted changes, first save `dev-worktree.js scratch-diff <scratch>` in the task's temporary directory.

## Plan worktrees

Each plan has its own worktree at `~/wt/<repo>-<issue>_<slug>-pr<N>`, found by that path, never recorded.

- One phase runs in a worktree at a time, on the plan's own Branch. The worktree and its Branch stay until create-pr removes them after publishing the whole stack.
- Until the plan is `published`, never rewrite its Branch, even before a push; fix it with new commits. [plan-stacks.md — Merge forward](plan-stacks.md#merge-forward) carries the fix into its children.
