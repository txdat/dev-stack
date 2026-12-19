# Stops

A plan stops when:

- a needs-changes verdict lands at or past its round limit ([plan-review-rounds.md](plan-review-rounds.md)), which `dev-stack.js review` and `code-review` record themselves;
- its fixes reach their limit under [plan-review-rounds.md](plan-review-rounds.md);
- [plan-changes.md](plan-changes.md) stops its work, though a change in the third column of that file's table records no stop on an approved plan;
- a revise on it returns a question for the user, even when it also changed the plan;
- a phase or merge forward started on it returns without changing its next action.

A revise that returns a reshape is not a stop.

Record any stop other than a round limit or a failed-fix limit at once with `dev-stack.js stop <plan> "<reason>"`; the record goes to the stack's `log`, not the plan. Log each failed fix with `fix-failed` under [plan-review-rounds.md](plan-review-rounds.md).

`next` then shows the plan `stopped`, and its gates block every gated phase on it; the rest of the stack continues.

A held stop is a round limit, or failed fixes at their limit as `fix-failed` logged them, such as `3/3`; every other stop is ordinary.

The table below owns how each event in it changes a plan's stops, Status, `Tip:`, and round and failed-fix counts; [plan-review-rounds.md](plan-review-rounds.md) owns how verdicts count rounds. Only the user runs `resume` and `reopen`; autopilot runs `auto-reopen`.

| Event | Status and `Tip:` | Ordinary stop | Held stop | Round and failed-fix counts |
|---|---|---|---|---|
| The plan's Status changes, other than by a review verdict; its spec or a spec below it changes; or its Branch's tip changes | as the change sets them | ends; reverting the change restores it | holds | unchanged |
| A later stop | unchanged | replaced by the later stop | holds | unchanged |
| `dev-stack.js resume <plan>` | unchanged | ends | ends; at a `Failed fixes` limit, it grants three more attempts under [plan-review-rounds.md](plan-review-rounds.md) | for each of the `review-feature`, `review-code`, and `Failed fixes` counts at or past its limit, its limit becomes that count plus 3; counts below their limit keep it |
| `dev-stack.js reopen <plan>`, for each plan it returns | `planning`, `Tip: -`; it returns the plan and every plan above it that is approved or later | ends | ends | the review-feature and review-code round counts and the failed-fix count restart, each with limit 3 |
| `dev-stack.js auto-reopen <plan>`, for each plan it returns | as for `reopen` | ends, through the Status change | refuses | the review-feature and review-code round counts and the failed-fix count restart, each with limit 3 |

`auto-reopen` refuses unless the approval of every plan it returns is `auto-approved`, and refuses when any of them was auto-reopened before or is under a held stop. When it refuses, autopilot records a stop on the plan it ran on for the user.
