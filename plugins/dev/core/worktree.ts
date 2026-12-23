// Main-agent-only worktree setup and cleanup, except that a reviewer may run scratch-diff on its
// scratch; never edits, copies, or removes a plan.

import * as fs from "node:fs";
import * as os from "node:os";
import { b, byteCompare, stripNewlines } from "./bytes.ts";
import { type Command, fail, guard, Output, sh } from "./cli.ts";
import { isProtectedBranch, PlanLib, PROTECTED_LABEL } from "./plan-lib.ts";
import {
  basename,
  type Env,
  exists,
  git,
  isDir,
  isFile,
  isLink,
  nonEmpty,
  P,
  readBytes,
  realpathM,
  writeBytes,
} from "./sys.ts";
import { mainRoot } from "./utils.ts";

const USAGE = [
  "Usage: dev-worktree.js create <slug> <branch> <parent>",
  "       dev-worktree.js link-deps <worktree> [dependency-path ...]",
  "       dev-worktree.js isolate-dep <worktree> <dependency-path>",
  "       dev-worktree.js remove <worktree> [--ignored-checked]",
  "       dev-worktree.js scratch <name> <ref> [patch ...]",
  "       dev-worktree.js scratch-diff <scratch> [-- <path> ...]",
  "       dev-worktree.js scratch-remove <scratch>",
  "       dev-worktree.js scratch-name <plan> <round> [fix|v|v<k>|f<k>]",
  "create makes <repo>-<slug> under $AI_WORKTREES_ROOT, or $HOME/wt, on <branch> from <parent>,",
  "or on <branch> as it is when it exists, links dependencies as link-deps does by default, and prints the new path.",
  "When linking fails, it removes the worktree, and <branch> if it made it.",
  "link-deps defaults to node_modules vendor .venv venv Pods at the root and beside each tracked manifest",
  "(package.json, composer.json, Gemfile, pyproject.toml, requirements.txt, Pipfile, Podfile).",
  "A dependency is a path of directory names inside the worktree. Existing local content is preserved.",
  "remove takes only an unlocked worktree under <worktrees root> outside scratch; it first lists any ignored content",
  "and exits 4 until rerun with --ignored-checked, since removal deletes it; then it unlinks link-deps links, deletes",
  "a clean worktree, then its local branch only when origin/<branch> has the same tip and no plan names it as Base,",
  'and prints "deleted <branch>" or "kept <branch>", with the reason for keeping on stderr.',
  "scratch makes a detached <repo>-<name> under <worktrees root>/scratch at <ref>, applies the patches three-way",
  "(removing it if one fails), links dependencies, and prints its path. scratch-diff prints the changes since <ref>,",
  "new unignored files included, as a patch limited to the paths given; it omits dependency links, isolated",
  "dependencies (default link-deps names <ref> does not track, including ones a patch created), and submodule changes.",
  "A ref resolves where the command runs. scratch-remove deletes the scratch, never a link target.",
  "scratch-name prints a review-code round's scratch name, <issue>_<slug>-pr<N>-r<round>[-<kind>], for scratch.",
  "Scratch commands refuse other worktrees; run them from inside the repository or a worktree, not a dependency link.",
  "Requires the owning phase authorization; does not approve a plan or install dependencies.",
  "Exit: 0 ok, 1 failure, 2 usage, 4 confirmation needed (remove).",
].join("\n");

/** A plan's path as `<issue>_<slug>/pr<N>.spec.md`, however it is reached. */
const PLAN_PATH = /(?:^|\/)([0-9]+_[a-z0-9-]+)\/pr([1-9][0-9]*)\.spec\.md$/;

/** The scratch kinds of a review-code round (../rules/plan-review-scratch.md); "" is the round's own. */
const SCRATCH_KIND = /^(|fix|v|v[1-9][0-9]*|f[1-9][0-9]*)$/;

const DEFAULT_DEPS = ["node_modules", "vendor", ".venv", "venv", "Pods"];

/** Manifests beside which a project keeps its installed dependencies. */
const MANIFESTS = [
  "package.json",
  "composer.json",
  "Gemfile",
  "pyproject.toml",
  "requirements.txt",
  "Pipfile",
  "Podfile",
];

/**
 * Where tree can hold an installed dependency directory, as paths relative to it: each
 * DEFAULT_DEPS name at the root and beside each manifest tree tracks, whose directory tree has. A
 * monorepo keeps them per project, such as `api/node_modules`. Callers keep the ones whose source
 * has them.
 */
