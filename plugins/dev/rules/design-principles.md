# Design Principles

## Understand

Resolve what the requirement means before writing:

- Define every term, value, and derivation the outcome depends on. "Rank by percentage" must say what is ranked and what the numerator and denominator are.
- Existing code shows current behavior, not necessarily intended behavior.
- Treat a fix or mechanism the request proposes as a hypothesis unless the user states it as a constraint; design for the outcome it protects.
- Never write a plan around TBDs or assumptions. If ambiguity appears later, stop, resolve it, and revise everything it affects.

## Keep it simple

Reuse code that implements the same concept, per [CODING.md — Changes and evidence](CODING.md#changes-and-evidence), and handle cases the contract treats alike through one path.

For each decision that adds abstraction, a scan or unbounded read, state, a dependency, or coordination, its DD names the failure that would occur without it and why a narrower variant would not do; drop the decision otherwise. Of options that meet the same requirement, the narrowest adds the fewest of these, then changes the fewest files. Count every place that must separately enforce a new rule as a cost. Name the code the change deletes.
