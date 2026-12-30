// Mechanical checks for the dev phases: a test-first proof commit, a TC test's run at it, a diff's
// artifacts, a plan's PC Checks, and the files of the project's rules (../rules/plan-verification.md,
// ../skills/design-feature/SKILL.md#4-finish).

import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import { b, rowsOf, stripNewlines, trimSpace, utf8 } from "./bytes.ts";
import { type Command, Exit, Output } from "./cli.ts";
import { configChangePath } from "./config-path.ts";
import { appendLog, PlanLib, stackLog } from "./plan-lib.ts";
import { projectRules } from "./project-rules.ts";
import { proofOrder, UPDATE_SUBJECT } from "./proof.ts";
import {
  type Env,
  exists,
  exitCode,
  git,
  isDir,
  isFile,
  isLink,
  P,
  readable,
  readBytes,
  run,
  spawnEnv,
  supervised,
} from "./sys.ts";
import { testPath } from "./test-path.ts";
import { mainRoot } from "./utils.ts";
import { dependencyPaths, realParents } from "./worktree.ts";

const USAGE =
  "usage: dev-check.js proof <commit> [--test path] [--stub path] | sequence <base> --type feature|fix|refactor|config [--test path] [--stub path] | red <proof commit> --plan <plan> --tc TC-<n> ... [--refactor] [--cwd relative-dir] [--expect <test name> ...] -- <command> [arg ...] (--expect is required unless the plan's Type is config) | red <proof commit, or base for config> --type <type> [--cwd relative-dir] [--expect <test name> ...] -- <command> [arg ...] | artifacts <base> [head] | pcs <plan> [--cwd dir] [PC-<n> ...] | rules [--cwd checkout] <path> ...\nExit: 0 pass, 1 block, 2 usage.";

const block: (text: string) => never = (text) => {
  throw new Exit(1, `BLOCK ${text}\n`);
};
const usage = (): never => {
  throw new Exit(2, `${USAGE}\n`);
};

/** rg's [[:space:]] inside a line. */
const S = "[ \\t\\v\\f\\r]";

// In-source test openers, such as Vitest's `if (import.meta.vitest)`, Zig's `test "name" {`, and D's
// `unittest {`, count too, so code a test block opens with sits inside the tests (proof --test).
const TEST_DECL = new RegExp(
  `#\\[(test|cfg\\(test\\))|\\bmod tests\\b|\\bdef test|\\bclass Test|\\bfunc (Test|Benchmark|Fuzz)|@(Test|ParameterizedTest|Nested)\\b|\\[(Test|Fact|Theory)\\]|\\b(it|test|describe)(\\.(each|only|skip))?${S}*\\(|\\bTEST(_F|_P|_CASE)?${S}*\\(|\\bfunction test|import\\.meta\\.vitest|^${S}*test${S}*("|\\{)|\\bunittest${S}*\\{`,
);
const THROWING = new RegExp(
  `(=>|return)${S}*(throw\\b|panic!|todo!|unimplemented!|unreachable!|raise\\b)`,
);
const VALUE = new RegExp(`return${S}+[^; \\t\\v\\f\\r]|=>${S}*[^;{ \\t\\v\\f\\r]`);
const BODYLESS = new RegExp(
  `^${S}*(pass|\\.\\.\\.)${S}*$|:${S}*(pass|\\.\\.\\.)${S}*$|\\)[^{]*\\{${S}*\\}${S}*$|^${S}*return${S}*;?${S}*$|:${S}*return${S}*$`,
);

/**
 * Options that keep a patch Git prints in the shape the parsers read, whatever the user's config
 * sets: no color, no external diff or textconv driver, and binary-marked files shown as text.
 */
const PATCH = ["--no-color", "--no-ext-diff", "--no-textconv", "--text"] as const;

/** Lines as a here-string feeds them to a line tool: `$(...)` output plus one newline. */
const hereLines = (text: string): string[] => stripNewlines(text).split("\n");

/** Added lines of a commit's diff for one path: `sed -n 's/^+\([^+]\)/\1/p'`. */
const additions = (cwd: string, env: Env, commit: string, path: string): string => {
  const r = git(["show", ...PATCH, "--format=", "--unified=0", commit, "--", path], { cwd, env });
  if (r.code !== 0)
    block(
      `cannot read diff of ${commit} for ${path}: ${stripNewlines(r.stderr) || `exit ${r.code}`}`,
    );
  return stripNewlines(
    r.stdout
      .split("\n")
      .filter((l) => /^\+[^+]/.test(l))
      .map((l) => `${l.slice(1)}\n`)
      .join(""),
  );
};

/**
 * Line numbers of the lines a commit changes in path: removed ones in the parent's version, added
 * ones in the commit's.
 */
