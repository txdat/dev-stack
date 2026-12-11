# Git

## Ownership

The main agent owns Git mutations unless a task explicitly delegates them. Use the configured Git identity and active `gh` account. Never invent authors, switch accounts, or inject tokens; missing identity or auth blocks the operation.

## Branches

Base is the branch the task or its issue names, else the default branch. A plan records it as `Base:` ([plan-schema.md](plan-schema.md)); a stacked plan takes its parent's Base under [plan-stacks.md](plan-stacks.md).

The protected branches are Base, `internal`, `main`, `master`, and every branch whose name starts with `release`, such as `release/1.2`, matched ignoring ASCII case, so `Main` is protected.

Never commit, merge locally, or push a change onto a protected branch; a change reaches a protected branch only through a PR. When the checkout is on a protected branch, create a branch for a direct edit, or the plan's worktree under [plan.md — Worktree](plan.md#worktree), before the first commit. This rule authorizes no commit, push, or PR.

Never create a branch, including a worktree's, whose name is a protected branch; name it by the project's convention instead. `dev-worktree.js create` refuses `internal`, `main`, `master`, and `release*`; it cannot know Base.

When the task works in a worktree, run its code, tests, and branch Git operations there. Never stash, reset, or clean to get past unrelated changes in a worktree or the main root.

## History

Never rewrite a branch's pushed commits, by rebase, reset, or force-push; fix it with new commits. Only a skill the user invokes by name, such as [rebase-pr-stack](../skills/rebase-pr-stack/SKILL.md), may rewrite them, and it force-pushes only with `--force-with-lease`.

Agents never merge a PR; the user merges it.

## Cleanup

Once the task's work completes, the main agent cleans up each worktree and local branch the task created, including a branch it fetched, such as a PR head:

1. Run `git fetch --prune origin`, so the checks below read current remote branches.
2. Remove each such worktree that `dev-worktree.js create` made, with `dev-worktree.js remove` ([worktree.md](worktree.md)). Report any other worktree instead.
3. When the task switched the main root to another branch, switch it back to the branch it started on, unless the main root has uncommitted changes.
4. Delete each remaining such branch with `git branch -D` when one of these holds, so no change is lost:
   - `git rev-list <branch> --not --remotes` lists nothing;
   - `gh pr view <branch> --json state,headRefOid` shows `MERGED` at the branch's tip;
   - the task fetched the branch only to read its commits.
5. Report each worktree or branch kept, with its reason.

Exceptions:

- A local branch that existed before the task stays and is reported, unless the user's request covers deleting it ([Safety](CORE.md#safety)).
- Never delete a protected branch, or a branch checked out in the main root or a remaining worktree; report it as kept.
- A plan's worktree and `Branch:` stay until the plan is `published`; [create-pr](../skills/create-pr/SKILL.md) removes them.
- A stop or a handoff keeps every worktree other than a scratch, and every branch, for the session that resumes the work, and the handoff records each one.

## Pull requests

A PR body follows the project template and [artifact.md — Naming and language](artifact.md#naming-and-language):

- Open with one to three sentences, in the template's summary section where it has one, otherwise at the top. State the problem or request, what the PR does about it, and the expected result, in plain words a reader outside the codebase follows. Leave out code, file paths, and plan IDs.
- Then detail the change, why, how it was verified, and limitations.
- Add `Refs #N` when an issue is linked, never a closing keyword.
- When the PR is part of a stack, list the PRs below it, in order.
