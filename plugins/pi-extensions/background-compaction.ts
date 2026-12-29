/**
 * Background auto-compaction.
 *
 * Pi summarizes when the context crosses `contextWindow - reserveTokens`, and the agent waits for
 * it. This starts the summary BUFFER_TOKENS before that threshold while the agent keeps working, and
 * applies it as soon as it is done: between two turns of a run, or at once when the agent is idle.
 * Messages added in the meantime are kept verbatim. If the threshold comes first, Pi's compaction
 * waits for the running summary. A normal, blocking summary is made whenever the prepared one is
 * missing, failed, stale, or would leave the context too large, and for `/compact <text>`.
 *
 * The agent writes the background summary itself, in a side request that is not added to the
 * conversation. That request is the conversation plus one message, so nearly all of it is read from
 * the provider's cache. Pi's compact() sends the messages in another form, which is never cached;
 * it is the fallback when the agent gives no usable summary.
 *
 * Each summary ends with the user's own messages, copied from the session by fixed rules, so that
 * requirements do not drift as summaries are summarized again.
 */
import type { ThinkingLevel } from "@earendil-works/pi-ai";
import {
  type CompactionResult,
  compact,
  convertToLlm,
  type ExtensionAPI,
  type ExtensionContext,
  estimateTokens,
  type FileOperations,
  findCutPoint,
  getAgentDir,
  getLatestCompactionEntry,
  parseSkillBlock,
  type SessionBeforeCompactEvent,
  type SessionEntry,
  SettingsManager,
} from "@earendil-works/pi-coding-agent";

/** Room for what the agent adds while the summary runs. That does not depend on the threshold. */
const BUFFER_TOKENS = 35_000;
/** Keeps the buffer in proportion when the threshold is small. */
const MAX_BUFFER_RATIO = 0.2;
const STATUS_KEY = "background-compaction";
const AGENT_USAGE = "compaction-agent-summary";
const SUMMARY_REQUEST = `The older part of this conversation is about to be replaced by a summary that you write now, and you will continue the work from it. The most recent messages stay as they are, after the summary. Do not continue the task or call tools; a tool call without a real result is still running.

Summarize the whole conversation, including any earlier summary in it. State only what the conversation shows. Preserve exact file paths, names, commands and error messages. Where a later user message replaces an earlier one, keep only what still applies. Do not copy the <user-messages> list: it is added again automatically.

Reply with only the summary, in this exact format, each section concise:

## Goal
[What the user wants]

## Constraints & Preferences
- [User requirements and corrections that still apply; skills and project rules you follow, with file paths]

## Progress
### Done
- [x] [Completed work]
### In Progress
- [ ] [Current work]
### Blocked
- [Open problems, if any]

## Key Decisions
- **[Decision]**: [Reason]

## Next Steps
1. [What happens next, in order]

## Critical Context
- [Exact details that must not be lost]`;
const REQUIRED_HEADINGS = ["## Goal", "## Progress", "## Next Steps"];
const AGENT_SUMMARY_NOTE =
  "(This summary was written after the first of the messages that follow it, so it may already cover them.)";

const USER_MESSAGES_OPEN =
  "<user-messages>\nThe user's earlier messages, verbatim and in order. Later ones replace earlier ones, and the work they ask for may be done already: see Progress above.";
const USER_MESSAGES_CLOSE = "</user-messages>";
/** About 8k tokens for all messages and 2k for one. */
const MAX_USER_CHARS = 32_000;
const MAX_USER_MESSAGE_CHARS = 8_000;
/** Messages up to this length, such as "do it", get the end of the agent's previous text. */
const SHORT_MESSAGE_CHARS = 200;
const AGENT_CONTEXT_CHARS = 200;

type Preparation = SessionBeforeCompactEvent["preparation"];
type Settings = Preparation["settings"];
type Model = NonNullable<ExtensionContext["model"]>;

type Job = {
  controller: AbortController;
  leafId: string;
  firstKeptEntryId: string;
  previousCompactionId: string | undefined;
  /** Undefined when the summary failed. Never rejects. */
  result: Promise<CompactionResult | undefined>;
  /** The result, once it is there. */
  ready?: CompactionResult;
};

