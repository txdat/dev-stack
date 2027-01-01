# Decisions

The planner, or autopilot's main agent without subagents, applies this section to the questions its design-feature and revise steps raise; the main agent applies it to every other.

On a question from triage, a subagent, or a review, or a stop under [plan-changes.md](../../rules/plan-changes.md):

- For a bug fix, take fix-bug's first fix option that includes every fix the user states as a constraint. When none does, stop under "no option meets the whole requirement".
- For any other question, take the narrowest option that meets the whole requirement under [design-principles.md — Keep it simple](../../rules/design-principles.md#keep-it-simple), and the recommended one among equally narrow options.
- A fix the requirement proposes follows [design-principles.md — Understand](../../rules/design-principles.md#understand).

Never drop or narrow what the requirement asks for. Report each wider option as a follow-up, and record the choice as autopilot's: as `Choice: <option>, by autopilot` in a DD while the plan is unapproved ([plan-changes.md](../../rules/plan-changes.md)) or in an `edit.md`'s Decisions, otherwise in the report.

This covers behavior, scope, contracts, the data model, dependencies, cost, and the PR split, including splitting, merging, inserting, or dropping plans under [plan-stacks.md — Reshape](../../rules/plan-stacks.md#reshape). An approved plan follows the [plan-changes.md](../../rules/plan-changes.md) table; after its `auto-reopen`, revise the plan under [Resume](resume.md)'s revise rules and rerun [run-stack](../run-stack/SKILL.md).

Stop for the user when (other stops follow [Finish](SKILL.md#4-finish)):

- a needs-changes verdict lands at or past a review's round limit, or fixes reach their limit, such as `3/3` or `Failed fixes: 3/3`;
- no option meets the whole requirement;
- [design-feature — Split](../design-feature/SKILL.md#split) finds an ambiguous outcome; ask about every such outcome at once;
- [run-brief.md](../../rules/run-brief.md) asks the user or stops for the user;
- a measurement at Base raises the question in [design-feature.md — Understand](../design-feature/SKILL.md#1-understand);
- [project-rules.md](../../rules/project-rules.md) gives the user a conflict, between two project rules or between the requirement and a rule;
- a decision rests on an `unverified` claim the user has not accepted, under [design-principles.md — Understand](../../rules/design-principles.md#understand);
- a reason holds under [design-principles.md — Question the request](../../rules/design-principles.md#question-the-request), which only the user settles; the stop asks the user as that section states;
- a [wrong split](SKILL.md#write-the-units) is found for a unit a second time, or once its delivery has started;
- [scope.md — Route](../../rules/scope.md#route) stops the unit for the user; a live operation that only remediates after the fix is a follow-up;
- a bug does not reproduce, its mechanism stays unsupported, no fix option removes the root cause, or ongoing impact puts containment first; the stop asks the user for each evidence or access need fix-bug returned;
- after compaction, [handoff — After compaction](../handoff/SKILL.md#after-compaction) asks whether a subagent is still on a job;
- an input no source has is missing ([delegation.md — Handoff](../../rules/delegation.md#handoff));
- the fetch of Base before a unit's delivery fails, so no draft PR can target Base;
- [direct-edit.md](../run-stack/direct-edit.md) stops the unit, such as when review-change finds a second unit of work in it;
- an approved plan's AC, TC, PC, or step cannot be met or followed as written, or it needs a contract from below, and the user approved it or `auto-reopen` refuses it.
