// Plan reading shared by the gate, dev-stack, and dev-publish: plan paths, header fields, the
// Stacks On tree, and the stack log (../rules/plan.md). Construct one PlanLib per invocation with
// the main working-tree root; it caches what it reads, so a caller reads a plan before changing it,
// never after. Methods return values and status; callers decide how to fail. All text is byte
// strings (bytes.ts).

import * as fs from "node:fs";
import {
  asciiLower,
  b,
  byteCompare,
  lines,
  rowsOf,
  stripNewlines,
  trimSpace,
  versionCompare,
} from "./bytes.ts";
import { declarationLead } from "./id-report.ts";
import {
  basename,
  dirname,
  type Env,
  git,
  globNames,
  isDir,
  isFile,
  isLink,
  P,
  readable,
  readBytes,
  realpathM,
  replaceBytes,
} from "./sys.ts";

/** Branches that take changes only through a PR, besides Base (rules/GIT.md#branches). */
const PROTECTED_BRANCHES = new Set(["internal", "main", "master"]);
const PROTECTED_PREFIX = "release";
export const PROTECTED_LABEL = `${[...PROTECTED_BRANCHES].join(", ")}, ${PROTECTED_PREFIX}*`;
/** Matches ignoring ASCII case only, never locale folding. */
export const isProtectedBranch = (branch: string): boolean => {
  const name = asciiLower(branch);
  return PROTECTED_BRANCHES.has(name) || name.startsWith(PROTECTED_PREFIX);
};

/** A plan path relative to the repository's docs/plans. */
export const PLAN_REL_RE = /^[0-9]+_[a-z0-9-]+\/pr[1-9][0-9]*\.spec\.md$/;

