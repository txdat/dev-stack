// The process adapters' fail-closed side (AGENTS.md#code): a phase gate that fails denies the call.
// Every Git call throws inside the hook process, through a preload, so the error comes from the
// real check. The record guard reads files without Git; gate.test.ts covers its fail-open side.

import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { checkCall } from "../plugins/dev/core/adapter.ts";
import { b } from "../plugins/dev/core/bytes.ts";
import { exec, git, NODE, PLUGIN, tmp, write } from "./helpers.ts";

const PRELOAD = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures/spawn-throws.ts");
const CWD = tmp("adapter-crash");
git(CWD, "init", "-q", "-b", "feat/x");
write(`${CWD}/README.md`, "seed\n");
git(CWD, "add", "README.md");
git(CWD, "commit", "-qm", "seed");
const header = (status: string) =>
  `# X\nStatus: ${status}\nSpec: -\nTip: -\nType: feature\nBase: main\nBranch: feat/y\nIssue: #1\n\n## Goal\nX.\n`;
// A plan the phase gate reads through Git.
const PLAN = "docs/plans/1_x/pr1.spec.md";
write(`${CWD}/${PLAN}`, header("approved"));

const hook = (name: string, payload: unknown) =>
  exec([...NODE, "--import", PRELOAD, path.join(PLUGIN, "bin", `${name}.ts`)], {
    cwd: CWD,
    env: { ...process.env, PLUGIN_ROOT: PLUGIN },
    input: JSON.stringify(payload),
  });

test("bin/hook.ts: a phase gate that fails denies the call", () => {
  const phase = hook("hook", {
    hook_event_name: "PreToolUse",
    tool_name: "Skill",
    tool_input: { skill: "dev:execute-feature", args: PLAN },
  });
  assert.equal(phase.code, 0, phase.all);
  assert.match(phase.out, /"deny"/);
  assert.match(phase.out, /failed \(boom\)/);
});

test("bin/agy-hook.ts: a phase gate that fails denies the call", () => {
  const base = {
    hookEventName: "PreToolUse",
    cwd: CWD,
    lastUserInput: `Starting execute-feature on ${PLAN}`,
  };
  const phase = hook("agy-hook", {
    ...base,
    toolCall: {
      name: "read_file",
      args: { Path: path.join(PLUGIN, "skills/execute-feature/SKILL.md") },
    },
  });
  assert.equal(phase.code, 0, phase.all);
  assert.match(phase.out, /"deny"/);
  assert.match(phase.out, /failed \(boom\)/);

  // A throw inside shellSkillRead while mapping run_command must also fail closed (deny).
  const resolveThrows = path.join(CWD, "resolve-throws.mjs");
  write(
    resolveThrows,
    'import path from "node:path";\n' +
      'import { syncBuiltinESMExports } from "node:module";\n' +
      "const orig = path.resolve;\n" +
      'path.resolve = (...a) => { if (a.some((s) => String(s).includes("BOOM_SKILL"))) throw new Error("resolve-boom"); return orig(...a); };\n' +
      "syncBuiltinESMExports();\n",
  );
  const shellCrash = exec(
    [...NODE, "--import", resolveThrows, path.join(PLUGIN, "bin/agy-hook.ts")],
    {
      cwd: CWD,
      env: { ...process.env, PLUGIN_ROOT: PLUGIN },
      input: JSON.stringify({
        ...base,
        toolCall: {
          name: "run_command",
          args: { CommandLine: "cat BOOM_SKILL/SKILL.md" },
        },
      }),
    },
  );
  assert.equal(shellCrash.code, 0, shellCrash.all);
  assert.match(shellCrash.out, /"deny"/);
  assert.match(shellCrash.out, /failed \(resolve-boom\)/);
});

