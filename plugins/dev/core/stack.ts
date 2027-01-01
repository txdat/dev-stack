// The stack tree of plans (../rules/plan-stacks.md), for design-feature, create-pr, and run-stack.
// `review` sets a planning plan's Status and Spec; `autopilot` claims a stack, and `approve` sets a
// ready plan of a claimed stack auto-approved, or with --user sets a ready or auto-approved plan
// approved for the user;
// `reopen` returns approved plans to planning, and `auto-reopen` auto-approved ones once each;
// `renumber` and `drop` reshape a stack before approval. Each write appends to the stack's log
// (plan-lib.ts stackLog), as do `code-review`, `stop`, `fix-failed`, and `resume`, and `next` and
// `check` when they record an approval the user set by hand; `release` removes the claim from
// it. The rest only read, and `tree` reads every stack of one issue without writing.

import * as fs from "node:fs";
import { b, byteCompare, rowsOf, stripNewlines, versionCompare } from "./bytes.ts";
import { type Command, type Ctx, Exit, fail, guard, Output } from "./cli.ts";
import { gateIndexed } from "./gate-check.ts";
import {
  AUTOPILOT_LINE,
  appendLog,
  appendLogLine,
  hasClaim,
  heldStop,
  PlanLib,
  planNumber,
  stackLog,
  statusRank,
  withLogLock,
} from "./plan-lib.ts";
import { docCheck, docReview } from "./stack-doc.ts";
import { jsonView, treeView } from "./stack-view.ts";
import {
  basename,
  dirname,
  git,
  globNames,
  isDir,
  isFile,
  P,
  readBytes,
  realpathM,
  replaceBytes,
} from "./sys.ts";
import { mainRoot } from "./utils.ts";

const USAGE = [
  "Usage: dev-stack.js stack <root plan>",
  "       dev-stack.js next <root plan> [--json|--tree]",
  "       dev-stack.js tree <issue>",
  "       dev-stack.js review <plan> ready|needs-changes",
  "       dev-stack.js autopilot <root plan>",
  "       dev-stack.js release <root plan>",
  "       dev-stack.js approve <plan> [--user]",
  "       dev-stack.js code-review <plan> pass <reviewed SHA>|needs-changes",
  "       dev-stack.js stop <plan> <reason>",
  "       dev-stack.js fix-failed <plan> <failure>",
  "       dev-stack.js resume <plan>",
  "       dev-stack.js reopen <plan>",
  "       dev-stack.js auto-reopen <plan>",
  "       dev-stack.js renumber <root plan> <old>=<new> ...",
  "       dev-stack.js drop <plan>",
  "       dev-stack.js check <root plan>",
  "       dev-stack.js doc-review <document> ready|needs-changes",
  "       dev-stack.js doc-check <document>",
  "stack lists the unpublished plans, or every plan once the root is",
  "published, parents before children. next prints, per listed plan, a JSON",
  "array of { plan, path, status, parent, action, reason } objects (--json, the",
  "default); plan and parent drop the plan prefix every plan shares, path keeps",
  'the full plan path, and parent and reason are null where the row has "-".',
  "action is a runnable phase (review-feature, execute-feature, review-code,",
  "create-pr), revise after a needs-changes review or a reopen, merge-forward when a",
  "reviewed plan's parent is not reviewed or its reviewed SHA lacks the parent's, or",
  "stopped, wait-parent, wait-user, blocked, or done. --tree prints the stack as a",
  "tree instead, with a shape per status and a mark",
  b("per action: ○ planning, ◑ needs-changes, ● ready, ◇ approved, ◆"),
  b("auto-approved, □ implemented, ■ reviewed, ★ published; ▸ a runnable phase,"),
  b("⇄ merge-forward, ✎ revise, ⚑ wait-user, ⧗ wait-parent, ✗ blocked,"),
  b("⊘ stopped, ✓ done."),
  "tree prints each stack of one issue, under a header naming its directory, as --tree",
  "prints it, in version order, and writes nothing; a broken directory is reported on",
  "stderr and the rest still print, with exit code 1.",
  "review sets Status to the review-feature verdict, ready or needs-changes,",
  "and Spec to its hash of the current spec, and logs the round <k>/<limit>;",
  "code-review logs a review-code verdict the same way; a pass names the commit the review read,",
  "in 7 or more hex digits, refuses when that is not the Branch tip, and needs a dev-check.js red",
  "record for each TC, at a commit between the review",
  "base and the Branch tip; it sets Status to reviewed and Tip to that tip. A needs-changes verdict",
  "at or past the limit stops the plan. The limit starts at 3; resume at or past the limit sets it to the current round plus 3.",
  "autopilot records in the stack's log that run-stack --auto-approve or autopilot-design drives the",
  "stack; approve without --user refuses a plan of a stack without a claim. A second claim changes",
  "nothing, and a lock wait that runs out refuses. release removes the claim, and",
  "refuses a missing one.",
  "approve sets a ready plan, whose review recorded by review holds and whose parent is approved or later,",
  "to auto-approved, the agent's approval. With --user it needs no claim and sets a ready or",
  "auto-approved plan whose review still holds and whose parent is approved or later to approved,",
  "the user's approval. An",
  "approved plan is frozen: its Status never returns to planning and its spec",
  "never changes, until the user runs reopen, which returns it and every plan",
  "above it that is approved or later to planning and clears their stops. stop records in the",
  "stack's log why run-stack stopped a plan; it holds until the plan changes",
  "or resume clears it, and a round limit holds until resume. fix-failed logs a failed fix",
  "on a plan approved or later and prints Failed fixes: <n>/<limit>; at the limit the plan",
  "holds until resume, which grants three more. A review-code pass, reopen, or auto-reopen resets the count.",
  "Only the user runs approve --user, resume, and reopen.",
  "auto-reopen, autopilot's reopen, returns plans to planning as reopen does when",
  "the approval of each is auto-approved, once per plan; it clears no stop: the",
  "Status change ends ordinary stops, and it refuses a held stop.",
  "renumber renames unapproved plans never executed, with the Stacks On lines",
  "and log lines naming them; drop deletes one and restacks its children.",
  "check runs the review-feature gate, without its parent-approval and stop checks, on each plan",
  "in the stack still in planning, printing PASS or BLOCK and the reason, and",
  "SKIP for a plan approved or later whose review still holds (BLOCK when it",
  "does not); it exits 1 on a block.",
  "doc-review records a review verdict on a runbook",
  "(docs/runbook/<issue>_<slug>/runbook.md) or an architecture document",
  "(docs/architecture/<issue>_<slug>.html) at draft or ready: ready sets Status",
  "ready and Spec to the hash of the document without its Status and Spec lines;",
  "needs-changes sets Status draft and Spec -. doc-check prints the document's",
  "Status and whether Spec holds, and exits 1 when a ready or later document's",
  "does not.",
  "<plan> is <main root>/docs/plans/<issue>_<slug>/pr<N>.spec.md, run from the repository;",
  "<document> is resolved from the current directory, in any worktree.",
  "Exit: 0 ok, 1 failure, 2 usage.",
].join("\n");

