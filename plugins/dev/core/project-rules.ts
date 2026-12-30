// The files that hold a project's rules (../rules/project-rules.md): which AGENTS.md and CLAUDE.md
// files apply to a set of paths, and which Markdown files each of them mentions.

import * as path from "node:path";
import { byteCompare, rowsOf, trimSpace } from "./bytes.ts";
import { fail, type Output } from "./cli.ts";
import { type Env, git, isDir, isFile, readBytes, realpathM } from "./sys.ts";

/** The instruction files of a scope, the first taking precedence. */
const INSTRUCTION_FILES = ["AGENTS.md", "CLAUDE.md"] as const;

/** Version and changelog files, which never hold rules and change with every release. */
const RELEASE_LOG = /^(versions?[0-9]*|changelog([-_.].*)?)\.md$/i;

/** A mention of a Markdown path. Classes are ASCII: `\s` matches a byte of UTF-8 `à`. */
const MENTION = /[^ \t\v\f\r`()[\]<>"'|,;*{}$]+\.md(?![A-Za-z0-9-]|_+[A-Za-z0-9])/gi;

// A backtick fence's info string holds no backtick, or the line is inline code; a closing fence has none.
// A fence may open on a list item's or a quote's own line.
const FENCE = /^((?:[ \t>]|[*+-][ \t]|[0-9]+[.)][ \t])*)(?:(`{3,})[^`]*|(~{3,})[^\n]*)$/;
const FENCE_END = /^[ \t]*(`{3,}|~{3,})[ \t\r]*$/;

type Source = { path: string; bytes: string };
type Checkout = { top: string; files: Set<string> };

/** The checkout at `dir`: its root, and every file Git tracks or does not ignore. */
const checkoutAt = (dir: string, env: Env): Checkout => {
  const top = git(["rev-parse", "--show-toplevel"], { cwd: dir, env });
  if (top.code !== 0) fail(`BLOCK not a Git checkout: ${dir}`);
  const root = top.stdout.replace(/\n$/, "");
  const ls = git(["ls-files", "-z", "-c", "-o", "--exclude-standard"], { cwd: root, env });
  if (ls.code !== 0) fail(`BLOCK cannot list files: ${trimSpace(ls.stderr)}`);
  return { top: root, files: new Set(ls.stdout.split("\0").filter((f) => f !== "")) };
};

const present = (co: Checkout, file: string): boolean =>
  co.files.has(file) && isFile(`${co.top}/${file}`);

/** The column text ends at, with tab stops of four. */
const width = (text: string): number => {
  let n = 0;
  for (const c of text) n += c === "\t" ? 4 - (n % 4) : 1;
  return n;
};

/**
 * For each row, the index of the row that opens its code fence, or -1 outside one; and each
 * opener without a closing row. A fence also ends with the quote or list item it opened in.
 */
const fencesOf = (rows: readonly string[]): { of: number[]; unclosed: number[] } => {
  const unclosed: number[] = [];
  let open = -1;
  let mark = "";
  let quoted = false;
  let indent = 0;
  const of = rows.map((row, i) => {
    if (open >= 0) {
      const left = quoted
        ? !/^[ \t]*>/.test(row)
        : trimSpace(row) !== "" && width(/^[ \t]*/.exec(row)?.[0] ?? "") < indent;
      if (!left) {
        const at = open;
        const end = FENCE_END.exec(quoted ? row.replace(/^[ \t>]+/, "") : row)?.[1] ?? "";
        if (end[0] === mark[0] && end.length >= mark.length) open = -1;
        return at;
      }
      unclosed.push(open);
      open = -1;
    }
    const m = FENCE.exec(row);
    if (!m) return -1;
    const [, prefix = "", ticks, tildes] = m;
    open = i;
    mark = ticks ?? tildes ?? "";
    quoted = prefix.includes(">");
    indent = /[^ \t]/.test(prefix) ? width(prefix) : 0;
    return i;
  });
  if (open >= 0) unclosed.push(open);
  return { of, unclosed };
};

/** The Markdown files a scope's instruction files mention outside code fences, with each place. */
const mentions = (co: Checkout, dir: string, sources: readonly Source[]) => {
  const refs = new Map<string, Set<string>>();
  const warnings = new Set<string>();
  /** The file a mention names, and where it would be from this directory. */
  const resolve = (raw: string): [string, string] | undefined => {
    const near = path.posix.normalize(`${dir === "." ? "" : `${dir}/`}${raw}`);
    if (!raw.startsWith("/") && present(co, near)) return [near, near];
    const far = path.posix.normalize(raw.replace(/^(\.{0,2}\/)+/, ""));
    return present(co, far) ? [far, near] : undefined;
  };
  for (const s of sources) {
    const rows = rowsOf(s.bytes);
    const { of: fences, unclosed } = fencesOf(rows);
    for (const i of unclosed)
      warnings.add(`warn ${s.path}:${i + 1}: code fence never closes; it can hide mentions`);
    for (const [i, row] of rows.entries()) {
      if (fences[i] !== -1) continue;
      for (const m of row.matchAll(MENTION)) {
        const raw = m[0].replace(/^@/, "");
        if (raw.includes("://") || raw.startsWith("~") || /(^|\/)\.md$/i.test(raw)) continue;
        // The tail of a placeholder or glob, such as `<pkg>/README.md`, `**/README.md`, or `{a,b}/README.md`.
        if (/[>*}]/.test(row[m.index - 1] ?? "") && raw.startsWith("/")) continue;
        // Underscores before a path can be emphasis: `_docs/a.md_`.
        const plain = raw.replace(/^_+@?/, "");
        const [hit, near] = resolve(raw) ?? resolve(plain) ?? [];
        const name = path.posix.basename(hit ?? plain);
        if (RELEASE_LOG.test(name)) continue;
        const where = `${s.path}:${i + 1}`;
        if (hit === undefined) {
          // The tail of a placeholder, such as `<role>/SKILL.md`.
          if (/[>*}]/.test(row[m.index - 1] ?? "") && /^[/._-]/.test(raw)) continue;
          if (raw.includes("/")) warnings.add(`warn ${where}: ${m[0]} names no file`);
          continue;
        }
        if (hit !== near && /^\.{1,2}\//.test(raw))
          warnings.add(
            `warn ${where}: ${m[0]} does not resolve from its directory; read as ${hit}`,
          );
        // An instruction file at or above this directory already covers this whole scope.
        const at = path.posix.dirname(hit);
        const covers = at === "." || `${dir}/`.startsWith(`${at}/`);
        if (covers && (INSTRUCTION_FILES as readonly string[]).includes(name)) continue;
        refs.set(hit, (refs.get(hit) ?? new Set()).add(where));
      }
    }
  }
  return { refs, warnings };
};

