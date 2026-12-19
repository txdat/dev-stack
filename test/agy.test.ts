// Antigravity adapter (plugins/dev/bin/agy-hook.ts and --agy build): SessionStart rule
// injection, PreToolUse/PostToolUse translation to serialCheck and gateCheck, and the dist/dev-agy
// manifest/frontmatter build.

import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { test } from "node:test";
import { exec, NODE, PLUGIN, planText, RUN, read, repo, tmp, write } from "./helpers.ts";

const ROOT = path.resolve(PLUGIN, "../..");
const HOOK = path.join(PLUGIN, "bin/agy-hook.ts");

const runHook = (
  payload: unknown,
  opts: { cwd?: string; env?: NodeJS.ProcessEnv } = {},
): Record<string, unknown> => {
  const r = exec([...NODE, HOOK], {
    ...opts,
    input: typeof payload === "string" ? payload : JSON.stringify(payload),
  });
  assert.equal(r.code, 0, r.all);
  return JSON.parse(r.out) as Record<string, unknown>;
};

test("SessionStart injects $DEV_LIB, CORE.md, CODING.md, and GIT.md", () => {
  const out = runHook(
    { hookEventName: "SessionStart", cwd: ROOT },
    { env: { ...process.env, PLUGIN_ROOT: PLUGIN } },
  );
  const steps = out["injectSteps"] as Array<{ systemMessage?: { systemMessage?: string } }>;
  assert.equal(steps.length, 1);
  const msg = steps[0]?.systemMessage?.systemMessage ?? "";
  assert.ok(msg.startsWith(`$DEV_LIB is ${PLUGIN}:`));
  assert.ok(msg.includes(`${PLUGIN}/rules/CORE.md`));
  assert.ok(msg.includes(`${PLUGIN}/rules/CODING.md`));
  assert.ok(msg.includes(`${PLUGIN}/rules/GIT.md`));
});

test("PreToolUse enforces serialCheck and recordGuard on run_command, edit_file, and write_file", () => {
  const dir = repo(tmp("dev-agy-guard"));
  const spec = path.join(dir, "docs/plans/1_test/pr1.spec.md");
  write(spec, planText({ Status: "ready", Base: "main", Branch: "p1", PR: "none" }));

  const serialDeny = runHook({
    hookEventName: "PreToolUse",
    cwd: dir,
    toolCall: { id: "t1", name: "run_command", args: { CommandLine: "npx jest" } },
  });
  assert.equal(serialDeny["decision"], "deny");
  assert.match(String(serialDeny["reason"]), /--runInBand/);

  const serialAllow = runHook({
    hookEventName: "PreToolUse",
    cwd: dir,
    toolCall: { id: "t2", name: "run_command", args: { CommandLine: "npx jest --runInBand" } },
  });
  assert.equal(serialAllow["decision"], "allow");

  const editDeny = runHook({
    hookEventName: "PreToolUse",
    cwd: dir,
    toolCall: {
      id: "t3",
      name: "edit_file",
      args: { Path: spec, Target: "Status: ready", Replacement: "Status: approved" },
    },
  });
  assert.equal(editDeny["decision"], "deny");
  assert.match(String(editDeny["reason"]), /Only the user sets 'Status: approved'/);

  const writeDeny = runHook({
    hookEventName: "PreToolUse",
    cwd: dir,
    toolCall: {
      id: "t4",
      name: "write_file",
      args: { Path: spec, Content: planText({ Status: "approved" }), Overwrite: true },
    },
  });
  assert.equal(writeDeny["decision"], "deny");
});

test("PreToolUse passes non-ASCII edit text to the record guard as written", () => {
  const dir = repo(tmp("dev-agy-utf8"));
  const rb = path.join(dir, "docs/runbook/1_db/runbook.md");
  const log = path.join(dir, "docs/runbook/1_db/log");
  write(rb, "# Move\nStatus: approved\nSpec: abc\nIssue: none\n\n## Phases\nPH-1 — copy\n");
  write(log, "EX-1 — PH-1 ran\n");
  const call = (id: string, name: string, args: Record<string, unknown>) =>
    runHook({ hookEventName: "PreToolUse", cwd: dir, toolCall: { id, name, args } });
  const frozen = call("u1", "edit_file", {
    Path: rb,
    Target: "PH-1 — copy",
    Replacement: "PH-1 — move",
  });
  assert.equal(frozen["decision"], "deny");
  assert.match(String(frozen["reason"]), /frozen/);
  const rewrite = call("u2", "edit_file", {
    Path: log,
    Target: "EX-1 — PH-1 ran",
    Replacement: "EX-1 — skipped",
  });
  assert.equal(rewrite["decision"], "deny");
  const append = call("u3", "write_file", {
    Path: log,
    Content: "EX-2 — PH-2 ran\n",
    Append: true,
  });
  assert.equal(append["decision"], "allow", String(append["reason"]));
  // A relative Path's Append prefix is read from the payload's cwd, not the hook's.
  const relative = runHook(
    {
      hookEventName: "PreToolUse",
      cwd: dir,
      toolCall: {
        id: "u4",
        name: "write_file",
        args: { Path: "docs/runbook/1_db/runbook.md", Content: "PH-2 — drop\n", Append: true },
      },
    },
    { cwd: "/tmp" },
  );
  assert.equal(relative["decision"], "deny");
  assert.match(String(relative["reason"]), /frozen/);
});

