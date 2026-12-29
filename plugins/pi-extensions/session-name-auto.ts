/**
 * Auto session name.
 *
 * Names a session once, on the first idle after its first turn, from the user's own request plus
 * what the agent ran and answered during that turn.
 *
 * Skill bodies are excluded: Pi stores `/skill:name ...` expanded in the user message, so only the
 * skill's name and what the user typed after it are used. Tool results are excluded too, since a
 * read skill file would leak the body.
 *
 * The issue number in front of the name is found by code, not by the model. One in the user's
 * request always wins over one in the agent's commands, which also mention other issues.
 *
 * Disable with PI_AUTO_SESSION_NAME=off.
 * The naming model is PI_DEFAULT_MODEL=provider/modelId, or deepseek/deepseek-flash when unset.
 */
import {
  type ExtensionAPI,
  type ExtensionContext,
  parseSkillBlock,
  type SessionEntry,
} from "@earendil-works/pi-coding-agent";

const MAX_PROMPT_CHARS = 1200;
const MAX_ANSWER_CHARS = 700;
const MAX_ACTIVITY_ITEMS = 20;
const MAX_ARG_CHARS = 120;
const MAX_NAME_CHARS = 60;
const MAX_ATTEMPTS = 2;
const TIMEOUT_MS = 20_000;
// Some models cannot turn thinking off, so leave room for it plus a short name.
const MAX_TOKENS = 2048;