const changedLines = (
  cwd: string,
  env: Env,
  commit: string,
  path: string,
): { removed: number[]; added: number[] } => {
  const removed: number[] = [];
  const added: number[] = [];
  const diff = git(["show", ...PATCH, "--format=", "--unified=0", commit, "--", path], {
    cwd,
    env,
  });
  if (diff.code !== 0)
    block(
      `cannot read diff of ${commit} for ${path}: ${stripNewlines(diff.stderr) || `exit ${diff.code}`}`,
    );
  const span = (start: string, count: string | undefined, into: number[]) => {
    for (let i = 0; i < (count === undefined ? 1 : Number(count)); i++)
      into.push(Number(start) + i);
  };
  for (const l of diff.stdout.split("\n")) {
    const m = /^@@ -([0-9]+)(?:,([0-9]+))? \+([0-9]+)(?:,([0-9]+))? @@/.exec(l);
    if (!m) continue;
    span(m[1] as string, m[2], removed);
    span(m[3] as string, m[4], added);
  }
  return { removed, added };
};

/** The 1-based line of the first test declaration in path at ref, or 0 without one. */
const firstTestLine = (cwd: string, env: Env, ref: string, path: string): number => {
  const r = git(["show", `${ref}:${path}`], { cwd, env });
  return r.code === 0 ? r.stdout.split("\n").findIndex((l) => TEST_DECL.test(l)) + 1 : 0;
};

/** Whether commit changes the in-source tests of path: lines at or below its first test declaration. */
const changesInlineTests = (cwd: string, env: Env, commit: string, path: string): boolean => {
  const { removed, added } = changedLines(cwd, env, commit, path);
  const before = firstTestLine(cwd, env, `${commit}^`, path);
  const after = firstTestLine(cwd, env, commit, path);
  return (
    (before > 0 && removed.some((n) => n >= before)) || (after > 0 && added.some((n) => n >= after))
  );
};

/**
 * --test exempts a path that does not look like a test, so it is the one way past the non-test-path
 * block. The claim must be backed by in-source test code: the file existed before the commit, and
 * every line the commit adds sits at or after the file's first test declaration, so implementation
 * added above the tests, or a new file mixing both, cannot pass as a test.
 *
 * Lines added below the first test declaration pass unchecked, so implementation after or inside a
 * test block slips through. That is deliberate: finding where a test block ends needs a parser per
 * language, and a heuristic would block valid test helpers. red still blocks implementation that
 * makes the test pass, and the reviewer and autopilot's main agent read each --test path's diff.
 */
const inlineTest = (cwd: string, env: Env, commit: string, path: string): void => {
  if (git(["cat-file", "-e", `${commit}^:${path}`], { cwd, env }).code !== 0)
    block(
      `--test path is new in the commit: ${path} (put a new test file under a test path, such as tests/ or a _test. name)`,
    );
  const { removed, added } = changedLines(cwd, env, commit, path);
  if (added.length > 0) {
    const after = git(["show", `${commit}:${path}`], { cwd, env });
    const first =
      after.code === 0 ? after.stdout.split("\n").findIndex((l) => TEST_DECL.test(l)) : -1;
    if (first < 0)
      block(
        `--test path holds no test declaration: ${path} (declare a real stub with --stub, or commit the test)`,
      );
    const above = added.filter((n) => n < first + 1);
    if (above.length > 0)
      block(
        `--test path adds lines above its first test declaration (line ${first + 1}): ${path}:${above.join(",")}; only test code may change in a proof commit`,
      );
  }
  if (removed.length > 0) {
    const before = firstTestLine(cwd, env, `${commit}^`, path);
    const removedAbove = before === 0 ? removed : removed.filter((n) => n < before);
    if (removedAbove.length > 0)
      block(
        `--test path removes lines above its first test declaration${before > 0 ? ` (line ${before})` : ""}: ${path}:${removedAbove.join(",")}; only test code may change in a proof commit`,
      );
  }
};

const proof = (cwd: string, env: Env, argv: readonly string[], o: Output): Out2 => {
  if (argv.length < 2) usage();
  const commit = argv[1] as string;
  const rv = git(["rev-parse", "--verify", "--end-of-options", `${commit}^{commit}`], {
    cwd,
    env,
  });
  if (rv.code !== 0) block(`unknown proof commit: ${commit}`);
  const resolved = stripNewlines(rv.stdout);
  const tests: string[] = [];
  const stubs: string[] = [];
  for (let i = 2; i < argv.length; i += 2) {
    const kind = argv[i];
    const value = argv[i + 1];
    if (value === undefined) usage();
    if (kind === "--test") tests.push(value as string);
    else if (kind === "--stub") stubs.push(value as string);
    else usage();
  }
  proofCommit(cwd, env, resolved, tests, stubs);
  o.out(`PASS proof commit ${commit}\n`);
  return { code: 0 };
};

