---
name: rebase-pr-stack
description: "On explicit request only, rebuild an open PR chain so each unmerged PR is one commit on its parent and merging one PR no longer forces conflicted rebases on the rest."
model: sonnet
effort: medium
---

# /rebase-pr-stack — Rebuild a PR Chain

Rebuild a chain of open PRs, each based on the one below, so each PR is exactly its own diff in one commit on its parent. Merging the bottom PR then needs no conflict resolution above it. Run only on the user's explicit request; no phase starts or suggests it. It fits a chain whose lower PR merged and left the rest `DIRTY`, or whose branches carry merge commits that pull trunk into each PR.

Follow the project's Git rules from its AGENTS.md, CLAUDE.md, or the docs they reference. The rebuild rewrites every open branch of the chain, which [worktree.md — Plan worktrees](../../rules/worktree.md#plan-worktrees) forbids for an unpublished plan. Stop when an open PR's branch is the `Branch:` of a plan under `docs/plans` that is not `published`. Also stop when an open PR's branch is a protected branch ([GIT.md — Branches](../../rules/GIT.md#branches)).

Never edit a `published` plan ([plan.md — Sequence](../../rules/plan.md#sequence)) or run `dev-stack.js` or `dev-publish.js` on it.

## 1. Resolve

Start from the PR number or URL the user gave, else the current branch's PR. Read each PR with `gh pr view <PR> --json number,url,state,title,author,isCrossRepository,baseRefName,headRefName,headRefOid,mergeCommit,changedFiles,additions,deletions`. Walk down through each base that is another PR's head, found with `gh pr list --head <base> --state all --json number,state`, and up with `gh pr list --base <head> --state open`. Trunk is the base of the lowest PR reached.

Where `gh stack` is installed and the current branch is in the chain, `gh stack view --json` lists the same chain. Never run a `gh stack` command that switches or rewrites branches, such as `checkout` or `rebase`: they act on the user's checkout.

Run `git fetch origin --prune`, then stop on any of these:

- no PR for the current branch, or a merged or closed starting PR;
- a cross-repository PR, or a closed unmerged PR in the chain;
- two open children of one PR;
- an open PR whose `origin/<branch>` is not its `headRefOid`;
- a local branch of an open PR with commits `git rev-list origin/<branch>..<branch>` lists, since the rebuild would not carry them;
- an existing `rebuild/<branch>`, which `dev-worktree.js create` would reattach as it is.

## 2. Find merged parents

GitHub retargets a child to trunk when its merged parent's branch is deleted, so the walk down misses that parent.

For the bottom open PR `C`, let `<d>` be `TZ=UTC git log --reverse --date=format-local:%F --format=%cd origin/<C> --not origin/<trunk> | head -1`, the UTC date of its oldest commit outside trunk, since GitHub search dates are UTC. List `gh pr list --state merged --base <trunk> --search "merged:>=<d>" --limit 100 --json number,headRefName,headRefOid,mergeCommit`. Stop when it returns 100 entries, since the parent may lie beyond them. Fetch each listed `headRefOid` missing locally with `git fetch origin pull/<n>/head`.

A listed PR is a merged parent when `git merge-base <headRefOid> origin/<C>` is not an ancestor of `origin/<trunk>`. That holds even when the parent gained commits after `C` last merged it. The newest merged parent is the one whose merge-base descends from the others'. On a tie, take the PR whose `headRefName` was `C`'s base before the retarget, else stop. That base is the `previousRefName` from the query below, or `C`'s `baseRefName` when it returns none:

```bash
gh api graphql -F o='{owner}' -F r='{repo}' -F n=<C> -f query='query($o:String!,$r:String!,$n:Int!){repository(owner:$o,name:$r){pullRequest(number:$n){timelineItems(itemTypes:[BASE_REF_CHANGED_EVENT],last:1){nodes{... on BaseRefChangedEvent{previousRefName}}}}}}'
```

## 3. Extract each open PR's own diff

`<dir>` is the task's temporary directory. For each open PR `C`, let `P` be its parent's tip: `origin/<parent>` for an open parent, the newest merged parent's `headRefOid` from step 2, else trunk.

When `P` is the newest merged parent's `headRefOid` and that PR's `mergeCommit` is an ancestor of `$Tc`, set `base=$Tc` in place of the `merge-tree` line. `$Tc` then already holds that parent's change, and `merge-tree` would conflict wherever trunk later edited the parent's lines:

```bash
Pc=$(git merge-base <P> origin/<C>)            # newest parent commit C contains
Tc=$(git merge-base origin/<trunk> origin/<C>) # newest trunk commit C contains
base=$(git merge-tree --write-tree "$Pc" "$Tc") || { echo conflict; exit 1; }
echo "$base" > <dir>/<pr>.base
git diff --binary --no-renames "$base" origin/<C> > <dir>/<pr>.patch
git log --no-merges --no-renames --format= --name-only origin/<C> --not "$Pc" "$Tc" | sort -u > <dir>/<pr>.owned
```

The base holds everything `C` merged from its parent and trunk, so the patch holds only `C`'s own changes. The owned paths are the paths `C`'s own commits touch. Stop and report on a `merge-tree` conflict, an empty patch, or a patch path outside `<pr>.owned`. A `merge-tree` conflict means `C` resolved a parent-trunk conflict by hand; the user rebuilds that PR.

## 4. Propose

Show the user, then wait:

| PR | Branch | New base | Diffstat now | Planned diffstat | Merge commits removed | Commits replaced |
|---|---|---|---|---|---|---|

The planned diffstat is `git apply --stat <dir>/<pr>.patch` plus any approved artifact. Also list:

- any per-PR artifact the project's rules require, such as a version bump, that trunk's progress invalidates, with its planned change;
- each open PR whose base is a merged branch, with its retarget onto trunk or the open PR below;
- each PR whose author is not the active `gh` user, since its new commit takes the configured identity ([GIT.md — Ownership](../../rules/GIT.md#ownership));
- each local branch of a PR in the chain that step 8 deletes: `git merge-base --is-ancestor <branch> <that PR's headRefOid from step 1 or 2>` succeeds, and `git worktree list` shows no checkout of it, the main root included.

Approval authorizes the listed force-pushes, retargets, and branch deletions; any change to the proposal needs approval again.

## 5. Rebuild

Back up each open branch with `git branch backup/<branch> <its headRefOid>`. When `backup/<branch>` exists, reuse it if it points at that `headRefOid`, else stop. Create the worktree with `node $DEV_LIB/bin/dev-worktree.js create 0_pr<bottom open PR>-rebase rebuild/<bottom branch> origin/<trunk>`. Link dependencies with `link-deps` under [worktree.md](../../rules/worktree.md).

For each open PR bottom to top, in the worktree:

```bash
git switch -c rebuild/<branch> <previous rebuild branch>   # skip for the bottom PR
git apply -3 <dir>/<pr>.patch
git commit -m '<PR title, without its (#<pr>) suffix>'
```

Before `git commit`, apply and `git add` only the approved artifact changes beyond the patch. When `git apply -3` leaves a conflict, stop and report its paths. One commit per PR rebases deterministically after a later squash merge; never carry the old intra-PR commits.

## 6. Verify

1. **Content.** `git diff --binary --no-renames -U0 rebuild/<previous> rebuild/<branch> -- . <excludes> | git patch-id --verbatim` must equal the same command on `$(cat <dir>/<pr>.base) origin/<C>`, with the same `<excludes>`. `<excludes>` is `':!<path>'` for each approved artifact path, and `origin/<trunk>` replaces `rebuild/<previous>` for the bottom PR. For each artifact path, `git diff` it between the same two pairs; the diffs must differ only in the approved artifact lines. A mismatch means dropped or changed content: stop.
2. **Checks.** At each rebuilt tip, run the project's local checks and the affected tests under [CODING.md — Tests](../../rules/CODING.md#tests). Run the same checks at each PR's original head in `node $DEV_LIB/bin/dev-worktree.js scratch 0_pr<C>-orig origin/<C>`, then run `scratch-remove`. A failure only the rebuilt tip shows stops before step 7; report a failure both show.
3. **Next merge.** Create `node $DEV_LIB/bin/dev-worktree.js scratch 0_pr<bottom open PR>-sim origin/<trunk>` and run the block below there. The bottom commit must drop as already applied, the rest must replay without conflict, and the block must print `top tree identical`. Otherwise run `git rebase --abort` there and stop before step 7. Run `scratch-remove` after it, or on a stop.

```bash
git merge --squash rebuild/<bottom branch> && git commit -qm sim
s=$(git rev-parse HEAD)
git checkout -q --detach rebuild/<top branch> && git rebase "$s"
git diff --quiet HEAD rebuild/<top branch> && echo 'top tree identical'
```

To rebuild after a stop in steps 5–6:

1. Discard the rebuild's uncommitted changes in the step 5 worktree (`git -C <worktree> reset --hard && git -C <worktree> clean -fd`), then `dev-worktree.js remove` it; it reports `kept rebuild/<bottom branch>`, which has no remote.
2. `git branch -D` each unpushed `rebuild/<branch>`, keeping the `backup/<branch>` refs.
3. Start step 3 again. Each rebuild counts against the attempt limit in [CORE.md — Work](../../rules/CORE.md#work).

## 7. Push

Recheck that every PR in the chain is still `OPEN`. Push the whole chain in one atomic call, leasing each branch on its `headRefOid` from step 1, never bare `--force`:

```bash
git push --atomic origin \
  --force-with-lease=<branch1>:<headRefOid1> --force-with-lease=<branch2>:<headRefOid2> \
  rebuild/<branch1>:<branch1> rebuild/<branch2>:<branch2>
```

A rejected lease means a remote branch moved since step 1, and the atomic push changes none: stop and report it. Then run each approved `gh pr edit <PR> --base <new base>`.

Recheck each PR with `gh pr view <PR> --json baseRefName,mergeStateStatus,changedFiles,additions,deletions`. While `mergeStateStatus` is `UNKNOWN`, recheck once; report a PR still `UNKNOWN` as unverified. The bases must form the chain, `mergeStateStatus` must not be `DIRTY`, and each diffstat must equal its planned one.

## 8. Clean up and report

When a step 7 recheck fails, stop with the worktree and refs kept; a PR still `UNKNOWN` does not fail it. Otherwise clean up:

1. Remove the worktree under [worktree.md](../../rules/worktree.md) and the files this run put in `<dir>`.
2. `git branch -D` each `rebuild/<branch>`, whose commit is now on `origin/<branch>`.
3. `git branch -D` each `backup/<branch>`, unless step 7 left a PR unverified; then keep and report every backup.
4. `git branch -D` each local branch step 4 listed for deletion, since its PR merged, or step 6 proved its PR's new commit carries the same content.
5. Report each other local branch of a PR in the chain. When it is checked out, `git branch -D` refuses it, and a plain `git pull` there would merge its old commits back; `git reset --keep origin/<branch>` there needs the user's confirmation.

Report the chain, each PR's diffstat before and after, the merge commits removed, the check results, the next-merge result, each replaced and new SHA, any kept backup, and CI under [CORE.md — Work](../../rules/CORE.md#work). A deleted branch comes back with `git branch <name> <replaced SHA>`, or a merged parent's with its PR's `headRefOid`, until `git gc` prunes its commits. After a later merge leaves the rest `DIRTY`, rerun /rebase-pr-stack.
