// dev-stack.js tree against a fresh scratch repository: each stack of one issue, under a header
// naming its directory, read-only. Nothing here depends on another test's order.

import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { test } from "node:test";
import { devStack } from "../plugins/dev/core/stack.ts";
import { stackCommand } from "../plugins/dev/core/stack-command.ts";
import { type Env, read, repo, run, tmp, write } from "./helpers.ts";

const ROOT = tmp("dev-tree-test");
const WTROOT = `${ROOT}/worktrees`;
const ENV = { AI_WORKTREES_ROOT: WTROOT };
const REPO = repo(`${ROOT}/repo`);
const PLANS = `${REPO}/docs/plans`;

const symlink = (target: string, link: string) => fs.symlinkSync(target, link);

/** A plan fixture with the sections the gates read. */
const writePlan = (plan: string, status: string, parent?: string) => {
  const slug = path.basename(path.dirname(plan));
  const n = path.basename(plan, ".spec.md");
  write(
    plan,
    `# Tree test\nStatus: ${status}\nSpec: -\nTip: -\nType: feature\nBase: main\nBranch: feat/${slug}-${n}\nIssue: #12\n${
      parent === undefined ? "" : `Stacks On: ${parent}\n`
    }\n## Goal\nA ${n}.\n\n` +
      "## Acceptance Criteria\nAC-1 — outcome\n  Source: request\n  Success: yes\n  Failure: no\n\n" +
      "## Test Cases\nTC-1 — scenario\n  Proves: AC-1\n  Fixture: f\n  Action: a\n  Expected: e\n\n" +
      "## Implementation Steps\nST-1 — change — satisfies TC-1\n",
  );
};

const st = (argv: string[], opts: { cwd?: string; env?: Env } = {}) =>
  run(devStack, argv, { cwd: opts.cwd ?? REPO, env: { ...ENV, ...opts.env } });
const ok = (...argv: string[]) => {
  const r = st(argv);
  assert.equal(r.code, 0, `${argv.join(" ")}: ${r.all}`);
  return r.out;
};

const PUBLISHED = "★ published  ✓ done";

/** The two stacks of issue 12 that the order tests read; each test writes its own. */
const stacks12 = () => {
  writePlan(`${PLANS}/12_a2/pr1.spec.md`, "published");
  writePlan(`${PLANS}/12_a2/pr2.spec.md`, "published", "pr1");
  writePlan(`${PLANS}/12_a10/pr1.spec.md`, "published");
};

test("tree prints each of an issue's stacks as next --tree prints it", () => {
  stacks12();
  const stacks = ["12_a2", "12_a10"]
    .map((dir) => `${dir}\n${ok("next", `${PLANS}/${dir}/pr1.spec.md`, "--tree").trimEnd()}`)
    .join("\n");
  assert.equal(ok("tree", "12"), `${stacks}\n`);
});

test("tree orders an issue's directories by version, not by byte", () => {
  stacks12();
  // Byte order puts 12_a10 first; versionCompare puts 12_a2 first. A published stack prints whole.
  assert.equal(
    ok("tree", "12"),
    `12_a2\npr1 ${PUBLISHED}\n└─ pr2 ${PUBLISHED}\n12_a10\npr1 ${PUBLISHED}\n`,
  );
});

test("the issue matches <issue>_<slug> only, with an optional #", () => {
  writePlan(`${PLANS}/120_c/pr1.spec.md`, "published");
  write(`${PLANS}/12_stray`, "not a stack\n");
  assert.equal(ok("tree", "12"), ok("tree", "#12"));
  assert.ok(!ok("tree", "12").includes("120_c"), ok("tree", "12"));
  assert.ok(!ok("tree", "12").includes("12_stray"), ok("tree", "12"));
  assert.equal(ok("tree", "120"), `120_c\npr1 ${PUBLISHED}\n`);
});

test("/dev-stack-tree runs tree on the issue, not on a path", () => {
  const r = stackCommand("dev-stack-tree", "#12", REPO, { ...process.env, ...ENV });
  assert.equal(r?.text, ok("tree", "12").trimEnd());
  assert.equal(
    stackCommand("dev-stack-tree", "--all", REPO, { ...process.env, ...ENV })?.text,
    "Usage: /dev-stack-tree <issue>",
  );
});

