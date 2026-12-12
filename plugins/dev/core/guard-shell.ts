// The record guard on a shell command before it runs (record-guard.ts): resume and reopen are the
// user's, and only dev-stack and dev-check write the stack log, both matched as text.

import * as fs from "node:fs";
import { fileURLToPath } from "node:url";
import { b, stripNewlines } from "./bytes.ts";
import { snapshotPlans } from "./guard-snapshot.ts";
import { block, type GateCtx, type HookInput, member, str } from "./hook-input.ts";
import { basename, dirname, P, realpathM } from "./sys.ts";

export const LOG_BLOCK =
  "The stack log is written only by dev-stack.js (review, code-review, approve, stop, fix-failed, and autopilot's claim, release, and auto-reopen) and dev-check.js red (a proof rerun); resume and reopen are the user's. Read it, never write it (rules/plan-gate.md).";

// ── shell commands, before they run ──────────────────────────────────

const SP = "[ \\t\\n\\v\\f\\r]";
const NSP = "[^ \\t\\n\\v\\f\\r]";

// dev-stack resume or reopen in command position: at the start, after a separator or newline, or
// after a runner such as bash, env, or bun run, and its single-token options, such as
// --config=x but not --config x; also dev-stack-command dev-stack-resume or -reopen, the same
// writes as the Claude Code module runs them. Either extension matches: the sources are .ts, the
// built plugin .js. A mention inside an argument, such as a grep pattern or a message, passes.
const FLAG_ARG = "(?:--require|-r|--import|--env-file|--cwd|-C|-u|-g|--rcfile|--init-file)";
const USER_RE = new RegExp(
  `(^|[;&|({]|\\n)${SP}*((?:bash|sh|zsh|dash|ksh)${SP}+(?:-${NSP}*${SP}+)*['"]?|(?:exec|env|command|sudo|time|nohup|node|bun|run|-${NSP}*)${SP}+|${FLAG_ARG}${SP}+${NSP}+${SP}+|[A-Za-z_][A-Za-z0-9_]*=${NSP}*${SP}+)*['"]?[^ \\t\\n\\v\\f\\r;&|'"]*(dev-stack(\\.(sh|ts|js))?['"]?${SP}+|dev-stack-command\\.(ts|js)['"]?${SP}+['"]?dev-stack-)['"]?(resume|reopen)['"]?([^A-Za-z0-9_-]|$)`,
);

// A stack log path under a repository's docs/plans (a worktree's log/ directory is not one): under
// plans/, or relative from a word's start (cd'd into docs/plans or a stack directory's parent);
// never followed by "/", as a log/ directory is.
const SLASH = "/+(?:\\./+)*";
const LOG_PATH = `plans${SLASH}[0-9]+_[a-z0-9-]+${SLASH}log`;
const REL_PATH = `((\\.\\./)*|\\./)?([^/ \\t\\n\\v\\f\\r'"]+${SLASH})?[0-9]+_[a-z0-9-]+${SLASH}log`;
const END = "([^A-Za-z0-9_./-]|$)";
const LOG_RE = new RegExp(`${LOG_PATH}${END}|(^|[ \\t\\n\\v\\f\\r'"=<>])${REL_PATH}${END}`);
const REDIR_RE = new RegExp(
  `[0-9]*(>>?\\|?|>&|&>>?)${SP}*['"]?([^ \\t\\n\\v\\f\\r'"]*${LOG_PATH}|${REL_PATH})${END}`,
);
const WRITE_RE = new RegExp(
  `(^|[^A-Za-z0-9_-])(tee|rm|mv|cp|truncate|dd|install|ln|perl|python3?|ruby|node|bun)(${SP}|$)|sed${SP}+(-[A-Za-z]+${SP}+)*-[A-Za-z]*i|sed${SP}+[^;&|\\n]*--in-place`,
);

/** `node <path>` in command position, the path's quote, and the path. */
const NODE_RE = new RegExp(
  `(^|[;&|(\\n])${SP}*node${SP}+(['"]?)([^ \\t\\n\\v\\f\\r;&|'"]*)\\2(?=[ \\t\\n\\v\\f\\r;&|)]|$)`,
  "g",
);
// The CLIs carry this module's own extension: .ts run from the sources, .js in the built plugin.
const EXT = import.meta.url.slice(import.meta.url.lastIndexOf("."));
const DEV_CLIS = new Set(
  [
    "dev-stack-command",
    "dev-stack",
    "dev-publish",
    "dev-check",
    "dev-utils",
    "dev-worktree",
    "handoff-path",
  ].map((n) => `${n}${EXT}`),
);

/**
 * Whether `path`, as a shell command names it from `cwd`, is one of this plugin's own dev CLIs: a
 * known name in the bin/ directory this module ships beside. A copy elsewhere, or a path the shell
 * would expand, is any other script.
 */
const isDevCli = (path: string, ctx: GateCtx): boolean => {
  const devLib = ctx.env["DEV_LIB"] ?? "";
  const expanded =
    devLib !== "" && /^\$(?:DEV_LIB|\{DEV_LIB\})\//.test(path)
      ? path.replace(/^\$(?:DEV_LIB|\{DEV_LIB\})/, devLib)
      : path;
  if (!DEV_CLIS.has(basename(expanded)) || /[$`*?[\\]/.test(expanded)) return false;
  const home = ctx.env["HOME"] ?? "";
  const named =
    expanded.startsWith("~/") && home !== "" ? `${home}/${expanded.slice(2)}` : expanded;
  if (named.startsWith("~")) return false;
  const real = (p: string): string => {
    try {
      return fs.realpathSync(P(p), { encoding: "latin1" });
    } catch {
      return "";
    }
  };
  const bin = real(b(fileURLToPath(new URL("../bin", import.meta.url))));
  return bin !== "" && real(realpathM(dirname(named), ctx.cwd)) === bin;
};

export const shellGuard = (input: HookInput, ctx: GateCtx): void => {
  const cmd = str(member(input["tool_input"], "command")) ?? "";
  const user = USER_RE.exec(cmd);
  if (user) {
    const verb = user[0].includes("reopen") ? "reopen" : "resume";
    block(
      `dev-stack.js ${verb} is the user's alone: it clears a stop, grants more rounds or fix attempts, or reopens an approved plan. Report the stop and what the user would decide (rules/plan-stops.md).`,
    );
  }
  // Redirections to /dev/null or another descriptor write nothing.
  const probe = stripNewlines(
    cmd
      .split("\n")
      .map((l) =>
        l.replace(new RegExp(`[0-9]*>>?${SP}*/dev/null`, "g"), "").replace(/[0-9]*>&[0-9-]/g, ""),
      )
      .join("\n"),
  );
  // The dev CLIs run under node write the log only through dev-stack or dev-check, so node in that
  // position is no writing tool; node -e, other scripts, and bun in any form still are.
  const tools = probe.replace(NODE_RE, (all, lead: string, _q, path: string) =>
    isDevCli(path, ctx) ? lead : all,
  );
  if (REDIR_RE.test(probe) || (LOG_RE.test(probe) && WRITE_RE.test(tools))) block(LOG_BLOCK);
  snapshotPlans(input, ctx);
};
