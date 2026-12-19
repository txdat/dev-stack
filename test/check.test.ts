import assert from "node:assert/strict";
import * as fs from "node:fs";
import { test } from "node:test";
import { devCheck } from "../plugins/dev/core/check.ts";
import { git, repo, run, tmp, write } from "./helpers.ts";

const setup = () => {
  const dir = repo(`${tmp("dev-check-test")}/r`);
  write(`${dir}/README.md`, "seed\n");
  git(dir, "add", ".");
  git(dir, "commit", "-qm", "readme");
  const check = (...argv: string[]) => run(devCheck, argv, { cwd: dir });
  const ok = (...argv: string[]) => {
    const r = check(...argv);
    assert.equal(r.code, 0, `${argv.join(" ")}: ${r.all}`);
    return r;
  };
  const bad = (...argv: string[]) => {
    const r = check(...argv);
    assert.notEqual(r.code, 0, `expected a block: ${argv.join(" ")}: ${r.all}`);
    return r;
  };
  const commit = (msg: string, files: Record<string, string> = {}) => {
    for (const [f, t] of Object.entries(files)) write(`${dir}/${f}`, t);
    git(dir, "add", ".");
    git(dir, "commit", "-q", "--allow-empty", "-m", msg);
  };
  const reset = (to: string) => git(dir, "reset", "-q", "--hard", to);
  return { dir, check, ok, bad, commit, reset };
};

