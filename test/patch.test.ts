import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import { test } from "node:test";
import { docHashResult, parseDoc } from "../plugins/dev/core/doc.ts";
import { gateCheck } from "../plugins/dev/core/gate-check.ts";
import { idReport } from "../plugins/dev/core/id-report.ts";
import { patchOps } from "../plugins/dev/core/patch.ts";
import { repo, tmp, write } from "./helpers.ts";

test("patchOps: pure-add hunk with anchor splices after the anchor", () => {
  const dir = tmp("patch-anchor");
  const file = `${dir}/doc.txt`;
  write(file, "alpha\nbeta\ngamma\n");
  const patch = [
    "*** Begin Patch",
    `*** Update File: ${file}`,
    "@@ alpha",
    "+inserted",
    "*** End Patch",
  ].join("\n");
  const ops = patchOps(patch, dir);
  assert.ok(ops);
  assert.deepEqual(ops.writes, [{ file, content: "alpha\ninserted\nbeta\ngamma\n" }]);
});

test("patchOps: multiple Update File blocks for the same path build on prior writes", () => {
  const dir = tmp("patch-multi-update");
  const file = `${dir}/doc.txt`;
  write(file, "one\ntwo\nthree\n");
  const patch = [
    "*** Begin Patch",
    `*** Update File: ${file}`,
    "@@",
    "-one",
    "+ONE",
    `*** Update File: ${file}`,
    "@@",
    "-three",
    "+THREE",
    "*** End Patch",
  ].join("\n");
  const ops = patchOps(patch, dir);
  assert.ok(ops);
  assert.equal(ops.writes.length, 2);
  assert.equal(ops.writes[1]?.content, "ONE\ntwo\nTHREE\n");
});

test("patchOps: Add then Update builds on the pending added content", () => {
  const dir = tmp("patch-add-update");
  const file = `${dir}/new.txt`;
  const patch = [
    "*** Begin Patch",
    `*** Add File: ${file}`,
    "+first",
    "+second",
    `*** Update File: ${file}`,
    "@@",
    "-second",
    "+SECOND",
    "*** End Patch",
  ].join("\n");
  const ops = patchOps(patch, dir);
  assert.ok(ops);
  assert.equal(ops.writes.length, 2);
  assert.equal(ops.writes[1]?.content, "first\nSECOND\n");
});

test("parseDoc architecture: strips HTML comments and supports single-line pre headers", () => {
  const single =
    "<h1>Arch</h1>\n<!-- Status: approved -->\n<pre>Status: draft</pre>\n<pre>Spec: -</pre>\n<h2>Body</h2>\n";
  const doc = parseDoc(single, "architecture");
  assert.equal(doc.isDoc, true);
  assert.equal(doc.status, "draft");
  assert.equal(doc.spec, "-");

  const inlineOpen = "<h1>Arch</h1>\n<pre>Status: ready\nSpec: abc123\n</pre>\n<h2>Body</h2>\n";
  const doc2 = parseDoc(inlineOpen, "architecture");
  assert.equal(doc2.isDoc, true);
  assert.equal(doc2.status, "ready");
  assert.equal(doc2.spec, "abc123");
});

test("docHashResult reports error details when git fails", () => {
  const dir = fs.mkdtempSync(`${os.tmpdir()}/doc-hash-err-`);
  try {
    const doc = parseDoc("<h1>A</h1>\n<pre>\nStatus: draft\nSpec: -\n</pre>\n", "architecture");
    const res = docHashResult(doc, dir, { PATH: "" });
    assert.equal(res.hash, "");
    assert.notEqual(res.error, "");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("idReport: unsatisfies/dissatisfies does not satisfy a TC", () => {
  const plan = [
    "# Plan",
    "Status: planning",
    "",
    "## Acceptance Criteria",
    "AC-1 — ok",
    "  Source: req",
    "  Success: yes",
    "  Failure: no",
    "",
    "## Test Cases",
    "TC-1 — test",
    "  Proves: AC-1",
    "  Fixture: f",
    "  Action: a",
    "  Expected: e",
    "",
    "## Implementation Steps",
    "ST-1 — step unsatisfies TC-1",
    "ST-2 — step dissatisfies TC-1",
    "",
  ].join("\n");
  const lines = idReport(plan, { fields: true });
  assert.ok(
    lines.some((l) => l.includes("TC-1 is not satisfied")),
    lines.join("\n"),
  );
});

test("gateCheck: stacked plan blocks case-only parent branch variant", () => {
  const dir = repo(tmp("gate-case-branch"));
  const d = `${dir}/docs/plans/1_case`;
  fs.mkdirSync(d, { recursive: true });
  write(
    `${d}/pr1.spec.md`,
    "# P1\nStatus: approved\nSpec: -\nType: feature\nBase: main\nBranch: feat/One\nIssue: #1\n",
  );
  write(
    `${d}/pr2.spec.md`,
    "# P2\nStatus: planning\nSpec: -\nType: feature\nBase: main\nBranch: feat/one\nIssue: #1\nStacks On: pr1\n\n## Acceptance Criteria\nAC-1 — ok\n  Source: req\n  Success: yes\n  Failure: no\n\n## Test Cases\nTC-1 — test\n  Proves: AC-1\n  Fixture: f\n  Action: a\n  Expected: e\n\n## Implementation Steps\nST-1 — step satisfies TC-1\n",
  );
  const res = gateCheck(
    {
      hook_event_name: "UserPromptSubmit",
      prompt: `/dev:review-feature ${d}/pr2.spec.md`,
      cwd: dir,
    },
    { cwd: dir, env: { ...process.env } },
  );
  assert.ok(res && "block" in res, JSON.stringify(res));
  assert.match(res.block, /parent plan's branch/);
});
