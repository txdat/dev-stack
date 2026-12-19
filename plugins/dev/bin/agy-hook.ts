#!/usr/bin/env node
// Antigravity's hook entry: reads camelCase hook JSON on stdin and prints Antigravity's response
// JSON. SessionStart injects $DEV_LIB and the shared rules; PreInvocation runs /dev-stack-*
// commands; PreToolUse runs the serial-test check and gateCheck; PostToolUse runs bashPostCheck so
// unauthorized plan edits are restored.

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { b, utf8 } from "../core/bytes.ts";
import { processCtx } from "../core/cli.ts";
import { gateCheck, isPhaseCall } from "../core/gate-check.ts";
import { type HookInput, type Json, member, str } from "../core/hook-input.ts";
import { planMentions } from "../core/plan-lib.ts";
import { serialCheck } from "../core/serial-check.ts";
import {
  shellSkillRead,
  skillFromPath,
  skillReadBlock,
  unresolvedReadBlock,
} from "../core/skill-read.ts";
import { stackCommand } from "../core/stack-command.ts";
import { privateDir, readBytes } from "../core/sys.ts";
import { COMMANDS, RULE_FILES, rulesText } from "../hooks/commands.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const writeJson = (value: unknown): void => {
  process.stdout.write(`${JSON.stringify(value)}\n`);
};

/** Temporary file holding pending post-check notices for a conversation until PostInvocation. */
const noticeFile = (conversationId: string): string | undefined => {
  if (conversationId === "") return undefined;
  // Each other byte becomes "." and two hex digits, and "." appears nowhere else, so distinct IDs
  // (such as "a/b" and "a:b") never share a notice file.
  const safe = b(conversationId).replace(
    /[^A-Za-z0-9_-]/g,
    (c) => `.${c.charCodeAt(0).toString(16).padStart(2, "0")}`,
  );
  const uid = process.getuid?.() ?? 0;
  const dir = path.join(
    process.env["XDG_RUNTIME_DIR"] || process.env["TMPDIR"] || os.tmpdir(),
    `dev-agy-notices-${uid}`,
  );
  // A notice is injected as a system message, so only a directory this user owns is trusted.
  return privateDir(b(dir)) ? path.join(dir, `${safe}.txt`) : undefined;
};

const pushNotice = (conversationId: string, text: string): void => {
  const file = noticeFile(conversationId);
  if (!file) return;
  try {
    fs.appendFileSync(file, `${text}\n\n`, "utf8");
  } catch {}
};

const drainNotices = (conversationId: string): string => {
  const file = noticeFile(conversationId);
  if (!file || !fs.existsSync(file)) return "";
  try {
    const text = fs.readFileSync(file, "utf8").trim();
    fs.rmSync(file, { force: true });
    return text;
  } catch {
    return "";
  }
};

const pluginRoot = (env: Record<string, string | undefined>): string =>
  env["PLUGIN_ROOT"] && env["PLUGIN_ROOT"] !== "" ? env["PLUGIN_ROOT"] : ROOT;

const real = (p: string): string => {
  try {
    return fs.realpathSync(p);
  } catch {
    return path.resolve(p);
  }
};

/** Whether `file`, resolved from `cwd`, is inside `root`. */
const inPlugin = (file: string, cwd: string, root: string): boolean => {
  const target = path.resolve(cwd, file);
  for (const r of new Set([path.resolve(root), real(root)])) {
    for (const t of new Set([target, real(target)])) {
      const rel = path.relative(r, t);
      if (rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel)) return true;
    }
  }
  return false;
};

/** Reads the shared rules (RULE_FILES) and formats the SessionStart systemMessage step. */
const sessionRules = (root: string): unknown => {
  const contents = RULE_FILES.map((name) => {
    const file = path.join(root, "rules", name);
    try {
      return fs.readFileSync(file, "utf8");
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) };
    }
  });
  return {
    injectSteps: [
      {
        systemMessage: {
          systemMessage: rulesText(root, contents, "read_file"),
        },
      },
    ],
  };
};

/** Parses a typed `/dev-stack-*` command from user input, or undefined for any other input. */
const parseStackCommand = (text: string): { name: string; args: string } | undefined => {
  const m = /^[ \t\r\n]*\/(dev-stack-[a-z-]+)(?:[ \t\r\n]+([\s\S]*))?$/.exec(text);
  const name = m?.[1];
  if (!name || !COMMANDS.some((c) => c.name === name)) return undefined;
  return { name, args: (m[2] ?? "").trim() };
};

/** A JSON string as the UTF-8 text a HookInput carries, which core's str() reads as bytes. */
const jsonText = (v: Json | undefined): string | undefined =>
  typeof v === "string" ? v : undefined;

/** A shell command that reaches a gated phase's skill in a form the gate cannot resolve. */
class UnresolvedRead extends Error {}

