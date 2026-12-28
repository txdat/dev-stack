import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { textPrompt, until } from "../rpc.ts";
import { failure, text, tool } from "./fake-api.ts";
import {
  alive,
  descendants,
  duration,
  PI_SWARM,
  rawBridge,
  signal,
  sleepers,
  world,
} from "./harness.ts";

const usageOf = (answer: { result?: Record<string, unknown> }) =>
  answer.result?.["usage"] as Record<string, number>;

test("the SDK's own CLI runs when another claude is first on PATH", async (t) => {
  const w = await world(t);
  const bin = join(w.dir, "bin");
  const marker = join(w.dir, "marker");
  mkdirSync(bin);
  writeFileSync(join(bin, "claude"), `#!/bin/sh\ntouch ${marker}\nexit 1\n`);
  chmodSync(join(bin, "claude"), 0o755);
  process.env["PATH"] = `${bin}:${process.env["PATH"]}`;
  const b = rawBridge(w);
  await b.open();
  const answer = await b.prompt("hi");
  assert.equal(answer.result?.["stopReason"], "end_turn");
  assert.equal(b.replyText(), "ok");
  assert.equal(existsSync(marker), false);
});

test("subagent tokens count in the answer's usage", async (t) => {
  let n = 0;
  const w = await world(t, () =>
    ++n === 1
      ? tool("Agent", { description: "d", prompt: "SUB", subagent_type: "general-purpose" })
      : text("ok"),
  );
  const b = rawBridge(w);
  await b.open();
  const usage = usageOf(await b.prompt("delegate"));
  assert.equal(w.api.requests.length, 3);
  assert.equal(usage["inputTokens"], 300);
  assert.equal(usage["outputTokens"], 60);
  assert.equal(usage["cachedReadTokens"], 30);
  assert.equal(usage["cachedWriteTokens"], 15);
  assert.equal(usage["totalTokens"], 405);
});

test("a resumed session does not count earlier tokens again", async (t) => {
  const w = await world(t);
  const first = rawBridge(w);
  const sessionId = await first.open();
  assert.equal(usageOf(await first.prompt("one"))["totalTokens"], 135);
  const cli = await first.cli();
  w.defer(() => signal(cli));
  first.child.kill("SIGKILL");
  await until("the CLI to exit by itself", () => !alive(cli));
  const second = rawBridge(w);
  await second.request("initialize", { protocolVersion: 1 });
  await second.request("session/resume", { sessionId, cwd: w.cwd });
  assert.equal(usageOf(await second.prompt("two"))["totalTokens"], 135);
});

test("a cancel settles early and during a tool call, and the next prompt is its own", async (t) => {
  const w = await world(t, (r) => {
    if (r.last.includes("NEXT")) return text("NEXT-REPLY");
    if (r.last.includes("LONG")) return text("x".repeat(400), 100);
    if (r.last.includes("TOOL")) return tool("Bash", { command: `sleep ${duration(4)}` });
    return undefined;
  });
  const b = rawBridge(w);
  await b.open();
  const cancelled = async (prompt: ReturnType<typeof b.prompt>) => {
    const start = Date.now();
    b.client.notify("session/cancel", {});
    assert.equal((await prompt).result?.["stopReason"], "cancelled");
    assert.ok(Date.now() - start < 1000, `${Date.now() - start} ms`);
  };
  const next = async () => {
    const from = b.client.updates().length;
    assert.equal((await b.prompt("NEXT")).result?.["stopReason"], "end_turn");
    assert.equal(b.replyText(from), "NEXT-REPLY");
  };
  await cancelled(b.prompt("LONG"));
  await next();
  const running = b.prompt("TOOL");
  await until("the tool call", () =>
    b.client.updates().some((u) => u["sessionUpdate"] === "tool_call"),
  );
  await cancelled(running);
  await next();
});

const reset = String(Math.floor(Date.now() / 1000) + 3600);
for (const [limit, headers, prefix, retryable] of [
  [
    "weekly",
    {
      "anthropic-ratelimit-unified-status": "rejected",
      "anthropic-ratelimit-unified-reset": reset,
      "anthropic-ratelimit-unified-representative-claim": "seven_day",
    },
    "Quota exceeded: ",
    false,
  ],
  ["transient", {}, "rate_limit: ", true],
] as const) {
  test(`pi-swarm's classifier agrees for a ${limit} rate limit`, async (t) => {
    const w = await world(t, () => failure(429, "rate_limit_error", "Error", { ...headers }), {
      side: 200,
      subscription: true,
    });
    const retry = join(PI_SWARM, "devtools/node_modules/@earendil-works/pi-ai/dist/utils/retry.js");
    const { isRetryableAssistantError } = await import(pathToFileURL(retry).href);
    const b = rawBridge(w);
    await b.open();
    const answer = await b.prompt(
      "Please look at the repository and explain in detail how the build script works.",
    );
    await until("a title request", () => w.api.others.length > 0);
    const message = answer.error?.message ?? "";
    assert.ok(message.startsWith(prefix), message);
    assert.equal(
      isRetryableAssistantError({ stopReason: "error", errorMessage: message }),
      retryable,
      message,
    );
  });
}

