---
name: design-system
description: "Design cross-cutting architecture changes such as new communication patterns, service boundaries, or integrations."
model: opus
effort: medium
---

# /design-system — Architecture Design

Use for changed service boundaries, communication patterns, or cross-system integrations; ordinary features use [design-feature.md](../design-feature/SKILL.md). Assess impact under [CODING.md — Impact](../../rules/CODING.md#impact) and keep the design to [design-principles.md](../../rules/design-principles.md).

When the task carries a grill-me brief, take it under [grill-me — Using the brief](../grill-me/SKILL.md#4-using-the-brief). Its Constraints and non-goals go into `Goal and Constraints`, its Outcomes into `SC-n`, and its Definitions into the `SC-n` and `CT-n` that depend on them.

When the brief holds an architecture decision the user chose, it becomes the recommended `OP-n`, with the options grill-me compared, among them a simpler starting system, as the other `OP-n`. Each other decision or Technical choices entry the user chose goes into `Goal and Constraints` or the `CT-n` it shapes. Ask the deferred questions grill-me — Using the brief requires before writing the document.

Write `docs/architecture/<issue>_<slug>.html` with the header [documents.md](../../rules/documents.md) gives, in the language [artifact.md — Naming and language](../../rules/artifact.md#naming-and-language) prescribes, with these sections:

- **`Goal and Constraints`:** current pain, affected boundaries, and each measurable success criterion as `SC-n`, with its baseline or the `PH-n` that establishes it.
- **`Options`:** each viable choice as `OP-n`, compared against the same constraints, including a simpler starting system. Cite the recommended one and justify its complexity by current needs. Diagram the current system's components as a `flowchart` before `OP-1`, and the recommended option's under it.
- **`Contracts`:** each changed contract as `CT-n`: owner, data and call flow, compatibility, delivery and failure semantics. Account for actual consumers. Give each contract with calls or messages a `sequenceDiagram`, including its failure paths. A `CT-n` may carry pseudo code under [artifact.md — Pseudo code](../../rules/artifact.md#pseudo-code).
- **`Migration`** (when needed): ordered `PH-n — <outcome>` phases, each with its change, verification gate, rollback and its limits. For each phase that moves data or traffic between systems, cover synchronization, cutover, and reconciliation; mark irreversible steps.
- **`Decomposition`:** `DC-n — <future plan> — CT-n — <obligation> — stacks on DC-k|root` entries assigning every changed contract to a future application plan, with the observable obligation and how its TCs will verify it. Where a contract crosses plans, list the producer plan first; the consumer stacks on it. `DC-n` entries of different units of work under [scope.md](../../rules/scope.md) never stack on each other. Diagram exactly those `stacks on` edges as a `flowchart` of `DC-n` nodes, producer `-->` consumer.

## Format

Write the document as a diagram page under [diagrams.md](../../rules/diagrams.md), from [template.html](template.html):

- Copy the template to the document's path, and keep its styles and layout.
- Set `<html lang>` to the document's language and replace each `{placeholder}`, repeating an element for each further item.
- Remove the `Migration` section, with its `nav` link, when the design needs none.
- Remove the `<figure>` of a contract without calls or messages.
- Write `<` as `&lt;` and `&` as `&amp;` in text and code outside a diagram.
- Each section is an `<h2>` named as above.
- Open each pseudo code block with exactly `<pre class="pseudo">`, after its `CT-n`'s `<h3>` and before the next `<h3>` or `<h2>`.
- `OP-n`, `CT-n`, and `PH-n` start their own `<h3>`; `SC-n` and `DC-n` start their own `<li>`. Each element carries its ID as `id`; cite another artifact's as `<a href="<path>#ID">`.
- Before handoff, run the [render check](../../rules/diagrams.md#render-check) using the document's `<slug>`.

Finish when the recommendation meets the constraints, every contract has an owner, and migration and decomposition can deliver the measured outcome. Hand off to [review-system.md](../review-system/SKILL.md).

On `NEEDS CHANGES`, revise under [documents.md — Revise](../../rules/documents.md#revise).

[documents.md](../../rules/documents.md) owns approval, freezing, and post-approval changes.