/** Paths a commit changes, as diff-tree -z lists them (unquoted, root commits included). */
const changedPaths = (cwd: string, env: Env, commit: string): string[] => {
  const r = git(["diff-tree", "--root", "--no-commit-id", "--name-only", "-r", "-z", commit], {
    cwd,
    env,
  });
  if (r.code !== 0)
    block(`cannot list paths of ${commit}: ${stripNewlines(r.stderr) || `exit ${r.code}`}`);
  return r.stdout.split("\0").filter((p) => p !== "");
};

/** Blocks unless commit holds only tests, in-source tests under --test, and throwing --stub stubs. */
const proofCommit = (
  cwd: string,
  env: Env,
  commit: string,
  tests: readonly string[],
  stubs: readonly string[],
): void => {
  let found = false;
  for (const path of changedPaths(cwd, env, commit)) {
    if (path === "") continue;
    found = true;
    if (testPath(path)) continue;
    if (tests.includes(path)) {
      inlineTest(cwd, env, commit, path);
      continue;
    }
    if (!stubs.includes(path)) block(`proof touches non-test path: ${path}`);
    const added = hereLines(additions(cwd, env, commit, path));
    // Throwing expression bodies are the permitted stub form (../rules/plan-verification.md).
    if (added.filter((l) => !THROWING.test(l)).some((l) => VALUE.test(l)))
      block(`stub contains value implementation: ${path}`);
    // A body-less stub returns no value, so the check above never sees it, but it still returns
    // None/null/zero implicitly; plan-verification.md permits only a throwing stub.
    if (added.some((l) => BODYLESS.test(l)))
      block(
        b(
          `stub has a body-less implementation (pass / ... / empty block / bare return): ${utf8(path)} — a stub must throw (rules/plan-verification.md)`,
        ),
      );
  }
  if (!found) block(`proof commit is empty: ${commit}`);
};

const TYPES = ["feature", "fix", "refactor", "config"];
const RED_SUBJECT = /^test\(red\):/;
const BASELINE_SUBJECT = /^test\(baseline\):/;

/** Resolves ref to a commit SHA, or blocks. */
const sha = (cwd: string, env: Env, ref: string): string => {
  const r = git(["rev-parse", "--verify", "--quiet", "--end-of-options", `${ref}^{commit}`], {
    cwd,
    env,
  });
  if (r.code !== 0) block(`invalid ref: ${ref}`);
  return stripNewlines(r.stdout);
};

/** Where a direct edit's branch leaves base: their merge-base with HEAD, or a block. */
const forkPoint = (cwd: string, env: Env, base: string): string => {
  const r = git(["merge-base", sha(cwd, env, base), sha(cwd, env, "HEAD")], { cwd, env });
  if (r.code !== 0) block(`no merge-base between ${base} and HEAD`);
  return stripNewlines(r.stdout);
};

/** A commit's subject line. */
const subject = (cwd: string, env: Env, commit: string): string =>
  stripNewlines(git(["log", "-1", "--format=%s", commit], { cwd, env }).stdout);

/**
 * A direct edit's commits from where its branch leaves base to HEAD, checked for its Type
 * (../skills/run-stack/direct-edit.md#build), with no plan and no stack log:
 * - feature or fix: test(red) proof commits, each followed by implementation; implementation
 *   commits change no test file;
 * - refactor: the same, opening with a test(baseline) commit; a later test(red) proves a fix to
 *   it. A test(update) commit leaves every file a baseline commit changed alone, and each line a
 *   baseline commit added is still in its file at HEAD;
 * - config: no proof commit, and only config files changed (config-path.ts).
 * Proof and test(update) commits pass the proof check, with --test and --stub as it takes them.
 */
