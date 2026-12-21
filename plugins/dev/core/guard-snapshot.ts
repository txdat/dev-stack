// The record guard on a shell command after it runs (record-guard.ts): the plans are snapshotted
// before the call and compared after it, and a change only dev-stack, dev-check, or the user may
// make is restored from the snapshot.

import * as fs from "node:fs";
import { byteCompare, rowsOf, stripNewlines } from "./bytes.ts";
import { type GateCtx, type HookInput, member, str } from "./hook-input.ts";
import { PlanLib, statusRank, withLogLock } from "./plan-lib.ts";
import {
  basename,
  dirname,
  isDir,
  isFile,
  isLink,
  lstat,
  P,
  privateDir,
  readBytes,
  replaceBytes,
  stat,
} from "./sys.ts";
import { tryMainRoot } from "./utils.ts";

export const libFor = (root: string, ctx: GateCtx): PlanLib => new PlanLib(root, ctx);

// ── snapshots ────────────────────────────────────────────────────────

const rmrf = (p: string): boolean => {
  try {
    fs.rmSync(P(p), { recursive: true, force: true });
    return true;
  } catch {
    return false;
  }
};

/**
 * A shell call's snapshot directory, keyed by its tool_use_id. Undefined without one: a key shared
 * by parallel calls would let one call's check delete or replace another's snapshot. The parent
 * directory must be the user's own.
 */
const snapDir = (input: HookInput, ctx: GateCtx): string | undefined => {
  // Each other byte becomes "." and two hex digits, and "." appears nowhere else, so distinct ids,
  // such as Pi's nested "X/1/1" and "X/11", never share a directory.
  const id = (str(input["tool_use_id"]) ?? "").replace(
    /[^A-Za-z0-9_-]/g,
    (c) => `.${c.charCodeAt(0).toString(16).padStart(2, "0")}`,
  );
  if (id === "") return undefined;
  const uid = process.getuid?.() ?? 0;
  const base = `${ctx.env["XDG_RUNTIME_DIR"] || ctx.env["TMPDIR"] || "/tmp"}/dev-gate-check-${uid}`;
  return privateDir(base) ? `${base}/${id}` : undefined;
};

/**
 * The main root of the repository the hook input's cwd belongs to; undefined when cwd resolves to
 * no repository. A command that changes another repository's plans goes unchecked.
 */
const snapScope = (input: HookInput, ctx: GateCtx): string | undefined => {
  const cwd = str(input["cwd"]) ?? "";
  return tryMainRoot(cwd !== "" && isDir(cwd) ? cwd : ctx.cwd, ctx.env);
};

const PLAN_NAME = /^pr[1-9].*\.spec\.md$/s;

/**
 * Plan specs and stack logs at `depth` under dir, relative to it, in directory order. Follows
 * symlinks, so a stack directory linked elsewhere is still covered.
 */
const planFiles = (dir: string, depth: number): string[] => {
  const out: string[] = [];
  const walk = (abs: string, rel: string, d: number): void => {
    let names: string[];
    try {
      names = fs.readdirSync(P(abs), { encoding: "latin1" });
    } catch {
      return;
    }
    for (const n of names) {
      const a = `${abs}/${n}`;
      const r = rel === "" ? n : `${rel}/${n}`;
      const st = stat(a);
      if (!st) continue;
      if (d === depth) {
        if (st.isFile() && (n === "log" || PLAN_NAME.test(n))) out.push(r);
      } else if (st.isDirectory()) walk(a, r, d + 1);
    }
  };
  walk(dir, "", 1);
  return out;
};

const uniqSorted = (xs: readonly string[]): string[] => [...new Set(xs)].sort(byteCompare);

/** Copies a file with its mode and timestamps, as `cp -p` does. */
const copyFile = (src: string, dst: string): void => {
  const st = fs.statSync(P(src));
  fs.copyFileSync(P(src), P(dst));
  fs.chmodSync(P(dst), st.mode & 0o7777);
  fs.utimesSync(P(dst), st.atime, st.mtime);
};

/** `cp -rpL`: a dereferenced recursive copy. */
const copyTree = (src: string, dst: string): void => {
  const st = fs.statSync(P(src));
  if (!st.isDirectory()) {
    copyFile(src, dst);
    return;
  }
  fs.mkdirSync(P(dst));
  for (const n of fs.readdirSync(P(src), { encoding: "latin1" }))
    copyTree(`${src}/${n}`, `${dst}/${n}`);
  fs.chmodSync(P(dst), st.mode & 0o7777);
  fs.utimesSync(P(dst), st.atime, st.mtime);
};