/** The instruction files in `dir`. */
const sourcesAt = (co: Checkout, dir: string): Source[] => {
  const sources: Source[] = [];
  for (const name of INSTRUCTION_FILES) {
    const file = dir === "." ? name : `${dir}/${name}`;
    if (!present(co, file)) continue;
    const bytes = readBytes(`${co.top}/${file}`);
    if (bytes === undefined) return fail(`BLOCK cannot read ${file}`);
    // A link to, or a copy of, the file before it adds nothing.
    if (!sources.some((s) => s.bytes === bytes)) sources.push({ path: file, bytes });
  }
  return sources;
};

/** `p` relative to the checkout's root; "." is the root. */
const relative = (co: Checkout, p: string): string => {
  if (!p.startsWith("/")) {
    const at = path.posix.normalize(`${co.top}/${p}`).replace(/\/+$/, "");
    if (at === co.top) return ".";
    if (!at.startsWith(`${co.top}/`)) fail(`BLOCK outside the checkout: ${p}`);
    return at.slice(co.top.length + 1);
  }
  const norm = path.posix.normalize(p).replace(/\/+$/, "") || "/";
  if (norm === co.top) return ".";
  if (norm.startsWith(`${co.top}/`)) return norm.slice(co.top.length + 1);
  const topReal = realpathM(co.top, "/");
  const parts = norm.split("/").filter(Boolean);
  let cur = "";
  for (let i = 0; i < parts.length; i++) {
    cur += `/${parts[i]}`;
    if (realpathM(cur, "/") === topReal) {
      const rest = parts.slice(i + 1).join("/");
      return rest === "" ? "." : rest;
    }
  }
  fail(`BLOCK outside the checkout: ${p}`);
};

/** Lists the scopes of the given paths, root first, each with the Markdown files it mentions. */
export const projectRules = (
  cwd: string,
  env: Env,
  argv: readonly string[],
  o: Output,
  usage: () => never,
): number => {
  let at: string | undefined;
  const args: string[] = [];
  const rest = argv.slice(1);
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i] as string;
    if (!a.startsWith("--")) args.push(a);
    else {
      const value = rest[++i];
      if (a !== "--cwd" || at !== undefined || value === undefined || value === "") return usage();
      at = value.startsWith("/") ? value : `${cwd}/${value}`;
    }
  }
  if (args.length === 0) usage();
  at ??= cwd;
  if (!isDir(at)) fail(`BLOCK no directory: ${at}`);
  const co = checkoutAt(at, env);

  const dirs = new Set<string>(["."]);
  const add = (from: string) => {
    for (let d = from; d !== "."; d = path.posix.dirname(d)) dirs.add(d);
  };
  for (const p of args) {
    if (p.startsWith('"'))
      fail(`BLOCK Git quoted this path: ${p}; list the paths with git -c core.quotePath=false`);
    const rel = relative(co, p);
    if (rel !== "." && !isDir(`${co.top}/${rel}`)) {
      add(path.posix.dirname(rel));
      continue;
    }
    // A directory stands for every file under it.
    add(rel);
    for (const f of co.files)
      if (rel === "." || f.startsWith(`${rel}/`)) add(path.posix.dirname(f));
  }
  const depth = (d: string) => (d === "." ? 0 : d.split("/").length);
  let found = false;
  for (const dir of [...dirs].sort((x, y) => depth(x) - depth(y) || byteCompare(x, y))) {
    const sources = sourcesAt(co, dir);
    if (sources.length === 0) continue;
    found = true;
    const { refs, warnings } = mentions(co, dir, sources);
    for (const w of warnings) o.out(`${w}\n`);
    const under = dir === "." ? "**" : `${dir}/**`;
    o.out(`scope ${dir} | applies to ${under} | ${sources.map((s) => s.path).join(", ")}\n`);
    for (const [ref, places] of [...refs].sort(([x], [y]) => byteCompare(x, y)))
      o.out(`  ref ${ref} | mentioned at ${[...places].join(", ")}\n`);
  }
  if (!found) o.out("no project rules apply\n");
  return 0;
};
