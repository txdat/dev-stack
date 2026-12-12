# Review scratches

A review-code repair's verification runs the local checks and the plan's TC and affected tests at the repaired tip. When any blocking `ran` finding carries a repro, it also runs each such finding's command in one `scratch <issue>_<slug>-pr<N>-r<round>-fix <tip SHA> <repro> ...`.

Whoever runs the verification creates that scratch and removes it with `scratch-remove` after the run; the main agent reruns that verification after a delegated repair. When a repro does not apply at the repaired tip, the agent running the verification retries without that repro and reports it to the reviewer.

Each scratch name in this file is the output of `node $DEV_LIB/bin/dev-worktree.js scratch-name <plan> <round> [<kind>]`, where `<kind>` is the suffix after `-r<round>-`, such as `fix` or `v2`. Never build a name by hand.

Outside a review-only request, each review-code round runs in a scratch the main agent creates from the plan's worktree with `node $DEV_LIB/bin/dev-worktree.js scratch <issue>_<slug>-pr<N>-r<round> <tip SHA> [<repro> ...]`, passing each open finding's saved repro. It gives the scratch's path to the reviewer, who runs every command there.

When the round's `scratch` reports a repro as not applying, the main agent retries without it and gives that finding to the reviewer to rebuild. On a tip that changes a dependency manifest, it runs `isolate-dep` and installs in each scratch it opens.

Each `ran` finding from the reviewer carries its repro from `scratch-diff <scratch> -- <its files>`, which the main agent saves in the task's temporary directory before ending the round with `scratch-remove`. A `ran` finding from the main agent's own tip check ([review-code.md — Finalize](../skills/review-code/SKILL.md#finalize)) carries no repro.

Before repairing, the main agent reruns the command of every blocking `ran` finding that carries a repro in one fresh `scratch <issue>_<slug>-pr<N>-r<round>-v <tip SHA> <repro> ...`, then removes it. The main agent removes each scratch below after its run:

- When `scratch` reports a repro as not applying, the main agent retries `-r<round>-v` without that repro. It reruns that finding alone in `scratch <issue>_<slug>-pr<N>-r<round>-v<k> <tip SHA> <repro>`, numbering `<k>` from 1. A repro that does not apply even alone counts as not reproducing.
- A finding that does not reproduce goes back to the reviewer once, in `scratch <issue>_<slug>-pr<N>-r<round>-f<k> <tip SHA>`, numbering `<k>` from 1. The main agent saves any rebuilt repro in the task's temporary directory before removing that scratch. The reviewer's answer is not a verdict and records no round.
  - The main agent then reruns the rebuilt repro in `scratch <issue>_<slug>-pr<N>-r<round>-v<k> <tip SHA> <repro>`, continuing the `<k>` numbering. If it still does not reproduce, the main agent relabels it `traced`, `located`, or `asserted` by the evidence left.
