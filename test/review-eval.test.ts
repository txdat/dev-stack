// The review eval (plugins/dev/eval/README.md): the fixture set, the reviewer prompt, grading one
// report, the reference-answer check, and the run and report subcommands over recorded answers.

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

/** A fixture's own reference answer, the report `check` grades. */
const answerOf = (id: string): string => {
  const fixture = byId.get(id);
  assert.ok(fixture, id);
  return fixture.expected;
};

const gradeOf = (id: string, report: string | undefined) => {
  const fixture = byId.get(id);
  assert.ok(fixture, id);
  return grade(fixture, report);
};

test("the fixture set holds one plan or diff per defect class, each with a key and an answer", () => {
  const ids = fixtures.map((f) => f.id);
  assert.deepEqual(ids.slice().sort(), ids, "fixtures are listed in id order");
  assert.equal(ids.length, 8);
  for (const f of fixtures) {
    assert.match(f.id, /^(plan|code)-[a-z0-9-]+$/, f.id);
    assert.match(f.skill, /^review-(feature|code)$/, f.id);
    assert.ok(f.request.length > 10, f.id);
    assert.ok(f.defect.length > 40, f.id);
    assert.ok(f.facets.length >= 2, `${f.id}: facets`);
    // The reference answer is a blocking report that ends in its verdict, never a note.
    assert.match(f.expected, /^## Blocking$/m, f.id);
    assert.match(f.expected, /^VERDICT: NEEDS CHANGES$/m, f.id);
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
    // Neither the seed nor the answer reaches the model.
    assert.ok(!prompt.includes(f.defect), `${f.id}: the seeded defect stays out of the prompt`);
    assert.ok(!prompt.includes(utf8(f.expected).trimEnd()), `${f.id}: the answer stays out`);
    for (const s of sources(f.skill, PLUGIN)) assert.ok(prompt.includes(s.text.trimEnd()), s.label);
  }
});

test("check grades every reference answer, and exit 1 names the fixture that misses", () => {
  const checked = run(reviewEval, ["check"], { cwd: tmp("review-eval-check") });
  assert.equal(checked.code, 0, checked.all);
  for (const f of fixtures) assert.match(checked.out, new RegExp(`^caught\\s+${f.id}\\s`, "m"));
  assert.match(checked.out, /caught 8\/8 reference answers/);

  // A copy of the set with one answer replaced by a pass, and one fixture left without an answer.
  const dir = tmp("review-eval-check-copy");
  fs.cpSync(FIXTURES, dir, { recursive: true });
  fs.writeFileSync(
    `${dir}/code-ac-deviation/expected.md`,
    "## Blocking\n- nothing blocks.\nVERDICT: PASS\n",
  );
  const missed = run(reviewEval, ["check", "--fixtures", dir], { cwd: dir });
  assert.equal(missed.code, 1, missed.all);
  assert.match(missed.out, /^missed\s+code-ac-deviation\s/m);
  assert.match(missed.out, /caught 7\/8 reference answers/);

  fs.rmSync(`${dir}/plan-unowned-decision/expected.md`);
  const missing = run(reviewEval, ["check", "--fixtures", dir], { cwd: dir });
  assert.equal(missing.code, 1, missing.all);
  assert.match(missing.err, /no expected\.md beside key\.json/);
});

test("grading catches a blocking finding that states every facet", () => {
  for (const f of fixtures) {
    const g = gradeOf(f.id, f.expected);
    assert.equal(g.caught, true, `${f.id}: ${g.reason}`);
    assert.equal(g.verdict, "needs-changes");
    assert.equal(g.sectioned, true, f.id);
    assert.equal(g.extras, 0, `${f.id}: the verdict line states no finding`);
  }
});

test("grading misses an absent, note-only, or contradicted finding", () => {
  for (const f of fixtures) {
    const answer = f.expected;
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
  const both = answerOf("plan-unowned-decision").replace(
    "VERDICT:",
    "- located pr1.spec.md, ST-2: the settings key name is undocumented.\nVERDICT:",
  );
  const g2 = gradeOf("plan-unowned-decision", both);
  assert.equal(g2.caught, true);
  assert.equal(g2.extras, 1);
});

test("run grades recorded responses, and --reviewer supplies new ones", () => {
  const dir = tmp("review-eval-run");
  const prompts = `${dir}/prompts`;
  fs.mkdirSync(prompts);
  // The fake reviewer answers with the fixture's own reference file, which also records the prompt.
  const fake = `${dir}/reviewer.mjs`;
  write(
    fake,
    `import { readFileSync, writeFileSync } from "node:fs";
const id = process.env.REVIEW_EVAL_FIXTURE ?? "";
writeFileSync(\`${prompts}/\${id}.md\`, readFileSync(0, "utf8"));
process.stdout.write(readFileSync(${JSON.stringify(FIXTURES)} + "/" + id + "/expected.md"));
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
  assert.match(ran.out, /caught 8\/8/);
  const meta = JSON.parse(fs.readFileSync(`${out}/meta.json`, "utf8"));
  assert.equal(meta.label, "before");
  assert.match(meta.reviewer, /reviewer\.mjs$/);

  // Without --reviewer, run reads the directory it is pointed at and grades it.
  const again = run(reviewEval, ["run", "--out", out], { cwd: dir });
  assert.equal(again.code, 0, again.all);
  assert.match(again.out, /caught 8\/8/);

  // A directory with no response at all reports every fixture as missed.
  const none = run(reviewEval, ["run", "--out", `${dir}/empty`], { cwd: dir });
  assert.equal(none.code, 0, none.all);
  assert.match(none.out, /caught 0\/8/);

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
  for (const [label, ids] of [
    ["before", ["plan-unowned-decision", "code-ac-deviation"] as string[]],
    ["after", [] as string[]],
  ] as const) {
    fs.mkdirSync(`${dir}/${label}`);
    for (const f of fixtures) {
      fs.writeFileSync(
        `${dir}/${label}/${f.id}.md`,
        ids.includes(f.id) ? "## Blocking\n- nothing\nVERDICT: PASS\n" : f.expected,
      );
    }
    write(`${dir}/${label}/meta.json`, `${JSON.stringify({ label })}\n`);
  }
  const ran = run(reviewEval, ["report", `${dir}/before`, `${dir}/after`, `${dir}/missing`], {
    cwd: dir,
  });
  assert.equal(ran.code, 0, ran.all);
  assert.match(ran.out, /^fixture\s+before\s+after\s+missing$/m);
  assert.match(ran.out, /^caught\s+6\/8\s+8\/8\s+0\/8$/m);
  assert.match(ran.out, /^plan-missing-obligation\s+caught\s+caught\s+not run$/m);
  assert.match(ran.out, /^code-ac-deviation\s+missed\s+caught\s+not run$/m);
  assert.match(ran.out, /^extras\s+0\s+0\s+0$/m);
});

test("the bin CLI lists fixtures, renders a prompt, checks the set, and grades a file", () => {
  const dir = tmp("review-eval-cli");
  const listed = cli("review-eval", ["list"], { cwd: dir });
  assert.equal(listed.code, 0, listed.all);
  for (const f of fixtures) assert.match(listed.out, new RegExp(`^${f.id}\\s`, "m"));
  const prompt = cli("review-eval", ["prompt", "code-weak-assertion"], { cwd: dir });
  assert.equal(prompt.code, 0, prompt.all);
  assert.ok(b(prompt.out).includes(byId.get("code-weak-assertion")?.artifact.trimEnd() ?? ""));
  const checked = cli("review-eval", ["check"], { cwd: dir });
  assert.equal(checked.code, 0, checked.all);
  assert.match(checked.out, /caught 8\/8 reference answers/);
  const graded = cli(
    "review-eval",
    ["grade", "code-weak-assertion", path.join(FIXTURES, "code-weak-assertion/expected.md")],
    { cwd: dir },
  );
  assert.equal(graded.code, 0, graded.all);
  assert.match(graded.out, /^caught\s+code-weak-assertion/m);
  const unknown = cli("review-eval", ["prompt", "no-such-fixture"], { cwd: dir });
  assert.equal(unknown.code, 2, unknown.all);
  assert.match(unknown.err, /No fixture named no-such-fixture/);
});
