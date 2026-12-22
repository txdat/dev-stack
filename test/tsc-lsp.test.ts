// The typescript-lsp plugin's relay: it pushes the diagnostics `tsc --lsp` only gives on request,
// drops them once the file is fixed, passes other requests through, and ends with its client.

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import * as fs from "node:fs";
import * as path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { PLUGIN, tmp } from "./helpers.ts";

const ROOT = path.resolve(PLUGIN, "../..");
const LSP = path.join(ROOT, "plugins/typescript-lsp");

// biome-ignore lint/suspicious/noExplicitAny: LSP payloads are read field by field.
type Message = any;

test("the relay pushes diagnostics on open and change, and relays requests", {
  timeout: 30_000,
}, async () => {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(LSP, ".claude-plugin/plugin.json"), "utf8"),
  );
  const { command, args } = manifest.lspServers.typescript;
  assert.equal(command, "node");

  const dir = tmp("tsc-lsp-test");
  fs.writeFileSync(path.join(dir, "tsconfig.json"), '{"compilerOptions":{"strict":true}}');
  const file = path.join(dir, "a.ts");
  // The non-ASCII text makes byte and character lengths differ.
  const text = (value: string) => `// tiếng Việt\nexport const a: number = ${value};\n`;
  fs.writeFileSync(file, text('"x"'));
  const uri = pathToFileURL(file).href;

  const relay = spawn(
    process.execPath,
    args.map((arg: string) => arg.replace(/^\$\{CLAUDE_PLUGIN_ROOT\}/, LSP)),
    {
      cwd: dir,
      stdio: ["pipe", "pipe", "inherit"],
      env: {
        ...process.env,
        PATH: `${path.join(ROOT, "node_modules/.bin")}:${process.env["PATH"]}`,
      },
    },
  );
  const seen: Message[] = [];
  let wake = () => {};
  let buffer = Buffer.alloc(0);
  const send = (message: Message) => {
    const body = JSON.stringify({ jsonrpc: "2.0", ...message });
    relay.stdin.write(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`);
  };
  relay.stdout.on("data", (chunk: Buffer) => {
    buffer = Buffer.concat([buffer, chunk]);
    for (;;) {
      const header = buffer.indexOf("\r\n\r\n");
      if (header < 0) break;
      const end = header + 4 + Number(/\d+/.exec(buffer.toString("latin1", 0, header))?.[0]);
      if (buffer.length < end) break;
      const message = JSON.parse(buffer.toString("utf8", header + 4, end));
      buffer = buffer.subarray(end);
      if (message.method && message.id !== undefined) send({ id: message.id, result: null });
      else seen.push(message);
    }
    wake();
  });
  const next = async (match: (message: Message) => boolean): Promise<Message> => {
    for (;;) {
      const index = seen.findIndex(match);
      if (index >= 0) return seen.splice(index, 1)[0];
      await new Promise<void>((resolve) => {
        wake = resolve;
      });
    }
  };
  const pushed = async () =>
    (
      await next((m) => m.method === "textDocument/publishDiagnostics" && m.params.uri === uri)
    ).params.diagnostics.map((d: Message) => d.code);

  try {
    const rootUri = pathToFileURL(dir).href;
    send({ id: 1, method: "initialize", params: { processId: null, rootUri, capabilities: {} } });
    assert.ok((await next((m) => m.id === 1)).result.capabilities);
    send({ method: "initialized", params: {} });
    const textDocument = { uri, languageId: "typescript", version: 1, text: text('"x"') };
    send({ method: "textDocument/didOpen", params: { textDocument } });
    assert.deepEqual(await pushed(), [2322]);

    send({
      method: "textDocument/didChange",
      params: { textDocument: { uri, version: 2 }, contentChanges: [{ text: text("1") }] },
    });
    assert.deepEqual(await pushed(), []);

    const position = { line: 1, character: 13 };
    send({ id: 2, method: "textDocument/hover", params: { textDocument: { uri }, position } });
    assert.match(JSON.stringify((await next((m) => m.id === 2)).result), /const a: number/);

    const closed = once(relay, "close");
    relay.stdin.end();
    await closed;
  } finally {
    relay.kill();
  }
});