const usage = (): never => {
  throw new Exit(2, `${USAGE}\n`);
};

const REOPEN_HINT =
  "The user reverts the change, or reopens it with dev-stack.js reopen, or autopilot reopens its own approval with dev-stack.js auto-reopen (rules/plan-changes.md)";

class Stack {
  readonly lib: PlanLib;
  readonly o: Output;
  plan = "";

  constructor(root: string, ctx: Ctx, o: Output) {
    this.o = o;
    this.lib = new PlanLib(root, ctx);
  }

  // ── plans ────────────────────────────────────────────────────────────

  /** A plan of this repository. */
  requirePlan(arg: string): string {
    const plan = this.lib.canonicalPlan(arg);
    if (plan === undefined) fail(`Plan must be ${this.lib.planFormat}: ${arg}`);
    if (!isFile(plan)) fail(`Plan not found: ${plan}`);
    this.lib.indexStack(plan);
    return plan;
  }

  /** An unpublished plan of this repository, a regular file. */
  requireLive(arg: string): string {
    const plan = this.requirePlan(arg);
    if (this.lib.isPublished(plan)) fail(`${plan} is published; no phase resumes it.`);
    return plan;
  }

  stacksOn(plan: string): string {
    const parent = this.lib.parent(plan);
    if (parent === undefined) fail(`${plan} has an unreadable 'Stacks On:' line.`);
    return parent;
  }

  rank(plan: string): number | undefined {
    return statusRank(this.lib.status(plan));
  }

  /** Before approval and never approved since the last reopen. */
  unapproved(plan: string): boolean {
    return this.rank(plan) === 0 && this.lib.approvedHash(plan) === "";
  }

  /** Approved or later, or approved at some point since the last reopen. */
  reopenable(plan: string): boolean {
    const rank = this.rank(plan);
    return (rank !== undefined && rank >= 1) || this.lib.approvedHash(plan) !== "";
  }

  requireReadable(plans: readonly string[]): void {
    const bad = plans.filter((p) => p.startsWith("!"));
    if (bad.length > 0)
      fail(
        `Unreadable 'Stacks On:' lines in: ${bad.map((p) => `${p.replace(/!/g, "")} `).join("")}`,
      );
  }

  /** Root plan and every plan stacked above it, parents before children. */
  stackPlans(root: string): string[] {
    const parent = this.stacksOn(root);
    if (parent !== "") fail(`${root} stacks on ${parent}; pass the stack's root.`);
    if (this.lib.rootPlans(root).length !== 1)
      fail(
        `${dirname(root)} holds more than one plan without a 'Stacks On:' line; a directory holds one stack.`,
      );
    const plans = this.lib.descendantPlans(root);
    this.requireReadable(plans);
    return [root, ...plans];
  }

  /** stackPlans for stack and next: create-pr publishes the root last, so a published root means a published stack, listed whole. */
  listedPlans(root: string): string[] {
    if (!this.lib.isPublished(root)) return this.stackPlans(root);
    this.lib.includePublished = true;
    try {
      return this.stackPlans(root);
    } finally {
      this.lib.includePublished = false;
    }
  }

