// A JSON-RPC client over the bridge's two streams, shared by both test layers.

import type { Readable, Writable } from "node:stream";

export interface Message {
  id?: number;
  method?: string;
  params?: Record<string, unknown>;
  result?: Record<string, unknown>;
  error?: { code: number; message: string };
}

export interface Rpc {
  /** Every line the bridge wrote, parsed. */
  received: Message[];
  /** Sends a request and returns its ID with the answer, which rejects when the bridge closes. */
  send(method: string, params: object): { id: number; answer: Promise<Message> };
  request(method: string, params: object): Promise<Message>;
  notify(method: string, params: object): void;
  /** The `update` of each `session/update` notification so far. */
  updates(): Record<string, unknown>[];
  close(reason: string): void;
}

export const rpc = (input: Writable, output: Readable): Rpc => {
  const received: Message[] = [];
  const pending = new Map<number, { resolve(m: Message): void; reject(e: Error): void }>();
  let next = 0;
  let buffer = "";
  let closed: string | undefined;
  input.on("error", () => {});
  output.on("data", (data) => {
    buffer += String(data);
    for (let at = buffer.indexOf("\n"); at >= 0; at = buffer.indexOf("\n")) {
      const message = JSON.parse(buffer.slice(0, at)) as Message;
      buffer = buffer.slice(at + 1);
      received.push(message);
      if (message.id !== undefined) pending.get(message.id)?.resolve(message);
    }
  });
  const write = (message: object) => input.write(`${JSON.stringify(message)}\n`);
  const send: Rpc["send"] = (method, params) => {
    const id = ++next;
    const answer = new Promise<Message>((resolve, reject) => {
      if (closed !== undefined) return reject(new Error(closed));
      pending.set(id, { resolve, reject });
      write({ jsonrpc: "2.0", id, method, params });
    });
    // An answer a test never awaits must not fail the run when the bridge closes.
    answer.catch(() => {});
    return { id, answer };
  };
  return {
    received,
    send,
    request: (method, params) => send(method, params).answer,
    notify: (method, params) => {
      write({ jsonrpc: "2.0", method, params });
    },
    updates: () =>
      received
        .filter((m) => m.method === "session/update")
        .map((m) => m.params?.["update"] as Record<string, unknown>),
    close: (reason) => {
      closed = reason;
      for (const p of pending.values()) p.reject(new Error(reason));
      pending.clear();
    },
  };
};

export const textPrompt = (text: string) => ({ prompt: [{ type: "text", text }] });

/** Polls until `get` returns a value that is not undefined, null, or false. */
export const until = async <T>(
  what: string,
  get: () => T,
  ms = 15_000,
): Promise<NonNullable<Exclude<Awaited<T>, false>>> => {
  const end = Date.now() + ms;
  for (;;) {
    const value = await get();
    if (value !== undefined && value !== null && value !== false)
      return value as NonNullable<Exclude<Awaited<T>, false>>;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
};
