# Design Principles

## Understand

Resolve what the requirement means before writing:

- Define every term, value, and derivation the outcome depends on. "Rank by percentage" must say what is ranked and what the numerator and denominator are.
- Existing code shows current behavior, not necessarily intended behavior.
- Treat a fix or mechanism the request proposes as a hypothesis unless the user states it as a constraint; design for the outcome it protects.
- An external claim is a claim about an external CLI, protocol, API, or SDK that rules out an option or justifies a workaround. Verify it before the design relies on it:
  - Evidence is a probe that exercises the claimed behavior, recorded with its command, version, and output, or the authoritative spec or source for that version.
  - Code, comments, and issues in the repository being changed are not evidence of an external system's limits. Neither is a method's absence from a handshake, schema, or capabilities list.
  - When neither kind of evidence is reachable, mark the claim `unverified` with the probe command that would settle it. Only the user may accept an `unverified` claim.
- Never write a plan around TBDs or assumptions, except an `unverified` claim the user accepted. If ambiguity appears later, stop, resolve it, and revise everything it affects.

## Question the request

When grill-me or autopilot takes a request, the main agent checks, before any design or edit, whether a reason against doing it as asked holds. A reason holds only with evidence, such as a `file:line`, a doc, a commit, an issue, or a PR:

- **Already met:** existing code or config already delivers the outcome.
- **Symptom only:** the requested change leaves the problem's cause in place.
- **Disproportionate:** the change spans more than one module under [scope.md — Route](scope.md#route), or changes a contract, data model, dependency, or rollout behavior, while the outcome reaches only one caller, input, or user.
- **Reverses a decision:** a doc, DD, or commit chose the opposite on purpose.
- **Duplicate:** an open issue or open PR already covers the outcome.

When a reason holds, the main agent asks the user one question that cites each reason with its evidence. Its three options are the change as asked; a narrower change or the fix of the cause; and no change. Recommend one. When no reason holds, ask no such question.

Only the user answers this question; if the user defers it, stop until the user chooses an option. A narrower change or a fix of the cause that the user chooses becomes the requirement, labeled as the user's.

## Keep it simple

Reuse code that implements the same concept, per [CODING.md — Changes and evidence](CODING.md#changes-and-evidence), and handle cases the contract treats alike through one path.

For each decision that adds abstraction, a scan or unbounded read, state, a dependency, or coordination, its DD names the failure that would occur without it and why a narrower variant would not do; drop the decision otherwise. Of options that meet the same requirement, the narrowest adds the fewest of these, then changes the fewest files. Count every place that must separately enforce a new rule as a cost. Name the code the change deletes.
