// The entry: the only module that loads the SDK, so every other one runs without it.

import { statSync, writeSync } from "node:fs";
import { isAbsolute } from "node:path";
import { parseArgs } from "node:util";
import { query } from "@anthropic-ai/claude-agent-sdk";
import { startServer } from "./acp-server.ts";
import { messageOf } from "./errors.ts";

// Checked before any request is served: a missing plugin would start a worker without its gates,
// and a relative path would resolve against each worker's own workspace.
const pluginDirsOf = (): string[] => {
  const { values } = parseArgs({ options: { "plugin-dir": { type: "string", multiple: true } } });
  const dirs = values["plugin-dir"] ?? [];
  for (const dir of dirs)
    if (!isAbsolute(dir) || !statSync(dir).isDirectory())
      throw new Error(`--plugin-dir takes the absolute path of a directory, not ${dir}`);
  return dirs;
};

let pluginDirs: string[];
try {
  pluginDirs = pluginDirsOf();
} catch (error) {
  writeSync(2, `claude-acp: ${messageOf(error)}\n`);
  process.exit(1);
}

const server = startServer({
  query,
  input: process.stdin,
  output: process.stdout,
  pluginDirs,
  exit: (code, cause) => {
    if (cause !== undefined) writeSync(2, `${cause}\n`);
    process.exit(code);
  },
});
// Their default action would end the bridge without stopping the CLI's process tree.
for (const signal of ["SIGTERM", "SIGINT", "SIGHUP"] as const) process.on(signal, server.close);
