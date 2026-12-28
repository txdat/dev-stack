// SDK messages as the updates, usage, and failure wording that pi-swarm reads.

import type {
  ModelUsage,
  SDKAssistantMessage,
  SDKAssistantMessageError,
  SDKRateLimitInfo,
  SDKResultMessage,
  SDKUserMessage,
} from "@anthropic-ai/claude-agent-sdk";

const textBlock = (text: string) => ({ type: "text", text });

/** The `session/update` updates of a main-thread message; subagent messages give none. */
export const updatesOf = (message: SDKAssistantMessage | SDKUserMessage): object[] => {
  if (message.parent_tool_use_id !== null) return [];
  if (message.type === "assistant") {
    const messageId = message.message.id;
    return message.message.content.flatMap((block): object[] => {
      if (block.type === "text" && block.text)
        return [
          { sessionUpdate: "agent_message_chunk", messageId, content: textBlock(block.text) },
        ];
      if (block.type === "thinking" && block.thinking)
        return [
          { sessionUpdate: "agent_thought_chunk", messageId, content: textBlock(block.thinking) },
        ];
      if (block.type !== "tool_use") return [];
      return [
        {
          sessionUpdate: "tool_call",
          toolCallId: block.id,
          name: block.name,
          title: block.name,
          status: "in_progress",
          rawInput: block.input,
        },
      ];
    });
  }
  const { content } = message.message;
  if (typeof content === "string") return [];
  return content.flatMap((block): object[] => {
    if (block.type !== "tool_result") return [];
    const parts =
      typeof block.content === "string"
        ? [textBlock(block.content)]
        : (block.content ?? []).map((part) =>
            textBlock(part.type === "text" ? part.text : `[${part.type}]`),
          );
    return [
      {
        sessionUpdate: "tool_call_update",
        toolCallId: block.tool_use_id,
        status: block.is_error ? "failed" : "completed",
        // pi-swarm reads flat text blocks, not ACP's nested content entries.
        content: parts,
      },
    ];
  });
};

export interface Totals {
  inputTokens: number;
  outputTokens: number;
  thoughtTokens: number;
  cachedReadTokens: number;
  cachedWriteTokens: number;
}

export const noTokens: Totals = {
  inputTokens: 0,
  outputTokens: 0,
  thoughtTokens: 0,
  cachedReadTokens: 0,
  cachedWriteTokens: 0,
};

/** The session's cumulative tokens over every model, subagents' included. */
export const totalsOf = (usage: Record<string, ModelUsage>): Totals => {
  const totals = { ...noTokens };
  for (const model of Object.values(usage)) {
    totals.inputTokens += model.inputTokens;
    totals.outputTokens += model.outputTokens;
    totals.thoughtTokens += model.thinkingTokens ?? 0;
    totals.cachedReadTokens += model.cacheReadInputTokens;
    totals.cachedWriteTokens += model.cacheCreationInputTokens;
  }
  return totals;
};

/** An answer's usage; thought tokens are already inside the output tokens. */
export const usageSince = (now: Totals, baseline: Totals) => {
  const usage = {
    inputTokens: now.inputTokens - baseline.inputTokens,
    outputTokens: now.outputTokens - baseline.outputTokens,
    thoughtTokens: now.thoughtTokens - baseline.thoughtTokens,
    cachedReadTokens: now.cachedReadTokens - baseline.cachedReadTokens,
    cachedWriteTokens: now.cachedWriteTokens - baseline.cachedWriteTokens,
  };
  const totalTokens =
    usage.inputTokens + usage.outputTokens + usage.cachedReadTokens + usage.cachedWriteTokens;
  return { ...usage, totalTokens };
};

/** Errors that pi-swarm's classifier reads as retryable by their own name. */
const RETRYABLE: readonly SDKAssistantMessageError[] = ["rate_limit", "overloaded", "server_error"];

export const failureMessage = (
  result: SDKResultMessage,
  error: SDKAssistantMessageError | undefined,
  rejection: SDKRateLimitInfo | undefined,
): string => {
  const text = result.subtype === "success" ? result.result : result.errors.join("; ");
  // A transient 429 also emits a rejection, but one without a limit type.
  const quota =
    error === "billing_error" ||
    (error === "rate_limit" && rejection?.rateLimitType !== undefined) ||
    (result.subtype === "success" && result.api_error_status === 402);
  if (quota) return `Quota exceeded: ${text}`;
  return error !== undefined && RETRYABLE.includes(error) ? `${error}: ${text}` : text;
};