test("PreToolUse gates run_command reads of a phase's SKILL.md, however written", () => {
  const dir = repo(tmp("dev-agy-shell-read"));
  const skillDir = path.join(PLUGIN, "skills/review-code");
  const run = (command: string, args: Record<string, string> = {}) =>
    runHook({
      hookEventName: "PreToolUse",
      cwd: dir,
      lastUserInput: "review code please",
      toolCall: { id: "sh", name: "run_command", args: { CommandLine: command, ...args } },
    });
  for (const [cmd, args] of [
    [`cat ${skillDir}/SKILL.md`, {}],
    [`cd ${skillDir} && cat SKILL.md`, {}],
    [`cat ${skillDir}/SKILL.m?`, {}],
    ["cat SKILL.md", { Cwd: skillDir }],
  ] as const) {
    const out = run(cmd, args);
    assert.equal(out["decision"], "deny", cmd);
    assert.match(String(out["reason"]), /review-code operates on a plan and none was named/, cmd);
  }
  const unresolved = run(`ls ${skillDir}`);
  assert.equal(unresolved["decision"], "deny");
  assert.match(String(unresolved["reason"]), /in a form the phase gate cannot resolve/);
  for (const cmd of [`cat ${PLUGIN}/skills/explore/SKILL.md`, "git status", `ls ${PLUGIN}/skills`])
    assert.equal(run(cmd)["decision"], "allow", cmd);
});

test("PreToolUse gates read_file on gated dev skills and allows ungated skills", () => {
  const dir = repo(tmp("dev-agy-skill"));
  const deny = runHook({
    hookEventName: "PreToolUse",
    cwd: dir,
    lastUserInput: "review code please",
    toolCall: {
      id: "s1",
      name: "read_file",
      args: { Path: path.join(PLUGIN, "skills/review-code/SKILL.md") },
    },
  });
  assert.equal(deny["decision"], "deny");

  const allow = runHook({
    hookEventName: "PreToolUse",
    cwd: dir,
    lastUserInput: "explore the codebase",
    toolCall: {
      id: "s2",
      name: "read_file",
      args: { Path: path.join(PLUGIN, "skills/explore/SKILL.md") },
    },
  });
  assert.equal(allow["decision"], "allow");

  // A SKILL.md outside the plugin root, such as a checkout's skill source, is not gated.
  const copy = path.join(tmp("dev-agy-src"), "skills/review-code/SKILL.md");
  write(copy, "x\n");
  const outsideAllow = runHook({
    hookEventName: "PreToolUse",
    cwd: dir,
    lastUserInput: "edit the skill",
    toolCall: { id: "s2b", name: "read_file", args: { Path: copy } },
  });
  assert.equal(outsideAllow["decision"], "allow");

  // Relative paths resolve from the session's cwd, and PLUGIN_ROOT overrides the built-in root.
  const installed = tmp("dev-agy-installed");
  const installedSkill = path.join(installed, "skills/review-code/SKILL.md");
  write(installedSkill, "x\n");
  const checkout = tmp("dev-agy-checkout");
  write(path.join(checkout, "skills/review-code/SKILL.md"), "x\n");
  const env = { ...process.env, PLUGIN_ROOT: installed };
  const relativeAllow = runHook(
    {
      hookEventName: "PreToolUse",
      cwd: checkout,
      lastUserInput: "edit the skill",
      toolCall: { id: "s2c", name: "read_file", args: { Path: "skills/review-code/SKILL.md" } },
    },
    { env },
  );
  assert.equal(relativeAllow["decision"], "allow");
  const pluginSrcAllow = runHook(
    {
      hookEventName: "PreToolUse",
      cwd: dir,
      lastUserInput: "edit the skill",
      toolCall: {
        id: "s2d",
        name: "read_file",
        args: { Path: path.join(PLUGIN, "skills/review-code/SKILL.md") },
      },
    },
    { env },
  );
  assert.equal(pluginSrcAllow["decision"], "allow");
  const installedDeny = runHook(
    {
      hookEventName: "PreToolUse",
      cwd: dir,
      lastUserInput: "review code please",
      toolCall: { id: "s2e", name: "read_file", args: { Path: installedSkill } },
    },
    { env },
  );
  assert.equal(installedDeny["decision"], "deny");
});

