// The protected-branch guard on a shell command before it runs (../rules/GIT.md#branches): a commit,
// merge, pull, cherry-pick, revert, or am while HEAD is a protected branch, or a push whose
// destination is one, is refused; a merge or pull from a remote branch named like HEAD's is a sync and
// passes. It reads the command's words, not the shell's result, so it is best effort: a command
// that names Git through a variable, an alias, a script, or a hook, and Base when its name is not
// protected by name, pass. Each segment is judged against the directory and HEAD it will see: a
// `cd` or a branch switch earlier in the command moves them. Once either is unknown, later checks
// that read HEAD are skipped; a push that names a protected destination is still refused. It fails
// open like the record guard: a Git call it cannot make lets the command run.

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
const NO_COMMIT = new Set(["--abort", "--quit", "--skip", "--no-commit", "--dry-run"]);
/** Integration options that take the next word as their value. */
const INTEGRATE_WITH_ARG = new Set([
  "-m",
  "-F",
  "--file",
  "-s",
  "--strategy",
  "-X",
  "--strategy-option",
  "--into-name",
  "--cleanup",
  "--depth",
  "--deepen",
  "--shallow-since",
  "--shallow-exclude",
  "--upload-pack",
  "-j",
  "--jobs",
  "-o",
  "--server-option",
  "--negotiation-tip",
]);

