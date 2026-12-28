import assert from "node:assert/strict";
import { test } from "node:test";
import { textPrompt, until } from "../rpc.ts";
import { bridge, result, usageOf } from "./fake-query.ts";

const DROPPED = [
  "CLAUDE_CODE_EFFORT_LEVEL",
  "ANTHROPIC_DEFAULT_OPUS_MODEL",
  "ANTHROPIC_DEFAULT_SONNET_MODEL",
  "ANTHROPIC_DEFAULT_HAIKU_MODEL",
  "ANTHROPIC_DEFAULT_FABLE_MODEL",
];

test("a session opens with options that isolate it from the user's setup", async (t) => {
  const saved = { ...process.env };
  t.after(() => {
    process.env = saved;
  });
  process.env = { ...saved, HOME: "/h", CLAUDE_CODE_DISABLE_AUTO_MEMORY: "0" };
  for (const name of DROPPED) process.env[name] = name.startsWith("CLAUDE") ? "low" : "x";

  const { fake, open, prompt } = bridge();
  const sessionId = await open();
  const sent = await prompt("@name /cost hi");
  fake.emit(result(sent.uuid));
  await sent.answer;

  const { env, spawnClaudeCodeProcess: _, ...options } = fake.options ?? {};
  assert.deepEqual(options, {
    cwd: "/w",
    sessionId,
    settingSources: [],
    strictMcpConfig: true,
    permissionMode: "bypassPermissions",
    allowDangerouslySkipPermissions: true,
    systemPrompt: { type: "preset", preset: "claude_code" },
    settings: { crossSessionInbound: "refuse", disableBundledSkills: true },
    settingsDelivery: "initialize",
    disallowedTools: [
      "CronCreate",
      "ListAgents",
      "Monitor",
      "ReportFindings",
      "ScheduleWakeup",
      "SendMessage",
      "Workflow",
    ],
  });
  assert.equal(env?.["HOME"], "/h");
  assert.equal(env?.["CLAUDE_CODE_DISABLE_BACKGROUND_TASKS"], "1");
  assert.equal(env?.["CLAUDE_CODE_DISABLE_AUTO_MEMORY"], "1");
  for (const name of DROPPED) assert.ok(!(name in (env ?? {})), name);
  assert.deepEqual(sent.message.message.content, [{ type: "text", text: "@name /cost hi" }]);
  assert.equal(sent.message.client_composed, true);
  assert.ok(sent.uuid);
});

const HANDED_OVER = { stopReason: "end_turn" };

const assistant = (block: object, fields: object = {}) => ({
  type: "assistant",
  parent_tool_use_id: null,
  message: { id: "m", content: [block] },
  ...fields,
});

const chunkAt = (received: ReturnType<typeof bridge>["client"]["received"], value: string) =>
  received.findIndex((m) => JSON.stringify(m.params ?? {}).includes(value));

const aborted = (uuids: string[], fields: object = {}) =>
  result("", {
    subtype: "error_during_execution",
    is_error: true,
    errors: [],
    terminal_reason: "aborted_tools",
    user_message_uuids: uuids,
    ...fields,
  });

/** Three prompts, the last one open, the later two added during a tool call. */
const threePrompts = async () => {
  const session = bridge();
  await session.open();
  const a = await session.prompt("one");
  session.fake.emit(assistant({ type: "tool_use", id: "t1", name: "Bash", input: {} }));
  await session.settle();
  const b = await session.add("two");
  const c = await session.add("three");
  const uuids = session.fake.sent.map((sent) => sent.uuid);
  assert.equal(uuids.length, 3, "the SDK got every prompt");
  return { ...session, a, b, c, uuids };
};

test("each prompt added during a tool call answers the one before at once", async () => {
  const { fake, client, a, b, c, uuids, answerTo, settle } = await threePrompts();
  assert.deepEqual(answerTo(a.id)?.result, HANDED_OVER);
  assert.deepEqual(answerTo(b.id)?.result, HANDED_OVER);
  assert.equal(answerTo(c.id), undefined);
  assert.deepEqual(
    fake.sent.map((sent) => sent.message.content[0]?.text),
    ["one", "two", "three"],
  );
  assert.equal(new Set(uuids).size, 3);
  const call = chunkAt(client.received, "tool_call");
  assert.ok(call >= 0 && call < client.received.findIndex((m) => m.id === a.id));
  fake.emit({
    type: "user",
    parent_tool_use_id: null,
    message: { content: [{ type: "tool_result", tool_use_id: "t1", content: "out" }] },
  });
  fake.emit(assistant({ type: "text", text: "FINAL" }));
  fake.emit(result("", { user_message_uuids: uuids }));
  assert.equal((await c.answer).result?.["stopReason"], "end_turn");
  await settle();
  const final = chunkAt(client.received, "FINAL");
  assert.ok(final >= 0 && final < client.received.findIndex((m) => m.id === c.id));
  assert.equal(fake.interrupts, 0);
});

