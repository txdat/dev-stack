import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const README = join(import.meta.dirname, "../../README.md");

test("the README gives every step to run a worker, and its limits", () => {
  assert.ok(existsSync(README), "README.md");
  const readme = readFileSync(README, "utf8");
  const lines = readme.split("\n");
  assert.ok(lines.includes("npm run build"), "npm run build");
  assert.ok(
    lines.some(
      (line, at) => line === "npm ci --ignore-scripts" && lines[at + 1] === "npm run build:claude",
    ),
    "the plugin's build directly after its install",
  );
  // Without the flag, the root's install script changes the reader's harness plugins.
  assert.doesNotMatch(readme, /npm (ci|install)(?! --ignore-scripts)/);
  const steps = [
    "npm ci --ignore-scripts",
    "npm run build:claude",
    "0.5.2",
    "ANTHROPIC_API_KEY",
    "ENABLE_PROMPT_CACHING_1H",
    "dist/dev",
    "plugins/dev",
    "PI_SWARM_DIR",
    "npm run test:e2e",
  ];
  const limits = [
    "CLAUDE.md",
    "auto memory",
    "managed settings",
    "CronCreate",
    "ListAgents",
    "Monitor",
    "ReportFindings",
    "bundled skills",
    "ScheduleWakeup",
    "SendMessage",
    "Workflow",
    "CLAUDE_CODE_EFFORT_LEVEL",
    "ANTHROPIC_DEFAULT_OPUS_MODEL",
    "ANTHROPIC_DEFAULT_SONNET_MODEL",
    "ANTHROPIC_DEFAULT_HAIKU_MODEL",
    "ANTHROPIC_DEFAULT_FABLE_MODEL",
    "workerThinkingLevel",
    "long text reply",
    "SIGKILL",
    "crash of the CLI",
    "nohup",
    "failed turn",
  ];
  for (const term of [...steps, ...limits]) assert.ok(readme.includes(term), term);
});
