// The record guard on a shell command before it runs (record-guard.ts): resume and reopen are the
// user's, and only dev-stack and dev-check write the stack log, both matched as text. Heredoc bodies
// are data, not commands. Besides the patterns below, each command segment is read as shell words,
// quotes and escapes removed, so `re''sume`, a runner such as `timeout 60` or `xargs`, a keyword
// such as `then`, or a log path written relative to an earlier `cd` cannot hide a write.

import * as fs from "node:fs";
import { fileURLToPath } from "node:url";
import { b, stripNewlines } from "./bytes.ts";
import { gitGuard } from "./guard-git.ts";
import { snapshotPlans } from "./guard-snapshot.ts";
import { Block, block, type GateCtx, type HookInput, member, str } from "./hook-input.ts";
import { stripHeredocs } from "./serial-check.ts";
import { basename, dirname, P, realpathM } from "./sys.ts";

export const LOG_BLOCK =
  "The stack log is written only by dev-stack.js (review, code-review, approve, next, check, stop, fix-failed, renumber, drop, and autopilot's claim, release, and auto-reopen) and dev-check.js red (a proof rerun); next and check also record manual approvals. Resume and reopen are the user's. Read it, never write it (rules/plan-gate.md).";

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
  `(^|[^A-Za-z0-9_-])(tee|rm|mv|cp|truncate|dd|install|ln|perl|python3?(?:\\.[0-9]+)?|ruby|node|bun)(${SP}|$)|sed${SP}+(-[A-Za-z]+${SP}+)*-[A-Za-z]*i|sed${SP}+[^;&|\\n]*--in-place`,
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

/** One command segment's words, quotes and escapes removed, and its redirection targets. */
export type Segment = { words: string[]; redirects: string[] };

/**
 * Splits a shell command into segments at `;`, `&`, `|`, newlines, parentheses, braces, backticks,
 * and `$(`, outside single quotes, reading each segment's words with quotes and backslash escapes
 * removed. A redirection operator's next word is its target.
 */
