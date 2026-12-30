// The record guard on a shell command before it runs (record-guard.ts): resume, reopen, and
// approve --user are the user's, and only dev-stack and dev-check write the stack log. Each command segment is read as
// shell words, quotes and escapes removed, so a runner such as `timeout 60` or `xargs`, a keyword
// such as `then`, a `bash -c` string, or a log path written relative to an earlier `cd` is read as
// the command it runs. Heredoc bodies are data unless a shell runs them. It catches mistakes and
// shortcuts, not evasion (../rules/plan-gate.md): a write it misses is undone by the check after
// the call (guard-snapshot.ts).

import { gitGuard } from "./guard-git.ts";
import { snapshotPlans } from "./guard-snapshot.ts";
import { Block, block, type GateCtx, type HookInput, member, str } from "./hook-input.ts";
import { stripHeredocs } from "./serial-check.ts";
import { basename } from "./sys.ts";

export const LOG_BLOCK =
  "The stack log is written only by dev-stack.js (review, code-review, approve, next, check, stop, fix-failed, renumber, drop, and autopilot's claim, release, and auto-reopen) and dev-check.js red (a proof rerun); next and check also record manual approvals. Approve --user, resume, and reopen are the user's. Read it, never write it (rules/plan-gate.md).";

// ── shell commands, before they run ──────────────────────────────────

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

/** Whether `path` names one of this plugin's dev CLIs, by its file name. */
const isDevCli = (path: string): boolean => DEV_CLIS.has(basename(path));

/** One command segment's words, quotes and escapes removed, and its redirection targets. */
type Segment = { words: string[]; redirects: string[] };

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
 * flag ending in `c`), returns the command string argument; otherwise undefined.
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

/** Whether a segment runs a user-only command, however quoted or prefixed. */
const runsUserVerb = (words: readonly string[]): string => {
  const [cli = "", ...rest] = commandWords(words);
  const name = cli.slice(cli.lastIndexOf("/") + 1);
  const args = rest.filter((w) => !w.startsWith("-"));
  if (/^dev-stack(\.(sh|ts|js))?$/.test(name)) {
    const verb = args[0] ?? "";
    if (verb === "resume" || verb === "reopen") return verb;
    if (verb === "approve" && rest.includes("--user")) return "approve --user";
    return "";
  }
  if (/^dev-stack-command\.(ts|js)$/.test(name)) {
    const m = /^dev-stack-(resume|reopen|approve)$/.exec(args[0] ?? "");
    const verb = m?.[1] ?? "";
    return verb === "approve" ? "approve --user" : verb;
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

/** Whether `word`, named from `dir` (the command's cd target so far, "" for none), is a stack log. */
const isLogPath = (word: string, dir: string): boolean => {
  const named = dir === "" || word.startsWith("/") ? word : `${dir}/${word}`;
  return LOG_FILE.test(fold(named));
};

/** A tool that writes the files it names. */
const WRITE_TOOLS =
  /^(tee|rm|mv|cp|truncate|dd|install|ln|perl|python3?(?:\.[0-9]+)?|ruby|node|bun|sed|awk|gawk)$/;

/**
 * The record-guard refusal a command's words earn, or "": a user verb, or a stack log written by
 * a redirection or a write tool, with relative paths read from the command's earlier `cd`.
 */
const wordsBlock = (cmd: string, startDir = "", depth = 0): string => {
  if (depth > 4) return "";
  let dir = startDir;
  for (const seg of segments(cmd)) {
    const inner = shellInnerCmd(seg.words);
    if (inner !== undefined) {
      const sub = wordsBlock(inner, dir, depth + 1);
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
      if (!(nodeCall.script !== "" && isDevCli(nodeCall.script))) {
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

const userBlock = (verb: string): never => {
  if (verb === "approve --user")
    block(
      "dev-stack.js approve --user is the user's alone: only the user approves a plan as user through it, never an agent. Report the plan as waiting on the user (rules/plan-gate.md).",
    );
  block(
    `dev-stack.js ${verb} is the user's alone: it clears a stop, grants more rounds or fix attempts, or reopens an approved plan. Report the stop and what the user would decide (rules/plan-stops.md).`,
  );
};

export const shellGuard = (input: HookInput, ctx: GateCtx): void => {
  const cmd = str(member(input["tool_input"], "command")) ?? "";
  // A heredoc body is data unless a shell runs it, so a commit message that names a verb passes.
  const commands = stripHeredocs(cmd);
  const verb = wordsBlock(commands);
  if (verb === "log") block(LOG_BLOCK);
  if (verb !== "") userBlock(verb);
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