const sequence = (cwd: string, env: Env, argv: readonly string[], o: Output): Out2 => {
  if (argv.length < 4) usage();
  const base = argv[1] as string;
  let type = "";
  const tests: string[] = [];
  const stubs: string[] = [];
  for (let i = 2; i < argv.length; i += 2) {
    const kind = argv[i];
    const value = argv[i + 1];
    if (value === undefined) usage();
    if (kind === "--type") type = value as string;
    else if (kind === "--test") tests.push(value as string);
    else if (kind === "--stub") stubs.push(value as string);
    else usage();
  }
  if (!TYPES.includes(type)) usage();
  const fork = forkPoint(cwd, env, base);
  const log = git(
    ["log", "--format=%H %s", "--topo-order", "--no-merges", "--reverse", `${fork}..HEAD`],
    { cwd, env },
  );
  if (log.code !== 0)
    block(
      `cannot read commit log ${fork}..HEAD: ${stripNewlines(log.stderr) || `exit ${log.code}`}`,
    );
  const commits = rowsOf(log.stdout)
    .filter((r) => r !== "")
    .map((r) => ({ sha: r.slice(0, r.indexOf(" ")), subject: r.slice(r.indexOf(" ") + 1) }));
  if (commits.length === 0) block(`no commit between ${base} and HEAD`);
  const range = `${fork.slice(0, 12)}..HEAD`;
  if (type === "config") {
    const proofs = commits.filter((c) => /^test\((red|baseline|update)\):/.test(c.subject));
    if (proofs.length > 0)
      block(
        `a config change has no proof commit, but ${proofs[0]?.sha} is '${proofs[0]?.subject}'; its proof is a check that fails at ${base} and passes at HEAD (dev-check.js red --type config)`,
      );
    const diff = git(["diff", "--name-only", "--no-renames", "-z", fork, "HEAD"], { cwd, env });
    if (diff.code !== 0)
      block(`cannot diff ${fork}..HEAD: ${stripNewlines(diff.stderr) || `exit ${diff.code}`}`);
    const changed = diff.stdout.split("\0").filter((p) => p !== "" && !configChangePath(p));
    if (changed.length > 0)
      block(
        `a config change touches files that are neither config nor docs: ${changed.join(", ")}; give it its code Type`,
      );
    o.out(`PASS config sequence ${range}\n`);
    return { code: 0 };
  }
  const re = type === "refactor" ? /^test\((baseline|red)\):/ : RED_SUBJECT;
  const what = type === "refactor" ? "'test(baseline):'" : "'test(red):'";
  const order = proofOrder(
    commits.map((c) => c.subject),
    re,
  );
  if (order === "none") block(`found no ${what} commit in ${range}`);
  if (order === "order")
    block(
      `proof is out of sequence in ${range}: the last proof commit needs at least one implementation commit after it, and nothing may come before the first`,
    );
  if (type === "refactor") {
    const first = commits.find((c) => re.test(c.subject));
    if (first !== undefined && !BASELINE_SUBJECT.test(first.subject))
      block(
        `a refactor opens with a 'test(baseline):' commit that passes before the change, but its first proof is '${first.subject}'`,
      );
  }
  const baselines = commits.filter((c) => BASELINE_SUBJECT.test(c.subject));
  const frozen = new Set(baselines.flatMap((c) => changedPaths(cwd, env, c.sha)));
  for (const c of commits) {
    if (re.test(c.subject) || UPDATE_SUBJECT.test(c.subject)) {
      proofCommit(cwd, env, c.sha, tests, stubs);
      if (UPDATE_SUBJECT.test(c.subject)) {
        const touched = changedPaths(cwd, env, c.sha).filter((p) => frozen.has(p));
        if (touched.length > 0)
          block(
            `test(update) ${c.sha} changes a baseline test file: ${touched.join(", ")}; a refactor's baseline tests stay as they passed before the change`,
          );
      }
      continue;
    }
    const touched = changedPaths(cwd, env, c.sha).filter((p) =>
      testPath(p) ? true : tests.includes(p) && changesInlineTests(cwd, env, c.sha, p),
    );
    if (touched.length > 0)
      block(
        `implementation commit ${c.sha} changes test files: ${touched.join(", ")}; test changes go in a test(red) or test(update) commit`,
      );
  }
  for (const c of baselines)
    for (const path of changedPaths(cwd, env, c.sha)) {
      const at = git(["show", `HEAD:${path}`], { cwd, env });
      const lines = new Set(at.code === 0 ? at.stdout.split("\n") : []);
      const lost = hereLines(additions(cwd, env, c.sha, path)).filter(
        (l) => trimSpace(l) !== "" && !lines.has(l),
      );
      if (lost.length > 0)
        block(
          `baseline lines from ${c.sha} are gone at HEAD in ${path}: ${lost[0]}; a refactor's baseline tests stay as they passed before the change`,
        );
    }
  o.out(`PASS ${type} sequence ${range}\n`);
  return { code: 0 };
};