const USER_ISSUE = /(?:(?<![A-Za-z0-9_])#|\bissues?(?:\/|\s+#?))(\d{1,6})\b/i;
const USER_PR_LINK = /\/(?:pull|stack)\/(\d{1,6})\b/g;
/** Only commands about one issue: a bare #123 is often a search or another PR. */
const AGENT_ISSUE = /\bgh\s+issue\s+(?:view|comment|edit)\s+(\d{1,6})\b|\bissues\/(\d{1,6})\b/i;

/** The argument that says most about a tool call. */
const ARG_KEYS = ["command", "path", "pattern", "query", "url", "description", "prompt"];

type Digest = {
  request: string;
  skill?: string;
  issue?: string;
  activity: string[];
  /** The agent's last text in the turn, which usually states the result. */
  answer: string;
};

function textOf(content: string | readonly { type: string; text?: string }[]): string {
  if (typeof content === "string") return content.trim();
  return content
    .flatMap((block) => (block.type === "text" ? [block.text ?? ""] : []))
    .join("\n")
    .trim();
}

/** One line of at most `max` characters, cut between words where possible. */
function clip(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${space > max / 2 ? cut.slice(0, space) : cut}…`;
}

function describeCall(name: string, args: Record<string, unknown>): string {
  const isText = (value: unknown) => typeof value === "string" && value.trim() !== "";
  const key = ARG_KEYS.find((candidate) => isText(args[candidate]));
  const value = key ? args[key] : Object.values(args).find(isText);
  return value ? `${name}: ${clip(String(value), MAX_ARG_CHARS)}` : name;
}

export function findIssue(request: string, commands: string[]): string | undefined {
  const asked = request.match(USER_ISSUE)?.[1];
  if (asked) return `#${asked}`;
  // Several PRs have no main one.
  const prs = new Set([...request.matchAll(USER_PR_LINK)].map((match) => match[1]));
  if (prs.size > 0) return prs.size === 1 ? `#${[...prs][0]}` : undefined;
  for (const command of commands) {
    const match = command.match(AGENT_ISSUE);
    if (match) return `#${match[1] ?? match[2]}`;
  }
  return undefined;
}

/** The first turn: it ends at the second user message. */
export function collectDigest(entries: SessionEntry[]): Digest | undefined {
  let request: string | undefined;
  let skill: string | undefined;
  let answer = "";
  const activity: string[] = [];
  const commands: string[] = [];

  for (const entry of entries) {
    if (entry.type !== "message") continue;
    const { message } = entry;
    if (message.role === "user") {
      if (request !== undefined) break;
      const text = textOf(message.content);
      const block = parseSkillBlock(text);
      skill = block?.name;
      request = block ? (block.userMessage ?? "") : text;
    } else if (message.role === "assistant" && request !== undefined) {
      answer = textOf(message.content) || answer;
      for (const block of message.content) {
        if (block.type !== "toolCall") continue;
        const args = block.arguments as Record<string, unknown>;
        activity.push(describeCall(block.name, args));
        if (typeof args.command === "string") commands.push(args.command);
      }
    }
  }

  if (request === undefined || !(request || answer || activity.length > 0)) return undefined;
  return {
    request: clip(request, MAX_PROMPT_CHARS),
    skill,
    issue: findIssue(request, commands),
    activity: activity.slice(0, MAX_ACTIVITY_ITEMS),
    answer: clip(answer, MAX_ANSWER_CHARS),
  };
}

export function buildPrompt({ request, skill, activity, answer }: Digest): string {
  const sections = [
    "Name this coding session so that the user can find it in a list later. Reply with the name only: 3-6 words, in the language of the user request, no quotes, no final period, no issue or PR number. Name the specific subject: the feature, bug, file or system. Do not name the workflow: words such as autopilot, triage, session, resume, handoff or review say nothing about the subject.",
  ];
  if (request) sections.push(`USER REQUEST:\n${request}`);
  if (skill) sections.push(`WORKFLOW (not the subject): ${skill}`);
  if (activity.length > 0)
    sections.push(`AGENT RAN:\n${activity.map((item) => `- ${item}`).join("\n")}`);
  if (answer) sections.push(`AGENT ANSWERED:\n${answer}`);
  return sections.join("\n\n");
}

export function cleanName(raw: string, issue: string | undefined): string | undefined {
  const line = raw.split(/\r?\n/).find((candidate) => candidate.trim() !== "") ?? "";
  const name = line
    .replace(/^[\s>*"'`“”‘’]+/, "")
    .replace(/^(?:session|name|title)\s*:\s*/i, "")
    .replace(/^#\d+[\s:–-]*/, "") // The model's own number may be the wrong one.
    .replace(/[\s.,;:!?*_~"'`“”‘’]+$/, "");
  return name ? clip(issue ? `${issue} ${name}` : name, MAX_NAME_CHARS) : undefined;
}

async function requestName(ctx: ExtensionContext, digest: Digest): Promise<string> {
  const [provider, id] = (process.env.PI_DEFAULT_MODEL ?? "deepseek/deepseek-flash")
    .replace(/:\w+$/, "")
    .split("/");
  const model = ctx.modelRegistry.find(provider, id);
  if (!model) throw new Error("no model");
  const reply = await ctx.modelRegistry
    .streamSimple(
      model,
      {
        messages: [
          {
            role: "user",
            content: [{ type: "text", text: buildPrompt(digest) }],
            timestamp: Date.now(),
          },
        ],
      },
      {
        // No `reasoning`: "off" is not a level, and is raised to low on models without it.
        maxTokens: MAX_TOKENS,
        temperature: 0,
        // This side request must not replace the conversation's server-side state.
        disableContinuation: true,
        // opencode-go routes by session and rejects requests without an ID.
        sessionId: ctx.sessionManager.getSessionId(),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      },
    )
    .result();
  // Failures are reported in the reply, not thrown.
  if (reply.stopReason !== "stop")
    throw new Error(reply.errorMessage ?? `stopped with ${reply.stopReason}`);
  const name = cleanName(textOf(reply.content), digest.issue);
  if (!name) throw new Error("empty answer");
  return name;
}

export default function (pi: ExtensionAPI) {
  if (process.env.PI_AUTO_SESSION_NAME === "off") return;
  let attempts = 0;
  let naming = false;
  /** Changes with the session, so that a late answer never names another one. */
  let generation = 0;

  const reset = () => {
    attempts = 0;
    naming = false;
    generation += 1;
  };
  pi.on("session_start", reset);
  pi.on("session_shutdown", reset);

  pi.on("agent_settled", (event, ctx) => {
    if (!ctx.hasUI || event.aborted || naming || attempts >= MAX_ATTEMPTS) return;
    if (pi.getSessionName()) return;
    const digest = collectDigest(ctx.sessionManager.getBranch());
    if (!digest) return;

    attempts += 1;
    naming = true;
    const started = generation;
    // Not awaited, because Pi waits for this handler.
    void requestName(ctx, digest)
      .then((name) => {
        if (started !== generation || pi.getSessionName()) return;
        pi.setSessionName(name);
        ctx.ui.notify(`Session named: ${name}`, "info");
      })
      .catch((error) => {
        // The next idle tries again, so only the last failure is worth a message.
        if (started !== generation || attempts < MAX_ATTEMPTS) return;
        const reason = error instanceof Error ? error.message : String(error);
        ctx.ui.notify(`Session not named: ${reason}`, "warning");
      })
      .finally(() => {
        if (started === generation) naming = false;
      });
  });
}