/** Pi does not carry file lists over from compactions an extension supplied. */
function addPreviousFiles(fileOps: FileOperations, entries: SessionEntry[]) {
  const details = getLatestCompactionEntry(entries)?.details as
    | { readFiles?: unknown; modifiedFiles?: unknown }
    | undefined;
  if (Array.isArray(details?.readFiles)) for (const f of details.readFiles) fileOps.read.add(f);
  if (Array.isArray(details?.modifiedFiles))
    for (const f of details.modifiedFiles) fileOps.edited.add(f);
}

function addFileOp(fileOps: FileOperations, tool: string, args: unknown) {
  const path = (args as { path?: unknown } | undefined)?.path;
  if (typeof path !== "string" || !path) return;
  if (tool === "read") fileOps.read.add(path);
  else if (tool === "write") fileOps.written.add(path);
  else if (tool === "edit") fileOps.edited.add(path);
}

/** Pi's prepareCompaction(), which the package does not export. */
function prepare(
  ctx: ExtensionContext,
  settings: Settings,
  tokensBefore: number,
): Preparation | undefined {
  const { entries } = ctx.sessionManager.buildSessionProjection();
  const sources = entries.map((entry) => entry.sourceEntry);
  const previousIndex = entries.findIndex(
    (entry) => entry.sourceEntry.type === "compaction" && entry.messages.length > 0,
  );
  const previous = sources[previousIndex];
  const start = previousIndex + 1;
  const cut = findCutPoint(sources, start, sources.length, settings.keepRecentTokens);
  const firstKept = sources[cut.firstKeptEntryIndex];
  if (!firstKept) return undefined;

  const messagesIn = (from: number, to: number) =>
    entries
      .slice(from, to)
      .flatMap((entry) =>
        entry.sourceEntry.type === "compaction"
          ? []
          : entry.messages.filter((message) => message.role !== "system"),
      );
  const historyEnd = cut.isSplitTurn ? cut.turnStartIndex : cut.firstKeptEntryIndex;
  const messagesToSummarize = messagesIn(start, historyEnd);
  const turnPrefixMessages = messagesIn(historyEnd, cut.firstKeptEntryIndex);
  if (messagesToSummarize.length + turnPrefixMessages.length === 0) return undefined;

  const fileOps: FileOperations = { read: new Set(), written: new Set(), edited: new Set() };
  addPreviousFiles(fileOps, ctx.sessionManager.getBranch());
  for (const message of [...messagesToSummarize, ...turnPrefixMessages]) {
    if (message.role === "assistant") {
      for (const block of message.content)
        if (block.type === "toolCall") addFileOp(fileOps, block.name, block.arguments);
    } else if (message.role === "toolResult") {
      for (const call of message.nestedCalls?.calls ?? [])
        addFileOp(fileOps, call.name, call.arguments);
    }
  }

  return {
    firstKeptEntryId: firstKept.id,
    messagesToSummarize,
    turnPrefixMessages,
    isSplitTurn: cut.isSplitTurn,
    tokensBefore,
    previousSummary:
      previous?.type === "compaction" ? withoutUserMessages(previous.summary) : undefined,
    fileOps,
    settings,
  };
}

function textOf(content: string | readonly { type: string; text?: string }[]): string {
  if (typeof content === "string") return content;
  return content.flatMap((block) => (block.type === "text" ? [block.text ?? ""] : [])).join("\n");
}

function cutMiddle(text: string, limit: number): string {
  if (text.length <= limit) return text;
  const head = Math.floor((limit * 2) / 3);
  const omitted = text.length - limit;
  return `${text.slice(0, head)}\n[... ${omitted} characters omitted ...]\n${text.slice(head - limit)}`;
}