test("proof: test-first commits, test paths, inline tests, and stubs", () => {
  const { dir, ok, bad, commit, reset } = setup();
  commit("test(red): unit", { "tests/unit_test.py": "assert behavior\n" });
  ok("proof", git(dir, "rev-parse", "HEAD"));

  commit("test(red): empty");
  bad("proof", "HEAD");
  reset("HEAD~1");

  commit("test(red): bad stub", { "src/unit.py": "return 1\n" });
  bad("proof", "HEAD", "--stub", "src/unit.py");
  reset("HEAD~1");

  // In-source tests go in a file that exists before the proof commit.
  commit("lib", { "src/lib.rs": "fn lib() {}\n" });
  const seeded = git(dir, "rev-parse", "HEAD");
  commit("test(red): inline rust test", {
    "src/lib.rs": "fn lib() {}\n#[test]\nfn behavior() {}\n",
  });
  ok("proof", "HEAD", "--test", "src/lib.rs");

  // --test is the only way past the non-test-path block, so it must be backed by test code:
  // declaring a plain implementation file as a test cannot launder it.
  reset(seeded);
  commit("test(red): smuggled impl", { "src/impl.py": "def f():\n    return 42\n" });
  bad("proof", "HEAD", "--test", "src/impl.py");
  bad("proof", "HEAD", "--stub", "src/impl.py");
  bad("proof", "HEAD");

  // A new file is never in-source test code, even with a test declaration in it.
  reset(seeded);
  commit("test(red): new mixed file", {
    "src/cache.ts": 'export const cache = () => 42;\ntest("x", () => {});\n',
  });
  assert.match(bad("proof", "HEAD", "--test", "src/cache.ts").all, /new in the commit/);

  // Implementation added above an existing file's tests is not test code.
  reset(seeded);
  commit("tests", { "src/lib.rs": "fn lib() {}\n#[cfg(test)]\nmod tests {\n}\n" });
  commit("test(red): impl above the tests", {
    "src/lib.rs": "fn lib() {}\npub fn cache() -> i32 { 42 }\n#[cfg(test)]\nmod tests {\n}\n",
  });
  assert.match(
    bad("proof", "HEAD", "--test", "src/lib.rs").all,
    /above its first test declaration/,
  );

  // The first in-source tests a file gets pass when appended below its code.
  reset(seeded);
  commit("test(red): first inline tests", {
    "src/lib.rs": "fn lib() {}\n#[cfg(test)]\nmod tests {\n#[test]\nfn behavior() {}\n}\n",
  });
  ok("proof", "HEAD", "--test", "src/lib.rs");

  // In-source test blocks that open before their first test call count from their opener.
  const inline: [string, string, string][] = [
    [
      "src/sum.ts",
      "export const sum = (a: number, b: number) => a + b;\n",
      'if (import.meta.vitest) {\n  const { it, expect } = import.meta.vitest;\n  it("adds", () => expect(sum(1, 2)).toBe(3));\n}\n',
    ],
    [
      "src/sum.zig",
      "pub fn sum(a: i32, b: i32) i32 { return a + b; }\n",
      'test "adds" {\n    try expect(sum(1, 2) == 3);\n}\n',
    ],
    [
      "src/sum.d",
      "int sum(int a, int b) { return a + b; }\n",
      "unittest {\n    assert(sum(1, 2) == 3);\n}\n",
    ],
  ];
  for (const [file, code, tests] of inline) {
    reset(seeded);
    commit("code", { [file]: code });
    commit("test(red): in-source tests", { [file]: code + tests });
    ok("proof", "HEAD", "--test", file);
    commit("test(red): code above them", { [file]: `export const more = 1;\n${code}${tests}` });
    bad("proof", "HEAD", "--test", file);
  }

  reset(seeded);
  commit("test(red): inline rust test again", {
    "src/lib.rs": "fn lib() {}\n#[test]\nfn behavior() {}\n",
  });
  ok("proof", "HEAD", "--test", "src/lib.rs");

  // A revised plan's test(update) edits or deletes existing in-source test code.
  commit("test(update): change an inline rust test", {
    "src/lib.rs": "fn lib() {}\n#[test]\nfn behavior() { assert_eq!(1, 2); }\n",
  });
  ok("proof", "HEAD", "--test", "src/lib.rs");
  commit("test(update): delete an inline rust test", { "src/lib.rs": "fn lib() {}\n" });
  ok("proof", "HEAD", "--test", "src/lib.rs");
  reset("HEAD~2");

  // Files past the pipe buffer.
  let big = "#[cfg(test)]\nmod tests {\n#[test]\nfn behavior() {}\n}\n";
  for (let i = 1; i <= 2000; i++) big += `// padding line ${i} for a file past the pipe buffer\n`;
  commit("big", { "src/big.rs": "fn big() {}\n" });
  big = `fn big() {}\n${big}`;
  commit("test(red): large inline rust test", { "src/big.rs": big });
  ok("proof", "HEAD", "--test", "src/big.rs");
  commit("test(update): edit a large inline rust test", {
    "src/big.rs": `${big}// edited at the end\n`,
  });
  ok("proof", "HEAD", "--test", "src/big.rs");
  reset("HEAD~3");

  commit("test(red): throwing stubs", {
    "src/stub.rs": 'fn stub() -> u32 { match 0 { _ => todo!("later") } }\n',
    "src/Stub.cs": "int Foo() => throw new NotImplementedException();\n",
  });
  ok("proof", "HEAD", "--stub", "src/stub.rs", "--stub", "src/Stub.cs");

  // A body-less stub returns None/null/zero implicitly: no `return` for the value-implementation
  // scan to catch, but enough to turn a RED test green.
  const stubs: [string, string, boolean][] = [
    ["src/stub.py", "def apply(tx):\n    pass\n", false],
    ["src/stub.go", "func Apply(tx Tx) Receipt {}\n", false],
    ["src/stub.py", "def apply(tx):\n    return\n", false],
    ["src/stub.py", "def apply(tx):\n    raise NotImplementedError\n", true],
  ];
  for (const [file, text, passes] of stubs) {
    reset("HEAD~1");
    commit("test(red): stub", { [file]: text });
    (passes ? ok : bad)("proof", "HEAD", "--stub", file);
  }
});

test("artifacts: conflict markers block, debug-like lines are listed, bad refs block", () => {
  const { check, ok, bad, commit } = setup();
  commit("test(red): unit", { "tests/unit_test.py": "assert behavior\n" });
  ok("artifacts", "HEAD~1", "HEAD");

  // Debug-like lines are listed for review-code to judge; they do not block.
  commit("debug", { "src/unit.js": 'console.log("debug")\n' });
  assert.match(ok("artifacts", "HEAD~1", "HEAD").out, /REVIEW[\s\S]*console\.log\("debug"\)/);

  // Conflict markers block, and the report renders newlines.
  commit("conflict", { "src/conflict.txt": "<<<<<<< ours\na\n=======\nb\n>>>>>>> theirs\n" });
  const blocked = bad("artifacts", "HEAD~1", "HEAD").all;
  assert.ok(!blocked.includes("\\n"), blocked);
  assert.match(blocked, /\n.*<<<<<<</);
  commit("resolve conflict", { "src/conflict.txt": "a\n" });
  ok("artifacts", "HEAD~1", "HEAD");

  // Marker-like text that is not a whole marker does not block.
  commit("marker-like text", { "src/notes.md": "Title\n==========\n>>>>>>>>> quoted\n" });
  ok("artifacts", "HEAD~1", "HEAD");

  // An unresolvable ref must block, not scan an empty diff and pass.
  bad("artifacts", "nonexistent-ref", "HEAD");
  bad("artifacts", "HEAD", "nonexistent-ref");
  bad("artifacts", "", "HEAD");

  // `print(` inside a longer identifier is not a debug print.
  commit("identifiers containing print", { "src/names.py": "pprint(x)\nbuild_blueprint(y)\n" });
  assert.ok(!check("artifacts", "HEAD~1", "HEAD").out.includes("REVIEW"));

  // Scanned code is echoed verbatim: a `\c` must not truncate the report.
  commit("escape in finding", { "src/escape.py": 'print("a\\cb")\n' });
  assert.ok(check("artifacts", "HEAD~1", "HEAD").out.includes("a\\cb"));
});

