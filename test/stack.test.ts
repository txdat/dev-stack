// dev-stack.ts against scratch repositories: the stack listing, check, review verdicts, and next,
// whose runnable actions must pass their gates. The tests run in order over one repository.

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fsDefault, * as fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import * as path from "node:path";
import { test } from "node:test";
import { b, utf8 } from "../plugins/dev/core/bytes.ts";
import { PlanLib, planMentions, withLogLock } from "../plugins/dev/core/plan-lib.ts";
import { devStack } from "../plugins/dev/core/stack.ts";
import { jsonView, treeView } from "../plugins/dev/core/stack-view.ts";
import { design, type Env, gate, git, read, repo, run, tmp, write } from "./helpers.ts";

const ROOT = tmp("dev-stack-test");
const WTROOT = `${ROOT}/worktrees`;
const ENV = { AI_WORKTREES_ROOT: WTROOT };
const REPO = repo(`${ROOT}/repo`);
write(`${REPO}/README.md`, "seed\n");
git(REPO, "add", "README.md");
git(REPO, "commit", "-qm", "readme");
const DIR = `${REPO}/docs/plans/12_stack`;
const R = `${DIR}/pr1.spec.md`;
const C = `${DIR}/pr2.spec.md`;
const S = `${DIR}/pr3.spec.md`;
const G = `${DIR}/pr4.spec.md`;
const WT = `${WTROOT}/repo-12_stack-pr1`; // the root's own worktree
const NAMES: Record<string, string> = { [R]: "root", [C]: "child", [S]: "sib", [G]: "grand" };
const nameOf = (p: string) => NAMES[p] ?? path.basename(p);

/** A plan fixture; a rewritten fixture is a new plan, so it drops the old one's log lines. */
const writePlan = (plan: string, status: string, branch: string, parent?: string) => {
  write(
    plan,
    `# Stack test\nStatus: ${status}\nSpec: -\nTip: -\nType: feature\nBase: main\nBranch: ${branch}\nIssue: #12\n${
      parent ? `Stacks On: ${parent}\n` : ""
    }\n## Goal\nA ${path.basename(plan)}.\n\n` +
      "## Acceptance Criteria\nAC-1 — outcome\n  Source: request\n  Success: yes\n  Failure: no\n\n" +
      "## Test Cases\nTC-1 — scenario\n  Proves: AC-1\n  Fixture: f\n  Action: a\n  Expected: e\n\n" +
      "## Implementation Steps\nST-1 — change — satisfies TC-1\n",
  );
  const log = `${path.dirname(plan)}/log`;
  const n = /pr([0-9]+)\.spec\.md$/.exec(plan)?.[1];
  if (fs.existsSync(log))
    write(
      log,
      read(log)
        .split("\n")
        .filter((l) => !l.startsWith(`pr${n}: `))
        .join("\n"),
    );
};
const edit = (plan: string, f: (text: string) => string) => write(plan, f(read(plan)));
const setStatus = (plan: string, status: string, tip = "") =>
  edit(plan, (t) =>
    t.replace(/^Status: .*$/m, `Status: ${status}`).replace(/^Tip: .*$/m, `Tip: ${tip || "-"}`),
  );
