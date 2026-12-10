---
name: split-pr-atomic
description: "On explicit request only, split one open PR into atomic PRs, one stack per unit of work, that together carry exactly its diff, then close the original with a link to them."
model: opus
effort: medium
---

# /split-pr-atomic — Split a PR into Atomic PRs

Split one open PR into smaller PRs, one stack per unit of work, that together carry exactly its diff, then close the original with a link to them. Run only on the user's explicit request; no phase starts or suggests it. Write PR bodies and comments under [artifact.md — Naming and language](../../rules/artifact.md#naming-and-language).

Pass a PR number or URL, or a `published` plan path, whose PR is `gh pr list --head <Branch> --state open`. A published plan is frozen ([plan.md — Sequence](../../rules/plan.md#sequence)): read it, never edit it or run `dev-stack.js` or `dev-publish.js` on it. Slices are PRs, not plans.

## 1. Resolve

Run `gh pr view <PR> --json number,url,state,title,body,author,isCrossRepository,baseRefName,headRefName,headRefOid`, then `git fetch origin`. Stop on a merged, closed, or cross-repository PR, or when `origin/<head>` is not `headRefOid`. `H` is that SHA, `M` is `git merge-base origin/<base> H`, and the diff is `git diff M H`. When `gh pr list --base <head> --state open` lists PRs stacked on it, they keep their diffs only if the last slice is merged into each of their branches: include that in the proposal or stop.

## 2. Rules

Whatever the project's rules say, no slice holds two units of work under [scope.md](../../rules/scope.md). A PR holding several units splits into one chain of slices per unit. The main agent stops when such a PR has PRs stacked on it, since a stacked PR cannot target two chains.

The project's atomic-PR rules, from its AGENTS.md, CLAUDE.md, or the docs they reference, decide what one PR of a unit holds. Without them:

- One PR carries its behavior's tests, docs, and version notes.
- These come apart, the prerequisite first: a behavior-preserving refactor from the change it enables; a flag, contract, schema, or generated code from its consumers; a data migration or dependency upgrade from the rest.
- Call-sites that must change together for one behavior to stay consistent stay together; say what splitting them would break.
- Each PR meets the merge rule of [plan-spec.md — Split PRs](../../rules/plan-spec.md#split-prs), with the PRs below it in place of parent plans.

## 3. Propose

Assign every hunk to exactly one slice, in dependency order; tests go with the behavior they prove. A rename, a binary file, or a mode change goes whole into one slice. Show the user, then wait:

| Unit | Slice | Branch | Base | Goal | Files/hunks | Tests | Why it stands alone; why not split further |
|---|---|---|---|---|---|---|---|

Add a column for each field the project's atomic-PR rules require of every PR, such as an atomic ID, acceptance criteria, or rollback. Branches follow the project's convention, else `split/<head>-s<k>`. Each unit's first slice targets the original base; each later slice targets the slice before it in its unit.

Also list:

- any **glue** a slice needs to build that the diff lacks, with the later slice that removes it;
- any **per-PR artifact** the project requires in every PR, such as a version bump, with how it is handled and the lines it leaves in the final tree (step 5);
- each stacked PR's merge of the last slice and retarget onto it;
- the author, when it is not the active `gh` user.

If the diff already fits one PR, say so and stop.

Approval authorizes the pushes, the draft PRs, the listed merges and retargets, and closing the original; any change to the slicing needs approval again.

## 4. Build

Create the worktree with `node $DEV_LIB/bin/dev-worktree.js create <issue>_<slug>-split <first unit's first slice branch> M`, taking `<issue>_<slug>` from the plan directory, else `0_pr<number>`. Link dependencies with `link-deps` under [worktree.md](../../rules/worktree.md). Branch each later slice from the slice before it in its unit, and each other unit's first slice from `M`, with `git switch -c`. Keep this run's patches and PR bodies in `<dir>`, the task's temporary directory ([CODING.md — Temporary files](../../rules/CODING.md#temporary-files)).

Build each slice path by path:

- When every hunk of `git diff HEAD H -- <path>` belongs to this slice, take it whole with `git checkout H -- <path>`, with `git rm` for a deletion or a rename's old path.
- Otherwise cut `git diff --binary HEAD H -- <path>` to this slice's hunks under `<dir>` and `git apply --index` it.

Add nothing beyond the approved glue and artifacts. Commit under the project's conventions, reusing the original messages where they fit. Never rebase or force-push, and never touch the original branch.

## 5. Verify

1. **Baseline.** Run the project's local checks, with the tests affected by the whole PR under [CODING.md — Tests](../../rules/CODING.md#tests), at `H` in `dev-worktree.js scratch <name> H`, then `scratch-remove` it. A check already failing there does not count against a slice.
2. **Slices.** At each slice tip, run the project's local checks, the slice's tests, and affected tests. Run a behavior slice's new tests at the slice below in `dev-worktree.js scratch <name> <slice below> <test patch>`, then `scratch-remove` it; report any that pass there, since it suggests misplaced hunks.
3. **Final tree.** `git diff H` against the final tree may show only the per-PR artifact lines approved in step 3; anything else blocks publication. That check proves the final tree, not each slice's contents, so read each slice's diff against its approved hunks.
   - The final tree is the last slice. With several units, the main agent creates `dev-worktree.js scratch <name> <one unit's last slice>`, then runs `git merge --no-edit <last slice>` there for each other unit. It runs `scratch-remove` after this check or on a stop.
   - When a merge conflicts only on per-PR artifact lines, the main agent writes the final-tree lines step 3 approved into each conflicted file, runs `git add` on those files, then `git commit --no-edit`. Any other conflict, including one between adjacent hunks of two units, stops the run for the user.

A new failure at a slice tip means a wrong cut: stop and propose a revised slicing.

To rebuild after approval:

1. Discard the uncommitted attempt in this run's worktree and `dev-worktree.js remove` it.
2. `git branch -D` this run's slice branches, none of them pushed yet.
3. Start step 4 again. Each rebuild counts against the attempt limit in [CORE.md — Work](../../rules/CORE.md#work).

## 6. Publish

Parents first: `git push -u origin <branch>` (never force), then `gh pr create --base <target> --head <branch> --title <title> --body-file <file> --draft`, ready only when the user asks. On a rerun, skip `gh pr create` for a slice whose PR is already open on its target. Titles and bodies follow the project's rules and [CODING.md — Pull requests](../../rules/CODING.md#pull-requests), adding `Split from #<original>`.

Once every slice PR is open, for each stacked PR:

1. Stop if its head is a protected branch ([CODING.md — Ownership](../../rules/CODING.md#ownership)), or a local branch of its head differs from `origin/<its head>`.
2. In a worktree from `dev-worktree.js create <name> <its head> origin/<its head>`, merge the last slice, stopping on a conflict, and push.
3. Remove the worktree under [worktree.md](../../rules/worktree.md), and run `gh pr edit <PR> --base <last slice branch>`.

Confirm `headRefOid` is still `H`, else stop, then run `gh pr close <original> --comment <each unit's chain in merge order>`, keeping its branch on origin.

## 7. Clean up and report

Remove the worktree under [worktree.md](../../rules/worktree.md) and the files this run put in `<dir>`, then delete each other local slice branch whose tip matches `origin`.

Report the PR URLs of each unit in merge order, the original's closure, and each slice's check results against the baseline, noting they ran on the base at `M`. Also report each PR's mergeable state, any glue and artifacts, and CI as unverified unless results are known ([CORE.md — Work](../../rules/CORE.md#work)).