/** Thrown when mapping a shell skill read fails, so the phase gate fails closed. */
class PhaseGateError extends Error {}

/**
 * The Skill call a read of skill `slug` stands for, its text the model's latest message when that
 * names a plan, else the user's latest input.
 */
const skillCall = (
  base: HookInput,
  raw: HookInput,
  call: Json | undefined,
  slug: string,
): HookInput => {
  const assistant =
    jsonText(raw["lastAssistantMessage"]) ??
    jsonText(raw["assistantMessage"]) ??
    jsonText(member(call, "message")) ??
    "";
  const user = jsonText(raw["lastUserInput"]) ?? "";
  const text = planMentions(b(assistant)).length > 0 ? assistant : user;
  return { ...base, tool_name: "Skill", tool_input: { skill: `dev:${slug}`, arguments: text } };
};

/**
 * Converts an Antigravity PreToolUse/PostToolUse payload into the Claude-shaped HookInput. Its
 * values stay UTF-8 text, as Claude Code's are; converting them to bytes here would encode
 * non-ASCII text twice once core reads them.
 */
const toHookInput = (raw: HookInput, event: string): HookInput | undefined => {
  const call = raw["toolCall"];
  const name = str(member(call, "name")) ?? "";
  const id = jsonText(member(call, "id")) ?? "";
  const args = member(call, "args");
  const base: HookInput = {
    hook_event_name: event === "PostToolUse" && raw["error"] ? "PostToolUseFailure" : event,
    tool_use_id: id,
  };

  if (name === "run_command") {
    const command = jsonText(member(args, "CommandLine")) ?? "";
    const cwd = jsonText(raw["cwd"]) || process.cwd();
    const at = path.resolve(cwd, jsonText(member(args, "Cwd")) ?? "");
    if (event === "PreToolUse") {
      // A shell read of a phase's SKILL.md loads it as read_file does, so it is gated the same way.
      let read: ReturnType<typeof shellSkillRead>;
      try {
        read = shellSkillRead(command, {
          cwd: at,
          roots: [pluginRoot(process.env)],
          home: process.env["HOME"] ?? "",
        });
      } catch (e) {
        throw new PhaseGateError(e instanceof Error ? e.message : String(e));
      }
      if (read !== undefined && "unresolved" in read)
        throw new UnresolvedRead(unresolvedReadBlock(read.unresolved, pluginRoot(process.env)));
      if (read !== undefined) {
        try {
          return skillCall(base, raw, call, read.slug);
        } catch (e) {
          throw new PhaseGateError(e instanceof Error ? e.message : String(e));
        }
      }
    }
    return { ...base, cwd: at, tool_name: "Bash", tool_input: { command } };
  }
  if (event !== "PreToolUse") return undefined;

  if (name === "edit_file") {
    const filePath = jsonText(member(args, "Path")) ?? "";
    const edits = member(args, "Edits");
    if (Array.isArray(edits)) {
      return {
        ...base,
        tool_name: "Edit",
        tool_input: {
          file_path: filePath,
          edits: edits.map((e) => ({
            old_string: jsonText(member(e, "Target")) ?? "",
            new_string: jsonText(member(e, "Replacement")) ?? "",
            replace_all: true,
          })),
        },
      };
    }
    return {
      ...base,
      tool_name: "Edit",
      tool_input: {
        file_path: filePath,
        old_string: jsonText(member(args, "Target")) ?? "",
        new_string: jsonText(member(args, "Replacement")) ?? "",
        replace_all: true,
      },
    };
  }
  if (name === "write_file") {
    const filePath = jsonText(member(args, "Path")) ?? "";
    const content = jsonText(member(args, "Content")) ?? "";
    if (member(args, "Append") === true && filePath !== "") {
      const cwd = jsonText(raw["cwd"]) || process.cwd();
      const home = process.env["HOME"] ?? "";
      const expanded =
        filePath.startsWith("~/") && home !== "" ? home + filePath.slice(1) : filePath;
      const existing = readBytes(b(path.resolve(cwd, expanded)));
      if (existing !== undefined) {
        return {
          ...base,
          tool_name: "Write",
          tool_input: { file_path: filePath, content: existing + b(content), raw_latin1: true },
        };
      }
    }
    return {
      ...base,
      tool_name: "Write",
      tool_input: { file_path: filePath, content },
    };
  }
  if (name === "read_file") {
    const filePath = jsonText(member(args, "Path")) ?? "";
    const cwd = jsonText(raw["cwd"]) || process.cwd();
    const resolved = path.resolve(cwd, filePath);
    const canonical = real(resolved);
    const slug = inPlugin(filePath, cwd, pluginRoot(process.env))
      ? skillFromPath(canonical) || skillFromPath(resolved)
      : "";
    if (slug === "") return undefined;
    return skillCall(base, raw, call, slug);
  }
  return undefined;
};

