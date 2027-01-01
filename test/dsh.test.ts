import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import type {
  Agent,
  CommandDefinition,
  DshContext,
  PreStepDecision,
  PromptSection,
  SkillRegistration,
  UserMessage,
} from "../plugins/dev/dsh/api.ts";
import { messageText } from "../plugins/dev/dsh/api.ts";
import { gatedPhase, planText, toolCall, typedPhase } from "../plugins/dev/dsh/gate.ts";
import { apply } from "../plugins/dev/dsh/index.ts";
import { planText as planFixture, repo, tmp, write } from "./helpers.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const PLUGIN = path.join(ROOT, "plugins/dev");

type Handler = (...args: never[]) => unknown;

/** A Host context that records what `apply` registers and keeps its listeners by event name. */
const host = (cwd = ROOT) => {
  const sections: PromptSection[] = [];
  const skills: SkillRegistration[] = [];
  const commands: CommandDefinition[] = [];
  const handlers = new Map<string, Handler>();
  const ctx = {
    on: (event: string, handler: Handler) => {
      handlers.set(event, handler);
      return () => {};
    },
    systemPrompt: {
      section: (section: PromptSection) => {
        sections.push(section);
        return () => {};
      },
    },
    skills: {
      register: (skill: SkillRegistration) => {
        skills.push(skill);
        return () => {};
      },
    },
    commands: {
      register: (command: CommandDefinition) => {
        commands.push(command);
        return () => {};
      },
    },
    workingDirectory: { get: () => cwd },
  } as unknown as DshContext;
  return { ctx, sections, skills, commands, handlers };
};

const agent = (injected: UserMessage[] = []): Agent => ({
  session: { header: { cwd: ROOT } },
  whenIdle: async () => {},
  inject: (message) => {
    injected.push(message);
  },
});

const listener = (handlers: Map<string, Handler>, event: string) => {
  const found = handlers.get(event);
  assert.ok(found !== undefined, `no ${event} listener`);
  return found as unknown as (...args: unknown[]) => Promise<unknown>;
};

const SKILLS = [
  "autopilot",
  "autopilot-design",
  "create-issue",
  "create-pr",
  "create-qa-checklist",
  "design-feature",
  "design-infra",
  "design-system",
  "execute-feature",
  "explain",
  "explore",
  "fix-bug",
  "grill-me",
  "handoff",
  "rebase-pr-stack",
  "recap",
  "review-change",
  "review-code",
  "review-feature",
  "review-infra",
  "review-system",
  "run-qa-checklist",
  "run-stack",
  "split-pr-atomic",
];

const COMMAND_NAMES = [
  "dev-stack-approve",
  "dev-stack-check",
  "dev-stack-list",
  "dev-stack-next",
  "dev-stack-reopen",
  "dev-stack-resume",
  "dev-stack-review",
  "dev-stack-stop",
  "dev-stack-tree",
];

test("registers every skill under the dev- name, with its body and a real path", () => {
  const { ctx, skills } = host();
  apply(ctx);
  assert.deepEqual(
    skills.map((s) => s.name),
    SKILLS.map((slug) => `dev-${slug}`),
  );
  for (const skill of skills) {
    assert.ok(skill.description.length > 20, `${skill.name} has no description`);
    assert.ok(
      skill.content.startsWith("# /"),
      `${skill.name} body starts ${skill.content.slice(0, 20)}`,
    );
    assert.ok(!skill.content.startsWith("---"), `${skill.name} body keeps its frontmatter`);
    assert.ok(skill.path !== undefined && fs.existsSync(skill.path), `${skill.name} path`);
    assert.equal(skill.resourceBase?.kind, "directory");
  }
});

test("registers the rules as one prompt section naming $DEV_LIB", () => {
  const { ctx, sections } = host();
  apply(ctx);
  const rules = sections.find((s) => s.name === "dev-stack:rules");
  assert.ok(rules !== undefined, "no dev-stack:rules section");
  const text = typeof rules.text === "function" ? rules.text(undefined) : rules.text;
  assert.ok(text.startsWith(`$DEV_LIB is ${PLUGIN}:`), text.slice(0, 80));
  assert.ok(text.includes(`Contents of ${PLUGIN}/rules/CORE.md:`));
  assert.ok(text.includes(`Contents of ${PLUGIN}/rules/CODING.md:`));
  assert.ok(text.includes(`Contents of ${PLUGIN}/rules/GIT.md:`));
  assert.ok(text.includes("# Dev Rules"));
  assert.ok(text.includes("# DeepSeek Harness Delegation (`subagent`)"));
});

