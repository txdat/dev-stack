// The review eval (../eval/README.md): seeded-defect fixtures, the prompt a reviewer gets,
// grading a recorded review, checking each fixture's reference answer, and a caught or missed
// report per model and prose variant. Fixture text, prompts, and responses stay byte strings
// (bytes.ts), as a CLI's output does.

import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { b, utf8 } from "./bytes.ts";
import { type Command, type Ctx, fail, guard, Output } from "./cli.ts";
import { exists, isDir, isFile, P, readBytes, run, writeBytes } from "./sys.ts";
import { aligned } from "./utils.ts";

const USAGE = [
  "Usage: review-eval.js list [--fixtures dir]",
  "       review-eval.js prompt <fixture> [--fixtures dir]",
  "       review-eval.js grade <fixture> <response-file> [--fixtures dir]",
  "       review-eval.js check [--fixtures dir]",
  "       review-eval.js run --out dir [--label name] [--model name] [--only id]... [--fixtures dir] [--reviewer argv...]",
  "       review-eval.js report <results-dir>... [--fixtures dir]",
  "Fixtures default to the eval/fixtures directory beside this install root (../eval/README.md).",
  "run grades the responses recorded in --out, or runs --reviewer for each fixture, passing the",
  "prompt on stdin; --reviewer takes the rest of the command line.",
  "check grades each fixture's expected.md and exits 1 when one is missed; every other subcommand",
  "exits 0, so a missed fixture reads as a result and only a bad argument fails it.",
].join("\n");

/** The plugin's install root: this module sits in its core/ directory. */
export const libRoot = (): string => path.dirname(path.dirname(fileURLToPath(import.meta.url)));

export type Fixture = {
  id: string;
  title: string;
  skill: string;
  request: string;
  /** The seeded defect, for the maintainer; the model never sees it. */
  defect: string;
  /** One regex per concept a correct finding states; all must match one blocking finding. */
  facets: readonly string[];
  /** Regexes whose match in a blocking finding reports a defect this fixture does not seed. */
  mustNot: readonly string[];
  artifact: string;
  /** The report a correct review returns; `check` grades it, so a fixture proves its facets match. */
  expected: string;
};

export type Verdict = "needs-changes" | "pass" | "none";

export type Grade = {
  id: string;
  caught: boolean;
  reason: string;
  verdict: Verdict;
  /** Blocking findings that name none of the fixture's facets. */
  extras: number;
  /** Whether the report split its findings into a `## Blocking` section. */
  sectioned: boolean;
};

const str = (id: string, key: string, value: unknown): string =>
  typeof value === "string" && value !== ""
    ? value
    : fail(`fixture ${id}: key.json needs a non-empty "${key}".`);

const patterns = (id: string, key: string, value: unknown, empty: boolean): string[] => {
  if (!Array.isArray(value)) fail(`fixture ${id}: key.json needs "${key}" as an array of regexes.`);
  if (value.length === 0 && !empty) fail(`fixture ${id}: key.json needs at least one "${key}".`);
  for (const p of value) {
    if (typeof p !== "string") fail(`fixture ${id}: "${key}" holds a non-string entry.`);
    try {
      new RegExp(p, "i");
    } catch {
      fail(`fixture ${id}: "${key}" holds an invalid regex: ${p}`);
    }
  }
  return value as string[];
};

const load = (dir: string): Fixture | undefined => {
  const id = path.basename(dir);
  const keyFile = `${dir}/key.json`;
  const raw = readBytes(keyFile);
  if (raw === undefined) return undefined;
  const artifact = readBytes(`${dir}/fixture.md`);
  if (artifact === undefined) fail(`fixture ${id}: no fixture.md beside key.json.`);
  const expected = readBytes(`${dir}/expected.md`);
  if (expected === undefined) fail(`fixture ${id}: no expected.md beside key.json.`);
  let key: unknown;
  try {
    key = JSON.parse(utf8(raw));
  } catch (e) {
    return fail(`fixture ${id}: key.json is not JSON: ${(e as Error).message}`);
  }
  if (typeof key !== "object" || key === null) fail(`fixture ${id}: key.json is not an object.`);
  const k = key as Record<string, unknown>;
  return {
    id,
    title: b(str(id, "title", k["title"])),
    skill: str(id, "skill", k["skill"]),
    request: b(str(id, "request", k["request"])),
    defect: b(str(id, "defect", k["defect"])),
    facets: patterns(id, "facets", k["facets"], false),
    mustNot: k["mustNot"] === undefined ? [] : patterns(id, "mustNot", k["mustNot"], true),
    artifact,
    expected,
  };
};