/** sed's `/^## Goal/a <line>`. */
const addAfterGoal = (plan: string, line: string) =>
  edit(plan, (t) => t.replace(/^## Goal.*$/m, `$&\n${line}`));
const replaceLine = (plan: string, re: RegExp, by: string) => edit(plan, (t) => t.replace(re, by));
const fieldOf = (plan: string, key: string) =>
  new RegExp(`^${key}: (.*)$`, "m").exec(read(plan))?.[1];
const hasLine = (file: string, line: string) => read(file).split("\n").includes(line);
/** The tip of plan's Branch, or a SHA no commit has when the Branch does not exist. */
const tipOf = (plan: string) => {
  const r = lib().commitOf(b(`refs/heads/${fieldOf(plan, "Branch")}`));
  return r ?? "0".repeat(40);
};
const head = (sha: string) => git(REPO, "rev-parse", sha);

const st = (argv: string[], opts: { cwd?: string; env?: Env } = {}) =>
  run(devStack, argv, { cwd: opts.cwd ?? REPO, env: { ...ENV, ...opts.env } });
const ok = (...argv: string[]) => {
  const r = st(argv);
  assert.equal(r.code, 0, `${argv.join(" ")}: ${r.all}`);
  return r.out.replace(/\n$/, "");
};
const fails = (want: string, ...argv: string[]) => {
  const r = st(argv);
  assert.ok(
    r.code !== 0 && r.all.includes(want),
    `${argv.join(" ")}: expected '${want}': ${r.code} ${r.all}`,
  );
  return r.all;
};
const skillGate = (skill: string, plan: string) =>
  gate({ tool_input: { skill, args: plan } }, { cwd: REPO, env: ENV });

type JsonRow = {
  plan: string;
  path: string;
  status: string;
  parent: string | null;
  action: string;
  reason: string | null;
};
type Row = { plan: string; status: string; parent: string; action: string; reason: string };
const jsonRows = (root: string): JsonRow[] => JSON.parse(ok("next", root)) as JsonRow[];
// next's JSON rows name a plan by pr<N> and carry the full path; rows() uses the path and "-".
const rows = (root: string): Row[] =>
  jsonRows(root).map((r) => ({
    plan: r.path,
    status: r.status,
    parent: r.parent ?? "-",
    action: r.action,
    reason: r.reason ?? "-",
  }));
const rowOf = (root: string, plan?: string) => {
  const r = rows(root).find((x) => plan === undefined || x.plan === plan);
  return r === undefined ? "" : `${r.action}|${r.reason}`;
};

/** next's actions as `<name> <action>`, each runnable one checked against its gate. */
const expectNext = (want: string) => {
  const got = rows(R).map(({ plan, action }) => {
    if (["review-feature", "execute-feature", "review-code", "create-pr"].includes(action))
      assert.equal(
        skillGate(`dev-${action}`, plan),
        "",
        `next offers ${action} for ${plan}, which its gate blocks`,
      );
    return `${nameOf(plan)} ${action}`;
  });
  assert.equal(got.join(" "), want);
};

const lib = () =>
  new PlanLib(b(REPO), { cwd: b(REPO), env: { HOME: b(ROOT), AI_WORKTREES_ROOT: b(WTROOT) } });

test("worktrees default to ~/wt", () => {
  assert.equal(
    new PlanLib(b(REPO), { cwd: b(REPO), env: { HOME: b(ROOT) } }).worktreesRoot,
    `${ROOT}/wt`,
  );
});

test("stack lists the stack from its root", () => {
  writePlan(R, "planning", "feat/root");
  writePlan(C, "planning", "feat/child", "pr1");
  writePlan(S, "planning", "feat/sib", "pr1");
  writePlan(G, "planning", "feat/grand", "pr2");
  assert.equal(ok("stack", R), [R, C, S, G].join("\n"));
  // A plan path may start with ~.
  assert.ok(
    st(["stack", "~/repo/docs/plans/12_stack/pr1.spec.md"], { env: { HOME: ROOT } }).out.startsWith(
      `${R}\n`,
    ),
  );
  git(REPO, "worktree", "add", "-q", WT, "-b", "feat/root", "main");
  assert.equal(
    st(["stack", R], { cwd: WT }).out.trim().split("\n").length,
    4,
    "stack from a worktree",
  );
  fails(`stacks on ${R}; pass the stack's root`, "stack", C);
  fails("Plan must be", "stack", `${REPO}/README.md`);
  fails("Plan must be", "stack", `${ROOT}/other/docs/plans/12_stack/pr1.spec.md`);
  replaceLine(G, /^Stacks On: .*$/m, "- Stacks On: pr2");
  fails(`Unreadable 'Stacks On:' lines in: ${G}`, "stack", R);
  writePlan(G, "planning", "feat/grand", "pr4");
  fails(`Unreadable 'Stacks On:' lines in: ${G}`, "stack", R);
  writePlan(G, "planning", "feat/grand");
  fails("more than one plan without a", "stack", R);
  writePlan(G, "planning", "feat/grand", "pr2");
});

test("check", () => {
  assert.equal(ok("check", R), [R, C, S, G].map((p) => `PASS ${p}`).join("\n"));
  const exclude = `${REPO}/.git/info/exclude`;
  const saved = read(exclude);
  write(exclude, "");
  fails("does not ignore docs/plans", "check", R);
  // Git runs under the caller's env, as core reads it: here its global config ignores the plans.
  write(`${ROOT}/ignore-plans`, "/docs/plans/\n");
  write(`${ROOT}/gitconfig`, `[core]\n\texcludesFile = ${ROOT}/ignore-plans\n`);
  assert.equal(
    st(["check", R], { env: { GIT_CONFIG_GLOBAL: `${ROOT}/gitconfig` } }).code,
    0,
    "git did not run under the caller's GIT_CONFIG_GLOBAL",
  );
  write(exclude, saved);

  replaceLine(S, /^ {2}Proves: AC-1$/m, "  Proves: AC-9");
  let out = fails("", "check", R);
  assert.ok(new RegExp(`BLOCK ${S}\\n[\\s\\S]*AC-9`).test(out) && out.includes(`PASS ${G}`), out);
  writePlan(S, "planning", "feat/sib", "pr1");

  ok("review", R, "ready");
  setStatus(R, "approved");
  const specR = fieldOf(R, "Spec");
  replaceLine(C, /^ {2}Proves: AC-1$/m, "  Proves: AC-9");
  out = fails("", "check", R);
  assert.ok(out.startsWith(`SKIP ${R} (approved)\nBLOCK ${C}\n`), out);
  writePlan(C, "planning", "feat/child", "pr1");
  replaceLine(R, /^A pr1/m, "An edited pr1");
  out = fails("", "check", R);
  assert.ok(
    out.startsWith(
      `BLOCK ${R}\nIt is frozen: its spec, or a spec below it, changed since its approval at `,
    ),
    out,
  );
  assert.ok(hasLine(`${DIR}/log`, `pr1: approve approved at ${specR}`), read(`${DIR}/log`));

  ok("reopen", R);
  writePlan(R, "planning", "feat/root");
  replaceLine(R, /^Branch: .*$/m, "Branch: main");
  out = fails("Branch is its Base", "check", R);
  assert.ok(out.startsWith(`BLOCK ${R}\n`), out);
  writePlan(R, "planning", "feat/root");
  replaceLine(S, /^Branch: .*$/m, "Branch: main");
  out = fails("Branch is its Base", "check", R);
  assert.ok(new RegExp(`BLOCK ${S}\\n[\\s\\S]*Branch is its Base`).test(out), out);
  writePlan(S, "planning", "feat/sib", "pr1");

  fails(`stacks on ${R}; pass the stack's root`, "check", C);
  replaceLine(G, /^Stacks On: .*$/m, "- Stacks On: pr2");
  fails(`Unreadable 'Stacks On:' lines in: ${G}`, "check", R);
  writePlan(G, "planning", "feat/grand");
  fails("more than one plan without a", "check", R);
  writePlan(G, "planning", "feat/grand", "pr2");

  setStatus(R, "needs-changes");
  setStatus(C, "ready");
  ok("check", R);
  setStatus(C, "planning");
  setStatus(R, "published");
  fails("is published; no phase resumes it", "check", R);
  assert.ok(
    design(C, { cwd: REPO, env: ENV }).includes(
      "is published, and a published plan never becomes a parent",
    ),
  );
  setStatus(R, "planning");
  assert.ok(design("", { cwd: REPO, env: ENV }).includes("none was named"));
  assert.ok(skillGate("dev-review-feature", C).includes("needs it 'approved'"));

  // A gate that crashes blocks each plan without stopping the check. The command's own check
  // that Git ignores the plans runs first; each gate's runs after it.
  const plansIgnored = PlanLib.prototype.plansIgnored;
  let calls = 0;
  PlanLib.prototype.plansIgnored = () => {
    if (calls++ === 0) return true;
    throw new Error("boom");
  };
  try {
    out = fails("", "check", R);
  } finally {
    PlanLib.prototype.plansIgnored = plansIgnored;
  }
  for (const p of [R, C, S, G])
    assert.ok(
      out.includes(`BLOCK ${p}\ngate-check.js failed (boom) before reaching a verdict`),
      out,
    );
  ok("check", R);
});

test("next and review verdicts", () => {
  expectNext("root review-feature child wait-parent sib wait-parent grand wait-parent");
  fails("Usage", "review", R, "maybe");
  const lines = read(R).split("\n").length;
  const out = ok("review", R, "ready");
  assert.ok(
    out.startsWith("Status: ready, Spec: ") &&
      out.endsWith(` recorded in ${R}, review-feature round 1/3`),
    out,
  );
  assert.match(
    read(R).split("\n").slice(1, 8).join(" "),
    /^Status: ready Spec: [0-9a-f]{40} Tip: - Type: feature Base: main Branch: feat\/root Issue: #12$/,
  );
  assert.equal(read(R).split("\n").length, lines, "review appended a line");
  expectNext("root wait-user child wait-parent sib wait-parent grand wait-parent");
  replaceLine(R, /^A pr1/m, "An edited pr1");
  expectNext("root review-feature child wait-parent sib wait-parent grand wait-parent");
  ok("review", R, "needs-changes");
  assert.ok(hasLine(R, "Status: needs-changes") && /^Spec: [0-9a-f]{40}$/m.test(read(R)));
  expectNext("root revise child wait-parent sib wait-parent grand wait-parent");
  replaceLine(R, /^An edited pr1/m, "A revised pr1");
  expectNext("root review-feature child wait-parent sib wait-parent grand wait-parent");
  ok("review", R, "ready");
  const spec = fieldOf(R, "Spec");
  setStatus(R, "approved");
  assert.equal(fieldOf(R, "Spec"), spec, "approval changed the Spec hash");
  fails("a verdict records only before approval", "review", R, "ready");
  expectNext("root execute-feature child review-feature sib review-feature grand wait-parent");
  ok("review", C, "ready");
  addAfterGoal(R, "Revised contract.");
  expectNext("root blocked child review-feature sib review-feature grand wait-parent");
  setStatus(R, "planning");
  fails("is frozen: it was approved at", "review", R, "ready");
  assert.ok(rowOf(R).startsWith("blocked|it was approved at "), rowOf(R));
  ok("reopen", R);
  assert.ok(hasLine(R, "Status: planning"), "reopen kept the approval");
  ok("review", R, "ready");
  setStatus(R, "approved");
  ok("review", C, "ready");
  setStatus(C, "approved");
  expectNext("root execute-feature child wait-parent sib review-feature grand review-feature");
});

test("approve: an agent's approval, as auto-approved", () => {
  const holds = "approve needs a ready plan whose review still holds";
  fails(holds, "approve", S);
  ok("review", S, "ready");
  addAfterGoal(S, "Edited after review.");
  fails(holds, "approve", S);
  writePlan(S, "planning", "feat/sib", "pr1");
  const hash = utf8(lib().planHash(b(S)) ?? "");
  assert.match(hash, /^[0-9a-f]{40}$/);
  edit(S, (t) =>
    t.replace(/^Status: .*$/m, "Status: ready").replace(/^Spec: .*$/m, `Spec: ${hash}`),
  );
  fails("no ready verdict from dev-stack.js review", "approve", S);
  writePlan(S, "planning", "feat/sib", "pr1");
  ok("review", S, "ready");
  ok("stop", S, "PC-1 failed");
  fails("is stopped", "approve", S);
  ok("resume", S);
  const spec = fieldOf(S, "Spec");
  fails("in a stack autopilot has not claimed", "approve", S);
  assert.ok(hasLine(S, "Status: ready"), "a refused approve changed the plan");
  fails("autopilot takes the stack's root", "autopilot", S);
  assert.equal(ok("autopilot", R), `Autopilot recorded in ${DIR}/log`);
  assert.equal(ok("autopilot", R), `Autopilot already recorded in ${DIR}/log`);
  assert.equal(
    read(`${DIR}/log`)
      .split("\n")
      .filter((l) => l === "stack: autopilot").length,
    1,
  );
  assert.equal(ok("approve", S), `Status: auto-approved recorded in ${S}`);
  assert.ok(hasLine(S, "Status: auto-approved") && hasLine(S, `Spec: ${spec}`));
  fails(holds, "approve", S);
  assert.ok(skillGate("dev-review-feature", S).includes("already auto-approved"));
  expectNext("root execute-feature child wait-parent sib wait-parent grand review-feature");
  setStatus(R, "auto-approved");
  setStatus(C, "ready");
  ok("review", G, "ready");
  fails(`${C} must be approved or auto-approved first`, "approve", G);
  setStatus(C, "auto-approved");
  expectNext("root execute-feature child wait-parent sib wait-parent grand wait-user");
  assert.equal(skillGate("dev-review-feature", G), "");
  assert.deepEqual(rows(R)[0], {
    plan: R,
    status: "auto-approved",
    parent: "-",
    action: "execute-feature",
    reason: "-",
  });
  assert.equal(ok("check", R).split("\n")[0], `SKIP ${R} (auto-approved)`);
  assert.ok(skillGate("dev-review-code", R).includes("not yet implemented"));
  assert.ok(skillGate("dev-create-pr", R).includes("not yet executed"));
  addAfterGoal(R, "Stale edit.");
  assert.ok(
    rowOf(R).startsWith("blocked|"),
    "an auto-approved plan with a changed spec was not blocked",
  );
  edit(R, (t) => t.replace("Stale edit.\n", ""));
  fails("Usage", "approve", G, "extra");
  setStatus(G, "published");
  fails("is published; no phase resumes it", "approve", G);
  writePlan(G, "planning", "feat/grand", "pr2");
  ok("review", G, "ready");
  setStatus(G, "planning");
  fails(holds, "approve", G);
  assert.ok(
    rowOf(R, G).startsWith("revise|"),
    "a plan returned to planning with a ready Spec goes to revise",
  );
  assert.ok(ok("next", R, "--tree").includes("pr4 ○ planning  ✎ revise — "));
  ok("review", G, "needs-changes");
  fails(holds, "approve", G);
  assert.equal(
    gate(
      { hook_event_name: "UserPromptSubmit", prompt: `/dev-autopilot ${R} answers` },
      { cwd: REPO },
    ),
    "",
  );
  setStatus(R, "approved");
  setStatus(C, "approved");
  writePlan(S, "planning", "feat/sib", "pr1");
  writePlan(G, "planning", "feat/grand", "pr2");
});

test("approve --user: the user's approval, without a claim", () => {
  const U = `${REPO}/docs/plans/12_userapprove`;
  const U1 = `${U}/pr1.spec.md`;
  const U2 = `${U}/pr2.spec.md`;
  const U3 = `${U}/pr3.spec.md`;
  writePlan(U1, "planning", "feat/u1");
  fails("approve --user needs a ready or auto-approved plan", "approve", U1, "--user");
  const forged = utf8(lib().planHash(b(U1)) ?? "");
  edit(U1, (t) =>
    t.replace(/^Status: .*$/m, "Status: ready").replace(/^Spec: .*$/m, `Spec: ${forged}`),
  );
  fails("no ready verdict from dev-stack.js review", "approve", U1, "--user");
  writePlan(U1, "planning", "feat/u1");
  writePlan(U2, "planning", "feat/u2", "pr1");
  writePlan(U3, "planning", "feat/u3", "pr1");
  ok("review", U1, "ready");
  ok("review", U2, "ready");
  fails("in a stack autopilot has not claimed", "approve", U1);
  fails(`${U1} must be approved or auto-approved first`, "approve", U2, "--user");
  const hash1 = fieldOf(U1, "Spec");
  assert.equal(ok("approve", U1, "--user"), `Status: approved recorded in ${U1}`);
  assert.ok(hasLine(U1, "Status: approved") && hasLine(U1, `Spec: ${hash1}`));
  assert.ok(hasLine(`${U}/log`, `pr1: approve approved at ${hash1}`));
  fails("approve --user needs a ready or auto-approved plan", "approve", U1, "--user");
  assert.equal(ok("approve", U2, "--user"), `Status: approved recorded in ${U2}`);
  assert.ok(hasLine(U2, "Status: approved"));
  ok("review", U3, "ready");
  ok("autopilot", U1);
  assert.equal(ok("approve", U3), `Status: auto-approved recorded in ${U3}`);
  const hash3 = fieldOf(U3, "Spec");
  assert.equal(ok("approve", U3, "--user"), `Status: approved recorded in ${U3}`);
  assert.ok(hasLine(U3, "Status: approved") && hasLine(U3, `Spec: ${hash3}`));
  assert.ok(hasLine(`${U}/log`, `pr3: approve approved at ${hash3}`));
  assert.equal(lib().approvalKind(b(U3)), "approved");
  fails("carries the user's approval", "auto-reopen", U3);
  fails("Usage", "approve", U3, "--user", "extra");
  fails("Usage", "approve", U3, "--bogus");
});

test("next views", () => {
  const expected: JsonRow[] = [
    {
      plan: "pr1",
      path: R,
      status: "approved",
      parent: null,
      action: "execute-feature",
      reason: null,
    },
    {
      plan: "pr2",
      path: C,
      status: "approved",
      parent: "pr1",
      action: "wait-parent",
      reason: "pr1 must be reviewed first",
    },
    {
      plan: "pr3",
      path: S,
      status: "planning",
      parent: "pr1",
      action: "review-feature",
      reason: null,
    },
    {
      plan: "pr4",
      path: G,
      status: "planning",
      parent: "pr2",
      action: "review-feature",
      reason: null,
    },
  ];
  assert.equal(ok("next", R), ok("next", R, "--json"), "the default view is JSON");
  assert.ok(st(["next", R, "--json"]).out.endsWith("\n"));
  assert.deepEqual(jsonRows(R), expected);
  for (const flag of ["--tab", "--md"]) fails("Usage", "next", R, flag);
  fails("Usage", "next", R, "--json", "--tree");
  fails("Usage", "next", R, "--tree", "--json");
  assert.equal(
    ok("next", R, "--tree"),
    [
      "pr1 ◇ approved  ▸ execute-feature",
      "├─ pr2 ◇ approved  ⧗ wait-parent — pr1 must be reviewed first",
      "│  └─ pr4 ○ planning  ▸ review-feature",
      "└─ pr3 ○ planning  ▸ review-feature",
    ].join("\n"),
  );
});

test("next views cut only the plan prefix every plan shares", () => {
  const pre = "/r/docs/plans/";
  const mixed = [
    "/r/docs/plans/12_a/pr1.spec.md\tready\t-\treview-feature\t-",
    "/r/docs/plans/13_b/pr2.spec.md\tready\t-\treview-feature\t/r/docs/plans/13_b/pr2.spec.md waits",
  ];
  assert.ok(jsonView(mixed, pre).endsWith("\n"));
  assert.deepEqual(JSON.parse(jsonView(mixed, pre)), [
    {
      plan: "12_a/pr1",
      path: "/r/docs/plans/12_a/pr1.spec.md",
      status: "ready",
      parent: null,
      action: "review-feature",
      reason: null,
    },
    {
      plan: "13_b/pr2",
      path: "/r/docs/plans/13_b/pr2.spec.md",
      status: "ready",
      parent: null,
      action: "review-feature",
      reason: "13_b/pr2 waits",
    },
  ]);
  assert.ok(treeView(mixed, pre).includes("12_a/pr1"), treeView(mixed, pre));
  const named = [
    "/r/docs/plans/12_a/pr1.spec.md\tready\t-\treview-feature\t-",
    "/r/docs/plans/12_ab/pr2.spec.md\tready\t-\treview-feature\t-",
  ];
  assert.deepEqual(
    (JSON.parse(jsonView(named, pre)) as JsonRow[]).map((r) => r.plan),
    ["12_a/pr1", "12_ab/pr2"],
    "one dir name a prefix of another still cuts only what both share",
  );
  const shared = mixed.map((r) => r.replace("13_b", "12_a"));
  assert.ok(
    (JSON.parse(jsonView(shared, pre)) as JsonRow[])[0]?.plan === "pr1",
    jsonView(shared, pre),
  );
  const prose = [
    "/r/docs/plans/12_a/pr1.spec.md\tready\t-\tblocked\t/r/docs/plans/12_a/pr1.spec.md changed (rules/plan-stacks.md#merge-forward); once /r/docs/plans/12_a/pr1.spec.md is reviewed",
  ];
  assert.equal(
    (JSON.parse(jsonView(prose, pre)) as JsonRow[])[0]?.reason,
    "pr1 changed (rules/plan-stacks.md#merge-forward); once pr1 is reviewed",
  );
  const outside = mixed.map((r) => r.replace("/r/", "/other/"));
  assert.deepEqual(
    JSON.parse(jsonView(outside, pre)),
    outside.map((r) => {
      const [plan = "", status = "", parent = "", action = "", reason = ""] = r.split("\t");
      return {
        plan,
        path: plan,
        status,
        parent: parent === "-" ? null : parent,
        action,
        reason: reason === "-" ? null : reason,
      };
    }),
    "a plan outside pre keeps its path",
  );
});

test("runnable actions are the gate's", () => {
  setStatus(R, "implemented");
  assert.ok(
    rowOf(R).startsWith(
      "blocked|review-code: Found no 'test(red):' commit between main and feat/root ",
    ),
    rowOf(R),
  );
  assert.equal(rows(R)[0]?.action, "blocked");
  assert.ok(rows(R)[0]?.reason?.startsWith("review-code: Found no 'test(red):' commit"));
  const seed = head("HEAD");
  for (const p of [R, C, S]) setStatus(p, "reviewed", seed);
  expectNext("root done child done sib done grand review-feature");
  setStatus(R, "implemented");
  // A reviewed plan whose parent is no longer reviewed merges forward; its parent stays blocked.
  expectNext("root blocked child merge-forward sib merge-forward grand review-feature");
  assert.ok(
    rowOf(R, C).startsWith("merge-forward|pr1 is 'implemented'; merge it forward into this plan"),
    rowOf(R, C),
  );
  assert.equal(rows(R).find((r) => r.plan === C)?.action, "merge-forward");
  assert.ok(ok("next", R, "--tree").includes("├─ pr2 ■ reviewed  ⇄ merge-forward — "));
  setStatus(R, "bogus");
  assert.equal(rowOf(R, C), "blocked|pr1 has unknown status 'bogus'");
  setStatus(R, "implemented");
  git(REPO, "commit", "-q", "--allow-empty", "-m", "fix: root repair");
  setStatus(R, "reviewed", head("HEAD"));
  assert.ok(
    rowOf(R, C).startsWith("merge-forward|its reviewed SHA does not contain pr1's"),
    rowOf(R, C),
  );
  for (const p of [C, S, G]) setStatus(p, "reviewed", head("HEAD"));
  assert.ok(rowOf(R).startsWith("blocked|create-pr: "), rowOf(R));
  setStatus(G, "bogus");
  assert.equal(rowOf(R, G), "blocked|unknown status 'bogus'");
  setStatus(G, "published");
  assert.equal(rows(R).length, 3, "a published plan is listed");
  fails("is published", "review", G, "ready");
  for (const p of [R, C, S]) setStatus(p, "published");
  expectNext("root done child done sib done grand done");
  assert.deepEqual([...new Set(rows(R).map((r) => r.status))], ["published"]);
  assert.equal(
    ok("next", R, "--tree"),
    "pr1 ★ published  ✓ done\n├─ pr2 ★ published  ✓ done\n│  └─ pr4 ★ published  ✓ done\n└─ pr3 ★ published  ✓ done",
  );
  assert.equal(ok("stack", R).split("\n").length, 4);
  assert.deepEqual(rows(R)[0], {
    plan: R,
    status: "published",
    parent: "-",
    action: "done",
    reason: "-",
  });
  fails("is published", "stop", R, "why");
  fails("is published", "review", R, "ready");
  fails("is published", "resume", R);
  fails("is published", "check", R);
  const tree = st(["next", C, "--tree"], { env: { INCLUDE_PUBLISHED: "1" } });
  assert.ok(
    tree.code !== 0 && tree.all.includes("pass the stack's root") && !tree.all.includes("blocked"),
    tree.all,
  );
  for (const p of [R, C, S]) setStatus(p, "reviewed", head("HEAD"));
  writePlan(G, "planning", "feat/grand", "pr2");
});

test("run stops", () => {
  writePlan(S, "planning", "feat/sib", "pr1");
  // A review-code pass resets the count and its limit.
  replaceLine(S, /^Type: .*$/m, "Type: config");
  const reason = () => rowOf(R, S);
  const stopped = () => reason().startsWith("stopped");
  fails("one nonempty line", "stop", S, "a\tb");
  ok("stop", S, "review round limit; Failed fixes: 2/3 — x");
  assert.equal(reason(), "stopped|review round limit; Failed fixes: 2/3 — x");
  fails("is stopped: review round limit", "review", S, "ready");
  assert.ok(stopped(), "a refused verdict cleared the stop");
  addAfterGoal(S, "Revised scope.");
  assert.ok(reason().startsWith("review-feature"), `a spec edit clears a stop: ${reason()}`);
  ok("stop", S, "needs a decision");
  // Only Status, spec, and the Branch's tip end a stop; the Tip line is none of them.
  replaceLine(S, /^Tip: .*$/m, "Tip: 0123456");
  assert.ok(stopped(), "a Tip-only edit ended the stop");
  replaceLine(S, /^Tip: .*$/m, "Tip: -");
  setStatus(S, "approved");
  assert.ok(!stopped(), "a status change kept the stop");
  setStatus(S, "planning");
  // A Status change between unapproved values ends a stop too (rules/plan-stops.md).
  ok("stop", S, "needs a decision");
  setStatus(S, "needs-changes");
  assert.ok(!stopped(), "a change from planning to needs-changes kept the stop");
  setStatus(S, "planning");
  ok("stop", S, "needs a decision");
  ok("resume", S);
  assert.ok(!stopped(), "resume kept the stop");
  ok("review", S, "ready");
  ok("stop", S, "x");
  ok("resume", S);
  assert.ok(reason().startsWith("wait-user"), `a stop voided the review: ${reason()}`);

  git(WT, "switch", "-q", "-c", "feat/sib");
  ok("stop", S, "three failed fixes");
  assert.ok(stopped());
  git(WT, "switch", "-q", "feat/root");
  git(WT, "commit", "-q", "--allow-empty", "-m", "fix: the parent");
  assert.ok(stopped(), "switching the worktree or committing to another branch cleared the stop");
  git(WT, "switch", "-q", "feat/sib");
  git(WT, "commit", "-q", "--allow-empty", "-m", "fix: by hand");
  assert.ok(!stopped(), "a new commit on the plan's branch kept the stop");

  // A stop reason's own count is an ordinary stop: only the logged fix-failed count holds.
  ok("stop", S, "Failed fixes: 3/3 — TC-1 fails");
  git(WT, "commit", "-q", "--allow-empty", "-m", "fix: another try");
  assert.ok(!stopped(), "a stop reason's count held without fix-failed");
  fails("failed fixes count on a plan approved or later", "fix-failed", S, "TC-1 fails");
  assert.ok(!/^pr3: fix-failed/m.test(read(`${DIR}/log`)), "a refused fix-failed wrote a record");
  setStatus(S, "implemented");
  fails("one nonempty line", "fix-failed", S, "a\tb");
  fails("Usage", "fix-failed", S);
  assert.equal(
    ok("fix-failed", S, "TC-1 fails"),
    `Failed fixes: 1/3 — TC-1 fails, recorded in ${DIR}/log`,
  );
  ok("fix-failed", S, "TC-1 fails");
  assert.ok(!stopped(), "two failed fixes held");
  assert.match(
    ok("fix-failed", S, "TC-1 still fails"),
    /Stopped: Failed fixes: 3\/3; only the user/,
  );
  git(WT, "commit", "-q", "--allow-empty", "-m", "fix: one more");
  assert.equal(reason(), "stopped|Failed fixes: 3/3 — TC-1 still fails");
  fails("is stopped: Failed fixes: 3/3", "fix-failed", S, "x");
  fails("is stopped: Failed fixes: 3/3", "code-review", S, "pass", tipOf(S));
  ok("resume", S);
  assert.ok(!stopped(), "resume kept three failed fixes");
  assert.match(ok("fix-failed", S, "b"), /^Failed fixes: 4\/6 — b/);
  ok("fix-failed", S, "b");
  assert.ok(!stopped(), "a count below its raised limit held");
  ok("fix-failed", S, "at the raised limit");
  assert.equal(reason(), "stopped|Failed fixes: 6/6 — at the raised limit");
  ok("resume", S);
  // A resume below the limit grants nothing.
  ok("resume", S);
  assert.match(ok("fix-failed", S, "c"), /^Failed fixes: 7\/9 — c/);
  // The pass needs the config check's red record at a tip that holds the parent's.
  git(WT, "merge", "-q", "--no-edit", "feat/root");
  fs.appendFileSync(`${DIR}/log`, `pr3: red pass ${git(WT, "rev-parse", "HEAD")} TC-1 -- check\n`);
  ok("code-review", S, "pass", tipOf(S));
  assert.match(ok("fix-failed", S, "after a pass"), /^Failed fixes: 1\/3 — after a pass/);
  setStatus(S, "planning");
  assert.ok(rows(R).length >= 4);
});

test("records and failures", () => {
  writePlan(S, "planning", "feat/sib", "pr1");
  ok("review", S, "ready");
  replaceLine(S, /^Spec: .*$/m, "Spec: nothex");
  assert.ok(rowOf(R, S).startsWith("review-feature|"), "a malformed Spec counts as a verdict");
  writePlan(S, "planning", "feat/sib", "pr1");
  edit(S, (t) => t.replace("Spec: -\n", "").replace("Tip: -\n", ""));
  ok("review", S, "ready");
  assert.match(
    read(S).split("\n").slice(1, 4).join(" "),
    /^Status: ready Spec: [0-9a-f]{40} Type: feature$/,
  );
  assert.ok(rowOf(R, S).startsWith("wait-user|"), "an added Spec is not current");
  const X = `${DIR}/pr7.spec.md`;
  writePlan(X, "planning", "feat/x", "pr6");
  fails("Cannot hash", "stop", X, "x");
  assert.ok(!/^pr7: stop/m.test(read(`${DIR}/log`)), "a failed stop wrote a record");
  fails("Cannot hash", "review", X, "ready");
  assert.ok(hasLine(X, "Status: planning"), "review changed Status after a hash failure");
  fails("Unreadable", "next", R);
});

const E = `${REPO}/docs/plans/12_extra`;

test("views of a second stack: multi-line reasons and number order", () => {
  writePlan(`${E}/pr1.spec.md`, "planning", "feat/e1");
  writePlan(`${E}/pr2.spec.md`, "planning", "feat/e2", "pr1");
  writePlan(`${E}/pr10.spec.md`, "planning", "feat/e10", "pr1");
  fs.appendFileSync(`${E}/pr1.spec.md`, "ST-2 — orphan\n");
  const tree = ok("next", `${E}/pr1.spec.md`, "--tree").split("\n");
  assert.equal(tree.length, 3);
  assert.match(tree[0] ?? "", /is not closed.*ST-2 has no satisfies clause/);
  assert.deepEqual(
    tree.slice(1).map((l) => l.split(" ").slice(0, 2).join(" ")),
    ["├─ pr2", "└─ pr10"],
  );
  const json = JSON.parse(ok("next", `${E}/pr1.spec.md`)) as JsonRow[];
  assert.equal(json.length, 3);
  assert.equal(ok("next", `${E}/pr1.spec.md`), ok("next", `${E}/pr1.spec.md`, "--json"));
  for (const flag of ["--tab", "--md"]) fails("Usage", "next", `${E}/pr1.spec.md`, flag);
  fails("Usage", "next", `${E}/pr1.spec.md`, "--json", "--tree");
});

test("the review hash ignores only the Status, Spec, and Tip values", () => {
  const H = `${E}/pr1.spec.md`;
  writePlan(H, "planning", "feat/e1");
  ok("review", H, "ready");
  setStatus(H, "reviewed", "0".repeat(40));
  assert.equal(lib().reviewState(b(H)), "ready");
  fs.appendFileSync(H, "Note: added later\n");
  assert.equal(lib().reviewState(b(H)), "stale");
});

test("the stack log: review rounds, approvals, and code-review rounds", () => {
  const L = `${REPO}/docs/plans/12_log`;
  const L1 = `${L}/pr1.spec.md`;
  writePlan(L1, "planning", "feat/l1");
  assert.ok(ok("review", L1, "needs-changes").endsWith(", review-feature round 1/3"));
  assert.ok(
    rowOf(L1).startsWith("revise|review-feature needs-changes (1/3); revise it"),
    rowOf(L1),
  );
  addAfterGoal(L1, "Revision one.");
  assert.equal(rowOf(L1), "review-feature|round 2/3");
  ok("review", L1, "needs-changes");
  addAfterGoal(L1, "Revision two.");
  assert.match(
    ok("review", L1, "needs-changes"),
    /round 3\/3[\s\S]*Stopped: review-feature round limit \(3\/3\)/,
  );
  const log = read(`${L}/log`);
  assert.match(log, /^pr1: review needs-changes \(3\/3\) at [0-9a-f]{40}$/m);
  assert.match(log, /^pr1: stop review-feature round limit \(3\/3\) at [0-9a-f]{40}$/m);
  addAfterGoal(L1, "Revision three.");
  assert.equal(rowOf(L1), "stopped|review-feature round limit (3/3)");
  fails("is stopped: review-feature round limit (3/3)", "review", L1, "ready");
  ok("resume", L1);
  assert.equal(rowOf(L1), "review-feature|round 4/6");
  assert.ok(ok("review", L1, "ready").endsWith("round 4/6"));
  const spec = fieldOf(L1, "Spec");
  ok("autopilot", L1);
  ok("approve", L1);
  assert.ok(hasLine(`${L}/log`, `pr1: approve auto-approved at ${spec}`), read(`${L}/log`));
  fails("review-code verdicts record on an implemented plan", "code-review", L1, "pass", tipOf(L1));
  setStatus(L1, "implemented");
  // The Branch and its proof commit; the red record names the commit that holds the test.
  git(REPO, "switch", "-q", "-c", "feat/l1", "main");
  git(REPO, "commit", "-q", "--allow-empty", "-m", "test(red): l1");
  const proof = git(REPO, "rev-parse", "HEAD");
  git(REPO, "commit", "-q", "--allow-empty", "-m", "feat: l1");
  git(REPO, "switch", "-q", "main");
  fs.appendFileSync(`${L}/log`, `pr1: red pass ${proof} TC-1 -- node --test\n`);
  fails("Usage", "code-review", L1, "maybe");
  ok("code-review", L1, "needs-changes");
  ok("code-review", L1, "needs-changes");
  assert.match(
    ok("code-review", L1, "needs-changes"),
    /round 3\/3[\s\S]*Stopped: review-code round limit \(3\/3\)/,
  );
  assert.equal(rowOf(L1), "stopped|review-code round limit (3/3)");
  ok("resume", L1);
  assert.ok(ok("code-review", L1, "pass", tipOf(L1)).includes("round 4/6"));
  setStatus(L1, "implemented");
  assert.ok(
    ok("code-review", L1, "needs-changes").includes("round 1/3"),
    "a pass did not end the review-code phase",
  );
});

test("next tells a repair still to make from a tip to re-review", () => {
  const P = `${REPO}/docs/plans/12_repair/pr1.spec.md`;
  writePlan(P, "planning", "feat/repair");
  ok("review", P, "ready");
  setStatus(P, "implemented");
  const wt = `${WTROOT}/repo-12_repair-pr1`;
  git(REPO, "worktree", "add", "-q", "-b", "feat/repair", wt, "main");
  git(wt, "commit", "-q", "--allow-empty", "-m", "test(red): repair");
  git(wt, "commit", "-q", "--allow-empty", "-m", "feat: repair");
  assert.equal(rowOf(P), "review-code|-", "a first review has nothing to repair");
  const read1 = tipOf(P);
  ok("code-review", P, "needs-changes");
  const pending = `review-code|needs-changes (1/3) at ${read1.slice(0, 12)}; repair, then re-review`;
  assert.equal(rowOf(P), pending);
  ok("fix-failed", P, "boom");
  assert.equal(rowOf(P), `${pending}; Failed fixes: 1/3 — boom`);
  assert.ok(
    ok("next", P, "--tree").startsWith("pr1 □ implemented  ▸ review-code — needs-changes (1/3)"),
  );
  const repair = jsonRows(P)[0];
  assert.equal(repair?.action, "review-code");
  assert.ok(repair?.reason?.startsWith("needs-changes (1/3)"), repair?.reason ?? "");
  git(wt, "commit", "-q", "--allow-empty", "-m", "fix: repair");
  assert.equal(
    rowOf(P),
    `review-code|round 2/3; Branch changed since needs-changes at ${read1.slice(0, 12)}; Failed fixes: 1/3 — boom`,
  );
  // A resume past the round limit keeps the repair open under the raised limit.
  ok("code-review", P, "needs-changes");
  ok("code-review", P, "needs-changes");
  assert.equal(rowOf(P), "stopped|review-code round limit (3/3)");
  ok("resume", P);
  assert.ok(rowOf(P).startsWith("review-code|needs-changes (3/6) at "), rowOf(P));
  // A reopen ends the review phase and restarts both counts.
  ok("reopen", P);
  ok("review", P, "ready");
  setStatus(P, "approved");
  assert.equal(rowOf(P), "execute-feature|-");
  ok("fix-failed", P, "red");
  assert.equal(rowOf(P), "execute-feature|Failed fixes: 1/3 — red");
  git(REPO, "worktree", "remove", "--force", wt);
});

test("code-review pass needs a red record for every TC in range", () => {
  const D = `${REPO}/docs/plans/12_redreview`;
  const P = `${D}/pr1.spec.md`;
  writePlan(P, "implemented", "feat/redreview");
  edit(P, (t) =>
    t.replace(
      "## Implementation Steps",
      "TC-2 — other\n  Proves: AC-1\n  Fixture: f\n  Action: a\n  Expected: e\n\n## Implementation Steps",
    ),
  );
  // The Branch with its commit, and a commit outside it, both without touching the worktree.
  const tree = git(REPO, "rev-parse", "main^{tree}");
  const tip = git(REPO, "commit-tree", tree, "-p", "main", "-m", "feat: redreview");
  git(REPO, "branch", "feat/redreview", tip);
  const outside = git(REPO, "commit-tree", tree, "-p", "main", "-m", "other: outside");
  const log = `${D}/log`;
  const red = (sha: string, tcs: string) =>
    fs.appendFileSync(log, `pr1: red pass ${sha} ${tcs} -- node --test\n`);

  fails("no red pass record for TC-1, TC-2", "code-review", P, "pass", tipOf(P));
  red(outside, "TC-1,TC-2");
  fails("no red pass record for TC-1, TC-2", "code-review", P, "pass", tipOf(P));
  red(tip, "TC-1");
  fails("no red pass record for TC-2", "code-review", P, "pass", tipOf(P));
  assert.ok(!/^pr1: code-review /m.test(read(log)), "a refused pass logged a verdict");
  red(tip, "TC-2");
  // A stack directory that takes appends to its log but no new file, as the header's rename needs.
  const unlogged = read(log);
  fs.chmodSync(D, 0o555);
  try {
    fails("", "code-review", P, "pass", tipOf(P));
    assert.equal(read(log), unlogged, "a pass whose header write failed stayed in the log");
    assert.equal(fieldOf(P, "Status"), "implemented");
  } finally {
    fs.chmodSync(D, 0o755);
  }
  ok("code-review", P, "pass", tipOf(P));
  assert.match(read(log), new RegExp(`^pr1: code-review pass \\(1/3\\) at ${tip}$`, "m"));
  assert.equal(fieldOf(P, "Status"), "reviewed");
  assert.equal(fieldOf(P, "Tip"), tip);
  setStatus(P, "implemented");
  // A pass covers only the commit the review read, never one that landed after it.
  const later = git(REPO, "commit-tree", tree, "-p", tip, "-m", "fix: after the review");
  git(REPO, "branch", "-f", "feat/redreview", later);
  const logged = read(log);
  fails(`The review read ${tip}, but the tip`, "code-review", P, "pass", tip);
  fails("Usage", "code-review", P, "pass");
  fails("Usage", "code-review", `${REPO}/docs/plans/99_missing/pr1.spec.md`);
  fails("Usage", "code-review", P, "pass", "feat/redreview");
  fails("Usage", "code-review", P, "needs-changes", later);
  assert.equal(read(log), logged, "a refused pass logged a verdict");
  ok("code-review", P, "pass", later.slice(0, 7));
  assert.equal(fieldOf(P, "Tip"), later, "a short reviewed SHA was written to Tip");
  setStatus(P, "implemented");
  git(REPO, "branch", "-f", "feat/redreview", tip);
  // A Branch rebuilt after the review needs a re-review first, not a red rerun.
  git(REPO, "branch", "-f", "feat/redreview", outside);
  fails(`The review read ${tip}, but the tip`, "code-review", P, "pass", tip);
  git(REPO, "branch", "-f", "feat/redreview", tip);
  // A record before the last reopen does not count.
  fs.appendFileSync(log, "pr1: reopened\n");
  fails("no red pass record for TC-1, TC-2", "code-review", P, "pass", tipOf(P));
  // A Type: config plan's TC checks need their red record too, at the tip they passed at.
  writePlan(P, "implemented", "feat/redreview");
  replaceLine(P, /^Type: .*$/m, "Type: config");
  fails(
    "rerun each TC's check with dev-check.js red <review base>",
    "code-review",
    P,
    "pass",
    tipOf(P),
  );
  red(tip, "TC-1");
  ok("code-review", P, "pass", tipOf(P));
});

test("code-review pass reads TC declarations the way the ID parser does", () => {
  const H = `${REPO}/docs/plans/12_redheading/pr1.spec.md`;
  writePlan(H, "implemented", "feat/redheading");
  edit(H, (t) => t.replace("TC-1 — scenario", "### TC-1 — scenario"));
  fails("no red pass record for TC-1", "code-review", H, "pass", tipOf(H));
});

test("code-review pass reads a config plan's Type whatever its case", () => {
  const C = `${REPO}/docs/plans/12_redcase/pr1.spec.md`;
  writePlan(C, "implemented", "feat/redcase");
  replaceLine(C, /^Type: .*$/m, "Type: Config");
  fails(
    "rerun each TC's check with dev-check.js red <review base>",
    "code-review",
    C,
    "pass",
    tipOf(C),
  );
});

test("a red record in the review range survives a merge forward", () => {
  const D = `${REPO}/docs/plans/12_redmerge`;
  const P = `${D}/pr1.spec.md`;
  writePlan(P, "implemented", "feat/redmerge");
  replaceLine(P, /^Base: .*$/m, "Base: base-advance");
  const tree = git(REPO, "rev-parse", "main^{tree}");
  const proof = git(REPO, "commit-tree", tree, "-p", "main", "-m", "test(red): merge");
  const impl = git(REPO, "commit-tree", tree, "-p", proof, "-m", "feat: merge");
  const base = git(REPO, "commit-tree", tree, "-p", "main", "-m", "feat: base advance");
  git(REPO, "branch", "base-advance", base);
  const tip = git(REPO, "commit-tree", tree, "-p", impl, "-p", base, "-m", "merge base-advance");
  git(REPO, "branch", "feat/redmerge", tip);
  const log = `${D}/log`;
  const outside = git(REPO, "commit-tree", tree, "-p", "main", "-m", "other: outside");
  fs.appendFileSync(log, `pr1: red pass ${outside} TC-1 -- node --test\n`);
  fails("no red pass record for TC-1", "code-review", P, "pass", tipOf(P));
  fs.appendFileSync(log, `pr1: red pass ${proof} TC-1 -- node --test\n`);
  ok("code-review", P, "pass", tipOf(P));
});

test("code-review pass reads the Test Cases heading as the ID gate does", () => {
  const P = `${REPO}/docs/plans/12_redspace/pr1.spec.md`;
  writePlan(P, "implemented", "feat/redspace");
  edit(P, (t) => t.replace("## Test Cases", "##  Test Cases"));
  fails("no red pass record for TC-1", "code-review", P, "pass", tipOf(P));
});

test("code-review pass refuses a plan that declares no TC", () => {
  const P = `${REPO}/docs/plans/12_rednone/pr1.spec.md`;
  writePlan(P, "implemented", "feat/rednone");
  edit(P, (t) => t.replace("## Test Cases", "## Notes"));
  fails("declares no TC", "code-review", P, "pass", tipOf(P));
});

test("reopen", () => {
  const Q = `${REPO}/docs/plans/12_reopen`;
  const [Q1, Q2, Q3] = [1, 2, 3].map((n) => `${Q}/pr${n}.spec.md`) as [string, string, string];
  writePlan(Q1, "planning", "feat/q1");
  writePlan(Q2, "planning", "feat/q2", "pr1");
  writePlan(Q3, "planning", "feat/q3", "pr1");
  ok("review", Q1, "ready");
  ok("autopilot", Q1);
  ok("approve", Q1);
  ok("review", Q2, "ready");
  setStatus(Q2, "approved");
  fails("reopen takes a plan approved or later", "reopen", Q3);
  for (let i = 0; i < 3; i++) ok("fix-failed", Q1, "tests");
  assert.ok(rowOf(Q1).startsWith("stopped|Failed fixes: 3/3"), rowOf(Q1));
  for (const q of [Q1, Q2]) replaceLine(q, /^Tip: .*$/m, "Tip: 1234567");
  assert.equal(ok("reopen", Q1), `Reopened to planning: ${Q1} ${Q2}`);
  assert.deepEqual(lib().fixBudget(b(Q1)), { count: 0, limit: 3, failure: b("tests") });
  for (const q of [Q1, Q2, Q3]) assert.ok(hasLine(q, "Status: planning"), q);
  for (const q of [Q1, Q2]) assert.ok(hasLine(q, "Tip: -"), q);
  assert.ok(rowOf(Q1).startsWith("revise"), rowOf(Q1));
  addAfterGoal(Q1, "Reopened change.");
  assert.ok(rowOf(Q1).startsWith("review-feature"), rowOf(Q1));
  assert.ok(ok("review", Q1, "needs-changes").endsWith("review-feature round 1/3"));
});

test("auto-reopen", () => {
  const A = `${REPO}/docs/plans/12_auto`;
  const [A1, A2, A3] = [1, 2, 3].map((n) => `${A}/pr${n}.spec.md`) as [string, string, string];
  writePlan(A1, "planning", "feat/a1");
  writePlan(A2, "planning", "feat/a2", "pr1");
  writePlan(A3, "planning", "feat/a3", "pr2");
  ok("review", A1, "ready");
  ok("autopilot", A1);
  ok("approve", A1);
  ok("review", A2, "ready");
  setStatus(A2, "approved");
  ok("next", A1);
  fails("auto-reopen takes a plan approved or later", "auto-reopen", A3);
  fails("carries the user's approval", "auto-reopen", A2);
  fails(`${A2} carries the user's approval`, "auto-reopen", A1);
  assert.ok(hasLine(A1, "Status: auto-approved"), "a refused auto-reopen changed the plan");
  writePlan(A2, "planning", "feat/a2", "pr1");
  ok("review", A2, "ready");
  ok("approve", A2);
  for (let i = 0; i < 3; i++) ok("fix-failed", A2, "tests");
  fails("Only the user clears it", "auto-reopen", A1);
  ok("resume", A2);
  setStatus(A1, "implemented");
  ok("stop", A1, "PC-1 failed");
  assert.equal(ok("auto-reopen", A1), `Auto-reopened to planning: ${A1} ${A2}`);
  for (const a of [A1, A2, A3]) assert.ok(hasLine(a, "Status: planning"), a);
  addAfterGoal(A1, "Revised change.");
  assert.ok(rowOf(A1).startsWith("review-feature"), rowOf(A1));
  assert.ok(ok("review", A1, "ready").endsWith("review-feature round 1/3"));
  ok("approve", A1);
  fails("was auto-reopened once", "auto-reopen", A1);
  ok("reopen", A1);
  assert.ok(hasLine(A1, "Status: planning"));
  fails("was auto-reopened", "drop", A1);

  const U1 = `${REPO}/docs/plans/12_auto-user/pr1.spec.md`;
  writePlan(U1, "planning", "feat/u1");
  ok("review", U1, "ready");
  ok("autopilot", U1);
  ok("approve", U1);
  setStatus(U1, "approved");
  ok("next", U1);
  fails("carries the user's approval", "auto-reopen", U1);
  setStatus(U1, "implemented");
  fails("carries the user's approval", "auto-reopen", U1);
});

test("renumber and drop", () => {
  const K = `${REPO}/docs/plans/12_shape`;
  const k = (n: number) => `${K}/pr${n}.spec.md`;
  writePlan(k(1), "planning", "feat/k1");
  writePlan(k(2), "planning", "feat/k2", "pr1");
  writePlan(k(3), "planning", "feat/k3", "pr2");
  ok("review", k(1), "ready");
  ok("autopilot", k(1));
  ok("approve", k(1));
  ok("review", k(2), "needs-changes");
  fs.chmodSync(`${K}/log`, 0o640);
  ok("renumber", k(1), "3=4", "2=3");
  assert.equal(fs.statSync(`${K}/log`).mode & 0o777, 0o640, "the log keeps its mode");
  assert.ok(
    fs.existsSync(k(3)) && fs.existsSync(k(4)) && !fs.existsSync(k(2)),
    String(fs.readdirSync(K)),
  );
  assert.ok(hasLine(k(3), "Stacks On: pr1") && hasLine(k(4), "Stacks On: pr3"));
  let log = read(`${K}/log`);
  assert.ok(/^pr3: review needs-changes \(1\/3\)/m.test(log) && !/^pr2:/m.test(log), log);
  fails("only an unapproved plan", "renumber", k(1), "1=2");
  fails("pr4 exists and is not renumbered", "renumber", k(1), "3=4");
  fails("a parent's number is below its children's", "renumber", k(1), "3=9");
  fails("Usage", "renumber", k(1), "3:5");
  git(REPO, "branch", "feat/k3");
  fails("Branch feat/k3 exists", "renumber", k(1), "4=5");
  git(REPO, "branch", "-D", "-q", "feat/k3");
  ok("stop", k(3), "PC-1 failed");
  fails("is stopped: PC-1 failed", "drop", k(3));
  fails("is stopped", "renumber", k(1), "3=5", "4=6");
  ok("resume", k(3));
  ok("drop", k(3));
  assert.ok(!fs.existsSync(k(3)) && hasLine(k(4), "Stacks On: pr1"));
  log = read(`${K}/log`);
  assert.ok(/^dropped pr3: review/m.test(log) && !/^pr3:/m.test(log), log);
  assert.ok(hasLine(`${K}/log`, "stack: autopilot"), "renumber or drop lost autopilot's claim");
  fails("only an unapproved plan", "drop", k(1));

  const D = `${REPO}/docs/plans/12_droproot`;
  writePlan(`${D}/pr1.spec.md`, "planning", "feat/d1");
  writePlan(`${D}/pr2.spec.md`, "planning", "feat/d2", "pr1");
  writePlan(`${D}/pr3.spec.md`, "planning", "feat/d3", "pr1");
  fs.chmodSync(`${D}/pr2.spec.md`, 0o640);
  ok("autopilot", `${D}/pr1.spec.md`);
  const out = ok("drop", `${D}/pr1.spec.md`);
  assert.equal(fs.statSync(`${D}/pr2.spec.md`).mode & 0o777, 0o640, "the new root keeps its mode");
  assert.ok(out.endsWith(`; ${D}/pr2.spec.md is the root`), out);
  assert.ok(
    !/^Stacks On:/m.test(read(`${D}/pr2.spec.md`)) && hasLine(`${D}/pr3.spec.md`, "Stacks On: pr2"),
  );
  assert.equal(ok("stack", `${D}/pr2.spec.md`).split("\n").length, 2);
  ok("review", `${D}/pr2.spec.md`, "ready");
  ok("approve", `${D}/pr2.spec.md`);
});

test("renumber puts every plan back when it fails midway; stack reports a leftover", () => {
  const K = `${REPO}/docs/plans/12_rollback`;
  const k = (n: number) => `${K}/pr${n}.spec.md`;
  writePlan(k(1), "planning", "feat/r1");
  writePlan(k(2), "planning", "feat/r2", "pr1");
  writePlan(k(3), "planning", "feat/r3", "pr2");
  const before = [1, 2, 3].map((n) => read(k(n)));
  // A directory at pr4's temporary name makes the second rename fail after the first moved pr2.
  fs.mkdirSync(`${K}/pr4.spec.md`);
  fs.writeFileSync(`${K}/pr4.spec.md/x`, "");
  const out = fails("back as it was", "renumber", k(1), "2=4", "3=5");
  assert.ok(!out.includes("could not be put back"), out);
  fs.rmSync(`${K}/pr4.spec.md`, { recursive: true });
  assert.deepEqual(
    [1, 2, 3].map((n) => read(k(n))),
    before,
    "every plan holds its old name and bytes",
  );
  assert.ok(!fs.readdirSync(K).some((n) => n.startsWith(".renumber-")), String(fs.readdirSync(K)));
  // A process that died mid-renumber leaves a temporary name, which stack reports.
  fs.renameSync(k(3), `${K}/.renumber-pr3.spec.md`);
  const r = st(["stack", k(1)]);
  assert.match(r.err, /\.renumber-pr3\.spec\.md is left from an interrupted renumber/);
});

test("drop puts every child back when a write fails midway", () => {
  const K = `${REPO}/docs/plans/12_droproll`;
  const k = (n: number) => `${K}/pr${n}.spec.md`;
  writePlan(k(1), "planning", "feat/x1");
  writePlan(k(2), "planning", "feat/x2", "pr1");
  writePlan(k(3), "planning", "feat/x3", "pr1");
  const before = [1, 2, 3].map((n) => read(k(n)));
  // The first child's write lands; the second child's rename throws.
  const real = fsDefault.renameSync;
  let renames = 0;
  fsDefault.renameSync = ((from: fs.PathLike, to: fs.PathLike) => {
    if (++renames === 2) throw new Error("disk full");
    real(from, to);
  }) as typeof fs.renameSync;
  syncBuiltinESMExports();
  try {
    fails("back as they were", "drop", k(1));
  } finally {
    fsDefault.renameSync = real;
    syncBuiltinESMExports();
  }
  assert.deepEqual(
    [1, 2, 3].map((n) => read(k(n))),
    before,
    "the plan and its children hold their old bytes",
  );
});

test("a body line that says a plan stacks on another is prose, not a Stacks On line", () => {
  const K = `${REPO}/docs/plans/12_prose`;
  writePlan(`${K}/pr1.spec.md`, "planning", "feat/p1");
  writePlan(`${K}/pr2.spec.md`, "planning", "feat/p2", "pr1");
  addAfterGoal(`${K}/pr2.spec.md`, "Stacks on top of the parser rewrite.");
  assert.equal(lib().parent(b(`${K}/pr2.spec.md`)), b(`${K}/pr1.spec.md`));
  addAfterGoal(`${K}/pr2.spec.md`, "Stacks On: pr1");
  assert.equal(
    lib().parent(b(`${K}/pr2.spec.md`)),
    undefined,
    "a labelled line in the body is malformed",
  );
});

test("a CRLF plan's header keeps its line breaks when a field is set", () => {
  const F = `${REPO}/docs/plans/12_crlf/pr1.spec.md`;
  write(F, "# CRLF\r\nStatus: planning\r\nSpec: -\r\nTip: -\r\n\r\n## Goal\r\nX.\r\n");
  assert.ok(lib().setHeader(b(F), [["Status", "ready"]]));
  assert.equal(read(F), "# CRLF\r\nStatus: ready\r\nSpec: -\r\nTip: -\r\n\r\n## Goal\r\nX.\r\n");
});

test("header fields", () => {
  const F = `${E}/pr3.spec.md`;
  write(
    F,
    "# Fields\nStatus: planning\nTipping: x\nSpec: old\nSpec: dup\n```\nTip: fenced\n```\n\n## Goal\nTip: body\n",
  );
  assert.equal(lib().field(b(F), "Tip") ?? "", "");
  assert.equal(lib().field(b(F), "Spec"), "old");
  assert.ok(
    lib().setHeader(b(F), [
      ["Status", "ready"],
      ["Spec", "new"],
      ["Tip", "t1"],
    ]),
  );
  assert.equal(
    read(F),
    "# Fields\nStatus: ready\nTip: t1\nTipping: x\nSpec: new\nSpec: dup\n```\nTip: fenced\n```\n\n## Goal\nTip: body\n",
  );
  write(F, "# Fields\nStatus: planning\nType: fix\n");
  assert.ok(lib().setHeader(b(F), [["Spec", "abc"]]));
  assert.equal(read(F), "# Fields\nStatus: planning\nSpec: abc\nType: fix\n");
  write(F, "# Fields\nType: fix\n");
  assert.ok(!lib().setHeader(b(F), [["Status", "x"]]), "setHeader wrote a plan without Status");
  assert.equal(read(F), "# Fields\nType: fix\n");
  assert.deepEqual(
    fs.readdirSync(E).filter((n) => !n.endsWith(".spec.md") && n !== "log"),
    [],
    "a failed setHeader left a temporary file",
  );
  fs.rmSync(F);
});

test("a plan path resolves written absolute or as a @ file mention", () => {
  const root = tmp("dev-stack-path-test");
  const r = repo(`${root}/repo`);
  const dir = `${r}/docs/plans/12_path`;
  const plan = `${dir}/pr1.spec.md`;
  writePlan(plan, "planning", "feat/path");
  const ds = (argv: string[], cwd = r) => run(devStack, argv, { cwd, env: ENV });
  const pathOf = (argv: string[], cwd = r) => {
    const res = ds(argv, cwd);
    assert.equal(res.code, 0, `${argv.join(" ")}: ${res.all}`);
    return res.out.trimEnd();
  };
  assert.equal(pathOf(["stack", plan]), plan, "an absolute path");
  assert.equal(pathOf(["stack", `@${plan}`]), plan, "a @ path that is absolute");
  assert.equal(
    pathOf(["stack", "@docs/plans/12_path/pr1.spec.md"]),
    plan,
    "a @ path relative to the caller's directory",
  );
  assert.equal(
    pathOf(["stack", "@pr1.spec.md"], dir),
    plan,
    "a @ path relative to the caller's directory inside the plans",
  );
  const tilde = run(devStack, ["stack", `~/${path.relative(root, plan)}`], {
    cwd: r,
    env: { ...ENV, HOME: root },
  });
  assert.equal(tilde.code, 0, tilde.all);
  assert.equal(tilde.out.trimEnd(), plan, "a path under ~");
  assert.notEqual(
    ds(["stack", "docs/plans/12_path/pr1.spec.md"]).code,
    0,
    "a relative path without @ does not resolve",
  );
});

test("doc-review and doc-check: runbooks and architecture documents", () => {
  const RB = `${REPO}/docs/runbook/12_db-move/runbook.md`;
  const runbook = (status: string, spec: string) =>
    `# Move the database\nStatus: ${status}\nSpec: ${spec}\nIssue: #12\n\n## Success Criteria\nSC-1 — reads succeed — Check: true\n`;
  write(RB, runbook("draft", "-"));
  assert.equal(ok("doc-check", RB), `${RB} draft unreviewed`);
  fails("Usage", "doc-review", RB);
  fails("Usage", "doc-review", RB, "maybe");
  assert.match(ok("doc-review", RB, "ready"), /^Status: ready and Spec: [0-9a-f]{40} recorded in /);
  const spec = fieldOf(RB, "Spec") ?? "";
  assert.ok(hasLine(RB, "Status: ready") && hasLine(RB, "Issue: #12"));
  assert.equal(ok("doc-check", RB), `${RB} ready spec-holds`);
  // The hash leaves out the Status and Spec lines, nothing else; the log is no part of it.
  write(RB, runbook("approved", spec));
  write(`${REPO}/docs/runbook/12_db-move/log`, "EX-1 — PH-1 ran\n");
  assert.equal(ok("doc-check", RB), `${RB} approved spec-holds`);
  write(RB, runbook("executed", spec));
  assert.equal(ok("doc-check", RB), `${RB} executed spec-holds`);
  fails("frozen; only the user returns it to draft", "doc-review", RB, "ready");
  edit(RB, (t) => `${t}\n## Execution Record\nEX-2 — drop the table\n`);
  const out = fails("spec-changed", "doc-check", RB);
  assert.ok(out.includes(`${RB} executed spec-changed`), out);
  write(RB, runbook("ready", spec).replace("reads succeed", "writes succeed"));
  fails("spec-changed", "doc-check", RB);
  ok("doc-review", RB, "needs-changes");
  assert.ok(hasLine(RB, "Status: draft") && hasLine(RB, "Spec: -"));
  assert.equal(ok("doc-check", RB), `${RB} draft unreviewed`);
  write(RB, runbook("draft", "-").replace("Issue: #12", "Issue: #12\nStatus: approved"));
  fails("repeats header keys: 'Status' on lines 2 and 5", "doc-check", RB);
  // Line endings are no content: a CRLF copy hashes as its LF original.
  write(RB, runbook("draft", "-").replace(/\n/g, "\r\n"));
  ok("doc-review", RB, "ready");
  assert.ok(read(RB).includes("Status: ready\r\nSpec: "), JSON.stringify(read(RB)));
  assert.match(ok("doc-check", RB), / ready spec-holds$/);
  write(RB, runbook("ready", fieldOf(RB, "Spec")?.replace("\r", "") ?? ""));
  assert.match(ok("doc-check", RB), / ready spec-holds$/);
  write(RB, runbook("executed", "-").replace("Status: executed", "Status: published"));
  fails("a runbook takes draft, ready, approved, executed", "doc-check", RB);

  // A file without both header lines, or outside the two layouts, is no document.
  write(RB, "# Old\nStatus: draft | Issue: none\n");
  fails("has no 'Status:' and 'Spec:' header lines", "doc-check", RB);
  fails("is not a runbook", "doc-check", `${REPO}/docs/runbook/12_db-move/log`);
  fails("is not a runbook", "doc-check", `${REPO}/README.md`);
  fails("is not a runbook", "doc-check", `${REPO}/docs/runbook/db-move/runbook.md`);
  // Fixed segments match in any case, as a case-insensitive filesystem opens them.
  const upper = `${REPO}/docs/Runbook/12_db-move/RUNBOOK.md`;
  write(upper, runbook("draft", "-"));
  assert.equal(ok("doc-check", upper), `${upper} draft unreviewed`);
  fails("is not a runbook", "doc-check", `${REPO}/docs/architecture/events.html`);

  const AD = `${REPO}/docs/architecture/12_events.html`;
  const html = (status: string) =>
    `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><title>Events</title></head><body>\n<!--\nNote: one\nNote: two\n-->\n<h1>Events</h1>\n<pre>\nStatus: ${status}\nSpec: -\nIssue: #12\n</pre>\n<p>\nNote: outside pre\n</p>\n<h2>Contracts</h2>\n<pre>\nStatus: not a header line\n</pre>\n</body></html>\n`;
  write(AD, html("draft"));
  ok("doc-review", AD, "ready");
  assert.ok(hasLine(AD, "Status: ready"), read(AD));
  assert.match(read(AD), /^Spec: [0-9a-f]{40}$/m);
  assert.ok(hasLine(AD, "Status: not a header line"), "a body line was rewritten");
  assert.equal(ok("doc-check", AD), `${AD} ready spec-holds`);
  // Duplicate keys inside <pre> before <h2> still fail, while prose outside <pre> does not.
  edit(AD, (t) => t.replace("Issue: #12", "Issue: #12\nStatus: approved"));
  fails("repeats header keys: 'Status'", "doc-check", AD);
  write(AD, html("draft"));
  ok("doc-review", AD, "ready");
  edit(AD, (t) => t.replace("Status: ready", "Status: executed"));
  fails("an architecture document takes draft, ready, approved", "doc-check", AD);
  // A worktree's copy is checked as written, never through the main root.
  const wt = `${ROOT}/elsewhere/docs/runbook/12_db-move/runbook.md`;
  write(wt, runbook("draft", "-"));
  ok("doc-review", wt, "ready");
  assert.equal(ok("doc-check", wt), `${wt} ready spec-holds`);
});

test("tree marks an unknown status and leaves '-' alone", () => {
  const P = `${REPO}/docs/plans/13_views/pr1.spec.md`;
  writePlan(P, "bogus", "feat/views");
  assert.equal(ok("next", P, "--tree"), "pr1 ? bogus  ✗ blocked — unknown status 'bogus'");
  assert.deepEqual(jsonRows(P)[0], {
    plan: "pr1",
    path: P,
    status: "bogus",
    parent: null,
    action: "blocked",
    reason: "unknown status 'bogus'",
  });
  replaceLine(P, /^Status: .*$/m, "");
  assert.equal(ok("next", P, "--tree"), "pr1 -  ✗ blocked — unknown status ''");
  assert.deepEqual(jsonRows(P)[0], {
    plan: "pr1",
    path: P,
    status: "-",
    parent: null,
    action: "blocked",
    reason: "unknown status ''",
  });
  fs.rmSync(path.dirname(P), { recursive: true, force: true });
});

test("one issue holds several stacks, one directory each", () => {
  const A = `${REPO}/docs/plans/12_unit-a/pr1.spec.md`;
  const B = `${REPO}/docs/plans/12_unit-b/pr1.spec.md`;
  try {
    writePlan(A, "planning", "feat/unit-a");
    writePlan(B, "planning", "feat/unit-b");
    assert.equal(fieldOf(A, "Issue"), "#12");
    assert.equal(fieldOf(B, "Issue"), "#12");
    assert.equal(ok("check", A), `PASS ${A}`);
    assert.equal(ok("check", B), `PASS ${B}`);
  } finally {
    for (const p of [A, B]) fs.rmSync(path.dirname(p), { recursive: true, force: true });
  }
});

test("autopilot claim: idempotent, release", () => {
  const O = `${REPO}/docs/plans/13_owner`;
  const o = (n: number) => `${O}/pr${n}.spec.md`;
  const L = `${O}/log`;
  const claims = () =>
    read(L)
      .split("\n")
      .filter((l) => l.startsWith("stack: autopilot"));
  try {
    writePlan(o(1), "planning", "feat/o1");
    writePlan(o(2), "planning", "feat/o2", "pr1");
    writePlan(o(3), "planning", "feat/o3", "pr1");
    fails("holds no autopilot claim", "release", o(1));
    fails("Usage", "autopilot", o(1), "--owner", "other");
    fails("Usage", "release", o(1), "--owner", "session");
    fails("Usage", "autopilot", o(1), "--owner");
    fails("autopilot takes the stack's root", "autopilot", o(2));
    fails("release takes the stack's root", "release", o(2));

    // A claim is idempotent, and approve accepts the stack it marks.
    assert.equal(ok("autopilot", o(1)), `Autopilot recorded in ${L}`);
    assert.equal(ok("autopilot", o(1)), `Autopilot already recorded in ${L}`);
    assert.deepEqual(claims(), ["stack: autopilot"]);
    ok("review", o(1), "ready");
    assert.equal(ok("approve", o(1)), `Status: auto-approved recorded in ${o(1)}`);

    // renumber and drop keep the claim's line.
    ok("renumber", o(1), "3=4");
    ok("drop", o(4));
    assert.deepEqual(claims(), ["stack: autopilot"]);

    // A fresh lock held by another writer refuses both, and leaves the lock and log alone.
    const unlocked = read(L);
    write(`${L}.lock`, "held\n");
    try {
      fails("Cannot take the lock", "autopilot", o(1));
      write(`${L}.lock`, "held\n"); // fresh again: the first call's wait aged it
      fails("Cannot take the lock", "release", o(1));
      assert.equal(read(`${L}.lock`), "held\n", "the held lock was removed");
      assert.equal(read(L), unlocked, "a claim or release without the lock changed the log");
    } finally {
      fs.rmSync(`${L}.lock`, { force: true });
    }

    // release removes only the claim's rows, an older build's owner suffix included.
    ok("review", o(2), "needs-changes");
    write(L, `${read(L)}stack: autopilot former-owner\n`);
    assert.equal(ok("autopilot", o(1)), `Autopilot already recorded in ${L}`);
    assert.equal(ok("release", o(1)), `Autopilot claim released in ${L}`);
    assert.deepEqual(claims(), []);
    assert.ok(/^pr2: review needs-changes/m.test(read(L)), "release dropped another line");
    fails("holds no autopilot claim", "release", o(1));

    // A row an older build wrote alone still claims the stack, and release clears it.
    write(L, `${read(L)}stack: autopilot former-owner\n`);
    assert.equal(ok("autopilot", o(1)), `Autopilot already recorded in ${L}`);
    assert.deepEqual(claims(), ["stack: autopilot former-owner"]);
    assert.equal(ok("release", o(1)), `Autopilot claim released in ${L}`);
    assert.deepEqual(claims(), []);

    // release runs on a published root, as run-stack's release after create-pr does.
    ok("autopilot", o(1));
    setStatus(o(1), "published");
    fails("is published", "autopilot", o(1));
    assert.equal(ok("release", o(1)), `Autopilot claim released in ${L}`);
    assert.deepEqual(claims(), []);
  } finally {
    fs.rmSync(O, { recursive: true, force: true });
  }
});

test("audit 1B regressions: stray non-numeric pr*.spec.md ignored and empty HOME safe", () => {
  const D = `${REPO}/docs/plans/98_audit1b`;
  const p1 = `${D}/pr1.spec.md`;
  writePlan(p1, "planning", "feat/audit1b");
  write(`${D}/pr-notes.spec.md`, "Stacks On: pr1\n");
  try {
    // Non-numeric pr-notes.spec.md (even with Stacks On) does not break rootPlans, childPlans, or tree.
    assert.match(ok("stack", p1), /pr1\.spec\.md/);
    assert.match(ok("tree", "#98"), /98_audit1b\npr1 /);
    // Empty HOME does not misformat planFormat as ~/...
    const emptyHome = run(devStack, ["stack", "/nonexistent/pr1.spec.md"], {
      cwd: REPO,
      env: { ...ENV, HOME: "" },
    });
    assert.notEqual(emptyHome.code, 0);
    assert.doesNotMatch(emptyHome.err, /~\/.*docs\/plans/);
  } finally {
    fs.rmSync(D, { recursive: true, force: true });
  }
});

test("unstack keeps a fenced Stacks On example; descendants list each entry once; an odd lock failure is unheld", () => {
  const K = `${REPO}/docs/plans/12_small`;
  const k = (n: number) => `${K}/pr${n}.spec.md`;
  writePlan(k(1), "planning", "feat/s1");
  writePlan(k(2), "planning", "feat/s2", "pr1");
  // A fenced example in the header region is no header line.
  edit(k(2), (t) => t.replace("Stacks On: pr1\n", "Stacks On: pr1\n```\nStacks On: pr9\n```\n"));
  ok("drop", k(1));
  assert.ok(!hasLine(k(2), "Stacks On: pr1"), "the header line went");
  assert.ok(hasLine(k(2), "Stacks On: pr9"), "the fenced example stayed");

  // An unreadable plan shows under every plan whose children are read, once in the descendants.
  const M = `${REPO}/docs/plans/12_many`;
  const m = (n: number) => `${M}/pr${n}.spec.md`;
  writePlan(m(1), "planning", "feat/m1");
  writePlan(m(2), "planning", "feat/m2", "pr1");
  writePlan(m(3), "planning", "feat/m3", "prX");
  const ds = lib().descendantPlans(b(m(1)));
  assert.equal(new Set(ds).size, ds.length, `a duplicate entry: ${ds.join(" ")}`);

  // A lock the system refuses for another reason, such as a missing directory, is not held.
  const missing = `${REPO}/docs/plans/12_missing`;
  assert.equal(
    withLogLock(b(`${missing}/log`), (locked) => locked),
    false,
  );
});

test("concurrent verdicts on one plan count each round once and stop recording at the limit", async () => {
  writePlan(R, "planning", "feat/race");
  const log = `${DIR}/log`;
  const cli = path.resolve("plugins/dev/bin/dev-stack.ts");
  const runOne = () =>
    new Promise<void>((done) => {
      const c = spawn(process.execPath, [cli, "review", R, "needs-changes"], {
        cwd: REPO,
        env: { ...process.env, ...ENV },
        stdio: "ignore",
      });
      c.on("close", () => done());
    });
  await Promise.all(Array.from({ length: 6 }, runOne));
  const lines = read(log)
    .split("\n")
    .filter((l) => l.startsWith("pr1: "));
  assert.deepEqual(
    lines.map((l) => /^pr1: (review needs-changes \([0-9]+\/3\)|stop review-feature)/.exec(l)?.[1]),
    [
      "review needs-changes (1/3)",
      "review needs-changes (2/3)",
      "review needs-changes (3/3)",
      "stop review-feature",
    ],
    lines.join("\n"),
  );
});

test("planMentions keeps UTF-8 paths containing bytes 0xE2/0x94/0x82 and still splits on │", () => {
  const paths = [
    "/home/user/a—b/docs/plans/1_x/pr1.spec.md",
    "/home/user/五/docs/plans/1_x/pr2.spec.md",
    "/home/user/も/docs/plans/1_x/pr3.spec.md",
    "/home/user/a…b/docs/plans/1_x/pr4.spec.md",
    "/home/user/a’b/docs/plans/1_x/pr5.spec.md",
  ];
  for (const p of paths) {
    assert.deepEqual(
      planMentions(b(`review ${p}`)).map((m) => utf8(m.path)),
      [p],
      p,
    );
  }
  assert.deepEqual(
    planMentions(b("│@docs/plans/1_x/pr1.spec.md│ /tmp/a—b/pr2.spec.md")).map((m) => ({
      path: utf8(m.path),
      at: m.at,
    })),
    [
      { path: "docs/plans/1_x/pr1.spec.md", at: true },
      { path: "/tmp/a—b/pr2.spec.md", at: false },
    ],
  );
});

test("audit 2B regressions: SHA-256 Tip, unclaimed approve citation, and reopen of frozen ready plan", () => {
  const K = `${REPO}/docs/plans/14_audit2b`;
  const k = (n: number) => `${K}/pr${n}.spec.md`;
  // 1. 64-char SHA-256 Tip is accepted by PlanLib.status().
  const sha256 = "a".repeat(64);
  writePlan(k(1), "reviewed", "feat/a1");
  replaceLine(k(1), /^Tip: .*$/m, `Tip: ${sha256}`);
  assert.equal(lib().status(b(k(1))), "reviewed");

  // 2. Unclaimed stack approve() cites rules/plan-gate.md.
  writePlan(k(2), "planning", "feat/a2");
  ok("review", k(2), "ready");
  fails("rules/plan-gate.md", "approve", k(2));

  // 3. reopen resets Status: planning and Tip: - even when rank === 0 (ready + frozen via approvedHash).
  ok("autopilot", k(2));
  ok("approve", k(2));
  replaceLine(k(2), /^Status: .*$/m, "Status: ready");
  replaceLine(k(2), /^Tip: .*$/m, `Tip: ${"b".repeat(40)}`);
  ok("reopen", k(2));
  assert.equal(fieldOf(k(2), "Status"), "planning");
  assert.equal(fieldOf(k(2), "Tip"), "-");
});
