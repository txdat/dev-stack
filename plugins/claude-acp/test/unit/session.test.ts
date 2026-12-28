import assert from "node:assert/strict";
import { test } from "node:test";
import { textPrompt } from "../rpc.ts";
import { bridge, result } from "./fake-query.ts";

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
    settings: { crossSessionInbound: "refuse" },
    settingsDelivery: "initialize",
    disallowedTools: [
      "CronCreate",
      "ListAgents",
      "Monitor",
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

test("a second prompt during a turn is refused and the first still gets its reply", async () => {
  const { fake, open, prompt, client } = bridge();
  await open();
  const first = await prompt("one");
  const second = await client.request("session/prompt", {
    prompt: [{ type: "text", text: "two" }],
  });
  assert.equal(second.error?.code, -32600);
  assert.equal(fake.sent.length, 1);
  assert.equal(fake.interrupts, 0);
  fake.emit(result(first.uuid));
  assert.equal((await first.answer).result?.["stopReason"], "end_turn");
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
