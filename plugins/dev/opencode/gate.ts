// The gate, wire-level: OpenCode's tool names and arguments mapped onto the hook calls the core
// gate reads (core/gate-check.ts). What every in-process adapter shares, such as which text names
// the plan and how a gate error fails closed, is core/adapter.ts; nothing here decides policy.

import { checkCall } from "../core/adapter.ts";
import { b } from "../core/bytes.ts";
import { byteEnv } from "../core/cli.ts";
import type { GateResult } from "../core/gate-check.ts";
import type { GateCtx, HookInput } from "../core/hook-input.ts";
import { serialCheck } from "../core/serial-check.ts";
import type { SessionMessage } from "./api.ts";

export {
  bashPostCall,
  failedClosed,
  gatedPhase,
  plansIn,
  planText,
  skillCall,
} from "../core/adapter.ts";

/** Where a check runs: the session's directory and this process's environment, as bytes. */
export const gateCtx = (cwd: string): GateCtx => ({ cwd: b(cwd), env: byteEnv(process.env) });

/** core/adapter.ts's checkCall in the session's directory. */
export const check = (input: HookInput, cwd: string): GateResult | { error: string } =>
  checkCall(input, gateCtx(cwd));

const stringOf = (v: unknown): string => (typeof v === "string" ? v : "");
const objectOf = (v: unknown): Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

/** The OpenCode tools the record guard reads, with their input shape. */
export type GuardedTool = "shell" | "write" | "edit";

/**
 * The hook call for one guarded OpenCode tool. `shell` matches Bash, `write` matches Write, and
 * `edit` matches Edit; OpenCode writes `path`, `oldString`, `newString`, and `replaceAll`.
 */
export const toolCall = (tool: GuardedTool, args: unknown, callId: string): HookInput => {
  const input = objectOf(args);
  const base = { hook_event_name: "PreToolUse", tool_use_id: callId };
  if (tool === "shell")
    return { ...base, tool_name: "Bash", tool_input: { command: stringOf(input["command"]) } };
  if (tool === "write")
    return {
      ...base,
      tool_name: "Write",
      tool_input: {
        file_path: stringOf(input["path"]),
        content: stringOf(input["content"]),
      },
    };
  return {
    ...base,
    tool_name: "Edit",
    tool_input: {
      file_path: stringOf(input["path"]),
      old_string: stringOf(input["oldString"]),
      new_string: stringOf(input["newString"]),
      ...(input["replaceAll"] === true ? { replace_all: true } : {}),
    },
  };
};

/** Why a shell command may not run, from the serial-test check; undefined to pass. */
export const serialDeny = (args: unknown): string | undefined =>
  serialCheck(toolCall("shell", args, ""));

/** The patch text of an OpenCode `patch` call, in the `*** Begin Patch` format core/patch.ts reads. */
export const patchText = (args: unknown): string => stringOf(objectOf(args)["patchText"]);

/** A message's text, for the plan resolution a gated phase needs. */
export const messageText = (message: SessionMessage | undefined): string => {
  if (message === undefined) return "";
  if (message.type === "assistant") {
    const content = message.content;
    if (typeof content === "string") return content.trim();
    if (!Array.isArray(content)) return "";
    return content
      .filter((part) => part.type === "text" && typeof part.text === "string")
      .map((part) => part.text as string)
      .join("\n")
      .trim();
  }
  return typeof message.text === "string" ? message.text.trim() : "";
};