export const dependencyPaths = (tree: string, env: Env): string[] => {
  const parents = new Set<string>([""]);
  const r = git(["ls-files", "-z", "--", ...MANIFESTS.map((m) => `:(glob)**/${m}`)], {
    cwd: tree,
    env,
  });
  if (r.code === 0)
    for (const f of r.stdout.split("\0")) {
      const dirs = f.split("/").slice(0, -1);
      if (dirs.length === 0 || dirs.some((d) => DEFAULT_DEPS.includes(d))) continue;
      const dir = dirs.join("/");
      if (realParents(tree, `${dir}/x`)) parents.add(dir);
    }
  return [...parents]
    .sort(byteCompare)
    .flatMap((p) => DEFAULT_DEPS.map((d) => (p === "" ? d : `${p}/${d}`)));
};

const validName = (name: string): void => {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(name) && !/^\.[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(name))
    fail(`Invalid directory name: ${name}`);
};

/** A dependency path relative to a worktree: valid names joined by `/`, so never `..`. */
const validPath = (path: string): void => {
  for (const name of path.split("/")) validName(name === "" ? path : name);
};

/**
 * Whether each directory above path inside tree is a real directory, never a link, so writing
 * path cannot reach through a dependency link into the main root.
 */
export const realParents = (tree: string, path: string): boolean => {
  const names = path.split("/").slice(0, -1);
  for (let i = 1; i <= names.length; i++) {
    const dir = `${tree}/${names.slice(0, i).join("/")}`;
    if (isLink(dir) || !isDir(dir)) return false;
  }
  return true;
};