  /** Appends event to plan's lines in the stack log; held when the caller holds its lock. */
  logEvent(plan: string, event: string, held = false): void {
    try {
      appendLog(plan, event, held);
    } catch (e) {
      fail(`Cannot write ${stackLog(plan)}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  keyOf(plan: string): string {
    const key = this.lib.stopKey(plan);
    if (key === undefined) fail(`Cannot hash ${plan}: a plan below it is missing or unreadable.`);
    return key;
  }

  stoppedWhy(plan: string): string {
    const reason = this.lib.stopReason(plan);
    if (reason === undefined)
      fail(`Cannot hash ${plan}: a plan below it is missing or unreadable.`);
    return reason;
  }

  setHeader(plan: string, pairs: readonly (readonly [string, string])[]): void {
    if (!this.lib.setHeader(plan, pairs))
      fail(
        `Cannot write the header of ${plan}${this.lib.lastError ? `: ${this.lib.lastError}` : ""}.`,
      );
  }

  /** Fails unless plan may take a verdict now: not frozen and not stopped. */
  requireOpen(plan: string): void {
    const frozen = this.lib.freezeReason(plan);
    if (frozen !== "") fail(`${plan} is frozen: ${frozen}.`);
    const reason = this.stoppedWhy(plan);
    if (reason !== "") fail(`${plan} is stopped: ${reason}. ${this.lib.stopEnds(plan, reason)}`);
  }

  /**
   * The spec hash of an approval the user set by hand, which writes its log line at that spec so the
   * approval ratchet (freezeReason) binds it too; "" when none is pending. A user's approved over an
   * auto-approved one is recorded as well, so auto-reopen never takes it for dev-autopilot's.
   * `write` false computes the hash without logging, for tree's read-only view.
   */
  noteApproval(plan: string, write = true): string {
    const status = this.lib.status(plan);
    const rank = statusRank(status);
    if (rank === undefined || rank < 1 || rank > 3) return "";
    if (this.lib.reviewState(plan) !== "ready") return "";
    if (
      this.lib.approvedHash(plan) !== "" &&
      !(status === "approved" && this.lib.approvalKind(plan) === "auto-approved")
    )
      return "";
    const hash = this.lib.planHash(plan);
    if (hash === undefined) return "";
    if (write) this.logEvent(plan, `approve approved at ${hash}`);
    return hash;
  }

  // ── verdicts and stops ───────────────────────────────────────────────

  stop(plan: string, reason: string): void {
    if (reason === "" || /[\t\n]/.test(reason))
      fail("A stop reason is one nonempty line without tabs.");
    const key = this.keyOf(plan);
    this.logEvent(plan, `stop ${reason} at ${key}`);
    this.o.out(`Stop recorded in ${stackLog(plan)}\n`);
  }

  /**
   * Logs a repair whose own verification failed (../rules/CORE.md#work); at the limit the plan
   * holds until the user's resume, through PlanLib.fixStop.
   */
  fixFailed(plan: string, failure: string): void {
    if (failure === "" || /[\t\n]/.test(failure))
      fail("A failure is one nonempty line without tabs.");
    const rank = this.rank(plan);
    if (rank === undefined || rank < 1)
      fail(
        `${plan} is '${this.lib.status(plan)}'; failed fixes count on a plan approved or later.`,
      );
    this.recordLocked(plan, () => {
      this.requireOpen(plan);
      const { count, limit } = this.lib.fixBudget(plan);
      const k = count + 1;
      this.logEvent(plan, `fix-failed (${k}/${limit}) ${failure}`, true);
      this.o.out(
        `Failed fixes: ${k}/${limit} ${b("—")} ${failure}, recorded in ${stackLog(plan)}\n`,
      );
      if (k >= limit)
        this.o.out(
          `Stopped: Failed fixes: ${k}/${limit}; only the user grants more attempts, with dev-stack.js resume.\n`,
        );
    });
  }

  resume(plan: string): void {
    this.logEvent(plan, "cleared");
    this.o.out(`Stop cleared in ${stackLog(plan)}\n`);
  }

  /**
   * Sets Status to the verdict and Spec to its hash of the current spec, in place, and logs the
   * round; a needs-changes verdict at or past the limit stops the plan until the user's resume or
   * reopen.
   */
  review(plan: string, verdict: string): void {
    if (verdict !== "ready" && verdict !== "needs-changes") usage();
    if (this.rank(plan) !== 0)
      fail(`${plan} is '${this.lib.status(plan)}'; a verdict records only before approval.`);
    this.recordLocked(plan, () => this.recordReview(plan, verdict));
  }

  private recordReview(plan: string, verdict: string): void {
    this.requireOpen(plan);
    const spec = this.lib.planHash(plan);
    if (spec === undefined)
      fail(
        `Cannot hash ${plan}: a plan below it is missing, has an unreadable 'Stacks On:' line, or forms a cycle.`,
      );
    const hash = this.lib.verdictHash(spec, verdict);
    if (hash === "") fail(`Cannot hash verdict for ${plan}.`);
    const key = this.keyOf(plan);
    const { round, limit } = this.lib.roundBudget(plan, "review");
    const k = round + 1;
    this.logThenHeader(
      plan,
      `review ${verdict} (${k}/${limit}) at ${spec}`,
      [
        ["Status", verdict],
        ["Spec", hash],
      ],
      true,
    );
    this.o.out(
      `Status: ${verdict}, Spec: ${hash} recorded in ${plan}, review-feature round ${k}/${limit}\n`,
    );
    if (verdict === "needs-changes" && k >= limit) {
      this.logEvent(plan, `stop review-feature round limit (${k}/${limit}) at ${key}`, true);
      this.o.out(
        `Stopped: review-feature round limit (${k}/${limit}); only the user grants more rounds, with dev-stack.js resume.\n`,
      );
    }
  }

  /**
   * Logs review-code's verdict on an implemented plan. A pass needs the reviewed SHA to be the
   * Branch tip, so it never covers a commit the review did not read, and a red record for each TC.
   * A needs-changes verdict at or past the limit stops the plan until the user's resume or reopen.
   * A pass also sets Status: reviewed and Tip.
   */
  codeReview(plan: string, verdict: string, reviewed = ""): void {
    if (verdict === "pass" ? !/^[0-9a-f]{7,64}$/.test(reviewed) : verdict !== "needs-changes")
      usage();
    if (this.lib.status(plan) !== "implemented")
      fail(
        `${plan} is '${this.lib.status(plan)}'; review-code verdicts record on an implemented plan.`,
      );
    this.recordLocked(plan, () => this.recordCodeReview(plan, verdict, reviewed));
  }

  private recordCodeReview(plan: string, verdict: string, reviewed: string): void {
    this.requireOpen(plan);
    const key = this.keyOf(plan);
    const tip = this.lib.commitOf(`refs/heads/${this.lib.fieldOr(plan, "Branch")}`) ?? "-";
    if (verdict === "pass") {
      // Without a Branch ref, requireRed below refuses and says what does not resolve.
      if (tip !== "-" && !tip.startsWith(reviewed))
        fail(
          `The review read ${reviewed}, but the tip of ${plan}'s Branch is ${tip}; re-review the diff between them before recording a pass (skills/review-code/SKILL.md#finalize).`,
        );
      this.requireRed(plan, tip);
    }
    const { round, limit } = this.lib.roundBudget(plan, "code-review");
    const k = round + 1;
    this.logThenHeader(
      plan,
      `code-review ${verdict} (${k}/${limit}) at ${tip}`,
      verdict === "pass"
        ? [
            ["Status", "reviewed"],
            ["Tip", tip],
          ]
        : [],
      true,
    );
    this.o.out(`review-code ${verdict} recorded in ${stackLog(plan)}, round ${k}/${limit}\n`);
    if (verdict === "needs-changes" && k >= limit) {
      this.logEvent(plan, `stop review-code round limit (${k}/${limit}) at ${key}`, true);
      this.o.out(
        `Stopped: review-code round limit (${k}/${limit}); only the user grants more rounds, with dev-stack.js resume.\n`,
      );
    }
  }

  /**
   * Fails unless every TC of plan has a `red pass` record between the review base and the Branch
   * tip (../skills/review-code/SKILL.md#behavior), as dev-check.js red wrote it. A Type: config
   * plan's record names the tip its check passed at (../rules/plan-verification.md).
   */
  requireRed(plan: string, tip: string): void {
    const tcs = this.lib.tcs(plan);
    if (tcs.length === 0)
      fail(
        `${plan} declares no TC under ## Test Cases, so a review-code pass has no RED proof to check; add its test cases (rules/plan-schema.md).`,
      );
    const base = this.lib.reviewBase(plan);
    const covered =
      base === undefined
        ? []
        : this.lib.redRuns(plan).filter((r) => this.between(base, tip, r.sha));
    const missing = tcs.filter((tc) => !covered.some((r) => r.tcs.includes(tc)));
    if (missing.length === 0) return;
    const where =
      base === undefined
        ? "its review base and the Branch tip; the review base does not resolve from its Base, Branch, and PR target"
        : `${base} and ${tip}`;
    const how = /^config$/i.test(this.lib.fieldOr(plan, "Type"))
      ? `rerun each TC's check with dev-check.js red <review base> --plan ${plan} --tc ${missing[0]} -- <its check>`
      : `rerun each TC's test with dev-check.js red <commit> --plan ${plan} --tc ${missing[0]} --expect <test name> -- <its command>`;
    fail(
      `${plan} has no red pass record for ${missing.join(", ")} between ${where}; ${how} (skills/review-code/SKILL.md#behavior).`,
    );
  }

