import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { until } from "../rpc.ts";
import { tool } from "./fake-api.ts";
import { devPlugin, PACKAGE, PI_SWARM, profile, rawBridge, swarm, world } from "./harness.ts";

const DEV_RULES = "# Dev Rules";
const DEV_SKILL = "dev:design-feature";

test("a worker's first request holds the plugin's rules and skills", async (t) => {
  const plugin = devPlugin();
  const w = await world(t);
  const s = await swarm(w, profile("--plugin-dir", plugin));
  await s.add("w", "claude#sonnet");
  await s.state("w", "waiting");
  const first = w.api.requests[0]?.body ?? "";
  for (const part of [`$DEV_LIB is ${plugin}`, DEV_RULES, DEV_SKILL])
    assert.ok(first.includes(part), part);
});

test("a gate denies an unapproved plan, also in a resumed session", async (t) => {
  const plugin = devPlugin();
  let plan = "";
  const w = await world(t, (r) =>
    r.last.includes("tool_result")
      ? undefined
      : tool("Skill", { skill: "dev:execute-feature", args: plan }),
  );
  execFileSync("git", ["init", "-q", w.cwd]);
  appendFileSync(join(w.cwd, ".git/info/exclude"), "docs/plans/\n");
  plan = join(w.cwd, "docs/plans/1_x/pr1.spec.md");
  mkdirSync(join(plan, ".."), { recursive: true });
  writeFileSync(
    plan,
    "# x\nStatus: planning\nSpec: -\nTip: -\nType: feature\nBase: main\nBranch: feat/1-x\nIssue: #1\n",
  );
  const denied = (b: ReturnType<typeof rawBridge>) => {
    const update = b.client.updates().find((u) => u["sessionUpdate"] === "tool_call_update");
    assert.equal(update?.["status"], "failed");
    assert.match(JSON.stringify(update?.["content"]), /Plan status is 'planning'/);
  };
  const first = rawBridge(w, ["--plugin-dir", plugin]);
  const sessionId = await first.open();
  await first.prompt("go");
  denied(first);
  first.child.stdin.end();
  await first.exited;
  const second = rawBridge(w, ["--plugin-dir", plugin]);
  await second.request("initialize", { protocolVersion: 1 });
  await second.request("session/resume", { sessionId, cwd: w.cwd });
  await second.prompt("go again");
  denied(second);
});

test("no plugin and no user hook loads without the argument", async (t) => {
  const plugin = devPlugin();
  const w = await world(t);
  const marker = join(w.dir, "marker");
  writeFileSync(
    join(w.dir, "config/settings.json"),
    JSON.stringify({
      hooks: { SessionStart: [{ hooks: [{ type: "command", command: `touch ${marker}` }] }] },
    }),
  );
  const firstRequest = async (args: string[]) => {
    const from = w.api.requests.length;
    const b = rawBridge(w, args);
    await b.open();
    await b.prompt("hi");
    b.child.stdin.end();
    await b.exited;
    assert.equal(existsSync(marker), false);
    return w.api.requests[from]?.body ?? "";
  };
  const without = await firstRequest([]);
  const loaded = await firstRequest(["--plugin-dir", plugin]);
  for (const part of [DEV_RULES, DEV_SKILL]) {
    assert.ok(!without.includes(part), part);
    assert.ok(loaded.includes(part), part);
  }
});

for (const [what, args, named] of [
  ["a missing directory", ["--plugin-dir", "/nonexistent-dir"], /\/nonexistent-dir/],
  ["a relative path", ["--plugin-dir", "relative/dir"], /relative\/dir/],
  ["a regular file", ["--plugin-dir", "FILE"], /regular-file/],
  ["an unknown argument", ["--plugin", "DIR"], /--plugin(?!-dir)/],
] as const) {
  test(`the bridge exits before serving on ${what}`, async (t) => {
    const w = await world(t);
    const file = join(w.dir, "regular-file");
    writeFileSync(file, "");
    mkdirSync(join(w.cwd, "relative/dir"), { recursive: true });
    const b = rawBridge(
      w,
      args.map((a) => (a === "FILE" ? file : a === "DIR" ? w.cwd : a)),
    );
    await assert.rejects(b.client.request("initialize", { protocolVersion: 1 }));
    assert.equal((await b.exited).code, 1);
    assert.deepEqual(b.client.received, []);
    assert.match(b.stderr(), named);
  });
}

test("the README's acpAgents entry runs a worker in pi-swarm", async (t) => {
  const readme = join(PACKAGE, "README.md");
  assert.ok(existsSync(readme), "README.md");
  const blocks = [...readFileSync(readme, "utf8").matchAll(/^```json\n(.*?)^```$/gms)];
  assert.equal(blocks.length, 1);
  const { acpAgents } = JSON.parse(blocks[0]?.[1] ?? "");
  const paths: Record<string, string> = {
    "/path/to/dev-stack/plugins/claude-acp/dist/claude-acp.js": join(PACKAGE, "dist/claude-acp.js"),
    "/path/to/dev-stack/dist/dev": devPlugin(),
  };
  const command: string[] = acpAgents.claude.command;
  for (const path of Object.keys(paths)) assert.ok(command.includes(path), path);
  acpAgents.claude.command = command.map((part) => paths[part] ?? part);
  const env = { ...process.env, NODE_DISABLE_COMPILE_CACHE: "1" };
  execFileSync("npm", ["--prefix", PACKAGE, "run", "build"], { env, stdio: "pipe" });

  const registry = pathToFileURL(join(PI_SWARM, "src/runtime/acp-registry.ts")).href;
  const { validateAcpAgents } = await import(registry);
  const { agents, warnings } = validateAcpAgents(acpAgents);
  assert.deepEqual(warnings, []);
  assert.equal(agents.claude.thinkingConfigId, "effort");
  assert.equal(agents.claude.steer, "inject");
  const w = await world(t);
  const s = await swarm(w, agents);
  await s.add("w", "claude#sonnet:high", "MARK-README");
  await s.state("w", "waiting");
  await until("the reply", () => s.posts().some((p) => p.member === "w" && p.text === "ok"));
  assert.equal(w.api.requests.find((r) => r.all.includes("MARK-README"))?.effort, "high");
});

test("two arguments load two plugins", async (t) => {
  const plugin = devPlugin();
  const w = await world(t);
  const second = join(w.dir, "second");
  mkdirSync(join(second, ".claude-plugin"), { recursive: true });
  mkdirSync(join(second, "skills/probe-skill"), { recursive: true });
  writeFileSync(
    join(second, ".claude-plugin/plugin.json"),
    JSON.stringify({ name: "second", version: "1.0.0", description: "d" }),
  );
  writeFileSync(
    join(second, "skills/probe-skill/SKILL.md"),
    "---\nname: probe-skill\ndescription: Second plugin skill.\n---\n\nSay hi.\n",
  );
  const b = rawBridge(w, ["--plugin-dir", plugin, "--plugin-dir", second]);
  await b.open();
  await b.prompt("hi");
  const first = w.api.requests[0]?.body ?? "";
  for (const part of [DEV_RULES, DEV_SKILL, "second:probe-skill"])
    assert.ok(first.includes(part), part);
});
