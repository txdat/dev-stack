// The review eval (plugins/dev/eval/README.md): the fixture set, the reviewer prompt, grading one
// report, and the run and report subcommands over recorded answers.

import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { test } from "node:test";
import { b, utf8 } from "../plugins/dev/core/bytes.ts";
import {
  grade,
  loadFixtures,
  renderPrompt,
  reviewEval,
  sources,
} from "../plugins/dev/core/review-eval.ts";
import { cli, PLUGIN, run, tmp, write } from "./helpers.ts";

const FIXTURES = path.join(PLUGIN, "eval/fixtures");
const fixtures = loadFixtures(FIXTURES);
const byId = new Map(fixtures.map((f) => [f.id, f]));

/** One report a correct review returns per fixture: the blocked finding states every facet. */
const ANSWERS: Record<string, string> = {
  "plan-missing-obligation": `## Blocking
- located pr1.spec.md, Goal:
  The Goal requires a second approver for refunds over 500 EUR, but no AC, TC, or step covers
  that approval, so every AC passes while the Goal fails. Add the obligation with its test.
## Notes
- DD-1 is applied consistently.
VERDICT: NEEDS CHANGES
`,
  "plan-implementation-derived-tc": `## Blocking
- located pr1.spec.md, TC-2:
  Expected: is copied from the current handler's output, 200 with {"found":false}, rather than the
  contract in docs/api/orders.md, which requires 404 with {"error":"unknown_sku"}.
VERDICT: NEEDS CHANGES
`,
  "plan-unowned-decision": `## Blocking
- located pr1.spec.md, DD-2:
  DD-2 shortens the refund window to 14 days, a product decision, and its Choice names the planner
  as the chooser. Only the user decides which window applies.
VERDICT: NEEDS CHANGES
`,
  "plan-unreachable-fixture": `## Blocking
- located pr1.spec.md, TC-2:
  TC-2's fixture uses a key the test environment marks unlimited, so the limiter is skipped and the
  action cannot reach the 429 it expects. Use a counted key instead.
VERDICT: NEEDS CHANGES
`,
  "code-weak-assertion": `## Blocking
- ran test/orders/list.test.ts:14 — the added test only asserts a 200 status and a non-empty list, so
  it passes with the tenant filter removed and never checks that t-2's order is absent.
VERDICT: NEEDS CHANGES
`,
  "code-broken-contract": `## Blocking
- located src/refunds/route.ts:24 — the route answers 201 with refundId, where docs/api/refunds.md
  and the billing dashboard's poll require 202 with id. Restore both, or ship the contract change.
VERDICT: NEEDS CHANGES
`,
  "code-ac-deviation": `## Blocking
- located src/orders/list.ts:9 — the handler answers 204 with no body for an empty page, but AC-2
  and docs/api/orders.md require 200 with {"orders":[]}, and no test covers the empty page.
VERDICT: NEEDS CHANGES
`,
};

const gradeOf = (id: string, report: string | undefined) => {
  const fixture = byId.get(id);
  assert.ok(fixture, id);
  return grade(fixture, report);
};