const run = (raw: HookInput): void => {
  const event = str(raw["hookEventName"]) ?? "";
  const cwdRaw = str(raw["cwd"]);
  const baseCtx = processCtx();
  const ctx = cwdRaw ? { cwd: cwdRaw, env: baseCtx.env } : baseCtx;

  if (event === "SessionStart") {
    writeJson(sessionRules(pluginRoot(process.env)));
    return;
  }

  if (event === "PreInvocation") {
    try {
      const cmd = parseStackCommand(jsonText(raw["lastUserInput"]) ?? "");
      if (cmd === undefined) {
        writeJson({});
        return;
      }
      const cwd = jsonText(raw["cwd"]) || process.cwd();
      const result = stackCommand(cmd.name, cmd.args, cwd, process.env);
      if (result === undefined) {
        writeJson({});
        return;
      }
      const text = result.note ? `${result.text}\n\n${result.note}` : result.text;
      writeJson({
        injectSteps: [{ systemMessage: { systemMessage: text } }],
        terminationBehavior: "terminate",
      });
    } catch (e) {
      process.stderr.write(`agy-hook.js: ${e instanceof Error ? e.message : String(e)}\n`);
      writeJson({});
    }
    return;
  }

  const conversationId = str(raw["conversationId"]) ?? "";
  if (event === "PostInvocation") {
    const notice = drainNotices(conversationId);
    writeJson(
      notice === ""
        ? {}
        : {
            injectSteps: [
              {
                systemMessage: {
                  systemMessage: `[dev] ${notice}`,
                },
              },
            ],
          },
    );
    return;
  }

  if (event === "PostToolUse") {
    try {
      const mapped = toHookInput(raw, event);
      if (mapped !== undefined) {
        const mappedCwd = jsonText(mapped["cwd"]);
        const callCtx = mappedCwd ? { cwd: b(mappedCwd), env: ctx.env } : ctx;
        const result = gateCheck(mapped, callCtx);
        if (result && "postBlock" in result) {
          const text = utf8(result.postBlock);
          pushNotice(conversationId, text);
          process.stderr.write(`[dev] ${text}\n`);
        }
      }
    } catch (e) {
      process.stderr.write(`agy-hook.js: ${e instanceof Error ? e.message : String(e)}\n`);
    }
    writeJson({});
    return;
  }

  if (event !== "PreToolUse") {
    writeJson({ decision: "allow" });
    return;
  }

  let mapped: HookInput | undefined;
  try {
    mapped = toHookInput(raw, event);
    if (mapped === undefined) {
      writeJson({ decision: "allow" });
      return;
    }
    let serial: string | undefined;
    try {
      serial = serialCheck(mapped);
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e);
      process.stderr.write(`agy-hook.js: the serial-test check failed, continuing: ${why}\n`);
    }
    if (serial !== undefined) {
      writeJson({ decision: "deny", reason: utf8(serial) });
      return;
    }
    // Antigravity may not send the message that issued the call; then the text is the user's input.
    const issuer = [
      raw["lastAssistantMessage"],
      raw["assistantMessage"],
      member(raw["toolCall"], "message"),
    ].some((v) => typeof v === "string");
    const mappedCwd = jsonText(mapped["cwd"]);
    const callCtx = mappedCwd ? { cwd: b(mappedCwd), env: ctx.env } : ctx;
    const reason = skillReadBlock(mapped, callCtx, issuer);
    if (reason !== undefined) {
      writeJson({ decision: "deny", reason: utf8(reason) });
      return;
    }
    writeJson({ decision: "allow" });
  } catch (e) {
    if (e instanceof UnresolvedRead) {
      writeJson({ decision: "deny", reason: e.message });
      return;
    }
    if (e instanceof PhaseGateError) {
      writeJson({
        decision: "deny",
        reason: `agy-hook.js failed (${e.message}) before reaching a verdict; this blocks rather than passing.`,
      });
      return;
    }
    const why = e instanceof Error ? e.message : String(e);
    const callName = str(member(raw["toolCall"], "name")) ?? "";
    if ((mapped !== undefined && isPhaseCall(mapped)) || callName === "read_file") {
      writeJson({
        decision: "deny",
        reason: `agy-hook.js failed (${why}) before reaching a verdict; this blocks rather than passing.`,
      });
    } else {
      process.stderr.write(`agy-hook.js: ${why}\n`);
      writeJson({ decision: "allow" });
    }
  }
};

let parsed: unknown;
try {
  parsed = JSON.parse(fs.readFileSync(0, "utf8"));
} catch {}

if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
  process.stderr.write("agy-hook.js: the hook input is not a JSON object\n");
  writeJson({ decision: "allow" });
} else {
  try {
    run(parsed as { [key: string]: Json });
  } catch (e) {
    process.stderr.write(`agy-hook.js: ${e instanceof Error ? e.message : String(e)}\n`);
    writeJson({ decision: "allow" });
  }
}