  /** Whether sha is in the review range base..tip: reachable from the tip, not from the base. */
  private between(base: string, tip: string, sha: string): boolean {
    const cwd = this.lib.repoRoot;
    const env = this.lib.env;
    if (git(["merge-base", "--is-ancestor", sha, tip], { cwd, env }).code !== 0) return false;
    return git(["merge-base", "--is-ancestor", sha, base], { cwd, env }).code === 1;
  }

  /** Returns plan and every plan stacked above it that is approved or later to planning. */
  private toPlanning(plans: readonly string[], event: string): string[] {
    const done: string[] = [];
    for (const plan of plans) {
      if (!this.reopenable(plan)) continue;
      this.logThenHeader(plan, event, [
        ["Status", "planning"],
        ["Tip", "-"],
      ]);
      done.push(plan);
    }
    return done;
  }

  /**
   * Returns an approved plan, and every plan stacked above it that is approved or later, to
   * planning: the user's way past the approval ratchet. Their Spec values stay, so each needs
   * review-feature again once revised.
   */
  reopen(plan: string): void {
    if (!this.reopenable(plan))
      fail(`${plan} is '${this.lib.status(plan)}'; reopen takes a plan approved or later.`);
    const plans = [plan, ...this.lib.descendantPlans(plan)];
    this.requireReadable(plans);
    this.o.out(`Reopened to planning: ${this.toPlanning(plans, "reopened").join(" ")}\n`);
  }

  /**
   * dev-autopilot's reopen of its own approval (../skills/autopilot/decisions.md): reopen,
   * for a plan approved or later whose approval, and that of every plan above it that it returns
   * to planning, is dev-stack approve's; once per plan, counting a reopen it caused above; never
   * past a held stop.
   */
  autoReopen(plan: string): void {
    const rank = this.rank(plan);
    if (rank === undefined || rank < 1)
      fail(`${plan} is '${this.lib.status(plan)}'; auto-reopen takes a plan approved or later.`);
    const plans = [plan, ...this.lib.descendantPlans(plan)];
    this.requireReadable(plans);
    for (const p of plans) {
      if (!this.reopenable(p)) continue;
      if (this.lib.status(p) === "approved" || this.lib.approvalKind(p) !== "auto-approved")
        fail(
          `${p} carries the user's approval, or none recorded; only the user reopens it, with dev-stack.js reopen.`,
        );
      if (this.lib.autoReopens(p) !== 0)
        fail(
          `${p} was auto-reopened once; only the user reopens it now, with dev-stack.js reopen.`,
        );
      const reason = this.stoppedWhy(p);
      if (reason !== "" && (heldStop(reason) || this.lib.fixStop(p) !== ""))
        fail(`${p} is stopped: ${reason}. Only the user clears it, with dev-stack.js resume.`);
    }
    this.o.out(`Auto-reopened to planning: ${this.toPlanning(plans, "auto-reopened").join(" ")}\n`);
  }

  // ── reshaping ────────────────────────────────────────────────────────

  /**
   * Fails unless plan may be renumbered or dropped: before approval, never approved, never
   * executed, and not stopped, since a stopped plan dropped and rewritten as a new plan would
   * start its round count afresh.
   */
  requireMovable(plan: string): void {
    if (!this.unapproved(plan))
      fail(
        `${plan} is '${this.lib.status(plan)}' and approved since its last reopen; only an unapproved plan is renumbered or dropped.`,
      );
    // Rewritten at its number, an auto-reopened plan would regain its one auto-reopen.
    if (this.lib.autoReopens(plan) !== 0)
      fail(`${plan} was auto-reopened; it is revised, never renumbered or dropped.`);
    const reason = this.stoppedWhy(plan);
    if (reason !== "")
      fail(
        `${plan} is stopped: ${reason}. It is renumbered or dropped only after its stop ends (rules/plan-stops.md).`,
      );
    const branch = this.lib.fieldOr(plan, "Branch");
    if (branch !== "" && this.lib.branchExists(branch))
      fail(`${plan}'s Branch ${branch} exists; a plan executed once is revised instead.`);
    if (this.lib.isWorktree(this.lib.worktreePath(this.lib.worktreeName(plan))))
      fail(`${plan} has a worktree; a plan executed once is revised instead.`);
  }

  /** Rewrites the "pr<N>: " prefixes of the stack log through map; a new number of "-" drops. */
  remapLog(dir: string, map: ReadonlyMap<string, string>): void {
    const log = `${dir}/log`;
    if (!isFile(log)) return;
    // Under the log's lock, so no line appended between the read and the rename is lost. After
    // the lock wait it rewrites anyway: the plans are already renamed or removed.
    withLogLock(log, () => {
      const text = readBytes(log);
      if (text === undefined) fail(`Cannot write the log of ${dir}.`);
      const out = rowsOf(text)
        .map((row) => {
          const m = /^pr([0-9]+): /.exec(row);
          const to = m?.[1] === undefined ? undefined : map.get(m[1]);
          if (m?.[1] === undefined || to === undefined) return `${row}\n`;
          const rest = row.slice(m[0].length - 2);
          return `${to === "-" ? `dropped pr${m[1]}` : `pr${to}`}${rest}\n`;
        })
        .join("");
      try {
        replaceBytes(log, out);
      } catch (e) {
        fail(`Cannot write the log of ${dir}: ${e instanceof Error ? e.message : String(e)}.`);
      }
    });
  }

  dirPlans(dir: string): string[] {
    return globNames(dir, "pr", ".spec.md")
      .sort(byteCompare)
      .filter((p) => /^pr[1-9][0-9]*\.spec\.md$/.test(basename(p)) && isFile(p));
  }

