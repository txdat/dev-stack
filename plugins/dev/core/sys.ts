// Process and file-system primitives over byte strings (bytes.ts). Synchronous: each CLI or hook
// call is one short pass, and Pi calls core in-process the same way.

import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { utf8 } from "./bytes.ts";

// Paths and argv are byte strings; fs takes them as Buffers, spawn as UTF-8 text.
/** A byte-string path as the Buffer fs takes. */
export const P = (p: string): Buffer => Buffer.from(p, "latin1");

export type Ran = { code: number; stdout: string; stderr: string };

/** An environment as byte strings; an undefined value unsets the variable. */
export type Env = Readonly<Record<string, string | undefined>>;

export type RunOptions = {
  cwd?: string;
  /** Bytes for stdin, as a byte string. */
  input?: string;
  /**
   * The caller's environment, the ctx env core reads, so a child sees what core sees. It is laid
   * over this process's environment, which supplies only what it leaves out.
   */
  env: Env;
  /** Milliseconds before the child is sent SIGTERM; a timed-out run exits 124. */
  timeout?: number;
};

/** The environment a child process gets for `env`. */
export const spawnEnv = (env: Env): NodeJS.ProcessEnv => {
  const out: NodeJS.ProcessEnv = { ...process.env };
  for (const [k, v] of Object.entries(env)) {
    if (v === undefined) delete out[k];
    else out[k] = utf8(v);
  }
  return out;
};

/**
 * A spawned process's status as bash reports it: 127 when it cannot start, 128 plus the number of
 * the signal that killed it, and a failure, never a success, when spawn reports an error after it
 * ran, such as passing the output limit.
 */
export const exitCode = (r: {
  error?: Error | undefined;
  pid?: number | undefined;
  signal?: NodeJS.Signals | null;
  status: number | null;
}): number => {
  if (r.error && !r.pid) return 127;
  const code = r.status ?? (r.signal ? 128 + (os.constants.signals[r.signal] ?? 0) : 1);
  return r.error && code === 0 ? 1 : code;
};

/** A spawn error's message, led by its errno code, such as ENOENT, when the runtime omits it. */
const spawnReason = (e: NodeJS.ErrnoException): string =>
  e.code === undefined || e.message.includes(e.code) ? e.message : `${e.code}: ${e.message}`;

/** How long a timed-out process group has after SIGTERM before SIGKILL. */
export const KILL_GRACE_MS = 5_000;

// Runs "$@" as its own process group (job control), and a watcher that, at the deadline, marks the
// timeout, sends the group SIGTERM, then SIGKILL after the grace. A child's own children die with
// it, so none outlives the deadline holding the output pipe open. The watcher's group goes when
// the command ends first.
const SUPERVISOR = [
  "set -m",
  "t=$1 g=$2 m=$3; shift 3",
  '"$@" & p=$!',
  '( sleep "$t"; : > "$m"; kill -TERM -- "-$p" 2>/dev/null; sleep "$g"; kill -KILL -- "-$p" 2>/dev/null ) </dev/null >/dev/null 2>&1 & w=$!',
  'wait "$p"; s=$?',
  'kill -- "-$w" 2>/dev/null',
  'exit "$s"',
].join("\n");

/**
 * argv wrapped so a timeout ends its whole process group: SIGTERM at `timeoutMs`, SIGKILL after
 * KILL_GRACE_MS. `timedOut()` tells whether the deadline passed; `done()` removes its marker.
 */
