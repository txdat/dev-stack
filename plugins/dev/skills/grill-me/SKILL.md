---
name: grill-me
description: "Interview the user to settle requirements, edge cases, and design tradeoffs before design-feature, design-system, design-infra, fix-bug, or a direct edit."
model: opus
effort: medium
---

# /grill-me — Interview Before Design

Settle an underspecified idea or design before planning or editing. Change no files or Git state.

## 1. Explore first

Before the first question, gather the relevant code, contracts, tests, and docs yourself under [explore](../explore/SKILL.md).

- Never ask what the codebase answers; cite what the code already does when framing a choice.
- A fix or mechanism the request proposes is a hypothesis under [design-principles.md — Understand](../../rules/design-principles.md#understand); ask for the outcome it protects.

## 2. Interview

Ask about each of these that is still open:

- the question [design-principles.md — Question the request](../../rules/design-principles.md#question-the-request) requires when a reason holds;
- each definition [design-principles.md — Understand](../../rules/design-principles.md#understand) requires;
- each decision [plan-spec.md — Decisions](../../rules/plan-spec.md#decisions) gives the user;
- each technical choice with two or more viable options that shapes the architecture, the database (its schema, indexes, queries, transactions, or consistency), a contract, a dependency, concurrency behavior, or code outside one module.

Decide every other choice yourself and record it in the brief. Ask each question this way:

- Ask one question per turn, or up to four when none depends on another's answer. Ask upstream decisions before the ones that depend on them.
- Ask the Question the request question first, or as soon as a later answer makes a reason hold. When the user chooses no change, ask nothing more and write the brief with Next step No change.
- Give each question two to four concrete options; for a question other than a definition, include the narrowest option under [design-principles.md — Keep it simple](../../rules/design-principles.md#keep-it-simple). Put your recommendation first, marked `(Recommended)`, with its reason.
- Compare the options in a table, one row per option and one column per criterion, such as behavior, complexity, risk, compatibility, and cost.
- Ask with the multiple-choice question tool where the harness has one, else in plain text. With that tool, send the table as text first and state each option's main tradeoff in the option's text, since the dialog can hide the table.
- Probe scope, observable behavior, compatibility, and what counts as done. For each new boundary, stored state, or asynchronous result, probe each applicable item [plan-spec.md — Write the spec](../../rules/plan-spec.md#write-the-spec) lists.
- When an answer reaches code you have not explored, explore it before the next question.
- When an answer conflicts with an earlier answer, or rests on a premise about the code that exploration shows false, state the conflict and re-ask that question and each question that depends on it.
- When the user defers a question other than the Question the request question, record your recommendation, marked deferred, and move on.

## 3. Brief

Write the brief only when no question remains: every outcome that rests on no deferred question is observable, and the user has answered or deferred each question. A choice of no change under [Interview](#2-interview) leaves no question open.

When the user stops the interview with questions open, list them and ask the user to answer each, or defer each other than the Question the request question; write no brief until none remains. When the user declines both, report the open questions and end without a brief.

The brief is the next step's input under [Using the brief](#4-using-the-brief):

- **Goal:** <intended outcome>
- **Scope:** in <…>; out <…>
- **Definitions:** each term, value, and derivation the user defined
- **Outcomes:** one observable outcome per line, each with what counts as done
- **Decisions:** each question you asked other than a definition the user gave, its options, the chosen option, and whether the user chose it or deferred it.
- **Technical choices:** each choice you decided, its options, and your reason, or the `file:line` pattern or constraint that settles it. When the user changes one on reading the brief, re-ask each question that depends on it and re-decide each entry in Technical choices that depends on it, then resend the brief with the new option marked `(chosen by the user)`.
- **Constraints and non-goals:** what the user locked in or ruled out
- **Codebase facts:** the decisive `file:line` references from exploration
- **Next step:** the step recommended below, and why; a step that takes this brief takes it under [Using the brief](#4-using-the-brief)

Recommend the next step without starting it:

- [design-system](../design-system/SKILL.md) when system boundaries change.
- [design-infra](../design-infra/SKILL.md) for an infrastructure runbook.
- [fix-bug](../fix-bug/SKILL.md) when the settled problem is a defect in existing behavior.
- [design-feature](../design-feature/SKILL.md) for a feature, refactor, or fix whose cause is known; it routes each unit of the work.
- A direct edit when the settled change is only docs, declarative config, or this dev flow under [scope.md](../../rules/scope.md).
- No change when the interview shows the request needs none; state why.

When the recommended step is fix-bug, design-feature, or a direct edit, also offer [autopilot](../autopilot/SKILL.md#grill-me-brief) in this session.

## 4. Using the brief

A next step that takes a brief follows this section and links here for it:

- Take the Definitions, Outcomes, Constraints and non-goals, each decision the user chose, and each entry in Technical choices marked `(chosen by the user)` as the user's answers. Never ask about them again, except under the false-premise item below; build on them as given.
- Before relying on a deferred question, ask the user about it, whether or not [plan-spec.md — Decisions](../../rules/plan-spec.md#decisions) gives it to the user. When the task says you decide for the user, decide it under [autopilot — Decisions](../autopilot/decisions.md) instead.
- Revise another entry in Technical choices only with its reason recorded in the DD, the `edit.md`, the design document, or the report.
- When code or runtime evidence shows that an answer rests on a false premise, take that question back to the user with the evidence. When the task says you decide for the user, decide it under autopilot — Decisions instead. Never act against an answer without either step.