test("artifacts: the user's color, diff driver, and binary attributes never hide a marker", () => {
  const { dir, bad, commit } = setup();
  git(dir, "config", "color.ui", "always");
  git(dir, "config", "diff.external", "true");
  write(`${dir}/.git/info/attributes`, "*.txt -diff\n");
  commit("conflict", { "src/conflict.txt": "<<<<<<< ours\na\n=======\nb\n>>>>>>> theirs\n" });
  assert.match(bad("artifacts", "HEAD~1", "HEAD").all, /<<<<<<< ours/);
  // A ref shaped like an option is a bad ref, never an option.
  bad("artifacts", "--output=/dev/null", "HEAD");
});

test("artifacts: a binary file read as text adds no finding", () => {
  const { dir, ok, commit } = setup();
  commit("binary", {});
  fs.writeFileSync(
    `${dir}/logo.bin`,
    Buffer.from([0, 1, 2, 0x89, 0x50, 0x4e, 0x47, 0, 10, 255, 0]),
  );
  git(dir, "add", ".");
  git(dir, "commit", "-qm", "add binary");
  const r = ok("artifacts", "HEAD~1", "HEAD");
  assert.ok(!r.out.includes("REVIEW") && !r.out.includes("BLOCK"), r.all);
});

test("pcs: every PC Check under Implementation Steps in one batch", () => {
  const { dir, check, bad } = setup();
  const plan = `${dir}/pr1.spec.md`;
  write(`${dir}/src/gate.py`, "def gate():\n  pass\n");
  const steps = [
    "# PCs",
    "Status: planning",
    "## Implementation Steps",
    "ST-1 — change — satisfies TC-1",
    '  PC-1 — gate() exists — Check: `grep -q "def gate" src/gate.py` (the definition)',
    '  PC-2 — no caller of old() — Check: ! grep -rq "old(" src',
    "```",
    "  PC-9 — fenced — Check: false",
    "```",
  ].join("\n");
  write(plan, `${steps}\n## Test Cases\nPC-8 — elsewhere — Check: false\n`);
  const all = check("pcs", plan);
  assert.equal(
    all.out,
    'PASS PC-1: grep -q "def gate" src/gate.py\nPASS PC-2: ! grep -rq "old(" src\n',
  );

  write(
    plan,
    `${steps}\n  PC-3 — a missing file — Check: test -f src/missing.py\n  PC-4 — no check\n`,
  );
  const failing = check("pcs", plan);
  assert.equal(failing.code, 1);
  assert.ok(failing.out.includes("FAIL PC-3 (exit 1): test -f src/missing.py"), failing.out);
  assert.ok(failing.out.includes("FAIL PC-4: no Check command"), failing.out);

  const named = run(devCheck, ["pcs", plan, "--cwd", dir, "PC-1"], { cwd: "/" });
  assert.equal(named.out, 'PASS PC-1: grep -q "def gate" src/gate.py\n');

  bad("pcs", plan, "PC-7");
  const unknown = check("pcs", plan, "PC-1", "PC-7");
  assert.equal(unknown.code, 1);
  assert.ok(unknown.out.includes("FAIL PC-7: not in"), unknown.out);

  // A Check that reads its input does not swallow later PCs.
  const stdinPlan = `${dir}/pr2.spec.md`;
  write(
    stdinPlan,
    "# S\nStatus: planning\n## Implementation Steps\n  PC-1 — reads input — Check: `cat >/dev/null`\n  PC-2 — fails — Check: false\n",
  );
  const stdin = check("pcs", stdinPlan);
  assert.equal(stdin.code, 1);
  assert.ok(stdin.out.includes("FAIL PC-2"), stdin.out);

  // A Check killed by a signal reads as bash reports it: 128 plus the signal's number.
  const killedPlan = `${dir}/pr3.spec.md`;
  write(
    killedPlan,
    "# S\nStatus: planning\n## Implementation Steps\n  PC-1 — killed — Check: kill -KILL $$\n",
  );
  const killed = check("pcs", killedPlan);
  assert.equal(killed.code, 1);
  assert.ok(killed.out.includes("FAIL PC-1 (exit 137)"), killed.out);

  assert.equal(check("pcs", `${dir}/README.md`).out, "PASS no PCs\n");
  bad("pcs", `${dir}/README.md`, "PC-1");
  assert.ok(!fs.existsSync(`${dir}/nowhere`));
  bad("pcs", plan, "--cwd", `${dir}/nowhere`);
});