/** The user's messages before `firstKeptEntryId`, also those from before earlier compactions. */
function userMessagesBlock(branch: SessionEntry[], firstKeptEntryId: string): string {
  const edits = new Map(
    branch.flatMap((entry) =>
      entry.type === "context_edit" ? [[entry.targetId, entry.replacement] as const] : [],
    ),
  );
  const items: string[] = [];
  let agentText = "";
  for (const entry of branch) {
    if (entry.id === firstKeptEntryId) break;
    if (entry.type !== "message") continue;
    const { message } = entry;
    if (message.role !== "user" && message.role !== "assistant") continue;
    const edit = edits.get(entry.id);
    if (edit === null) continue; // Removed from the context.
    const text = textOf(edit?.content ?? message.content).trim();
    if (!text) continue;
    if (message.role === "assistant") {
      agentText = text;
      continue;
    }
    // The agent can read a skill again; only what the user typed after its name is unique.
    const skill = parseSkillBlock(text);
    const said = skill
      ? `[skill ${skill.name}: ${skill.location}]\n${skill.userMessage ?? ""}`.trim()
      : text;
    const context =
      !skill && agentText && text.length <= SHORT_MESSAGE_CHARS
        ? `[agent, just before: ...${agentText.replace(/\s+/g, " ").slice(-AGENT_CONTEXT_CHARS)}]\n`
        : "";
    items.push(`${context}[user] ${cutMiddle(said, MAX_USER_MESSAGE_CHARS)}`);
  }

  // The first message usually states the task; after it, the newest matter most.
  const [first, ...rest] = items;
  if (first === undefined) return "";
  let room = MAX_USER_CHARS - first.length;
  let from = rest.length;
  while (from > 0 && rest[from - 1].length <= room) room -= rest[--from].length;
  const kept = [
    first,
    ...(from > 0 ? [`[... ${from} messages omitted ...]`] : []),
    ...rest.slice(from),
  ];
  return `\n\n${USER_MESSAGES_OPEN}\n\n${kept.join("\n\n")}\n${USER_MESSAGES_CLOSE}`;
}

/** The block is always last, and is built from the session each time. */
function withoutUserMessages(summary: string): string {
  const start = summary.indexOf(USER_MESSAGES_OPEN);
  return start < 0 ? summary : summary.slice(0, start).trimEnd();
}

/** Pi's file lists, which the package does not export. */
function fileLists(fileOps: FileOperations) {
  const modified = new Set([...fileOps.edited, ...fileOps.written]);
  const readFiles = [...fileOps.read].filter((file) => !modified.has(file)).sort();
  const modifiedFiles = [...modified].sort();
  const section = (tag: string, files: string[]) =>
    files.length > 0 ? `\n\n<${tag}>\n${files.join("\n")}\n</${tag}>` : "";
  return {
    details: { readFiles, modifiedFiles },
    text: section("read-files", readFiles) + section("modified-files", modifiedFiles),
  };
}

/** Whether what the job read, which is everything up to its leaf, is still in the context. */
function isCurrent(job: Job, branch: SessionEntry[]): boolean {
  const leaf = branch.findIndex((entry) => entry.id === job.leafId);
  const firstKept = branch.findIndex((entry) => entry.id === job.firstKeptEntryId);
  if (leaf < 0 || firstKept < 0) return false;
  if (getLatestCompactionEntry(branch)?.id !== job.previousCompactionId) return false;
  const read = new Set(branch.slice(0, leaf + 1).map((entry) => entry.id));
  return !branch
    .slice(leaf + 1)
    .some((entry) => entry.type === "context_edit" && read.has(entry.targetId));
}

/** Estimated size of the messages that stay verbatim when the job's summary is applied. */
function keptTokens(job: Job, ctx: ExtensionContext): number {
  const { entries } = ctx.sessionManager.buildSessionProjection();
  const start = entries.findIndex((entry) => entry.sourceEntry.id === job.firstKeptEntryId);
  if (start < 0) return Number.POSITIVE_INFINITY;
  return entries
    .slice(start)
    .flatMap((entry) => entry.messages)
    .reduce((sum, message) => sum + estimateTokens(message), 0);
}

function loadSettings(ctx: ExtensionContext): SettingsManager {
  return SettingsManager.create(ctx.cwd, getAgentDir(), {
    projectTrusted: ctx.isProjectTrusted(),
  });
}

/** The context size that starts a job, given the one at which Pi compacts. */
function softLimit(hard: number): number {
  return hard - Math.min(BUFFER_TOKENS, hard * MAX_BUFFER_RATIO);
}

/** Whether applying the job is correct and leaves the context below the point that starts a job. */
function isUsable(job: Job, ctx: ExtensionContext, reserveTokens: number): boolean {
  const hard = (ctx.model?.contextWindow ?? 0) - reserveTokens;
  return isCurrent(job, ctx.sessionManager.getBranch()) && keptTokens(job, ctx) < softLimit(hard);
}

