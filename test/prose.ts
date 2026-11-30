// The prose lint behind AGENTS.md — Wording and Length: it splits the prose set into units
// (paragraphs and list items), counts their words and sentences, and finds banned words.

import * as fs from "node:fs";
import * as path from "node:path";

export const ROOT = path.resolve(import.meta.dirname, "..");

export type Unit = {
  file: string;
  section: string;
  text: string;
  words: number;
  sentence: number;
};

/** The longest unit and sentence AGENTS.md — Length allows. */
export const MAX_WORDS = 80;
export const MAX_SENTENCE = 40;

/** GitHub's heading slug, as test/dist.test.ts computes it. */
const slug = (heading: string): string =>
  heading
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s/g, "-");

/** Plain text of a unit: link text kept, URLs, emphasis markers, and HTML comments dropped. */
const plain = (text: string): string =>
  text
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\*\*|__/g, "");

/** Words: tokens with a letter or digit, counting backticked text and link text. */
export const countWords = (text: string): number =>
  plain(text)
    .split(/\s+/)
    .filter((w) => /[\p{L}\p{N}]/u.test(w)).length;

/** Sentences, split at `.`, `?`, or `!`, with any closing quote or bracket, before whitespace, only outside backticks. */
export const sentences = (text: string): string[] => {
  const out: string[] = [];
  let cur = "";
  let tick = false;
  const s = plain(text);
  for (let i = 0; i < s.length; i++) {
    const c = s[i] as string;
    cur += c;
    if (c === "`") tick = !tick;
    if (tick) continue;
    const next = s[i + 1];
    if (
      /[.?!]["')\]]*$/.test(cur) &&
      !/["')\]]/.test(next ?? "") &&
      (next === undefined || /\s/.test(next))
    ) {
      // An abbreviation does not end a sentence.
      if (/(?:^|[\s(])(?:e\.g|i\.e|vs|etc)\.$/.test(cur)) continue;
      out.push(cur.trim());
      cur = "";
    }
  }
  if (cur.trim() !== "") out.push(cur.trim());
  return out.filter((x) => countWords(x) > 0);
};

/** Paragraphs and list items of a Markdown file, outside frontmatter, fences, tables, and headings. */
export const markdownUnits = (file: string, text: string): Unit[] => {
  const units: Unit[] = [];
  let lines = text.split("\n");
  if (lines[0] === "---") {
    const end = lines.indexOf("---", 1);
    lines = lines.slice(end + 1);
  }
  let section = "";
  let buf: string[] = [];
  let fence = "";
  const flush = () => {
    const t = buf.join(" ").trim();
    buf = [];
    if (t === "") return;
    const ss = sentences(t);
    units.push({
      file,
      section,
      text: t,
      words: countWords(t),
      sentence: Math.max(0, ...ss.map(countWords)),
    });
  };
  for (const raw of lines) {
    const fm = /^\s*(`{3,}|~{3,})/.exec(raw);
    if (fence !== "") {
      if (fm && fm[1]?.[0] === fence[0] && (fm[1]?.length ?? 0) >= fence.length) fence = "";
      continue;
    }
    if (fm) {
      flush();
      fence = fm[1] ?? "";
      continue;
    }
    const line = raw.trim();
    const heading = /^#{1,6}\s+(.+?)\s*#*$/.exec(line);
    if (heading) {
      flush();
      section = slug(heading[1] ?? "");
      continue;
    }
    if (line === "" || line.startsWith("|") || /^<\/?[a-z]/i.test(line)) {
      flush();
      continue;
    }
    const item = /^(?:[-*+]|\d+[.)])\s+(.*)$/.exec(line);
    if (item) {
      flush();
      buf.push(item[1] ?? "");
      continue;
    }
    if (line.startsWith(">")) {
      buf.push(line.replace(/^>\s?/, ""));
      continue;
    }
    buf.push(line);
  }
  flush();
  return units;
};

/** The Markdown half of AGENTS.md — Changing rules step 2's prose set. */
export const MARKDOWN = (): string[] => {
  const md = (dir: string) =>
    fs
      .readdirSync(path.join(ROOT, dir), { recursive: true, encoding: "utf8" })
      .filter((f) => f.endsWith(".md"))
      .map((f) => path.join(dir, f));
  return [
    "README.md",
    "AGENTS.md",
    ...md("plugins/dev/rules"),
    ...md("plugins/dev/skills"),
    ...md("plugins/dev/agents"),
  ].sort();
};

/** The TypeScript half: files whose string literals build or inject rule text. */
export const INJECTED = [
  "plugins/dev/hooks/commands.ts",
  "scripts/build-agy.ts",
  "scripts/build-codex.ts",
  "plugins/dev/bin/codex-hook.ts",
];

/**
 * The string and template literals of TypeScript source, in order, skipping comments and regex
 * literals. A template's `${…}` becomes `X`, and the literals inside it are listed too. Escapes
 * stay as written except `\n`, which becomes a line break.
 */
export const stringLiterals = (code: string): string[] => {
  const out: string[] = [];
  // A `/` after one of these, or at the start, opens a regex literal; otherwise it divides.
  const regexAfter =
    /(?:^|[(,=:[!&|?{};+\-*%<>~^]|\b(?:return|typeof|case|of|in|void|yield|await))\s*$/;
  let i = 0;
  // Each open template's text so far; a number entry counts the braces open in its `${…}`.
  const stack: (string | number)[] = [];
  const lineBreaks = (s: string) => s.replace(/\\n/g, "\n");
  const template = () => {
    let lit = "";
    while (i < code.length) {
      const c = code[i] as string;
      if (c === "\\") {
        lit += code.slice(i, i + 2);
        i += 2;
      } else if (c === "`") {
        i++;
        return { lit, done: true };
      } else if (c === "$" && code[i + 1] === "{") {
        i += 2;
        return { lit: `${lit}X`, done: false };
      } else {
        lit += c;
        i++;
      }
    }
    return { lit, done: true };
  };
  while (i < code.length) {
    const c = code[i] as string;
    const top = stack[stack.length - 1];
    if (c === "/" && code[i + 1] === "/") {
      while (i < code.length && code[i] !== "\n") i++;
    } else if (c === "/" && code[i + 1] === "*") {
      const end = code.indexOf("*/", i + 2);
      i = end < 0 ? code.length : end + 2;
    } else if (c === "/" && regexAfter.test(code.slice(Math.max(0, i - 12), i))) {
      let cls = false;
      for (i++; i < code.length && code[i] !== "\n"; i++) {
        if (code[i] === "\\") i++;
        else if (code[i] === "[") cls = true;
        else if (code[i] === "]") cls = false;
        else if (code[i] === "/" && !cls) break;
      }
      i++;
    } else if (c === '"' || c === "'") {
      let lit = "";
      for (i++; i < code.length && code[i] !== c && code[i] !== "\n"; i++) {
        if (code[i] === "\\") lit += code[i++];
        lit += code[i];
      }
      i++;
      out.push(lineBreaks(lit));
    } else if (c === "`") {
      i++;
      const r = template();
      if (r.done) out.push(lineBreaks(r.lit));
      else stack.push(r.lit, 0);
    } else if (typeof top === "number" && c === "{") {
      stack[stack.length - 1] = top + 1;
      i++;
    } else if (typeof top === "number" && c === "}") {
      i++;
      if (top > 0) {
        stack[stack.length - 1] = top - 1;
        continue;
      }
      stack.pop();
      const r = template();
      const lit = `${stack.pop() as string}${r.lit}`;
      if (r.done) out.push(lineBreaks(lit));
      else stack.push(lit, 0);
    } else i++;
  }
  return out;
};

/**
 * Units of the rule text in TypeScript source: each paragraph of a string or template literal
 * that holds a word. `${…}` counts as one word.
 */
export const injectedUnits = (file: string, text: string): Unit[] => {
  const units: Unit[] = [];
  for (const lit of stringLiterals(text)) {
    for (const para of lit.split(/\n\s*\n/)) {
      const t = para.replace(/\s+/g, " ").trim();
      if (countWords(t) === 0) continue;
      units.push({
        file,
        section: "",
        text: t,
        words: countWords(t),
        sentence: Math.max(0, ...sentences(t).map(countWords)),
      });
    }
  }
  return units;
};

export const allUnits = (): Unit[] => [
  ...MARKDOWN().flatMap((f) => markdownUnits(f, fs.readFileSync(path.join(ROOT, f), "utf8"))),
  ...INJECTED.flatMap((f) => injectedUnits(f, fs.readFileSync(path.join(ROOT, f), "utf8"))),
];

/** The banned words, read from their owner, AGENTS.md — Wording. */
export const bannedWords = (): string[] => {
  const agents = fs.readFileSync(path.join(ROOT, "AGENTS.md"), "utf8");
  const line = /^- Avoid soft or hedged words: (.*)$/m.exec(agents)?.[1] ?? "";
  const list = line.split(". ")[0] ?? "";
  return [...list.matchAll(/`([^`]+)`/g)].map((m) => m[1] as string);
};

/** Banned words in a unit's text outside backticks, matched on word boundaries, any case. */
export const bannedIn = (text: string, banned: readonly string[]): string[] => {
  const prose = plain(text).replace(/`[^`]*`/g, " ");
  return banned.filter((w) =>
    new RegExp(`(?<![\\p{L}\\p{N}_-])${w.replace(/ /g, "[\\s-]+")}(?![\\p{L}\\p{N}_-])`, "iu").test(
      prose,
    ),
  );
};

/** A unit's baseline key: its file and first eight words, so a heading rename keeps it. */
export const keyOf = (u: Unit): string =>
  `${u.file}: ${plain(u.text).split(/\s+/).slice(0, 8).join(" ")}`;

export type Baseline = Record<string, { words: number; sentence: number }>;

/** Each unit over a Length limit, keyed by keyOf; a repeated key takes a ` (2)`, ` (3)` suffix. */
export const overLimit = (units: readonly Unit[]): Baseline => {
  const out: Baseline = {};
  for (const u of units) {
    if (u.words <= MAX_WORDS && u.sentence <= MAX_SENTENCE) continue;
    let key = keyOf(u);
    for (let n = 2; key in out; n++) key = `${keyOf(u)} (${n})`;
    out[key] = { words: u.words, sentence: u.sentence };
  }
  return out;
};

/** Each difference between the units over a limit and the baseline, as a message. */
export const compare = (found: Baseline, baseline: Baseline): string[] => {
  const problems: string[] = [];
  for (const [key, f] of Object.entries(found)) {
    const b = baseline[key];
    if (!b) problems.push(`new over the limit (${f.words} words, sentence ${f.sentence}): ${key}`);
    else if (
      f.words > Math.max(b.words, MAX_WORDS) ||
      f.sentence > Math.max(b.sentence, MAX_SENTENCE)
    )
      problems.push(
        `grew past its baseline (${f.words}/${b.words} words, sentence ${f.sentence}/${b.sentence}): ${key}`,
      );
    else if (f.words !== b.words || f.sentence !== b.sentence)
      problems.push(
        `changed; record its new length (${f.words} words, sentence ${f.sentence}): ${key}`,
      );
  }
  for (const key of Object.keys(baseline))
    if (!(key in found)) problems.push(`stale baseline entry, now within Length or gone: ${key}`);
  return problems;
};