/** Stop characters around a plan mention: whitespace and the punctuation messages put around it. */
const MENTION_RE = /[^\][ \t\n\v\f\r@`"'()<>{}|*,;:!?]*pr[0-9]+\.spec\.md/g;

/** A plan mention: its path text, and whether a prompt wrote it as a `@` file mention. */
export type PlanMention = { path: string; at: boolean };

/** Whether the `@` before a mention at `at` starts a file mention, not an email's local part. */
const atBoundary = (line: string, at: number) => !/[A-Za-z0-9._-]/.test(line[at - 1] ?? "");

/** Every pr<N>.spec.md mention in `text`, in order (text is a byte string). */
export const planMentions = (text: string): PlanMention[] => {
  const out: PlanMention[] = [];
  const bar = b("│");
  for (const line of text.split("\n"))
    for (const part of line.split(bar))
      for (const m of part.matchAll(MENTION_RE)) {
        const start = m.index ?? 0;
        out.push({ path: m[0], at: part[start - 1] === "@" && atBoundary(part, start - 1) });
      }
  return out;
};

/** The rank of a status in the sequence; undefined for an unknown status. */
export const statusRank = (status: string): number | undefined =>
  ({
    planning: 0,
    "needs-changes": 0,
    ready: 0,
    approved: 1,
    "auto-approved": 1,
    implemented: 2,
    reviewed: 3,
    published: 4,
  })[status];

/** The N of pr<N>.spec.md. */
export const planNumber = (plan: string): string => {
  const i = plan.lastIndexOf("/pr");
  const n = i < 0 ? plan : plan.slice(i + 3);
  return n.endsWith(".spec.md") ? n.slice(0, -".spec.md".length) : n;
};

/** The stack's log path. */
export const stackLog = (plan: string): string => `${dirname(plan)}/log`;

const LOCK_WAIT_MS = 5000;
const LOCK_STALE_MS = 10_000;

/** Sleeps ms on the calling thread; a host that forbids Atomics.wait there spins instead. */
const sleepSync = (ms: number): void => {
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  } catch {
    const until = Date.now() + ms;
    while (Date.now() < until);
  }
};

/**
 * Takes the stack log's lock, `<log>.lock`, held by every writer of the log, so a rewrite of the
 * log, such as the record guard's restore, never drops a line another process appends meanwhile.
 * The lock holds a token, so a release never removes a successor's lock. Whatever stands at the
 * lock path with an mtime more than LOCK_STALE_MS from now, past or future, such as a crashed
 * writer's lock, a directory, or a dangling symlink, is removed. Returns the release, a no-op
 * when the lock cannot be created for a reason other than something standing at its path, or
 * undefined after LOCK_WAIT_MS.
 */
export const lockLog = (log: string): (() => void) | undefined => {
  const lock = `${log}.lock`;
  const token = `${process.pid}-${Math.random().toString(36).slice(2)}\n`;
  const deadline = Date.now() + LOCK_WAIT_MS;
  for (;;) {
    try {
      fs.writeFileSync(P(lock), token, { flag: "wx", mode: 0o600 });
      return () => {
        try {
          if (fs.readFileSync(P(lock), "latin1") === token) fs.rmSync(P(lock), { force: true });
        } catch {}
      };
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      // Where no process may create the lock, such as a read-only directory, none can hold it, so
      // the caller writes as its holder; any other failure leaves it unheld.
      if (code === "EACCES" || code === "EPERM" || code === "EROFS") return () => {};
      if (code !== "EEXIST") return undefined;
    }
    // A stale lock is moved aside by rename, which one waiter wins, and removed only when the
    // entry it moved is still stale; a fresh lock taken meanwhile goes back.
    try {
      if (Math.abs(Date.now() - fs.lstatSync(P(lock)).mtimeMs) > LOCK_STALE_MS) {
        const aside = `${lock}.stale-${token.trim()}`;
        fs.renameSync(P(lock), P(aside));
        if (Math.abs(Date.now() - fs.lstatSync(P(aside)).mtimeMs) > LOCK_STALE_MS)
          fs.rmSync(P(aside), { recursive: true, force: true });
        else {
          try {
            fs.linkSync(P(aside), P(lock));
          } catch (le) {
            if ((le as NodeJS.ErrnoException).code !== "EEXIST") throw le;
          } finally {
            fs.rmSync(P(aside), { force: true });
          }
        }
      }
    } catch {}
    if (Date.now() >= deadline) return undefined;
    sleepSync(10);
  }
};

/**
 * Runs fn holding the stack log's lock. After the lock wait it runs fn anyway, passing false: a
 * held or forged lock never stops a log write or the record guard's restore.
 */
export const withLogLock = <T>(log: string, fn: (locked: boolean) => T): T => {
  const release = lockLog(log);
  try {
    return fn(release !== undefined);
  } finally {
    release?.();
  }
};

/** Appends to the stack log, under its lock unless the caller already holds it. */
export const appendLogLine = (log: string, line: string, held = false): void => {
  if (held) fs.appendFileSync(P(log), P(line));
  else withLogLock(log, () => fs.appendFileSync(P(log), P(line)));
};

/** Appends event to plan's lines in the stack log, the one writer dev-stack and dev-check share. */
export const appendLog = (plan: string, event: string, held = false): void =>
  appendLogLine(stackLog(plan), `pr${planNumber(plan)}: ${event}\n`, held);

/** The stack log line dev-stack autopilot writes; approve requires a claim. */
export const AUTOPILOT_LINE = "stack: autopilot";

/** Whether the stack log text holds autopilot's claim, a row that starts with AUTOPILOT_LINE. */
export const hasClaim = (text: string | undefined): boolean =>
  text !== undefined && rowsOf(text).some((row) => row.startsWith(AUTOPILOT_LINE));

/** awk's default field splitting. */
const fields = (line: string): string[] => line.split(/[ \t\n]+/).filter((f) => f !== "");

type Parsed = { head: string; stacks: string; spec: string; dupes: string[] };

/** One plan file as the header reader sees it (dev-plan-lib.sh PLAN_AWK). */
const parsePlan = (text: string): Parsed | undefined => {
  if (text === "") return undefined;
  const rows = rowsOf(text);
  let head = "";
  let line = "";
  let spec = "";
  let fenced = false;
  let body = false;
  let n = 0;
  let bad = false;
  const seen = new Map<string, number>();
  const dupes: string[] = [];
  for (const [i, row] of rows.entries()) {
    let record = false;
    if (!fenced && !body) {
      const m = /^[A-Z][A-Za-z ]*:/.exec(row);
      if (m) {
        const key = m[0].slice(0, -1);
        const at = seen.get(key);
        if (at === undefined) {
          seen.set(key, i + 1);
          head += `${row}\n`;
          record = key === "Status" || key === "Spec" || key === "Tip";
        } else dupes.push(`'${key}' on lines ${at} and ${i + 1}`);
      }
    }
    if (!record) spec += `${row}\n`;
    if (/^[ \t\n\v\f\r]*(```|~~~)/.test(row)) {
      fenced = !fenced;
      continue;
    }
    if (fenced) continue;
    if (row.startsWith("## ")) body = true;
    const l = row.replace(/^[ \t\n\v\f\r>*_-]+/, "");
    // Only a "Stacks On:" label counts; prose such as "stacks on top of" is no header line.
    if (/^stacks[ \t\n\v\f\r]+on[ \t]*:/i.test(l)) {
      n++;
      if (body || !row.startsWith("Stacks On:")) bad = true;
      line = row.replace(/^Stacks On:[ \t\n\v\f\r]*/, "").replace(/[ \t\n\v\f\r]+$/, "");
    }
  }
  const stacks = fenced || n > 1 || bad || (n > 0 && line === "") ? "!" : line;
  return { head: `\n${head}`, stacks, spec, dupes };
};

