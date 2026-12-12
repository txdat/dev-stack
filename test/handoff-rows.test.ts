// Handoff tables name each row's agent and job; a Chunk job runs no plan phase, so a row that pairs
// it with a gated phase hands the worker a skill the gate always blocks (issue #112).
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { test } from "node:test";
import { GATED_PHASES } from "../plugins/dev/hooks/commands.ts";

const SKILLS = path.join(import.meta.dirname, "../plugins/dev/skills");

/** Each handoff row's "Agent, job" cell, by file and row text. */
const agentJobCells = (): { file: string; cell: string }[] => {
  const cells: { file: string; cell: string }[] = [];
  for (const rel of fs.readdirSync(SKILLS, { recursive: true, encoding: "utf8" })) {
    if (!rel.endsWith(".md")) continue;
    let column = -1;
    for (const line of fs.readFileSync(path.join(SKILLS, rel), "utf8").split("\n")) {
      if (!line.startsWith("|")) {
        column = -1;
        continue;
      }
      const row = line.split("|").map((c) => c.trim());
      // The header row sets the column; a table without one has none.
      if (column < 0) {
        column = row.indexOf("Agent, job");
        continue;
      }
      const cell = row[column];
      if (cell !== undefined && !/^-+$/.test(cell)) cells.push({ file: rel, cell });
    }
  }
  return cells;
};

test("handoff tables exist to check", () => {
  assert.ok(agentJobCells().some(({ cell }) => /\bChunk\b/.test(cell)));
});

test("no handoff row gives a Chunk job a gated phase", () => {
  const bad = agentJobCells().filter(
    ({ cell }) =>
      /\bChunk\b/.test(cell) && GATED_PHASES.some((p) => cell.toLowerCase().includes(p)),
  );
  assert.deepEqual(bad, []);
});
