// Builds dist/dev, the plugin for Claude Code, Pi, DSH, and OpenCode: the common build plus the
// Claude Code manifest, hooks.json, and the engine-side hooks module.
// Usage: node scripts/build.ts [--out <dir>]

import * as fs from "node:fs";
import * as path from "node:path";
import { dropHarnessRules, main, SRC } from "./build-lib.ts";

const CLAUDE_COPY = [".claude-plugin/plugin.json", "hooks/hooks.json"];

main("build.ts", "dev", {
  configs: ["tsconfig.build.json", "tsconfig.build-engine.json"],
  finish: (work) => {
    // dist/dev serves Pi, DSH, and OpenCode too, and only their adapters inject these rules.
    dropHarnessRules(work, ["delegation-pi.md", "delegation-opencode.md", "delegation-dsh.md"]);
    for (const rel of CLAUDE_COPY)
      fs.cpSync(path.join(SRC, rel), path.join(work, rel), { recursive: true });
  },
});
