// The record guard (../rules/plan-gate.md): resume, reopen, and approve --user are the user's,
// dev-stack and dev-check write the stack log, only the user (editing the plan or running
// dev-stack approve --user) sets `approved` and only dev-stack approve sets `auto-approved`
// (no unapproved plan reaches a later Status otherwise), and an approved plan's Status never
// returns to planning nor its spec changes; a runbook's or architecture document's Status and Spec
// lines and frozen body hold, and a runbook's log only grows after approval
// (../rules/documents.md#lifecycle), checked for edit tools only. An edit tool's call is simulated and
// refused before it lands. A shell command is read as words only for resume, reopen, and log
// writes; its plan writes are judged after it runs, against a snapshot. Anything it cannot read
// passes: it never gates a phase. It is a guardrail against an agent's mistakes and shortcuts, not
// a sandbox.
//
// This module judges edit tools' plan writes and dispatches the rest: guard-shell.ts (shell
// commands before they run), guard-snapshot.ts (after they run), guard-doc.ts (runbooks and
// architecture documents), and guard-simulate.ts (an edit's result).

import * as path from "node:path";
import { GUARDED_PATH } from "../hooks/commands.ts";
import { docKind, runbookOfLog } from "./doc.ts";
import { docGuard, runbookLogGuard } from "./guard-doc.ts";
import { LOG_BLOCK, shellGuard } from "./guard-shell.ts";
import { applyEdits, lf, NEW, OLD_LF, writeBytes } from "./guard-simulate.ts";
import { libFor } from "./guard-snapshot.ts";
import { block, type GateCtx, type HookInput, member, str } from "./hook-input.ts";
import { type PlanLib, statusRank } from "./plan-lib.ts";
import { basename, isFile, readBytes, realpathM } from "./sys.ts";

export { bashPostCheck, snapshotPlans } from "./guard-snapshot.ts";

/** `raw` with a leading `~/` read as home. */
const path0 = (raw: string, home: string): string =>
  raw.startsWith("~/") && home !== "" ? `${home}/${raw.slice(2)}` : raw;

const editGuard = (tool: string, input: HookInput, ctx: GateCtx): void => {
  const t = input["tool_input"];
  const rawPath = str(member(t, "file_path")) ?? "";
  if (rawPath === "") return;
  const home = ctx.env["HOME"] ?? "";
  const expanded = path0(rawPath, home);
  const lexical = path.posix.resolve(ctx.cwd, expanded);
  const real = realpathM(expanded, ctx.cwd);
  const kind = docKind(real) ?? docKind(lexical);
  if (kind !== undefined) {
    docGuard(kind, real, tool, t);
    return;
  }
  const rb = runbookOfLog(real) ?? runbookOfLog(lexical);
  if (rb !== undefined) {
    runbookLogGuard(rb, real, tool, t);
    return;
  }
  // A stack directory reached through a symlink resolves outside docs/plans; the path as named
  // still places it there, so the plan's own repository root is read from that.
  const PLAN_FILE = /^(\/.*)\/docs\/plans\/[0-9]+_[a-z0-9-]+\/[^/]+$/is;
  const m = PLAN_FILE.exec(real) ?? PLAN_FILE.exec(lexical);
  if (!m?.[1]) return;
  const name = basename(real);
  if (name === "log") block(LOG_BLOCK);
  if (!/^pr[1-9].*\.spec\.md$/s.test(name)) return;
  // The plan's own repository root serves: no Git call follows.
  const lib = libFor(m[1], ctx);
  let text: string | undefined;
  // The plan text the new one is compared with.
  let old = real;
  if (tool === "Write") {
    text = writeBytes(t);
  } else {
    if (!isFile(real)) return;
    const cur = readBytes(real);
    if (cur === undefined) return;
    text = applyEdits(cur, t);
    // Pi matches an edit against the file with its line breaks read as LF; pi/dev.ts sends such an
    // edit here where it cannot model Pi's result. Where only that matches, both sides are
    // compared with LF line breaks.
    if (text === undefined && cur.includes("\r")) {
      text = applyEdits(lf(cur), t, lf);
      lib.loadText(OLD_LF, lf(cur));
      old = OLD_LF;
    }
  }
  if (text === undefined) return;
  lib.loadText(NEW, text);
  // Raw Status values: a reviewed plan whose Tip comes later ranks reviewed.
  const newStatus = lib.fieldOr(NEW, "Status");
  const oldStatus = isFile(real) ? lib.fieldOr(old, "Status") : "";
  if (oldStatus === "published")
    block(`Plan ${real} is published; no phase resumes or edits it (rules/plan.md#sequence).`);
  if (newStatus === "published" && !publishable(lib, old, oldStatus))
    block(PUBLISH_BLOCK(real, oldStatus));
  if (newStatus === "approved" && oldStatus !== "approved")
    block(
      "Only the user sets 'Status: approved', with dev-stack.js approve --user (rules/plan.md#sequence); an edit tool cannot. Under autopilot, run-stack --auto-approve or autopilot-design runs dev-stack.js approve, which sets auto-approved.",
    );
  if (newStatus === "auto-approved" && oldStatus !== "auto-approved")
    block(
      "Only dev-stack.js approve sets 'Status: auto-approved', under run-stack --auto-approve or autopilot-design (rules/plan.md#sequence).",
    );
  const oldRank = statusRank(oldStatus);
  const newRank = statusRank(newStatus);
  if (!oldRank && (!isFile(real) || lib.approvedHash(real) === "")) {
    if (newRank)
      block(
        `Plan ${real} is '${oldStatus || "new"}'; it reaches '${newStatus}' only through approval: the user's 'Status: approved' or dev-stack.js approve (rules/plan.md#sequence).`,
      );
    return;
  }
  if (!newRank)
    block(
      `Plan ${real} is '${oldStatus}'; an approved plan's Status never returns to planning or to an unknown value. Leave it as it is: a change goes where rules/plan-changes.md says, or the user reopens it with dev-stack.js reopen, or autopilot reopens its own approval with dev-stack.js auto-reopen.`,
    );
  if (lib.spec(NEW) !== lib.spec(old) || lib.fieldOr(NEW, "Spec") !== lib.fieldOr(old, "Spec"))
    block(
      `Plan ${real} is '${oldStatus}' and frozen: after approval only its Status and Tip lines change. Leave it as it is: a change goes where rules/plan-changes.md says, or the user reopens it with dev-stack.js reopen, or autopilot reopens its own approval with dev-stack.js auto-reopen.`,
    );
};

/**
 * Whether a plan at `old`, whose Status is `status`, may become published: reviewed, with a logged
 * review-code pass at its Tip, as create-pr's gate requires before dev-publish.js sets it.
 */
const publishable = (lib: PlanLib, old: string, status: string): boolean =>
  status === "reviewed" && lib.passedAtTip(old);

const PUBLISH_BLOCK = (plan: string, status: string): string =>
  `Plan ${plan} is '${status || "new"}'; it becomes published only from reviewed with a logged review-code pass at its Tip, set by dev-publish.js under create-pr (rules/plan.md#sequence).`;

export { GUARDED_PATH };

/** Before a shell or edit call: throws Block when the call breaks the record. */
export const recordGuard = (tool: string, input: HookInput, ctx: GateCtx): void => {
  if (tool === "Bash") shellGuard(input, ctx);
  else editGuard(tool, input, ctx);
};