/** The store's name beside the snapshots; an encoded id never starts with "." and a letter. */
const STORE = ".store";

/**
 * A file's store entry name. Ctime is in it because no write, chmod, or touch leaves ctime
 * unchanged, so a file whose name matches holds the bytes the entry holds.
 */
const storeKey = (st: fs.BigIntStats): string =>
  `${st.dev}-${st.ino}-${st.size}-${st.mtimeNs}-${st.ctimeNs}`;

/** Timestamp granularity margin: a file changed this recently may change again at the same ctime. */
const RACY_NS = 2_000_000_000n;

/**
 * Snapshots src at dst. A file unchanged since well before start links its write-once store
 * entry, so the published plans kept as records cost a link, not a copy; otherwise it is copied,
 * and the copy becomes the entry when src did not change during it and is not racy. An entry is
 * never written after it is created, so each snapshot keeps the bytes it linked even after the
 * entry goes. Any failure of the store falls back to the copy.
 */
const snapFile = (src: string, dst: string, store: string | undefined, start: bigint): void => {
  let st: fs.BigIntStats | undefined;
  try {
    st = fs.statSync(P(src), { bigint: true });
  } catch {}
  const stale = store !== undefined && st !== undefined && st.ctimeNs + RACY_NS < start;
  const entry = stale && st !== undefined ? `${store}/${storeKey(st)}` : undefined;
  if (entry !== undefined)
    try {
      fs.linkSync(P(entry), P(dst));
      return;
    } catch {}
  copyFile(src, dst);
  if (entry === undefined || st === undefined) return;
  try {
    if (storeKey(fs.statSync(P(src), { bigint: true })) === storeKey(st))
      fs.linkSync(P(dst), P(entry));
  } catch {}
};

/** The store beside the snapshots in parent, created if missing; undefined when unusable. */
const storeDir = (parent: string): string | undefined => {
  const store = `${parent}/${STORE}`;
  try {
    fs.mkdirSync(P(store), { mode: 0o700 });
  } catch {}
  return lstat(store)?.isDirectory() ? store : undefined;
};

/**
 * Before a shell call, or another call bashPostCheck checks after it runs, such as Codex's
 * apply_patch: snapshots every plan spec and stack log in the docs/plans of the cwd's
 * repository. A file it cannot read is skipped, and the check after treats it as new. Snapshots
 * older than a day, left by calls that never finished, go, as do store entries no snapshot linked
 * or unlinked for a day.
 */
/** A command naming dev-stack or dev-check, which write stack logs. */
const DEV_CLI = /dev-(?:stack|check)\b/;

export const snapshotPlans = (input: HookInput, ctx: GateCtx): void => {
  const scope = snapScope(input, ctx);
  if (scope === undefined) return;
  const base = `${scope}/docs/plans`;
  const snap = snapDir(input, ctx);
  if (snap === undefined) return;
  const parent = dirname(snap);
  const start = BigInt(Date.now()) * 1_000_000n;
  const cutoff = Date.now() - 1440 * 60_000;
  try {
    for (const n of fs.readdirSync(P(parent), { encoding: "latin1" })) {
      if (n === STORE) continue;
      const st = lstat(`${parent}/${n}`);
      if (st && st.mtimeMs < cutoff) rmrf(`${parent}/${n}`);
    }
  } catch {}
  const store = storeDir(parent);
  // Linking or unlinking an entry updates its ctime; its mtime is the plan's own.
  if (store !== undefined)
    try {
      for (const n of fs.readdirSync(P(store), { encoding: "latin1" })) {
        const st = lstat(`${store}/${n}`);
        if (st && st.ctimeMs < cutoff) rmrf(`${store}/${n}`);
      }
    } catch {}
  rmrf(snap);
  try {
    fs.mkdirSync(P(snap), { mode: 0o700 });
  } catch {
    return;
  }
  fs.writeFileSync(P(`${snap}/.scope`), P(`${scope}\n`));
  // A command that names a dev CLI may log an approval itself, so the check after it never takes a
  // logged approval as the user's.
  if (DEV_CLI.test(str(member(input["tool_input"], "command")) ?? ""))
    fs.writeFileSync(P(`${snap}/.cli`), "");
  fs.mkdirSync(P(`${snap}/files`));
  // Each stack is copied under its log's lock, which dev-stack holds across a log line and the
  // header it explains, so no snapshot holds one without the other.
  const rels = isDir(base) ? planFiles(base, 2) : [];
  for (const d of uniqSorted(rels.map((r) => r.slice(0, r.lastIndexOf("/")))))
    withLogLock(`${base}/${d}/log`, () => {
      for (const rel of rels.filter((r) => r.slice(0, r.lastIndexOf("/")) === d))
        try {
          fs.mkdirSync(P(dirname(`${snap}/files/${rel}`)), { recursive: true });
          snapFile(`${base}/${rel}`, `${snap}/files/${rel}`, store, start);
        } catch {}
    });
  fs.writeFileSync(P(`${snap}/.complete`), "");
};

