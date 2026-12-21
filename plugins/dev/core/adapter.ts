// What the in-process adapters (pi/, dsh/, opencode/) share once they have mapped a harness call
// onto a hook call: which text names the plan, the hook calls for a phase load and a post check,
// the fail-closed handling of a gate error, and a phase's entry or continuation. Each adapter maps
// only its own tool names and arguments; none restates the gate's policy.

import { GATED_PHASES } from "../hooks/commands.ts";
import { b } from "./bytes.ts";
import { type GateResult, gateCheck, gateContinue, isPhaseCall, skillSlug } from "./gate-check.ts";
import type { GateCtx, HookInput } from "./hook-input.ts";
import { planMentions } from "./plan-lib.ts";
import { phaseLoadHint } from "./skill-read.ts";

/** A plan as `<issue>_<slug>/pr<N>.spec.md`, the same plan however its path is written. */
const PLAN_REF = /[^ \t\n\v\f\r/]+\/pr[0-9]+\.spec\.md/g;

/** Whether `text` names a plan, as the gate reads a plan mention. */
export const namesPlan = (text: string): boolean => planMentions(b(text)).length > 0;

/** The text a phase load names its plan in: the message that issued it, else the user's latest. */
export const planText = (assistant: string, user: string): string =>
  namesPlan(assistant) ? assistant : user;

/** The plans `text` names, each as `<issue>_<slug>/pr<N>.spec.md`, in a stable order. */
export const plansIn = (text: string): string[] => [...new Set(text.match(PLAN_REF) ?? [])].sort();

/** The gated phase a skill name invokes; "" for every other skill. */
export const gatedPhase = (name: string): string => {
  const slug = skillSlug(name);
  return GATED_PHASES.includes(slug) ? slug : "";
};

/** The gated phase a typed prompt invokes: a leading slash command only, never prose. */
export const typedPhase = (text: string): string =>
  /^[ \t\n\v\f\r]*\//.test(text) ? gatedPhase(text) : "";

/** The hook call for loading phase `phase`'s skill, `text` being the text that names its plan. */
export const skillCall = (phase: string, text: string, callId: string): HookInput => ({
  hook_event_name: "PreToolUse",
  tool_name: "Skill",
  tool_use_id: callId,
  tool_input: { skill: `dev:${phase}`, arguments: text },
});

/** The Bash call after it ran or failed, whose post check compares the plans with its snapshot. */
export const bashPostCall = (callId: string, failed: boolean): HookInput => ({
  hook_event_name: failed ? "PostToolUseFailure" : "PostToolUse",
  tool_name: "Bash",
  tool_use_id: callId,
});

/** The refusal a phase call gets when the gate could not reach a verdict. */
export const failedClosed = (reason: string): string =>
  `the phase gate failed before a verdict (${reason}); this blocks rather than passing.`;

/**
 * `gateCheck` with its error kept apart from a verdict: on a phase call the error blocks, on a
 * guard or post-check call it is returned, and the adapter passes the call with a warning.
 */
export const checkCall = (input: HookInput, ctx: GateCtx): GateResult | { error: string } => {
  try {
    return gateCheck(input, ctx);
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e);
    return isPhaseCall(input) ? { block: b(failedClosed(why)) } : { error: why };
  }
};

/** The latest skill entered in a session, with the plans it was entered on. */
export type PhaseEntry = { skill: string; plans: readonly string[] };

/**
 * The plans of the phase entered last when loading `skill` continues it rather than entering one:
 * the latest skill entered is `skill`, and `text` names no plan or the same plans. A harness loads
 * a phase's skill again mid-phase, such as after compaction, when the plan's Status has moved on.
 */
export const continuedPlans = (
  last: PhaseEntry | undefined,
  skill: string,
  text: string,
): readonly string[] | undefined => {
  if (last?.skill !== skill) return undefined;
  const plans = plansIn(text);
  return plans.length === 0 || plans.join("\n") === last.plans.join("\n") ? last.plans : undefined;
};

/**
 * Gates loading gated phase `phase`: its entry gate, or, when it continues `last` and `resume`
 * allows that, only the checks that hold for the whole phase (gateContinue). Returns the refusal
 * as bytes, or the entry to record.
 */
export const gatePhaseLoad = (
  phase: string,
  text: string,
  callId: string,
  last: PhaseEntry | undefined,
  resume: boolean,
  ctx: GateCtx,
): { block: string } | { entry: PhaseEntry } => {
  const continued = resume ? continuedPlans(last, phase, text) : undefined;
  if (continued === undefined) {
    const v = checkCall(skillCall(phase, text, callId), ctx);
    if (v !== undefined && "block" in v) return { block: v.block + phaseLoadHint(phase, ctx) };
    if (v !== undefined && "error" in v) return { block: b(failedClosed(v.error)) };
    return { entry: { skill: phase, plans: plansIn(text) } };
  }
  let v: GateResult;
  try {
    v = gateContinue(phase, continued.map(b), ctx);
  } catch (e) {
    return { block: b(failedClosed(e instanceof Error ? e.message : String(e))) };
  }
  if (v !== undefined && "block" in v) return { block: v.block };
  if (v !== undefined && "postBlock" in v) return { block: v.postBlock };
  return { entry: { skill: phase, plans: continued } };
};
