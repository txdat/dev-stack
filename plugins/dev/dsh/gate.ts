// The gate, wire-level: this plugin's DSH tool names and arguments mapped onto the hook calls the
// core gate reads (core/gate-check.ts). What every in-process adapter shares, such as which text
// names the plan and how a gate error fails closed, is core/adapter.ts; nothing here decides policy.

import { checkCall } from "../core/adapter.ts";
import { b } from "../core/bytes.ts";
import { byteEnv } from "../core/cli.ts";
import type { GateResult } from "../core/gate-check.ts";
import type { GateCtx, HookInput, Json } from "../core/hook-input.ts";
import { serialCheck } from "../core/serial-check.ts";

export {
  bashPostCall,
  failedClosed,
  gatedPhase,
  plansIn,
  planText,
  skillCall,
  typedPhase,
} from "../core/adapter.ts";

/** The DSH tool names the gate reads: the phase loader, and the three guarded mutators. */
type GatedTool = "skill" | "bash" | "write" | "edit";

/** Where a check runs: the session's directory and this process's environment, as bytes. */
export const gateCtx = (cwd: string): GateCtx => ({ cwd: b(cwd), env: byteEnv(process.env) });

/** core/adapter.ts's checkCall in the session's directory. */
export const check = (input: HookInput, cwd: string): GateResult | { error: string } =>
  checkCall(input, gateCtx(cwd));

const stringOf = (v: unknown): string => (typeof v === "string" ? v : "");
const objectOf = (v: unknown): Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

/**
 * The hook call for a mutator tool, from its DSH arguments. DSH's `edit` input matches Claude
 * Code's Edit; `write` matches Write; `bash` matches Bash.
 */
export const toolCall = (tool: GatedTool, args: unknown, callId: string): HookInput => {
  const input = objectOf(args);
  const base = { hook_event_name: "PreToolUse", tool_use_id: callId };
  if (tool === "bash")
    return { ...base, tool_name: "Bash", tool_input: { command: stringOf(input["command"]) } };
  if (tool === "write")
    return {
      ...base,
      tool_name: "Write",
      tool_input: {
        file_path: stringOf(input["file_path"]),
        content: stringOf(input["content"]),
      },
    };
  return {
    ...base,
    tool_name: "Edit",
    tool_input: {
      file_path: stringOf(input["file_path"]),
      old_string: stringOf(input["old_string"]),
      new_string: stringOf(input["new_string"]),
      ...(input["replace_all"] === true || input["replaceAll"] === true
        ? { replace_all: true }
        : {}),
    },
  };
};

/** Why a shell command may not run, from the serial-test check; undefined to pass. */
export const serialDeny = (args: unknown): string | undefined =>
  serialCheck(toolCall("bash", args, ""));

export type { Json };
