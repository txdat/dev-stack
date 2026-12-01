---
name: split-pr-atomic
description: "On explicit request only, split one open PR into stacks of atomic PRs that together carry exactly its diff, then close the original with a link to them."
model: opus
effort: medium
---

# /split-pr-atomic — Split a PR into Atomic PRs

Split one open PR into stacks of smaller PRs that together carry exactly its diff, then close the original with a link to them. Run only on the user's explicit request; no phase starts or suggests it. Write PR bodies and comments under [artifact.md — Naming and language](../../rules/artifact.md#naming-and-language).

Pass a PR number or URL, or a `published` plan path, whose PR is `gh pr list --head <Branch> --state open`. A published plan is frozen ([plan.md — Sequence](../../rules/plan.md#sequence)): read it, never edit it or run `dev-stack.js` or `dev-publish.js` on it. Slices are PRs, not plans.

## 1. Resolve

Run `gh pr view <PR> --json number,url,state,title,body,author,isCrossRepository,baseRefName,headRefName,headRefOid`, then `git fetch origin`. Stop on a merged, closed, or cross-repository PR, or when `origin/<head>` is not `headRefOid`. `H` is that SHA, `M` is `git merge-base origin/<base> H`, and the diff is `git diff M H`.

When `gh pr list --base <head> --state open` lists PRs stacked on it, they keep their diffs only if the last slice is merged into each of their branches: include that in the proposal or stop.

## 2. Rules

The project's atomic-PR rules, from its AGENTS.md, CLAUDE.md, or the docs they reference, decide what one PR holds, never two units of work under [plan.md — Scope](../../rules/plan.md#scope). Without them:

- One PR delivers one independent behavior with its tests, docs, and version notes.
- These come apart, the prerequisite first: a behavior-preserving refactor from the change it enables; a flag, contract, schema, or generated code from its consumers; a data migration or dependency upgrade from the rest.
- Call-sites that must change together for one behavior to stay consistent stay together; say what splitting them would break.
- Each PR meets the merge rule of [design-feature.md — Split PRs](../design-feature/SKILL.md#5-split-prs), with the PRs below it in place of parent plans.

## 3. Propose

Assign every hunk, or each part of a cut hunk, to exactly one slice, in dependency order; tests go with the behavior they prove. A rename, a binary file, or a mode change is one piece in one slice. Show the user, then wait:

| Slice | Unit of work | Branch | Base | Goal | Files/hunks | Tests | Why it stands alone; why not split further |
|---|---|---|---|---|---|---|---|

Add a column for each field the project's atomic-PR rules require of every PR, such as an atomic ID, acceptance criteria, or rollback. Branches follow the project's convention, else `<head>-s<k>`, with `k` counting across stacks. The slices of each unit of work under [plan.md — Scope](../../rules/plan.md#scope) form their own stack: its first slice targets the original base, and each later slice targets the one before it.

Also list:

- any **glue** a slice needs to build that the diff lacks, with the later slice of the same stack that removes it;
- any **per-PR artifact** the project requires in every PR, such as a version bump, with how it is handled, how each stack's copies combine in step 5's final-tree merge, and the lines it leaves in that tree;
- each stacked PR's merge of the last slice and retarget onto it;
- the author, when it is not the active `gh` user;
- each stack's issue: the issue that describes its unit of work, else none, or one create-issue makes on approval;
- each hunk two units of work share, with a recommendation the user's approval decides. Assign it to one stack, or, when an unchanged line separates the lines of each unit of work, cut it so each unit of work's lines go to its own stack.

When PRs are stacked on the original and the slices form more than one stack, stop.

If the diff is already one atomic PR, say so and stop.

Approval authorizes the pushes, the draft PRs, the listed merges, retargets, and issues, and closing the original; any change to the slicing needs approval again.

## 4. Build

Create the worktree with `node $DEV_LIB/bin/dev-worktree.js create <issue>_<slug>-split <first slice branch> M`, taking `<issue>_<slug>` from the plan directory, else `0_pr<number>`. Link dependencies with `link-deps` under [plan.md — Worktree](../../rules/plan.md#worktree). Branch each later slice from the one before it in its stack with `git switch -c`, and each further stack's first slice from `M`.

Build each slice from its pieces, each a path's changes or one rename, binary file, or mode change:

- When all of a piece's remaining changes belong to this slice, take it whole with `git checkout H -- <path>`, with `git rm` for a deletion or a rename's old path.
- Otherwise cut `git diff --binary HEAD H -- <path>` to this slice's hunks under `/tmp` and `git apply --index` it.

Add nothing beyond the approved glue and artifacts. Commit under the project's conventions, reusing the original messages where they fit. Never rebase or force-push, and never touch the original branch.

## 5. Verify

1. **Baseline.** Run the project's local checks, with the tests affected by the whole PR under [CODING.md — Tests](../../rules/CODING.md#tests), at `H` in `dev-worktree.js scratch <name> H`, then `scratch-remove` it. A check already failing there does not count against a slice.
2. **Slices.** At each slice tip, run the project's local checks, the slice's tests, and affected tests. Run a behavior slice's new tests at the slice below, or at `M` for a stack's first slice, in `dev-worktree.js scratch <name> <that ref> <test patch>`, then `scratch-remove` it; report any that pass there, since it suggests misplaced hunks.
3. **Final tree.** `git diff H <final tree>` may show only the per-PR artifact lines approved in step 3; anything else blocks publication. That check proves the final tree, not each slice's contents, so read each slice's diff against its approved hunks.
   - With one stack, the final tree is its last slice.
   - With several, merge every stack's last slice in one `dev-worktree.js scratch <name> <first stack's last slice>`; its `HEAD` is the final tree. Remove it with `scratch-remove` after the check. A conflict confined to the per-PR artifact lines approved in step 3 is resolved as approved; any other conflict means a wrong cut, as below.

A new failure at a slice tip means a wrong cut: stop and propose a revised slicing.

To rebuild after approval:

1. Discard the uncommitted attempt in this run's worktree and `dev-worktree.js remove` it.
2. `git branch -D` this run's slice branches, none of them pushed yet.
3. Start step 4 again. Each rebuild counts against the attempt limit in [CORE.md — Work](../../rules/CORE.md#work).

## 6. Publish

Parents first: `git push -u origin <branch>` (never force), then `gh pr create --base <target> --head <branch> --title <title> --body-file <file> --draft`, ready only when the user asks. On a rerun, skip `gh pr create` for a slice whose PR is already open on its target. Titles and bodies follow the project's rules and the PR body rules in [create-pr.md](../create-pr/SKILL.md), adding `Split from #<original>`.

Once every slice PR is open, for each stacked PR:

1. Stop if a local branch of its head differs from `origin/<its head>`.
2. In a worktree from `dev-worktree.js create <name> <its head> origin/<its head>`, merge the last slice, stopping on a conflict, and push.
3. Remove the worktree under [plan.md — Worktree](../../rules/plan.md#worktree), and run `gh pr edit <PR> --base <last slice branch>`.

Confirm `headRefOid` is still `H`, else stop, then run `gh pr close <original> --comment <each stack in merge order>`, keeping its branch on origin.

## 7. Clean up and report

Remove the worktree under [plan.md — Worktree](../../rules/plan.md#worktree), then delete each other local slice branch whose tip matches `origin`.

Report each stack's PR URLs in merge order, the original's closure, and each slice's check results against the baseline, noting they ran on the base at `M`. Also report each PR's mergeable state, any glue and artifacts, and CI as unverified unless results are known ([CORE.md — Work](../../rules/CORE.md#work)).