  /**
   * Renumbers plans in the root plan's stack by "<old>=<new>" pairs, at once: renames each file,
   * rewrites each Stacks On line naming it, and remaps the log, so the user or autopilot can
   * split, merge, or insert plans before approval (../rules/plan-stacks.md#reshape).
   */
  renumber(root: string, pairs: readonly string[]): void {
    const dir = dirname(root);
    if (pairs.length === 0) usage();
    this.stackPlans(root);
    const to = new Map<string, string>();
    const taken = new Set<string>();
    const moves: [string, string][] = [];
    for (const pair of pairs) {
      const m = /^([1-9][0-9]*)=([1-9][0-9]*)$/.exec(pair);
      if (!m?.[1] || !m[2]) usage();
      const [, oldN, newN] = m as unknown as [string, string, string];
      if (!isFile(`${dir}/pr${oldN}.spec.md`)) fail(`No plan pr${oldN} in ${dir}.`);
      if (to.has(oldN)) fail(`pr${oldN} is renumbered twice.`);
      if (taken.has(newN)) fail(`Two plans would become pr${newN}.`);
      this.requireMovable(`${dir}/pr${oldN}.spec.md`);
      to.set(oldN, newN);
      taken.add(newN);
      moves.push([oldN, newN]);
    }
    // The plans that keep their numbers, and every plan's new parent.
    for (const plan of this.dirPlans(dir)) {
      const n = planNumber(plan);
      if (to.has(n)) continue;
      if (taken.has(n))
        fail(`pr${n} exists and is not renumbered; it cannot become another plan's number.`);
      to.set(n, n);
    }
    for (const plan of this.dirPlans(dir)) {
      const n = planNumber(plan);
      const parent = this.stacksOn(plan);
      if (parent === "") continue;
      const k = planNumber(parent);
      const tk = to.get(k) ?? "";
      const tn = to.get(n) ?? "";
      if (!(BigInt(tk || "0") < BigInt(tn || "0")))
        fail(`pr${tn} would stack on pr${tk}; a parent's number is below its children's.`);
      if (tk !== k && !this.unapproved(plan))
        fail(
          `${plan} is '${this.lib.status(plan)}' and stacks on pr${k}; renumbering its parent would change its frozen spec.`,
        );
    }
    // Each Stacks On line to rewrite, at the plan's new path.
    const restack: [string, string][] = [];
    for (const plan of this.dirPlans(dir)) {
      const parent = this.lib.parent(plan);
      if (!parent) continue;
      const k = planNumber(parent);
      if (to.get(k) !== k)
        restack.push([`${dir}/pr${to.get(planNumber(plan))}.spec.md`, `pr${to.get(k)}`]);
    }
    // Renames first, then the headers at their new paths; a failure anywhere puts every plan back
    // under its old name with its old bytes, so the stack never holds half a renumber.
    const before = new Map(this.dirPlans(dir).map((f) => [f, readBytes(f)] as const));
    const done: [string, string][] = [];
    const rename = (from: string, into: string): void => {
      fs.renameSync(P(from), P(into));
      done.push([from, into]);
    };
    try {
      for (const [o] of moves) rename(`${dir}/pr${o}.spec.md`, `${dir}/.renumber-pr${o}.spec.md`);
      for (const [o, n] of moves)
        rename(`${dir}/.renumber-pr${o}.spec.md`, `${dir}/pr${n}.spec.md`);
      this.lib.reload(restack.map(([f]) => f));
      for (const [f, parent] of restack) this.setHeader(f, [["Stacks On", parent]]);
    } catch (e) {
      const lost: string[] = [];
      const lostOrig = new Set<string>();
      for (const [from, into] of done.reverse())
        try {
          fs.renameSync(P(into), P(from));
        } catch {
          lost.push(into);
          lostOrig.add(from);
        }
      for (const [f, text] of before) {
        if (lostOrig.has(f)) continue;
        try {
          if (text !== undefined) replaceBytes(f, text);
        } catch {
          lost.push(f);
        }
      }
      const why = e instanceof Exit ? e.text.trim() : e instanceof Error ? e.message : String(e);
      fail(
        lost.length === 0
          ? `Renumber failed (${why}); every plan in ${dir} is back as it was.`
          : `Renumber failed (${why}), and these could not be put back: ${lost.join(" ")}. Tell the user.`,
      );
    }
    this.remapLog(dir, new Map(moves));
    this.o.out(`Renumbered in ${dir}:\n`);
    for (const [o, n] of moves) this.o.out(`  pr${o} -> pr${n}\n`);
  }

  /**
   * Deletes plan, which is unapproved and never executed, and restacks its children on its parent;
   * when it is the root, its lowest-numbered child becomes the root and the others stack on it
   * (../rules/plan-stacks.md#reshape).
   */
  drop(plan: string): void {
    const dir = dirname(plan);
    this.requireMovable(plan);
    const parent = this.stacksOn(plan);
    const children = this.lib.childPlans(plan);
    this.requireReadable(children);
    for (const child of children)
      if (!this.unapproved(child))
        fail(
          `${child} is '${this.lib.status(child)}'; dropping its parent would change its frozen spec.`,
        );
    // The children are restacked, then the plan removed; a failure anywhere puts every child back.
    const kept = children.map((c) => [c, readBytes(c)] as const);
    let first = "";
    try {
      for (const child of children) {
        if (parent !== "") this.setHeader(child, [["Stacks On", `pr${planNumber(parent)}`]]);
        else if (first === "") {
          first = child;
          this.unstack(child);
        } else this.setHeader(child, [["Stacks On", `pr${planNumber(first)}`]]);
      }
      fs.rmSync(P(plan));
    } catch (e) {
      const lost: string[] = [];
      for (const [f, text] of kept)
        try {
          if (text !== undefined) replaceBytes(f, text);
        } catch {
          lost.push(f);
        }
      const why = e instanceof Exit ? e.text.trim() : e instanceof Error ? e.message : String(e);
      fail(
        lost.length === 0
          ? `Drop failed (${why}); ${plan} and its children are back as they were.`
          : `Drop failed (${why}), and these could not be put back: ${lost.join(" ")}. Tell the user.`,
      );
    }
    this.remapLog(dir, new Map([[planNumber(plan), "-"]]));
    this.o.out(`Dropped ${plan}${first !== "" ? `; ${first} is the root` : ""}\n`);
  }