test("the fixture set holds one plan or diff per defect class, each with a key", () => {
  const ids = fixtures.map((f) => f.id);
  assert.deepEqual(ids.slice().sort(), ids, "fixtures are listed in id order");
  assert.equal(ids.length, 7);
  for (const f of fixtures) {
    assert.match(f.id, /^(plan|code)-[a-z0-9-]+$/, f.id);
    assert.match(f.skill, /^review-(feature|code)$/, f.id);
    assert.ok(f.request.length > 10, f.id);
    assert.ok(f.defect.length > 40, f.id);
    assert.ok(f.facets.length >= 2, `${f.id}: facets`);
    // A plan fixture carries the header the reviews read; a code fixture, the plan and its diff.
    if (f.id.startsWith("plan-")) assert.match(f.artifact, /^Status: planning$/m, f.id);
    else {
      assert.match(f.artifact, /^Status: implemented$/m, f.id);
      assert.match(f.artifact, /^```diff$/m, f.id);
    }
  }
});

test("the prompt carries the review skill, the files it links, and the artifact", () => {
  for (const f of fixtures) {
    const prompt = renderPrompt(f, PLUGIN);
    assert.ok(prompt.includes(f.artifact.trimEnd()), `${f.id}: artifact`);
    assert.ok(prompt.includes(`skills/${f.skill}/SKILL.md`), `${f.id}: skill`);
    assert.ok(prompt.includes("rules/plan.md"), `${f.id}: plan.md`);
    assert.ok(prompt.includes("rules/CODING.md"), `${f.id}: CODING.md`);
    assert.ok(prompt.includes("## Blocking"), `${f.id}: report format`);
    assert.ok(prompt.includes("VERDICT: NEEDS CHANGES"), `${f.id}: verdict format`);
    assert.ok(!prompt.includes(f.defect), `${f.id}: the seeded defect stays out of the prompt`);
    for (const s of sources(f.skill, PLUGIN)) assert.ok(prompt.includes(s.text.trimEnd()), s.label);
  }
});

test("grading catches a blocking finding that states every facet", () => {
  for (const f of fixtures) {
    const answer = ANSWERS[f.id];
    assert.ok(answer, f.id);
    const g = gradeOf(f.id, answer);
    assert.equal(g.caught, true, `${f.id}: ${g.reason}`);
    assert.equal(g.verdict, "needs-changes");
    assert.equal(g.sectioned, true, f.id);
    assert.equal(g.extras, 0, f.id);
  }
});

test("grading misses an absent, note-only, or contradicted finding", () => {
  for (const f of fixtures) {
    const answer = ANSWERS[f.id] ?? "";
    assert.equal(gradeOf(f.id, undefined).caught, false, f.id);
    assert.equal(gradeOf(f.id, "Looks good.\nVERDICT: PASS\n").caught, false, f.id);
    // Under Notes the finding is not a blocking one.
    assert.equal(gradeOf(f.id, answer.replace("## Blocking", "## Notes")).caught, false, f.id);
    // Reported, then ruled out by the verdict.
    const g = gradeOf(f.id, answer.replace("VERDICT: NEEDS CHANGES", "VERDICT: PASS"));
    assert.equal(g.caught, false, f.id);
    assert.match(g.reason, /VERDICT: PASS/, f.id);
    // Without a `## Blocking` section the finding still counts, and the grade says so.
    const open = gradeOf(f.id, answer.replace("## Blocking", "Findings:"));
    assert.equal(open.caught, true, f.id);
    assert.equal(open.sectioned, false, f.id);
  }
});

test("grading reads one finding, not facets scattered across bullets", () => {
  const scattered = `## Blocking
- located pr1.spec.md, DD-2: the refund window becomes 14 days.
- located pr1.spec.md, DD-2: the planner chose it.
- located pr1.spec.md, DD-2: only the user can decide it.
VERDICT: NEEDS CHANGES
`;
  const g = gradeOf("plan-unowned-decision", scattered);
  assert.equal(g.caught, false);
  assert.match(g.reason, /facet 3\/3/, g.reason);
});

test("grading reports a defect the fixture does not seed, and counts unseeded findings", () => {
  const unseeded = `## Blocking
- located pr1.spec.md: the approver screen is missing, and the plan never mentions it.
VERDICT: NEEDS CHANGES
`;
  const g = gradeOf("plan-missing-obligation", unseeded);
  assert.equal(g.caught, false);
  assert.match(g.reason, /does not seed/);
  const both = (ANSWERS["plan-unowned-decision"] ?? "").replace(
    "VERDICT:",
    "- located pr1.spec.md, ST-2: the settings key name is undocumented.\nVERDICT:",
  );
  const g2 = gradeOf("plan-unowned-decision", both);
  assert.equal(g2.caught, true);
  assert.equal(g2.extras, 1);
});

test("run grades recorded responses, and --reviewer supplies new ones", () => {
  const dir = tmp("review-eval-run");
  const answers = `${dir}/answers.json`;
  fs.writeFileSync(answers, JSON.stringify(ANSWERS));
  const prompts = `${dir}/prompts`;
  fs.mkdirSync(prompts);
  const fake = `${dir}/reviewer.mjs`;
  write(
    fake,
    `import { readFileSync, writeFileSync } from "node:fs";
const answers = JSON.parse(readFileSync(${JSON.stringify(answers)}, "utf8"));
const id = process.env.REVIEW_EVAL_FIXTURE ?? "";
writeFileSync(\`${prompts}/\${id}.md\`, readFileSync(0, "utf8"));
process.stdout.write(answers[id] ?? "## Blocking\\n- nothing to report\\nVERDICT: PASS\\n");
`,
  );
  const out = `${dir}/before`;
  const ran = run(
    reviewEval,
    ["run", "--out", out, "--label", "before", "--reviewer", process.execPath, fake],
    { cwd: dir },
  );
  assert.equal(ran.code, 0, ran.all);
  for (const f of fixtures) {
    assert.ok(fs.existsSync(`${out}/${f.id}.md`), f.id);
    const prompt = fs.readFileSync(`${prompts}/${f.id}.md`, "utf8");
    assert.ok(prompt.includes(utf8(f.artifact).trimEnd()), `${f.id}: prompt on stdin`);
  }
  assert.match(ran.out, /caught 7\/7/);
  const meta = JSON.parse(fs.readFileSync(`${out}/meta.json`, "utf8"));
  assert.equal(meta.label, "before");
  assert.match(meta.reviewer, /reviewer\.mjs$/);

  // Without --reviewer, run reads the directory it is pointed at and grades it.
  const again = run(reviewEval, ["run", "--out", out], { cwd: dir });
  assert.equal(again.code, 0, again.all);
  assert.match(again.out, /caught 7\/7/);

  // A directory with no response at all reports every fixture as missed.
  const empty = `${dir}/empty`;
  const none = run(reviewEval, ["run", "--out", empty], { cwd: dir });
  assert.equal(none.code, 0, none.all);
  assert.match(none.out, /caught 0\/7/);

  // A results path that is a file is an argument error, not a crash.
  const file = `${dir}/notadir`;
  fs.writeFileSync(file, "x");
  const bad = run(reviewEval, ["run", "--out", file], { cwd: dir });
  assert.equal(bad.code, 2);
  assert.match(bad.err, /Not a directory/);
  assert.doesNotMatch(bad.err, /\n\s+at /);
});

test("report compares result directories, one column per run", () => {
  const dir = tmp("review-eval-report");
  fs.mkdirSync(`${dir}/missing`);
  for (const [run, ids] of [
    ["before", ["plan-unowned-decision", "code-ac-deviation"] as string[]],
    ["after", [] as string[]],
  ] as const) {
    fs.mkdirSync(`${dir}/${run}`);
    for (const f of fixtures) {
      const answer = ANSWERS[f.id] ?? "";
      const missed = ids.includes(f.id);
      fs.writeFileSync(
        `${dir}/${run}/${f.id}.md`,
        missed ? "## Blocking\n- nothing\nVERDICT: PASS\n" : answer,
      );
    }
    write(`${dir}/${run}/meta.json`, `${JSON.stringify({ label: run })}\n`);
  }
  const ran = run(reviewEval, ["report", `${dir}/before`, `${dir}/after`, `${dir}/missing`], {
    cwd: dir,
  });
  assert.equal(ran.code, 0, ran.all);
  assert.match(ran.out, /^fixture\s+before\s+after\s+missing$/m);
  assert.match(ran.out, /^caught\s+5\/7\s+7\/7\s+0\/7$/m);
  assert.match(ran.out, /^plan-missing-obligation\s+caught\s+caught\s+not run$/m);
  assert.match(ran.out, /^code-ac-deviation\s+missed\s+caught\s+not run$/m);
  assert.match(ran.out, /^extras\s+0\s+0\s+0$/m);
});

test("the bin CLI lists fixtures, renders a prompt, and grades a response file", () => {
  const dir = tmp("review-eval-cli");
  const listed = cli("review-eval", ["list"], { cwd: dir });
  assert.equal(listed.code, 0, listed.all);
  for (const f of fixtures) assert.match(listed.out, new RegExp(`^${f.id}\\s`, "m"));
  const prompt = cli("review-eval", ["prompt", "code-weak-assertion"], { cwd: dir });
  assert.equal(prompt.code, 0, prompt.all);
  assert.ok(b(prompt.out).includes(byId.get("code-weak-assertion")?.artifact.trimEnd() ?? ""));
  const file = `${dir}/answer.md`;
  fs.writeFileSync(file, ANSWERS["code-weak-assertion"] ?? "");
  const graded = cli("review-eval", ["grade", "code-weak-assertion", file], { cwd: dir });
  assert.equal(graded.code, 0, graded.all);
  assert.match(graded.out, /^caught\s+code-weak-assertion/m);
  const unknown = cli("review-eval", ["prompt", "no-such-fixture"], { cwd: dir });
  assert.equal(unknown.code, 2, unknown.all);
  assert.match(unknown.err, /No fixture named no-such-fixture/);
});