export const segments = (cmd: string): Segment[] => {
  const out: Segment[] = [];
  let seg: Segment = { words: [], redirects: [] };
  let word = "";
  let inWord = false;
  let redirect = false;
  let quote = "";
  const endWord = () => {
    if (!inWord) return;
    if (redirect) seg.redirects.push(word);
    else seg.words.push(word);
    word = "";
    inWord = false;
    redirect = false;
  };
  const endSeg = () => {
    endWord();
    if (seg.words.length > 0 || seg.redirects.length > 0) out.push(seg);
    seg = { words: [], redirects: [] };
    redirect = false;
  };
  for (let i = 0; i < cmd.length; i++) {
    const c = cmd[i] as string;
    if (quote === "'") {
      if (c === "'") quote = "";
      else word += c;
      continue;
    }
    if (c === "\\" && i + 1 < cmd.length) {
      const next = cmd[++i] as string;
      if (next !== "\n") {
        word += next;
        inWord = true;
      }
      continue;
    }
    if (quote === '"') {
      if (c === '"') quote = "";
      else if (c === "`" || (c === "$" && cmd[i + 1] === "(")) {
        if (c === "$") i++;
        endSeg();
      } else {
        // After a substitution opens, the rest of the quote is a word of the next segment.
        word += c;
        inWord = true;
      }
      continue;
    }
    if (c === "'" || c === '"') {
      quote = c;
      inWord = true;
    } else if (c === ">" || (c === "<" && cmd[i + 1] !== "<")) {
      // A descriptor number before it is no word; `>&N` and `>&-` write no file.
      if (/^[0-9]*$/.test(word) && !redirect) {
        word = "";
        inWord = false;
      } else endWord();
      while (cmd[i + 1] === ">" || cmd[i + 1] === "|") i++;
      if (cmd[i + 1] === "&") {
        i++;
        if (/[0-9-]/.test(cmd[i + 1] ?? "")) {
          while (/[0-9-]/.test(cmd[i + 1] ?? "")) i++;
          continue;
        }
      }
      redirect = c === ">";
    } else if (c === "&" && cmd[i + 1] === ">") {
      endWord();
      i++;
      while (cmd[i + 1] === ">") i++;
      redirect = true;
    } else if (
      /[;&|\n()`]/.test(c) ||
      (c === "$" && cmd[i + 1] === "(") ||
      // A brace groups commands only as a word of its own; inside one, as in `@{u}`, it is text.
      ((c === "{" || c === "}") && !inWord)
    ) {
      if (c === "$") i++;
      endSeg();
    } else if (/[ \t\v\f\r]/.test(c)) endWord();
    else {
      word += c;
      inWord = true;
    }
  }
  endSeg();
  return out;
};

/** Words a segment may start with before the command it runs, each with how many arguments it takes. */
const PREFIX_WORDS = new Set([
  "then",
  "do",
  "else",
  "elif",
  "if",
  "while",
  "until",
  "!",
  "time",
  "exec",
  "env",
  "command",
  "builtin",
  "sudo",
  "nohup",
  "nice",
  "xargs",
  "timeout",
  "stdbuf",
  "node",
  "bun",
  "deno",
  "run",
  "bash",
  "sh",
  "zsh",
  "dash",
  "ksh",
]);

/** Shell executables whose `-c` (or combined short flag ending in `c`) runs a command string. */
const SHELL_WRAPPERS = new Set(["bash", "sh", "zsh", "dash", "ksh"]);

/** Wrapper flags that consume the next word as their argument, per wrapper command. */
const WRAPPER_FLAGS_WITH_ARG: Readonly<Record<string, ReadonlySet<string>>> = {
  node: new Set([
    "-r",
    "--require",
    "--import",
    "--loader",
    "--experimental-loader",
    "--env-file",
    "--env-file-if-exists",
  ]),
  bun: new Set(["-r", "--preload", "--env-file"]),
  deno: new Set(["--import-map", "--config", "-c", "--env-file"]),
  env: new Set(["-u", "--unset", "-C", "--chdir", "-S", "--split-string"]),
  timeout: new Set(["-s", "--signal", "-k", "--kill-after"]),
  sudo: new Set([
    "-u",
    "--user",
    "-g",
    "--group",
    "-h",
    "--host",
    "-p",
    "--prompt",
    "-C",
    "-U",
    "-D",
  ]),
  nice: new Set(["-n", "--adjustment"]),
  xargs: new Set(["-I", "-n", "-P", "-L", "-d", "-E", "-s", "-a", "-J", "-R", "-S"]),
  bash: new Set(["--rcfile", "--init-file", "-o", "+o", "-O", "+O"]),
  sh: new Set(["-o", "+o"]),
  zsh: new Set(["-o", "+o"]),
  dash: new Set(["-o", "+o"]),
  ksh: new Set(["-o", "+o"]),
  stdbuf: new Set(["-i", "-o", "-e"]),
};

/** The words of a segment from the command it runs: prefix words, options, flag values, durations, and assignments skipped. */
export const commandWords = (words: readonly string[]): string[] => {
  let k = 0;
  let wrapper = "";
  while (k < words.length) {
    const w = words[k] as string;
    const base = w.slice(w.lastIndexOf("/") + 1);
    if (PREFIX_WORDS.has(base)) {
      wrapper = base;
      k++;
      continue;
    }
    if (wrapper === "bash" && /^[-+][A-Za-z]*[oO]$/.test(w)) {
      k += k + 1 < words.length ? 2 : 1;
      continue;
    }
    if (SHELL_WRAPPERS.has(wrapper) && /^[-+][A-Za-z]*o$/.test(w)) {
      k += k + 1 < words.length ? 2 : 1;
      continue;
    }
    if (/^-/.test(w)) {
      k++;
      if (WRAPPER_FLAGS_WITH_ARG[wrapper]?.has(w) && k < words.length) k++;
      continue;
    }
    if (/^[0-9]+(\.[0-9]+)?[smhd]?$/.test(w) || /^[A-Za-z_][A-Za-z0-9_]*=/.test(w)) {
      k++;
      continue;
    }
    break;
  }
  return words.slice(k);
};

/**
 * If a segment invokes a shell (`sh`/`bash`/`zsh`/`dash`/`ksh`) with `-c` (or a combined short
 * flag ending in `c`), returns the command string argument, or for `eval` its words joined;
 * otherwise undefined.
 */
export const shellInnerCmd = (words: readonly string[]): string | undefined => {
  let k = 0;
  let wrapper = "";
  let inShell = false;
  while (k < words.length) {
    const w = words[k] as string;
    const base = w.slice(w.lastIndexOf("/") + 1);
    if (inShell && /^-[A-Za-z]*c$/.test(w) && k + 1 < words.length) return words[k + 1];
    if (
      inShell &&
      (/^[-+][A-Za-z]*o$/.test(w) || (wrapper === "bash" && /^[-+][A-Za-z]*O$/.test(w)))
    ) {
      k += k + 1 < words.length ? 2 : 1;
      continue;
    }
    // eval runs its words joined as one command, as `bash -c` runs its string.
    if (w === "eval" && !inShell)
      return k + 1 < words.length ? words.slice(k + 1).join(" ") : undefined;
    if (PREFIX_WORDS.has(base)) {
      wrapper = base;
      inShell = SHELL_WRAPPERS.has(base);
      k++;
      continue;
    }
    if (/^-/.test(w)) {
      k++;
      if (WRAPPER_FLAGS_WITH_ARG[wrapper]?.has(w) && k < words.length) k++;
      continue;
    }
    if (/^[0-9]+(\.[0-9]+)?[smhd]?$/.test(w) || /^[A-Za-z_][A-Za-z0-9_]*=/.test(w)) {
      k++;
      continue;
    }
    break;
  }
  return undefined;
};

/**
 * If a segment invokes `node` or `bun` (after any wrapper prefixes/assignments), returns its
 * script argument (or "" for inline eval like `-e`) and all words after the runtime binary.
 */
const findNodeOrBun = (
  words: readonly string[],
): { script: string; args: readonly string[] } | undefined => {
  let k = 0;
  let wrapper = "";
  while (k < words.length) {
    const w = words[k] as string;
    const base = w.slice(w.lastIndexOf("/") + 1);
    if (base === "node" || base === "bun") {
      const rest = words.slice(k + 1);
      let j = 0;
      let inlineEval = false;
      const flags = WRAPPER_FLAGS_WITH_ARG[base];
      while (j < rest.length) {
        const a = rest[j] as string;
        if (a === "--") {
          j++;
          break;
        }
        if (a === "-e" || a === "--eval" || a === "-p" || a === "--print") {
          inlineEval = true;
          break;
        }
        if (a.startsWith("-")) {
          j++;
          if (flags?.has(a) && j < rest.length) j++;
          continue;
        }
        break;
      }
      return { script: inlineEval ? "" : (rest[j] ?? ""), args: rest };
    }
    if (PREFIX_WORDS.has(base)) {
      wrapper = base;
      k++;
      continue;
    }
    if (/^-/.test(w)) {
      k++;
      if (WRAPPER_FLAGS_WITH_ARG[wrapper]?.has(w) && k < words.length) k++;
      continue;
    }
    if (/^[0-9]+(\.[0-9]+)?[smhd]?$/.test(w) || /^[A-Za-z_][A-Za-z0-9_]*=/.test(w)) {
      k++;
      continue;
    }
    break;
  }
  return undefined;
};

/** Whether a segment runs dev-stack resume or reopen, however quoted or prefixed. */
const runsUserVerb = (words: readonly string[]): string => {
  const [cli = "", ...rest] = commandWords(words);
  const name = cli.slice(cli.lastIndexOf("/") + 1);
  const args = rest.filter((w) => !w.startsWith("-"));
  if (/^dev-stack(\.(sh|ts|js))?$/.test(name)) {
    const verb = args[0] ?? "";
    return verb === "resume" || verb === "reopen" ? verb : "";
  }
  if (/^dev-stack-command\.(ts|js)$/.test(name)) {
    const m = /^dev-stack-(resume|reopen)$/.exec(args[0] ?? "");
    return m?.[1] ?? "";
  }
  return "";
};

/** A stack log's path under docs/plans, or relative from a stack directory's parent or itself. */
const LOG_FILE = /(^|\/)(?:plans\/)?[0-9]+_[a-z0-9-]+\/log$/;

/** `p` with `.` segments, repeated slashes, and `dir/..` pairs folded, as text. */
const fold = (p: string): string => {
  const abs = p.startsWith("/");
  const parts: string[] = [];
  for (const part of p.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === ".." && parts.length > 0 && parts[parts.length - 1] !== "..") parts.pop();
    else parts.push(part);
  }
  return (abs ? "/" : "") + parts.join("/");
};

/** The words a brace expansion such as `log{,.bak}` yields, at most 64; `word` alone without one. */
const braceWords = (word: string): string[] => {
  let words = [word];
  for (let more = true; more; ) {
    more = false;
    words = words
      .flatMap((w) => {
        const m = /\{([^{}]*,[^{}]*)\}/.exec(w);
        if (m === null) return [w];
        more = true;
        const tail = w.slice(m.index + m[0].length);
        return (m[1] as string).split(",").map((p) => `${w.slice(0, m.index)}${p}${tail}`);
      })
      .slice(0, 64);
  }
  return words;
};

/** Whether `word`, named from `dir` (the command's cd target so far, "" for none), is a stack log. */
const isLogPath = (word: string, dir: string): boolean =>
  braceWords(word).some((w) => {
    const named = dir === "" || w.startsWith("/") ? w : `${dir}/${w}`;
    return LOG_FILE.test(fold(named));
  });

/** A tool that writes the files it names. */
const WRITE_TOOLS =
  /^(tee|rm|mv|cp|truncate|dd|install|ln|perl|python3?(?:\.[0-9]+)?|ruby|node|bun|sed|awk|gawk)$/;

/**
 * The record-guard refusal a command's words earn, or "": a user verb, or a stack log written by
 * a redirection or a write tool, with relative paths read from the command's earlier `cd`.
 */
const wordsBlock = (cmd: string, ctx: GateCtx, startDir = "", depth = 0): string => {
  if (depth > 4) return "";
  let dir = startDir;
  for (const seg of segments(cmd)) {
    const inner = shellInnerCmd(seg.words);
    if (inner !== undefined) {
      const sub = wordsBlock(inner, ctx, dir, depth + 1);
      if (sub !== "") return sub;
      continue;
    }
    const verb = runsUserVerb(seg.words);
    if (verb !== "") return verb;
    if (seg.redirects.some((r) => isLogPath(r, dir))) return "log";
    const words = commandWords(seg.words);
    const tool = words[0] ?? "";
    if (tool === "cd" || tool === "pushd") {
      const to = words.slice(1).find((w) => !w.startsWith("-")) ?? "";
      dir = to.startsWith("/") || dir === "" ? to : `${dir}/${to}`;
      continue;
    }
    // A node or bun script that is not a dev CLI may write anything it names.
    const nodeCall = findNodeOrBun(seg.words);
    if (nodeCall !== undefined) {
      if (!(nodeCall.script !== "" && isDevCli(nodeCall.script, ctx))) {
        if (nodeCall.args.some((w) => isLogPath(w, dir))) return "log";
      }
      continue;
    }
    const name = tool.slice(tool.lastIndexOf("/") + 1);
    if (!WRITE_TOOLS.test(name)) continue;
    if (name === "sed" && !words.some((w) => /^-[A-Za-z]*i|^--in-place/.test(w))) continue;
    if ((name === "awk" || name === "gawk") && !words.some((w) => w === "inplace" || /^-i/.test(w)))
      continue;
    // cp, install, and ln write only their last operand; with -t, any operand names what they write.
    const written =
      (name === "cp" || name === "install" || name === "ln") &&
      !words.some((w) => /^-[A-Za-z]*t|^--target-directory/.test(w))
        ? words
            .slice(1)
            .filter((w) => !w.startsWith("-"))
            .slice(-1)
        : words.slice(1);
    if (written.some((w) => isLogPath(w, dir))) return "log";
  }
  return "";
};

/** Replaces single- and double-quoted string contents with spaces so regexes skip literal text. */
const blankQuoted = (src: string): string => {
  let out = "";
  let quote = "";
  for (let i = 0; i < src.length; i++) {
    const c = src[i] as string;
    if (quote === "'") {
      if (c === "'") quote = "";
      out += " ";
      continue;
    }
    if (c === "\\" && i + 1 < src.length) {
      out += quote === '"' ? "  " : src.slice(i, i + 2);
      i++;
      continue;
    }
    if (quote === '"') {
      if (c === '"') quote = "";
      out += " ";
      continue;
    }
    if (c === "'" || c === '"') {
      quote = c;
      out += " ";
      continue;
    }
    out += c;
  }
  return out;
};

/** Splits a command into its top-level segments, outside quotes, for per-segment pattern checks. */
const textSegments = (cmd: string): string[] => {
  const out: string[] = [];
  let cur = "";
  let quote = "";
  for (let i = 0; i < cmd.length; i++) {
    const c = cmd[i] as string;
    if (quote !== "") {
      if (c === "\\" && quote === '"') {
        cur += c + (cmd[++i] ?? "");
        continue;
      }
      if (c === quote) quote = "";
      cur += c;
      continue;
    }
    if (c === "'" || c === '"') {
      quote = c;
      cur += c;
    } else if (c === "\\") cur += c + (cmd[++i] ?? "");
    else if (c === ";" || c === "\n" || (c === "|" && cmd[i + 1] !== "|" && cmd[i - 1] !== ">")) {
      out.push(cur);
      cur = "";
    } else if ((c === "&" && cmd[i + 1] === "&") || (c === "|" && cmd[i + 1] === "|")) {
      out.push(cur);
      cur = "";
      i++;
    } else if (c === "&" && cmd[i - 1] !== ">" && cmd[i + 1] !== ">") {
      out.push(cur);
      cur = "";
    } else cur += c;
  }
  out.push(cur);
  return out;
};

/** A heredoc's line that runs its body: a shell, or an interpreter that can write a file. */
const FEEDS_RUNTIME =
  /(^|[ \t;|&(/])(?:bash|sh|zsh|dash|ksh|python3?(?:\.[0-9]+)?|node|bun|deno|perl|ruby|php|tee|dd|awk|gawk|sed)(?=[ \t;|&)]|$)/;

const userBlock = (verb: string): never =>
  block(
    `dev-stack.js ${verb} is the user's alone: it clears a stop, grants more rounds or fix attempts, or reopens an approved plan. Report the stop and what the user would decide (rules/plan-stops.md).`,
  );

/**
 * Whether text segment `seg` is a single cp, install, or ln whose destination, its last operand,
 * is no stack log, so a log it names is only read; with -t any operand may be the one written.
 */
const copiesFromLog = (seg: string): boolean => {
  const parsed = segments(seg);
  if (parsed.length !== 1 || (parsed[0]?.redirects.length ?? 0) > 0) return false;
  const words = commandWords(parsed[0]?.words ?? []);
  const name = (words[0] ?? "").slice((words[0] ?? "").lastIndexOf("/") + 1);
  if (name !== "cp" && name !== "install" && name !== "ln") return false;
  if (words.some((w) => /^-[A-Za-z]*t|^--target-directory/.test(w))) return false;
  const last = words.filter((w, i) => i > 0 && !w.startsWith("-")).at(-1) ?? "";
  return last !== "" && !LOG_RE.test(` ${last}`);
};

export const shellGuard = (input: HookInput, ctx: GateCtx): void => {
  const cmd = str(member(input["tool_input"], "command")) ?? "";
  // A heredoc body is data unless a shell or an interpreter runs it. The user verbs are read
  // without any body, so a commit message that names one passes; the log checks keep a body that a
  // shell, python3, node, or perl runs, so a script that writes the log still blocks.
  const commands = stripHeredocs(cmd);
  const scripts = stripHeredocs(cmd, FEEDS_RUNTIME);
  const user = USER_RE.exec(commands);
  if (user) userBlock(user[0].includes("reopen") ? "reopen" : "resume");
  const verb = wordsBlock(commands, ctx);
  if (verb !== "" && verb !== "log") userBlock(verb);
  if (wordsBlock(scripts, ctx) === "log") block(LOG_BLOCK);
  // Redirections to /dev/null or another descriptor write nothing.
  const probe = stripNewlines(
    scripts
      .split("\n")
      .map((l) =>
        l.replace(new RegExp(`[0-9]*>>?${SP}*/dev/null`, "g"), "").replace(/[0-9]*>&[0-9-]/g, ""),
      )
      .join("\n"),
  );
  if (REDIR_RE.test(blankQuoted(probe))) block(LOG_BLOCK);
  // The dev CLIs run under node write the log only through dev-stack or dev-check, so node in that
  // position is no writing tool; node -e, other scripts, and bun in any form still are. A log path
  // and a writing tool count only within one segment, so reading the log beside an unrelated rm
  // passes.
  // A heredoc's body feeds the command on its first line, so a command with one is judged whole.
  for (const seg of probe.includes("<<") ? [probe] : textSegments(probe)) {
    const tools = seg.replace(NODE_RE, (all, lead: string, _q, path: string) =>
      isDevCli(path, ctx) ? lead : all,
    );
    if (LOG_RE.test(seg) && WRITE_RE.test(tools) && !copiesFromLog(seg)) block(LOG_BLOCK);
  }
  // The protected-branch guard is best effort: its own failure never skips the snapshot, and it
  // reaches the caller after it, which passes the call with a warning.
  let failed: unknown;
  try {
    gitGuard(commands, ctx);
  } catch (e) {
    if (e instanceof Block) throw e;
    failed = e;
  }
  snapshotPlans(input, ctx);
  if (failed !== undefined) throw failed;
};