test("a cancel goes on until the added prompts' own result and forwards their output", async () => {
  for (const last of ["aborted", "success"]) {
    const { fake, client, a, c, uuids, answerTo, settle } = await threePrompts();
    const [first = "", ...rest] = uuids;
    const interrupted = (n: number) => until(`${n} interrupts`, () => fake.interrupts >= n, 2000);
    client.notify("session/cancel", {});
    await interrupted(1);
    fake.emit(aborted([first]));
    await settle();
    const between = fake.interrupts;
    await interrupted(between + 1);
    assert.deepEqual(answerTo(a.id)?.result, HANDED_OVER);
    assert.equal(answerTo(c.id), undefined, last);
    fake.emit(assistant({ type: "text", text: "PART" }));
    fake.emit(last === "aborted" ? aborted(rest) : result("", { user_message_uuids: rest }));
    assert.equal((await c.answer).result?.["stopReason"], "cancelled", last);
    const part = chunkAt(client.received, "PART");
    assert.ok(part >= 0 && part < client.received.findIndex((m) => m.id === c.id), last);
    const sentInterrupts = fake.interrupts;
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(fake.interrupts, sentInterrupts, last);
  }
});

test("a failed result of an answered prompt does not fail the open one", async () => {
  const { fake, open, prompt, add, answerTo } = bridge();
  await open();
  const a = await prompt("one");
  const b = await add("two");
  const second = fake.sent[1]?.uuid ?? "";
  const failed = { is_error: true, result: "X" };
  fake.emit(assistant({ type: "text", text: "X" }, { error: "server_error" }));
  fake.emit(result(a.uuid, failed));
  fake.emit(result(second));
  assert.deepEqual(answerTo(a.id)?.result, HANDED_OVER);
  assert.equal((await b.answer).result?.["stopReason"], "end_turn");
});

test("a failed result that lists the open prompt fails it with its cause", async () => {
  const { fake, open, prompt, add, answerTo } = bridge();
  await open();
  const a = await prompt("one");
  const b = await add("two");
  const uuids = fake.sent.map((sent) => sent.uuid);
  fake.emit(assistant({ type: "text", text: "X" }, { error: "server_error" }));
  fake.emit(result("", { is_error: true, result: "X", user_message_uuids: uuids }));
  assert.deepEqual((await b.answer).error, { code: -32603, message: "server_error: X" });
  assert.deepEqual(answerTo(a.id)?.result, HANDED_OVER);
});

test("a cancel after added prompts reports the usage of every aborted turn", async () => {
  const { fake, client, a, b, c, uuids, answerTo } = await threePrompts();
  const [first = "", ...rest] = uuids;
  client.notify("session/cancel", {});
  fake.emit(aborted([first], { modelUsage: { a: usageOf(100, 20, 0, 10, 5) } }));
  fake.emit(aborted(rest, { modelUsage: { a: usageOf(200, 40, 0, 20, 10) } }));
  assert.deepEqual((await c.answer).result, {
    stopReason: "cancelled",
    usage: {
      inputTokens: 200,
      outputTokens: 40,
      thoughtTokens: 0,
      cachedReadTokens: 20,
      cachedWriteTokens: 10,
      totalTokens: 270,
    },
  });
  assert.deepEqual(answerTo(a.id)?.result, HANDED_OVER);
  assert.deepEqual(answerTo(b.id)?.result, HANDED_OVER);
});

test("a prompt that no result could list is refused and the open one goes on", async () => {
  const { fake, client, open, prompt, add, answerTo, settle } = bridge();
  await open();
  const send = (name: string) => client.send("session/prompt", textPrompt(name));
  const a = await prompt("A");
  const p = Array.from({ length: 63 }, (_, i) => send(`P${i + 1}`));
  const p63 = p[62] as (typeof p)[number];
  const p64 = await add("P64");
  for (const earlier of [a, ...p.slice(0, 62)])
    assert.deepEqual(answerTo(earlier.id)?.result, HANDED_OVER);
  assert.equal(answerTo(p64.id)?.error?.code, -32600);
  assert.equal(answerTo(p63.id), undefined);
  fake.emit(result(a.uuid));
  await settle();
  assert.equal(answerTo(p63.id), undefined);
  const q1 = await add("Q1");
  const q2 = await add("Q2");
  assert.deepEqual(answerTo(p63.id)?.result, HANDED_OVER);
  assert.equal(answerTo(q2.id)?.error?.code, -32600);
  assert.equal(answerTo(q1.id), undefined);
  const listed = fake.sent.slice(1).map((sent) => sent.uuid);
  fake.emit(result("", { user_message_uuids: listed }));
  assert.equal((await q1.answer).result?.["stopReason"], "end_turn");
  const r = await add("R");
  assert.equal(answerTo(r.id), undefined);
  assert.deepEqual(
    fake.sent.map((sent) => sent.message.content[0]?.text),
    ["A", ...p.map((_, i) => `P${i + 1}`), "Q1", "R"],
  );
});