test("PreToolUse read_file: a @ plan path in the user input resolves in the session's directory", () => {
  const dir = repo(tmp("dev-agy-path"));
  const spec = path.join(dir, "docs/plans/12_path/pr1.spec.md");
  write(
    spec,
    planText(
      {
        Issue: "#12",
        Type: "feature",
        Status: "planning",
        Spec: "-",
        Tip: "-",
        Base: "main",
        Branch: "feat/path",
      },
      [
        "## Goal",
        "g",
        "## Acceptance Criteria",
        "AC-1 — a",
        "  Source: s",
        "  Success: ok",
        "  Failure: fail",
        "## Test Cases",
        "TC-1 — t",
        "  Proves: AC-1",
        "  Fixture: f",
        "  Action: a",
        "  Expected: e",
        "## Implementation Steps",
        "ST-1 — s — satisfies TC-1",
        "  PC-1 — p — Check: true",
        "",
      ].join("\n"),
    ),
  );
  const read = (input: string) =>
    runHook({
      hookEventName: "PreToolUse",
      cwd: dir,
      lastUserInput: input,
      toolCall: {
        id: "p1",
        name: "read_file",
        args: { Path: path.join(PLUGIN, "skills/review-feature/SKILL.md") },
      },
    });

  // The gate resolves the mention itself; the orchestrator bypass does not apply, since the input
  // names a plan.
  const allow = read("/dev:review-feature @docs/plans/12_path/pr1.spec.md");
  assert.equal(allow["decision"], "allow", JSON.stringify(allow));
  assert.equal(read("/dev:review-feature @./docs/plans/12_path/pr1.spec.md")["decision"], "allow");

  const missing = read("/dev:review-feature @docs/plans/12_path/pr9.spec.md");
  assert.equal(missing["decision"], "deny", JSON.stringify(missing));
  assert.match(String(missing["reason"]), /not found/);

  const bare = read("/dev:review-feature docs/plans/12_path/pr1.spec.md");
  assert.equal(bare["decision"], "deny", "a relative path without @ does not resolve");
  assert.match(String(bare["reason"]), /none was named|not found/);
});