test("registers the /dev-stack-* commands with their argument hints", () => {
  const { ctx, commands } = host();
  apply(ctx);
  assert.deepEqual(commands.map((c) => c.name).sort(), COMMAND_NAMES);
  for (const command of commands) {
    assert.ok(command.description.length > 10, `${command.name} has no description`);
    assert.ok(command.input?.hint !== undefined, `${command.name} has no input hint`);
  }
});

test("a command with a bad argument prints its usage instead of running", async () => {
  const { ctx, commands } = host();
  apply(ctx);
  const next = commands.find((c) => c.name === "dev-stack-next");
  assert.ok(next !== undefined);
  const result = await next.handler({ agent: agent(), rawInput: "   " });
  assert.equal(result.kind, "success");
  assert.ok(result.kind === "success" && result.text?.startsWith("Usage: /dev-stack-next"));
});

test("a write's note reaches the model as context, not as the gate's plan text", async () => {
  const dir = repo(tmp("dev-dsh-note"));
  const plan = path.join(dir, "docs/plans/7_note/pr1.spec.md");
  write(
    plan,
    planFixture({ Status: "planning", Spec: "-", Tip: "-", Type: "feature", Base: "main" }),
  );
  const { ctx, commands, handlers } = host(dir);
  apply(ctx);
  const injected: UserMessage[] = [];
  const stopping = agent(injected);
  const stop = commands.find((c) => c.name === "dev-stack-stop");
  assert.ok(stop !== undefined);
  const result = await stop.handler({ agent: stopping, rawInput: `${plan} needs a decision` });
  assert.equal(result.kind, "success");
  assert.equal(injected.length, 1);
  assert.equal(injected[0]?.role, "user");
  assert.equal(injected[0]?.source?.kind, "dev-stack");
  assert.match(
    messageText(injected[0]),
    /The user stopped .*pr1\.spec\.md with dev-stack\.js stop: needs a decision/,
  );

  // The note is context for the model, not the user's words: it names a plan, but a gated phase
  // still has no plan text the gate may resolve.
  await listener(handlers, "session/event")(stopping.session, {
    type: "user/message",
    seq: 1,
    data: injected[0],
  });
  const decision = (await listener(handlers, "tools/pre-execute")(
    {
      name: "skill",
      callId: "call-1",
      arguments: { name: "dev-execute-feature" },
      agent: stopping,
    },
    async () => ({ kind: "allow" }),
  )) as { kind: string; reason?: string };
  assert.equal(decision.kind, "deny");
  assert.match(decision.reason ?? "", /none was named/);
});

test("a gated phase load with no plan named is denied, with the reason", async () => {
  const { ctx, handlers } = host();
  apply(ctx);
  const preExecute = listener(handlers, "tools/pre-execute");
  const decision = (await preExecute(
    {
      name: "skill",
      callId: "call-1",
      arguments: { name: "dev-execute-feature" },
      agent: agent(),
    },
    async () => ({ kind: "allow" }),
  )) as { kind: string; reason?: string };
  assert.equal(decision.kind, "deny");
  assert.match(decision.reason ?? "", /\[dev\] \/execute-feature was not entered/);
  assert.match(decision.reason ?? "", /none was named/);
});