export default function (pi: ExtensionAPI) {
  // Kept after a failure too, so each compaction cycle gets one background attempt.
  let job: Job | undefined;

  function drop() {
    job?.controller.abort();
    job = undefined;
  }

  /** Undefined when the agent gave no usable summary. */
  async function askAgent(
    ctx: ExtensionContext,
    model: Model,
    signal: AbortSignal,
  ): Promise<string | undefined> {
    const { thinkingLevel, ui } = ctx;
    try {
      // The conversation unchanged plus one message. Model, thinking level, tools and session id
      // stay the agent's own, so the provider can reuse its cached prefix.
      const reply = await ctx.modelRegistry
        .streamSimple(
          model,
          {
            messages: [
              ...convertToLlm(ctx.sessionManager.buildSessionProjection().messages),
              {
                role: "user",
                content: [{ type: "text", text: SUMMARY_REQUEST }],
                timestamp: Date.now(),
              },
            ],
          },
          {
            reasoning:
              thinkingLevel === "off" ? undefined : (thinkingLevel as ThinkingLevel | undefined),
            sessionId: ctx.sessionManager.getSessionId(),
            // This side request must not replace the conversation's server-side state.
            disableContinuation: true,
            signal,
          },
        )
        .result();
      if (signal.aborted) return undefined;
      const { provider, usage } = reply;
      pi.appendUsage({ kind: AGENT_USAGE, provider, model: reply.model, usage });
      if (reply.stopReason === "error") throw new Error(reply.errorMessage ?? "request failed");
      // A tool call is the agent continuing its task, and a length stop is half a summary.
      if (reply.stopReason !== "stop") throw new Error(`stopped with ${reply.stopReason}`);
      const text = withoutUserMessages(textOf(reply.content)).trim();
      if (!REQUIRED_HEADINGS.every((heading) => text.includes(heading)))
        throw new Error("the answer is not a summary");
      return text;
    } catch (error) {
      if (signal.aborted) return undefined;
      const reason = error instanceof Error ? error.message : String(error);
      ui.notify(`The agent gave no summary, using Pi's: ${reason}`, "info");
      return undefined;
    }
  }

  /** Pi's compact(), with the user's messages added. */
  async function summarize(
    ctx: ExtensionContext,
    model: Model,
    preparation: Preparation,
    signal: AbortSignal,
    instructions?: string,
  ): Promise<CompactionResult> {
    const branch = ctx.sessionManager.getBranch();
    const { modelRegistry, thinkingLevel } = ctx;
    const result = await compact(
      preparation,
      model,
      undefined, // The registry resolves auth.
      undefined,
      instructions,
      signal,
      thinkingLevel,
      (m, context, options) => modelRegistry.streamSimple(m, context, options),
      undefined,
      loadSettings(ctx).getRetrySettings(),
    );
    const summary =
      withoutUserMessages(result.summary) + userMessagesBlock(branch, preparation.firstKeptEntryId);
    return { ...result, summary };
  }

  function start(ctx: ExtensionContext, manager: SettingsManager, tokens: number) {
    const { model, ui } = ctx;
    const leafId = ctx.sessionManager.getLeafId();
    if (!model || !leafId) return;
    const preparation = prepare(ctx, manager.getCompactionSettings(model), tokens);
    if (!preparation) return;

    const branch = ctx.sessionManager.getBranch();
    const controller = new AbortController();
    const { signal } = controller;
    const run = async () => {
      ui.setStatus(STATUS_KEY, "compacting in background");
      try {
        const written = await askAgent(ctx, model, signal);
        if (signal.aborted) return undefined;
        if (written) {
          const { firstKeptEntryId } = preparation;
          const files = fileLists(preparation.fileOps);
          ui.setStatus(STATUS_KEY, "compaction ready");
          return {
            summary: `${AGENT_SUMMARY_NOTE}\n\n${written}${files.text}${userMessagesBlock(branch, firstKeptEntryId)}`,
            firstKeptEntryId,
            tokensBefore: preparation.tokensBefore,
            details: files.details,
          };
        }
        const { usage, ...result } = await summarize(ctx, model, preparation, signal);
        if (signal.aborted) return undefined;
        // Recorded here, not on the compaction, so a summary that is never used still counts.
        if (usage)
          pi.appendUsage({ kind: STATUS_KEY, provider: model.provider, model: model.id, usage });
        ui.setStatus(STATUS_KEY, "compaction ready");
        return result;
      } catch (error) {
        if (signal.aborted) return undefined;
        ui.setStatus(STATUS_KEY, undefined);
        const reason = error instanceof Error ? error.message : String(error);
        ui.notify(`Background compaction failed, Pi will compact normally: ${reason}`, "warning");
        return undefined;
      }
    };
    const started: Job = {
      controller,
      leafId,
      firstKeptEntryId: preparation.firstKeptEntryId,
      previousCompactionId: getLatestCompactionEntry(branch)?.id,
      result: run(),
    };
    job = started;
    void started.result.then((result) => {
      started.ready = result;
      applyWhenIdle(ctx);
    });
  }

  /** Runs Pi's own compaction, which takes the summary through session_before_compact. */
  function applyWhenIdle(ctx: ExtensionContext) {
    const target = job;
    // Without a UI the process exits after the run.
    if (!target?.ready || !ctx.hasUI) return;
    // Deferred so that a prompt queued by another extension starts first; compact() would abort it.
    setTimeout(() => {
      // Checked first: ctx throws after shutdown, which drops the job.
      if (job !== target || !ctx.isIdle() || !ctx.model) return;
      const { reserveTokens } = loadSettings(ctx).getCompactionSettings(ctx.model);
      if (isUsable(target, ctx, reserveTokens)) ctx.compact();
    }, 0);
  }

  // Tool results are saved by now, so neither the snapshot nor the kept messages have an unanswered
  // tool call. The summary is not awaited, because Pi waits for this handler.
  pi.on("turn_end", (event, ctx) => {
    if (!ctx.model || event.outcome !== "completed") return;
    if (job) {
      // Only between turns: Pi's recovery of a truncated final answer ignores messages older than
      // the latest compaction. After the run, agent_settled applies the summary.
      const midRun = event.message.role === "assistant" && event.message.stopReason === "toolUse";
      if (!job.ready || !midRun) return;
      const { reserveTokens } = loadSettings(ctx).getCompactionSettings(ctx.model);
      if (!isUsable(job, ctx, reserveTokens)) return;
      const { summary, details } = job.ready;
      const { firstKeptEntryId } = job;
      reset(event, ctx); // Entries added here do not fire session_compact.
      return {
        entries: [...event.entries, { type: "compaction", summary, details, firstKeptEntryId }],
      };
    }
    const tokens = ctx.getContextUsage()?.tokens;
    if (!tokens) return;
    const manager = loadSettings(ctx);
    const { enabled, reserveTokens, keepRecentTokens } = manager.getCompactionSettings(ctx.model);
    const hard = ctx.model.contextWindow - reserveTokens;
    const soft = softLimit(hard);
    if (!enabled || soft <= keepRecentTokens || tokens < soft || tokens > hard) return;
    start(ctx, manager, tokens);
  });

  pi.on("session_before_compact", async (event, ctx) => {
    const { preparation, branchEntries, signal } = event;
    if (
      job &&
      !event.customInstructions &&
      isUsable(job, ctx, preparation.settings.reserveTokens)
    ) {
      const { firstKeptEntryId } = job;
      const cancelled = new Promise<undefined>((resolve) => {
        if (signal.aborted) resolve(undefined);
        signal.addEventListener("abort", () => resolve(undefined), { once: true });
      });
      const result = await Promise.race([job.result, cancelled]);
      if (signal.aborted) return undefined;
      if (result)
        return {
          // The job's own cut point: later messages are not in its summary.
          compaction: { ...result, firstKeptEntryId, tokensBefore: preparation.tokensBefore },
        };
    }

    // Pi reads this same object if it has to summarize after all.
    addPreviousFiles(preparation.fileOps, branchEntries);
    if (preparation.previousSummary)
      preparation.previousSummary = withoutUserMessages(preparation.previousSummary);
    if (!ctx.model) return undefined;
    try {
      return {
        compaction: await summarize(ctx, ctx.model, preparation, signal, event.customInstructions),
      };
    } catch (error) {
      if (!signal.aborted) {
        const reason = error instanceof Error ? error.message : String(error);
        ctx.ui.notify(`Compaction failed, Pi will try again: ${reason}`, "warning");
      }
      return undefined;
    }
  });

  const reset = (_event: unknown, ctx: ExtensionContext) => {
    drop();
    ctx.ui.setStatus(STATUS_KEY, undefined);
  };
  pi.on("agent_settled", (_event, ctx) => applyWhenIdle(ctx));
  pi.on("session_compact", reset);
  pi.on("session_tree", reset);
  pi.on("session_shutdown", drop);
}
