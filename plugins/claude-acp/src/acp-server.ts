// The Agent Client Protocol over newline-delimited JSON-RPC.

import { randomUUID } from "node:crypto";
import type { Readable, Writable } from "node:stream";
import type { query } from "@anthropic-ai/claude-agent-sdk";
import { messageOf, RpcError } from "./errors.ts";
import { Session, type Start } from "./session.ts";

interface ServerOptions {
  query: typeof query;
  input: Readable;
  output: Writable;
  /** The plugin directories that the session loads. */
  pluginDirs: readonly string[];
  /** Ends the process, writing `cause` to stderr first. */
  exit(code: number, cause?: string): void;
}

interface Params {
  cwd: string;
  sessionId: string;
  modelId: string;
  configId: string;
  value: string;
  prompt: readonly { type: string; text?: string }[];
}

/** The option that pi-swarm's profile names for the thinking level. */
const LEVEL_OPTION = "effort";

export const startServer = ({ query, input, output, pluginDirs, exit }: ServerOptions) => {
  let session: Session | undefined;
  let sessionId = "";
  let ready = false;
  let silent = false;
  const write = (message: object) => {
    if (!silent) output.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
  };
  // A client that is gone ends the input too.
  output.on("error", () => {});

  const openSession = async (cwd: string, id: string, start: Start) => {
    if (session) throw new RpcError(-32600, "This process already has its session");
    sessionId = id;
    session = new Session(query, cwd, pluginDirs, start, {
      update: (update) => write({ method: "session/update", params: { sessionId, update } }),
      dying: () => {
        silent = true;
      },
      died: (cause) => exit(1, cause),
    });
    await session.open("resume" in start);
    ready = true;
  };
  // A session whose opening failed keeps its claim, but would never answer a prompt.
  const opened = (): Session => {
    if (!session || !ready) throw new RpcError(-32600, "No session is open");
    return session;
  };

  const methods: Record<string, (params: Params) => object | Promise<object>> = {
    initialize: () => ({
      protocolVersion: 1,
      agentCapabilities: { sessionCapabilities: { resume: {} } },
    }),
    "session/new": async ({ cwd }) => {
      const id = randomUUID();
      await openSession(cwd, id, { sessionId: id });
      return { sessionId: id };
    },
    "session/resume": async ({ cwd, sessionId: id }) => {
      await openSession(cwd, id, { resume: id });
      return {};
    },
    "session/set_model": async ({ modelId }) => {
      await opened().setModel(modelId);
      return {};
    },
    "session/set_config_option": async ({ configId, value }) => {
      if (configId !== LEVEL_OPTION)
        throw new RpcError(-32602, `Unknown config option: ${configId}`);
      await opened().setLevel(value);
      return { configOptions: [] };
    },
    "session/prompt": ({ prompt }) => {
      const text = prompt.map((block) => {
        if (block.type !== "text" || typeof block.text !== "string")
          throw new RpcError(-32602, `Unsupported prompt block: ${block.type}`);
        return block.text;
      });
      return opened().prompt(text);
    },
    "session/cancel": () => {
      session?.cancel();
      return {};
    },
  };

  const answer = async (line: string) => {
    let request: { id?: number | string; method: string; params: Params };
    try {
      request = JSON.parse(line);
    } catch {
      return;
    }
    const { id, method, params } = request;
    try {
      const handler = Object.hasOwn(methods, method) ? methods[method] : undefined;
      if (!handler) throw new RpcError(-32601, `Method not found: ${method}`);
      const result = await handler(params);
      if (id !== undefined) write({ id, result });
    } catch (error) {
      const code = error instanceof RpcError ? error.code : -32603;
      if (id !== undefined) write({ id, error: { code, message: messageOf(error) } });
    }
  };

  const close = () => {
    silent = true;
    session?.close();
    exit(0);
  };
  // Only "\n" ends a message: JSON.stringify leaves U+2028 and U+2029 raw, and readline would split
  // on them too, so a prompt that holds one would never be answered.
  let parts: string[] = [];
  input.setEncoding("utf8");
  input.on("data", (chunk: string) => {
    const [head = "", ...lines] = chunk.split("\n");
    parts.push(head);
    for (const line of lines) {
      void answer(parts.join(""));
      parts = [line];
    }
  });
  input.on("end", () => {
    void answer(parts.join(""));
    close();
  });
  return { close };
};