const artifacts = (cwd: string, env: Env, argv: readonly string[], o: Output): Out2 => {
  if (argv.length < 2 || argv.length > 3) usage();
  const base = argv[1] as string;
  if (base === "") block("invalid ref: empty base");
  const from = sha(cwd, env, base);
  const end = argv.length === 3 ? (argv[2] as string) : "HEAD";
  if (end === "") block("invalid ref: empty head");
  const to = sha(cwd, env, end);
  const range = `${base}..${end}`;
  // Resolved SHAs reach Git, so a ref shaped like an option or a range is never read as one.
  const diff = git(["diff", ...PATCH, from, to], { cwd, env });
  if (diff.code !== 0)
    block(`cannot diff ${range}: ${stripNewlines(diff.stderr) || `exit ${diff.code}`}`);
  const added = hereLines(
    diff.stdout
      .split("\n")
      .filter((l) => !l.startsWith("+++ ") && l.startsWith("+"))
      .map((l) => `${l}\n`)
      .join(""),
  );
  const numbered = (re: RegExp) =>
    added
      .map((l, i) => (re.test(l) ? `${i + 1}:${l}` : undefined))
      .filter((x): x is string => x !== undefined)
      .join("\n");
  // Conflict markers are never legitimate; debug-like output may be (a CLI's print), so
  // review-code judges those lines instead of the scan blocking.
  const markers = numbered(/^\+(<{7}|>{7})( |$)|^\+={7}$/);
  if (markers !== "") block(`conflict markers in ${range}\n${markers}`);
  o.out(`PASS artifact scan ${range}\n`);
  const findings = numbered(/System\.out|console\.log|\/\/ DEBUG|\bprint\(/);
  if (findings !== "")
    o.out(`REVIEW debug-like lines; remove leftovers, keep intended output:\n${findings}\n`);
  // A project may use such IDs itself, so these are listed, never blocked.
  const ids = numbered(/\b(?:AC|TC|ST|PC|DD)-[1-9][0-9]*\b/);
  if (ids !== "")
    o.out(`REVIEW plan-like IDs; remove this plan's, keep the project's own:\n${ids}\n`);
  return { code: 0 };
};

/** "<id> TAB <command>" per PC declared under ## Implementation Steps, outside fences. */
const planPcs = (text: string): [string, string][] => {
  const out: [string, string][] = [];
  let fenced = false;
  let sec: string | undefined;
  const rows = rowsOf(text);
  for (const row of rows) {
    if (/^[ \t\n\v\f\r]*(```|~~~)/.test(row)) {
      fenced = !fenced;
      continue;
    }
    if (fenced) continue;
    if (row.startsWith("## ")) {
      sec = row.slice(3).replace(/[ \t\n\v\f\r]+$/, "");
      continue;
    }
    if (sec !== "Implementation Steps") continue;
    const lead = row.replace(/^[ \t\n\v\f\r]*([-*][ \t\n\v\f\r]*)?/, "");
    const m = /^PC-[1-9][0-9]*/.exec(lead);
    if (!m || /[A-Za-z0-9_]/.test(lead.charAt(m[0].length))) continue;
    const at = lead.indexOf("Check:");
    let cmd = at >= 0 ? lead.slice(at + 6) : "";
    cmd = cmd.replace(/^[ \t\n\v\f\r]+|[ \t\n\v\f\r]+$/g, "");
    if (/^`[^`]*`/.test(cmd)) {
      cmd = cmd.slice(1);
      cmd = cmd.slice(0, cmd.indexOf("`"));
    }
    // `read` with IFS=TAB strips the command's leading and trailing tabs.
    out.push([m[0], cmd.replace(/^\t+|\t+$/g, "")]);
  }
  return out;
};

/** How many lines of a test run's output red prints. */
const RED_TAIL = 60;

/** How long red lets a test command run, in milliseconds. */
const RED_TIMEOUT = 600_000;

/**
 * Runs a TC's test at its proof commit in a temporary detached worktree with the repository's
 * dependencies linked (../rules/plan-verification.md). A `test(red)` test must fail, and a refactor's
 * `test(baseline)` test must pass. Either way its output must name each --expect test, which
 * catches most runs that fail to load or select no test; a runner that echoes the name it selects
 * still passes, so review-code reads the output too. A PASS records the run in the stack log, which
 * dev-stack code-review requires before it records a pass (stack.ts codeReview).
 */
const red = (cwd: string, env: Env, argv: readonly string[], o: Output): Out2 => {
  const sep = argv.indexOf("--");
  if (sep < 2 || sep === argv.length - 1) usage();
  const commit = argv[1] as string;
  const expect: string[] = [];
  const tcs: string[] = [];
  let planArg = "";
  let directType = "";
  let refactor = false;
  let dir = "";
  for (let i = 2; i < sep; i++) {
    const arg = argv[i] as string;
    if (arg === "--refactor") refactor = true;
    else if (arg === "--cwd" && i + 1 < sep) dir = argv[++i] as string;
    else if (arg === "--type" && i + 1 < sep) directType = argv[++i] as string;
    else if (arg === "--expect" && i + 1 < sep) expect.push(argv[++i] as string);
    else if (arg === "--tc" && i + 1 < sep) {
      const id = argv[++i] as string;
      if (!/^TC-[1-9][0-9]*$/.test(id)) usage();
      tcs.push(id);
    } else if (arg === "--plan" && i + 1 < sep) planArg = argv[++i] as string;
    else usage();
  }
  if (expect.includes("")) usage();
  // A project directory inside the checkout, so a monorepo's test runs without a shell `cd`.
  if (dir !== "" && !dir.split("/").every((d) => /^[a-zA-Z0-9_][a-zA-Z0-9._-]*$/.test(d)))
    block(
      `--cwd takes a directory relative to the repository root, of names in [a-zA-Z0-9._-] not starting with a dot or dash: ${dir}`,
    );
  if (directType !== "") {
    if (planArg !== "" || tcs.length > 0 || refactor) usage();
    return redDirect(cwd, env, commit, directType, dir, expect, argv.slice(sep + 1), o);
  }
  if (planArg === "" || tcs.length === 0) usage();
  const proved = [...new Set(tcs)];
  const command = argv.slice(sep + 1);
  const recorded = `${dir === "" ? "" : `cd ${dir} && `}${command.join(" ")}`;
  // The log is line-oriented: a break in the command would append lines of its own, forging
  // records the gate trusts.
  if (/[\r\n]/.test(recorded))
    block(
      "the red record is one line, but the command holds a line break; run the test as a one-line command",
    );
  const rv = git(["rev-parse", "--verify", "--quiet", "--end-of-options", `${commit}^{commit}`], {
    cwd,
    env,
  });
  if (rv.code !== 0) block(`unknown proof commit: ${commit}`);
  const sha = stripNewlines(rv.stdout);
  const top = git(["rev-parse", "--show-toplevel"], { cwd, env });
  if (top.code !== 0) block(`not a Git repository: ${cwd}`);
  const root = stripNewlines(top.stdout);
  // The record names TCs the plan declares, so a typo fails here instead of leaving code-review
  // without the record it needs.
  const lib = new PlanLib(mainRoot(cwd, env, o), { cwd, env });
  const plan = lib.canonicalPlan(planArg);
  if (plan === undefined) block(`plan not found: ${planArg}`);
  if (!isFile(plan)) block(`plan not found: ${planArg}`);
  const declared = lib.tcs(plan);
  const unknown = proved.filter((id) => !declared.includes(id));
  if (unknown.length > 0) block(`${plan} declares no ${unknown.join(", ")} under ## Test Cases`);
  // The mode must match how the plan proves itself: a refactor's baseline test passes, and a
  // feature or fix plan's test must fail (../rules/plan-verification.md).
  const type = lib.fieldOr(plan, "Type");
  if (/^config$/i.test(type)) {
    if (refactor) usage();
    return redConfig(cwd, env, root, dir, lib, plan, sha, proved, command, recorded, o);
  }
  if (expect.length === 0) usage();
  const isRefactor = /^refactor$/i.test(type);
  if (refactor !== isRefactor)
    block(
      refactor
        ? `${plan} is Type: ${type}; --refactor proves a refactor's baseline test passes, so rerun its TC without --refactor`
        : `${plan} is Type: ${type}; a refactor's baseline test passes, so rerun it with --refactor`,
    );
  const { code, out } = runAt(cwd, env, root, dir, sha, command, o);
  const ran = { code };
  const missing = expect.filter((name) => !out.includes(name));
  if (refactor) {
    if (ran.code !== 0) block(`a refactor's baseline test fails at ${sha}; it must pass there`);
  } else if (ran.code === 0) block(`the test passes at ${sha}; a test(red) test must fail there`);
  if (missing.length > 0)
    block(
      `the output never names ${missing.join(", ")}: the run did not reach the test, such as a load, import, or syntax failure, or a command that selects no test`,
    );
  o.out(
    refactor
      ? `PASS ${sha}: the baseline test passes\n`
      : `PASS ${sha}: the test fails; read the output above to confirm it fails for the missing behavior\n`,
  );
  try {
    appendLog(plan, `red pass ${sha} ${proved.join(",")} -- ${recorded}`);
  } catch (e) {
    block(`cannot write ${stackLog(plan)}: ${e instanceof Error ? e.message : String(e)}`);
  }
  return { code: 0 };
};

/**
 * red for a Type: config plan's TC check (../rules/plan-verification.md): commit is the plan's
 * review base, where the check must fail, and it must pass at the Branch tip. The record names the
 * tip, which lies in the review range that dev-stack code-review reads.
 */
const redConfig = (
  cwd: string,
  env: Env,
  root: string,
  dir: string,
  lib: PlanLib,
  plan: string,
  at: string,
  proved: readonly string[],
  command: readonly string[],
  recorded: string,
  o: Output,
): Out2 => {
  const base = lib.reviewBase(plan);
  if (base === undefined)
    block(`${plan}'s review base does not resolve from its Base, Branch, and PR target`);
  if (at !== base)
    block(`a config TC check runs at ${plan}'s review base, ${base}, not at ${at}; rerun it there`);
  const branch = lib.fieldOr(plan, "Branch");
  const tip = lib.commitOf(`refs/heads/${branch}`);
  if (tip === undefined || tip === base)
    block(`${plan}'s Branch '${branch}' holds no commit after its review base`);
  if (runAt(cwd, env, root, dir, base, command, o).code === 0)
    block(`the check passes at the review base ${base}; it must fail there and pass at the tip`);
  if (runAt(cwd, env, root, dir, tip, command, o).code !== 0)
    block(`the check fails at the Branch tip ${tip}; it must pass there`);
  o.out(`PASS the check fails at ${base} and passes at ${tip}\n`);
  try {
    appendLog(plan, `red pass ${tip} ${proved.join(",")} -- ${recorded}`);
  } catch (e) {
    block(`cannot write ${stackLog(plan)}: ${e instanceof Error ? e.message : String(e)}`);
  }
  return { code: 0 };
};

/**
 * Runs command at sha in a temporary detached worktree with the repository's dependencies linked,
 * prints its exit and output tail, and blocks when it times out or cannot run.
 */
const runAt = (
  cwd: string,
  env: Env,
  root: string,
  dir: string,
  sha: string,
  command: readonly string[],
  o: Output,
): { code: number; out: string } => {
  const tmp = fs.mkdtempSync(`${os.tmpdir()}/dev-red-`);
  const wt = `${b(tmp)}/wt`;
  let ran: ReturnType<typeof run>;
  try {
    const add = git(["worktree", "add", "--detach", "--quiet", wt, sha], { cwd, env });
    if (add.code !== 0) block(`cannot create a worktree at ${sha}: ${stripNewlines(add.stderr)}`);
    for (const d of dependencyPaths(wt, env))
      if (
        isDir(`${root}/${d}`) &&
        realParents(wt, d) &&
        !exists(`${wt}/${d}`) &&
        !isLink(`${wt}/${d}`)
      )
        fs.symlinkSync(P(`${root}/${d}`), P(`${wt}/${d}`));
    const at = dir === "" ? wt : `${wt}/${dir}`;
    if (!isDir(at) || !realParents(wt, `${dir}/x`)) block(`no directory ${dir} at ${sha}`);
    ran = run([...command], { cwd: at, env, timeout: RED_TIMEOUT });
  } finally {
    git(["worktree", "remove", "--force", wt], { cwd, env });
    fs.rmSync(tmp, { recursive: true, force: true });
    git(["worktree", "prune"], { cwd, env });
  }
  const out = stripNewlines(`${ran.stdout}${ran.stderr}`);
  o.out(`ran at ${sha}, exit ${ran.code}: ${command.join(" ")}\n`);
  if (out !== "") for (const l of out.split("\n").slice(-RED_TAIL)) o.out(`  ${l}\n`);
  if (ran.code === 124)
    block(`the command timed out after ${RED_TIMEOUT / 1000} s at ${sha}; run only that test`);
  if (ran.code === 126 || ran.code === 127)
    block(`the command could not run at ${sha} (exit ${ran.code}); fix the command`);
  return { code: ran.code, out };
};

/**
 * red for a direct edit, which has no plan and no stack log (../skills/run-stack/direct-edit.md#checks).
 * For a code Type, commit is a proof commit: a test(red) test must fail there and a refactor's
 * test(baseline) test must pass, and the output must name each --expect test. For config, commit
 * is the base: the check must fail where the branch leaves it and pass at HEAD.
 */
const redDirect = (
  cwd: string,
  env: Env,
  commit: string,
  type: string,
  dir: string,
  expect: readonly string[],
  command: readonly string[],
  o: Output,
): Out2 => {
  if (!TYPES.includes(type)) usage();
  const top = git(["rev-parse", "--show-toplevel"], { cwd, env });
  if (top.code !== 0) block(`not a Git repository: ${cwd}`);
  const root = stripNewlines(top.stdout);
  if (type === "config") {
    const fork = forkPoint(cwd, env, commit);
    const tip = sha(cwd, env, "HEAD");
    if (fork === tip) block(`HEAD is ${commit}'s merge-base; commit the config change first`);
    if (runAt(cwd, env, root, dir, fork, command, o).code === 0)
      block(`the check passes at ${fork} before the change; it must fail there and pass at HEAD`);
    if (runAt(cwd, env, root, dir, tip, command, o).code !== 0)
      block(`the check fails at HEAD ${tip}; it must pass there`);
    o.out(`PASS the check fails at ${fork} and passes at ${tip}\n`);
    return { code: 0 };
  }
  if (expect.length === 0) usage();
  const at = sha(cwd, env, commit);
  const s = subject(cwd, env, at);
  const failing = RED_SUBJECT.test(s);
  if (!failing && !(type === "refactor" && BASELINE_SUBJECT.test(s)))
    block(
      `${at} is '${s}', not a ${type === "refactor" ? "test(baseline) or test(red)" : "test(red)"} commit; run red at the commit that holds the test`,
    );
  const { code, out } = runAt(cwd, env, root, dir, at, command, o);
  if (failing && code === 0) block(`the test passes at ${at}; a test(red) test must fail there`);
  if (!failing && code !== 0)
    block(`a refactor's baseline test fails at ${at}; it must pass there`);
  const missing = expect.filter((name) => !out.includes(name));
  if (missing.length > 0)
    block(
      `the output never names ${missing.join(", ")}: the run did not reach the test, such as a load, import, or syntax failure, or a command that selects no test`,
    );
  o.out(
    failing
      ? `PASS ${at}: the test fails; read the output above to confirm it fails for the missing behavior\n`
      : `PASS ${at}: the baseline test passes\n`,
  );
  return { code: 0 };
};

/** Runs a Check as `timeout 120 bash -c "$cmd" </dev/null 2>&1` does: status and merged output. */
const runCheck = (cmd: string, cwd: string, env: Env): { code: number; out: string } => {
  const dir = fs.mkdtempSync(`${os.tmpdir()}/dev-check-`);
  const file = `${dir}/out`;
  const fd = fs.openSync(file, "w");
  let closed = false;
  try {
    // A timeout ends the Check's whole process group, so no child outlives it.
    const sup = supervised(["bash", "-c", cmd], 120_000);
    const [prog = "", ...args] = sup.argv;
    let r: ReturnType<typeof spawnSync>;
    let marked = false;
    try {
      r = spawnSync(prog, args, {
        cwd: utf8(cwd),
        env: spawnEnv(env),
        stdio: ["ignore", fd, fd],
        timeout: sup.backstop,
        killSignal: "SIGKILL",
      });
      marked = sup.timedOut();
    } finally {
      sup.done();
    }
    fs.closeSync(fd);
    closed = true;
    const raw = readBytes(b(file)) ?? "";
    const timedOut = (r.error as NodeJS.ErrnoException | undefined)?.code === "ETIMEDOUT" || marked;
    const errText = r.error && !timedOut ? `${b(r.error.message)}\n` : "";
    return { code: timedOut ? 124 : exitCode(r), out: raw + errText };
  } finally {
    if (!closed) {
      try {
        fs.closeSync(fd);
      } catch {}
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
};

const pcs = (cwd0: string, env: Env, argv: readonly string[], o: Output): Out2 => {
  if (argv.length < 2) usage();
  const plan = argv[1] as string;
  let cwd = ".";
  const only: string[] = [];
  for (let i = 2; i < argv.length; ) {
    const a = argv[i] as string;
    if (a === "--cwd") {
      if (i + 1 >= argv.length) usage();
      cwd = argv[i + 1] as string;
      i += 2;
    } else if (/^PC-[1-9]/.test(a)) {
      only.push(a);
      i++;
    } else usage();
  }
  const abs = (p: string) => (p.startsWith("/") ? p : `${cwd0}/${p}`);
  if (!isFile(abs(plan)) || !readable(abs(plan))) block(`plan not found: ${plan}`);
  if (!isDir(abs(cwd))) block(`no directory: ${cwd}`);
  const list = planPcs(readBytes(abs(plan)) ?? "");
  if (list.length === 0 && only.length === 0) {
    o.out("PASS no PCs\n");
    return { code: 0 };
  }
  let failed = false;
  let ran = false;
  for (const [id, cmd] of list.length > 0 ? list : [["", ""] as [string, string]]) {
    if (only.length > 0 && !only.includes(id)) continue;
    ran = true;
    if (cmd === "") {
      o.out(`FAIL ${id}: no Check command\n`);
      failed = true;
      continue;
    }
    const r = runCheck(cmd, abs(cwd), env);
    if (r.code === 0) o.out(`PASS ${id}: ${cmd}\n`);
    else {
      failed = true;
      o.out(`FAIL ${id} (exit ${r.code}): ${cmd}\n`);
      const text = stripNewlines(r.out);
      if (text !== "") for (const l of text.split("\n").slice(-5)) o.out(`  ${l}\n`);
    }
  }
  if (!ran) block(`none of the named PCs is in ${plan}`);
  for (const id of only)
    if (!list.some(([pid]) => pid === id)) {
      o.out(`FAIL ${id}: not in ${plan}\n`);
      failed = true;
    }
  return { code: failed ? 1 : 0 };
};

type Out2 = { code: number };

export const devCheck: Command = (ctx) => {
  const o = new Output();
  try {
    const sub = ctx.argv[0];
    const r =
      sub === "proof"
        ? proof(ctx.cwd, ctx.env, ctx.argv, o)
        : sub === "sequence"
          ? sequence(ctx.cwd, ctx.env, ctx.argv, o)
          : sub === "red"
            ? red(ctx.cwd, ctx.env, ctx.argv, o)
            : sub === "artifacts"
              ? artifacts(ctx.cwd, ctx.env, ctx.argv, o)
              : sub === "pcs"
                ? pcs(ctx.cwd, ctx.env, ctx.argv, o)
                : sub === "rules"
                  ? { code: projectRules(ctx.cwd, ctx.env, ctx.argv, o, usage) }
                  : usage();
    return o.done(r.code);
  } catch (e) {
    if (e instanceof Exit) {
      o.err(e.text);
      return o.done(e.code);
    }
    throw e;
  }
};
