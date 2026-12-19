# Decisions

The planner, or autopilot's main agent without subagents, applies this section to the questions its design-feature and revise steps raise; the main agent applies it to every other.

On a question from triage, a subagent, or a review, or a stop under [plan-changes.md](../../rules/plan-changes.md):

- For a bug fix, take fix-bug's first fix option that includes every fix the user states as a constraint. When none does, stop under "no option meets the whole requirement".
- For any other question, take the narrowest option that meets the whole requirement under [design-principles.md — Keep it simple](../../rules/design-principles.md#keep-it-simple), and the recommended one among equally narrow options.
- A fix the requirement proposes follows [design-principles.md — Understand](../../rules/design-principles.md#understand).

Never drop or narrow what the requirement asks for. Report each wider option as a follow-up, and record the choice as autopilot's: in a DD as `Choice: <option>, by autopilot` while the plan is unapproved ([plan-changes.md](../../rules/plan-changes.md)), otherwise in the report.

This covers behavior, scope, contracts, the data model, dependencies, cost, and the PR split, including splitting, merging, inserting, or dropping plans under [plan-stacks.md — Reshape](../../rules/plan-stacks.md#reshape). An approved plan follows the [plan-changes.md](../../rules/plan-changes.md) table; after its `auto-reopen`, revise the plan under [Resume](resume.md)'s revise rules and rerun [plan-backed.md](plan-backed.md)'s run-stack.

Stop for the user when (other run stops follow [Finish](SKILL.md#3-finish)):

- a needs-changes verdict lands at or past a review's round limit, or fixes reach their limit, such as `3/3` or `Failed fixes: 3/3`;
- no option meets the whole requirement;
- a reason holds under [design-principles.md — Question the request](../../rules/design-principles.md#question-the-request), which only the user settles; the stop asks the user as that section states;
- the change needs a design-system document, whose approval is the user's;
- a bug does not reproduce, its mechanism stays unsupported, no fix option removes the root cause, or ongoing impact puts containment first; the stop asks the user for each evidence or access need fix-bug returned;
- the requested change itself would write to a shared environment outside Git; a live operation that only remediates after the fix is a follow-up;
- an input no source has is missing ([Handoffs](SKILL.md#handoffs));
- the fetch of Base before a unit's delivery fails, so no draft PR can target Base;
- a `config` direct edit needs a file that is neither config nor docs;
- review-change finds that a direct edit holds more than one unit of work, which no review-fixes chunk can split;
- an approved plan's AC, TC, PC, or step cannot be met or followed as written, or it needs a contract from below, and the user approved it or `auto-reopen` refuses it.