test("a result that lists the open prompt leaves no prompt waiting", async () => {
  const { fake, client, open, prompt, add, answerTo } = bridge();
  await open();
  await prompt("A");
  for (let i = 1; i < 63; i++) client.send("session/prompt", textPrompt(`P${i}`));
  const last = await add("P63");
  fake.emit(result(fake.sent.at(-1)?.uuid ?? ""));
  assert.equal((await last.answer).result?.["stopReason"], "end_turn");
  // 63 earlier prompts were not listed; counting them would refuse the second of these.
  await add("R");
  const next = await add("S");
  assert.equal(answerTo(next.id), undefined);
  assert.equal(fake.sent.length, 66);
});

test("a prompt while a cancel runs is refused and the cancel still ends", async () => {
  const { fake, open, prompt, add, answerTo, client } = bridge();
  await open();
  const sent = await prompt("one");
  client.notify("session/cancel", {});
  const late = await add("two");
  assert.equal(answerTo(late.id)?.error?.code, -32600);
  assert.equal(fake.sent.length, 1);
  fake.emit(aborted([sent.uuid]));
  assert.equal((await sent.answer).result?.["stopReason"], "cancelled");
});

test("requests the bridge cannot serve are refused and the session keeps working", async () => {
  const { fake, open, prompt, client } = bridge();
  await open();
  const code = async (method: string, params: object) =>
    (await client.request(method, params)).error?.code;
  assert.equal(await code("session/load", {}), -32601);
  const image = { type: "image", data: "", mimeType: "image/png" };
  assert.equal(await code("session/prompt", { prompt: [image] }), -32602);
  assert.equal(await code("session/set_config_option", { configId: "other", value: "x" }), -32602);
  assert.equal(await code("session/new", { cwd: "/w" }), -32600);
  const sent = await prompt("text");
  fake.emit(result(sent.uuid));
  assert.equal((await sent.answer).result?.["stopReason"], "end_turn");
});

test("a cancel repeats its interrupt until the open prompt's own result", async () => {
  const { fake, open, prompt, client, settle } = bridge();
  await open();
  const sent = await prompt("one");
  let answered = false;
  void sent.answer.then(() => {
    answered = true;
  });
  client.notify("session/cancel", {});
  const interrupted = (n: number) =>
    new Promise<void>((resolve, reject) => {
      const end = Date.now() + 2000;
      const poll = () => {
        if (fake.interrupts >= n) resolve();
        else if (Date.now() > end) reject(new Error(`only ${fake.interrupts} interrupts`));
        else setTimeout(poll, 5);
      };
      poll();
    });
  await interrupted(2);
  fake.emit(result("another-uuid"));
  await settle();
  assert.equal(answered, false);
  await interrupted(3);
  fake.emit(
    result(sent.uuid, {
      subtype: "error_during_execution",
      is_error: true,
      errors: [],
      terminal_reason: "aborted_streaming",
    }),
  );
  assert.equal((await sent.answer).result?.["stopReason"], "cancelled");
  const sentInterrupts = fake.interrupts;
  await new Promise((resolve) => setTimeout(resolve, 100));
  client.notify("session/cancel", {});
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.equal(fake.interrupts, sentInterrupts);
});

test("a prompt that holds a Unicode line separator reaches the session whole", async () => {
  const { fake, open, client, settle } = bridge();
  await open();
  // JSON.stringify leaves both characters raw, so only a newline may end a message.
  const value = "one\u2028two\u2029three";
  const request = client.send("session/prompt", textPrompt(value));
  await settle();
  assert.deepEqual(
    fake.sent.map((sent) => sent.message.content[0]?.text),
    [value],
  );
  fake.emit(result(fake.sent[0]?.uuid ?? ""));
  assert.equal((await request.answer).result?.["stopReason"], "end_turn");
});

test("new and resumed sessions load every plugin directory in order", async () => {
  const plugins = [
    { type: "local", path: "/p1" },
    { type: "local", path: "/p2" },
  ];
  const created = bridge(["/p1", "/p2"]);
  await created.open();
  assert.deepEqual(created.fake.options?.plugins, plugins);

  const resumed = bridge(["/p1", "/p2"]);
  await resumed.client.request("session/resume", { sessionId: "earlier", cwd: "/w" });
  assert.deepEqual(resumed.fake.options?.plugins, plugins);
});
