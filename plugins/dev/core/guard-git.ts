// The protected-branch guard on a shell command before it runs (../rules/GIT.md#branches): a commit
// while HEAD is a protected branch, or a push whose destination is one, is refused. It reads the
// command's words, not the shell's result, so it is best effort: a command that names Git through a
// variable, an alias, a script, or a hook, and Base when its name is not protected by name, pass.
// It fails open like the record guard: a Git call it cannot make lets the command run.

import { stripNewlines } from "./bytes.ts";
import { commandWords, segments, shellInnerCmd } from "./guard-shell.ts";
import { block, type GateCtx } from "./hook-input.ts";
import { isProtectedBranch } from "./plan-lib.ts";
import { git } from "./sys.ts";

/** Git's global options that take the next word as their value. */
const GLOBAL_WITH_ARG = new Set([
  "-C",
  "-c",
  "--git-dir",
  "--work-tree",
  "--namespace",
  "--exec-path",
]);
/** git commit options that take the next word as their value. */
const COMMIT_WITH_ARG = new Set([
  "-m",
  "--message",
  "-F",
  "--file",
  "-c",
  "--reedit-message",
  "-C",
  "--reuse-message",
  "--fixup",
  "--squash",
  "--author",
  "--date",
  "-t",
  "--template",
  "--cleanup",
  "-S",
  "--gpg-sign",
  "--trailer",
  "--pathspec-from-file",
]);
/** git push options that take the next word as their value. */
const PUSH_WITH_ARG = new Set(["-o", "--push-option", "--repo", "--receive-pack", "--exec"]);

const refusal = (what: string): string =>
  `${what}. A change reaches a protected branch only through a PR: create a branch, or the plan's worktree, and commit there (rules/GIT.md#branches).`;

/** The branch HEAD names in `dir`, or "" when detached or unreadable. */
const headBranch = (dir: string, ctx: GateCtx): string => {
  const r = git(["symbolic-ref", "--short", "-q", "HEAD"], { cwd: dir, env: ctx.env });
  return r.code === 0 ? stripNewlines(r.stdout) : "";
};

/** A push refspec's destination branch, with `HEAD` read as `head`; "" when it names none. */
const destination = (spec: string, head: string): string => {
  const s = spec.replace(/^\+/, "");
  const colon = s.lastIndexOf(":");
  let dst = colon < 0 ? s : s.slice(colon + 1);
  if (dst === "HEAD" || (colon < 0 && dst === "")) dst = head;
  return dst.replace(/^refs\/heads\//, "");
};

const checkGit = (cmd: string, startDir: string, ctx: GateCtx, depth: number): void => {
  if (depth > 4) return;
  let dir = startDir;
  for (const seg of segments(cmd)) {
    const inner = shellInnerCmd(seg.words);
    if (inner !== undefined) {
      checkGit(inner, dir, ctx, depth + 1);
      continue;
    }
    const words = commandWords(seg.words);
    const tool = words[0] ?? "";
    if (tool === "cd" || tool === "pushd") {
      const to = words.slice(1).find((w) => !w.startsWith("-")) ?? "";
      if (to !== "" && !/[$`*?~]/.test(to)) dir = to.startsWith("/") ? to : `${dir}/${to}`;
      continue;
    }
    if (tool.slice(tool.lastIndexOf("/") + 1) !== "git") continue;
    let at = dir;
    let k = 1;
    while (k < words.length && (words[k] as string).startsWith("-")) {
      const opt = words[k] as string;
      if (opt === "-C") {
        const to = words[k + 1] ?? "";
        at = to.startsWith("/") ? to : `${at}/${to}`;
      }
      k += GLOBAL_WITH_ARG.has(opt) ? 2 : 1;
    }
    const sub = words[k] ?? "";
    const args = words.slice(k + 1);
    if (sub === "commit") {
      let dryRun = false;
      for (let i = 0; i < args.length; i++) {
        const a = args[i] as string;
        if (a === "--") break;
        if (COMMIT_WITH_ARG.has(a)) i++;
        else if (a === "--dry-run") dryRun = true;
      }
      if (dryRun) continue;
      const head = headBranch(at, ctx);
      if (head !== "" && isProtectedBranch(head))
        block(refusal(`This commits onto ${head}, a protected branch`));
    } else if (sub === "push") {
      let dryRun = false;
      let allBranches = false;
      let hasTags = false;
      let hasRepo = false;
      let afterDashDash = false;
      const positional: string[] = [];
      for (let i = 0; i < args.length; i++) {
        const a = args[i] as string;
        if (afterDashDash) {
          positional.push(a);
          continue;
        }
        if (a === "--") {
          afterDashDash = true;
          continue;
        }
        if (a === "--repo") {
          hasRepo = true;
          i++;
          continue;
        }
        if (a.startsWith("--repo=")) {
          hasRepo = true;
          continue;
        }
        if (PUSH_WITH_ARG.has(a)) i++;
        else if (a === "--dry-run" || a === "-n") dryRun = true;
        else if (a === "--all" || a === "--branches" || a === "--mirror") allBranches = true;
        else if (a === "--tags") hasTags = true;
        else if (!a.startsWith("-")) positional.push(a);
      }
      if (dryRun) continue;
      if (allBranches) block(refusal("This pushes every branch, protected ones included"));
      const head = headBranch(at, ctx);
      const specs = hasRepo ? positional : positional.slice(1);
      // --tags without a refspec pushes tags only.
      if (specs.length === 0 && hasTags) continue;
      const dsts = specs.length === 0 ? [head] : specs.map((s) => destination(s, head));
      const hit = dsts.find((d) => d !== "" && isProtectedBranch(d));
      if (hit !== undefined) block(refusal(`This pushes to ${hit}, a protected branch`));
    }
  }
};

/** Throws Block when a segment of `cmd` commits onto or pushes to a protected branch. */
export const gitGuard = (cmd: string, ctx: GateCtx): void => {
  checkGit(cmd, ctx.cwd, ctx, 0);
};
