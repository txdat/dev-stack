// Before a shell command: refuses one that runs a test runner listed in SERIAL_FLAG without that
// runner's serial flag or an equivalent form, as ../rules/CODING.md#tests requires. Each
// simple-command segment is tokenized to its invoked command (skipping env assignments and wrapper
// commands such as npx, pnpm exec, nice, xargs, or bash -c), so non-execution mentions such as git
// commit messages, cat, or grep pass. Heredoc bodies are data and are skipped, unless the heredoc
// feeds a shell. Unreadable input passes.

import { type HookInput, member, str } from "./hook-input.ts";

/** Whether `args` pass `flag` as a discrete option token before `--`. */
const optionTokens = (args: readonly string[]): string[] => {
  const end = args.indexOf("--");
  return end < 0 ? [...args] : args.slice(0, end);
};

/** Runner options that print information and run no test. */
const INFO_ONLY = ["--version", "--help", "--listTests", "--showConfig", "--list"];

/** A command that runs a runner must pass its serial flag or an equivalent form. */
const SERIAL_FLAG: readonly (readonly [
  runner: string,
  flag: string,
  serial: (args: string[]) => boolean,
])[] = [
  [
    "jest",
    "--runInBand",
    (args) =>
      optionTokens(args).some(
        (a, k, opts) =>
          a === "--runInBand" ||
          a === "-i" ||
          a === "--maxWorkers=1" ||
          a === "-w=1" ||
          ((a === "--maxWorkers" || a === "-w") && opts[k + 1] === "1"),
      ),
  ],
  [
    "vitest",
    "--no-file-parallelism",
    (args) =>
      optionTokens(args).some(
        (a, k, opts) =>
          a === "--no-file-parallelism" ||
          a === "--fileParallelism=false" ||
          a === "--maxWorkers=1" ||
          (a === "--maxWorkers" && opts[k + 1] === "1"),
      ),
  ],
];

/** Shell executables whose `-c` (or combined short flag ending in `c`) runs a command string. */
const SHELL_WRAPPERS = new Set(["bash", "sh", "zsh", "dash", "ksh"]);

/** Shell keywords and prefixes that precede a command in the same segment. */
const SHELL_PREFIXES = new Set([
  "!",
  "if",
  "then",
  "elif",
  "else",
  "do",
  "while",
  "until",
  "coproc",
  "{",
]);

/** Wrapper commands and subcommands that precede a runner in command position. */
const WRAPPERS = new Set([
  "npx",
  "pnpx",
  "bunx",
  "yarn",
  "pnpm",
  "npm",
  "bun",
  "node",
  "exec",
  "run",
  "dlx",
  "env",
  "time",
  "timeout",
  "command",
  "nohup",
  "sudo",
  "nice",
  "xargs",
  ...SHELL_WRAPPERS,
]);

/** Wrapper flags that consume the next token as their argument across wrappers. */
const COMMON_FLAGS_WITH_ARG = new Set([
  "-C",
  "--cwd",
  "--dir",
  "--filter",
  "-F",
  "--prefix",
  "--workspace",
  "--package",
  "--require",
  "--import",
  "--signal",
]);

/**
 * Flags that consume the next token only for specific wrappers (e.g. `pnpm -r`/`-w` are boolean).
 * A package manager's entry also applies after its subcommands, as in `npm exec -w <pkg>`.
 */
const WRAPPER_FLAGS_WITH_ARG: Readonly<Record<string, ReadonlySet<string>>> = {
  npm: new Set(["-w", "-p"]),
  npx: new Set(["-w", "-p"]),
  pnpm: new Set(["-p"]),
  pnpx: new Set(["-p"]),
  yarn: new Set(["-p"]),
  bun: new Set(["-p"]),
  bunx: new Set(["-p"]),
  node: new Set(["-r", "--loader", "--experimental-loader", "--env-file", "--env-file-if-exists"]),
  sudo: new Set(["-g", "-u", "-h", "-U", "-p"]),
  env: new Set(["-u", "--unset", "-S", "--split-string"]),
  nice: new Set(["-n", "--adjustment"]),
  xargs: new Set(["-I", "-n", "-P", "-L", "-d", "-E", "-s", "-a", "-J", "-R", "-S"]),
  bash: new Set(["--rcfile", "--init-file"]),
  timeout: new Set(["-k", "-s"]),
};