export class PlanLib {
  readonly repoRoot: string;
  readonly home: string;
  readonly worktreesRoot: string;
  readonly repoPlans: string;
  readonly planFormat: string;
  /** The caller's directory, where a `@`-mention's relative path resolves. */
  readonly cwd: string;
  /** Whether childPlans keeps published plans. */
  includePublished = false;

  private readonly plans = new Map<string, Parsed>();
  private readonly planFiles = new Map<string, string[]>();
  private worktreeList: string | undefined;
  private localBranches: string | undefined;

  /** The caller's environment, which git runs under. */
  readonly env: Env;
  /** The reason from the last failed write or git hash-object call; "" after a success. */
  lastError = "";

  /**
   * The plans of `repoRoot`, as the caller at `ctx` sees them, all byte strings: HOME, and
   * AI_WORKTREES_ROOT, where a relative one resolves against `ctx.cwd`, come from `ctx.env`.
   */
  constructor(repoRoot: string, ctx: { cwd: string; env: Env }) {
    this.repoRoot = repoRoot;
    this.env = ctx.env;
    this.home = ctx.env["HOME"] ?? "";
    this.worktreesRoot = realpathM(ctx.env["AI_WORKTREES_ROOT"] || `${this.home}/wt`, ctx.cwd);
    this.repoPlans = realpathM(`${repoRoot}/docs/plans`, ctx.cwd);
    this.cwd = realpathM(ctx.cwd, "/");
    const format = `${this.repoPlans}/<issue>_<slug>/pr<N>.spec.md`;
    this.planFormat =
      this.home !== "" && format.startsWith(`${this.home}/`)
        ? `~/${format.slice(this.home.length + 1)}`
        : format;
  }

  // ── paths ────────────────────────────────────────────────────────────

  /**
   * The absolute path of a plan of this repository, or undefined (dev-plan-lib.sh canonical_plan).
   * A leading `@` is a file mention's mark, which a harness strips before its own calls
   * (pi/dev.ts resolveToCwd): `@x/y/z` is `<cwd>/x/y/z`, as is the `at` path of a mention a gate
   * found in text. Any other path resolves only written absolute or under `~`, so a listing's
   * relative mention never captures a plan.
   */
  canonicalPlan(input: string, at = false): string | undefined {
    const mention = at || input.startsWith("@");
    let p = input.startsWith("@") ? input.slice(1) : input;
    if (p.startsWith("~/")) {
      if (this.home === "") return undefined;
      p = `${this.home}/${p.slice(2)}`;
    } else if (mention && !p.startsWith("/")) p = `${this.cwd}/${p}`;
    if (!p.startsWith("/") || p.endsWith("/")) return undefined;
    const real = `${realpathM(dirname(p), "/")}/${basename(p)}`;
    if (!real.startsWith(`${this.repoPlans}/`)) return undefined;
    return PLAN_REL_RE.test(real.slice(this.repoPlans.length + 1)) ? real : undefined;
  }

  private ignored: boolean | undefined;

  /** Whether Git ignores docs/plans in the main root; asked once per PlanLib. */
  plansIgnored(): boolean {
    this.ignored ??=
      git(["check-ignore", "-q", "--no-index", "--", "docs/plans/0_x/pr1.spec.md"], {
        cwd: this.repoRoot,
        env: this.env,
      }).code === 0;
    return this.ignored;
  }

  /** A plan path as shown to people: relative to this repository's plans. */
  planLabel(plan: string): string {
    return plan.startsWith(`${this.repoPlans}/`) ? plan.slice(this.repoPlans.length + 1) : plan;
  }

  // ── headers ──────────────────────────────────────────────────────────

  private load(paths: readonly string[]): void {
    for (const p of paths) {
      const text = readBytes(p);
      const parsed = text === undefined ? undefined : parsePlan(text);
      this.plans.set(p, parsed ?? { head: "", stacks: "", spec: "", dupes: [] });
    }
  }

  /** Reads the files again, replacing what the cache holds for them (dev-plan-lib.sh load_plans). */
  reload(paths: readonly string[]): void {
    this.load(paths);
  }

  /** Caches `text` as the plan at `key`, as load_plans reads a file holding it. */
  loadText(key: string, text: string): void {
    this.plans.set(key, parsePlan(text) ?? { head: "", stacks: "", spec: "", dupes: [] });
  }

  /** The plan files in a directory, in number order, as the stack index lists them. */
  private dirPlans(dir: string): string[] {
    return (
      this.planFiles.get(dir) ??
      globNames(dir, "pr", ".spec.md")
        .filter((f) => /^pr[1-9][0-9]*\.spec\.md$/.test(basename(f)))
        .sort((x, y) => versionCompare(x, y))
    );
  }

