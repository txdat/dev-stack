# Review eval

The gates prove a plan's shape and a change's commit order. Whether [review-feature](../skills/review-feature/SKILL.md) and [review-code](../skills/review-code/SKILL.md) catch a wrong plan or a wrong change depends on how well a model follows their prose, and nothing measured that. This directory holds the fixtures and the runner that measures it, so a prose change shows its effect on the caught count.

## Fixtures

`fixtures/<id>/` holds one seeded defect:

- `fixture.md` — the artifact the reviewer reads: a planning-stage plan, or an implemented plan with its Branch diff. It holds one defect and no other.
- `expected.md` — the report a correct review returns: one blocking finding that states every facet, then the verdict. `check` grades it, so a fixture whose facets no answer can state fails before a model is involved.
- `key.json` — what a correct review reports, and who reviews:
  - `title`, `defect` — for the maintainer; the model never sees them.
  - `skill` — `review-feature` or `review-code`.
  - `request` — the user's request, as an invocation would state it.
  - `facets` — one regex per concept a correct finding states. A finding is caught only when one blocking finding matches every facet.
  - `mustNot` — regexes for a wrong blocking claim the fixture invites, such as an item the plan puts out of scope. A blocking finding that matches one reports a defect the fixture does not seed, so it never counts as caught.

The ids name the phase and the defect class, such as `plan-missing-obligation` or `code-weak-assertion`. A fixture whose facets a correct review cannot state is a broken fixture: fix it before trusting a missed result.

## Prompt

`renderPrompt` gives the reviewer what [artifact.md — Review](../rules/artifact.md#review) gives it: the review skill's text, the files that skill links directly (`rules/` and other `SKILL.md` files), the artifact, and the report format. It inlines them, so a harness without file reads runs the same prompt. The format is one line per blocking finding under `## Blocking`, and `VERDICT: NEEDS CHANGES` or `VERDICT: PASS` last.

## Commands

Run the set before and after a prose change, per model, and compare the counts:

```
node $DEV_LIB/bin/review-eval.js run --out /tmp/eval/before --label before --reviewer <command>
node $DEV_LIB/bin/review-eval.js run --out /tmp/eval/after --label after --reviewer <command>
node $DEV_LIB/bin/review-eval.js report /tmp/eval/before /tmp/eval/after
```

`--reviewer` takes the rest of the command line. The runner passes each prompt on stdin, sets `REVIEW_EVAL_FIXTURE` and `REVIEW_EVAL_OUT`, writes the response to `<out>/<id>.md`, and grades it. Without `--reviewer`, `run` grades the responses already in `--out`, so a recorded run is re-gradable after a key changes. `--only <id>` selects fixtures, and `--model <name>` records the model beside the label in `meta.json`.

`check` grades every `expected.md` and exits 1 when one is missed, so a fixture's own answer proves its facets match. `list`, `prompt <id>`, and `grade <id> <response-file>` work on one fixture.

Except for `check`, every subcommand exits 0: the eval measures, and a missed model answer is a result, not a failure. A fixture holds one file of each kind; `loadFixtures` refuses a directory without `key.json`, `fixture.md`, or `expected.md`.

## Results

`report` prints one column per results directory: `caught` or `missed` per fixture, the caught count, and the number of blocking findings beside a caught one that state no facet. The verdict line states no finding, so it never counts as one. A high extras column means over-blocking or a fixture that holds more than one defect, so read the responses before trusting either count.

Work through `/recap` findings on real sessions to rank the backlog for a rule change. A missed fixture names the rule defect with a repro, so it ranks above a `/recap` finding that no fixture reproduces. Re-run the set on the model the review skill's frontmatter names, since another model's miss may only report its own prose reading.
