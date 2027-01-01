# Schema

Write these lines unfenced in the plan:

```text
# <title>
Status: planning
Spec: -
Tip: -
Type: feature|fix|refactor|config
Base: <branch>
Branch: <branch>
Issue: #N|none
Stacks On: pr<K>
## Goal
## Scope
<in / out>
## Design Decisions
DD-1 — <decision>
  Options: <considered> | Choice: <chosen, by whom> | Why: <rationale, derivation>
## Acceptance Criteria
AC-1 — <observable outcome>
  Source: <goal, contract, or requirement>
  Success: <observable result>
  Failure: <violating result>
## Test Cases
TC-1 — <scenario>
  Proves: AC-1
  Fixture: <concrete inputs and starting state>
  Action: <operation or event sequence>
  Expected: <exact result and final state, including what must not change>
## Implementation Steps
ST-1 — <change, files/symbols> — satisfies TC-1
  PC-1 — <fact about current code the step relies on> — Check: <command that fails when the fact is false>
```

The header is the `<Key>: <value>` lines between the title and the first `##` heading, outside code fences, one field per line, each key once. The review-feature gate blocks a repeated key, and other gates read only a key's first line.

`Spec:` binds the last verdict to the spec it judged, set by `node $DEV_LIB/bin/dev-stack.js review`; `Tip:` is the Branch tip review-code passed. Both start as `-` and change in place. `Branch:` is the plan's PR branch, never a protected branch; [GIT.md — Branches](GIT.md#branches) chooses Base and lists the protected branches. `Stacks On:` names the parent plan in this directory, numbered below this one; the root omits it. The PR targets the parent's Branch, or Base for the root.

Optional sections: `## Context`, `## Affected Existing Tests` (how to find them and the expected effect). Omit Design Decisions when there are none. A DD may carry a fenced pseudo code block after its fields ([artifact.md — Pseudo code](artifact.md#pseudo-code)).

IDs are `AC`, `TC`, `ST`, `PC`, and `DD`, numbered from 1, never renumbered or reused. Declare each at the start of a line in its own section, outside code fences. List IDs one by one, never as ranges. Cite only this plan's IDs; refer to other artifacts by path. The one exception is an `O-n` after its [run brief](run-brief.md#use)'s path. Each TC proves exactly one AC, and every AC, TC, and ST is linked.

The gate checks this shape at review-feature and review-code. At review-feature it also requires each AC's `Source:`, `Success:`, and `Failure:`, each TC's `Fixture:`, `Action:`, and `Expected:`, and each DD's `Options:`, `Choice:`, and `Why:`. Each of these fields must carry a value, on the lines after the declaration and before the next ID declaration, `##` heading, or unindented line that is not a field.
