# Worktrees

- Create any worktree only with `node $DEV_LIB/bin/dev-worktree.js create <name> <branch> <target>`. A plan's is `create <issue>_<slug>-pr<N> <Branch> <target>`, where target is the PR target: `origin/<Base>` (local Base without one), or the parent plan's Branch for a stacked plan. On an existing Branch it reattaches that Branch as it is, so a worktree that went missing is recreated the same way.
- When a plan's `Branch:` is first set, or autopilot names a direct edit's branch, the name must exist neither locally nor on `origin`, checked with `git ls-remote --exit-code --heads origin <branch>`, since `create` reattaches an existing branch with its commits. It must differ from every other plan's `Branch:` under `docs/plans`. When the convention's name is taken, pick another under the convention.
- Remove any worktree `dev-worktree.js create` made, including a plan's, only with `node $DEV_LIB/bin/dev-worktree.js remove <worktree>`. It deletes a clean worktree, then its local branch only when `origin` has the same tip, and prints `deleted <branch>` or `kept <branch>`. When it lists ignored files, check them for unrelated work, then rerun it with `--ignored-checked`. Report each `kept <branch>` with its reason and each worktree it refuses, which stays; never discard its changes.
- Scratches are never resumed. Before reporting the task or ending the session with a handoff, remove each scratch the task created that `git worktree list` still shows, with `node $DEV_LIB/bin/dev-worktree.js scratch-remove <scratch>`. Never remove a scratch a running agent still uses. When a later step reads a scratch's uncommitted changes, first save `dev-worktree.js scratch-diff <scratch>` in the task's temporary directory ([CODING.md — Temporary files](CODING.md#temporary-files)).
- `dev-worktree.js link-deps <worktree>` links installed dependencies from the main root. Before any command that changes a linked dependency directory, run `dev-worktree.js isolate-dep <worktree> <name>`; installing through the symlink corrupts the main root.
- Run code, tests, and branch Git operations in the worktree. Never stash, reset, or clean to get past unrelated changes in the worktree or the main root.

## Cleanup

Once the task's work completes, the main agent cleans up each worktree and local branch the task created, including a branch it fetched, such as a PR head:

1. Run `git fetch --prune origin`, so the checks below read current remote branches.
2. Remove each such worktree that `dev-worktree.js create` made, with `remove` above. Report any other worktree instead.
3. When the task switched the main root to another branch, switch it back to the branch it started on, unless the main root has uncommitted changes.
4. Delete each remaining such branch with `git branch -D` when one of these holds, so no change is lost:
   - `git rev-list <branch> --not --remotes` lists nothing;
   - `gh pr view <branch> --json state,headRefOid` shows `MERGED` at the branch's tip;
   - the task fetched the branch only to read its commits.
5. Report each worktree or branch kept, with its reason.

Exceptions:

- A local branch that existed before the task stays and is reported, unless the user's request covers deleting it ([CODING.md — Ownership](CODING.md#ownership)).
- Never delete a protected branch, or a branch checked out in the main root or a remaining worktree; report it as kept.
- A plan's worktree and `Branch:` stay until the plan is `published`; [create-pr](../skills/create-pr/SKILL.md) removes them.
- A stop or a handoff keeps every worktree other than a scratch, and every branch, for the session that resumes the work, and the handoff records each one.