test("a closed session resumes with its context, and an unknown one fails", async (t) => {
  const w = await world(t);
  const first = rawBridge(w);
  const sessionId = await first.open();
  await first.prompt("REMEMBER-7");
  first.child.stdin.end();
  await first.exited;
  const second = rawBridge(w);
  await second.request("initialize", { protocolVersion: 1 });
  await second.request("session/resume", { sessionId, cwd: w.cwd });
  await second.prompt("again");
  assert.match(w.api.requests.at(-1)?.all ?? "", /REMEMBER-7/);
  const third = rawBridge(w);
  await third.request("initialize", { protocolVersion: 1 });
  await assert.rejects(
    third.request("session/resume", {
      sessionId: "00000000-0000-4000-8000-000000000009",
      cwd: w.cwd,
    }),
    /No conversation found/,
  );
  // The failed session serves nothing, so a prompt is refused instead of left open.
  const refused = await Promise.race([
    third.prompt("lost"),
    new Promise<never>((_, reject) => {
      setTimeout(() => reject(new Error("the prompt was never answered")), 5000).unref();
    }),
  ]);
  assert.equal(refused.error?.code, -32600);
});

test("SIGTERM to the bridge leaves no CLI and no command", async (t) => {
  const seconds = duration(3);
  const w = await world(t, () => tool("Bash", { command: `sleep ${seconds}` }));
  const b = rawBridge(w);
  await b.open();
  void b.prompt("go").catch(() => {});
  await until("the sleep", () => sleepers(seconds).length > 0);
  const recorded = descendants(b.pid);
  w.defer(() => {
    for (const pid of recorded) signal(pid);
  });
  b.child.kill("SIGTERM");
  await b.exited;
  await until("no descendant", () => recorded.filter(alive).length === 0, 2000);
  assert.deepEqual(sleepers(seconds), []);
});

test("a killed CLI ends the bridge with the true cause and no answer", async (t) => {
  let fail = true;
  const w = await world(t, () => {
    if (fail) {
      fail = false;
      return failure(400, "invalid_request_error", "Credit balance is too low");
    }
    return text("x".repeat(400), 100);
  });
  for (const running of [false, true]) {
    fail = true;
    const b = rawBridge(w);
    await b.open();
    assert.match((await b.prompt("one")).error?.message ?? "", /Credit balance/);
    const cli = await b.cli();
    let second: number | undefined;
    if (running) {
      const before = w.api.requests.length;
      second = b.client.send("session/prompt", { prompt: [{ type: "text", text: "two" }] }).id;
      await until("the second request", () => w.api.requests.length > before);
    }
    signal(cli);
    assert.equal((await b.exited).code, 1, b.stderr());
    assert.match(b.stderr(), /claude CLI was killed by SIGKILL/);
    assert.doesNotMatch(b.stderr(), /Credit balance|terminated/);
    assert.deepEqual(
      b.client.received.filter((m) => second !== undefined && m.id === second),
      [],
    );
  }
});

