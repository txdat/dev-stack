// The protected-branch guard on a shell command before it runs (../rules/GIT.md#branches): a commit,
// merge, pull, cherry-pick, revert, or am while HEAD is a protected branch, or a push whose
// destination is one, is refused; a merge or pull from the branch's own upstream is a sync and
// passes. It reads the command's words, not the shell's result, so it is best effort: a command
// that names Git through a variable, an alias, a script, or a hook, and Base when its name is not
// protected by name, pass. Each segment is judged against the directory and HEAD it will see: a
// `cd` or a branch switch earlier in the command moves them, and once either is unknown the rest
// of the command is not checked. It fails open like the record guard: a Git call it cannot make
// lets the command run.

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

/** Integrating subcommands that commit onto HEAD's branch. */
const INTEGRATE = new Set(["merge", "pull", "cherry-pick", "revert", "am"]);
/** Options that end or skip an integration in progress without committing. */
const NO_COMMIT = new Set(["--abort", "--quit", "--skip", "-n", "--no-commit", "--dry-run"]);

/** `to` resolved from `from`, with `~` as HOME; undefined when the shell would decide it. */
const resolveDir = (to: string, from: string, ctx: GateCtx): string | undefined => {
  const home = ctx.env["HOME"] ?? "";
  const t = to === "~" ? home : to.startsWith("~/") && home !== "" ? `${home}${to.slice(1)}` : to;
  if (t === "" || t === "-" || /[$`*?~]/.test(t)) return undefined;
  return t.startsWith("/") ? t : `${from}/${t}`;
};

/** Whether `ref` names `head`'s upstream on a remote: `@{u}`, `<head>@{u}`, or `<remote>/<head>`. */
const isUpstream = (ref: string, head: string): boolean =>
  /^(?:[^@]*@\{(?:u|upstream)\})$/.test(ref) ||
  ref.replace(/^refs\/remotes\//, "").replace(/^[^/]+\//, "") === head;

const checkGit = (cmd: string, startDir: string, ctx: GateCtx, depth: number): void => {
  if (depth > 4) return;
  let dir = startDir;
  // HEAD's branch per directory once a segment switched it; "" for a detached HEAD.
  const switched = new Map<string, string>();
  for (const seg of segments(cmd)) {
    const inner = shellInnerCmd(seg.words);
    if (inner !== undefined) {
      checkGit(inner, dir, ctx, depth + 1);
      continue;
    }
    const words = commandWords(seg.words);
    const tool = words[0] ?? "";
    if (tool === "cd" || tool === "pushd") {
      const to = words.slice(1).find((w) => !w.startsWith("-") || w === "-") ?? "~";
      const next = resolveDir(to, dir, ctx);
      if (next === undefined) return;
      dir = next;
      continue;
    }
    if (tool === "popd") return;
    if (tool.slice(tool.lastIndexOf("/") + 1) !== "git") continue;
    let at: string | undefined = dir;
    let k = 1;
    while (k < words.length && (words[k] as string).startsWith("-")) {
      const opt = words[k] as string;
      if (opt === "-C") at = at === undefined ? at : resolveDir(words[k + 1] ?? "", at, ctx);
      k += GLOBAL_WITH_ARG.has(opt) ? 2 : 1;
    }
    if (at === undefined) return;
    const sub = words[k] ?? "";
    const args = words.slice(k + 1);
    const head = (): string => switched.get(at) ?? headBranch(at, ctx);
    if (sub === "switch" || sub === "checkout") {
      const create = args.findIndex((a) => /^-[cCbB]$|^--(?:create|force-create)$/.test(a));
      const detach = args.some((a) => a === "-d" || a === "--detach");
      const refs = args.filter((a) => !a.startsWith("-"));
      if (args.includes("--")) continue;
      if (create >= 0) {
        const name = args[create + 1] ?? "";
        if (name === "" || /[$`]/.test(name)) return;
        switched.set(at, name);
      } else if (detach) switched.set(at, "");
      else if (refs.length === 1 && sub === "switch") {
        if (/[$`]/.test(refs[0] as string)) return;
        switched.set(at, refs[0] as string);
      } else if (refs.length >= 1) {
        // checkout <branch> switches; checkout <path> does not. A ref it cannot tell ends the check.
        const r = refs[0] as string;
        if (/[$`]/.test(r)) return;
        const isBranch =
          git(["rev-parse", "--verify", "-q", `refs/heads/${r}`], { cwd: at, env: ctx.env })
            .code === 0;
        if (isBranch && refs.length === 1) switched.set(at, r);
        else if (!isBranch && refs.length === 1) {
          const isRef =
            git(["rev-parse", "--verify", "-q", `${r}^{commit}`], { cwd: at, env: ctx.env })
              .code === 0;
          if (isRef) switched.set(at, "");
        }
      }
      continue;
    }
    if (INTEGRATE.has(sub)) {
      if (args.some((a) => NO_COMMIT.has(a))) continue;
      const h = head();
      if (h === "" || !isProtectedBranch(h)) continue;
      const refs = args.filter((a) => !a.startsWith("-"));
      // A merge or pull from the branch's own upstream syncs it with the remote.
      // --continue finishes a merge whose source this command does not name.
      const sync = args.includes("--continue")
        ? false
        : sub === "merge"
          ? refs.every((r) => isUpstream(r, h))
          : sub === "pull" && refs.slice(1).every((r) => r.replace(/^refs\/heads\//, "") === h);
      if (!sync)
        block(
          refusal(
            `This ${sub === "pull" ? "pulls" : `runs git ${sub}`} onto ${h}, a protected branch`,
          ),
        );
      continue;
    }
    if (sub === "commit") {
      let dryRun = false;
      for (let i = 0; i < args.length; i++) {
        const a = args[i] as string;
        if (a === "--") break;
        if (COMMIT_WITH_ARG.has(a)) i++;
        else if (a === "--dry-run") dryRun = true;
      }
      if (dryRun) continue;
      const h = head();
      if (h !== "" && isProtectedBranch(h))
        block(refusal(`This commits onto ${h}, a protected branch`));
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
      const h = head();
      const specs = hasRepo ? positional : positional.slice(1);
      // --tags without a refspec pushes tags only.
      if (specs.length === 0 && hasTags) continue;
      const dsts = specs.length === 0 ? [h] : specs.map((s) => destination(s, h));
      const hit = dsts.find((d) => d !== "" && isProtectedBranch(d));
      if (hit !== undefined) block(refusal(`This pushes to ${hit}, a protected branch`));
    }
  }
};

/** Throws Block when a segment of `cmd` commits or integrates onto, or pushes to, a protected branch. */
export const gitGuard = (cmd: string, ctx: GateCtx): void => {
  checkGit(cmd, ctx.cwd, ctx, 0);
};
