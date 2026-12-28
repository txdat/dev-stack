import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const README = join(import.meta.dirname, "../../README.md");

test("the README gives every step to run a worker, and its limits", () => {
  assert.ok(existsSync(README), "README.md");
  const readme = readFileSync(README, "utf8");
  const lines = readme.split("\n");
  for (const line of ["npm ci", "npm run build"]) assert.ok(lines.includes(line), line);
  const steps = [
    "npm ci --ignore-scripts",
    "npm run build:claude",
    "0.5.2",
    "ANTHROPIC_API_KEY",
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
    "nohup",
    "failed turn",
  ];
  for (const term of [...steps, ...limits]) assert.ok(readme.includes(term), term);
});