test("a @ plan path in the user's message resolves in the working directory", async () => {
  const dir = repo(tmp("dev-dsh-path"));
  const plan = path.join(dir, "docs/plans/12_path/pr1.spec.md");
  write(
    plan,
    planFixture(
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
  const { ctx, handlers } = host(dir);
  apply(ctx);
  const say = async (text: string) => {
    const one = agent();
    await listener(handlers, "session/event")(one.session, {
      type: "user/message",
      seq: 1,
      data: { role: "user", content: [{ type: "text", text }] },
    });
    return (await listener(handlers, "tools/pre-execute")(
      {
        name: "skill",
        callId: "call-1",
        arguments: { name: "dev-review-feature" },
        agent: one,
      },
      async () => ({ kind: "allow" }),
    )) as { kind: string; reason?: string };
  };
  const allow = await say("/dev-review-feature @docs/plans/12_path/pr1.spec.md");
  assert.equal(allow.kind, "allow", JSON.stringify(allow));
  assert.equal((await say("/dev-review-feature @./docs/plans/12_path/pr1.spec.md")).kind, "allow");
  const missing = await say("/dev-review-feature @docs/plans/12_path/pr9.spec.md");
  assert.equal(missing.kind, "deny", JSON.stringify(missing));
  assert.match(missing.reason ?? "", /not found/);
  const bare = await say("/dev-review-feature docs/plans/12_path/pr1.spec.md");
  assert.equal(bare.kind, "deny", "a relative path without @ does not resolve");
  assert.match(bare.reason ?? "", /none was named|not found/);
});

test("a non-gated skill load is passed through", async () => {
  const { ctx, handlers } = host();
  apply(ctx);
  const preExecute = listener(handlers, "tools/pre-execute");
  const decision = await preExecute(
    { name: "skill", callId: "c", arguments: { name: "dev-explore" }, agent: agent() },
    async () => ({ kind: "allow" }),
  );
  assert.deepEqual(decision, { kind: "allow" });
});

test("a jest command without its serial flag is denied", async () => {
  const { ctx, handlers } = host();
  apply(ctx);
  const preExecute = listener(handlers, "tools/pre-execute");
  const decision = (await preExecute(
    { name: "bash", callId: "c", arguments: { command: "npx jest src" }, agent: agent() },
    async () => ({ kind: "allow" }),
  )) as { kind: string; reason?: string };
  assert.equal(decision.kind, "deny");
  assert.match(decision.reason ?? "", /--runInBand/);
});

test("a typed gated phase that the gate refuses rejects the turn", async () => {
  const { ctx, handlers } = host();
  apply(ctx);
  const preStep = listener(handlers, "agent/pre-step");
  const messages = [
    { content: [{ type: "text", text: "/dev-review-code docs/plans/0_x/pr1.spec.md" }] },
  ];
  const decision = (await preStep({ agent: agent(), messages }, async () => ({
    kind: "enter",
    messages,
  }))) as PreStepDecision;
  assert.deepEqual(decision, { kind: "reject" });
});

test("a refused typed phase tells the session why before the turn is rejected", async () => {
  const { ctx, handlers } = host();
  apply(ctx);
  const preStep = listener(handlers, "agent/pre-step");
  const injected: UserMessage[] = [];
  const messages = [
    { content: [{ type: "text", text: "/dev-review-code docs/plans/0_x/pr1.spec.md" }] },
  ];
  const decision = (await preStep({ agent: agent(injected), messages }, async () => ({
    kind: "enter",
    messages,
  }))) as PreStepDecision;
  assert.deepEqual(decision, { kind: "reject" });
  assert.equal(injected.length, 1);
  assert.match(messageText(injected[0]), /\[dev\] \/review-code was not entered: /);
});

test("a gated phase load without an agent session fails closed; a mutator passes with a warning", async () => {
  const { ctx, handlers } = host();
  apply(ctx);
  const preExecute = listener(handlers, "tools/pre-execute");
  const skill = (await preExecute(
    { name: "skill", callId: "c1", arguments: { name: "dev-review-code" } },
    async () => ({ kind: "allow" }),
  )) as { kind: string; reason?: string };
  assert.equal(skill.kind, "deny");
  assert.match(skill.reason ?? "", /carries no agent session.*blocks rather than passing/s);
  const warned: string[] = [];
  const write = process.stderr.write.bind(process.stderr);
  process.stderr.write = ((chunk: string) => {
    warned.push(String(chunk));
    return true;
  }) as typeof process.stderr.write;
  let bash: { kind: string };
  try {
    bash = (await preExecute(
      { name: "bash", callId: "c2", arguments: { command: "ls" } },
      async () => ({ kind: "allow" }),
    )) as { kind: string };
  } finally {
    process.stderr.write = write;
  }
  assert.equal(bash.kind, "allow");
  assert.match(warned.join(""), /bash ran unguarded: the call carries no agent session/);
});

test("a typed non-gated phase enters unchanged", async () => {
  const { ctx, handlers } = host();
  apply(ctx);
  const preStep = listener(handlers, "agent/pre-step");
  const messages = [{ content: [{ type: "text", text: "/dev-design-feature add caching" }] }];
  const decision = await preStep({ agent: agent(), messages }, async () => ({
    kind: "enter",
    messages,
  }));
  assert.deepEqual(decision, { kind: "enter", messages });
});

test("names map to phases exactly, and tool arguments map to Claude-shaped calls", () => {
  assert.equal(gatedPhase("dev-review-code"), "review-code");
  assert.equal(gatedPhase("dev:review-code"), "review-code");
  assert.equal(gatedPhase("review-code"), "");
  assert.equal(gatedPhase("dev-explore"), "");
  assert.equal(gatedPhase("dev-review-codebase"), "");
  assert.equal(typedPhase("/dev-execute-feature docs/plans/0_x/pr1.spec.md"), "execute-feature");
  assert.equal(typedPhase("see dev-execute-feature"), "");
  const bash = toolCall("bash", { command: "ls" }, "c1");
  assert.equal(bash["tool_name"], "Bash");
  assert.deepEqual(bash["tool_input"], { command: "ls" });
  const write = toolCall("write", { file_path: "/a", content: "b" }, "c2");
  assert.equal(write["tool_name"], "Write");
  assert.deepEqual(write["tool_input"], { file_path: "/a", content: "b" });
  const edit = toolCall("edit", { file_path: "/a", old_string: "b", new_string: "c" }, "c3");
  assert.equal(edit["tool_name"], "Edit");
  assert.deepEqual(edit["tool_input"], { file_path: "/a", old_string: "b", new_string: "c" });
});

test("the plan text prefers the assistant message only when it names a plan", () => {
  assert.equal(
    planText("editing docs/plans/12_x/pr1.spec.md", "user text"),
    "editing docs/plans/12_x/pr1.spec.md",
  );
  assert.equal(
    planText("no plan here", "run docs/plans/12_x/pr1.spec.md"),
    "run docs/plans/12_x/pr1.spec.md",
  );
});

test("ungated skill loads reset phase continuation, and a new user message clears stale assistant text", async () => {
  const dir = repo(tmp("dev-dsh-phase-reset"));
  const p1 = path.join(dir, "docs/plans/12_r1/pr1.spec.md");
  const p2 = path.join(dir, "docs/plans/13_r2/pr2.spec.md");
  const body = (branch: string) =>
    planFixture(
      {
        Issue: "#12",
        Type: "feature",
        Status: "planning",
        Spec: "-",
        Tip: "-",
        Base: "main",
        Branch: branch,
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
      ].join("\n"),
    );
  write(p1, body("feat/r1"));
  write(p2, body("feat/r2"));

  const { ctx, handlers } = host(dir);
  apply(ctx);
  const a = agent();
  const onEvent = listener(handlers, "session/event");
  const preExecute = listener(handlers, "tools/pre-execute");

  // Turn 1: enter review-feature on p1 via assistant message.
  await onEvent(a.session, {
    type: "assistant/message",
    seq: 1,
    data: { message: { content: [{ type: "text", text: `Starting review-feature on ${p1}` }] } },
  });
  assert.deepEqual(
    await preExecute(
      { name: "skill", callId: "c1", arguments: { name: "dev-review-feature" }, agent: a },
      async () => ({ kind: "allow" }),
    ),
    { kind: "allow" },
  );

  // Loading an ungated skill (dev-explore) resets state.phase so reloading review-feature without a plan denies.
  assert.deepEqual(
    await preExecute(
      { name: "skill", callId: "c2", arguments: { name: "dev-explore" }, agent: a },
      async () => ({ kind: "allow" }),
    ),
    { kind: "allow" },
  );
  // Turn 2: new user message names no plan -> must clear Turn 1's stale assistant message!
  await onEvent(a.session, {
    type: "user/message",
    seq: 2,
    data: { content: [{ type: "text", text: "continue without naming a plan" }] },
  });
  const denied = (await preExecute(
    { name: "skill", callId: "c3", arguments: { name: "dev-review-feature" }, agent: a },
    async () => ({ kind: "allow" }),
  )) as { kind: string; reason?: string };
  assert.equal(denied.kind, "deny", "stale assistant plan and stale phase must not unlock reload");
  assert.match(denied.reason ?? "", /none was named/);

  // Turn 3: new user message names p2 (no assistant message) -> resolves p2, not Turn 1's p1.
  write(p2, body("feat/r2").replace("Status: planning", "Status: approved"));
  await onEvent(a.session, {
    type: "user/message",
    seq: 3,
    data: { content: [{ type: "text", text: `review ${p2}` }] },
  });
  const wrongStatus = (await preExecute(
    { name: "skill", callId: "c4", arguments: { name: "dev-review-feature" }, agent: a },
    async () => ({ kind: "allow" }),
  )) as { kind: string; reason?: string };
  assert.equal(wrongStatus.kind, "deny");
  assert.match(wrongStatus.reason ?? "", /already approved/);
});

test("tools/pre-execute and tools/post-execute decode UTF-8 in block/postBlock messages", async () => {
  const dir = repo(path.join(tmp("dev-dsh-utf8"), "café"));
  const stackDir = path.join(dir, "docs/plans/1_test");
  const spec = path.join(stackDir, "pr1.spec.md");
  const before = planFixture({
    Status: "approved",
    Base: "main",
    Branch: "p1",
    PR: "none",
  });
  write(spec, before);

  const { ctx, handlers } = host(dir);
  apply(ctx);
  const a = agent();
  const preExecute = listener(handlers, "tools/pre-execute");
  const postExecute = listener(handlers, "tools/post-execute");

  const denied = (await preExecute(
    {
      name: "edit",
      callId: "u1",
      arguments: {
        file_path: spec,
        old_string: "Status: approved",
        new_string: "Status: planning",
      },
      agent: a,
    },
    async () => ({ kind: "allow" }),
  )) as { kind: string; reason?: string };
  assert.equal(denied.kind, "deny");
  assert.ok(denied.reason?.includes("café"), `expected UTF-8 path in: ${denied.reason}`);
  assert.ok(!denied.reason?.includes("cafÃ©"), `found mojibake in: ${denied.reason}`);

  // Also check post-execute restores and decodes UTF-8 path.
  const cmd = `sed -i 's/^Status: approved/Status: planning/' '${spec}'`;
  assert.deepEqual(
    await preExecute(
      { name: "bash", callId: "u2", arguments: { command: cmd }, agent: a },
      async () => ({ kind: "allow" }),
    ),
    { kind: "allow" },
  );
  fs.writeFileSync(spec, before.replace("Status: approved", "Status: planning"));
  const post = (await postExecute(
    { name: "bash", callId: "u2", arguments: { command: cmd }, agent: a },
    { isError: false, content: [] },
    async () => ({ kind: "accept", content: [] }),
  )) as { kind: string; content?: Array<{ type: string; text: string }> };
  const report = post.content?.[0]?.text ?? "";
  assert.ok(report.includes("café"), `expected UTF-8 path in: ${report}`);
  assert.ok(!report.includes("cafÃ©"), `found mojibake in: ${report}`);
});

test("edit forwards replace_all so a second occurrence in a frozen body is blocked", async () => {
  const dir = repo(tmp("dev-dsh-replace-all"));
  const spec = path.join(dir, "docs/plans/1_test/pr1.spec.md");
  write(
    spec,
    planFixture(
      { Status: "approved", Base: "main", Branch: "p1", Issue: "#1", Type: "feature" },
      "## Goal\nKeep approved behavior\n",
    ),
  );
  const { ctx, handlers } = host(dir);
  apply(ctx);
  const preExecute = listener(handlers, "tools/pre-execute");
  const a = agent();
  const baseArgs = { file_path: spec, old_string: "approved", new_string: "implemented" };

  // Without replace_all, only Status: changes (allowed on an approved plan).
  assert.deepEqual(
    await preExecute({ name: "edit", callId: "r1", arguments: baseArgs, agent: a }, async () => ({
      kind: "allow",
    })),
    { kind: "allow" },
  );

  // With replace_all (or replaceAll), the second occurrence in the frozen body also changes (denied).
  for (const flag of [{ replace_all: true }, { replaceAll: true }]) {
    const denied = (await preExecute(
      { name: "edit", callId: "r2", arguments: { ...baseArgs, ...flag }, agent: a },
      async () => ({ kind: "allow" }),
    )) as { kind: string; reason?: string };
    assert.equal(denied.kind, "deny", JSON.stringify(flag));
    assert.match(denied.reason ?? "", /frozen/);
  }
});
