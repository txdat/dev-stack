// A local Messages API for the bundled CLI: it shows the exact requests and spends no tokens.

import { randomUUID } from "node:crypto";
import { createServer, type ServerResponse } from "node:http";

interface Block {
  type: "text" | "tool_use";
  text?: string;
  name?: string;
  input?: object;
}

export interface Reply {
  blocks?: Block[];
  /** Milliseconds between text deltas. */
  slow?: number;
  /** Milliseconds before the reply. */
  delay?: number;
  status?: number;
  headers?: Record<string, string>;
  json?: object;
}

export interface Request {
  model: string;
  effort: string | undefined;
  /** All messages, and those after the last assistant message, as JSON text. */
  all: string;
  last: string;
  /** The whole request body, system prompt and tools included. */
  body: string;
}

export const text = (value: string, slow?: number): Reply => ({
  blocks: [{ type: "text", text: value }],
  ...(slow === undefined ? {} : { slow }),
});
export const tool = (name: string, input: object): Reply => ({
  blocks: [{ type: "tool_use", name, input }],
});
export const failure = (
  status: number,
  type: string,
  message: string,
  headers: Record<string, string> = {},
): Reply => ({ status, headers, json: { type: "error", error: { type, message } } });

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const stream = async (res: ServerResponse, message: object, reply: Reply, output: number) => {
  const event = (type: string, data: object) =>
    res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
  const blocks = reply.blocks ?? [];
  event("message_start", { message });
  for (const [index, block] of blocks.entries()) {
    if (block.type === "tool_use") {
      const id = `toolu_${randomUUID()}`;
      event("content_block_start", {
        index,
        content_block: { type: "tool_use", id, name: block.name, input: {} },
      });
      const json = JSON.stringify(block.input);
      event("content_block_delta", {
        index,
        delta: { type: "input_json_delta", partial_json: json },
      });
    } else {
      event("content_block_start", { index, content_block: { type: "text", text: "" } });
      for (const part of block.text?.match(/.{1,10}/gs) ?? []) {
        if (res.destroyed) return;
        event("content_block_delta", { index, delta: { type: "text_delta", text: part } });
        if (reply.slow) await sleep(reply.slow);
      }
    }
    event("content_block_stop", { index });
  }
  const stop = blocks.some((b) => b.type === "tool_use") ? "tool_use" : "end_turn";
  event("message_delta", {
    delta: { stop_reason: stop, stop_sequence: null },
    usage: { output_tokens: output },
  });
  event("message_stop", {});
  res.end();
};

/**
 * `script` answers agent requests, those with a non-empty `tools`; undefined answers "ok". Each
 * agent request reports 100 input, 20 output, 10 cache read, and 5 cache write tokens; the CLI's
 * own requests report none. `side` delays the CLI's own requests, such as the session title.
 */
export const fakeApi = async (
  script: (request: Request) => Reply | undefined = () => undefined,
  side = 0,
) => {
  const requests: Request[] = [];
  const others: Request[] = [];
  const server = createServer((req, res) => {
    let raw = "";
    req.on("data", (data) => {
      raw += data;
    });
    req.on("end", async () => {
      // biome-ignore lint/suspicious/noExplicitAny: the request body of an HTTP API
      let body: any = {};
      try {
        body = JSON.parse(raw);
      } catch {
        // A request without a body.
      }
      const agent = body.tools?.length > 0;
      const messages: { role: string }[] = body.messages ?? [];
      const request: Request = {
        model: body.model,
        effort: body.output_config?.effort,
        all: JSON.stringify(messages),
        last: JSON.stringify(
          messages.slice(messages.findLastIndex((m) => m.role === "assistant") + 1),
        ),
        body: raw,
      };
      (agent ? requests : others).push(request);
      let reply = agent ? script(request) : undefined;
      if (!agent) await sleep(side);
      if (body.max_tokens === 1 && body.model === "claude-nope")
        reply = failure(404, "not_found_error", "model: claude-nope");
      reply ??= text(agent ? "ok" : '{"title":"t"}');
      if (reply.delay) await sleep(reply.delay);
      if (reply.status !== undefined) {
        res.writeHead(reply.status, { "content-type": "application/json", ...reply.headers });
        res.end(JSON.stringify(reply.json));
        return;
      }
      const usage = agent
        ? {
            input_tokens: 100,
            output_tokens: 1,
            cache_read_input_tokens: 10,
            cache_creation_input_tokens: 5,
          }
        : { input_tokens: 0, output_tokens: 0 };
      const message = {
        id: `msg_${randomUUID()}`,
        type: "message",
        role: "assistant",
        model: body.model,
        content: [] as Block[],
        stop_reason: null as string | null,
        stop_sequence: null,
        usage,
      };
      const headers = agent ? reply.headers : { "anthropic-ratelimit-unified-status": "allowed" };
      if (!body.stream) {
        res.writeHead(200, { "content-type": "application/json", ...headers });
        res.end(JSON.stringify({ ...message, content: reply.blocks, stop_reason: "end_turn" }));
        return;
      }
      res.writeHead(200, { "content-type": "text/event-stream", ...headers });
      await stream(res, message, reply, agent ? 20 : 0);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as { port: number };
  return {
    requests,
    others,
    url: `http://127.0.0.1:${address.port}`,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
};