test("red: a TC test reruns at its proof commit", () => {
  const { dir, ok, bad, commit, check } = setup();
  fs.appendFileSync(`${dir}/.git/info/exclude`, "/node_modules/\n");
  fs.mkdirSync(`${dir}/node_modules`);
  write(`${dir}/node_modules/dep.txt`, "dep\n");
  const plan = `${dir}/docs/plans/12_red/pr1.spec.md`;
  write(
    plan,
    [
      "# Red test",
      "Status: implemented",
      "Spec: -",
      "Tip: -",
      "Type: feature",
      "Base: main",
      "Branch: feat/red",
      "Issue: #12",
      "",
      "## Goal",
      "g",
      "",
      "## Test Cases",
      "TC-1 — adds",
      "  Proves: AC-1",
      "  Fixture: f",
      "  Action: a",
      "  Expected: e",
      "TC-2 — other",
      "  Proves: AC-1",
      "  Fixture: f",
      "  Action: a",
      "  Expected: e",
      "",
    ].join("\n"),
  );
  const log = `${dir}/docs/plans/12_red/log`;
  const recorded = () => (fs.existsSync(log) ? fs.readFileSync(log, "utf8") : "");
  // The test names itself, then checks the behavior; the implementation lands after the proof.
  const runner = 'echo "test: TC-1 adds"; test -f node_modules/dep.txt && grep -q add src/a.txt\n';
  commit("test(red): adds", { "tests/a_test.sh": runner, "src/a.txt": "stub\n" });
  const proof = git(dir, "rev-parse", "HEAD");
  commit("feat: adds", { "src/a.txt": "add\n" });
  const red = (...args: string[]) => [
    "red",
    proof,
    "--plan",
    plan,
    ...args,
    "--",
    "sh",
    "tests/a_test.sh",
  ];

  const r = ok(...red("--tc", "TC-1", "--expect", "TC-1 adds"));
  assert.match(r.out, new RegExp(`ran at ${proof}, exit 1`));
  assert.match(r.out, /PASS .*: the test fails/);
  assert.match(
    recorded(),
    new RegExp(`^pr1: red pass ${proof} TC-1 -- sh tests/a_test.sh$`, "m"),
    "a PASS records the run",
  );
  assert.equal(git(dir, "status", "--porcelain"), "");
  assert.ok(!git(dir, "worktree", "list").includes("dev-red-"), "the worktree is removed");

  // A line break in the command cannot forge another stack-log line.
  const lines = recorded();
  const forged =
    'echo "TC-1 adds"; exit 1\npr1: code-review pass (1/3) at 0000000000000000000000000000000000000000';
  assert.match(
    bad(
      "red",
      proof,
      "--plan",
      plan,
      "--tc",
      "TC-1",
      "--expect",
      "TC-1 adds",
      "--",
      "sh",
      "-c",
      forged,
    ).all,
    /one line/,
  );
  assert.equal(recorded(), lines, "a line break recorded a forged line");

  // A BLOCK records nothing: the missing name, a test that passes at the commit, and a run that
  // cannot start. A refactor's baseline PASS records the TCs it proves, comma-joined in order.
  const before = recorded();
  assert.match(bad(...red("--tc", "TC-1", "--expect", "TC-2 other")).all, /never names TC-2 other/);
  const passing = check(
    "red",
    "HEAD",
    "--plan",
    plan,
    "--tc",
    "TC-1",
    "--expect",
    "TC-1 adds",
    "--",
    "sh",
    "tests/a_test.sh",
  );
  assert.match(passing.all, /BLOCK the test passes at/);
  assert.match(
    bad("red", "HEAD", "--plan", plan, "--tc", "TC-1", "--expect", "x", "--", "no-such-command-x")
      .all,
    /could not run .*exit 127/,
  );
  assert.equal(recorded(), before, "a BLOCK recorded a run");
  // A refactor's baseline PASS records on its own plan; the mode must match the plan's Type.
  const refactor = `${dir}/docs/plans/12_redrefactor/pr1.spec.md`;
  write(refactor, fs.readFileSync(plan, "utf8").replace(/^Type: feature$/m, "Type: refactor"));
  const refactorLog = `${dir}/docs/plans/12_redrefactor/log`;
  assert.match(
    bad(
      "red",
      "HEAD",
      "--refactor",
      "--plan",
      plan,
      "--tc",
      "TC-1",
      "--expect",
      "TC-1 adds",
      "--",
      "sh",
      "tests/a_test.sh",
    ).all,
    /Type: feature.*--refactor/,
  );
  assert.match(
    bad(
      "red",
      "HEAD",
      "--plan",
      refactor,
      "--tc",
      "TC-1",
      "--expect",
      "TC-1 adds",
      "--",
      "sh",
      "tests/a_test.sh",
    ).all,
    /Type: refactor.*--refactor/,
  );
  assert.equal(recorded(), before, "a mismatched refactor run recorded on the feature plan");
  ok(
    "red",
    "HEAD",
    "--refactor",
    "--plan",
    refactor,
    "--tc",
    "TC-1",
    "--tc",
    "TC-2",
    "--expect",
    "TC-1 adds",
    "--",
    "sh",
    "tests/a_test.sh",
  );
  assert.match(
    fs.readFileSync(refactorLog, "utf8"),
    /^pr1: red pass [0-9a-f]{40} TC-1,TC-2 -- sh tests\/a_test\.sh$/m,
    "a refactor's PASS records the TCs it proves",
  );
  // A TC the plan does not declare, or a plan that does not exist, records nothing.
  const records = recorded();
  assert.match(bad(...red("--tc", "TC-9", "--expect", "x")).all, /declares no TC-9/);
  assert.match(
    bad(
      "red",
      proof,
      "--plan",
      `${dir}/docs/plans/12_red/pr2.spec.md`,
      "--tc",
      "TC-1",
      "--expect",
      "x",
      "--",
      "true",
    ).all,
    /plan not found/,
  );
  assert.equal(recorded(), records, "a refused run recorded one");
  // A load failure: the run exits non-zero without reaching the test.
  commit("test(red): broken", { "tests/b_test.sh": "syntax error (\n" });
  assert.match(
    bad(
      "red",
      "HEAD",
      "--plan",
      plan,
      "--tc",
      "TC-1",
      "--expect",
      "TC-3 b",
      "--",
      "sh",
      "tests/b_test.sh",
    ).all,
    /never names TC-3 b/,
  );
  for (const args of [
    ["red", proof, "--", "sh"],
    ["red", proof, "--expect", "x"],
    ["red", proof, "--expect", "x", "--"],
    ["red", proof, "--bogus", "--expect", "x", "--", "true"],
    ["red", proof, "--plan", plan, "--expect", "x", "--", "true"],
  ])
    assert.match(bad(...args).all, /usage/, args.join(" "));
  assert.match(
    bad("red", "nope", "--plan", plan, "--tc", "TC-1", "--expect", "x", "--", "true").all,
    /unknown proof commit/,
  );
});

