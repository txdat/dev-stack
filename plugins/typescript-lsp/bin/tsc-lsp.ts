// Runs TypeScript 7's language server (`tsc --lsp`) for Claude Code. The server reports a source
// file's diagnostics only on request, while Claude Code only listens for pushed ones, so this
// relay requests them after each open, change, or save and pushes the answer. Every other message
// passes through byte for byte.

import { spawn } from "node:child_process";
import type { Readable } from "node:stream";

interface Message {
  id?: number | string | null;
  method?: string;
  // biome-ignore lint/suspicious/noExplicitAny: LSP payloads are read field by field.
  params?: any;
  // biome-ignore lint/suspicious/noExplicitAny: as above.
  result?: any;
}

// Joins the edits of one tool call into one request.
const DEBOUNCE_MS = 150;
const SEPARATOR = "\r\n\r\n";

const server = spawn("tsc", ["--lsp", "--stdio"], { stdio: ["pipe", "pipe", "inherit"] });

const frame = (message: Message): Buffer => {
  const body = Buffer.from(JSON.stringify({ jsonrpc: "2.0", ...message }));
  return Buffer.concat([Buffer.from(`Content-Length: ${body.length}${SEPARATOR}`), body]);
};

const onMessage = (stream: Readable, handle: (message: Message, raw: Buffer) => void): void => {
  let buffer = Buffer.alloc(0);
  stream.on("data", (chunk: Buffer) => {
    buffer = Buffer.concat([buffer, chunk]);
    for (;;) {
      const header = buffer.indexOf(SEPARATOR);
      if (header < 0) return;
      const length = /Content-Length: *(\d+)/i.exec(buffer.toString("latin1", 0, header))?.[1];
      if (length === undefined) throw new Error("LSP message without Content-Length");
      const start = header + SEPARATOR.length;
      const end = start + Number(length);
      if (buffer.length < end) return;
      const raw = buffer.subarray(0, end);
      buffer = buffer.subarray(end);
      handle(JSON.parse(raw.toString("utf8", start)), raw);
    }
  });
};

const timers = new Map<string, NodeJS.Timeout>();
// The newest request per file; an answer to an older one describes text that has since changed.
const latest = new Map<string, string>();
const requests = new Map<string, string>();
let sequence = 0;

const forget = (uri: string): void => {
  clearTimeout(timers.get(uri));
  timers.delete(uri);
  latest.delete(uri);
};

const requestDiagnostics = (uri: string): void => {
  forget(uri);
  timers.set(
    uri,
    setTimeout(() => {
      timers.delete(uri);
      const id = `tsc-lsp-${++sequence}`;
      latest.set(uri, id);
      requests.set(id, uri);
      server.stdin.write(
        frame({ id, method: "textDocument/diagnostic", params: { textDocument: { uri } } }),
      );
    }, DEBOUNCE_MS),
  );
};

onMessage(process.stdin, (message, raw) => {
  server.stdin.write(raw);
  switch (message.method) {
    case "textDocument/didOpen":
    case "textDocument/didChange":
    case "textDocument/didSave":
      requestDiagnostics(message.params.textDocument.uri);
      break;
    case "textDocument/didClose":
      forget(message.params.textDocument.uri);
  }
});

onMessage(server.stdout, (message, raw) => {
  const id = typeof message.id === "string" ? message.id : "";
  const uri = message.method === undefined ? requests.get(id) : undefined;
  if (uri !== undefined) {
    requests.delete(id);
    if (latest.get(uri) !== id || message.result?.kind !== "full") return;
    const params = { uri, diagnostics: message.result.items };
    process.stdout.write(frame({ method: "textDocument/publishDiagnostics", params }));
    return;
  }
  // The server pushes an empty list for source files, which would clear the requested one.
  if (
    message.method === "textDocument/publishDiagnostics" &&
    /\.[cm]?[jt]sx?$/.test(message.params.uri)
  )
    return;
  process.stdout.write(raw);
});

process.stdin.on("end", () => server.stdin.end());
// A write after the server exits fails here; its exit handler ends the relay.
server.stdin.on("error", () => {});
server.on("error", (error) => {
  process.stderr.write(`tsc-lsp: cannot run tsc: ${error.message}\n`);
  process.exit(1);
});
server.on("close", (code) => process.exit(code ?? 1));
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.on(signal, () => server.kill(signal));
}
