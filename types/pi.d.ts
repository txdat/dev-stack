// The part of Pi's extension API (@earendil-works/pi-coding-agent) that plugins/dev/pi/dev.ts
// uses, declared here so the SDK is not a dependency. Pi loads the extension and passes these
// objects in; dev.ts imports types only, so the build emits no import of the package.
//
// Copied from SDK 1.6.1's dist/core/extensions/types.d.ts, dist/core/session-manager.d.ts, and
// dist/core/tools/*.d.ts, narrowed to the members dev.ts reads or calls. When dev.ts needs another
// member, add it here from the SDK's declarations.

declare module "@earendil-works/pi-coding-agent" {
  export interface TextContent {
    type: "text";
    text: string;
  }

  export interface ImageContent {
    type: "image";
    data: string;
    mimeType: string;
  }

  /** A message in the session. dev.ts reads only its role and content. */
  export interface AgentMessage {
    role: string;
    content?: unknown;
  }

  // ── session entries ──

  interface SessionEntryBase {
    id: string;
    parentId: string | null;
    timestamp: string;
  }

  export interface SessionMessageEntry extends SessionEntryBase {
    type: "message";
    message: AgentMessage;
  }

  export interface CustomEntry<T = unknown> extends SessionEntryBase {
    type: "custom";
    customType: string;
    data?: T;
  }

  /** Every other entry type, whose fields dev.ts never reads. */
  export interface OtherSessionEntry extends SessionEntryBase {
    type:
      | "thinking_level_change"
      | "model_change"
      | "usage"
      | "compaction"
      | "branch_summary"
      | "custom_message"
      | "context_edit"
      | "label"
      | "session_info";
  }

  export type SessionEntry = SessionMessageEntry | CustomEntry | OtherSessionEntry;

  export interface ReadonlySessionManager {
    getBranch(fromId?: string): SessionEntry[];
  }

  // ── contexts ──

  export interface ExtensionUIContext {
    notify(message: string, type?: "info" | "warning" | "error"): void;
  }

  export interface ExtensionContext {
    cwd: string;
    ui: ExtensionUIContext;
    sessionManager: ReadonlySessionManager;
  }

  export interface ExtensionCommandContext extends ExtensionContext {
    /** Wait for the agent to finish streaming. */
    waitForIdle(): Promise<void>;
  }

  // ── events ──

  export interface BeforeAgentStartEvent {
    type: "before_agent_start";
    readonly systemPrompt: string;
    /** SDK 1.9+: Pi diffs `sections` against the transcript and appends only the changed ones. */
    readonly systemPromptOptions?: {
      sections: Record<string, string>;
      /** Set by an earlier handler's returned systemPrompt; Pi then renders no sections. */
      forceSystemPrompt?: string;
    };
  }

  export interface BeforeAgentStartEventResult {
    systemPrompt?: string;
  }

  export interface MessageEndEvent {
    type: "message_end";
    message: AgentMessage;
  }

  export interface InputEvent {
    type: "input";
    text: string;
    images?: ImageContent[];
    source: "interactive" | "rpc" | "extension";
  }

  export type InputEventResult =
    | { action: "continue" }
    | { action: "transform"; text: string; images?: ImageContent[] }
    | { action: "handled" };

  interface ToolCallEventBase {
    type: "tool_call";
    /** `<parent id>/<n>` for a call another tool made. */
    toolCallId: string;
    parentToolCallId?: string;
  }

  export interface BashToolCallEvent extends ToolCallEventBase {
    toolName: "bash";
    input: { command: string; timeout?: number };
  }

  export interface ReadToolCallEvent extends ToolCallEventBase {
    toolName: "read";
    input: { path: string; offset?: number; limit?: number };
  }

  export interface EditToolCallEvent extends ToolCallEventBase {
    toolName: "edit";
    input: { path: string; edits: { oldText: string; newText: string }[] };
  }

  export interface WriteToolCallEvent extends ToolCallEventBase {
    toolName: "write";
    input: { path: string; content: string };
  }

  /** Any other tool, including Pi's powershell, grep, find, and ls, which dev.ts passes. */
  export interface CustomToolCallEvent extends ToolCallEventBase {
    toolName: string;
    input: Record<string, unknown>;
  }

  export type ToolCallEvent =
    | BashToolCallEvent
    | ReadToolCallEvent
    | EditToolCallEvent
    | WriteToolCallEvent
    | CustomToolCallEvent;

  export interface ToolCallEventResult {
    block?: boolean;
    reason?: string;
  }

  interface ToolResultEventBase {
    type: "tool_result";
    toolCallId: string;
    parentToolCallId?: string;
    input: Record<string, unknown>;
    content: (TextContent | ImageContent)[];
    isError: boolean;
  }

  export interface BashToolResultEvent extends ToolResultEventBase {
    toolName: "bash";
    details: unknown;
  }

  export interface CustomToolResultEvent extends ToolResultEventBase {
    toolName: string;
    details: unknown;
  }

  export type ToolResultEvent = BashToolResultEvent | CustomToolResultEvent;

  export interface ToolResultEventResult {
    content?: (TextContent | ImageContent)[];
    details?: unknown;
    isError?: boolean;
  }

  export interface ToolExecutionEndEvent {
    type: "tool_execution_end";
    toolCallId: string;
    toolName: string;
    result: unknown;
    isError: boolean;
    parentToolCallId?: string;
  }

  // ── API ──

  export type ExtensionHandler<E, R = undefined> = (
    event: E,
    ctx: ExtensionContext,
  ) => Promise<R | undefined> | R | undefined;

  export interface ToolInfo {
    name: string;
    description: string;
  }

  export interface RegisteredCommandOptions {
    description?: string;
    handler: (args: string, ctx: ExtensionCommandContext) => Promise<void>;
  }

  export interface CustomMessage<T = unknown> {
    customType: string;
    content: string | (TextContent | ImageContent)[];
    display: boolean;
    details?: T;
  }

  export interface ExtensionAPI {
    on(
      event: "before_agent_start",
      handler: ExtensionHandler<BeforeAgentStartEvent, BeforeAgentStartEventResult>,
    ): () => void;
    on(event: "message_end", handler: ExtensionHandler<MessageEndEvent>): () => void;
    on(event: "input", handler: ExtensionHandler<InputEvent, InputEventResult>): () => void;
    on(
      event: "tool_call",
      handler: ExtensionHandler<ToolCallEvent, ToolCallEventResult>,
    ): () => void;
    on(
      event: "tool_result",
      handler: ExtensionHandler<ToolResultEvent, ToolResultEventResult>,
    ): () => void;
    on(event: "tool_execution_end", handler: ExtensionHandler<ToolExecutionEndEvent>): () => void;
    registerCommand(name: string, options: RegisteredCommandOptions): void;
    sendMessage<T = unknown>(
      message: CustomMessage<T>,
      options?: { triggerTurn?: boolean; deliverAs?: "steer" | "followUp" | "nextTurn" },
    ): void;
    sendUserMessage(
      content: string | (TextContent | ImageContent)[],
      options?: { deliverAs?: "steer" | "followUp"; expandPromptTemplates?: boolean },
    ): void;
    appendEntry<T = unknown>(customType: string, data?: T): void;
    getAllTools(): ToolInfo[];
  }
}