test("sequence: a direct edit's commits prove its Type test-first", () => {
  const { ok, bad, commit, reset, dir } = setup();
  const base = git(dir, "rev-parse", "HEAD");
  const seq = (type: string, ...extra: string[]) => ["sequence", base, "--type", type, ...extra];

  bad(...seq("feature"));
  commit("test(red): adds", { "tests/a_test.sh": "test a\n" });
  assert.match(bad(...seq("feature")).all, /out of sequence/);
  commit("feat: adds", { "src/a.txt": "a\n" });
  assert.match(ok(...seq("feature")).out, /PASS feature sequence/);
  // A refactor opens with a baseline, so a test(red) first is not one.
  assert.match(bad(...seq("refactor")).all, /opens with a 'test\(baseline\):'/);

  // Implementation commits change no test file; a test change goes in test(update).
  commit("feat: more", { "src/a.txt": "b\n", "tests/a_test.sh": "test b\n" });
  assert.match(bad(...seq("fix")).all, /changes test files: tests\/a_test\.sh/);
  reset("HEAD~1");
  commit("test(update): sharpen", { "tests/a_test.sh": "test b\n" });
  ok(...seq("fix"));
  // A proof or test(update) commit passes the proof check.
  commit("test(update): smuggle", { "src/a.txt": "c\n" });
  assert.match(bad(...seq("fix")).all, /non-test path: src\/a\.txt/);
  reset(base);

  // Refactor: baseline, the change, then a test(red) proving a review fix.
  commit("test(baseline): keeps", { "tests/b_test.sh": "keep b\n" });
  commit("refactor: split", { "src/b.txt": "b\n" });
  commit("test(red): review fix", { "tests/c_test.sh": "fix c\n" });
  commit("fix: review fix", { "src/b.txt": "c\n" });
  ok(...seq("refactor"));
  assert.match(bad(...seq("feature")).all, /no 'test\(red\):'|out of sequence/);
  // test(update) never changes a baseline test file.
  commit("test(update): edit the baseline", { "tests/b_test.sh": "keep b changed\n" });
  assert.match(bad(...seq("refactor")).all, /changes a baseline test file/);
  reset(base);

  // A baseline's in-source test lines stay at HEAD.
  commit("lib", { "src/lib.rs": "fn lib() {}\n" });
  const libBase = git(dir, "rev-parse", "HEAD");
  commit("test(baseline): inline", { "src/lib.rs": "fn lib() {}\n#[test]\nfn keeps() {}\n" });
  commit("refactor: rename", { "src/lib.rs": "fn lib2() {}\n#[test]\nfn keeps() {}\n" });
  ok("sequence", libBase, "--type", "refactor", "--test", "src/lib.rs");
  commit("refactor: drop", { "src/lib.rs": "fn lib2() {}\n#[test]\nfn changed() {}\n" });
  assert.match(
    bad("sequence", libBase, "--type", "refactor", "--test", "src/lib.rs").all,
    /changes test files: src\/lib\.rs/,
  );
  reset(base);

  // Config: no proof commit, only config files.
  commit("config: enable the cache", {
    "config.json": '{"cache":true}\n',
    Dockerfile: "FROM x\n",
    "README.md": "cache: on\n",
  });
  ok(...seq("config"));
  commit("config: and code", { "src/cache.ts": "export const c = 1;\n" });
  assert.match(bad(...seq("config")).all, /neither config nor docs: src\/cache\.ts/);
  reset("HEAD~1");
  // A rename lists its old path too, so code moved into a docs path still blocks.
  commit("lib", { "src/x.ts": "export const x = 1;\n" });
  const lib = git(dir, "rev-parse", "HEAD");
  fs.mkdirSync(`${dir}/docs`, { recursive: true });
  git(dir, "mv", "src/x.ts", "docs/x.md");
  git(dir, "commit", "-qm", "config: move code into docs");
  assert.match(bad("sequence", lib, "--type", "config").all, /neither config nor docs: src\/x\.ts/);
  reset("HEAD~2");
  commit("test(red): a config test", { "tests/c_test.sh": "x\n" });
  assert.match(bad(...seq("config")).all, /has no proof commit/);
  bad("sequence", base, "--type", "docs");
});