// ── shell commands, after they run ───────────────────────────────────

/** A file's lines; none when it is missing or unreadable. */
const fileRows = (file: string): string[] => (isFile(file) ? rowsOf(readBytes(file) ?? "") : []);

/** How many of `lines` match re. */
const count = (lines: readonly string[], re: RegExp): number =>
  lines.filter((l) => re.test(l)).length;

const errMsg = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** Restores dst from snapshot copy src, atomically replacing a file or link with a new file. */
const restoreFile = (src: string, dst: string): string => {
  const tmp = `${dst}.${Math.random().toString(36).slice(2, 10)}.tmp`;
  try {
    fs.mkdirSync(P(dirname(dst)), { recursive: true });
    const st = fs.statSync(P(src));
    const bytes = fs.readFileSync(P(src));
    fs.writeFileSync(P(tmp), bytes, { mode: st.mode & 0o7777, flag: "wx" });
    fs.chmodSync(P(tmp), st.mode & 0o7777);
    fs.utimesSync(P(tmp), st.atime, st.mtime);
    const dstLst = lstat(dst);
    const dstIsDir =
      dstLst?.isDirectory() || (dstLst?.isSymbolicLink() && stat(dst)?.isDirectory());
    if (dstIsDir) fs.rmSync(P(dst), { recursive: true, force: true });
    fs.renameSync(P(tmp), P(dst));
    return "";
  } catch (e) {
    rmrf(tmp);
    return errMsg(e);
  }
};

/**
 * Copies plan now, about to be restored, to `<snapshot>.overwritten/<rel>`, which the day-old sweep
 * in snapshotPlans removes; an encoded id holds "." only before two hex digits, so the name is no
 * other call's. Returns the copy's path, or "" when there is nothing to keep or the copy fails.
 */
const keepReplaced = (snap: string, rel: string, now: string): string => {
  if (!isFile(now)) return "";
  const dst = `${snap}.overwritten/${rel}`;
  try {
    fs.mkdirSync(P(dirname(dst)), { recursive: true, mode: 0o700 });
    copyFile(now, dst);
    return dst;
  } catch {
    return "";
  }
};

const sameBytes = (a: string, b2: string): boolean => {
  const x = readBytes(a);
  return x !== undefined && x === readBytes(b2);
};

const LOG_PREFIX = "^(?:dropped )?pr[1-9][0-9]*: ";
const LOG_PREFIX_RE = new RegExp(LOG_PREFIX);
const LOG_VERBS = [
  new RegExp(`${LOG_PREFIX}stop `),
  new RegExp(`${LOG_PREFIX}review `),
  new RegExp(`${LOG_PREFIX}code-review `),
  new RegExp(`${LOG_PREFIX}red `),
  new RegExp(`${LOG_PREFIX}fix-failed `),
  new RegExp(`${LOG_PREFIX}approve `),
  new RegExp(`${LOG_PREFIX}cleared$`),
  new RegExp(`${LOG_PREFIX}reopened$`),
  new RegExp(`${LOG_PREFIX}auto-reopened$`),
];

/** The event suffix of a protected log line (after its plan prefix); undefined for other lines. */
const protectedEvent = (line: string): string | undefined =>
  LOG_VERBS.some((re) => re.test(line)) ? line.replace(LOG_PREFIX_RE, "") : undefined;

/**
 * Whether `after` lost or altered any protected log event from `before` (comparing event suffixes,
 * so `renumber` and `drop` prefix rewrites keep working while in-place edits of verdict/round/SHA
 * or deletions of protected lines are caught).
 */
const lostProtectedEvents = (before: readonly string[], after: readonly string[]): boolean => {
  const afterCounts = new Map<string, number>();
  for (const line of after) {
    const ev = protectedEvent(line);
    if (ev !== undefined) afterCounts.set(ev, (afterCounts.get(ev) ?? 0) + 1);
  }
  const beforeCounts = new Map<string, number>();
  for (const line of before) {
    const ev = protectedEvent(line);
    if (ev !== undefined) beforeCounts.set(ev, (beforeCounts.get(ev) ?? 0) + 1);
  }
  for (const [ev, n] of beforeCounts) if ((afterCounts.get(ev) ?? 0) < n) return true;
  return false;
};

