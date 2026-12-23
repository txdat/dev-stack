# Review rounds

A verdict holds while the spec and the specs below it are unchanged: the spec hash ignores only the header's Status, Spec, and Tip lines, and [dev-stack.js](../bin/dev-stack.js) compares it with `Spec:`. The execute-feature, review-code, and create-pr gates require a current ready `Spec:`; create-pr requires one for every plan in the stack.

The main agent records each review-feature verdict with `dev-stack.js review <plan> ready|needs-changes` and each review-code verdict with `code-review <plan> pass <reviewed SHA>` or `code-review <plan> needs-changes`; each prints the round as `<k>/<limit>`. The limit starts at 3. A needs-changes verdict at or past the limit is a held stop; the table in [plan-stops.md](plan-stops.md) owns how `resume`, `reopen`, and `auto-reopen` change the counts.

A review-code pass ends its review phase, and the next one counts from 1 with limit 3. A ready verdict does not reset the count, so a plan ready at its limit, such as `3/3`, whose spec then changes is re-reviewed at `4/3`, where a needs-changes verdict stops it.

A needs-changes verdict counts as a round, never as a failed fix. A failed fix is a fix-and-verify attempt whose own verification fails, such as a review-code repair that fails before re-review.

The main agent logs each failed fix-and-verify attempt on a plan approved or later, its own or one a subagent returns, with `node $DEV_LIB/bin/dev-stack.js fix-failed <plan> "<failure>"`. It prints `Failed fixes: <n>/<limit>`:

- The logged count spans every failure on the plan. A stop reason's own `Failed fixes` text never counts.
- At the limit the plan is under a held stop until the user's `resume`.
- A review-code pass restarts the count with limit 3; the table in [plan-stops.md](plan-stops.md) owns what `reopen` and `auto-reopen` do to it.

[plan-review-scratch.md](plan-review-scratch.md) owns each review-code round's scratches and a repair's verification.
