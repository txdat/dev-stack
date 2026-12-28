// The SDK's `query`, reduced to what the bridge calls, driven by the test.

import { PassThrough } from "node:stream";
import type { ModelInfo, ModelUsage, Options, Query } from "@anthropic-ai/claude-agent-sdk";
import { startServer } from "../../src/acp-server.ts";
import { rpc, textPrompt, until } from "../rpc.ts";

type Sent = {
  uuid: string;
  client_composed?: boolean;
  message: { content: { type: string; text: string }[] };
};

export const usageOf = (
  input: number,
  output: number,
  thinking: number,
  cacheRead: number,
  cacheWrite: number,
) =>
  ({
    inputTokens: input,
    outputTokens: output,
    thinkingTokens: thinking,
    cacheReadInputTokens: cacheRead,
    cacheCreationInputTokens: cacheWrite,
  }) as ModelUsage;

export const ALL_LEVELS = ["low", "medium", "high", "xhigh", "max"] as const;

export const modelRow = (
  value: string,
  levels?: readonly string[],
  resolvedModel?: string,
): ModelInfo =>
  ({
    value,
    displayName: value,
    description: value,
    ...(resolvedModel === undefined ? {} : { resolvedModel }),
    ...(levels === undefined ? {} : { supportsEffort: true, supportedEffortLevels: levels }),
  }) as ModelInfo;

interface Fake {
  options: Options | undefined;
  sent: Sent[];
  /** The control calls in order, such as `setModel` with its argument. */
  calls: [string, unknown][];
  interrupts: number;
  startup: ModelInfo[];
  /** Rows that `reinitialize()` adds after `setModel()` of the key. */
  added: Record<string, ModelInfo>;
  resumedUsage: Record<string, ModelUsage>;
  emit(message: object): void;
}

const fakeQuery = () => {
  const messages: object[] = [];
  let wake = () => {};
  let current = "";
  const fake: Fake = {
    options: undefined,
    sent: [],
    calls: [],
    interrupts: 0,
    startup: [],
    added: {},
    resumedUsage: {},
    emit: (message) => {
      messages.push(message);
      wake();
    },
  };
  const query = (args: { prompt: string | AsyncIterable<unknown>; options?: Options }) => {
    fake.options = args.options;
    void (async () => {
      for await (const message of args.prompt as AsyncIterable<unknown>)
        fake.sent.push(message as Sent);
    })();
    const stream = (async function* () {
      for (;;) {
        while (messages.length > 0) yield messages.shift();
        await new Promise<void>((resolve) => {
          wake = resolve;
        });
      }
    })();
    const call = (name: string, argument: unknown) => fake.calls.push([name, argument]);
    return Object.assign(stream, {
      initializationResult: async () => ({ models: fake.startup }),
      reinitialize: async () => {
        const row = fake.added[current];
        return { models: row === undefined ? fake.startup : [...fake.startup, row] };
      },
      setModel: async (model: string) => {
        current = model;
        call("setModel", model);
      },
      applyFlagSettings: async (settings: object) => {
        call("applyFlagSettings", settings);
      },
      interrupt: async () => {
        fake.interrupts++;
      },
      usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET: async () => ({
        session: { model_usage: fake.resumedUsage },
      }),
    }) as unknown as Query;
  };
  return { fake, query };
};

export const result = (uuid: string, fields: object = {}) => ({
  type: "result",
  subtype: "success",
  is_error: false,
  result: "done",
  stop_reason: "end_turn",
  modelUsage: {},
  user_message_uuids: [uuid],
  ...fields,
});

/** A bridge on a fake query, with the client that drives it. */
export const bridge = (pluginDirs: readonly string[] = []) => {
  const { fake, query } = fakeQuery();
  const input = new PassThrough();
  const output = new PassThrough();
  startServer({ query, input, output, exit: () => {}, pluginDirs });
  const client = rpc(input, output);
  const open = async () => {
    const answer = await client.request("session/new", { cwd: "/w", mcpServers: [] });
    return answer.result?.["sessionId"] as string;
  };
  /** Sends a prompt and waits until the SDK got its message. */
  const prompt = async (text: string) => {
    const before = fake.sent.length;
    const request = client.send("session/prompt", textPrompt(text));
    const message = await until("the prompt's message", () => fake.sent[before]);
    return { ...request, uuid: message.uuid, message };
  };
  const settle = () => new Promise((resolve) => setTimeout(resolve, 10));
  /** Sends a prompt without waiting for the SDK to get it, as the bridge may refuse it. */
  const add = async (text: string) => {
    const request = client.send("session/prompt", textPrompt(text));
    await settle();
    return request;
  };
  /** The answer to a request, if the bridge has written it. */
  const answerTo = (id: number) => client.received.find((m) => m.id === id);
  return { fake, client, open, prompt, add, answerTo, settle };
};