/**
 * The shape of every line dev-stack.js and dev-check.js write to a stack log, as `renumber` and
 * `drop` relabel them too; a line a shell call adds in no such shape was written by something
 * else. A new line format in stack.ts or check.ts needs its pattern here. Tokens stay loose: a
 * missing Branch logs `at -`, and a forged line in the right shape passes anyway.
 */
const AT = "[^ ]+";
const ROUND = "\\([0-9]+/[0-9]+\\)";
const LOG_LINE = new RegExp(
  `^(?:stack: autopilot|${LOG_PREFIX}(?:approve (?:approved|auto-approved) at ${AT}|stop .+ at ${AT}|fix-failed ${ROUND} .*|cleared|reopened|auto-reopened|review [a-z-]+ ${ROUND} at ${AT}|code-review [a-z-]+ ${ROUND} at ${AT}|red pass ${AT} [^ ]* -- .*))$`,
);
/** A resume's or reopen's line: the user's alone. */
const USER_LINE = new RegExp(`${LOG_PREFIX}(?:cleared|reopened)$`);

/**
 * Removes from log `now` the lines it gained since `old` that `drop` selects, under the log's lock,
 * keeping every other line in its order. Returns the removed lines and the report's ending.
 */
const dropAdded = (
  old: string,
  now: string,
  drop: (line: string) => boolean,
): { removed: string[]; ending: string } =>
  withLogLock(now, (locked) => {
    const left = new Map<string, number>();
    for (const l of fileRows(old)) left.set(l, (left.get(l) ?? 0) + 1);
    const removed: string[] = [];
    const kept = fileRows(now).filter((l) => {
      const n = left.get(l) ?? 0;
      if (n > 0) {
        left.set(l, n - 1);
        return true;
      }
      if (!drop(l)) return true;
      removed.push(l);
      return false;
    });
    if (removed.length === 0) return { removed, ending: "" };
    try {
      replaceBytes(now, kept.map((l) => `${l}\n`).join(""));
      return { removed, ending: `They were removed.${locked ? "" : UNLOCKED}` };
    } catch (e) {
      return { removed, ending: `Could not remove them (${errMsg(e)}); tell the user.` };
    }
  });

/**
 * After a shell call: compares the cwd repository's plans with the snapshot and restores any
 * change only dev-stack, dev-check, or the user may make: a frozen or published plan changed,
 * moved, or deleted, an approved plan back below approved, a plan moved or deleted while the stack
 * log holds its lines, an unapproved plan moved to approved or later except by dev-stack approve,
 * an approved plan back to planning except by dev-stack auto-reopen, or a stack log that lost a
 * stop, review, code-review, red, fix-failed, or auto-reopen line. A plan auto-approved during the
 * command over a parent it restores below approved is restored too. A plan it restores loses the
 * approve and auto-reopened lines the command added for it, so its header and log agree.
 *
 * The plans are judged by the stack log as it stands after the call, so a change another process
 * made during the call and logged through dev-stack, such as the user's reopen with the revision,
 * review, and approval after it, or another session's approval and Status edits, is kept, and so is
 * the user's approval that dev-stack.js next or check logged while a command naming no dev CLI ran. A lost
 * log line is put back without dropping the lines added meanwhile. A resume or reopen line gained
 * during the call is kept and reported for the user to confirm: the user may have run it from
 * outside the call, and the check cannot tell it from one the command forged. A command still
 * running after the call returns (a background job) is never compared, a forged log line it cannot
 * tell from dev-stack's passes, and an unlogged change the user makes during the call to the same
 * repository's plans is restored as the agent's; the bytes it replaced are kept beside the
 * snapshots for a day.
 *
 * Returns the report, or undefined when there is nothing to report.
 */
export const bashPostCheck = (input: HookInput, ctx: GateCtx): string | undefined => {
  const snap = snapDir(input, ctx);
  if (snap === undefined) return undefined;
  if (!isFile(`${snap}/.complete`)) {
    // A snapshot cut short compares nothing, and stays no longer than its call.
    rmrf(snap);
    return undefined;
  }
  const msgs: string[] = [];
  const notes: string[] = [];
  let failed = "";
  try {
    postCheck(snap, ctx, msgs, notes);
  } catch (e) {
    failed = e instanceof Error ? e.message : String(e);
  } finally {
    rmrf(snap);
  }
  // What was restored before a failure is still reported, and the failure with it.
  const report =
    msgs.length === 0
      ? []
      : [
          `A shell command changed plans in a way only dev-stack.js, dev-check.js, or the user may (rules/plan-gate.md):\n${msgs.map((m) => `- ${m}`).join("\n")}\nChange Status and Tip with the Edit tool; any other change goes where rules/plan-changes.md says, or the user reopens the plan with dev-stack.js reopen.`,
        ];
  if (notes.length !== 0)
    report.push(
      `Plan changes made while this shell command ran were kept; tell the user:\n${notes.map((m) => `- ${m}`).join("\n")}`,
    );
  if (failed !== "")
    report.push(
      `The plan check after this shell command failed (${failed}) before it compared every plan; plans it did not reach went unchecked. Tell the user.`,
    );
  return report.length === 0 ? undefined : report.join("\n");
};