test("red --type: a direct edit's test or check runs without a plan", () => {
  const { ok, bad, commit, dir } = setup();
  const base = git(dir, "rev-parse", "HEAD");
  const runner = 'echo "test: adds"; grep -q add src/a.txt\n';
  commit("test(red): adds", { "tests/a_test.sh": runner });
  const red = git(dir, "rev-parse", "HEAD");
  const cmd = ["--", "sh", "tests/a_test.sh"];
  assert.match(
    ok("red", red, "--type", "feature", "--expect", "test: adds", ...cmd).out,
    /PASS .*fails/,
  );
  // The output must name the test, and a test(red) test must fail at its commit.
  assert.match(
    bad("red", red, "--type", "fix", "--expect", "other", ...cmd).all,
    /never names other/,
  );
  commit("feat: adds", { "src/a.txt": "add\n" });
  assert.match(
    bad("red", "HEAD", "--type", "feature", "--expect", "test: adds", ...cmd).all,
    /not a test\(red\) commit/,
  );
  // A feature never proves with a baseline; a refactor's baseline must pass at its commit.
  commit("test(baseline): keeps", {
    "tests/b_test.sh": 'echo "test: keeps"; grep -q add src/a.txt\n',
  });
  const keep = ["--", "sh", "tests/b_test.sh"];
  bad("red", "HEAD", "--type", "feature", "--expect", "test: keeps", ...keep);
  assert.match(
    ok("red", "HEAD", "--type", "refactor", "--expect", "test: keeps", ...keep).out,
    /baseline test passes/,
  );
  // Without a plan, red writes no stack log.
  assert.ok(!fs.existsSync(`${dir}/docs/plans`));
  bad("red", red, "--type", "feature", ...cmd);
  bad("red", red, "--type", "feature", "--plan", "x", "--expect", "test: adds", ...cmd);

  // Config: the check fails where the branch leaves base and passes at HEAD.
  const check = ["--", "grep", "-q", "add", "src/a.txt"];
  assert.match(ok("red", base, "--type", "config", ...check).out, /fails at .* and passes at/);
  assert.match(
    bad("red", red, "--type", "config", "--", "true").all,
    /passes at .* before the change/,
  );
  assert.match(bad("red", base, "--type", "config", "--", "false").all, /fails at HEAD/);
});