  /** Reads every plan in plan's directory, the worktrees, and the local branches once. */
  indexStack(plan: string): void {
    const dir = dirname(plan);
    const files = globNames(dir, "pr", ".spec.md")
      .filter((f) => /^pr[1-9][0-9]*\.spec\.md$/.test(basename(f)))
      .sort((x, y) => versionCompare(x, y));
    this.planFiles.set(dir, files);
    this.load(files.filter((f) => isFile(f) && readable(f)));
    const wt = git(["worktree", "list", "--porcelain"], { cwd: this.repoRoot, env: this.env });
    this.worktreeList = wt.code === 0 ? stripNewlines(wt.stdout) : "";
    const br = git(["for-each-ref", "--format=%(refname)", "refs/heads"], {
      cwd: this.repoRoot,
      env: this.env,
    });
    this.localBranches = br.code === 0 ? stripNewlines(br.stdout) : "";
  }

  private loaded(plan: string): Parsed | undefined {
    const hit = this.plans.get(plan);
    if (hit) return hit;
    if (!isFile(plan) || !readable(plan)) return undefined;
    this.load([plan]);
    return this.plans.get(plan);
  }

  /** Header field `key` of plan, trimmed; "" without it; undefined when the plan cannot be read. */
  field(plan: string, key: string): string | undefined {
    const p = this.loaded(plan);
    if (!p) return undefined;
    const marker = `\n${key}:`;
    const i = p.head.indexOf(marker);
    if (i < 0) return "";
    const rest = p.head.slice(i + marker.length);
    const nl = rest.indexOf("\n");
    return trimSpace(nl < 0 ? rest : rest.slice(0, nl));
  }

  /** field() with an unreadable plan read as "". */
  fieldOr(plan: string, key: string): string {
    return this.field(plan, key) ?? "";
  }

  /** Header keys plan repeats, which field() reads from their first line only, with their lines. */
  duplicateKeys(plan: string): string[] {
    return this.loaded(plan)?.dupes ?? [];
  }