test("a broken directory goes to stderr, the others print, and the exit code is 1", () => {
  writePlan(`${PLANS}/14_ok/pr1.spec.md`, "published");
  writePlan(`${PLANS}/14_none/README.md`, "published");
  writePlan(`${PLANS}/14_both/pr1.spec.md`, "published");
  writePlan(`${PLANS}/14_both/pr2.spec.md`, "published");
  writePlan(`${PLANS}/14_bad/pr1.spec.md`, "published", "pr9");
  const r = st(["tree", "14"]);
  assert.equal(r.code, 1, r.all);
  assert.equal(r.out, `14_ok\npr1 ${PUBLISHED}\n`);
  assert.match(r.err, /^14_bad: .*has an unreadable 'Stacks On:' line\.$/m);
  assert.match(r.err, /^14_both: holds more than one plan without a 'Stacks On:' line/m);
  assert.match(r.err, /^14_none: holds no plan;/m);
  assert.equal(r.err.trim().split("\n").length, 3, r.all);
});

test("a direct-edit unit's directory is skipped, while one with plans still prints", () => {
  writePlan(`${PLANS}/21_stack/pr1.spec.md`, "published");
  write(`${PLANS}/21_edit/edit.md`, "# Edit\nType: fix\n");
  assert.equal(ok("tree", "21"), `21_stack\npr1 ${PUBLISHED}\n`);
  // Both files in one directory break rules/edit.md, but never hide the plans.
  write(`${PLANS}/21_stack/edit.md`, "# Edit\nType: fix\n");
  assert.equal(ok("tree", "21"), `21_stack\npr1 ${PUBLISHED}\n`);
});

test("a directory whose real path leaves docs/plans is not a stack, as next refuses it", () => {
  const outside = tmp("dev-tree-outside");
  writePlan(`${outside}/15_out/pr1.spec.md`, "published");
  writePlan(`${PLANS}/15_real/pr1.spec.md`, "published");
  symlink(`${PLANS}/15_real`, `${PLANS}/15_inside`);
  symlink(`${outside}/15_out`, `${PLANS}/15_outside`);
  assert.equal(ok("tree", "15"), `15_inside\npr1 ${PUBLISHED}\n15_real\npr1 ${PUBLISHED}\n`);
  assert.equal(ok("next", `${PLANS}/15_inside/pr1.spec.md`, "--tree"), `pr1 ${PUBLISHED}\n`);
  const r = st(["next", `${PLANS}/15_outside/pr1.spec.md`, "--tree"]);
  assert.equal(r.code, 1, r.all);
  assert.match(r.all, /Plan must be /);
});

test("an issue with no stack prints nothing and exits 0", () => {
  const r = st(["tree", "7"]);
  assert.equal(r.code, 0, r.all);
  assert.equal(r.all, "");
  // The issue is required: main's arity check rejects tree alone, and exits 2.
  const bare = st(["tree"]);
  assert.equal(bare.code, 2, bare.all);
  assert.match(bare.all, /^Usage: dev-stack\.js stack /);
});

test("tree writes nothing; next logs the approval it computes", () => {
  const plan = `${PLANS}/13_w/pr1.spec.md`;
  writePlan(plan, "planning");
  ok("review", plan, "ready");
  write(plan, read(plan).replace(/^Status: .*$/m, "Status: approved"));
  const log = `${PLANS}/13_w/log`;
  const before = read(log);
  const tree = ok("tree", "13");
  assert.equal(read(log), before, "tree wrote to the stack log");
  assert.equal(tree, `13_w\n${ok("next", plan, "--tree").trimEnd()}\n`);
  ok("next", plan);
  assert.match(read(log), /^pr1: approve approved at [0-9a-f]{40}$/m);
  // The approval tree computes in memory is the one next logs, so the rows agree.
  assert.equal(ok("tree", "13"), tree);
});