test("red: a config plan's TC check fails at the review base and passes at the Branch tip", () => {
  const { ok, bad, commit, dir } = setup();
  const base = git(dir, "rev-parse", "HEAD");
  git(dir, "switch", "-q", "-c", "feat/conf");
  commit("config: enable the cache", { "config.json": '{"cache":true}\n' });
  const tip = git(dir, "rev-parse", "HEAD");
  const plan = `${dir}/docs/plans/12_conf/pr1.spec.md`;
  write(
    plan,
    [
      "# Config",
      "Status: implemented",
      "Spec: -",
      "Tip: -",
      "Type: config",
      "Base: main",
      "Branch: feat/conf",
      "Issue: #12",
      "",
      "## Test Cases",
      "TC-1 — enables the cache",
      "  Proves: AC-1",
      "  Fixture: f",
      "  Action: a",
      "  Expected: e",
      "",
    ].join("\n"),
  );
  const log = `${dir}/docs/plans/12_conf/log`;
  const recorded = () => (fs.existsSync(log) ? fs.readFileSync(log, "utf8") : "");
  const check = ["--", "grep", "-q", "cache", "config.json"];
  // It runs only at the review base, and the check must tell the change apart.
  assert.match(bad("red", tip, "--plan", plan, "--tc", "TC-1", ...check).all, /review base/);
  assert.match(
    bad("red", base, "--plan", plan, "--tc", "TC-1", "--", "true").all,
    /passes at the review base/,
  );
  assert.match(
    bad("red", base, "--plan", plan, "--tc", "TC-1", "--", "false").all,
    /fails at the Branch tip/,
  );
  bad("red", base, "--refactor", "--plan", plan, "--tc", "TC-1", ...check);
  assert.equal(recorded(), "", "a BLOCK recorded a run");
  // The record names the tip, inside the review range code-review reads.
  ok("red", base, "--plan", plan, "--tc", "TC-1", ...check);
  assert.equal(recorded(), `pr1: red pass ${tip} TC-1 -- grep -q cache config.json\n`);
});

test("red: a monorepo test runs in its project with the project's dependencies", () => {
  const { dir, ok, bad, commit } = setup();
  fs.appendFileSync(`${dir}/.git/info/exclude`, "node_modules/\n");
  write(`${dir}/api/node_modules/dep.txt`, "dep\n");
  const plan = `${dir}/docs/plans/13_mono/pr1.spec.md`;
  write(
    plan,
    "# Mono\nStatus: implemented\nType: feature\nBase: main\nBranch: feat/mono\nIssue: #13\n\n## Test Cases\nTC-1 — adds\n  Proves: AC-1\n  Fixture: f\n  Action: a\n  Expected: e\n",
  );
  const log = `${dir}/docs/plans/13_mono/log`;
  // The runner reads its project's dependency by a path relative to the project directory.
  const runner = 'echo "test: adds"; test -f node_modules/dep.txt && grep -q add src.txt\n';
  commit("test(red): adds", { "api/package.json": "{}\n", "api/a_test.sh": runner });
  const proof = git(dir, "rev-parse", "HEAD");
  commit("feat: adds", { "api/src.txt": "add\n" });
  const cmd = ["--", "sh", "a_test.sh"];
  const direct = (...args: string[]) => [
    "red",
    proof,
    "--type",
    "feature",
    ...args,
    "--expect",
    "test: adds",
    ...cmd,
  ];

  const r = ok(
    "red",
    proof,
    "--plan",
    plan,
    "--tc",
    "TC-1",
    "--cwd",
    "api",
    "--expect",
    "test: adds",
    ...cmd,
  );
  assert.match(r.out, /PASS .*: the test fails/);
  assert.match(
    fs.readFileSync(log, "utf8"),
    new RegExp(`^pr1: red pass ${proof} TC-1 -- cd api && sh a_test.sh$`, "m"),
    "the record names the directory",
  );
  // Red runs only at a test(red) commit.
  assert.match(
    bad("red", "HEAD", "--type", "feature", "--cwd", "api", "--expect", "test: adds", ...cmd).all,
    /not a test\(red\) commit/,
  );
  // A check that passes at HEAD only through the project's linked dependency.
  const needsDep = ["--", "sh", "-c", "test -f node_modules/dep.txt && test -f src.txt"];
  ok("red", proof, "--type", "config", "--cwd", "api", ...needsDep);
  fs.rmSync(`${dir}/api/node_modules`, { recursive: true });
  assert.match(
    bad("red", proof, "--type", "config", "--cwd", "api", ...needsDep).all,
    /fails at HEAD/,
  );
  write(`${dir}/api/node_modules/dep.txt`, "dep\n");
  ok(...direct("--cwd", "api"));
  for (const d of ["/abs", "../api", "api/../api", "api//x", ".", "my api", ".hidden", "-P"])
    assert.match(bad(...direct("--cwd", d)).all, /--cwd takes a directory/);
  assert.match(bad(...direct("--cwd", "web")).all, /no directory web at/);
  // --cwd never enters a dependency link, which would run in the main root.
  assert.match(
    bad(...direct("--cwd", "api/node_modules")).all,
    /no directory api\/node_modules at/,
  );
});

