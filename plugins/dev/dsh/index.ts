// The dev plugin's DSH (DeepSeek Harness) Host plugin: the rules as a prompt section, the skills
// registered in memory, the /dev-stack-* commands, the phase gate on a phase load, the record
// guard and serial-test check on shell and edit calls, and the post check that restores plans a
// shell call changed. It runs under Node, so it calls core in-process, as the Pi extension does;
// the DSH packages stay out of this checkout, so api.ts declares the Host API it uses.
//
// A phase load is the `skill` tool: DSH's skill tool takes only the name, so the plan a phase
// resolves is the one named by the assistant message that issued the call, else by the latest user
// message, as Pi's read gate does. A typed `/dev-<phase>` is the harness's own invocation path and
// has no plan text the gate could read, so the pre-step listener refuses the turn rather than load
// a gated phase ungated.

import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { stackCommand } from "../core/stack-command.ts";
import { COMMANDS, RULE_FILES, rulesText } from "../hooks/commands.ts";
import type {
  DshContext,
  Message,
  PreStepDecision,
  PreToolDecision,
  Session,
  SessionEvent,
  ToolExecution,
  UserMessage,
} from "./api.ts";
import { inject, messageText } from "./api.ts";

export { inject };

import { gatePhaseLoad, type PhaseEntry } from "../core/adapter.ts";
import { utf8 } from "../core/bytes.ts";
import {
  bashPostCall,
  check,
  failedClosed,
  gateCtx,
  gatedPhase,
  plansIn,
  planText,
  serialDeny,
  toolCall,
  typedPhase,
} from "./gate.ts";
import { readSkills } from "./skills.ts";

/** The plugin's install root: `dist/dev` in the built plugin, `plugins/dev` from the sources. */
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

/** The prefix the registered skills carry, so this plugin's names stay to itself. */
const SKILL_PREFIX = "dev-";

/** The message source a command's note carries, so the gate reads it as context, not a prompt. */
const NOTE_KIND = "dev-stack";

/** The model-facing message that tells the model what a write command recorded. */
const note = (text: string): UserMessage => ({
  id: randomUUID(),
  role: "user",
  content: [{ type: "text", text }],
  source: { kind: NOTE_KIND, form: "notice", summary: text },
});

/** A message's text for the gate's plan resolution; "" for this plugin's own injected notes. */
const promptText = (message: Message | undefined): string =>
  message?.source?.kind === NOTE_KIND ? "" : messageText(message);

/** The delegation rule this adapter alone injects. */
const DELEGATION_RULE = "delegation-dsh.md";

/** The rules, read once; a failed read is retried on the next assembly. */
let rulesCache: string | undefined;

/** The delegation rule, read from this install. */
const delegationRule = (): string | { error: string } => {
  try {
    return fs.readFileSync(path.join(ROOT, "rules", DELEGATION_RULE), "utf8");
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
};

const rules = (): string => {
  if (rulesCache !== undefined) return rulesCache;
  const contents = RULE_FILES.map((name) => {
    try {
      return fs.readFileSync(path.join(ROOT, "rules", name), "utf8");
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) };
    }
  });
  const text = rulesText(ROOT, contents, "the read tool");
  const delegation = delegationRule();
  const full =
    typeof delegation === "string"
      ? `${text}\n\n${delegation}`
      : `${text}\n\n${ROOT}/rules/${DELEGATION_RULE} could not be read (${delegation.error}); read it with the read tool.`;
  if (!full.includes("could not be read (")) rulesCache = full;
  return full;
};

/**
 * What the latest user and assistant messages said, for the gate's plan resolution, and the latest
 * phase entered, so loading it again mid-phase continues it.
 */
type Seen = { user: string; assistant: string; phase?: PhaseEntry };
const seen = new WeakMap<Session, Seen>();

const seenOf = (session: Session): Seen => {
  const current = seen.get(session);
  if (current !== undefined) return current;
  const fresh: Seen = { user: "", assistant: "" };
  seen.set(session, fresh);
  return fresh;
};