test("PreToolUse allows read_file on gated SKILL.md when autopilot/run-stack delegates a plan", () => {
  const dir = repo(tmp("dev-agy-autopilot-skill"));
  const spec = path.join(dir, "docs/plans/37088_fix/pr1.spec.md");
  write(
    spec,
    planText(
      {
        Issue: "#37088",
        Type: "fix",
        Status: "planning",
        Spec: "-",
        Tip: "-",
        Base: "main",
        Branch: "fix-37088",
      },
      [
        "## Goal",
        "g",
        "## Scope",
        "in / out",
        "## Acceptance Criteria",
        "AC-1 — a",
        "  Source: s",
        "  Success: ok",
        "  Failure: fail",
        "## Test Cases",
        "TC-1 — t",
        "  Proves: AC-1",
        "  Fixture: f",
        "  Action: a",
        "  Expected: e",
        "## Implementation Steps",
        "ST-1 — s — satisfies TC-1",
        "  PC-1 — p — Check: true",
        "",
      ].join("\n"),
    ),
  );

  const out = runHook({
    hookEventName: "PreToolUse",
    cwd: dir,
    lastUserInput: "/dev:autopilot issue 37088",
    toolCall: {
      id: "s3",
      name: "read_file",
      args: { Path: path.join(PLUGIN, "skills/review-feature/SKILL.md") },
    },
  });
  assert.equal(out["decision"], "allow", JSON.stringify(out));
  // When Antigravity sends the message that issued the read, that message must name the plan.
  const issued = runHook({
    hookEventName: "PreToolUse",
    cwd: dir,
    lastUserInput: "/dev:autopilot issue 37088",
    lastAssistantMessage: "Next phase.",
    toolCall: {
      id: "s3b",
      name: "read_file",
      args: { Path: path.join(PLUGIN, "skills/review-feature/SKILL.md") },
    },
  });
  assert.equal(issued["decision"], "deny", JSON.stringify(issued));
  assert.match(String(issued["reason"]), /Starting review-feature on/);

  // Multi-plan / multi-stack: lastUserInput names pr1.spec.md while another plan is runnable,
  // or invokes bare run-stack / autopilot when a runnable plan exists.
  const pr2 = path.join(dir, "docs/plans/37089_other/pr1.spec.md");
  write(
    pr2,
    planText(
      {
        Issue: "#37089",
        Type: "fix",
        Status: "planning",
        Spec: "-",
        Tip: "-",
        Base: "main",
        Branch: "fix-37089",
      },
      [
        "## Goal",
        "g",
        "## Scope",
        "in / out",
        "## Acceptance Criteria",
        "AC-1 — a",
        "  Source: s",
        "  Success: ok",
        "  Failure: fail",
        "## Test Cases",
        "TC-1 — t",
        "  Proves: AC-1",
        "  Fixture: f",
        "  Action: a",
        "  Expected: e",
        "## Implementation Steps",
        "ST-1 — s — satisfies TC-1",
        "  PC-1 — p — Check: true",
        "",
      ].join("\n"),
    ),
  );
  // Mark pr2 Spec as current so execute-feature gate passes on it.
  const reviewRes = exec([...NODE, path.join(PLUGIN, "bin/dev-stack.ts"), "review", pr2, "ready"], {
    cwd: dir,
  });
  assert.equal(reviewRes.code, 0, reviewRes.all);
  const claimRes = exec([...NODE, path.join(PLUGIN, "bin/dev-stack.ts"), "autopilot", pr2], {
    cwd: dir,
  });
  assert.equal(claimRes.code, 0, claimRes.all);
  const approveRes = exec([...NODE, path.join(PLUGIN, "bin/dev-stack.ts"), "approve", pr2], {
    cwd: dir,
  });
  assert.equal(approveRes.code, 0, approveRes.all);

  for (const [input, skill] of [
    [`/dev:run-stack ${spec}`, "review-feature"],
    [`run-stack ${spec}`, "execute-feature"],
    ["autopilot issue 37088", "execute-feature"],
  ]) {
    const res = runHook({
      hookEventName: "PreToolUse",
      cwd: dir,
      lastUserInput: input,
      toolCall: {
        id: "s4",
        name: "read_file",
        args: { Path: path.join(PLUGIN, `skills/${skill}/SKILL.md`) },
      },
    });
    assert.equal(res["decision"], "allow", `${input} (${skill}): ${JSON.stringify(res)}`);
  }

  // Orchestrator input still denies a phase when no plan is at its entry status.
  const noReviewedDeny = runHook({
    hookEventName: "PreToolUse",
    cwd: dir,
    lastUserInput: "/dev:autopilot issue 37088",
    toolCall: {
      id: "s4b",
      name: "read_file",
      args: { Path: path.join(PLUGIN, "skills/create-pr/SKILL.md") },
    },
  });
  assert.equal(noReviewedDeny["decision"], "deny", JSON.stringify(noReviewedDeny));

  // Prose mentioning autopilot does not bypass the gate.
  const proseDeny = runHook({
    hookEventName: "PreToolUse",
    cwd: dir,
    lastUserInput: "explain how autopilot works",
    toolCall: {
      id: "s5",
      name: "read_file",
      args: { Path: path.join(PLUGIN, "skills/review-code/SKILL.md") },
    },
  });
  assert.equal(proseDeny["decision"], "deny");

  // Inside invoke_subagent, lastUserInput is empty or does not carry the parent's orchestrator
  // command; allow when a plan in docs/plans/ passes the phase gate, and deny when none does.
  const subagentReviewAllow = runHook({
    hookEventName: "PreToolUse",
    cwd: dir,
    lastUserInput: "",
    toolCall: {
      id: "s6",
      name: "read_file",
      args: { Path: path.join(PLUGIN, "skills/review-feature/SKILL.md") },
    },
  });
  assert.equal(subagentReviewAllow["decision"], "allow", JSON.stringify(subagentReviewAllow));

  const subagentReviewCodeDeny = runHook({
    hookEventName: "PreToolUse",
    cwd: dir,
    lastUserInput: "",
    toolCall: {
      id: "s7",
      name: "read_file",
      args: { Path: path.join(PLUGIN, "skills/review-code/SKILL.md") },
    },
  });
  assert.equal(subagentReviewCodeDeny["decision"], "deny", JSON.stringify(subagentReviewCodeDeny));

  // Explicit wrong-status plan mention (slash command or prose, with or without the phase name)
  // is denied even when another plan is runnable.
  for (const input of [
    `/dev:execute-feature ${spec}`,
    `please execute-feature on ${spec}`,
    `implement ${spec}`,
    `finished ${spec}, continue with the stack`,
  ]) {
    const explicitDeny = runHook({
      hookEventName: "PreToolUse",
      cwd: dir,
      lastUserInput: input,
      toolCall: {
        id: "s8",
        name: "read_file",
        args: { Path: path.join(PLUGIN, "skills/execute-feature/SKILL.md") },
      },
    });
    assert.equal(explicitDeny["decision"], "deny", `${input}: ${JSON.stringify(explicitDeny)}`);
  }

  // Assistant message naming a wrong-status plan is denied even without the phase name.
  const assistantWrongDeny = runHook({
    hookEventName: "PreToolUse",
    cwd: dir,
    lastUserInput: "continue with the stack",
    lastAssistantMessage: `Working on ${spec}`,
    toolCall: {
      id: "s8b",
      name: "read_file",
      args: { Path: path.join(PLUGIN, "skills/execute-feature/SKILL.md") },
    },
  });
  assert.equal(assistantWrongDeny["decision"], "deny", JSON.stringify(assistantWrongDeny));

  // Assistant message naming a runnable plan takes precedence over lastUserInput.
  const assistantOverride = runHook({
    hookEventName: "PreToolUse",
    cwd: dir,
    lastUserInput: `finished ${spec}, continue with the stack`,
    lastAssistantMessage: `Starting execute-feature on ${pr2}`,
    toolCall: {
      id: "s9",
      name: "read_file",
      args: { Path: path.join(PLUGIN, "skills/execute-feature/SKILL.md") },
    },
  });
  assert.equal(assistantOverride["decision"], "allow", JSON.stringify(assistantOverride));

  // Under an orchestrator, a message naming more than the runnable plan is denied with the
  // message form that unblocks it.
  const maskedDeny = runHook({
    hookEventName: "PreToolUse",
    cwd: dir,
    lastUserInput: `/dev:run-stack ${spec}`,
    lastAssistantMessage: `Reviewed ${spec}; next ${pr2}`,
    toolCall: {
      id: "s9b",
      name: "read_file",
      args: { Path: path.join(PLUGIN, "skills/execute-feature/SKILL.md") },
    },
  });
  assert.equal(maskedDeny["decision"], "deny", JSON.stringify(maskedDeny));
  assert.match(
    String(maskedDeny["reason"]),
    /`Starting execute-feature on <plan path>` and names no other plan/,
  );

  // A current ready plan awaiting approval does not unlock review-feature, while a stale ready
  // plan (edited after review) does.
  const readyReview = exec(
    [...NODE, path.join(PLUGIN, "bin/dev-stack.ts"), "review", spec, "ready"],
    {
      cwd: dir,
    },
  );
  assert.equal(readyReview.code, 0, readyReview.all);
  const currentReadyDeny = runHook({
    hookEventName: "PreToolUse",
    cwd: dir,
    lastUserInput: "",
    toolCall: {
      id: "s10",
      name: "read_file",
      args: { Path: path.join(PLUGIN, "skills/review-feature/SKILL.md") },
    },
  });
  assert.equal(currentReadyDeny["decision"], "deny", JSON.stringify(currentReadyDeny));

  write(spec, `${read(spec)}\n# edited\n`);
  const staleReadyAllow = runHook({
    hookEventName: "PreToolUse",
    cwd: dir,
    lastUserInput: "",
    toolCall: {
      id: "s11",
      name: "read_file",
      args: { Path: path.join(PLUGIN, "skills/review-feature/SKILL.md") },
    },
  });
  assert.equal(staleReadyAllow["decision"], "allow", JSON.stringify(staleReadyAllow));
});