/** Package managers whose flags stay in effect after their subcommands (`exec`, `run`, `dlx`). */
const PACKAGE_MANAGERS = new Set(["npm", "npx", "pnpm", "pnpx", "yarn", "bun", "bunx"]);

/** Removes shell quoting and unquoted backslash escapes from one token. */
const unquote = (token: string): string => {
  let out = "";
  let quote: "'" | '"' | "" = "";
  for (let i = 0; i < token.length; i++) {
    const ch = token[i] as string;
    if (quote === "'") {
      if (ch === "'") quote = "";
      else out += ch;
      continue;
    }
    if (quote === '"') {
      if (ch === "\\" && i + 1 < token.length && /["\\$`]/.test(token[i + 1] as string)) {
        out += token[++i] as string;
      } else if (ch === '"') quote = "";
      else out += ch;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      continue;
    }
    if (ch === "\\" && i + 1 < token.length) {
      out += token[++i] as string;
      continue;
    }
    out += ch;
  }
  return out;
};

/** A heredoc line whose command is a shell: its body runs as commands. */
const FEEDS_SHELL = /(^|[ \t;|&(/])(?:bash|sh|zsh|dash|ksh)(?=[ \t;|&)]|$)/;

/**
 * Extracts `$(...)` and backtick command substitutions from an unquoted heredoc body. Inside an
 * unquoted heredoc, single and double quotes are literal characters and do not suppress expansion.
 */
const heredocSubs = (body: string): string[] => {
  const subs: string[] = [];
  for (let i = 0; i < body.length; i++) {
    const ch = body[i] as string;
    if (ch === "\\" && i + 1 < body.length) {
      i++;
      continue;
    }
    if (ch === "$" && body[i + 1] === "(" && body[i + 2] !== "(") {
      let depth = 1;
      const start = i + 2;
      let j = start;
      let innerQ: "'" | '"' | "" = "";
      while (j < body.length && depth > 0) {
        const c = body[j] as string;
        if (innerQ !== "") {
          if (c === "\\" && innerQ === '"') j++;
          else if (c === innerQ) innerQ = "";
        } else if (c === "'" || c === '"') innerQ = c;
        else if (c === "\\") j++;
        else if (c === "(") depth++;
        else if (c === ")") depth--;
        j++;
      }
      if (depth === 0) subs.push(body.slice(start, j - 1));
      i = j - 1;
      continue;
    }
    if (ch === "`") {
      const start = i + 1;
      let j = start;
      while (j < body.length) {
        if (body[j] === "\\") j += 2;
        else if (body[j] === "`") break;
        else j++;
      }
      if (j < body.length) {
        subs.push(body.slice(start, j));
        i = j;
      }
    }
  }
  return subs;
};

/**
 * Drops heredoc bodies (and their delimiter lines), which are data, except those whose line names a
 * shell, which run as commands. Unquoted heredocs keep their `$(...)` and backtick expansions.
 * Tracks quotes and `$(...)` so a heredoc inside `"$(cat <<'EOF'` counts.
 */
export const stripHeredocs = (src: string): string => {
  if (!src.includes("<<")) return src;
  const stack: ("cmd" | "sub" | "dq" | "sq")[] = ["cmd"];
  const pending: { delim: string; dash: boolean; keep: boolean; quoted: boolean }[] = [];
  let out = "";
  let lineStart = 0;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i] as string;
    const top = stack[stack.length - 1];
    if (top === "sq") {
      if (ch === "'") stack.pop();
      out += ch;
      continue;
    }
    if (ch === "\\" && i + 1 < src.length) {
      out += ch + (src[++i] as string);
      continue;
    }
    if (top === "dq") {
      if (ch === '"') stack.pop();
      else if (ch === "$" && src[i + 1] === "(") {
        stack.push("sub");
        out += "$(";
        i++;
        continue;
      }
      out += ch;
      continue;
    }
    if (ch === "'") stack.push("sq");
    else if (ch === '"') stack.push("dq");
    else if (ch === "$" && src[i + 1] === "(") {
      stack.push("sub");
      out += "$(";
      i++;
      continue;
    } else if (ch === "(") stack.push("sub");
    else if (ch === ")" && top === "sub") stack.pop();
    else if (ch === "#" && /[ \t\r\n;|&(]/.test(src[i - 1] ?? "\n")) {
      while (i + 1 < src.length && src[i + 1] !== "\n") i++;
      continue;
    } else if (ch === "<" && src[i + 1] === "<" && src[i + 2] !== "<" && src[i - 1] !== "<") {
      let j = i + 2;
      const dash = src[j] === "-";
      if (dash) j++;
      while (src[j] === " " || src[j] === "\t") j++;
      const wordStart = j;
      let q = "";
      while (j < src.length) {
        const c = src[j] as string;
        if (q !== "") {
          if (c === q) q = "";
        } else if (c === "'" || c === '"') q = c;
        else if (c === "\\") j++;
        else if (/[ \t\r\n;|&()<>]/.test(c)) break;
        j++;
      }
      const lineEnd = src.indexOf("\n", i);
      const line = src.slice(lineStart, lineEnd < 0 ? src.length : lineEnd);
      const rawDelim = src.slice(wordStart, j);
      const unquotedLine = line.replace(/['"\\]/g, "");
      pending.push({
        delim: unquote(rawDelim),
        dash,
        keep: FEEDS_SHELL.test(line) || FEEDS_SHELL.test(unquotedLine),
        quoted: /['"\\]/.test(rawDelim),
      });
      out += src.slice(i, j);
      i = j - 1;
      continue;
    } else if (ch === "\n" && pending.length > 0) {
      out += ch;
      let pos = i + 1;
      for (const h of pending) {
        let body = "";
        while (pos < src.length) {
          let nl = src.indexOf("\n", pos);
          if (nl < 0) nl = src.length;
          const text = src.slice(pos, nl);
          pos = nl + 1;
          const done = (h.dash ? text.replace(/^\t+/, "") : text) === h.delim;
          if (!done) body += `${text}\n`;
          if (done) break;
        }
        if (h.keep) out += body;
        else if (!h.quoted) {
          for (const sub of heredocSubs(body)) out += `${sub}\n`;
        }
      }
      pending.length = 0;
      i = pos - 1;
      lineStart = pos;
      continue;
    }
    if (ch === "\n") lineStart = i + 1;
    out += ch;
  }
  return out;
};

/** Splits a shell string into top-level command segments on separators outside quotes, stripping `#` comments. */
const splitSegments = (cmd: string): string[] => {
  const flat = cmd.replace(/\\\r?\n/g, " ");
  const segments: string[] = [];
  let cur = "";
  let quote: "'" | '"' | "" = "";
  for (let i = 0; i < flat.length; i++) {
    const ch = flat[i] as string;
    if (quote !== "") {
      cur += ch;
      if (ch === "\\" && quote === '"' && i + 1 < flat.length) {
        cur += flat[++i] as string;
      } else if (ch === quote) quote = "";
      continue;
    }
    if (ch === "#" && (cur.trim() === "" || /[ \t\r\n]/.test(flat[i - 1] ?? ""))) {
      while (i < flat.length && flat[i] !== "\n") i++;
      if (cur.trim() !== "") segments.push(cur);
      cur = "";
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      cur += ch;
      continue;
    }
    if (ch === "\\" && i + 1 < flat.length) {
      cur += ch + (flat[++i] as string);
      continue;
    }
    if (ch === ";" || ch === "|" || ch === "\n" || ch === "(" || ch === ")") {
      if (cur.trim() !== "") segments.push(cur);
      cur = "";
      continue;
    }
    if (ch === "&") {
      if (flat[i + 1] === "&") {
        if (cur.trim() !== "") segments.push(cur);
        cur = "";
        i++;
        continue;
      }
      // Split standalone background `&`, keeping redirections such as `2>&1`, `>&2`, and `&>`.
      if (flat[i - 1] !== ">" && flat[i + 1] !== ">") {
        if (cur.trim() !== "") segments.push(cur);
        cur = "";
        continue;
      }
    }
    cur += ch;
  }
  if (cur.trim() !== "") segments.push(cur);
  return segments;
};

/** Extracts inner command strings from `$(...)` and backtick substitutions outside single quotes. */
const commandSubs = (cmd: string): string[] => {
  const subs: string[] = [];
  let quote: "'" | '"' | "" = "";
  for (let i = 0; i < cmd.length; i++) {
    const ch = cmd[i] as string;
    if (quote === "'") {
      if (ch === "'") quote = "";
      continue;
    }
    if (ch === "\\" && i + 1 < cmd.length) {
      i++;
      continue;
    }
    if (ch === '"') {
      quote = quote === '"' ? "" : '"';
      continue;
    }
    if (ch === "'" && quote === "") {
      quote = "'";
      continue;
    }
    if (ch === "$" && cmd[i + 1] === "(" && cmd[i + 2] !== "(") {
      let depth = 1;
      const start = i + 2;
      let j = start;
      let innerQ: "'" | '"' | "" = "";
      while (j < cmd.length && depth > 0) {
        const c = cmd[j] as string;
        if (innerQ !== "") {
          if (c === "\\" && innerQ === '"') j++;
          else if (c === innerQ) innerQ = "";
        } else if (c === "'" || c === '"') innerQ = c;
        else if (c === "\\") j++;
        else if (c === "(") depth++;
        else if (c === ")") depth--;
        j++;
      }
      if (depth === 0) subs.push(cmd.slice(start, j - 1));
      i = j - 1;
      continue;
    }
    if (ch === "`") {
      const start = i + 1;
      let j = start;
      while (j < cmd.length) {
        if (cmd[j] === "\\") j += 2;
        else if (cmd[j] === "`") break;
        else j++;
      }
      if (j < cmd.length) {
        subs.push(cmd.slice(start, j));
        i = j;
      }
    }
  }
  return subs;
};

/** Splits one segment into shell tokens, keeping quoted strings intact. */
const tokenize = (segment: string): string[] => {
  const tokens: string[] = [];
  let cur = "";
  let quote: "'" | '"' | "" = "";
  for (let i = 0; i < segment.length; i++) {
    const ch = segment[i] as string;
    if (quote !== "") {
      cur += ch;
      if (ch === "\\" && quote === '"' && i + 1 < segment.length) {
        cur += segment[++i] as string;
      } else if (ch === quote) quote = "";
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      cur += ch;
      continue;
    }
    if (ch === "\\" && i + 1 < segment.length) {
      cur += ch + (segment[++i] as string);
      continue;
    }
    if (/[ \t\r\n]/.test(ch)) {
      if (cur !== "") {
        tokens.push(cur);
        cur = "";
      }
      continue;
    }
    cur += ch;
  }
  if (cur !== "") tokens.push(cur);
  return tokens;
};

/** Whether token invokes `runner`: bare, `runner@ver`, or a path ending in `/runner(.js|.mjs|.cjs|.ts)?`. */
const matchesRunner = (token: string, runner: string): boolean => {
  const clean = unquote(token);
  const slash = clean.lastIndexOf("/");
  const base = slash >= 0 ? clean.slice(slash + 1) : clean;
  return new RegExp(`^${runner}(?:@[^/ \\t\\n\\v\\f\\r]+|\\.(?:[cm]?js|ts))?$`, "i").test(base);
};

/** Whether token starts a redirection: `<`, `>`, or `&>`, optionally after a file descriptor. */
const REDIR_START = /^(?:[0-9]*[<>]|&>)/;

/** Whether token is a standalone redirection operator whose target is the next token. */
const REDIR_OP = /^(?:[0-9]*(?:<<<|<<?-?|>>?|<>|>&|<&)|&>>?)$/;

/**
 * Checks one shell command string (recursing into `sh -c` / `bash -c` arguments) and returns the
 * first refusal reason, or undefined when every runner invocation carries its serial flag.
 */
const checkCommand = (source: string, depth = 0): string | undefined => {
  if (depth > 3) return undefined;
  const cmd = stripHeredocs(source);
  for (const sub of commandSubs(cmd)) {
    const inner = checkCommand(sub, depth + 1);
    if (inner !== undefined) return inner;
  }
  for (const seg of splitSegments(cmd)) {
    const tokens = tokenize(seg);
    let i = 0;
    let wrapper = "";
    let pm = "";
    let inShell = false;
    let inTimeout = false;
    while (i < tokens.length) {
      const raw = tokens[i] as string;
      const tok = unquote(raw);
      if (
        /^[A-Za-z_][A-Za-z0-9_]*=/.test(tok) ||
        tok === "--" ||
        (wrapper === "" && SHELL_PREFIXES.has(tok))
      ) {
        i++;
        continue;
      }
      // Skip leading redirections (both `</dev/null` and `< /dev/null`) before the command.
      if (wrapper === "" && REDIR_START.test(raw)) {
        i += REDIR_OP.test(raw) && i + 1 < tokens.length ? 2 : 1;
        continue;
      }
      if (tok === "eval") {
        const inner = checkCommand(
          tokens
            .slice(i + 1)
            .map(unquote)
            .join(" "),
          depth + 1,
        );
        if (inner !== undefined) return inner;
        break;
      }
      if (wrapper === "env") {
        if ((tok === "-S" || tok === "--split-string") && i + 1 < tokens.length) {
          const inner = checkCommand(unquote(tokens[i + 1] as string), depth + 1);
          if (inner !== undefined) return inner;
          break;
        }
        if (tok.startsWith("-S=") || tok.startsWith("--split-string=")) {
          const inner = checkCommand(tok.slice(tok.indexOf("=") + 1), depth + 1);
          if (inner !== undefined) return inner;
          break;
        }
      }
      if (pm === "npm" && wrapper === "exec") {
        if ((tok === "-c" || tok === "--call") && i + 1 < tokens.length) {
          const inner = checkCommand(unquote(tokens[i + 1] as string), depth + 1);
          if (inner !== undefined) return inner;
          break;
        }
        if (tok.startsWith("--call=")) {
          const inner = checkCommand(tok.slice("--call=".length), depth + 1);
          if (inner !== undefined) return inner;
          break;
        }
      }
      if (inShell && /^-[A-Za-z]*c$/.test(tok) && i + 1 < tokens.length) {
        const inner = checkCommand(unquote(tokens[i + 1] as string), depth + 1);
        if (inner !== undefined) return inner;
        break;
      }
      // `-o opt`, `+o opt`, and clusters ending in them, such as `-euo pipefail`; bash's `-O opt`
      // too (zsh's `-O` is a boolean option).
      if (
        inShell &&
        (/^[-+][A-Za-z]*o$/.test(tok) || (wrapper === "bash" && /^[-+][A-Za-z]*O$/.test(tok)))
      ) {
        i += i + 1 < tokens.length ? 2 : 1;
        continue;
      }
      if (wrapper === "yarn" && tok === "workspace" && i + 1 < tokens.length) {
        i += 2;
        continue;
      }
      if (inTimeout && /^[0-9]/.test(tok)) {
        inTimeout = false;
        i++;
        continue;
      }
      const base = tok.includes("/") ? tok.slice(tok.lastIndexOf("/") + 1) : tok;
      if (WRAPPERS.has(base)) {
        wrapper = base;
        if (PACKAGE_MANAGERS.has(base)) pm = base;
        inShell = SHELL_WRAPPERS.has(base);
        inTimeout = base === "timeout";
        i++;
        continue;
      }
      if (tok.startsWith("-")) {
        i++;
        if (
          (COMMON_FLAGS_WITH_ARG.has(tok) ||
            WRAPPER_FLAGS_WITH_ARG[wrapper]?.has(tok) ||
            WRAPPER_FLAGS_WITH_ARG[pm]?.has(tok)) &&
          i < tokens.length
        )
          i++;
        continue;
      }
      const args = tokens.slice(i + 1).map(unquote);
      const opts = optionTokens(args);
      // These print and exit without running a test.
      if (INFO_ONLY.some((o) => opts.includes(o))) break;
      for (const [runner, flag, serial] of SERIAL_FLAG) {
        if (matchesRunner(tok, runner) && !serial(args))
          return `This command names ${runner} without ${flag}. Run tests serially (rules/CODING.md#tests): add ${flag}, after -- for npm (npm test -- ${flag}).`;
      }
      break;
    }
  }
  return undefined;
};

/** Why a Bash call must not run; undefined to pass. */
export const serialCheck = (input: HookInput): string | undefined => {
  if (input["tool_name"] !== "Bash") return undefined;
  const cmd = str(member(input["tool_input"], "command")) ?? "";
  return checkCommand(cmd);
};

/**
 * A serial-check refusal as Claude Code reads it. Claude Code accepts only approve or block as a
 * top-level decision and drops output it cannot validate, so the deny goes in hookSpecificOutput
 * only.
 */
export const claudeSerialDeny = (reason: string): string =>
  `${JSON.stringify({
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "deny",
      permissionDecisionReason: reason,
    },
  })}\n`;