export const supervised = (
  argv: readonly string[],
  timeoutMs: number,
): { argv: string[]; backstop: number; timedOut: () => boolean; done: () => void } => {
  const dir = fs.mkdtempSync(`${os.tmpdir()}/dev-timeout-`);
  const marker = `${dir}/timed-out`;
  return {
    argv: [
      "bash",
      "-c",
      SUPERVISOR,
      "dev-timeout",
      String(timeoutMs / 1000),
      String(KILL_GRACE_MS / 1000),
      marker,
      ...argv.map(utf8),
    ],
    // spawnSync's own timeout only backs the supervisor up, should it hang.
    backstop: timeoutMs + KILL_GRACE_MS + 10_000,
    timedOut: () => fs.existsSync(marker),
    done: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
};

/**
 * Runs argv without a shell; its status is exitCode's, with the reason on stderr when it cannot
 * start or stopped for passing the output limit. A timeout ends the process and its children with
 * status 124.
 */
export const run = (argv: readonly string[], opts: RunOptions): Ran => {
  if (argv[0] === undefined) throw new Error("run: empty argv");
  const sup = opts.timeout === undefined ? undefined : supervised(argv, opts.timeout);
  const [cmd = "", ...args] = sup === undefined ? argv.map(utf8) : sup.argv;
  let res: ReturnType<typeof spawnSync>;
  let marked = false;
  try {
    res = spawnSync(cmd, args, {
      cwd: opts.cwd === undefined ? undefined : utf8(opts.cwd),
      env: spawnEnv(opts.env),
      input: opts.input === undefined ? undefined : Buffer.from(opts.input, "latin1"),
      stdio: [opts.input === undefined ? "ignore" : "pipe", "pipe", "pipe"],
      maxBuffer: 256 * 1024 * 1024,
      ...(sup === undefined ? {} : { timeout: sup.backstop, killSignal: "SIGKILL" as const }),
    });
    marked = sup?.timedOut() ?? false;
  } finally {
    sup?.done();
  }
  if (res.error && !res.pid) return { code: 127, stdout: "", stderr: spawnReason(res.error) };
  const timedOut = (res.error as NodeJS.ErrnoException | undefined)?.code === "ETIMEDOUT" || marked;
  return {
    code: timedOut ? 124 : exitCode(res),
    stdout: res.stdout?.toString("latin1") ?? "",
    stderr:
      (res.stderr?.toString("latin1") ?? "") + (res.error ? `${spawnReason(res.error)}\n` : ""),
  };
};

/** Runs git; `cwd` is passed as `-C` when given. */
export const git = (args: readonly string[], opts: RunOptions): Ran => {
  const { cwd, ...rest } = opts;
  return run(["git", ...(cwd === undefined ? [] : ["-C", cwd]), ...args], rest);
};

/** fs.lstat, undefined when the path is missing. */
export const lstat = (p: string): fs.Stats | undefined => {
  try {
    return fs.lstatSync(P(p));
  } catch {
    return undefined;
  }
};

/** fs.stat, undefined when the path is missing. */
export const stat = (p: string): fs.Stats | undefined => {
  try {
    return fs.statSync(P(p));
  } catch {
    return undefined;
  }
};

/** `[[ -f p ]]`: a regular file, following links. */
export const isFile = (p: string): boolean => stat(p)?.isFile() ?? false;
/** `[[ -d p ]]`. */
export const isDir = (p: string): boolean => stat(p)?.isDirectory() ?? false;
/** `[[ -e p ]]`. */
export const exists = (p: string): boolean => stat(p) !== undefined;
/** `[[ -L p ]]`. */
export const isLink = (p: string): boolean => lstat(p)?.isSymbolicLink() ?? false;
/** `[[ -s p ]]`: exists with a size above zero. */
export const nonEmpty = (p: string): boolean => (stat(p)?.size ?? 0) > 0;
/** `[[ -r p ]]`. */
export const readable = (p: string): boolean => {
  try {
    fs.accessSync(P(p), fs.constants.R_OK);
    return true;
  } catch {
    return false;
  }
};

/** A file's bytes as a byte string; undefined when it cannot be read. */
export const readBytes = (p: string): string | undefined => {
  try {
    return fs.readFileSync(P(p)).toString("latin1");
  } catch {
    return undefined;
  }
};

/** Writes a byte string. */
export const writeBytes = (p: string, bytes: string, mode?: number): void => {
  fs.writeFileSync(P(p), Buffer.from(bytes, "latin1"), mode === undefined ? {} : { mode });
};

/**
 * Replaces p with a byte string through one rename, so no reader sees it half written. p keeps
 * its mode, or the mode of the file a symlink at p names; a new file gets 0o600. A failure throws
 * and leaves p as it was.
 */
export const replaceBytes = (p: string, bytes: string): void => {
  let mode = 0o600;
  try {
    mode = fs.statSync(P(p)).mode & 0o7777;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
  const tmp = `${p}.${process.pid}.${Math.random().toString(36).slice(2, 8)}`;
  let created = false;
  try {
    fs.writeFileSync(P(tmp), Buffer.from(bytes, "latin1"), { mode, flag: "wx" });
    created = true;
    // The umask may have narrowed the mode at creation.
    fs.chmodSync(P(tmp), mode);
    fs.renameSync(P(tmp), P(p));
  } catch (e) {
    if (created) fs.rmSync(P(tmp), { force: true });
    throw e;
  }
};

/**
 * `realpath -m`: links resolved where components exist, `..` applied after resolving. A relative
 * `p` resolves against `cwd`, the caller's directory.
 */
export const realpathM = (p: string, cwd: string): string => {
  let hops = 0;
  const walk = (base: string, rel: string): string => {
    let cur = base;
    for (const part of rel.split("/")) {
      if (part === "" || part === ".") continue;
      if (part === "..") {
        cur = path.dirname(cur);
        continue;
      }
      const next = cur === "/" ? `/${part}` : `${cur}/${part}`;
      const st = lstat(next);
      if (st?.isSymbolicLink()) {
        if (++hops > 40) return next;
        const target = fs.readlinkSync(P(next), { encoding: "latin1" });
        cur = target.startsWith("/") ? walk("/", target) : walk(cur, target);
      } else {
        cur = next;
      }
    }
    return cur;
  };
  return p.startsWith("/") ? walk("/", p) : walk(walk("/", cwd), p);
};

/** `dirname --`. */
export const dirname = (p: string): string => {
  const s = p.replace(/\/+$/, "");
  if (s === "") return p.startsWith("/") ? "/" : ".";
  const i = s.lastIndexOf("/");
  if (i < 0) return ".";
  const d = s.slice(0, i).replace(/\/+$/, "");
  return d === "" ? "/" : d;
};

/** `basename --`. */
export const basename = (p: string): string => {
  const s = p.replace(/\/+$/, "");
  if (s === "") return p.startsWith("/") ? "/" : "";
  return s.slice(s.lastIndexOf("/") + 1);
};

/** Files `dir/<prefix>*<suffix>`, as a glob lists them: existing names only, unsorted. */
export const globNames = (dir: string, prefix: string, suffix: string): string[] => {
  let names: string[];
  try {
    names = fs.readdirSync(P(dir), { encoding: "latin1" });
  } catch {
    return [];
  }
  return names
    .filter(
      (n) =>
        !n.startsWith(".") &&
        n.length >= prefix.length + suffix.length &&
        n.startsWith(prefix) &&
        n.endsWith(suffix),
    )
    .map((n) => `${dir}/${n}`);
};

/**
 * Makes `dir` (a byte path) a directory only this user can use: creates it with mode 0700 and
 * refuses one that is a link, not a directory, or owned by another user, so a directory another user
 * made first under a shared /tmp is never trusted. Returns whether it is safe to use.
 */
export const privateDir = (dir: string): boolean => {
  const uid = process.getuid?.() ?? 0;
  try {
    fs.mkdirSync(P(dir), { recursive: true, mode: 0o700 });
    const st = fs.lstatSync(P(dir));
    if (!st.isDirectory() || st.uid !== uid) return false;
    fs.chmodSync(P(dir), 0o700);
    return true;
  } catch {
    return false;
  }
};