test("another session's message starts no turn in a worker", async (t) => {
  const w = await world(t);
  const b = rawBridge(w);
  await b.open();
  await b.prompt("first");
  const { query } = await import("@anthropic-ai/claude-agent-sdk");
  const { fakeApi } = await import("./fake-api.ts");
  let n = 0;
  const peer = await fakeApi((r) => {
    n++;
    if (n === 1) return tool("ToolSearch", { query: "select:SendMessage,ListAgents" });
    if (n === 2) return tool("ListAgents", {});
    if (n === 3) {
      const to = r.last.match(/[\w-]+ \[[0-9a-f]{6}\]/g)?.[1] ?? "none";
      return tool("SendMessage", { to, summary: "s", message: "PEER-7" });
    }
    return text("sent");
  });
  w.defer(peer.close);
  const abort = new AbortController();
  let finish = () => {};
  const done = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const other = query({
    prompt: (async function* () {
      yield {
        type: "user" as const,
        message: { role: "user" as const, content: "go" },
        parent_tool_use_id: null,
      };
      await done;
    })(),
    options: {
      cwd: w.cwd,
      settingSources: [],
      permissionMode: "bypassPermissions",
      allowDangerouslySkipPermissions: true,
      abortController: abort,
      env: { ...process.env, ANTHROPIC_BASE_URL: peer.url },
    },
  });
  const read = (async () => {
    try {
      for await (const _ of other);
    } catch {
      // The abort below ends the stream with an error.
    }
  })();
  w.defer(async () => {
    finish();
    abort.abort();
    await read;
  });
  const notice = await until(
    "the delivery notice",
    // A tool description names the notice too, so match the notice's own opening.
    () => peer.requests.find((r) => r.all.includes("[Cross-session delivery notice] Your message")),
    30_000,
  );
  assert.match(notice.all, /was refused/);
  assert.equal((await b.prompt("NEXT")).result?.["stopReason"], "end_turn");
  // The first prompt's request and NEXT's: no other turn ran at any time.
  assert.equal(w.api.requests.length, 2);
  assert.ok(w.api.requests.every((r) => !r.all.includes("PEER-7")));
});

const answerAt = (b: ReturnType<typeof rawBridge>, id: number) =>
  b.client.received.findIndex((m) => m.id === id);

test("a prompt sent during a long text is answered after its own reply", async (t) => {
  const w = await world(t, (r) =>
    r.last.includes("NEXT") ? text("SHORT") : text("x".repeat(100), 100),
  );
  const b = rawBridge(w);
  await b.open();
  const long = b.client.send("session/prompt", textPrompt("LONG"));
  await new Promise((resolve) => setTimeout(resolve, 300));
  const next = b.client.send("session/prompt", textPrompt("NEXT"));
  assert.equal((await long.answer).result?.["stopReason"], "end_turn");
  assert.equal(b.replyText(), "");
  assert.equal(answerAt(b, next.id), -1);
  assert.equal((await next.answer).result?.["stopReason"], "end_turn");
  assert.match(b.replyText(), /SHORT$/);
});

test("added prompts never run after a cancel", async (t) => {
  const w = await world(t, (r) => {
    if (r.last.includes("NEXT")) return text("NEXT-REPLY");
    if (r.last.includes("TOOL") && !r.last.includes("ADDED"))
      return tool("Bash", { command: `sleep ${duration(6)}` });
    return { ...text("STRAY"), delay: 500 };
  });
  const b = rawBridge(w);
  await b.open();
  const running = b.client.send("session/prompt", textPrompt("TOOL"));
  await until("the tool call", () =>
    b.client.updates().some((u) => u["sessionUpdate"] === "tool_call"),
  );
  const added = b.client.send("session/prompt", textPrompt("ADDED-B"));
  const last = b.client.send("session/prompt", textPrompt("ADDED-C"));
  const start = Date.now();
  b.client.notify("session/cancel", {});
  assert.equal((await last.answer).result?.["stopReason"], "cancelled");
  assert.ok(Date.now() - start < 1000, `${Date.now() - start} ms`);
  assert.equal((await running.answer).result?.["stopReason"], "end_turn");
  assert.equal((await added.answer).result?.["stopReason"], "end_turn");
  const updates = b.client.updates().length;
  const requests = w.api.requests.length;
  await new Promise((resolve) => setTimeout(resolve, 700));
  assert.equal(b.client.updates().length, updates);
  assert.equal(w.api.requests.length, requests);
  assert.equal((await b.prompt("NEXT")).result?.["stopReason"], "end_turn");
  assert.equal(b.replyText(updates), "NEXT-REPLY");
  assert.doesNotMatch(JSON.stringify(b.client.updates()), /STRAY/);
});

test("a prompt queued behind a failing request still gets its reply", async (t) => {
  let n = 0;
  const w = await world(t, () =>
    ++n === 1 ? { ...failure(500, "api_error", "boom"), delay: 1500 } : text("B-REPLY"),
  );
  const b = rawBridge(w);
  await b.open();
  const first = b.client.send("session/prompt", textPrompt("A"));
  await until("the first request", () => w.api.requests.length === 1);
  const second = b.client.send("session/prompt", textPrompt("B"));
  assert.equal((await first.answer).result?.["stopReason"], "end_turn");
  assert.equal(b.replyText().includes("B-REPLY"), false);
  assert.equal((await second.answer).result?.["stopReason"], "end_turn");
  assert.match(b.replyText(), /B-REPLY$/);
});
