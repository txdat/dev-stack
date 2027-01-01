# Artifacts

What plans ([plan.md](plan.md)), runbooks and architecture documents ([documents.md](documents.md)), and QA checklists ([create-qa-checklist](../skills/create-qa-checklist/SKILL.md)) and their run reports ([run-qa-checklist](../skills/run-qa-checklist/SKILL.md)) share: naming, prose language, and pseudo code.

## Naming and language

A plan's stack directory, a direct-edit unit's directory, a runbook's or QA checklist's directory, and an architecture document's file stem are named `<issue>_<slug>`: `<issue>` is the issue number or `0`, and `<slug>` lowercase words joined by hyphens. A [run brief](run-brief.md)'s file stem is `<issue>_<slug>_brief`.

Write plan, run brief, document, QA checklist, QA run report, PR, and review prose in the linked issue's primary language, or English without one. Keep headings, field names, statuses, IDs, code, and paths as the artifact's owner writes them.

## Pseudo code

Pseudo code is control flow in non-executable notation. Exact data shapes, schemas, signatures, and commands are not pseudo code.

Pseudo code may illustrate only a `CT-n` whose delivery or failure semantics depend on ordering, atomicity, or concurrency, or a `DD-n` that chooses an algorithm.

Comment each operation whose reason is not obvious with the invariant or failure mode it guards. A missing comment never blocks.

The CT's or DD's prose must state every obligation its pseudo code shows; the pseudo code adds none. Pseudo code is planned implementation, which a TC's expected result never derives from ([plan-spec.md — Write the spec](plan-spec.md#write-the-spec)).

In a plan, put pseudo code in a fenced code block after its DD's fields. An architecture document follows [design-system.md — Format](../skills/design-system/SKILL.md#format). A plan that implements a `CT-n` names its document by path in the `Source:` of each AC that the `CT-n` sources, never copies its pseudo code.
