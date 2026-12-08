// Mechanical checks for the dev phases: a test-first proof commit, a TC test's run at it, a diff's
// artifacts, and a plan's PC Checks (../rules/plan-verification.md,
// ../skills/design-feature/SKILL.md#6-finish).

import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import { b, rowsOf, stripNewlines, utf8 } from "./bytes.ts";
import { type Command, Exit, Output } from "./cli.ts";
import { appendLog, PlanLib, stackLog } from "./plan-lib.ts";
import {
  type Env,
  exitCode,
  git,
  isDir,
  isFile,
  P,
  readable,
  readBytes,
  run,
  spawnEnv,
} from "./sys.ts";
import { testPath } from "./test-path.ts";
import { mainRoot } from "./utils.ts";
import { DEFAULT_DEPS } from "./worktree.ts";

const USAGE =
  "usage: dev-check.js proof <commit> [--test path] [--stub path] | red <proof commit> --plan <plan> --tc TC-<n> ... [--refactor] --expect <test name> ... -- <command> [arg ...] | artifacts <base> [head] | pcs <plan> [--cwd dir] [PC-<n> ...]";

const block: (text: string) => never = (text) => {
  throw new Exit(1, `BLOCK ${text}\n`);
};
const usage = (): never => block(USAGE);

/** rg's [[:space:]] inside a line. */
const S = "[ \\t\\v\\f\\r]";

const TEST_DECL = new RegExp(
  `#\\[(test|cfg\\(test\\))|\\bmod tests\\b|\\bdef test|\\bclass Test|\\bfunc (Test|Benchmark|Fuzz)|@(Test|ParameterizedTest|Nested)\\b|\\[(Test|Fact|Theory)\\]|\\b(it|test|describe)(\\.(each|only|skip))?${S}*\\(|\\bTEST(_F|_P|_CASE)?${S}*\\(|\\bfunction test`,
);
const THROWING = new RegExp(
  `(=>|return)${S}*(throw\\b|panic!|todo!|unimplemented!|unreachable!|raise\\b)`,
);
const VALUE = new RegExp(`return${S}+[^; \\t\\v\\f\\r]|=>${S}*[^;{ \\t\\v\\f\\r]`);
const BODYLESS = new RegExp(
  `^${S}*(pass|\\.\\.\\.)${S}*$|:${S}*(pass|\\.\\.\\.)${S}*$|\\)[^{]*\\{${S}*\\}${S}*$|^${S}*return${S}*;?${S}*$|:${S}*return${S}*$`,
);

/** Lines as a here-string feeds them to a line tool: `$(...)` output plus one newline. */
const hereLines = (text: string): string[] => stripNewlines(text).split("\n");

/** Added lines of a commit's diff for one path: `sed -n 's/^+\([^+]\)/\1/p'`. */
const additions = (cwd: string, env: Env, commit: string, path: string): string =>
  stripNewlines(
    git(["show", "--format=", "--unified=0", commit, "--", path], { cwd, env })
      .stdout.split("\n")
      .filter((l) => /^\+[^+]/.test(l))
      .map((l) => `${l.slice(1)}\n`)
      .join(""),
  );

/** Line numbers, in the commit's version of path, of the lines the commit adds to it. */
const addedLineNumbers = (cwd: string, env: Env, commit: string, path: string): number[] => {
  const out: number[] = [];
  const diff = git(["show", "--format=", "--unified=0", commit, "--", path], { cwd, env });
  for (const l of diff.stdout.split("\n")) {
    const m = /^@@ -[0-9]+(?:,[0-9]+)? \+([0-9]+)(?:,([0-9]+))? @@/.exec(l);
    if (!m) continue;
    const start = Number(m[1]);
    const count = m[2] === undefined ? 1 : Number(m[2]);
    for (let i = 0; i < count; i++) out.push(start + i);
  }
  return out;
};

/**
 * --test exempts a path that does not look like a test, so it is the one way past the non-test-path
 * block. The claim must be backed by in-source test code: the file existed before the commit, and
 * every line the commit adds sits at or after the file's first test declaration, so implementation
 * added above the tests, or a new file mixing both, cannot pass as a test.
 */
const inlineTest = (cwd: string, env: Env, commit: string, path: string): void => {
  if (git(["cat-file", "-e", `${commit}^:${path}`], { cwd, env }).code !== 0)
    block(
      `--test path is new in the commit: ${path} (put a new test file under a test path, such as tests/ or a _test. name)`,
    );
  const added = addedLineNumbers(cwd, env, commit, path);
  if (added.length === 0) return;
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
};

