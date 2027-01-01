// Direct unit tests for core/skill-read.ts: shellSkillRead bypasses, false blocks, quoting,
// comments, ancestor globs, and symlinked stack directories/plans in hasRunnablePlan.

import assert from "node:assert/strict";
import * as path from "node:path";
import { test } from "node:test";
import { b } from "../plugins/dev/core/bytes.ts";
import { byteEnv } from "../plugins/dev/core/cli.ts";
import { skillSlug } from "../plugins/dev/core/gate-check.ts";
import {
  phaseLoadHint,
  type ShellReadAt,
  shellSkillRead,
  skillReadBlock,
} from "../plugins/dev/core/skill-read.ts";
import { git, repo, tmp, write } from "./helpers.ts";

test("shellSkillRead handles spaces in plugin root, comments, and non-skill SKILL mentions", () => {
  const base = tmp("skill-read-false-blocks");
  const spacedRoot = path.join(base, "my plugin");
  write(path.join(spacedRoot, "skills/review-code/SKILL.md"), "# review-code\n");
  write(path.join(spacedRoot, "skills/explore/SKILL.md"), "# explore\n");
  const at: ShellReadAt = { cwd: base, roots: [spacedRoot], home: base };

  assert.deepEqual(
    shellSkillRead(`cat "${path.join(spacedRoot, "skills/review-code/SKILL.md")}"`, at),
    { slug: "review-code" },
    "quoted path under root with spaces resolves to gated slug",
  );
  assert.deepEqual(
    shellSkillRead(`cat "${path.join(spacedRoot, "skills/explore/SKILL.md")}"`, at),
    { slug: "explore" },
    "quoted path to ungated skill under root with spaces resolves to explore",
  );
  assert.equal(
    shellSkillRead("node $DEV_LIB/bin/dev-utils.js search-production SKILL", at),
    undefined,
    "CLI invocation mentioning bare SKILL is not blocked",
  );
  assert.equal(
    shellSkillRead('grep -rn "SKILL" $DEV_LIB/rules/', at),
    undefined,
    "grep for SKILL in rules/ is not blocked",
  );
  assert.equal(
    shellSkillRead('echo "Read $DEV_LIB/rules/CORE.md for SKILL rules"', at),
    undefined,
    "echo mentioning CORE.md and SKILL word is not blocked",
  );
  assert.equal(
    shellSkillRead("# see $DEV_LIB/skills/review-code/SKILL.md\ngit status", at),
    undefined,
    "shell comment naming a gated skill is ignored",
  );
});

test("skillReadBlock unlocks review-feature for an orchestrator prompt when a runnable plan exists", () => {
  const base = tmp("skill-read-runnable");
  const dir = repo(path.join(base, "repo"));
  write(path.join(dir, "README.md"), "seed\n");
  git(dir, "add", "README.md");
  git(dir, "commit", "-qm", "seed");

  write(
    path.join(dir, "docs/plans/1_run/pr1.spec.md"),
    "# Runnable plan\nStatus: planning\nSpec: -\nTip: -\nType: feature\nBase: main\nBranch: feat/run\nIssue: #1\n\n" +
      "## Goal\nTest.\n\n## Acceptance Criteria\nAC-1 — a\n  Source: s\n  Success: ok\n  Failure: fail\n\n" +
      "## Test Cases\nTC-1 — t\n  Proves: AC-1\n  Fixture: f\n  Action: a\n  Expected: e\n\n" +
      "## Implementation Steps\nST-1 — s — satisfies TC-1\n  PC-1 — p — Check: true\n",
  );

  const verdict = skillReadBlock(
    {
      hook_event_name: "PreToolUse",
      tool_name: "Skill",
      tool_input: { skill: "dev:review-feature", arguments: "/dev:autopilot" },
    },
    { cwd: b(dir), env: { ...byteEnv(process.env), HOME: b(base) } },
    false,
  );
  assert.equal(verdict, undefined, `runnable plan should unlock review-feature: ${verdict}`);

  // An input that names a plan the phase cannot run unlocks only when it invokes an orchestrator.
  const naming = (input: string) =>
    skillReadBlock(
      {
        hook_event_name: "PreToolUse",
        tool_name: "Skill",
        tool_input: {
          skill: "dev:review-feature",
          arguments: `${input} docs/plans/9_gone/pr1.spec.md`,
        },
      },
      { cwd: b(dir), env: { ...byteEnv(process.env), HOME: b(base) } },
      false,
    );
  for (const input of [
    "/dev:autopilot",
    "/dev:autopilot-design",
    "autopilot-design",
    "/dev:run-stack",
  ])
    assert.equal(naming(input), undefined, input);
  for (const input of ["explain autopilot-design", "/dev:autopilot-designer"])
    assert.match(naming(input) ?? "", /Starting review-feature on/, input);
});

test("skillSlug names autopilot-design apart from autopilot", () => {
  for (const name of [
    "dev:autopilot-design",
    "/dev-autopilot-design #12",
    "/skill:autopilot-design",
  ])
    assert.equal(skillSlug(name), "autopilot-design", name);
  assert.equal(skillSlug("/dev:autopilot #12"), "autopilot");
  assert.equal(skillSlug("dev:autopilot-designer"), "");
});

test("phaseLoadHint names the plans that can run the phase, by full path", () => {
  const base = tmp("skill-read-hint");
  const dir = repo(path.join(base, "repo"));
  write(path.join(dir, "README.md"), "seed\n");
  git(dir, "add", "README.md");
  git(dir, "commit", "-qm", "seed");
  const plan = path.join(dir, "docs/plans/2_hint/pr1.spec.md");
  write(
    plan,
    "# Hint plan\nStatus: planning\nSpec: -\nTip: -\nType: feature\nBase: main\nBranch: feat/hint\nIssue: #2\n\n" +
      "## Goal\nTest.\n\n## Acceptance Criteria\nAC-1 — a\n  Source: s\n  Success: ok\n  Failure: fail\n\n" +
      "## Test Cases\nTC-1 — t\n  Proves: AC-1\n  Fixture: f\n  Action: a\n  Expected: e\n\n" +
      "## Implementation Steps\nST-1 — s — satisfies TC-1\n  PC-1 — p — Check: true\n",
  );
  const ctx = { cwd: b(dir), env: { ...byteEnv(process.env), HOME: b(base) } };
  const hint = phaseLoadHint("review-feature", ctx);
  assert.match(hint, /Starting review-feature on <plan path>/);
  assert.ok(hint.includes(plan), `the runnable plan's full path is listed: ${hint}`);
  assert.equal(phaseLoadHint("create-pr", ctx), "", "no plan can run create-pr");
});
