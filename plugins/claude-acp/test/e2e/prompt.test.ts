import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { until } from "../rpc.ts";
import { type Request, text, tool } from "./fake-api.ts";
import { rawBridge, world } from "./harness.ts";

/** What the cache compares, in its order; the CLI moves its cache marks from request to request. */
const parts = (request: Request) => {
  const { tools, system, messages } = JSON.parse(request.body, (key, value) =>
    key === "cache_control" ? undefined : value,
  );
  const blocks = (messages as { role: string; content: string | object[] }[]).flatMap((m) =>
    (typeof m.content === "string" ? [{ type: "text", text: m.content }] : m.content).map(
      (block) => ({ role: m.role, block }),
    ),
  );
  return { head: { tools, system }, blocks };
};

test("every request of a session extends the one before", async (t) => {
  const w = await world(t, (r) =>
    r.last.includes("use a tool") && !r.last.includes("tool_result")
      ? tool("Bash", { command: "sleep 1", description: "wait" })
      : text("ok"),
  );
  const { requests } = w.api;
  const first = rawBridge(w);
  const sessionId = await first.open();
  const model = (modelId: string) => first.request("session/set_model", { sessionId, modelId });
  const effort = (value: string) =>
    first.request("session/set_config_option", { sessionId, configId: "effort", value });
  await model("opus");
  await effort("high");
  await first.prompt("one");
  await first.prompt("two");
  await effort("low");
  await first.prompt("after an effort switch");
  await model("sonnet");
  await first.prompt("after a model switch");
  const before = requests.length;
  const running = first.prompt("use a tool");
  await until("the tool call", () => requests.length > before);
  await Promise.all([running, first.prompt("added")]);
  first.child.stdin.end();
  await first.exited;
  const second = rawBridge(w);
  await second.request("initialize", { protocolVersion: 1 });
  await second.request("session/resume", { sessionId, cwd: w.cwd });
  await second.request("session/set_model", { sessionId, modelId: "sonnet" });
  await second.prompt("after a resume");

  assert.ok(requests.length >= 7, `${requests.length} requests`);
  assert.ok(requests.at(-1)?.last.includes("after a resume"));
  const seen = requests.map(parts);
  for (const [at, earlier] of seen.slice(0, -1).entries()) {
    const later = seen[at + 1];
    assert.deepEqual(later?.head, earlier.head, `tools and system of request ${at + 2}`);
    assert.deepEqual(
      later?.blocks.slice(0, earlier.blocks.length),
      earlier.blocks,
      `messages of request ${at + 2}`,
    );
  }
});

test("workers in two directories share a small prompt", async (t) => {
  const w = await world(t);
  for (const name of ["a", "b"]) {
    const cwd = join(w.dir, name);
    mkdirSync(cwd);
    const b = rawBridge(w);
    await b.request("initialize", { protocolVersion: 1 });
    const { sessionId } = await b.request("session/new", { cwd });
    await b.request("session/set_model", { sessionId, modelId: "opus" });
    await b.prompt("go");
  }
  const [a, b] = w.api.requests;
  assert.ok(a && b);
  assert.deepEqual(parts(b).head, parts(a).head);
  // About 24,100 characters with SDK 0.3.358; the bundled skills alone would exceed the limit.
  const size = JSON.stringify(parts(a)).length;
  assert.ok(size < 30_000, `the first request holds ${size} characters`);
});