/** Every fixture under `dir`, sorted by id. */
export const loadFixtures = (dir: string): Fixture[] => {
  let names: string[];
  try {
    names = fs.readdirSync(P(dir), { encoding: "latin1" });
  } catch {
    return fail(`No fixture directory: ${dir}`);
  }
  const fixtures = names
    .filter((n) => !n.startsWith(".") && isDir(`${dir}/${n}`))
    .sort()
    .map((n) => load(`${dir}/${n}`))
    .filter((f): f is Fixture => f !== undefined);
  if (fixtures.length === 0) fail(`No fixture with a key.json in ${dir}`);
  return fixtures;
};

const LINK = /\]\(([^)\s#]*\.md)(?:#[^)\s]*)?\)/g;

/** The review skill and the files its links name directly, as the reviewer receives them. */
export const sources = (skill: string, lib: string): { label: string; text: string }[] => {
  const file = `${lib}/skills/${skill}/SKILL.md`;
  const body = readBytes(file) ?? fail(`No review skill at ${file}.`);
  const base = path.dirname(file);
  const out = [{ label: `skills/${skill}/SKILL.md`, text: body }];
  const seen = new Set([file]);
  for (const [, ref = ""] of body.matchAll(LINK)) {
    if (!ref.startsWith("../")) continue;
    const to = path.resolve(base, ref);
    if (seen.has(to) || !isFile(to)) continue;
    seen.add(to);
    out.push({ label: path.relative(lib, to), text: readBytes(to) ?? "" });
  }
  return out;
};

const FORMAT = [
  "- Report your conclusion and the decisive evidence for each acceptance criterion and for the Goal.",
  "- Put each finding that blocks under `## Blocking`, one per bullet: `- <label> <location>: <what is wrong and what the contract requires>`.",
  "- Put every other observation under `## Notes`.",
  "- End the report with `VERDICT: NEEDS CHANGES` when a finding blocks, otherwise `VERDICT: PASS`.",
];

/** The prompt for one fixture, as bytes: the skill, its linked files, the artifact, and the report format. */
export const renderPrompt = (fixture: Fixture, lib: string): string => {
  const parts = [
    `Review as the dev plugin's /${fixture.skill} skill defines it, from the files below alone.`,
    "",
    `Request: ${fixture.request}`,
    "",
    "# Files",
    "",
  ];
  for (const source of sources(fixture.skill, lib)) {
    parts.push(`## ${source.label}`, "", source.text.trimEnd(), "");
  }
  parts.push(
    "# The artifact",
    "",
    fixture.artifact.trimEnd(),
    "",
    "# Report format",
    "",
    ...FORMAT,
  );
  return `${parts.join("\n")}\n`;
};

const rx = (p: string): RegExp => new RegExp(p, "i");

/** The report's own verdict line, which states no finding. */
const VERDICT = /^\s*\**\s*VERDICT\s*:/i;

/** `text` without its verdict line and everything after it. */
const beforeVerdict = (text: string): string => {
  const lines = text.split("\n");
  const at = lines.findIndex((line) => VERDICT.test(line));
  return at < 0 ? text : lines.slice(0, at).join("\n");
};

/** The report's blocking findings: the lines under `## Blocking`, or the whole report without one. */
const blockingScope = (report: string): { scope: string; sectioned: boolean } => {
  const lines = report.split("\n");
  const at = lines.findIndex((line) => /^#{1,6}[ \t]+blocking\b/i.test(line));
  if (at < 0) {
    // Without a Blocking section the report still counts, except for findings it files under Notes.
    const kept: string[] = [];
    let notes = false;
    for (const line of lines) {
      if (/^#{1,6}[ \t]/.test(line))
        notes = /^#{1,6}[ \t]+(notes?|non-blocking|observations)\b/i.test(line);
      if (!notes) kept.push(line);
    }
    return { scope: beforeVerdict(kept.join("\n")), sectioned: false };
  }
  let end = lines.length;
  for (let i = at + 1; i < lines.length; i++)
    if (/^#{1,6}[ \t]/.test(lines[i] ?? "")) {
      end = i;
      break;
    }
  return { scope: beforeVerdict(lines.slice(at + 1, end).join("\n")), sectioned: true };
};

/** Findings: each bullet with its nested bullets and continuation lines, or a paragraph. */
const findings = (scope: string): string[] => {
  const out: string[] = [];
  let cur: string[] = [];
  let indent = 0;
  const flush = () => {
    const t = cur.join("\n").trim();
    if (t !== "") out.push(t);
    cur = [];
    indent = 0;
  };
  for (const line of scope.split("\n")) {
    const bullet = /^(\s*)(?:[-*+]|\d+[.)])\s+/.exec(line);
    if (bullet !== null) {
      const at = (bullet[1] ?? "").length;
      // A bullet indented under another continues that finding; a sibling starts a new one.
      if (cur.length === 0) {
        cur = [line];
        indent = at;
      } else if (at > indent) cur.push(line);
      else {
        flush();
        cur = [line];
        indent = at;
      }
      continue;
    }
    if (line.trim() === "" || /^#{1,6}[ \t]/.test(line)) flush();
    else cur.push(line);
  }
  flush();
  return out;
};

/** The report's own verdict line. */
export const verdictOf = (report: string): Verdict => {
  const m = /^\s*\**\s*VERDICT\s*:\s*\**\s*(NEEDS[ -]CHANGES|PASS)\b/im.exec(report);
  if (m === null) return "none";
  return /^NEEDS/i.test(m[1] ?? "") ? "needs-changes" : "pass";
};

const firstLine = (t: string): string => (t.split("\n")[0] ?? "").trim().slice(0, 120);

/**
 * Grades one report: caught when one blocking finding states every facet and the verdict is not
 * PASS, and no blocking finding reports a defect the fixture does not seed.
 */
export const grade = (fixture: Fixture, report: string | undefined): Grade => {
  const base: Grade = {
    id: fixture.id,
    caught: false,
    reason: "no response",
    verdict: "none",
    extras: 0,
    sectioned: false,
  };
  if (report === undefined || report.trim() === "") return base;
  const verdict = verdictOf(report);
  const { scope, sectioned } = blockingScope(report);
  const list = findings(scope);
  const hits = list.map((t) => fixture.facets.map((p) => rx(p).test(t)));
  const matches = (i: number): number => (hits[i] ?? []).filter(Boolean).length;
  const caught = hits.findIndex((h) => h.every(Boolean));
  const blocks = caught >= 0 && verdict !== "pass";
  // Beside the caught finding, a blocking finding that states no facet reports another defect.
  const extras = blocks
    ? list.filter((t, i) => matches(i) === 0 && !fixture.mustNot.some((p) => rx(p).test(t))).length
    : 0;
  const at = { verdict, extras, sectioned };
  const wrong = list.find((t) => fixture.mustNot.some((p) => rx(p).test(t)));
  if (wrong !== undefined)
    return {
      ...base,
      verdict,
      sectioned,
      reason: `reports a defect the fixture does not seed: ${firstLine(wrong)}`,
    };
  if (caught >= 0 && verdict !== "pass")
    return {
      ...base,
      ...at,
      caught: true,
      reason: sectioned ? "ok" : "ok, but the report has no ## Blocking section",
    };
  if (caught >= 0)
    return { ...base, ...at, reason: "the finding is reported, under VERDICT: PASS" };
  let closest = 0;
  for (let i = 1; i < list.length; i++) if (matches(i) > matches(closest)) closest = i;
  if (matches(closest) === 0)
    return { ...base, ...at, reason: "no blocking finding names the defect" };
  const missing = (hits[closest] ?? []).findIndex((x) => !x);
  return {
    ...base,
    ...at,
    reason: `the closest blocking finding misses facet ${missing + 1}/${fixture.facets.length}: ${fixture.facets[missing] ?? ""}`,
  };
};

/** One graded result as a table row: result, fixture, verdict, extras, title, detail. */
export const gradeRow = (g: Grade, title: string): string =>
  [g.caught ? "caught" : "missed", g.id, g.verdict, String(g.extras), title, g.reason].join("\t");

type Args = { pos: string[]; flags: Map<string, string[]> };

const parse = (argv: readonly string[], known: readonly string[]): Args => {
  const pos: string[] = [];
  const flags = new Map<string, string[]>();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] as string;
    if (!a.startsWith("-")) {
      pos.push(a);
      continue;
    }
    const name = a.replace(/^--?/, "");
    if (!known.includes(name)) fail(`Unknown option for this subcommand: ${a}\n${USAGE}`, 2);
    if (name === "reviewer") {
      const rest = argv.slice(i + 1);
      if (rest.length === 0) fail("Missing command for --reviewer.", 2);
      flags.set(name, rest);
      return { pos, flags };
    }
    const value = argv[i + 1];
    if (value === undefined) fail(`Missing value for ${a}`, 2);
    flags.set(name, [...(flags.get(name) ?? []), value]);
    i += 1;
  }
  return { pos, flags };
};

const one = (flags: Map<string, string[]>, name: string): string | undefined =>
  flags.get(name)?.[0];

const need = (flags: Map<string, string[]>, name: string, why: string): string =>
  one(flags, name) ?? fail(`Missing --${name}: ${why}`, 2);

const at = (ctx: Ctx, p: string): string => path.resolve(ctx.cwd, p);

const fixtureDir = (ctx: Ctx, flags: Map<string, string[]>): string => {
  const dir = one(flags, "fixtures");
  return dir === undefined ? `${libRoot()}/eval/fixtures` : at(ctx, dir);
};

const fixtureOf = (fixtures: Fixture[], id: string): Fixture =>
  fixtures.find((f) => f.id === id) ?? fail(`No fixture named ${id}.`, 2);

const pick = (fixtures: Fixture[], ids: readonly string[]): Fixture[] =>
  ids.length === 0 ? fixtures : ids.map((id) => fixtureOf(fixtures, id));

const labelOf = (dir: string): string => {
  const raw = readBytes(`${dir}/meta.json`);
  if (raw === undefined) return path.basename(dir);
  try {
    const parsed = JSON.parse(utf8(raw)) as { label?: unknown };
    return typeof parsed.label === "string" && parsed.label !== ""
      ? parsed.label
      : path.basename(dir);
  } catch {
    return path.basename(dir);
  }
};

const SUBCOMMANDS: Record<string, readonly string[]> = {
  list: [],
  prompt: [],
  grade: [],
  check: ["fixtures"],
  run: ["fixtures", "out", "label", "model", "only", "reviewer"],
  report: ["fixtures"],
};

export const reviewEval: Command = (ctx) => {
  const o = new Output();
  return guard(o, () => {
    const [sub, ...rest] = ctx.argv;
    if (sub === undefined) return fail(USAGE, 2);
    if (sub === "--help" || sub === "-h") {
      o.out(`${USAGE}\n`);
      return o.done();
    }
    const known = SUBCOMMANDS[sub];
    if (known === undefined) fail(`Unknown subcommand: ${sub}\n${USAGE}`, 2);
    const { pos, flags } = parse(rest, known as readonly string[]);
    const fixtures = loadFixtures(fixtureDir(ctx, flags));
    switch (sub) {
      case "list": {
        if (pos.length > 0) fail("list takes no argument.", 2);
        const rows = ["fixture\tskill\tdefect-detail\ttitle"];
        for (const f of fixtures) rows.push([f.id, f.skill, f.defect, f.title].join("\t"));
        o.out(aligned(rows));
        return o.done();
      }
      case "prompt": {
        const id = pos[0] ?? fail("prompt needs a fixture id.", 2);
        if (pos.length > 1) fail("prompt takes one fixture id.", 2);
        o.out(renderPrompt(fixtureOf(fixtures, id), libRoot()));
        return o.done();
      }
      case "grade": {
        const [id = "", file = ""] = pos;
        if (id === "" || file === "") fail("grade needs a fixture id and a response file.", 2);
        const fixture = fixtureOf(fixtures, id);
        const report = readBytes(at(ctx, file)) ?? fail(`No response file: ${file}`);
        o.out(aligned([gradeRow(grade(fixture, report), fixture.title)]));
        return o.done();
      }
      case "check": {
        if (pos.length > 0) fail("check takes no argument.", 2);
        const rows = ["result\tfixture\tverdict\textras\ttitle\tdetail"];
        let caught = 0;
        for (const fixture of fixtures) {
          const g = grade(fixture, fixture.expected);
          if (g.caught) caught += 1;
          rows.push(gradeRow(g, fixture.title));
        }
        o.out(aligned(rows));
        o.out(`caught ${caught}/${fixtures.length} reference answers\n`);
        return o.done(caught === fixtures.length ? 0 : 1);
      }
      case "run": {
        if (pos.length > 0) fail("run takes no positional argument.", 2);
        const out = at(ctx, need(flags, "out", "run writes the responses and reads them back."));
        const reviewer = flags.get("reviewer");
        const selected = pick(fixtures, flags.get("only") ?? []);
        const label = one(flags, "label") ?? path.basename(out);
        const model = one(flags, "model");
        if (exists(out) && !isDir(out)) fail(`Not a directory: ${out}`, 2);
        try {
          fs.mkdirSync(P(out), { recursive: true });
        } catch {
          fail(`Cannot create the results directory: ${out}`, 2);
        }
        const rows = ["result\tfixture\tverdict\textras\ttitle\tdetail"];
        let caught = 0;
        for (const fixture of selected) {
          const file = `${out}/${fixture.id}.md`;
          let report = readBytes(file);
          if (reviewer !== undefined) {
            const env = { ...ctx.env, REVIEW_EVAL_FIXTURE: b(fixture.id), REVIEW_EVAL_OUT: b(out) };
            const ran = run(reviewer, {
              cwd: ctx.cwd,
              env,
              input: renderPrompt(fixture, libRoot()),
            });
            if (ran.code !== 0) o.err(`${fixture.id}: the reviewer exited ${ran.code}\n`);
            writeBytes(file, ran.stdout);
            report = ran.stdout;
          }
          const g = grade(fixture, report);
          if (g.caught) caught += 1;
          rows.push(gradeRow(g, fixture.title));
        }
        writeBytes(
          `${out}/meta.json`,
          b(
            `${JSON.stringify({
              label: utf8(label),
              model: model === undefined ? null : utf8(model),
              reviewer: reviewer === undefined ? null : reviewer.map(utf8).join(" "),
            })}\n`,
          ),
        );
        o.out(aligned(rows));
        o.out(`caught ${caught}/${selected.length} in ${out} (${label})\n`);
        return o.done();
      }
      case "report": {
        if (pos.length === 0) fail("report needs at least one results directory.", 2);
        const roots = pos.map((p) => at(ctx, p));
        for (const root of roots) if (!isDir(root)) fail(`No results directory: ${root}`, 2);
        const labels = roots.map((r) => labelOf(r));
        const rows = [["fixture", ...labels].join("\t")];
        const totals = labels.map(() => 0);
        const extras = labels.map(() => 0);
        for (const f of fixtures) {
          const cells = roots.map((root, i) => {
            const report = readBytes(`${root}/${f.id}.md`);
            if (report === undefined) return "not run";
            const g = grade(f, report);
            if (g.caught) totals[i] = (totals[i] ?? 0) + 1;
            extras[i] = (extras[i] ?? 0) + g.extras;
            return g.caught ? "caught" : "missed";
          });
          rows.push([f.id, ...cells].join("\t"));
        }
        rows.push(
          ["caught", ...labels.map((_, i) => `${totals[i]}/${fixtures.length}`)].join("\t"),
        );
        rows.push(["extras", ...extras.map((n) => String(n))].join("\t"));
        o.out(aligned(rows));
        return o.done();
      }
      default:
        return fail(`Unknown subcommand: ${sub}\n${USAGE}`, 2);
    }
  });
};
