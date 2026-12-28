import assert from "node:assert/strict";
import { test } from "node:test";
import { ALL_LEVELS, bridge, modelRow, result } from "./fake-query.ts";

const HAIKU = "claude-haiku-4-5-20251001";

const session = async () => {
  const b = bridge();
  b.fake.startup = [modelRow("sonnet", ALL_LEVELS, "claude-sonnet-5-6"), modelRow(HAIKU)];
  b.fake.added = {
    "claude-opus-4-5": modelRow("claude-opus-4-5", ["low", "medium", "high"]),
  };
  await b.open();
  const model = async (modelId: string) =>
    assert.equal((await b.client.request("session/set_model", { modelId })).error, undefined);
  const level = (value: string) =>
    b.client.request("session/set_config_option", { configId: "effort", value });
  const applied = () =>
    b.fake.calls.filter(([name]) => name === "applyFlagSettings").map(([, settings]) => settings);
  return { ...b, model, level, applied };
};

test("no level is set unless one is requested", async () => {
  const { fake, model, prompt, applied } = await session();
  await model("sonnet");
  const sent = await prompt("hi");
  fake.emit(result(sent.uuid));
  await sent.answer;
  assert.deepEqual(fake.calls, [["setModel", "sonnet"]]);
  assert.deepEqual(applied(), []);
});

test("supported levels come from the selected model's current entry", async () => {
  const { model, level, applied } = await session();
  for (const id of ["claude-opus-4-5", "sonnet[1m]", "SONNET"]) {
    await model(id);
    assert.equal((await level("high")).error, undefined, id);
    if (id !== "claude-opus-4-5") continue;
    const refused = await level("xhigh");
    assert.equal(refused.error?.code, -32602);
    assert.match(refused.error?.message ?? "", /low, medium, high$/);
  }
  assert.deepEqual(applied(), Array(3).fill({ effortLevel: "high" }));
  await model(HAIKU);
  const before = applied().length;
  const none = await level("high");
  assert.equal(none.error?.code, -32602);
  assert.match(none.error?.message ?? "", new RegExp(`${HAIKU}.*no thinking levels`));
  assert.equal(applied().length, before);
});

test("a model without levels clears the level for good", async () => {
  const { model, level, applied } = await session();
  await model("sonnet");
  await level("high");
  await model(HAIKU);
  assert.deepEqual(applied(), [{ effortLevel: "high" }, { effortLevel: null }]);
  await model("sonnet");
  assert.equal(applied().length, 2);
});