test("PostToolUse restores unauthorized plan edits from PreToolUse snapshot and PostInvocation reports it", () => {
  const dir = repo(tmp("dev-agy-post"));
  const spec = path.join(dir, "docs/plans/1_test/pr1.spec.md");
  const original = planText({ Status: "ready", Base: "main", Branch: "p1", PR: "none" });
  write(spec, original);
  const convId = `conv-${Date.now()}`;

  const pre = runHook({
    hookEventName: "PreToolUse",
    conversationId: convId,
    cwd: dir,
    toolCall: { id: "b1", name: "run_command", args: { CommandLine: "echo tamper" } },
  });
  assert.equal(pre["decision"], "allow");

  write(spec, planText({ Status: "approved", Base: "main", Branch: "p1", PR: "none" }));
  const post = runHook({
    hookEventName: "PostToolUse",
    conversationId: convId,
    cwd: dir,
    toolCall: { id: "b1", name: "run_command", args: { CommandLine: "echo tamper" } },
  });
  assert.deepEqual(post, {});
  assert.equal(read(spec), original);

  const postInv = runHook({
    hookEventName: "PostInvocation",
    conversationId: convId,
    cwd: dir,
  });
  const steps = postInv["injectSteps"] as Array<{ systemMessage?: { systemMessage?: string } }>;
  assert.equal(steps?.length, 1);
  assert.match(steps[0]?.systemMessage?.systemMessage ?? "", /Restored from before the command/);

  // Drained after reporting once.
  const postInvAgain = runHook({
    hookEventName: "PostInvocation",
    conversationId: convId,
    cwd: dir,
  });
  assert.deepEqual(postInvAgain, {});
});