export const devWorktree: Command = (ctx) => {
  const o = new Output();
  return guard(o, () => {
    const argv = ctx.argv;
    if (argv[0] === "--help" || argv[0] === "-h") {
      o.out(`${USAGE}\n`);
      return o.done();
    }
    if (argv.length === 0) {
      o.err(`${USAGE}\n`);
      return o.done(2);
    }
    const MAIN = mainRoot(ctx.cwd, ctx.env, o);
    const lib = new PlanLib(MAIN, ctx);
    const SCRATCH = realpathM(`${lib.worktreesRoot}/scratch`, ctx.cwd);
    const env = ctx.env;
    const abs = (p: string): string => (p.startsWith("/") ? p : `${ctx.cwd}/${p}`);

    const registered = (requested: string): string => {
      if (requested === "" || !isDir(abs(requested)))
        fail(`Worktree directory does not exist: ${requested}`);
      const wt = realpathM(requested, ctx.cwd);
      if (wt === MAIN) fail("Dependency operations may not target the main working tree.");
      const listing = stripNewlines(
        sh(o, ["git", "-C", MAIN, "worktree", "list", "--porcelain"], { env, stdout: "keep" })
          .stdout,
      );
      if (!listing.startsWith(`worktree ${wt}\n`) && !listing.includes(`\nworktree ${wt}\n`))
        fail("Target is not a registered worktree.");
      return wt;
    };

    /** The Base every plan in the main root's docs/plans records. */
    const planBases = (): Set<string> => {
      const bases = new Set<string>();
      const read = (d: string): string[] => {
        try {
          return fs.readdirSync(P(d), { encoding: "latin1" });
        } catch {
          return [];
        }
      };
      for (const stack of read(lib.repoPlans))
        for (const f of read(`${lib.repoPlans}/${stack}`))
          if (/^pr[1-9][0-9]*\.spec\.md$/.test(f)) {
            const base = lib.fieldOr(`${lib.repoPlans}/${stack}/${f}`, "Base");
            if (base !== "") bases.add(base);
          }
      return bases;
    };

    /** Whether `wt`'s registration in `git worktree list --porcelain` is locked. */
    const isLocked = (wt: string): boolean => {
      const listing = sh(o, ["git", "-C", MAIN, "worktree", "list", "--porcelain"], {
        env,
        stdout: "keep",
      }).stdout;
      const block = listing.split("\n\n").find((e) => e.startsWith(`worktree ${wt}\n`)) ?? "";
      return /(^|\n)locked( |$|\n)/.test(block);
    };

    const linkDeps = (worktree: string, names: readonly string[]): void => {
      for (const d of names) {
        validPath(d);
        if (!realParents(worktree, d)) fail(`A directory above ${d} is missing or a link.`);
      }
      const deps = names.length > 0 ? names : dependencyPaths(worktree, env);
      for (const d of deps)
        if (
          isDir(`${MAIN}/${d}`) &&
          realParents(worktree, d) &&
          !exists(`${worktree}/${d}`) &&
          !isLink(`${worktree}/${d}`)
        )
          try {
            fs.symlinkSync(P(`${MAIN}/${d}`), P(`${worktree}/${d}`));
          } catch (e) {
            fail(`Cannot link ${d}: ${e instanceof Error ? b(e.message) : String(e)}`);
          }
    };

    /** Runs fill on the worktree just added at dest; when it throws, removes dest so a rerun can add it. */
    const orRemove = (dest: string, subcommand: string, fill: () => void): void => {
      try {
        fill();
      } catch (e) {
        const removed = git(["-C", MAIN, "worktree", "remove", "--force", dest], { env });
        o.err(
          removed.code === 0
            ? `Removed ${dest}.\n`
            : `Could not remove ${dest}: ${stripNewlines(removed.stderr) || `exit ${removed.code}`}; remove it with dev-worktree.js ${subcommand}.\n`,
        );
        throw e;
      }
    };

    const depLinks = (worktree: string): string[] => {
      let names: string[];
      try {
        names = fs.readdirSync(P(worktree), { encoding: "latin1" });
      } catch {
        return [];
      }
      const plain = names.filter((n) => !n.startsWith(".")).sort(byteCompare);
      const dot = names.filter((n) => /^\.[^.]/.test(n)).sort(byteCompare);
      // Nested links: the default places, and any other untracked path link-deps was given.
      const nested = dependencyPaths(worktree, env).filter((d) => d.includes("/"));
      const st = git(
        ["status", "--porcelain", "-z", "--ignored=matching", "--untracked-files=all"],
        {
          cwd: worktree,
          env,
        },
      );
      if (st.code === 0)
        for (const e of st.stdout.split("\0"))
          if (/^(\?\?|!!) [^/]+\/./.test(e)) nested.push(e.slice(3));
      return [...new Set([...plain, ...dot, ...nested])].filter((n) => {
        const e = `${worktree}/${n}`;
        if (!isLink(e)) return false;
        try {
          return fs.readlinkSync(P(e), { encoding: "latin1" }) === `${MAIN}/${n}`;
        } catch {
          return false;
        }
      });
    };

    const scratchWorktree = (requested: string): { wt: string; base: string } => {
      const wt = registered(requested);
      if (!wt.startsWith(`${SCRATCH}/`)) fail(`Not a scratch worktree: ${wt}`);
      const gitDir = stripNewlines(
        sh(o, ["git", "-C", wt, "rev-parse", "--absolute-git-dir"], { env, stdout: "keep" }).stdout,
      );
      const baseFile = `${gitDir}/scratch-base`;
      if (!isFile(baseFile)) fail(`Scratch worktree has no recorded base: ${wt}`);
      return { wt, base: stripNewlines(readBytes(baseFile) ?? "") };
    };

    const n = argv.length;
    switch (argv[0]) {
      case "create": {
        if (n !== 4) fail("create takes slug, branch, and parent.", 2);
        const [, slug = "", branch = "", parent = ""] = argv;
        validName(slug);
        const fmt = git(["check-ref-format", "--branch", branch], { cwd: MAIN, env });
        o.err(fmt.stderr);
        if (fmt.code !== 0) fail(`Invalid branch name: ${branch}`);
        const normalized = stripNewlines(fmt.stdout);
        if (normalized !== branch || /^refs\//i.test(normalized))
          fail(`Branch name must be a plain branch name, not '${branch}'.`);
        if (isProtectedBranch(normalized))
          fail(
            `Branch ${normalized} is a protected branch (${PROTECTED_LABEL}); name the worktree's branch another way (rules/GIT.md#branches).`,
          );
        if (parent === "") fail("An explicit parent is required.");
        if (
          git(["rev-parse", "--verify", "--quiet", "--end-of-options", `${parent}^{commit}`], {
            cwd: MAIN,
            env,
          }).code !== 0
        )
          fail(`Parent does not resolve: ${parent}`);
        const dest = realpathM(lib.worktreePath(slug), ctx.cwd);
        if (`${dest}/`.startsWith(`${MAIN}/`))
          fail("Worktrees must be outside the main working tree.");
        if (exists(dest) || isLink(dest)) fail(`Destination already exists: ${dest}`);
        // A plan whose worktree went missing gets it back on its existing branch; prune drops the
        // registration a deleted directory leaves behind.
        sh(o, ["git", "-C", MAIN, "worktree", "prune"], { env });
        const reattach =
          git(["show-ref", "--verify", "-q", `refs/heads/${branch}`], { cwd: MAIN, env }).code ===
          0;
        if (reattach)
          sh(o, ["git", "-C", MAIN, "worktree", "add", "--end-of-options", dest, branch], {
            env,
            stdout: "err",
          });
        else
          sh(
            o,
            ["git", "-C", MAIN, "worktree", "add", "-b", branch, "--end-of-options", dest, parent],
            {
              env,
              stdout: "err",
            },
          );
        try {
          orRemove(dest, "remove", () => linkDeps(dest, []));
        } catch (e) {
          // A later create would reattach a new branch left behind at this parent. Git refuses to
          // delete it while a worktree that could not be removed still has it checked out.
          if (!reattach && git(["branch", "-D", branch], { cwd: MAIN, env }).code !== 0)
            o.err(`Branch ${branch} is left; delete it once the worktree is removed.\n`);
          throw e;
        }
        o.out(`${dest}\n`);
        return o.done();
      }
      case "link-deps": {
        if (n < 2) fail("link-deps requires a registered worktree.", 2);
        linkDeps(registered(argv[1] as string), argv.slice(2));
        return o.done();
      }
      case "isolate-dep": {
        if (n !== 3) fail("isolate-dep requires a registered worktree and a dependency path.", 2);
        const wt = registered(argv[1] as string);
        validPath(argv[2] as string);
        if (!realParents(wt, argv[2] as string))
          fail(`A directory above ${argv[2]} is missing or a link.`);
        const dep = `${wt}/${argv[2]}`;
        // Unlink only the directory entry; never traverse into the shared target.
        if (isLink(dep)) fs.unlinkSync(P(dep));
        else if (exists(dep) && !isDir(dep)) fail(`Dependency path is not a directory: ${dep}`);
        fs.mkdirSync(P(dep), { recursive: true });
        if (!isDir(dep) || isLink(dep)) fail("Dependency isolation failed.");
        return o.done();
      }
      case "remove": {
        if (!(n === 2 || (n === 3 && argv[2] === "--ignored-checked")))
          fail("remove requires a registered worktree and optional --ignored-checked.", 2);
        const wt = registered(argv[1] as string);
        // Only a worktree create made is this command's to remove; a scratch has scratch-remove.
        const root = realpathM(lib.worktreesRoot, ctx.cwd);
        if (!wt.startsWith(`${root}/`) || wt.startsWith(`${root}/scratch/`))
          fail(
            `${wt} is not a plan worktree under ${root}; dev-worktree.js create did not make it, so it stays. Report it instead.`,
          );
        // A locked worktree refuses removal; checked before the links go, so a refusal keeps them.
        if (isLocked(wt))
          fail(`Worktree is locked: ${wt}. Unlock it with git worktree unlock, or report it.`);
        const head = git(["symbolic-ref", "--quiet", "--short", "HEAD"], { cwd: wt, env });
        o.err(head.stderr);
        if (head.code !== 0) fail("Worktree HEAD is detached; its branch cannot be identified.");
        const branch = stripNewlines(head.stdout);
        // Dependency links are neither changes nor ignored content: removal unlinks them, and their
        // main-root targets stay. This command's own checks run before the unlink, so their refusal keeps them.
        const links = depLinks(wt);
        const linked = new Set(links);
        const statusOf = (args: string[]): string[] => {
          // Unquoted, so a path matches its link whatever bytes it holds.
          const r = git(["status", "--porcelain", "-z", ...args], { cwd: wt, env });
          o.err(r.stderr);
          if (r.code !== 0) fail(`Cannot read the status of ${wt}.`);
          return r.stdout.split("\0").filter((l) => l !== "" && !linked.has(l.slice(3)));
        };
        if (statusOf(["--untracked-files=all"]).length !== 0)
          fail(`Worktree has uncommitted or untracked changes: ${wt}`);
        // Removal deletes ignored content unseen, so it is shown first for the caller to check for
        // unrelated files.
        if (n === 2) {
          const ignored = statusOf(["--ignored", "--untracked-files=normal"])
            .filter((l) => l.startsWith("!! "))
            .map((l) => l.slice(3));
          if (ignored.length !== 0) {
            o.out(`IGNORED in ${wt}:\n${ignored.join("\n")}\n`);
            fail(
              `Check the ignored content above for unrelated files, then rerun: dev-worktree.js remove ${wt} --ignored-checked`,
              4,
            );
          }
        }
        const unlinked: string[] = [];
        try {
          for (const e of links) {
            fs.unlinkSync(P(`${wt}/${e}`));
            unlinked.push(e);
          }
          sh(o, ["git", "-C", MAIN, "worktree", "remove", wt], { env, stdout: "err" });
        } catch (e) {
          for (const link of unlinked)
            try {
              if (isDir(`${MAIN}/${link}`) && !exists(`${wt}/${link}`) && !isLink(`${wt}/${link}`))
                fs.symlinkSync(P(`${MAIN}/${link}`), P(`${wt}/${link}`));
            } catch {}
          throw e;
        }
        // Delete the branch only when a fresh fetch shows origin at the same tip, so no unpushed
        // commit is lost. A failed fetch keeps it rather than trusting a stale tracking ref.
        const fetched = git(
          ["fetch", "--quiet", "origin", `+refs/heads/${branch}:refs/remotes/origin/${branch}`],
          {
            cwd: MAIN,
            env,
          },
        );
        if (fetched.code !== 0) {
          o.err(fetched.stderr);
          o.err(
            `Cannot fetch origin/${branch} (never pushed, deleted on origin, or origin unreachable); keeping the branch.\n`,
          );
          o.out(`kept ${branch}\n`);
          return o.done();
        }
        const local = git(["rev-parse", "--verify", `refs/heads/${branch}`], { cwd: MAIN, env });
        const remote = git(["rev-parse", "--verify", `refs/remotes/origin/${branch}`], {
          cwd: MAIN,
          env,
        });
        o.err(local.stderr + remote.stderr);
        if (
          local.code !== 0 ||
          remote.code !== 0 ||
          stripNewlines(local.stdout) !== stripNewlines(remote.stdout)
        ) {
          o.err(`Local ${branch} differs from origin/${branch}; keeping the branch.\n`);
          o.out(`kept ${branch}\n`);
          return o.done();
        }
        if (planBases().has(branch)) {
          o.err(`Branch ${branch} is a plan's Base; keeping the branch.\n`);
          o.out(`kept ${branch}\n`);
          return o.done();
        }
        if (isProtectedBranch(branch)) {
          o.err(
            `Branch ${branch} is a protected branch (${PROTECTED_LABEL}); keeping the branch.\n`,
          );
          o.out(`kept ${branch}\n`);
          return o.done();
        }
        sh(o, ["git", "-C", MAIN, "branch", "-D", "--end-of-options", branch], {
          env,
          stdout: "err",
        });
        o.out(`deleted ${branch}\n`);
        return o.done();
      }
      case "scratch": {
        if (n < 3) fail("scratch requires a name, a ref, and optional patches.", 2);
        const [, name = "", ref = "", ...patchArgs] = argv;
        validName(name);
        // Resolved where the caller runs, so HEAD in a worktree is that worktree's.
        const rb = git(
          ["rev-parse", "--verify", "--quiet", "--end-of-options", `${ref}^{commit}`],
          { cwd: ctx.cwd, env },
        );
        o.err(rb.stderr);
        if (rb.code !== 0) fail(`Ref does not resolve: ${ref}`);
        const base = stripNewlines(rb.stdout);
        const patches = patchArgs.map((p) => {
          if (!isFile(abs(p))) fail(`Patch does not exist: ${p}`);
          return realpathM(p, ctx.cwd);
        });
        const dest = realpathM(`${SCRATCH}/${basename(MAIN)}-${name}`, ctx.cwd);
        if (`${dest}/`.startsWith(`${MAIN}/`))
          fail("Scratch worktrees must be outside the main working tree.");
        if (exists(dest) || isLink(dest)) fail(`Scratch worktree already exists: ${dest}`);
        // A scratch deleted by hand leaves a registration that would block this path.
        sh(o, ["git", "-C", MAIN, "worktree", "prune"], { env });
        fs.mkdirSync(P(SCRATCH), { recursive: true });
        sh(o, ["git", "-C", MAIN, "worktree", "add", "--detach", dest, base], {
          env,
          stdout: "err",
        });
        orRemove(dest, "scratch-remove", () => {
          const gitDir = stripNewlines(
            sh(o, ["git", "-C", dest, "rev-parse", "--absolute-git-dir"], { env, stdout: "keep" })
              .stdout,
          );
          writeBytes(`${gitDir}/scratch-base`, `${base}\n`);
          // Patches go in before the links, so none writes through one into the main root;
          // three-way, so a repro whose test the ref already has still applies.
          for (const patch of patches) {
            if (!nonEmpty(patch)) continue;
            const applied = git(
              ["apply", "--3way", "--binary", "--whitespace=nowarn", "--", patch],
              {
                cwd: dest,
                env,
              },
            );
            o.err(applied.stderr + applied.stdout);
            if (applied.code !== 0) fail(`Patch does not apply at ${ref}: ${patch}.`);
          }
          linkDeps(dest, []);
        });
        o.out(`${dest}\n`);
        return o.done();
      }
      case "scratch-diff": {
        if (n < 2) fail("scratch-diff requires a scratch worktree.", 2);
        const { wt, base } = scratchWorktree(argv[1] as string);
        let paths = argv.slice(2);
        if (paths.length > 0) {
          if (!(paths[0] === "--" && paths.length > 1)) fail("Paths follow --.");
          paths = paths.slice(1);
        }
        // A private index from the base, so the scratch's own index stays as it is and the patch
        // holds the paths asked for; plumbing ignores diff config.
        const index = fs.mkdtempSync(`${os.tmpdir()}/dev-worktree-`);
        const indexFile = `${index}/index`;
        fs.writeFileSync(indexFile, "");
        try {
          const ienv = { ...env, GIT_INDEX_FILE: b(indexFile) };
          const g = (args: string[], stdout: "out" | "keep" = "out") =>
            sh(o, ["git", "-C", wt, ...args], { env: ienv, stdout });
          g(["read-tree", base]);
          g(paths.length > 0 ? ["add", "-A", "--", ...paths] : ["add", "-A"]);
          const deps = dependencyPaths(wt, env);
          const tracked = new Set(
            sh(
              o,
              [
                "git",
                "--literal-pathspecs",
                "-C",
                wt,
                "ls-tree",
                "-z",
                "--name-only",
                base,
                "--",
                ...deps,
              ],
              {
                env,
                stdout: "keep",
              },
            )
              .stdout.split("\0")
              .filter((l) => l !== ""),
          );
          const untracked = deps.filter((d) => !tracked.has(d));
          if (untracked.length > 0)
            g([
              "--literal-pathspecs",
              "rm",
              "-r",
              "-q",
              "--cached",
              "--ignore-unmatch",
              "--",
              ...untracked,
            ]);
          g(["diff-index", "--cached", "-p", "--binary", base]);
        } finally {
          fs.rmSync(index, { recursive: true, force: true });
        }
        return o.done();
      }
      case "scratch-remove": {
        if (n !== 2) fail("scratch-remove requires a scratch worktree.", 2);
        const { wt } = scratchWorktree(argv[1] as string);
        // Forced removal deletes dependency links without following them.
        sh(o, ["git", "-C", MAIN, "worktree", "remove", "--force", wt], { env, stdout: "err" });
        return o.done();
      }
      case "scratch-name": {
        if (n !== 3 && n !== 4)
          fail("scratch-name requires a plan, a round, and an optional kind.", 2);
        const [, plan = "", round = "", kind = ""] = argv;
        const m = PLAN_PATH.exec(plan);
        if (!m) fail(`Not a plan path (<issue>_<slug>/pr<N>.spec.md): ${plan}`);
        if (!/^[1-9][0-9]*$/.test(round)) fail(`Round must be a positive integer: ${round}`);
        if (!SCRATCH_KIND.test(kind)) fail(`Unknown scratch kind: ${kind} (fix, v, v<k>, or f<k>)`);
        o.out(`${m[1]}-pr${m[2]}-r${round}${kind === "" ? "" : `-${kind}`}\n`);
        return o.done();
      }
      default:
        o.err(`${USAGE}\n`);
        return o.done(2);
    }
  });
};
