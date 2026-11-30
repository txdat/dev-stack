// The prose set (AGENTS.md — Changing rules step 2) holds to AGENTS.md — Wording and Length: no
// banned word, and no unit over a Length limit outside test/prose-baseline.json, whose entries
// may only shrink. After splitting a unit, rewrite the baseline with
// PROSE_BASELINE=update node --test --test-isolation=none test/prose.test.ts

import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { test } from "node:test";
import {
  allUnits,
  type Baseline,
  bannedIn,
  bannedWords,
  compare,
  INJECTED,
  injectedUnits,
  markdownUnits,
  overLimit,
  ROOT,
  sentences,
  stringLiterals,
} from "./prose.ts";

const BASELINE = path.join(ROOT, "test/prose-baseline.json");

test("the prose set uses no banned word from AGENTS.md — Wording", () => {
  const banned = bannedWords();
  assert.deepEqual(banned, [
    "should",
    "consider",
    "try to",
    "ideally",
    "as needed",
    "appropriate",
    "if relevant",
  ]);
  const hits = allUnits().flatMap((u) =>
    bannedIn(u.text, banned).map((w) => `${u.file}#${u.section}: ${w}`),
  );
  assert.deepEqual(hits, []);
});

test("no unit exceeds AGENTS.md — Length outside the baseline, and the baseline only shrinks", () => {
  const found = overLimit(allUnits());
  if (process.env["PROSE_BASELINE"] === "update") {
    const old = JSON.parse(fs.readFileSync(BASELINE, "utf8")) as Baseline;
    const grown = compare(found, old).filter(
      (p) => !p.startsWith("changed") && !p.startsWith("stale"),
    );
    assert.deepEqual(grown, [], "split these before updating the baseline");
    fs.writeFileSync(BASELINE, `${JSON.stringify(found, null, 2)}\n`);
  }
  const baseline = JSON.parse(fs.readFileSync(BASELINE, "utf8")) as Baseline;
  assert.deepEqual(compare(found, baseline), []);
});

test("every injected rule file yields prose units", () => {
  for (const f of INJECTED)
    assert.ok(injectedUnits(f, fs.readFileSync(path.join(ROOT, f), "utf8")).length > 0, f);
});

test("units are paragraphs and list items outside frontmatter, fences, tables, and headings", () => {
  const md = [
    "---",
    "name: x",
    "description: one two three four",
    "---",
    "# Title",
    "",
    "First para line one",
    "continues here.",
    "",
    "- Item [link text](../a.md#b) one.",
    "  more of item.",
    "1. Numbered `a b c` item.",
    "",
    "| a | b |",
    "|---|---|",
    "```",
    "code words here",
    "```",
    "## Sub Head",
    "Last.",
  ].join("\n");
  const units = markdownUnits("f.md", md);
  assert.deepEqual(
    units.map((u) => [u.section, u.text, u.words]),
    [
      ["title", "First para line one continues here.", 6],
      ["title", "Item [link text](../a.md#b) one. more of item.", 7],
      ["title", "Numbered `a b c` item.", 5],
      ["sub-head", "Last.", 1],
    ],
  );
});

test("sentences split outside backticks and abbreviations, after closing brackets", () => {
  assert.deepEqual(sentences("Run `a. b` now. Then stop, e.g. here (see it.) Use plan A. Done"), [
    "Run `a. b` now.",
    "Then stop, e.g. here (see it.)",
    "Use plan A.",
    "Done",
  ]);
});

test("string literals skip comments and regex literals and include nested templates", () => {
  const code = [
    '// "Not a literal" in a comment',
    "const re = /[\"'`]/g; const d = a / b / c;",
    // biome-ignore lint/suspicious/noTemplateCurlyInString: TypeScript source under test
    "const t = `You are ${`dev-${role}`} here ${f({ a: 'inner' })} now`;",
    "/* 'skipped' */ const s = 'plain \\'quoted\\'';",
  ].join("\n");
  assert.deepEqual(stringLiterals(code), [
    "dev-X",
    "inner",
    "You are X here X now",
    "plain \\'quoted\\'",
  ]);
});

test("banned words match whole words outside backticks, in any case", () => {
  const banned = ["should", "try to"];
  assert.deepEqual(bannedIn("You Should run it.", banned), ["should"]);
  assert.deepEqual(bannedIn("Never `should`; shoulder; retry token.", banned), []);
  assert.deepEqual(bannedIn("Try\nto run.", banned), ["try to"]);
  assert.deepEqual(bannedIn("Set should_x, then try-to run.", banned), ["try to"]);
});

test("the baseline comparison reports new, grown, changed, and stale units", () => {
  const baseline: Baseline = {
    grown: { words: 90, sentence: 30 },
    shrunk: { words: 120, sentence: 50 },
    same: { words: 100, sentence: 20 },
    stale: { words: 85, sentence: 20 },
  };
  const found: Baseline = {
    grown: { words: 91, sentence: 30 },
    shrunk: { words: 110, sentence: 50 },
    same: { words: 100, sentence: 20 },
    fresh: { words: 81, sentence: 10 },
  };
  assert.deepEqual(
    compare(found, baseline).map((p) => p.split(" ")[0]),
    ["grew", "changed;", "new", "stale"],
  );
  const units = markdownUnits("f.md", `${"word ".repeat(81)}\n\nshort one.\n`);
  assert.deepEqual(Object.values(overLimit(units)), [{ words: 81, sentence: 81 }]);
});