/** `to` resolved from `from`, with `~` as HOME; undefined when the shell would decide it. */
const resolveDir = (to: string, from: string, ctx: GateCtx): string | undefined => {
  const home = ctx.env["HOME"] ?? "";
  const t = to === "~" ? home : to.startsWith("~/") && home !== "" ? `${home}${to.slice(1)}` : to;
  if (t === "" || t === "-" || /[$`*?~]/.test(t)) return undefined;
  return t.startsWith("/") ? t : `${from}/${t}`;
};

/** Whether `ref` resolves in `dir` to `head` on one of its remotes, as `origin/<head>` or `@{u}` may. */
const isRemoteOf = (ref: string, head: string, dir: string, ctx: GateCtx): boolean => {
  const r = git(["rev-parse", "--symbolic-full-name", ref], { cwd: dir, env: ctx.env });
  const full = stripNewlines(r.stdout);
  if (r.code !== 0 || !full.endsWith(`/${head}`)) return false;
  const remote = full.slice(0, -head.length - 1).replace(/^refs\/remotes\//, "");
  if (remote === full.slice(0, -head.length - 1)) return false;
  const remotes = git(["remote"], { cwd: dir, env: ctx.env });
  return remotes.code === 0 && remotes.stdout.split("\n").includes(remote);
};

const checkGit = (cmd: string, startDir: string | undefined, ctx: GateCtx, depth: number): void => {
  if (depth > 4) return;
  // undefined once the shell, not the command's words, decides the directory.
  let dir = startDir;
  // HEAD's branch per directory once a segment switched it: "" for a detached HEAD, undefined when
  // unknown. A checkout is resolved only when a later check reads HEAD.
  const switched = new Map<string, () => string | undefined>();
  for (const seg of segments(cmd)) {
    const inner = shellInnerCmd(seg.words);
    if (inner !== undefined) {
      checkGit(inner, dir, ctx, depth + 1);
      continue;
    }
    const words = commandWords(seg.words);
    const tool = words[0] ?? "";
    if (tool === "cd" || tool === "pushd") {
      const to = words.slice(1).find((w) => !w.startsWith("-") || w === "-");
      // pushd without a directory swaps the top two entries of the directory stack.
      dir =
        dir === undefined || (to === undefined && tool === "pushd")
          ? undefined
          : resolveDir(to ?? "~", dir, ctx);
      continue;
    }
    if (tool === "popd") {
      dir = undefined;
      continue;
    }
    if (tool.slice(tool.lastIndexOf("/") + 1) !== "git") continue;
    let at = dir;
    let k = 1;
    while (k < words.length && (words[k] as string).startsWith("-")) {
      const opt = words[k] as string;
      if (opt === "-C") at = at === undefined ? at : resolveDir(words[k + 1] ?? "", at, ctx);
      k += GLOBAL_WITH_ARG.has(opt) ? 2 : 1;
    }
    const sub = words[k] ?? "";
    const args = words.slice(k + 1);
    const head = (): string | undefined => {
      if (at === undefined) return undefined;
      const s = switched.get(at);
      return s === undefined ? headBranch(at, ctx) : s();
    };
    if (sub === "switch" || sub === "checkout") {
      if (at === undefined || args.includes("--")) continue;
      const where = at;
      const prev = switched.get(where);
      const set = (to: () => string | undefined): void => {
        let v: { to: string | undefined } | undefined;
        switched.set(where, () => {
          v ??= { to: to() };
          return v.to;
        });
      };
      const known = (name: string): string | undefined => (/[$`]/.test(name) ? undefined : name);
      let created: string | undefined;
      let detach = false;
      const refs: string[] = [];
      for (let i = 0; i < args.length; i++) {
        const a = args[i] as string;
        const attached = /^(?:-[cCbB]|--(?:create|force-create|orphan)=)(.+)$/.exec(a);
        if (/^-[cCbB]$|^--(?:create|force-create|orphan)$/.test(a)) created = args[++i] ?? "";
        else if (attached !== null) created = attached[1] as string;
        else if (a === "-d" || a === "--detach") detach = true;
        else if (a === "-" || !a.startsWith("-")) refs.push(a);
      }
      const track = args.some((a) => a === "-t" || a === "--track");
      if (created !== undefined) set(() => (created === "" ? undefined : known(created)));
      else if (detach) set(() => "");
      else if (refs.length !== 1) continue;
      else if (refs[0] === "-") set(() => undefined);
      else if (track)
        set(() => known((refs[0] as string).replace(/^(?:refs\/remotes\/)?[^/]+\//, "")));
      else if (sub === "switch") set(() => known(refs[0] as string));
      else {
        // checkout <branch> switches; checkout <commit> detaches; checkout <path> keeps HEAD.
        const r = refs[0] as string;
        set(() => {
          if (known(r) === undefined) return undefined;
          const ok = (ref: string): boolean =>
            git(["rev-parse", "--verify", "-q", ref], { cwd: where, env: ctx.env }).code === 0;
          if (ok(`refs/heads/${r}`)) return r;
          if (ok(`${r}^{commit}`)) return "";
          return prev === undefined ? headBranch(where, ctx) : prev();
        });
      }
      continue;
    }
    if (INTEGRATE.has(sub)) {
      if (args.some((a) => NO_COMMIT.has(a))) continue;
      // -n is --no-commit only for cherry-pick and revert; merge and pull read it as --no-stat.
      if ((sub === "cherry-pick" || sub === "revert") && args.includes("-n")) continue;
      const h = head();
      if (h === undefined || h === "" || !isProtectedBranch(h)) continue;
      const refs: string[] = [];
      for (let i = 0; i < args.length; i++) {
        const a = args[i] as string;
        if (INTEGRATE_WITH_ARG.has(a)) i++;
        else if (!a.startsWith("-")) refs.push(a);
      }
      // A merge or pull from a remote branch named like HEAD's syncs it with the remote.
      // --continue finishes a merge whose source this command does not name.
      const sync =
        !args.includes("--continue") &&
        (sub === "merge"
          ? (refs.length === 0 ? ["@{u}"] : refs).every((r) => isRemoteOf(r, h, at as string, ctx))
          : sub === "pull" &&
            (refs.length <= 1
              ? isRemoteOf("@{u}", h, at as string, ctx)
              : refs.slice(1).every((r) => r.replace(/^refs\/heads\//, "") === h)));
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
      if (h !== undefined && h !== "" && isProtectedBranch(h))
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
      const h = head() ?? "";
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