const proof = (cwd: string, env: Env, argv: readonly string[], o: Output): Out2 => {
  if (argv.length < 2) usage();
  const commit = argv[1] as string;
  if (git(["rev-parse", "--verify", `${commit}^{commit}`], { cwd, env }).code !== 0)
    block(`unknown proof commit: ${commit}`);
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
  let found = false;
  const tree = git(["diff-tree", "--no-commit-id", "--name-only", "-r", commit], { cwd, env });
  for (const path of tree.stdout.split("\n")) {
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
  o.out(`PASS proof commit ${commit}\n`);
  return { code: 0 };
};

const artifacts = (cwd: string, env: Env, argv: readonly string[], o: Output): Out2 => {
  if (argv.length < 2 || argv.length > 3) usage();
  const base = argv[1] as string;
  if (base === "") block("invalid ref: empty base");
  if (git(["rev-parse", "--verify", "--quiet", `${base}^{commit}`], { cwd, env }).code !== 0)
    block(`invalid ref: ${base}`);
  const end = argv[2] || "HEAD";
  if (git(["rev-parse", "--verify", "--quiet", `${end}^{commit}`], { cwd, env }).code !== 0)
    block(`invalid ref: ${end}`);
  const range = `${base}..${end}`;
  const added = hereLines(
    git(["diff", range], { cwd, env })
      .stdout.split("\n")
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
  return { code: 0 };
};

/** "<id> TAB <command>" per PC declared under ## Implementation Steps, outside fences. */
export const planPcs = (text: string): [string, string][] => {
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
  let refactor = false;
  for (let i = 2; i < sep; i++) {
    const arg = argv[i] as string;
    if (arg === "--refactor") refactor = true;
    else if (arg === "--expect" && i + 1 < sep) expect.push(argv[++i] as string);
    else if (arg === "--tc" && i + 1 < sep) {
      const id = argv[++i] as string;
      if (!/^TC-[1-9][0-9]*$/.test(id)) usage();
      tcs.push(id);
    } else if (arg === "--plan" && i + 1 < sep) planArg = argv[++i] as string;
    else usage();
  }
  if (expect.length === 0 || expect.includes("") || planArg === "" || tcs.length === 0) usage();
  const proved = [...new Set(tcs)];
  const command = argv.slice(sep + 1);
  const recorded = command.join(" ");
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
  if (/^config$/i.test(type))
    block(
      `${plan} is Type: config; its TCs are checks of the config at the tip, so red proves no TC test`,
    );
  const isRefactor = /^refactor$/i.test(type);
  if (refactor !== isRefactor)
    block(
      refactor
        ? `${plan} is Type: ${type}; --refactor proves a refactor's baseline test passes, so rerun its TC without --refactor`
        : `${plan} is Type: ${type}; a refactor's baseline test passes, so rerun it with --refactor`,
    );
  const dir = fs.mkdtempSync(`${os.tmpdir()}/dev-red-`);
  const wt = `${b(dir)}/wt`;
  let ran: ReturnType<typeof run>;
  try {
    const add = git(["worktree", "add", "--detach", "--quiet", wt, sha], { cwd, env });
    if (add.code !== 0) block(`cannot create a worktree at ${sha}: ${stripNewlines(add.stderr)}`);
    for (const d of DEFAULT_DEPS)
      if (isDir(`${root}/${d}`) && !fs.existsSync(P(`${wt}/${d}`)))
        fs.symlinkSync(P(`${root}/${d}`), P(`${wt}/${d}`));
    ran = run(command, { cwd: wt, env, timeout: RED_TIMEOUT });
  } finally {
    git(["worktree", "remove", "--force", wt], { cwd, env });
    fs.rmSync(dir, { recursive: true, force: true });
    git(["worktree", "prune"], { cwd, env });
  }
  const out = stripNewlines(`${ran.stdout}${ran.stderr}`);
  o.out(`ran at ${sha}, exit ${ran.code}: ${command.join(" ")}\n`);
  if (out !== "") for (const l of out.split("\n").slice(-RED_TAIL)) o.out(`  ${l}\n`);
  if (ran.code === 124)
    block(`the command timed out after ${RED_TIMEOUT / 1000} s at ${sha}; run only that test`);
  if (ran.code === 126 || ran.code === 127)
    block(`the command could not run at ${sha} (exit ${ran.code}); fix the command`);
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

/** Runs a Check as `timeout 120 bash -c "$cmd" </dev/null 2>&1` does: status and merged output. */
const runCheck = (cmd: string, cwd: string, env: Env): { code: number; out: string } => {
  const dir = fs.mkdtempSync(`${os.tmpdir()}/dev-check-`);
  const file = `${dir}/out`;
  const fd = fs.openSync(file, "w");
  try {
    const r = spawnSync("bash", ["-c", utf8(cmd)], {
      cwd: utf8(cwd),
      env: spawnEnv(env),
      stdio: ["ignore", fd, fd],
      timeout: 120_000,
      killSignal: "SIGTERM",
    });
    fs.closeSync(fd);
    const out = readBytes(file) ?? "";
    const timedOut = (r.error as NodeJS.ErrnoException | undefined)?.code === "ETIMEDOUT";
    return { code: timedOut ? 124 : exitCode(r), out };
  } finally {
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
        : sub === "red"
          ? red(ctx.cwd, ctx.env, ctx.argv, o)
          : sub === "artifacts"
            ? artifacts(ctx.cwd, ctx.env, ctx.argv, o)
            : sub === "pcs"
              ? pcs(ctx.cwd, ctx.env, ctx.argv, o)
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