const observe = (session: Session, event: SessionEvent): void => {
  const state = seenOf(session);
  if (event.type === "user/message") {
    const text = promptText(event.data as Message);
    if (text !== "") {
      state.user = text;
      state.assistant = "";
    }
    return;
  }
  if (event.type !== "assistant/message") return;
  const data = event.data as { message?: Message } | undefined;
  const text = messageText(data?.message);
  if (text !== "") state.assistant = text;
};

/** The refusal the phase gate shows when it blocks a phase load. */
const refusal = (what: string, why: string): string =>
  `[dev] ${what} was not entered: ${why}\n\nThe dev plugin's phase gate refused it. Tell the user and stop; do not work around it.`;

/** The slug of a skill registered by this plugin (`dev-<slug>`); "" for any other skill. */
const pluginSkill = (name: string): string => {
  const slug = name.startsWith(SKILL_PREFIX) ? name.slice(SKILL_PREFIX.length) : "";
  return slug !== "" && fs.existsSync(path.join(ROOT, "skills", slug, "SKILL.md")) ? slug : "";
};

/** A gated phase entered by the model, gated before the skill loads. */
const gateSkill = (ctx: DshContext, exec: ToolExecution): PreToolDecision | undefined => {
  const args = exec.arguments;
  if (args === null || typeof args !== "object" || Array.isArray(args)) return undefined;
  const name = (args as Record<string, unknown>)["name"];
  if (typeof name !== "string") return undefined;
  const phase = gatedPhase(name);
  if (phase === "") {
    const slug = pluginSkill(name);
    if (slug !== "" && exec.agent !== undefined) {
      const state = seenOf(exec.agent.session);
      state.phase = { skill: slug, plans: plansIn(planText(state.assistant, state.user)) };
    }
    return undefined;
  }
  const agent = exec.agent;
  // Without the agent there is no session to read the plan or directory from: the load blocks.
  if (agent === undefined)
    return {
      kind: "deny",
      reason: refusal(`/${phase}`, failedClosed("the call carries no agent session")),
    };
  const state = seenOf(agent.session);
  const text = planText(state.assistant, state.user);
  const cwd = ctx.workingDirectory.get(agent.session);
  const v = gatePhaseLoad(phase, text, exec.callId, state.phase, true, gateCtx(cwd));
  if ("block" in v) return { kind: "deny", reason: refusal(`/${phase}`, utf8(v.block)) };
  state.phase = v.entry;
  return undefined;
};

/** The record guard, the serial-test check, and the post check, on the three mutator tools. */
const gateMutator = (ctx: DshContext, exec: ToolExecution): PreToolDecision | undefined => {
  const tool = exec.name;
  if (tool !== "bash" && tool !== "write" && tool !== "edit") return undefined;
  const agent = exec.agent;
  if (agent === undefined) {
    // The guards fail open, but visibly: with no session there is no directory to check.
    process.stderr.write(`[dev] ${tool} ran unguarded: the call carries no agent session\n`);
    return undefined;
  }
  const cwd = ctx.workingDirectory.get(agent.session);
  if (tool === "bash") {
    let serial: string | undefined;
    try {
      serial = serialDeny(exec.arguments);
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e);
      agent.inject(note(`[dev] the serial-test check failed, bash ran unchecked: ${why}`));
    }
    if (serial !== undefined) return { kind: "deny", reason: `[dev] ${serial}` };
  }
  const verdict = check(toolCall(tool, exec.arguments, exec.callId), cwd);
  if (verdict !== undefined && "block" in verdict)
    return { kind: "deny", reason: `[dev] ${utf8(verdict.block)}` };
  if (verdict !== undefined && "error" in verdict)
    agent.inject(note(`[dev] the record guard failed, ${tool} ran unguarded: ${verdict.error}`));
  return undefined;
};

/**
 * The refusal of a typed gated phase the gate refuses, or "" to pass: the turn ends blocked rather
 * than load it ungated.
 */