/** Ends a report line for a log rewritten after its lock wait ran out. */
const UNLOCKED =
  " Its lock was held past the wait, so a line appended at that moment may be lost; tell the user.";

/**
 * Puts the snapshot's lines back into log now: the snapshot's lines in their order, then each line
 * of now the snapshot lacks, in its order, under the log's lock; a missing log is restored whole.
 * Returns the report's ending.
 */
const restoreLines = (old: string, now: string): string => {
  // A log deleted, or its stack directory with it, comes back whole: no line was added to keep.
  if (!isFile(now)) {
    const err = restoreFile(old, now);
    return err === ""
      ? "Restored from before the command."
      : `Could not restore it (${err}); tell the user.`;
  }
  return withLogLock(now, (locked) => {
    try {
      const before = fileRows(old);
      const left = new Map<string, number>();
      for (const l of before) left.set(l, (left.get(l) ?? 0) + 1);
      const added = fileRows(now).filter((l) => {
        const n = left.get(l) ?? 0;
        if (n === 0) return true;
        left.set(l, n - 1);
        return false;
      });
      replaceBytes(now, [...before, ...added].map((l) => `${l}\n`).join(""));
      return `Its lost lines were put back; lines added during the command stay.${locked ? "" : UNLOCKED}`;
    } catch (e) {
      return `Could not restore its lines (${errMsg(e)}); tell the user.`;
    }
  });
};

/**
 * Compares the plans with the snapshot, restoring what the command may not change; adds to msgs,
 * and to notes what it kept for the user to confirm.
 */
