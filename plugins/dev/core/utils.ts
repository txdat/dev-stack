// Mechanics shared by dev phase skills and the gate. Every command is read-only except
// issue-create, the only one that creates an external record; run it only after the owning
// phase's authorization.

import { stripNewlines } from "./bytes.ts";
import { type Command, fail, guard, Output } from "./cli.ts";
import { type Env, git, isDir, isFile, readable } from "./sys.ts";

const USAGE = [
  "Usage: dev-utils.js main-root",
  "       dev-utils.js diagnostic-base",
  "       dev-utils.js search-production <literal-symbol> [directory]",
  "       dev-utils.js issue-create <title> <body-file> [gh issue create options ...]",
  "Paths/refs are printed on stdout; errors go to stderr.",
  "search-production preserves rg status: 0 matches, 1 none, 2 error.",
  "Exit: 0 ok, 1 failure, 2 usage.",
].join("\n");

/** The main working-tree root from `cwd`; throws Exit with the old messages. */
export const mainRoot = (cwd: string, env: Env, o?: Output): string => {
  const listing = git(["worktree", "list", "--porcelain"], { cwd, env });
  o?.err(listing.stderr);
  if (listing.code !== 0) fail("Cannot resolve the main working-tree root.");
  const first = stripNewlines(listing.stdout).split("\n")[0] ?? "";
  if (!first.startsWith("worktree ")) fail("Cannot resolve the main working-tree root.");
  const root = first.slice("worktree ".length);
  if (root === "" || !isDir(root)) fail("Cannot resolve an existing main working-tree root.");
  const inside = git(["rev-parse", "--is-inside-work-tree"], { cwd: root, env });
  o?.err(inside.stderr);
  if (stripNewlines(inside.stdout) !== "true") fail("The main repository has no working tree.");
  return root;
};

/** The main root, or undefined outside a repository with a working tree. */
export const tryMainRoot = (cwd: string, env: Env): string | undefined => {
  try {
    return mainRoot(cwd, env);
  } catch {
    return undefined;
  }
};

const diagnosticBase = (cwd: string, env: Env): string => {
  const def = git(["symbolic-ref", "--quiet", "refs/remotes/origin/HEAD"], { cwd, env });
  const candidates = [
    def.code === 0 ? stripNewlines(def.stdout) : "",
    "refs/heads/main",
    "refs/remotes/origin/main",
  ];
  for (const ref of candidates) {
    if (ref === "") continue;
    if (git(["rev-parse", "--verify", "--quiet", `${ref}^{commit}`], { cwd, env }).code === 0)
      return ref;
  }
  return fail("Cannot resolve a diagnostic base; provide an existing branch or commit.");
};

export const devUtils: Command = (ctx) => {
  const o = new Output();
  const [sub, ...rest] = ctx.argv;
  const n = ctx.argv.length;
  return guard(o, () => {
    switch (sub) {
      case "main-root":
        if (n !== 1) fail("main-root takes no arguments.", 2);
        o.out(`${mainRoot(ctx.cwd, ctx.env, o)}\n`);
        return o.done();
      case "diagnostic-base":
        if (n !== 1) fail("diagnostic-base takes no arguments.", 2);
        o.out(`${diagnosticBase(ctx.cwd, ctx.env)}\n`);
        return o.done();
      case "search-production":
        if (!(n >= 2 && n <= 3 && rest[0]))
          fail("search-production requires a literal symbol and optional directory.", 2);
        return o.done(0, [
          "rg",
          "-n",
          "-F",
          "-g",
          "!**/{test,tests,spec,specs,__tests__}/**",
          "-g",
          "!**/*_test.*",
          "-g",
          "!**/*_spec.*",
          "-g",
          "!**/*.test.*",
          "-g",
          "!**/*.spec.*",
          "--",
          rest[0] as string,
          rest[1] ?? ".",
        ]);
      case "issue-create": {
        const [title, body, ...opts] = rest;
        // gh runs in ctx.cwd, so a relative body file is checked there.
        const at = body?.startsWith("/") ? body : `${ctx.cwd}/${body}`;
        if (!(n >= 3 && title && body !== undefined && isReadableFile(at)))
          fail("issue-create requires a nonempty title and a readable body file.", 2);
        return o.done(0, [
          "gh",
          "issue",
          "create",
          `--title=${title as string}`,
          `--body-file=${body as string}`,
          ...opts,
        ]);
      }
      case "--help":
      case "-h":
        o.out(`${USAGE}\n`);
        return o.done();
      default:
        o.err(`${USAGE}\n`);
        return o.done(2);
    }
  });
};

const isReadableFile = (p: string): boolean => isFile(p) && readable(p);