const typedGate = (ctx: DshContext, messages: readonly Message[], agent: Session): string => {
  const state = seenOf(agent);
  for (const message of messages) {
    const text = messageText(message);
    const phase = typedPhase(text);
    if (phase === "") {
      const m = /^[ \t\n\v\f\r]*\/dev-([a-z0-9-]+)(?=[ \t\n\v\f\r]|$)/i.exec(text);
      const slug = m?.[1] ? pluginSkill(`${SKILL_PREFIX}${m[1].toLowerCase()}`) : "";
      if (slug !== "") state.phase = { skill: slug, plans: plansIn(text) };
      continue;
    }
    const verdict = check(
      { hook_event_name: "UserPromptSubmit", prompt: text },
      ctx.workingDirectory.get(agent),
    );
    if (verdict === undefined) {
      state.phase = { skill: phase, plans: plansIn(text) };
      continue;
    }
    const why =
      "block" in verdict
        ? utf8(verdict.block)
        : "error" in verdict
          ? failedClosed(verdict.error)
          : utf8(verdict.postBlock);
    return refusal(`/${phase}`, why);
  }
  return "";
};

/**
 * Registers the plugin on `ctx`: one prompt section, every skill, every /dev-stack-* command, and
 * the listeners that gate a phase load, the mutator calls, and a typed gated phase. The Host
 * disposes every registration with this plugin's context.
 */
export function apply(ctx: DshContext): void {
  ctx.systemPrompt.section({
    name: "dev-stack:rules",
    order: 8000,
    text: () => rules(),
  });

  for (const { registration } of readSkills(ROOT, SKILL_PREFIX)) ctx.skills.register(registration);

  for (const command of COMMANDS) {
    ctx.commands.register({
      name: command.name,
      description: command.description,
      input: { hint: command.argumentHint },
      handler: async ({ agent, rawInput }) => {
        // A write records the user's decision; waiting for idle keeps it from racing a reading turn.
        if (command.write !== undefined) await agent.whenIdle();
        const result = stackCommand(
          command.name,
          rawInput.trim(),
          ctx.workingDirectory.get(agent.session),
          process.env,
        );
        if (result === undefined) return { kind: "error", text: `no command /${command.name}` };
        // A command's text is shown to the user, so a write's note reaches the model as context.
        if (result.note !== undefined) agent.inject(note(result.note));
        return { kind: "success", text: result.text === "" ? "(no output)" : result.text };
      },
    });
  }

  ctx.on("session/event", observe);

  ctx.on("agent/pre-step", async ({ agent, messages }, next): Promise<PreStepDecision> => {
    // The entering prompt is the fallback plan text for a phase load later in this turn.
    const state = seenOf(agent.session);
    for (const message of messages) {
      const text = promptText(message);
      if (text !== "") {
        state.user = text;
        state.assistant = "";
      }
    }
    const decision = await next();
    if (decision.kind !== "enter") return decision;
    // A typed gated phase: the harness injects the skill without the skill tool, so refusing the
    // turn is the only verdict that keeps it unloaded.
    const refused = typedGate(ctx, decision.messages, agent.session);
    if (refused === "") return decision;
    // DSH's reject carries no reason, so the refusal reaches the session as a note first.
    agent.inject(note(refused));
    return { kind: "reject" };
  });

  ctx.on("tools/pre-execute", async (exec, next) => {
    const denied = exec.name === "skill" ? gateSkill(ctx, exec) : gateMutator(ctx, exec);
    if (denied !== undefined) return denied;
    return next();
  });

  ctx.on("tools/post-execute", async (exec, result, next) => {
    const decision = await next();
    if (exec.name !== "bash" || exec.agent === undefined) return decision;
    const verdict = check(
      bashPostCall(exec.callId, result.isError === true),
      ctx.workingDirectory.get(exec.agent.session),
    );
    if (verdict === undefined) return decision;
    if ("error" in verdict) {
      const warnText = {
        type: "text" as const,
        text: `[dev] the plan check after the bash call failed, its changes went unchecked: ${verdict.error}`,
      };
      return { kind: "accept", content: [...(result.content ?? []), warnText] };
    }
    if (!("postBlock" in verdict)) return decision;
    // The report joins the call's own output, so the model learns what was restored.
    const report = { type: "text" as const, text: `[dev] ${utf8(verdict.postBlock)}` };
    return { kind: "accept", content: [...(result.content ?? []), report] };
  });
}
