---
name: grill-me
description: "Interview the user one question at a time to settle requirements, edge cases, and design tradeoffs before design-feature, design-system, design-infra, fix-bug, or a direct edit. Read-only: explores the codebase instead of asking what the code can answer, and ends with a decision brief ready for the next step."
model: opus
effort: medium
---

# /grill-me — Interview Before Design

Settle an underspecified idea or design before planning or editing. Change no files or Git state.

## 1. Explore first

Before the first question, gather the relevant code, contracts, tests, and docs under [explore](../explore/SKILL.md).

- Never ask what the codebase answers; cite what the code already does when framing a choice.
- A fix or mechanism the request proposes is a hypothesis under [design-feature — Understand](../design-feature/SKILL.md#1-understand); ask for the outcome it protects.

## 2. Interview

Walk each unresolved branch of the design:

- Ask one question per turn, upstream decisions before the ones that depend on them.
- Offer concrete options, each with its tradeoff, your recommendation first and marked `(Recommended)`. Use the multiple-choice question tool where the harness has one, else plain text.
- Let each answer shape the next question. Probe scope, observable behavior, compatibility, and what counts as done, plus each item [design-feature — Write the spec](../design-feature/SKILL.md#3-write-the-spec) requires for the change.
- When the user skips a question or defers it, record your recommendation, marked deferred, and move on.

## 3. Brief

When no question remains or the user stops the interview, send a decision brief the next step can take as input:

- **Goal:** <intended outcome>
- **Scope:** in <…>; out <…>
- **Decisions:** each decision, the chosen option, and whether the user chose it or deferred it; the next step asks the user about each deferred decision before acting on it
- **Constraints and non-goals:** what the user locked in or ruled out
- **Codebase facts:** the decisive `file:line` references from exploration

Recommend the next step without starting it:

- [design-system](../design-system/SKILL.md) when system boundaries change.
- [design-infra](../design-infra/SKILL.md) for an infrastructure runbook.
- [fix-bug](../fix-bug/SKILL.md) when the settled problem is a defect in existing behavior.
- [design-feature](../design-feature/SKILL.md) for a feature, refactor, or fix whose cause is known.
- A direct edit when [plan.md — Scope](../../rules/plan.md#scope) puts the settled change on the direct-edit path.