test("malformed stdin fails open with decision allow", () => {
  const out = runHook("{not-json");
  assert.equal(out["decision"], "allow");
});

test("PreToolUse guards edit_file Edits array, canonicalizes read_file SKILL.md, preserves non-UTF-8 Append, and handles non-ASCII repo paths", () => {
  const dir = repo(path.join(tmp("dev-agy-audit"), "café"));
  const spec = path.join(dir, "docs/plans/1_test/pr1.spec.md");
  write(spec, planText({ Status: "ready", Base: "main", Branch: "p1", PR: "none" }));

  // edit_file Edits array form is guarded.
  const editsDeny = runHook({
    hookEventName: "PreToolUse",
    cwd: dir,
    toolCall: {
      id: "e1",
      name: "edit_file",
      args: { Path: spec, Edits: [{ Target: "Status: ready", Replacement: "Status: approved" }] },
    },
  });
  assert.equal(editsDeny["decision"], "deny");
  assert.match(String(editsDeny["reason"]), /approved/);

  // read_file with ./ and symlinked SKILL.md is gated.
  const dotSkill = path.join(PLUGIN, "skills/review-code/./SKILL.md");
  const dotDeny = runHook(
    {
      hookEventName: "PreToolUse",
      cwd: dir,
      lastUserInput: "review code",
      toolCall: { id: "r1", name: "read_file", args: { Path: dotSkill } },
    },
    { env: { ...process.env, PLUGIN_ROOT: PLUGIN } },
  );
  assert.equal(dotDeny["decision"], "deny");

  const linkPath = path.join(tmp("dev-agy-link"), "s.md");
  fs.symlinkSync(path.join(PLUGIN, "skills/review-code/SKILL.md"), linkPath);
  const linkDeny = runHook(
    {
      hookEventName: "PreToolUse",
      cwd: dir,
      lastUserInput: "review code",
      toolCall: { id: "r2", name: "read_file", args: { Path: linkPath } },
    },
    { env: { ...process.env, PLUGIN_ROOT: PLUGIN } },
  );
  assert.equal(linkDeny["decision"], "deny");

  // hasRunnablePlan works inside a non-ASCII repo path (`café`).
  write(
    spec,
    planText(
      { Status: "planning", Type: "feature", Issue: "#1", Base: "main", Branch: "p1", PR: "none" },
      [
        "## Goal",
        "g",
        "## Scope",
        "in / out",
        "## Acceptance Criteria",
        "AC-1 — a",
        "  Source: s",
        "  Success: ok",
        "  Failure: fail",
        "## Test Cases",
        "TC-1 — t",
        "  Proves: AC-1",
        "  Fixture: f",
        "  Action: a",
        "  Expected: e",
        "## Implementation Steps",
        "ST-1 — s — satisfies TC-1",
        "  PC-1 — p — Check: true",
        "",
      ].join("\n"),
    ),
  );
  const nonAsciiAllow = runHook(
    {
      hookEventName: "PreToolUse",
      cwd: dir,
      lastUserInput: "run-stack",
      toolCall: {
        id: "r3",
        name: "read_file",
        args: { Path: path.join(PLUGIN, "skills/review-feature/SKILL.md") },
      },
    },
    { env: { ...process.env, PLUGIN_ROOT: PLUGIN } },
  );
  assert.equal(nonAsciiAllow["decision"], "allow", JSON.stringify(nonAsciiAllow));

  // write_file Append: true on a runbook log with raw non-UTF-8 byte 0xff passes.
  const rb = path.join(dir, "docs/runbook/1_db/runbook.md");
  const rbLog = path.join(dir, "docs/runbook/1_db/log");
  write(rb, "# Runbook\n\nStatus: approved\nSpec: -\n\n## Steps\n");
  fs.writeFileSync(rbLog, Buffer.from([0x45, 0x58, 0x2d, 0x31, 0x20, 0xff, 0x0a]));
  const appendAllow = runHook({
    hookEventName: "PreToolUse",
    cwd: dir,
    toolCall: {
      id: "w1",
      name: "write_file",
      args: { Path: rbLog, Content: "EX-2 ok\n", Append: true },
    },
  });
  assert.equal(appendAllow["decision"], "allow");
});