  /**
   * Sets header fields of plan in place from [key, value] pairs: each replaces its key's header
   * line, and a missing key goes after Status, which must exist. False when nothing was written.
   */
  setHeader(plan: string, pairs: readonly (readonly [string, string])[]): boolean {
    if (!this.field(plan, "Status")) return false;
    const text = readBytes(plan);
    if (text === undefined) return false;
    const rows = rowsOf(text);
    const val = new Map<string, string>();
    for (const [k, v] of pairs) val.set(k, v);
    const scan = (emit: (row: string, key: string | undefined) => void): void => {
      let fenced = false;
      let body = false;
      const seen = new Set<string>();
      for (const row of rows) {
        if (/^[ \t\n\v\f\r]*(```|~~~)/.test(row)) fenced = !fenced;
        if (row.startsWith("## ") && !fenced) body = true;
        const m = !fenced && !body ? /^[A-Z][A-Za-z ]*:/.exec(row) : null;
        const key = m ? m[0].slice(0, -1) : undefined;
        if (key !== undefined && !seen.has(key)) {
          seen.add(key);
          emit(row, key);
        } else {
          emit(row, undefined);
        }
      }
    };
    const present = new Set<string>();
    scan((_row, key) => {
      if (key !== undefined) present.add(key);
    });
    let out = "";
    scan((row, key) => {
      if (key === undefined) {
        out += `${row}\n`;
        return;
      }
      // A CRLF plan keeps its line breaks: a set or added field ends as its row does.
      const cr = row.endsWith("\r") ? "\r" : "";
      const v = val.get(key);
      out += v === undefined ? `${row}\n` : `${key}: ${v}${cr}\n`;
      if (key === "Status")
        for (const [k] of pairs) if (!present.has(k)) out += `${k}: ${val.get(k) ?? ""}${cr}\n`;
    });
    try {
      replaceBytes(plan, out);
      this.lastError = "";
    } catch (e) {
      this.lastError = e instanceof Error ? e.message : String(e);
      return false;
    }
    // The cache keeps what was read before the change, as dev-plan-lib.sh's does.
    return true;
  }

  /**
   * Plan's parent from its `Stacks On: pr<K>` line, in the same directory with K below the plan's
   * own number; "" for a root; undefined on an unreadable plan or line.
   */
  parent(plan: string): string | undefined {
    const p = this.loaded(plan);
    if (!p) return undefined;
    if (p.stacks === "") return "";
    const m = /^pr([1-9][0-9]*)$/.exec(p.stacks);
    if (!m?.[1]) return undefined;
    // bash arithmetic reads a non-numeric N as an unset variable, 0.
    const n = planNumber(plan);
    if (!(BigInt(m[1]) < BigInt(/^[0-9]+$/.test(n) ? n : "0"))) return undefined;
    return `${dirname(plan)}/pr${m[1]}.spec.md`;
  }

  /** Plan's Status; a `reviewed` plan without a Tip SHA reads as an unknown status. */
  status(plan: string): string {
    const s = this.fieldOr(plan, "Status");
    if (s !== "reviewed") return s;
    return /^[0-9a-f]{7,64}$/.test(this.fieldOr(plan, "Tip"))
      ? "reviewed"
      : "reviewed without its SHA";
  }

  /** The Tip SHA review-code recorded on a `reviewed` plan; "" otherwise. */
  /** A reviewed plan's Tip when it is a hex SHA, full or abbreviated, else "": Git never reads it as an option or a ref name. */
  greenOf(plan: string): string {
    const tip = this.status(plan) === "reviewed" ? this.fieldOr(plan, "Tip") : "";
    return /^[0-9a-f]{7,64}$/.test(tip) ? tip : "";
  }

  isPublished(plan: string): boolean {
    return this.status(plan) === "published";
  }

  /** The path dev-worktree create gives worktree `name`. */
  worktreePath(name: string): string {
    return `${this.worktreesRoot}/${this.repoRoot.slice(this.repoRoot.lastIndexOf("/") + 1)}-${name}`;
  }

  /** The name plan's own worktree is created under: <issue>_<slug>-pr<N>. */
  worktreeName(plan: string): string {
    return `${basename(dirname(plan))}-pr${planNumber(plan)}`;
  }

  isWorktree(dir: string): boolean {
    if (!isDir(dir) || dir === this.repoRoot) return false;
    let list = this.worktreeList;
    if (list === undefined)
      list = stripNewlines(
        git(["worktree", "list", "--porcelain"], { cwd: this.repoRoot, env: this.env }).stdout,
      );
    return `\n${list}\n`.includes(`\nworktree ${dir}\n`);
  }

  branchExists(name: string): boolean {
    if (this.localBranches !== undefined)
      return `\n${this.localBranches}\n`.includes(`\nrefs/heads/${name}\n`);
    return (
      git(["show-ref", "--verify", "-q", `refs/heads/${name}`], {
        cwd: this.repoRoot,
        env: this.env,
      }).code === 0
    );
  }

  /** Plan's own worktree when registered; else "". */
  worktreeOf(plan: string): string {
    const own = this.worktreePath(this.worktreeName(plan));
    return this.isWorktree(own) ? own : "";
  }

  /**
   * Unpublished plans stacked on plan, by number; "!<plan>" for one whose Stacks On is malformed or
   * names no plan, or that is a symlink, since it may mean plan.
   */
  childPlans(plan: string): string[] {
    const out: string[] = [];
    for (const f of this.dirPlans(dirname(plan))) {
      if (!isFile(f) || f === plan) continue;
      if (!this.includePublished && this.isPublished(f)) continue;
      const parent = isLink(f) ? undefined : this.parent(f);
      if (parent === undefined) out.push(`!${f}`);
      else if (parent === plan) out.push(f);
      else if (parent !== "" && !isFile(parent)) out.push(`!${f}`);
    }
    return out;
  }

  /** Every plan childPlans lists stacked above plan, breadth first, each once. */
  descendantPlans(plan: string): string[] {
    const out: string[] = [];
    const queue = [plan];
    const seen = new Set([plan]);
    while (queue.length > 0) {
      const cur = queue.shift() as string;
      for (const child of this.childPlans(cur)) {
        // Each plan or unreadable entry once, however many paths reach it.
        if (seen.has(child)) continue;
        seen.add(child);
        out.push(child);
        if (!child.startsWith("!")) queue.push(child);
      }
    }
    return out;
  }

  /** The plans in plan's directory with no Stacks On line. */
  rootPlans(plan: string): string[] {
    return globNames(dirname(plan), "pr", ".spec.md")
      .sort(byteCompare)
      .filter(
        (f) =>
          /^pr[1-9][0-9]*\.spec\.md$/.test(basename(f)) &&
          isFile(f) &&
          !isLink(f) &&
          this.parent(f) === "",
      );
  }

  /** The branch plan's PR targets: its parent's Branch, or its Base for a root; undefined on failure. */
  prTarget(plan: string): string | undefined {
    const parent = this.parent(plan);
    if (parent === undefined) return undefined;
    return parent !== "" ? this.field(parent, "Branch") : this.field(plan, "Base");
  }

  /** The commit ref resolves to in the main root; undefined when it does not. */
  commitOf(ref: string): string | undefined {
    const r = git(["rev-parse", "--verify", "-q", `${ref}^{commit}`], {
      cwd: this.repoRoot,
      env: this.env,
    });
    return r.code === 0 ? stripNewlines(r.stdout) : undefined;
  }

  /**
   * Where plan's Branch leaves its PR target (../rules/plan-verification.md): the merge-base with
   * origin/<Base> (or local Base without one), or the parent's tip, which the Branch contains;
   * undefined when a ref or the merge-base is missing.
   */
  reviewBase(plan: string): string | undefined {
    const target = this.prTarget(plan);
    const branch = this.fieldOr(plan, "Branch");
    if (target === undefined || target === "" || branch === "") return undefined;
    const head = this.commitOf(`refs/heads/${branch}`);
    if (head === undefined) return undefined;
    const parent = this.parent(plan) ?? "";
    const tip =
      parent === ""
        ? (this.commitOf(`refs/remotes/origin/${target}`) ?? this.commitOf(`refs/heads/${target}`))
        : (this.commitOf(`refs/heads/${target}`) ?? this.commitOf(`refs/remotes/origin/${target}`));
    if (tip === undefined) return undefined;
    if (parent !== "")
      return git(["merge-base", "--is-ancestor", tip, head], { cwd: this.repoRoot, env: this.env })
        .code === 0
        ? tip
        : undefined;
    const r = git(["merge-base", tip, head], { cwd: this.repoRoot, env: this.env });
    return r.code === 0 ? stripNewlines(r.stdout) : undefined;
  }

  /** Plan's TC IDs declared under ## Test Cases, in order. */
  tcs(plan: string): string[] {
    const out: string[] = [];
    let sec = "";
    let fenced = false;
    for (const row of rowsOf(readBytes(plan) ?? "")) {
      if (/^[ \t\n\v\f\r]*(```|~~~)/.test(row)) {
        fenced = !fenced;
        continue;
      }
      if (fenced) continue;
      if (row.startsWith("## ")) {
        sec = trimSpace(row.slice(3));
        continue;
      }
      if (sec !== "Test Cases") continue;
      const lead = declarationLead(row);
      const m = /^TC-[1-9][0-9]*/.exec(lead);
      if (m?.[0] && !/[A-Za-z0-9_]/.test(lead.charAt(m[0].length))) out.push(m[0]);
    }
    return out;
  }

  /** The `red pass <sha> <TC-1,TC-2>` records plan logged since its last reopen. */
  redRuns(plan: string): { sha: string; tcs: string[] }[] {
    let runs: { sha: string; tcs: string[] }[] = [];
    for (const line of this.logLines(plan)) {
      if (line === "reopened" || line === "auto-reopened") runs = [];
      else {
        const m = /^red pass ([0-9a-f]{7,64}) ([^ \t]+) -- /.exec(line);
        if (m?.[1] && m[2]) runs.push({ sha: m[1], tcs: m[2].split(",") });
      }
    }
    return runs;
  }

  /** Whether plan was reviewed on top of its parent's current reviewed tip. */
  containsParentGreen(plan: string, parent: string): boolean {
    const pg = this.greenOf(parent);
    const g = this.greenOf(plan);
    return (
      pg !== "" &&
      g !== "" &&
      git(["merge-base", "--is-ancestor", pg, g], { cwd: this.repoRoot, env: this.env }).code === 0
    );
  }

  /** Plan's spec without trailing newlines; "" for a file it cannot read. */
  spec(plan: string): string {
    return stripNewlines(this.loaded(plan)?.spec ?? "");
  }

  /** git hash-object of a byte string; "" when git fails. */
  hashObject(text: string): string {
    const r = git(["hash-object", "--stdin"], { cwd: this.repoRoot, env: this.env, input: text });
    if (r.code === 0) {
      this.lastError = "";
      return stripNewlines(r.stdout);
    }
    this.lastError = stripNewlines(r.stderr) || `git hash-object exited ${r.code}`;
    return "";
  }

  /** A hash of plan's spec and the specs below it; undefined on a missing plan, bad line, or git error. */
  planHash(plan: string): string | undefined {
    let text = "";
    let cur = plan;
    while (cur !== "") {
      if (!isFile(cur)) return undefined;
      text += `${this.spec(cur)}\n`;
      const parent = this.parent(cur);
      if (parent === undefined) return undefined;
      cur = parent;
    }
    const h = this.hashObject(text);
    return h === "" ? undefined : h;
  }

  /** The Spec value verdict records for spec hash. */
  verdictHash(hash: string, verdict: string): string {
    return verdict === "ready" ? hash : this.hashObject(`${hash} ${verdict}\n`);
  }

  /** ready, needs-changes, stale, or "" without a Spec value; undefined when the hash fails. */
  reviewState(plan: string): string | undefined {
    const rec = this.fieldOr(plan, "Spec");
    if (rec === "" || rec === "-") return "";
    const hash = this.planHash(plan);
    if (hash === undefined) return undefined;
    if (rec === hash) return "ready";
    const nc = this.verdictHash(hash, "needs-changes");
    if (nc === "") return undefined;
    if (rec === nc) return "needs-changes";
    return "stale";
  }

  // ── stack log ────────────────────────────────────────────────────────

  /** Plan's log lines, in order, without their prefix. */
  logLines(plan: string): string[] {
    const text = readBytes(stackLog(plan));
    if (text === undefined) return [];
    const prefix = `pr${planNumber(plan)}: `;
    const rows = rowsOf(text);
    return rows.filter((r) => r.startsWith(prefix)).map((r) => r.slice(prefix.length));
  }

  /**
   * Whether autopilot claimed plan's stack. The claim is an unprefixed row that starts with
   * AUTOPILOT_LINE, so renumber and drop, which rewrite "pr<N>: " prefixes, keep it.
   */
  autopilotStack(plan: string): boolean {
    return hasClaim(readBytes(stackLog(plan)));
  }

  /**
   * What a stop record is bound to: the plan's Status, its spec hash, and its Branch's tip, the
   * changes that end an ordinary stop (rules/plan-stops.md); undefined when the plan cannot be hashed.
   */
  stopKey(plan: string): string | undefined {
    const hash = this.planHash(plan);
    if (hash === undefined) return undefined;
    const branch = this.fieldOr(plan, "Branch");
    let tip = "-";
    if (branch !== "") {
      const r = git(["rev-parse", "--verify", "-q", `refs/heads/${branch}^{commit}`], {
        cwd: this.repoRoot,
        env: this.env,
      });
      tip = r.code === 0 ? stripNewlines(r.stdout) : `${stripNewlines(r.stdout)}-`;
    }
    const status = this.fieldOr(plan, "Status");
    const h = this.hashObject(`${status}\n${hash}\n${tip}\n`);
    return h === "" ? undefined : h;
  }

  /** Plan's stop reasons since its last resume. */
  stopRecords(plan: string): string[] {
    let recs: string[] = [];
    for (const l of this.logLines(plan)) {
      if (l === "cleared" || l === "reopened") recs = [];
      else if (l.startsWith("stop ")) recs.push(l.slice(5));
    }
    return recs;
  }

  /**
   * The failed fixes dev-stack fix-failed logged for plan since its last review-code pass or
   * reopen, their limit, and the last failure. The limit starts at 3; a resume at or past it
   * grants three more (../rules/CORE.md#work).
   */
  fixBudget(plan: string): { count: number; limit: number; failure: string } {
    let k = 0;
    let l = 3;
    let failure = "";
    for (const line of this.logLines(plan)) {
      const m = /^fix-failed \([0-9]+\/[0-9]+\) (.*)$/.exec(line);
      if (m) {
        k++;
        failure = m[1] ?? "";
      } else if (line === "cleared") {
        if (k >= l) l = k + 3;
      } else if (
        line === "reopened" ||
        line === "auto-reopened" ||
        /^code-review pass /.test(line)
      ) {
        k = 0;
        l = 3;
      }
    }
    return { count: k, limit: l, failure };
  }

  /** The held stop fixBudget's count at its limit gives; "" below the limit. */
  fixStop(plan: string): string {
    const { count, limit, failure } = this.fixBudget(plan);
    return count >= limit ? `Failed fixes: ${count}/${limit} ${b("—")} ${failure}` : "";
  }

  /** Why plan is stopped; "" when it is not; undefined when the plan cannot be hashed. */
  stopReason(plan: string): string | undefined {
    const fixes = this.fixStop(plan);
    if (fixes !== "") return fixes;
    const recs = lines(
      this.stopRecords(plan)
        .map((r) => `${r}\n`)
        .join(""),
    );
    if (recs.length === 0) return "";
    let held = "";
    for (const rec of recs) {
      const m = /^(.+) at [0-9a-f]{40,64}$/.exec(rec);
      if (m?.[1] && heldStop(m[1])) held = m[1];
    }
    if (held !== "") return held;
    const key = this.stopKey(plan);
    if (key === undefined) return undefined;
    const m = /^(.+) at ([0-9a-f]{40,64})$/.exec(recs[recs.length - 1] ?? "");
    return m?.[1] && m[2] === key ? m[1] : "";
  }

  /** The review rounds recorded and allowed for kind `review` or `code-review`. */
  roundBudget(plan: string, kind: string): { round: number; limit: number } {
    let k = 0;
    let l = 3;
    for (const line of this.logLines(plan)) {
      const f = fields(line);
      if (f[0] === kind) {
        k++;
        if (kind === "code-review" && f[1] === "pass") {
          k = 0;
          l = 3;
        }
        continue;
      }
      if (line === "cleared") {
        if (k >= l) l = k + 3;
        continue;
      }
      if (line === "reopened" || line === "auto-reopened") {
        k = 0;
        l = 3;
      }
    }
    return { round: k, limit: l };
  }

  /**
   * How plan's stop, given its reason, ends: a held stop (a round limit or the fix limit) only by
   * the user's resume; any other when the plan changes, too.
   */
  stopEnds(plan: string, reason: string): string {
    return heldStop(reason) || this.fixStop(plan) !== ""
      ? "Only the user clears it, with dev-stack.js resume (rules/plan-stops.md)."
      : "Report it and what the user would decide; it ends when the plan is revised or its Branch tip changes, or when the user runs dev-stack.js resume (rules/plan-stops.md).";
  }

  /** Whether plan's last review-code verdict since its last reopen is a pass logged at its Tip. */
  passedAtTip(plan: string): boolean {
    const tip = this.greenOf(plan);
    if (tip === "") return false;
    let last = "";
    for (const l of this.logLines(plan)) {
      if (l === "reopened" || l === "auto-reopened") last = "";
      else if (fields(l)[0] === "code-review") last = l;
    }
    const m = /^code-review pass \([0-9]+\/[0-9]+\) at ([0-9a-f]{7,64})$/.exec(last);
    return !!m?.[1] && (m[1].startsWith(tip) || tip.startsWith(m[1]));
  }

  /** Who approved plan since its last reopen: auto-approved, approved, or "". */
  approvalKind(plan: string): string {
    let a = "";
    for (const l of this.logLines(plan)) {
      if (l === "reopened" || l === "auto-reopened") a = "";
      else {
        const f = fields(l);
        if (f[0] === "approve") a = f[1] ?? "";
      }
    }
    return a;
  }

  /** How many times autopilot reopened plan. */
  autoReopens(plan: string): number {
    return this.logLines(plan).filter((l) => l === "auto-reopened").length;
  }

  /** The spec hash plan was approved at since its last reopen; "" when it was not. */
  approvedHash(plan: string): string {
    let h = "";
    for (const l of this.logLines(plan)) {
      if (l === "reopened" || l === "auto-reopened") h = "";
      else if (fields(l)[0] === "approve") {
        const m = / at ([0-9a-f]+)$/.exec(l);
        if (m?.[1]) h = m[1];
      }
    }
    return h;
  }

  /** Whether plan's last review-feature verdict since its last reopen is ready at its spec hash. */
  reviewLogged(plan: string): boolean {
    let last = "";
    for (const l of this.logLines(plan)) {
      if (l === "reopened" || l === "auto-reopened") last = "";
      else if (fields(l)[0] === "review") last = l;
    }
    const m = /^review ready \([0-9]+\/[0-9]+\) at ([0-9a-f]+)$/.exec(last);
    if (!m) return false;
    const hash = this.planHash(plan);
    return hash !== undefined && m[1] === hash;
  }

  /**
   * Why plan breaks the approval ratchet (../rules/plan-changes.md); "" when it does not. `approved`
   * replaces the logged hash, so tree's read-only view can pass the approval it computed instead of
   * writing its line.
   */
  freezeReason(plan: string, approved = this.approvedHash(plan)): string {
    if (approved === "") return "";
    const status = this.status(plan);
    const rank = statusRank(status);
    if (rank === 4) return "";
    if (rank === 0)
      return `it was approved at ${approved}, but its Status is '${status}'; an approved plan never returns to planning. The user reverts the change, or reopens it with dev-stack.js reopen, or autopilot reopens its own approval with dev-stack.js auto-reopen; where a change goes instead follows rules/plan-changes.md`;
    const hash = this.planHash(plan);
    if (hash === undefined)
      return `it was approved at ${approved}, but a plan below it is missing or unreadable`;
    return hash === approved
      ? ""
      : `its spec, or a spec below it, changed since its approval at ${approved}; an approved plan is frozen. The user reverts the change, or reopens it with dev-stack.js reopen, or autopilot reopens its own approval with dev-stack.js auto-reopen (rules/plan-changes.md)`;
  }
}

/**
 * Whether a stop record holds until the user's resume: a review round limit. Failed fixes at their
 * limit hold through PlanLib.fixStop, from the logged count, never from a stop reason's text.
 */
export const heldStop = (reason: string): boolean =>
  /(review-feature|review-code) round limit \([0-9]+\/[0-9]+\)/.test(reason);
