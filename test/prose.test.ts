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

test("no unit in the prose set carries more than one 'such as' list outside backticks", () => {
  const hits = allUnits()
    .filter((u) => {
      const clean = u.text.replace(/`[^`]*`/g, "");
      return (clean.match(/\bsuch as\b/gi) ?? []).length > 1;
    })
    .map((u) => `${u.file}#${u.section}: ${u.text.slice(0, 60)}`);
  assert.deepEqual(hits, []);
});

test("no Markdown under plugins/dev/ names bin/<name>.ts instead of .js", () => {
  const hits: string[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith(".md")) {
        const lines = fs.readFileSync(p, "utf8").split("\n");
        lines.forEach((l, i) => {
          if (/\bbin\/[a-z0-9_-]+\.ts\b/.test(l))
            hits.push(`${path.relative(ROOT, p)}:${i + 1}: ${l.trim()}`);
        });
      }
    }
  };
  walk(path.join(ROOT, "plugins/dev"));
  assert.deepEqual(hits, []);
});

test("every non-uppercase shared rule in plugins/dev/rules/ is reachable by a link (PR4)", () => {
  const rulesDir = path.join(ROOT, "plugins/dev/rules");
  const isUppercaseRule = (name: string) => {
    const stem = name.slice(0, -".md".length);
    return stem === stem.toUpperCase();
  };
  const shared = fs
    .readdirSync(rulesDir)
    .filter((f) => f.endsWith(".md") && !isUppercaseRule(f) && !/^delegation-[a-z]+\.md$/.test(f));
  const linksFrom = (file: string): string[] => {
    const out: string[] = [];
    const text = fs.readFileSync(file, "utf8");
    for (const [, target = ""] of text.matchAll(/\]\(([^)#\s]+)(?:#[^)\s]*)?\)/g)) {
      if (/^[a-z]+:/.test(target)) continue;
      const resolved = path.resolve(path.dirname(file), target);
      if (resolved.endsWith(".md") && fs.existsSync(resolved)) out.push(resolved);
    }
    return out;
  };
  const seeds: string[] = [];
  for (const f of fs.readdirSync(rulesDir)) {
    if (f.endsWith(".md") && (isUppercaseRule(f) || /^delegation-[a-z]+\.md$/.test(f)))
      seeds.push(path.join(rulesDir, f));
  }
  const collectMd = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) collectMd(p);
      else if (e.name.endsWith(".md")) seeds.push(p);
    }
  };
  collectMd(path.join(ROOT, "plugins/dev/skills"));
  collectMd(path.join(ROOT, "plugins/dev/agents"));

  const visited = new Set<string>(seeds);
  const queue = [...seeds];
  while (queue.length > 0) {
    const cur = queue.shift() as string;
    for (const next of linksFrom(cur)) {
      if (!visited.has(next)) {
        visited.add(next);
        queue.push(next);
      }
    }
  }
  const orphans = shared.filter((f) => !visited.has(path.join(rulesDir, f)));
  assert.deepEqual(orphans, []);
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