test("audit 1B regressions: non-ASCII paths in sequence/proof, inlineTest deletions, and root commits", () => {
  const { dir, ok, bad, commit } = setup();
  git(dir, "checkout", "-qb", "feat/audit1b");
  // Proof commit with non-ASCII test path passes, and impl commit modifying it is blocked.
  write(`${dir}/tests/café.test.ts`, "test('x', () => {});\n");
  commit("test(red): add café test");
  ok("proof", "HEAD");
  write(`${dir}/src/app.ts`, "export const x = 1;\n");
  write(`${dir}/tests/café.test.ts`, "test('x', () => { /* edited */ });\n");
  commit("feat: edit impl and café test together");
  assert.match(bad("sequence", "main", "--type", "feature").all, /changes test files/);

  // inlineTest blocks deleting implementation lines above the first test declaration.
  write(`${dir}/src/mod.ts`, "export const a = 1;\nexport const b = 2;\ntest('m', () => {});\n");
  commit("chore: seed inline test file");
  write(`${dir}/src/mod.ts`, "export const a = 1;\ntest('m', () => {});\n");
  commit("test(red): delete impl line above test");
  assert.match(
    bad("proof", "HEAD", "--test", "src/mod.ts").all,
    /removes lines above its first test declaration/,
  );

  // Proof on a parentless root commit finds its changed paths via --root.
  const rootDir = tmp("dev-check-root");
  git(rootDir, "init", "-qb", "main");
  git(rootDir, "config", "user.email", "t@e");
  git(rootDir, "config", "user.name", "t");
  write(`${rootDir}/tests/init.test.ts`, "test('root', () => {});\n");
  git(rootDir, "add", ".");
  git(rootDir, "commit", "-qm", "test(red): root commit");
  const rootRes = run(devCheck, ["proof", "HEAD"], { cwd: rootDir });
  assert.equal(rootRes.code, 0, rootRes.all);
});

test("audit 2B regressions: red refuses symlinked plan and proof resolves commit SHA", () => {
  const { dir, bad, commit } = setup();
  const outside = `${tmp("dev-check-outside")}/pr1.spec.md`;
  write(
    outside,
    "# Outside\nStatus: implemented\nType: feature\nBase: main\nBranch: feat/x\nIssue: #1\n\n## Test Cases\nTC-1 — x\n  Proves: AC-1\n  Fixture: f\n  Action: a\n  Expected: e\n",
  );
  const linkDir = `${dir}/docs/plans/99_sym`;
  fs.mkdirSync(linkDir, { recursive: true });
  fs.symlinkSync(outside, `${linkDir}/pr1.spec.md`);
  assert.match(
    bad(
      "red",
      "HEAD",
      "--plan",
      `${linkDir}/pr1.spec.md`,
      "--tc",
      "TC-1",
      "--expect",
      "x",
      "--",
      "true",
    ).all,
    /plan not found/,
  );

  // A branch/tag named like a ref still passes proof once resolved to a commit SHA.
  commit("test(red): tagged", { "tests/tag.test.ts": "test('tag', () => {});\n" });
  git(dir, "tag", "v-proof");
  const r = run(devCheck, ["proof", "v-proof"], { cwd: dir });
  assert.equal(r.code, 0, r.all);
  assert.match(r.out, /PASS proof commit v-proof/);
});