test("bin/codex-hook.ts: a phase gate that fails denies the call", () => {
  const base = {
    session_id: "s",
    turn_id: "t",
    transcript_path: null,
    cwd: CWD,
    model: "gpt",
    permission_mode: "default",
  };
  const phase = hook("codex-hook", {
    ...base,
    hook_event_name: "UserPromptSubmit",
    prompt: `$dev:execute-feature ${PLAN}`,
  });
  assert.equal(phase.code, 0, phase.all);
  assert.match(phase.out, /"block"/);
  assert.match(phase.out, /failed \(boom\)/);
});

test("core/adapter.ts checkCall: a phase call that throws blocks; a guard call returns its error", () => {
  // An env whose reads throw fails inside the check, as gate.test.ts's crash case does.
  const env = new Proxy(
    {},
    {
      get: () => {
        throw new Error("boom");
      },
    },
  );
  const ctx = { cwd: b(CWD), env };
  const phase = checkCall({ tool_input: { skill: "dev:execute-feature", args: PLAN } }, ctx);
  assert.ok(
    phase !== undefined && "block" in phase && phase.block.includes("boom"),
    JSON.stringify(phase),
  );
  const guard = checkCall(
    {
      hook_event_name: "PreToolUse",
      tool_name: "Bash",
      tool_use_id: "crash0",
      tool_input: { command: "true" },
    },
    ctx,
  );
  assert.deepEqual(guard, { error: "boom" });
});

test("bin/hook.ts: a protected-branch guard that fails passes the call with exit 1, never silently", () => {
  const r = hook("hook", {
    hook_event_name: "PreToolUse",
    tool_name: "Bash",
    tool_use_id: "g1",
    tool_input: { command: "git commit -m x" },
  });
  assert.deepEqual([r.code, r.out], [1, ""], r.all);
  assert.match(r.err, /boom/);
});

test("serialCheck throwing never skips recordGuard or skillRead in hook.ts, agy-hook.ts, and codex-hook.ts", () => {
  const serialThrows = path.join(CWD, "serial-throws.mjs");
  write(
    serialThrows,
    "const orig = Array.prototype.includes;\n" +
      'Array.prototype.includes = function (v, from) { if (v === "--version") throw new Error("serial-boom"); return orig.call(this, v, from); };\n',
  );
  const runWith = (name: string, payload: unknown) =>
    exec([...NODE, "--import", serialThrows, path.join(PLUGIN, "bin", `${name}.ts`)], {
      cwd: CWD,
      env: { ...process.env, PLUGIN_ROOT: PLUGIN },
      input: JSON.stringify(payload),
    });

  // bin/hook.ts: serialCheck throws, still reaches recordGuard and denies `dev-stack.js resume`.
  const h = runWith("hook", {
    hook_event_name: "PreToolUse",
    tool_name: "Bash",
    tool_use_id: "sc1",
    tool_input: { command: `npx jest && node bin/dev-stack.js resume ${PLAN}` },
  });
  assert.equal(h.code, 0, h.all);
  assert.match(h.err, /serial-boom/);
  assert.match(h.out, /"deny"/);
  assert.match(h.out, /user's alone/);

  // bin/codex-hook.ts: serialCheck throws, still reaches recordGuard and denies.
  const c = runWith("codex-hook", {
    session_id: "s",
    turn_id: "t",
    transcript_path: null,
    cwd: CWD,
    model: "gpt",
    permission_mode: "default",
    hook_event_name: "PreToolUse",
    tool_name: "Bash",
    tool_use_id: "sc2",
    tool_input: { command: `npx jest && node bin/dev-stack.js resume ${PLAN}` },
  });
  assert.equal(c.code, 0, c.all);
  assert.match(c.err, /serial-boom/);
  assert.match(c.out, /"deny"/);
  assert.match(c.out, /user's alone/);

  // bin/agy-hook.ts: serialCheck throws on a Bash call mapped from run_command, warns and allows.
  const a = runWith("agy-hook", {
    hookEventName: "PreToolUse",
    cwd: CWD,
    toolCall: { id: "sc3", name: "run_command", args: { CommandLine: "npx jest" } },
  });
  assert.equal(a.code, 0, a.all);
  assert.match(a.err, /serial-boom/);
  assert.match(a.out, /"allow"/);
});