  /** Removes the Stacks On header lines of plan, making it a root. */
  unstack(plan: string): void {
    const text = readBytes(plan);
    if (text === undefined) fail(`Cannot write the header of ${plan}.`);
    const rows = rowsOf(text);
    let body = false;
    let fenced = false;
    let out = "";
    for (const row of rows) {
      if (/^[ \t\n\v\f\r]*(```|~~~)/.test(row)) fenced = !fenced;
      if (!body && !fenced && row.startsWith("## ")) body = true;
      // A fenced "Stacks On:" is an example, not the header line.
      if (body || fenced || !row.startsWith("Stacks On:")) out += `${row}\n`;
    }
    try {
      replaceBytes(plan, out);
    } catch (e) {
      fail(`Cannot write the header of ${plan}: ${e instanceof Error ? e.message : String(e)}.`);
    }
  }

  /**
   * Sets a ready plan approved for the user when user is true, needing no autopilot claim, or
   * auto-approved: the approval an agent records under run-stack --auto-approve or autopilot-design,
   * kept apart from the user's approved. Spec stays, so the gates still bind the approval to the
   * reviewed spec.
   */
  approve(plan: string, user = false): void {
    const status = this.lib.status(plan);
    const ready = status === "ready" || (user && status === "auto-approved");
    if (!ready || this.lib.reviewState(plan) !== "ready")
      fail(
        user
          ? `${plan} is '${status}'; approve --user needs a ready or auto-approved plan whose review still holds.`
          : `${plan} is '${status}'; approve needs a ready plan whose review still holds.`,
      );
    if (!this.lib.reviewLogged(plan))
      fail(
        `${plan} has no ready verdict from dev-stack.js review at its current spec since its last reopen; approve needs one.`,
      );
    const parent = this.stacksOn(plan);
    if (parent !== "" && (this.rank(parent) ?? 0) < 1)
      fail(`${parent} must be approved or auto-approved first.`);
    this.requireOpen(plan);
    if (!user && !this.lib.autopilotStack(plan))
      fail(
        `${plan} is in a stack autopilot has not claimed; outside autopilot only the user approves, by setting 'Status: approved'. Report the plan as waiting on the user (rules/plan-gate.md).`,
      );
    const hash = this.lib.planHash(plan);
    if (hash === undefined) fail(`Cannot hash ${plan}: a plan below it is missing or unreadable.`);
    const kind = user ? "approved" : "auto-approved";
    this.logThenHeader(plan, `approve ${kind} at ${hash}`, [["Status", kind]]);
    this.o.out(`Status: ${kind} recorded in ${plan}\n`);
  }

  /**
   * Logs event, then sets the header fields it explains, under the log's lock, which the record
   * guard's snapshot takes too, so no snapshot holds one write without the other. The log line goes
   * first, so the guard's check after another shell call, which reads the header before the log,
   * finds any new header explained. A header write that fails takes the line back out, when it
   * holds the lock.
   */
  private logThenHeader(
    plan: string,
    event: string,
    pairs: readonly (readonly [string, string])[],
    held = false,
  ): void {
    const log = stackLog(plan);
    const write = (locked: boolean): void => {
      const size = isFile(log) ? fs.statSync(P(log)).size : 0;
      this.logEvent(plan, event, true);
      if (pairs.length === 0) return;
      try {
        this.setHeader(plan, pairs);
      } catch (e) {
        // Without the lock another writer may have appended after the line; it stays then.
        if (!locked) throw e;
        try {
          if (size === 0) fs.rmSync(P(log), { force: true });
          else fs.truncateSync(P(log), size);
        } catch {}
        throw e;
      }
    };
    if (held) write(true);
    else withLogLock(log, write);
  }

  /**
   * Runs fn holding plan's stack log lock, so a check of its stops and round counts and the lines
   * that check allows land together; two sessions recording on one plan never count a round twice
   * or record past a stop. A lock wait that runs out refuses and records nothing.
   */
  private recordLocked(plan: string, fn: () => void): void {
    const log = stackLog(plan);
    withLogLock(log, (locked) => {
      if (!locked) fail(`Cannot take the lock of ${log}; nothing was recorded. Retry it.`);
      fn();
    });
  }

  /**
   * Claims root's stack (../skills/run-stack/plan-backed.md): the record approve requires, so an agent
   * outside autopilot that reaches wait-user cannot approve by mistake. The read and the append
   * hold the log's lock together, so a lock wait that runs out refuses and changes nothing; a
   * claim already recorded changes nothing. No check decides a claim's holder is gone.
   */
  autopilot(root: string): void {
    const log = this.claimLog(root, "autopilot");
    withLogLock(log, (locked) => {
      if (!locked) fail(`Cannot take the lock of ${log}; the claim is unchanged. Retry it.`);
      if (hasClaim(readBytes(log))) {
        this.o.out(`Autopilot already recorded in ${log}\n`);
        return;
      }
      try {
        appendLogLine(log, `${AUTOPILOT_LINE}\n`, true);
      } catch (e) {
        fail(`Cannot write ${log}: ${e instanceof Error ? e.message : String(e)}`);
      }
      this.o.out(`Autopilot recorded in ${log}\n`);
    });
  }

  /**
   * Removes the claim on root's stack, under the log's lock; a missing claim, or a lock wait that
   * runs out, refuses and changes nothing. Every claim row goes, so a row an older build wrote
   * under a different owner is not left behind.
   */
  release(root: string): void {
    const log = this.claimLog(root, "release");
    withLogLock(log, (locked) => {
      if (!locked) fail(`Cannot take the lock of ${log}; the claim is unchanged. Retry it.`);
      const text = readBytes(log);
      if (text === undefined || !hasClaim(text)) fail(`${log} holds no autopilot claim.`);
      const out = rowsOf(text)
        .filter((row) => !row.startsWith(AUTOPILOT_LINE))
        .map((row) => `${row}\n`)
        .join("");
      try {
        replaceBytes(log, out);
      } catch (e) {
        fail(`Cannot write ${log}: ${e instanceof Error ? e.message : String(e)}`);
      }
      this.o.out(`Autopilot claim released in ${log}\n`);
    });
  }

  /** Root's stack log, after checking root is the stack's root. */
  private claimLog(root: string, cmd: string): string {
    const parent = this.stacksOn(root);
    if (parent !== "") fail(`${root} stacks on ${parent}; ${cmd} takes the stack's root.`);
    return stackLog(root);
  }

  // ── check and next ───────────────────────────────────────────────────

  /**
   * The review-feature gate, without its parent-approval and stop checks, on each plan in the stack
   * still in planning, as design-feature hands it over; false when any plan blocks. An approved
   * plan whose review still holds is past design and frozen (../rules/plan-changes.md), so a
   * revision above it still checks; one that breaks the approval ratchet blocks, as in next.
   */
  check(root: string): boolean {
    let failed = false;
    for (const plan of this.stackPlans(root)) {
      this.noteApproval(plan);
      const status = this.lib.status(plan);
      const rank = statusRank(status);
      const frozen = this.lib.freezeReason(plan);
      if (frozen !== "") {
        failed = true;
        this.o.out(`BLOCK ${plan}\nIt is frozen: ${frozen}.\n`);
        continue;
      }
      if (rank !== undefined && rank >= 1 && rank <= 3) {
        if (this.lib.reviewState(plan) === "ready") {
          this.o.out(`SKIP ${plan} (${status})\n`);
          continue;
        }
        failed = true;
        this.o.out(
          `BLOCK ${plan}\nIt is ${status}, but its spec or a plan below it changed since its review; an approved plan is frozen. ${REOPEN_HINT}.\n`,
        );
        continue;
      }
      const res = gateIndexed("review-feature", plan, this.lib, true);
      if (res === undefined) {
        this.o.out(`PASS ${plan}\n`);
        continue;
      }
      failed = true;
      this.o.out(`BLOCK ${plan}\n${"block" in res ? res.block : res.postBlock}\n`);
    }
    return !failed;
  }

  /** The gate's reason for running skill on plan; "" when it passes. */
  gateReason(skill: string, plan: string): string {
    const res = gateIndexed(skill, plan, this.lib);
    return res === undefined ? "" : "block" in res ? res.block : res.postBlock;
  }

  /**
   * What the log holds of a plan's open review-code phase: the last needs-changes round and
   * reviewed SHA (whether the Branch tip still matches it or moved on), then any failed fixes;
   * "" for neither.
   */
  private repairReason(plan: string): string {
    const parts: string[] = [];
    const { round, limit } = this.lib.roundBudget(plan, "code-review");
    if (round !== 0) {
      // A pass or a reopen resets the round, so the last verdict here is needs-changes.
      const last = this.lib.logLines(plan).findLast((l) => l.startsWith("code-review "));
      const read = last?.slice(last.lastIndexOf(" ") + 1) ?? "-";
      const tip = this.lib.commitOf(`refs/heads/${this.lib.fieldOr(plan, "Branch")}`) ?? "-";
      const at = read.slice(0, 12);
      parts.push(
        read === tip
          ? `needs-changes (${round}/${limit}) at ${at}; repair, then re-review`
          : `round ${round + 1}/${limit}; Branch changed since needs-changes at ${at}`,
      );
    }
    const { count, limit: fixes, failure } = this.lib.fixBudget(plan);
    if (count !== 0) parts.push(`Failed fixes: ${count}/${fixes} ${b("—")} ${failure}`);
    return parts.join("; ");
  }

  /**
   * The next action for each plan in the stack, as "<plan> TAB <status> TAB <parent> TAB <action>
   * TAB <reason>" rows. A runnable phase is one its gate passes now, so next and the gates never
   * disagree. It also records an approval the user set by hand (noteApproval); `write` false
   * computes that approval without logging it, for tree.
   */
  next(root: string, emit: (row: string) => void, write = true): void {
    const plans = this.listedPlans(root);
    const all = plans.every((p) => this.lib.status(p) === "reviewed");
    const rows = { push: emit };
    for (const plan of plans) {
      const status = this.lib.status(plan);
      const parent = this.lib.parent(plan) ?? "";
      if (status === "published") {
        rows.push(`${plan}\tpublished\t${parent || "-"}\tdone\t-`);
        continue;
      }
      let pstatus = "";
      let prank: number | undefined = 3;
      if (parent !== "") {
        pstatus = this.lib.status(parent);
        prank = statusRank(pstatus);
      }
      const pr = prank ?? 0;
      const state = this.lib.reviewState(plan);
      if (state === undefined)
        fail(`Cannot hash ${plan}: a plan below it is missing or unreadable.`);
      let action = "";
      let skill = "";
      const pending = this.noteApproval(plan, write);
      const frozen =
        pending === "" ? this.lib.freezeReason(plan) : this.lib.freezeReason(plan, pending);
      let reason = this.stoppedWhy(plan);
      const { round, limit } = this.lib.roundBudget(plan, "review");
      const rounds = `${round}/${limit}`;
      let kind: string;
      const sr = statusRank(status);
      if (frozen !== "") {
        kind = "frozen";
        reason = frozen;
      } else if (reason !== "") kind = "stopped";
      else if (sr !== undefined && sr !== 0 && state === "stale") kind = "stale";
      else kind = status;
      const revise = "skills/design-feature/SKILL.md#5-revise-after-review";
      switch (kind) {
        case "frozen":
          action = "blocked";
          break;
        case "stopped":
          action = "stopped";
          break;
        case "stale":
          action = "blocked";
          reason = `its spec or a plan below it changed since its review; an approved plan is frozen. ${REOPEN_HINT}`;
          break;
        case "planning":
        case "needs-changes":
        case "ready":
          if (pr < 1) {
            action = "wait-parent";
            reason = `${parent} must be approved or auto-approved first`;
          } else if (state === "ready" && status === "ready") {
            action = "wait-user";
            reason = `review-feature ready (${rounds}); the user approves it, or autopilot auto-approves it`;
          } else if (state === "needs-changes") {
            action = "revise";
            reason = `review-feature needs-changes (${rounds}); revise it (${revise}), then review it again`;
          } else if (state === "ready" && status === "planning") {
            action = "revise";
            reason = `back in planning with its ready review still holding; revise it with the user's answers (${revise}), then review it again`;
          } else skill = "review-feature";
          break;
        case "approved":
        case "auto-approved":
        case "implemented":
          if (pr < 3) {
            action = "wait-parent";
            reason = `${parent} must be reviewed first`;
          } else skill = status !== "implemented" ? "execute-feature" : "review-code";
          break;
        case "reviewed":
          if (prank === undefined) {
            action = "blocked";
            reason = `${parent} has unknown status '${pstatus}'`;
          } else if (pr < 3) {
            action = "merge-forward";
            reason = `${parent} is '${pstatus}'; merge it forward into this plan (rules/plan-stacks.md#merge-forward), set Status: implemented, and review-code once ${parent} is reviewed`;
          } else if (parent !== "" && !this.lib.containsParentGreen(plan, parent)) {
            action = "merge-forward";
            reason = `its reviewed SHA does not contain ${parent}'s; merge it forward (rules/plan-stacks.md#merge-forward), set Status: implemented, and review-code`;
          } else if (plan === root && all) skill = "create-pr";
          else {
            action = "done";
            if (plan === root) reason = "the stack publishes once every plan is reviewed";
          }
          break;
        default:
          action = "blocked";
          reason = `unknown status '${status}'`;
      }
      if (skill !== "") {
        reason = this.gateReason(skill, plan);
        if (reason === "") action = skill;
        else {
          action = "blocked";
          reason = `${skill}: ${reason}`;
        }
        // The round this review-feature would be, once one was recorded.
        if (action === "review-feature" && round !== 0) reason = `round ${round + 1}/${limit}`;
        else if (action === "execute-feature" || action === "review-code")
          reason = this.repairReason(plan);
      }
      // One line per plan: a gate reason may span lines.
      reason = reason.replace(/[\n\t]/g, " ");
      rows.push(`${plan}\t${status || "-"}\t${parent || "-"}\t${action}\t${reason || "-"}`);
    }
  }

  /**
   * The one root plan of a stack directory; fails when it holds none, several, or an unreadable
   * 'Stacks On:' line.
   */
  rootIn(dir: string): string {
    for (const plan of globNames(dir, "pr", ".spec.md")) {
      if (!/^pr[1-9][0-9]*\.spec\.md$/.test(basename(plan))) continue;
      if (this.lib.parent(plan) === undefined) fail(`${plan} has an unreadable 'Stacks On:' line.`);
    }
    const roots = this.lib.rootPlans(`${dir}/pr1.spec.md`);
    if (roots.length !== 1)
      fail(
        roots.length === 0
          ? "holds no plan; a stack's root is its pr<N> without a 'Stacks On:' line."
          : "holds more than one plan without a 'Stacks On:' line; a directory holds one stack.",
      );
    return roots[0] as string;
  }

  /**
   * Every stack of one issue as next's rows under a header naming its directory, in versionCompare
   * order, writing nothing: next logs an approval the user set by hand, so tree computes it instead.
   * A broken directory goes to stderr as "<dir>: <reason>", the other stacks still print, and false
   * comes back for an exit code of 1. A directory counts only while its real path stays under
   * docs/plans, as canonicalPlan requires, so a link out of the repository is not a stack. A
   * direct-edit unit's directory, an edit.md without plans, is no stack either (../rules/edit.md).
   */
  tree(issue: string): boolean {
    const plans = this.lib.repoPlans;
    const name = (p: string): string => p.slice(plans.length + 1);
    const dirs = globNames(plans, "", "")
      .filter(
        (p) =>
          new RegExp(`^${issue}_[a-z0-9-]+$`).test(name(p)) &&
          isDir(p) &&
          realpathM(p, "/").startsWith(`${plans}/`) &&
          !(isFile(`${p}/edit.md`) && globNames(p, "pr", ".spec.md").length === 0),
      )
      .sort(versionCompare);
    let ok = true;
    for (const dir of dirs) {
      const rows: string[] = [];
      try {
        const root = this.rootIn(dir);
        this.lib.indexStack(root);
        this.next(root, (r) => rows.push(r), false);
      } catch (e) {
        ok = false;
        this.o.err(`${name(dir)}: ${e instanceof Exit ? stripNewlines(e.text) : String(e)}\n`);
        continue;
      }
      this.o.out(`${name(dir)}\n${treeView(rows, `${plans}/`)}`);
    }
    return ok;
  }
}

export const devStack: Command = (ctx) => {
  const o = new Output();
  return guard(o, () => {
    const argv = ctx.argv;
    const [cmd, arg = "", third, fourth] = argv;
    if (cmd === "--help" || cmd === "-h") {
      o.out(`${USAGE}\n`);
      return o.done();
    }
    const n = argv.length;
    const ok =
      n === 2 ||
      (n === 3 &&
        (cmd === "review" ||
          cmd === "code-review" ||
          cmd === "stop" ||
          cmd === "fix-failed" ||
          (cmd === "approve" && third === "--user") ||
          (cmd === "next" && (third === "--json" || third === "--tree")))) ||
      (n === 4 && cmd === "code-review" && third === "pass") ||
      (n >= 3 && cmd === "renumber");
    if (!ok && !(n === 3 && cmd === "doc-review")) usage();
    if (cmd === "doc-review") {
      const verdict = n === 3 ? (third as string) : usage();
      if (verdict !== "ready" && verdict !== "needs-changes") usage();
      docReview(ctx, o, arg, verdict);
      return o.done();
    }
    if (cmd === "doc-check") return o.done(docCheck(ctx, o, arg) ? 0 : 1);
    const root = mainRoot(ctx.cwd, ctx.env, o);
    const s = new Stack(root, ctx, o);
    const need3 = (): string => (n === 3 ? (third as string) : usage());
    switch (cmd) {
      case "stack": {
        const plan = s.requirePlan(arg);
        for (const p of s.listedPlans(plan)) o.out(`${p}\n`);
        // A renumber the process died in leaves a plan under a temporary name.
        let names: string[] = [];
        try {
          names = fs.readdirSync(P(dirname(plan)), { encoding: "latin1" });
        } catch {}
        for (const f of names.filter((n) => /^\.renumber-pr[0-9]+\.spec\.md$/.test(n)))
          o.err(
            `${f} is left from an interrupted renumber; restore it to its pr<N>.spec.md name.\n`,
          );
        break;
      }
      case "next": {
        const plan = s.requirePlan(arg);
        const view = third ?? "--json";
        const rows: string[] = [];
        s.next(plan, (r) => rows.push(r));
        const pre = `${s.lib.repoPlans}/`;
        o.out(view === "--tree" ? treeView(rows, pre) : jsonView(rows, pre));
        break;
      }
      case "tree":
        if (!/^#?[0-9]+$/.test(arg)) usage();
        return o.done(s.tree(arg.replace(/^#/, "")) ? 0 : 1);
      case "review": {
        const v = need3();
        s.review(s.requireLive(arg), v);
        break;
      }
      case "autopilot":
        s.autopilot(s.requireLive(arg));
        break;
      case "release":
        // The root is published once create-pr finishes, and run-stack releases after it.
        s.release(s.requirePlan(arg));
        break;
      case "approve":
        s.approve(s.requireLive(arg), third === "--user");
        break;
      case "code-review": {
        const v = third ?? usage();
        s.codeReview(s.requireLive(arg), v, fourth);
        break;
      }
      case "stop": {
        const v = need3();
        s.stop(s.requireLive(arg), v);
        break;
      }
      case "fix-failed": {
        const v = need3();
        s.fixFailed(s.requireLive(arg), v);
        break;
      }
      case "resume":
        s.resume(s.requireLive(arg));
        break;
      case "reopen":
        s.reopen(s.requireLive(arg));
        break;
      case "auto-reopen":
        s.autoReopen(s.requireLive(arg));
        break;
      case "renumber":
        s.renumber(s.requireLive(arg), argv.slice(2));
        break;
      case "drop":
        s.drop(s.requireLive(arg));
        break;
      case "check": {
        const plan = s.requireLive(arg);
        if (!s.lib.plansIgnored())
          fail(
            `Git does not ignore docs/plans in ${root}, so a plan could be committed. Add /docs/plans/ to the global excludes file (git config core.excludesFile) or to .git/info/exclude.`,
          );
        return o.done(s.check(plan) ? 0 : 1);
      }
      default:
        usage();
    }
    return o.done();
  });
};