const postCheck = (snap: string, ctx: GateCtx, msgs: string[], notes: string[]): void => {
  const scope = stripNewlines(readBytes(`${snap}/.scope`) ?? "");
  const base = `${scope}/docs/plans`;
  const files = `${snap}/files`;
  const lib = libFor(scope, ctx);
  const undone: string[] = [];
  const all = uniqSorted([...planFiles(files, 2), ...planFiles(base, 2)]);

  // Stack logs first: a lost stop or review line acts as the user's resume. A resume or reopen
  // line is the user's alone, refused before the call, but the user may run one from outside it, so
  // one gained is kept and reported: removing it would undo the user's reopen and the revision after
  // it. A line no dev CLI writes is removed.
  for (const rel of all) {
    if (!rel.endsWith("/log")) continue;
    const old = `${files}/${rel}`;
    const now = `${base}/${rel}`;
    const [before, after] = [fileRows(old), fileRows(now)];
    if (count(after, USER_LINE) > count(before, USER_LINE))
      notes.push(
        `${now}: it gained a resume or reopen line while the command ran. Only the user's dev-stack.js writes one, and the check cannot tell it from a forged one; the user confirms it was theirs; otherwise the user restores the plan and its log from before the command.`,
      );
    // Checked first without the lock, so a log with no such line never waits on it.
    if (isFile(now) && after.some((l) => !LOG_LINE.test(l))) {
      const { removed, ending } = dropAdded(old, now, (l) => !LOG_LINE.test(l));
      if (removed.length > 0)
        msgs.push(
          `${now}: it gained lines no dev CLI writes while the command ran: ${removed.join(" | ")}. ${ending}`,
        );
    }
    if (lostProtectedEvents(before, fileRows(now)))
      msgs.push(
        `${now}: it lost a line only dev-stack.js or dev-check.js writes. ${restoreLines(old, now)}`,
      );
    // A log the command created and left empty, such as by a refused write, holds nothing to keep.
    if (!isFile(old) && isFile(now) && stat(now)?.size === 0)
      try {
        fs.rmSync(P(now), { force: true });
      } catch {}
  }

  // Restores plan rel from its snapshot copy, or sets a plan new to the command to planning; a plan
  // undone joins undone, whose log lines the check then clears.
  const undo = (rel: string, why: string): void => {
    const old = `${files}/${rel}`;
    const now = `${base}/${rel}`;
    if (isFile(old)) {
      const kept = keepReplaced(snap, rel, now);
      const err = restoreFile(old, now);
      if (err === "") {
        msgs.push(
          `${now}: ${why}. Restored from before the command${kept ? `; the bytes it replaced are in ${kept}` : ""}.`,
        );
        undone.push(rel);
      } else msgs.push(`${now}: ${why}. Could not restore it (${err}); tell the user.`);
    } else if (lib.setHeader(now, [["Status", "planning"]])) {
      msgs.push(`${now}: ${why}. Set to 'Status: planning'.`);
      undone.push(rel);
    } else msgs.push(`${now}: ${why}. Could not set it to planning; tell the user.`);
  };

  const logCount = (plan: string, re: RegExp): number =>
    lib.logLines(plan).filter((l) => re.test(l)).length;
  const AUTO = /^approve auto-approved at /;
  const USER_APPROVAL = /^approve approved at /;
  const REOPENED = /^reopened$/;
  const ranCli = isFile(`${snap}/.cli`);
  // The user's own approval, made while a command that names no dev CLI ran and logged by
  // dev-stack.js next or check from outside it, at the plan's current spec.
  const userApproved = (old: string, now: string): boolean => {
    if (ranCli || lib.fieldOr(now, "Status") !== "approved") return false;
    const lines = lib.logLines(now).filter((l) => USER_APPROVAL.test(l));
    return (
      lines.length > logCount(old, USER_APPROVAL) &&
      lines[lines.length - 1] === `approve approved at ${lib.planHash(now) ?? ""}` &&
      lib.reviewState(now) === "ready"
    );
  };
  const keepApproval = (now: string): void => {
    notes.push(
      `${now}: it was approved while the command ran, and dev-stack.js logged the approval; the check kept it as the user's. When the user did not approve it, the user restores the plan and its log from before the command.`,
    );
  };

  for (const rel of all) {
    if (!/(^|\/)pr[1-9][0-9]*\.spec\.md$/.test(rel)) continue;
    const old = `${files}/${rel}`;
    const now = `${base}/${rel}`;
    const hasOld = isFile(old);
    const hasNew = isFile(now);
    if (hasOld && hasNew && sameBytes(old, now)) continue;
    if (hasOld) lib.reload([old]);
    if (hasNew) lib.reload([now]);
    let os = "";
    let ns = "";
    let or: number | undefined;
    let nr: number | undefined;
    let ob = "";
    let oSpec = "";
    let frozen = false;
    let why = "";
    // Raw Status values: a reviewed plan whose Tip comes later ranks reviewed.
    if (hasOld) {
      os = lib.fieldOr(old, "Status");
      or = statusRank(os);
      ob = lib.spec(old);
      oSpec = lib.fieldOr(old, "Spec");
      frozen = os === "published" || (or ?? 0) >= 1 || lib.approvedHash(old) !== "";
      // A reopen logged by the end of the call lifts the freeze, and the plan is judged as
      // unapproved from there, so a revision, review, and approval after it pass even when another
      // process wrote them during the call. The reopen is the user's, or dev-stack auto-reopen's
      // step: an approval of its own, never auto-reopened before, with an auto-reopened line. A
      // published plan stays a record.
      const reopened =
        logCount(now, REOPENED) > logCount(old, REOPENED) ||
        (os !== "approved" &&
          lib.approvalKind(old) === "auto-approved" &&
          lib.autoReopens(old) === 0 &&
          lib.autoReopens(now) === 1);
      if (frozen && os !== "published" && hasNew && reopened) frozen = false;
    }
    if (hasNew) {
      ns = lib.fieldOr(now, "Status");
      nr = statusRank(ns);
    }
    if (frozen) {
      if (!hasNew) why = `it is '${os}' and was moved or deleted`;
      else if (os === "published") why = "it is published and changed";
      else if (ns === "published" && !(os === "reviewed" && lib.passedAtTip(old)))
        why = `its Status was set to published from '${os}'; it becomes published only from reviewed with a logged review-code pass at its Tip, set by dev-publish.js`;
      else if (ns === "approved" && os !== "approved") {
        if (userApproved(old, now)) keepApproval(now);
        else why = "its Status was set to approved, which only the user sets";
      } else if (ns === "auto-approved" && os !== "auto-approved")
        why = "its Status was set to auto-approved, which only dev-stack.js approve sets";
      else if (lib.spec(now) !== ob || lib.fieldOr(now, "Spec") !== oSpec)
        why = `it is '${os}' and its spec changed; after approval only its Status and Tip lines change`;
      else if (!nr)
        why = `it is '${os}' and its Status went to '${ns}'; an approved plan never returns below approved`;
    } else if (!hasNew) {
      // A plan removed with its log lines left would hand its rounds and stops to the next plan
      // written at its number; dev-stack renumber and drop relabel them.
      const f = basename(rel).replace(/\.spec\.md$/, "");
      if (count(fileRows(`${dirname(now)}/log`), new RegExp(`^${f}: `)) !== 0)
        why =
          "it was moved or deleted while the stack log still holds its lines; dev-stack.js renumber moves a plan and drop removes one";
    } else if ((nr ?? 0) >= 1) {
      // Unapproved (or new) and now approved or later: only dev-stack approve's step passes:
      // auto-approved at the plan's hash with its review still holding and logged by dev-stack
      // review, as approve requires. The snapshot may predate the review, as when one call runs
      // dev-stack review and then approve, or another process approves the plan and moves its
      // Status on while the call runs.
      const autos = lib.logLines(now).filter((l) => AUTO.test(l));
      const approvedHere =
        lib.reviewState(now) === "ready" &&
        lib.reviewLogged(now) &&
        autos.length > logCount(old, AUTO) &&
        autos[autos.length - 1] === `approve auto-approved at ${lib.planHash(now) ?? ""}` &&
        lib.approvalKind(now) === "auto-approved";
      if (ns === "approved") {
        if (userApproved(old, now)) keepApproval(now);
        else why = "its Status was set to approved, which only the user sets";
      } else if (approvedHere) why = "";
      else if (ns !== "auto-approved")
        why = `its Status went from '${os || "none"}' to '${ns}', skipping approval`;
      else
        why =
          "its Status was set to auto-approved, which only dev-stack.js approve sets, on a ready plan whose review still holds";
    }
    if (why !== "") undo(rel, why);
  }

  // A plan restored after a move leaves the copy the move made: a plan new to the command holding
  // the bytes of a plan restored above is that copy, and goes.
  for (const rel of all) {
    const now = `${base}/${rel}`;
    if (!/(^|\/)pr[1-9][0-9]*\.spec\.md$/.test(rel) || isFile(`${files}/${rel}`) || !isFile(now))
      continue;
    const from = undone.find((u) => isFile(`${files}/${u}`) && sameBytes(`${files}/${u}`, now));
    if (from === undefined) continue;
    try {
      fs.rmSync(P(now), { force: true });
      msgs.push(
        `${now}: the copy the command made of ${base}/${from}, restored above, was removed.`,
      );
    } catch (e) {
      msgs.push(
        `${now}: a copy of ${base}/${from}, restored above; could not remove it (${errMsg(e)}); tell the user.`,
      );
    }
  }

  // A plan auto-approved during the command over a parent undone above to below approved is undone
  // too, as dev-stack approve takes a child only after its parent; repeated for the plans stacked
  // above it.
  const undoneDirs = (): string[] =>
    uniqSorted(undone.filter((r) => r.includes("/")).map((r) => r.slice(0, r.lastIndexOf("/"))));
  let again = true;
  while (again) {
    again = false;
    const list = undoneDirs().flatMap((d) =>
      planFiles(`${base}/${d}`, 1)
        .filter((n) => /^pr[1-9][0-9]*\.spec\.md$/.test(n))
        .map((n) => `${d}/${n}`),
    );
    for (const rel of list) {
      if (undone.includes(rel)) continue;
      const old = `${files}/${rel}`;
      const now = `${base}/${rel}`;
      if (!isFile(now)) continue;
      lib.reload([now]);
      if (lib.fieldOr(now, "Status") !== "auto-approved") continue;
      if (isFile(old)) {
        lib.reload([old]);
        if (statusRank(lib.fieldOr(old, "Status"))) continue;
      }
      const parent = lib.parent(now);
      if (
        !parent ||
        !undone.includes(parent.startsWith(`${base}/`) ? parent.slice(base.length + 1) : parent)
      )
        continue;
      lib.reload([parent]);
      if (statusRank(lib.fieldOr(parent, "Status"))) continue;
      undo(rel, "it was auto-approved over its parent, which this command left below approved");
      again = true;
    }
  }

  // A plan undone above keeps no approve or auto-reopened line the command added for it: left in,
  // one would disagree with the restored header, and an approve line would freeze the plan below
  // approved with no verb left but the user's reopen. Its review, code-review, and stop lines stay:
  // a dropped one would grant a round or clear a stop.
  const fail =
    "could not remove the approve and auto-reopened lines the command added for a plan undone above";
  // Rewrites log now without the approve and auto-reopened lines the command added for the plans
  // whose line prefixes are given; runs under the log's lock.
  const dropLines = (old: string, now: string, prefixes: readonly string[]): void => {
    const hasOld = isFile(old);
    const oldB = hasOld ? (readBytes(old) ?? "") : "";
    const newB = readBytes(now) ?? "";
    if (hasOld && oldB === newB) return;
    if (hasOld && newB.slice(0, oldB.length) !== oldB) {
      // Rewritten, as by renumber or drop: added lines cannot be told apart, and restoring it
      // would drop other plans' rounds and stops.
      msgs.push(
        `${now}: the command rewrote it alongside a change undone above, so its lines were left as they are; tell the user.`,
      );
      return;
    }
    const tail = rowsOf(newB.slice(oldB.length));
    const kept = tail
      .filter((l) => {
        const p = prefixes.find((x) => l.startsWith(x));
        if (p === undefined) return true;
        const r = l.slice(p.length);
        return !(r.startsWith("approve ") || r === "auto-reopened");
      })
      .map((l) => `${l}\n`)
      .join("");
    const content = oldB + kept;
    if (content === newB) return;
    try {
      if (!hasOld && content === "") fs.rmSync(P(now), { force: true });
      // One rename replaces the log, or a symlink standing at its path, so no moment leaves it
      // missing.
      else replaceBytes(now, content);
    } catch (e) {
      msgs.push(`${now}: ${fail} (${errMsg(e)}); tell the user.`);
      return;
    }
    msgs.push(
      `${now}: removed the approve and auto-reopened lines the command added for the plans undone above.`,
    );
  };

  for (const d of undoneDirs()) {
    const prefixes = undone
      .filter((r) => r.slice(0, r.lastIndexOf("/")) === d)
      .map((r) => `${basename(r).replace(/\.spec\.md$/, "")}: `);
    const old = `${files}/${d}/log`;
    const now = `${base}/${d}/log`;
    if (!isFile(now)) continue;
    withLogLock(now, (locked) => {
      const n = msgs.length;
      dropLines(old, now, prefixes);
      if (!locked && msgs.length > n) msgs[msgs.length - 1] += UNLOCKED;
    });
  }

  // A symlink or hard link to a plan file or stack directory lets an edit tool change a plan
  // through a path outside docs/plans: each gets its own copy again.
  for (const f of linkCandidates(base)) {
    const p = `${base}/${f}`;
    const st = stat(p);
    if (!(isLink(p) || (st?.isFile() && st.nlink > 1))) continue;
    const tmp = `${p}.gate.${process.pid}.${Math.random().toString(36).slice(2, 10)}`;
    try {
      const lst = lstat(p);
      const pIsDir = lst?.isDirectory() || (lst?.isSymbolicLink() && st?.isDirectory());
      if (pIsDir) {
        copyTree(p, tmp);
        fs.rmSync(P(p), { recursive: true, force: true });
        fs.renameSync(P(tmp), P(p));
      } else {
        const cst = fs.statSync(P(p));
        const bytes = fs.readFileSync(P(p));
        fs.writeFileSync(P(tmp), bytes, { mode: cst.mode & 0o7777, flag: "wx" });
        fs.chmodSync(P(tmp), cst.mode & 0o7777);
        fs.utimesSync(P(tmp), cst.atime, cst.mtime);
        fs.renameSync(P(tmp), P(p));
      }
    } catch (e) {
      rmrf(tmp);
      msgs.push(
        `${p}: a link to a plan that could not be replaced with a copy (${errMsg(e)}); tell the user.`,
      );
    }
  }
};

/**
 * Stack directories and plan files one or two levels under base, links followed, deepest names
 * first (`find -L … | sort -r`).
 */
const linkCandidates = (base: string): string[] => {
  const out: string[] = [];
  const keep = (name: string, st: fs.Stats): boolean =>
    (st.isDirectory() && /^[0-9].*_/s.test(name)) ||
    (st.isFile() && (name === "log" || PLAN_NAME.test(name)));
  let top: string[];
  try {
    top = fs.readdirSync(P(base), { encoding: "latin1" });
  } catch {
    return out;
  }
  for (const n of top) {
    const st = stat(`${base}/${n}`);
    if (!st) continue;
    if (keep(n, st)) out.push(n);
    if (!st.isDirectory()) continue;
    let sub: string[] = [];
    try {
      sub = fs.readdirSync(P(`${base}/${n}`), { encoding: "latin1" });
    } catch {}
    for (const c of sub) {
      const cst = stat(`${base}/${n}/${c}`);
      if (cst && keep(c, cst)) out.push(`${n}/${c}`);
    }
  }
  return out.sort(byteCompare).reverse();
};
