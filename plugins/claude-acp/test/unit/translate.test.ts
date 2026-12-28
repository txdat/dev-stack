import assert from "node:assert/strict";
import { test } from "node:test";
import { bridge, result, usageOf } from "./fake-query.ts";

const assistant = (id: string, content: object[], parent: string | null = null) => ({
  type: "assistant",
  parent_tool_use_id: parent,
  message: { id, content },
});
const toolResult = (block: object, parent: string | null = null) => ({
  type: "user",
  parent_tool_use_id: parent,
  message: { role: "user", content: [{ type: "tool_result", ...block }] },
});
const chunk = (sessionUpdate: string, messageId: string, text: string) => ({
  sessionUpdate,
  messageId,
  content: { type: "text", text },
});

test("SDK messages become the updates pi-swarm reads, without subagent output", async () => {
  const { fake, open, prompt, client } = bridge();
  await open();
  const sent = await prompt("go");
  const input = { command: "ls" };
  for (const message of [
    assistant("m1", [{ type: "thinking", thinking: "T" }]),
    assistant("m1", [{ type: "text", text: "A" }]),
    assistant("m1", [{ type: "tool_use", id: "t1", name: "Bash", input }]),
    toolResult({ tool_use_id: "t1", content: "out" }),
    assistant("sub", [{ type: "text", text: "hidden" }], "t2"),
    toolResult({ tool_use_id: "t9", content: "hidden" }, "t2"),
    toolResult({
      tool_use_id: "t3",
      is_error: true,
      content: [
        { type: "text", text: "bad" },
        { type: "image", source: {} },
      ],
    }),
    assistant("m2", [
      { type: "text", text: "B" },
      { type: "thinking", thinking: "" },
    ]),
    result(sent.uuid),
  ])
    fake.emit(message);
  await sent.answer;
  const updates = client.updates();
  assert.deepEqual(
    updates.map((u) => u["sessionUpdate"]),
    [
      "agent_thought_chunk",
      "agent_message_chunk",
      "tool_call",
      "tool_call_update",
      "tool_call_update",
      "agent_message_chunk",
    ],
  );
  const [thought, text, call, done, failed, last] = updates;
  assert.deepEqual(thought, chunk("agent_thought_chunk", "m1", "T"));
  assert.deepEqual(text, chunk("agent_message_chunk", "m1", "A"));
  assert.equal(call?.["toolCallId"], "t1");
  assert.equal(call?.["name"], "Bash");
  assert.deepEqual(call?.["rawInput"], input);
  assert.deepEqual(done, {
    sessionUpdate: "tool_call_update",
    toolCallId: "t1",
    status: "completed",
    content: [{ type: "text", text: "out" }],
  });
  assert.deepEqual(failed, {
    sessionUpdate: "tool_call_update",
    toolCallId: "t3",
    status: "failed",
    content: [
      { type: "text", text: "bad" },
      { type: "text", text: "[image]" },
    ],
  });
  assert.deepEqual(last, chunk("agent_message_chunk", "m2", "B"));
});

test("each answer's usage is the increase since the last answer that carried usage", async () => {
  const { fake, client, prompt } = bridge();
  fake.resumedUsage = { a: usageOf(1000, 200, 50, 100, 50) };
  await client.request("session/resume", { sessionId: "s", cwd: "/w" });
  const b = usageOf(7, 3, 0, 0, 0);
  const turn = async (fields: object, cancel = false) => {
    const sent = await prompt("go");
    if (cancel) client.notify("session/cancel", {});
    await new Promise((resolve) => setTimeout(resolve, 5));
    fake.emit(result(sent.uuid, fields));
    return sent.answer;
  };
  const usage = (
    input: number,
    output: number,
    thought: number,
    cacheRead: number,
    cacheWrite: number,
  ) => ({
    inputTokens: input,
    outputTokens: output,
    thoughtTokens: thought,
    cachedReadTokens: cacheRead,
    cachedWriteTokens: cacheWrite,
    totalTokens: input + output + cacheRead + cacheWrite,
  });
  const first = await turn({ modelUsage: { a: usageOf(1100, 220, 60, 110, 55) } });
  assert.deepEqual(first.result?.["usage"], usage(100, 20, 10, 10, 5));
  const second = await turn({
    is_error: true,
    modelUsage: { a: usageOf(1200, 240, 60, 120, 60) },
  });
  assert.ok(second.error);
  const third = await turn({ modelUsage: { a: usageOf(1200, 240, 60, 120, 60), b } });
  assert.deepEqual(third.result?.["usage"], usage(107, 23, 0, 10, 5));
  const fourth = await turn(
    {
      subtype: "error_during_execution",
      is_error: true,
      errors: [],
      modelUsage: { a: usageOf(1250, 250, 65, 120, 60), b },
    },
    true,
  );
  assert.equal(fourth.result?.["stopReason"], "cancelled");
  assert.deepEqual(fourth.result?.["usage"], usage(50, 10, 5, 0, 0));
  const fifth = await turn({ modelUsage: { a: usageOf(1350, 270, 65, 130, 65), b } });
  assert.deepEqual(fifth.result?.["usage"], usage(100, 20, 0, 10, 5));
});

test("failure wording follows the typed signals of the turn", async () => {
  const { fake, open, prompt } = bridge();
  await open();
  const event = (status: string, rateLimitType?: string) => ({
    type: "rate_limit_event",
    rate_limit_info: { status, ...(rateLimitType ? { rateLimitType } : {}) },
  });
  type Turn = { error?: string; events?: object[]; result?: object; expected: string | null };
  const failed = { is_error: true, result: "X" };
  const turns: Turn[] = [
    { error: "billing_error", expected: "Quota exceeded: X" },
    {
      error: "rate_limit",
      events: [event("allowed"), event("rejected", "seven_day"), event("allowed")],
      expected: "Quota exceeded: X",
    },
    { error: "rate_limit", expected: "Quota exceeded: X" },
    { error: "rate_limit", events: [event("rejected")], expected: "rate_limit: X" },
    { error: "overloaded", expected: "overloaded: X" },
    { error: "server_error", expected: "server_error: X" },
    {
      error: "rate_limit",
      events: [event("rejected", "seven_day")],
      expected: "Quota exceeded: X",
    },
    { result: {}, expected: null },
    { error: "rate_limit", expected: "rate_limit: X" },
    {
      error: "unknown",
      result: { ...failed, api_error_status: 402 },
      expected: "Quota exceeded: X",
    },
    {
      result: { subtype: "error_during_execution", is_error: true, errors: ["E1"] },
      expected: "E1",
    },
    { error: "authentication_failed", expected: "X" },
  ];
  for (const [at, turn] of turns.entries()) {
    const sent = await prompt("go");
    for (const e of turn.events ?? []) fake.emit(e);
    if (turn.error)
      fake.emit({ ...assistant(`m${at}`, [{ type: "text", text: "X" }]), error: turn.error });
    fake.emit(result(sent.uuid, turn.result ?? failed));
    const answer = await sent.answer;
    const label = `turn ${"abcdefghijkl"[at]}`;
    if (turn.expected === null) assert.equal(answer.result?.["stopReason"], "end_turn", label);
    else assert.deepEqual(answer.error, { code: -32603, message: turn.expected }, label);
  }
});
