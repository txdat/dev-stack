// The entry: the only module that loads the SDK, so every other one runs without it.

import { writeSync } from "node:fs";
import { query } from "@anthropic-ai/claude-agent-sdk";
import { startServer } from "./acp-server.ts";

const server = startServer({
  query,
  input: process.stdin,
  output: process.stdout,
  exit: (code, cause) => {
    if (cause !== undefined) writeSync(2, `${cause}\n`);
    process.exit(code);
  },
});
// Their default action would end the bridge without stopping the CLI's process tree.
for (const signal of ["SIGTERM", "SIGINT", "SIGHUP"] as const) process.on(signal, server.close);
