import assert from "node:assert/strict";
import { type TestContext, test } from "node:test";
import { until } from "../rpc.ts";
import { failure, type Request, text, tool } from "./fake-api.ts";
import { alive, descendants, duration, signal, sleepers, swarm, world } from "./harness.ts";

test("pi-swarm's model and thinking level reach the API exactly", async (t) => {
  const w = await world(t, undefined, {
    env: {
      CLAUDE_CODE_EFFORT_LEVEL: "low",
      ANTHROPIC_DEFAULT_HAIKU_MODEL: "claude-opus-4-6",
      ANTHROPIC_DEFAULT_SONNET_MODEL: "claude-opus-4-6",
    },
  });
  const s = await swarm(w);
  const requestFor = (marker: string) => w.api.requests.find((r) => r.all.includes(marker));
  await s.add("first", "claude#haiku", "MARK-FIRST");
  await s.state("first", "waiting");
  await s.add("second", "claude#sonnet:high", "MARK-SECOND");
  await s.state("second", "waiting");
  assert.equal(requestFor("MARK-FIRST")?.model, "claude-haiku-5-5");
  assert.equal(requestFor("MARK-SECOND")?.model, "claude-sonnet-5-6");
  assert.equal(requestFor("MARK-SECOND")?.effort, "high");
});

test("an unknown model fails swarm add and leaves no worker process", async (t) => {
  const w = await world(t);
  const s = await swarm(w);
  await assert.rejects(s.add("w", "claude#claude-nope"), /Unknown model ID: claude-nope/);
  await until("no bridge left", () => s.bridges().length === 0);
});

test("an unsupported thinking level fails swarm add with the supported ones", async (t) => {
  const w = await world(t);
  const s = await swarm(w);
  await assert.rejects(s.add("w", "claude#sonnet:minimal"), (error: Error) => {
    for (const part of ["minimal", "sonnet", "low, medium, high, xhigh, max"])
      assert.ok(error.message.includes(part), error.message);
    return true;
  });
});

test("a model switch keeps the level, lowered once and never raised again", async (t) => {
  const w = await world(t);
  const s = await swarm(w);
  await s.add("w", "claude#sonnet:xhigh");
  await s.state("w", "waiting");
  const seen: [string, string | undefined][] = [];
  for (const [at, model] of ["claude#opus", "claude#claude-opus-4-6", "claude#sonnet"].entries()) {
    await s.actions.model("coordinator", { name: "w", model });
    await s.post(`@w MENTION-${at}`);
    const request = await until(`the request after ${model}`, () =>
      w.api.requests.find((r) => r.last.includes(`MENTION-${at}`)),
    );
    await s.state("w", "waiting");
    seen.push([request.model, request.effort]);
  }
  assert.deepEqual(seen, [
    ["claude-opus-5-6", "xhigh"],
    ["claude-opus-4-6", "high"],
    ["claude-sonnet-5-6", "high"],
  ]);
});

test("pi-swarm stops or keeps a failed worker by its error, and both recover", async (t) => {
  const failed = new Set<string>();
  const w = await world(t, (r: Request) => {
    const worker = r.all.includes("MARK-CREDIT") ? "credit" : "server";
    if (failed.has(worker)) return text("ok");
    failed.add(worker);
    return worker === "credit"
      ? failure(
          400,
          "invalid_request_error",
          "Your credit balance is too low to access the Anthropic API.",
        )
      : failure(500, "api_error", "Internal server error");
  });
  const s = await swarm(w);
  for (const [name, marker, state, error] of [
    ["credit", "MARK-CREDIT", "stopped", "Credit balance"],
    ["server", "MARK-SERVER", "waiting", "Internal server error"],
  ] as const) {
    await s.add(name, "claude#sonnet", marker);
    await s.state(name, state);
    const replies = () =>
      s.posts().filter((p) => p.member === name && !p.text.includes(`worker "${name}"`));
    assert.deepEqual(
      replies().filter((p) => p.text.includes(error)),
      [],
    );
    await s.post(`@${name} again`);
    await until(`${name}'s reply`, () => replies().some((p) => p.text === "ok"));
  }
});

test("killing a worker leaves no process, even a detached or restarted command", async (t) => {
  const first = duration(1);
  const second = duration(2);
  const w = await world(t, () =>
    tool("Bash", { command: `setsid sleep ${first} & while :; do sleep ${second}; done` }),
  );
  const s = await swarm(w);
  await s.add("w", "claude#sonnet");
  await until("both sleeps", () => sleepers(first).length > 0 && sleepers(second).length > 0);
  const recorded = s.bridges().flatMap((pid) => [pid, ...descendants(pid)]);
  w.defer(() => {
    for (const pid of [...recorded, ...sleepers(first), ...sleepers(second)]) signal(pid);
  });
  assert.ok(recorded.includes(sleepers(first)[0] as number));
  await s.actions.kill("coordinator", "w");
  await new Promise((resolve) => setTimeout(resolve, 500));
  assert.deepEqual(recorded.filter(alive), []);
  assert.deepEqual([...sleepers(first), ...sleepers(second)], []);
});

/** A worker that gets two mentions while its command runs, up to the end of its turn. */
const mentionedWorker = async (t: TestContext) => {
  let n = 0;
  const w = await world(t, () =>
    ++n === 1 ? tool("Bash", { command: "sleep 2; echo CMD-DONE" }) : text("[done] FINAL"),
  );
  const s = await swarm(w);
  await s.add("w", "claude#sonnet");
  await until("the command", () => {
    const own = s.bridges().flatMap(descendants);
    return sleepers("2").some((pid) => own.includes(pid));
  });
  await s.post("@w SECOND");
  await s.post("@w THIRD");
  await s.state("w", "waiting");
  return { w, s };
};

test("two mentions join a running worker, which replies once", async (t) => {
  const { w, s } = await mentionedWorker(t);
  assert.equal(w.api.requests.length, 2);
  for (const part of ["CMD-DONE", "SECOND", "THIRD"])
    assert.ok(w.api.requests[1]?.last.includes(part), part);
  const finals = s.posts().filter((p) => p.member === "w" && p.text.includes("FINAL"));
  assert.equal(finals.length, 1);
});

test("a turn that mentions joined records its usage once", async (t) => {
  const { w, s } = await mentionedWorker(t);
  await new Promise((resolve) => setTimeout(resolve, 500));
  assert.equal(w.api.requests.length, 2);
  assert.equal(s.usage.length, 1);
  assert.partialDeepStrictEqual(s.usage[0]?.usage, {
    input: 200,
    output: 40,
    cacheRead: 20,
    cacheWrite: 10,
    totalTokens: 270,
  });
});