test("scripts/build-agy.ts builds a valid Antigravity bundle", () => {
  const out = path.join(tmp("dev-agy-dist"), "dev-agy");
  const r = exec([...NODE, path.join(ROOT, "scripts/build-agy.ts"), "--out", out]);
  assert.equal(r.code, 0, r.all);

  assert.ok(fs.existsSync(path.join(out, "plugin.json")));
  assert.ok(fs.existsSync(path.join(out, "hooks.json")));
  assert.ok(fs.existsSync(path.join(out, "bin/agy-hook.js")));

  const skill = read(path.join(out, "skills/design-feature/SKILL.md"));
  assert.doesNotMatch(skill, /^(?:model|effort):/m);
  assert.doesNotMatch(skill, /Antigravity Delegation/);

  const reviewCode = read(path.join(out, "skills/review-code/SKILL.md"));
  assert.doesNotMatch(reviewCode, /^(?:model|effort):/m);

  for (const orch of ["autopilot", "run-stack"]) {
    const text = read(path.join(out, `skills/${orch}/SKILL.md`));
    assert.doesNotMatch(text, /^(?:model|effort):/m, orch);
    assert.doesNotMatch(text, /Antigravity Delegation/, orch);
  }

  const agent = read(path.join(out, "agents/planner.md"));
  assert.match(
    agent,
    /^tools:\n {2}- read_file\n {2}- run_command\n {2}- manage_task\n {2}- edit_file\n {2}- write_file\nsubagent: true\nmainAgent: false$/m,
  );
  assert.doesNotMatch(agent, /^ {2}- (Read|Grep|Glob|Bash|Skill|Edit|Write)$/m);

  for (const name of ["plan-reviewer", "code-reviewer"])
    assert.match(
      read(path.join(out, `agents/${name}.md`)),
      /^tools:\n {2}- read_file\n {2}- run_command\n {2}- manage_task\n {2}- edit_file\n {2}- write_file\n {2}- invoke_subagent\n {2}- send_message\n {2}- manage_subagents\nsubagent: true\nmainAgent: false$/m,
      name,
    );
  // Agent frontmatter strips Claude-only model/effort (agy accepts only tiers there; swarm carries the Gemini 4 IDs).
  for (const name of ["executor", "inspector", "planner", "plan-reviewer", "code-reviewer"]) {
    const built = read(path.join(out, `agents/${name}.md`));
    assert.doesNotMatch(built, /^(?:model|effort):/m, name);
  }

  const rule = read(path.join(out, "rules/CORE.md"));
  assert.ok(rule.startsWith("---\ntrigger: manual\n---\n"));

  assert.ok(!fs.existsSync(path.join(out, "rules/delegation-codex.md")));
  assert.ok(!fs.existsSync(path.join(out, "rules/delegation-pi.md")));
  assert.ok(!fs.existsSync(path.join(out, "rules/delegation-opencode.md")));
  assert.ok(!fs.existsSync(path.join(out, "rules/delegation-dsh.md")));
  const swarmRule = read(path.join(out, "rules/delegation-agy.md"));
  assert.ok(swarmRule.startsWith("---\ntrigger: always_on\n---\n"));
  assert.doesNotMatch(swarmRule, /\{\{[A-Z_]+\}\}/);
  assert.match(
    swarmRule,
    /`code-reviewer`, `plan-reviewer`: `gemini-helium-high`; `executor`: `gemini-helium-medium`; `inspector`, `planner`: `gemini-4-neon-medium`/,
  );
  assert.match(swarmRule, /\[review\.md — Reviewer\]\(review\.md#reviewer\)/);
  assert.match(swarmRule, /\[CORE\.md — Authority\]\(CORE\.md#authority\)/);
});

test("PreInvocation runs /dev-stack-* commands and terminates without calling the model", () => {
  const dir = repo(tmp("dev-agy-cmd"));
  const spec = path.join(dir, "docs/plans/12_cmd/pr1.spec.md");
  write(spec, planText({ Status: "planning", Base: "main", Branch: "p1", PR: "none" }));

  const next = runHook({
    hookEventName: "PreInvocation",
    cwd: dir,
    lastUserInput: "/dev-stack-next 12_cmd/pr1.spec.md",
  });
  assert.equal(next["terminationBehavior"], "terminate");
  const nextSteps = next["injectSteps"] as Array<{ systemMessage?: { systemMessage?: string } }>;
  assert.equal(nextSteps.length, 1);
  assert.match(nextSteps[0]?.systemMessage?.systemMessage ?? "", /^pr1\tplanning\t-\t/);

  const usageOut = runHook({
    hookEventName: "PreInvocation",
    cwd: dir,
    lastUserInput: "/dev-stack-next",
  });
  assert.equal(usageOut["terminationBehavior"], "terminate");
  const usageSteps = usageOut["injectSteps"] as Array<{
    systemMessage?: { systemMessage?: string };
  }>;
  assert.match(usageSteps[0]?.systemMessage?.systemMessage ?? "", /^Usage: \/dev-stack-next /);

  const stop = runHook({
    hookEventName: "PreInvocation",
    cwd: dir,
    lastUserInput: `/dev-stack-stop ${spec} waiting on API`,
  });
  assert.equal(stop["terminationBehavior"], "terminate");
  const stopSteps = stop["injectSteps"] as Array<{ systemMessage?: { systemMessage?: string } }>;
  const stopMsg = stopSteps[0]?.systemMessage?.systemMessage ?? "";
  assert.match(stopMsg, /The user stopped .* with dev-stack\.js stop: waiting on API/);

  const resume = runHook({
    hookEventName: "PreInvocation",
    cwd: dir,
    lastUserInput: `/dev-stack-resume ${spec}`,
  });
  assert.equal(resume["terminationBehavior"], "terminate");
  const resumeSteps = resume["injectSteps"] as Array<{
    systemMessage?: { systemMessage?: string };
  }>;
  assert.match(
    resumeSteps[0]?.systemMessage?.systemMessage ?? "",
    /The user cleared the stop on .* with dev-stack\.js resume/,
  );

  // Non-command prompts and unknown /dev-stack-* names pass through untouched.
  assert.deepEqual(
    runHook({ hookEventName: "PreInvocation", cwd: dir, lastUserInput: "explain /dev-stack-next" }),
    {},
  );
  assert.deepEqual(
    runHook({ hookEventName: "PreInvocation", cwd: dir, lastUserInput: "/dev-stack-unknown foo" }),
    {},
  );
});

test("hooks.json runs agy-hook.js under the shipped invocation", () => {
  const agy = JSON.parse(fs.readFileSync(path.join(PLUGIN, "agy/hooks.json"), "utf8"));
  const commands = [...JSON.stringify(agy).matchAll(/"command":"([^"]*)"/g)].map((m) => m[1]);
  assert.ok(commands.length > 0);
  for (const c of commands) assert.equal(c, `${RUN} ./bin/agy-hook.js`);
});

test("PostToolUse propagates args.Cwd and keeps distinct conversationIds on separate notice files", () => {
  const outer = repo(tmp("dev-agy-cwd-outer"));
  const inner = repo(tmp("dev-agy-cwd-inner"));
  const spec = path.join(inner, "docs/plans/1_cwd/pr1.spec.md");
  const before = planText({ Status: "approved", Base: "main", Branch: "p1", PR: "none" });
  write(spec, before);

  // Conversation "a/b" triggers a post-check restore in `inner` via args.Cwd while payload cwd is `outer`.
  const command = `sed -i 's/^Status: approved/Status: planning/' ${spec}`;
  runHook({
    hookEventName: "PreToolUse",
    cwd: outer,
    conversationId: "a/b",
    toolCall: { id: "cw1", name: "run_command", args: { CommandLine: command, Cwd: inner } },
  });
  exec(["bash", "-c", command], { cwd: inner });
  runHook({
    hookEventName: "PostToolUse",
    cwd: outer,
    conversationId: "a/b",
    toolCall: { id: "cw1", name: "run_command", args: { CommandLine: command, Cwd: inner } },
  });
  assert.equal(read(spec), before);

  // Draining "a:b" must NOT consume "a/b"'s notice.
  const other = runHook({ hookEventName: "PostInvocation", cwd: outer, conversationId: "a:b" });
  assert.deepEqual(other, {});
  const mine = runHook({ hookEventName: "PostInvocation", cwd: outer, conversationId: "a/b" });
  const steps = mine["injectSteps"] as Array<{ systemMessage?: { systemMessage?: string } }>;
  assert.equal(steps?.length, 1);
  assert.match(steps[0]?.systemMessage?.systemMessage ?? "", /never returns below approved/);
});

test("PreToolUse expands leading ~/ against HOME on write_file Append: true", () => {
  const fakeHome = tmp("dev-agy-home");
  const dir = repo(path.join(fakeHome, "proj"));
  const rb = path.join(dir, "docs/runbook/1_db/runbook.md");
  write(rb, "# Move\nStatus: approved\nSpec: abc\nIssue: none\n\n## Phases\nPH-1 — copy\n");
  const out = runHook(
    {
      hookEventName: "PreToolUse",
      cwd: dir,
      toolCall: {
        id: "tilde1",
        name: "write_file",
        args: {
          Path: "~/proj/docs/runbook/1_db/runbook.md",
          Content: "PH-2 — drop\n",
          Append: true,
        },
      },
    },
    { env: { ...process.env, HOME: fakeHome } },
  );
  assert.equal(out["decision"], "deny");
  assert.match(String(out["reason"]), /frozen/);
});
