// The one Claude Code session of this process: its query, prompt, cancel, and end.

import type { ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import type {
  Options,
  Query,
  query,
  SDKAssistantMessageError,
  SDKMessage,
  SDKRateLimitInfo,
  SDKResultMessage,
  SDKUserMessage,
} from "@anthropic-ai/claude-agent-sdk";
import { messageOf, RpcError } from "./errors.ts";
import { levelsOf, type Selection, setLevel, switchModel } from "./models.ts";
import { awaitExit, killTree, spawnCli } from "./process.ts";
import {
  failureMessage,
  noTokens,
  type Totals,
  totalsOf,
  updatesOf,
  usageSince,
} from "./translate.ts";

/** An interrupt sent before its turn starts is ignored, so a cancel repeats it. */
const INTERRUPT_MS = 25;
/** How long the CLI's last stderr may take to arrive after it exits. */
const STDERR_DRAIN_MS = 100;
/** A `result` lists the oldest 64 prompts of its turn, so a later one would never be answered. */
const LISTED_MAX = 64;

interface SessionHooks {
  update(update: object): void;
  /** The CLI is gone, so no open request may be answered. */
  dying(): void;
  died(cause: string): void;
}

interface OpenPrompt {
  uuid: string;
  cancelling: NodeJS.Timeout | undefined;
  resolve(answer: object): void;
  reject(error: Error): void;
}

export type Start = { sessionId: string } | { resume: string };

/** Variables that would change the model or level that a request names. */
const DROPPED = [
  "CLAUDE_CODE_EFFORT_LEVEL",
  "ANTHROPIC_DEFAULT_OPUS_MODEL",
  "ANTHROPIC_DEFAULT_SONNET_MODEL",
  "ANTHROPIC_DEFAULT_HAIKU_MODEL",
  "ANTHROPIC_DEFAULT_FABLE_MODEL",
];

const environment = (): NodeJS.ProcessEnv => {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    // A finished background task would start a turn that no prompt asked for.
    CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: "1",
    // The setting autoMemoryEnabled would lose to an inherited value of this variable.
    CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1",
  };
  for (const name of DROPPED) delete env[name];
  return env;
};

export class Session {
  readonly #hooks: SessionHooks;
  readonly #q: Query;
  readonly #inbox: SDKUserMessage[] = [];
  #wake = (): void => {};
  #child: ChildProcess | undefined;
  #stderr = (): string => "";
  #opened = false;
  #closed = false;
  #dead = false;
  /** The newest prompt, the only one not yet answered. */
  #open: OpenPrompt | undefined;
  /**
   * The sent prompts that no `result` has listed. A count since the last `result` would miss
   * those that it left out.
   */
  readonly #unlisted = new Set<string>();
  #selection: Selection = { model: "default", levels: [], level: undefined };
  #baseline: Totals = noTokens;
  #turnError: SDKAssistantMessageError | undefined;
  /**
   * The latest rejected rate limit, kept until a turn succeeds: a repeated failure can emit no
   * event, and the CLI's own requests emit `allowed` ones beside a turn.
   */
  #rejection: SDKRateLimitInfo | undefined;

  constructor(
    run: typeof query,
    cwd: string,
    pluginDirs: readonly string[],
    start: Start,
    hooks: SessionHooks,
  ) {
    this.#hooks = hooks;
    const options: Options = {
      cwd,
      ...start,
      settingSources: [],
      // A resumed session gets its plugins from these options only, never from its transcript.
      ...(pluginDirs.length > 0
        ? { plugins: pluginDirs.map((path) => ({ type: "local" as const, path })) }
        : {}),
      strictMcpConfig: true,
      permissionMode: "bypassPermissions",
      allowDangerouslySkipPermissions: true,
      systemPrompt: { type: "preset", preset: "claude_code" },
      // Another session's message would start a turn; the tools below could too, and a reply to
      // a message this session sent does so even when it refuses inbound ones.
      // The bundled skills' listing would cost every worker about 7,000 characters.
      settings: { crossSessionInbound: "refuse", disableBundledSkills: true },
      settingsDelivery: "initialize",
      disallowedTools: [
        "CronCreate",
        "ListAgents",
        "Monitor",
        // It starts no turn; it only serves the bundled code review, which is off.
        "ReportFindings",
        "ScheduleWakeup",
        "SendMessage",
        "Workflow",
      ],
      env: environment(),
      spawnClaudeCodeProcess: (spawnOptions) => {
        const cli = spawnCli(spawnOptions);
        this.#child = cli.child;
        this.#stderr = cli.stderr;
        // Registered before the SDK's listeners, so no rejection of theirs is answered first.
        cli.child.once("exit", () => void this.#onExit());
        return cli.child;
      },
    };
    this.#q = run({ prompt: this.#prompts(), options });
    void this.#consume();
  }

  async open(resume: boolean): Promise<void> {
    const { models } = await this.#q.initializationResult();
    this.#selection.levels = levelsOf(models, this.#selection.model);
    if (resume) {
      // The CLI saves its usage totals and a resumed session's modelUsage starts from them, so the
      // baseline must too, or the first answer would count earlier tokens again.
      const usage = await this.#q.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({
        skipBehaviors: true,
      });
      this.#baseline = totalsOf(usage.session.model_usage);
    }
    this.#opened = true;
  }

  async setModel(id: string): Promise<void> {
    await this.#control(() => switchModel(this.#q, this.#selection, id));
  }

  async setLevel(value: string): Promise<void> {
    await this.#control(() => setLevel(this.#q, this.#selection, value));
  }

  prompt(text: readonly string[]): Promise<object> {
    const earlier = this.#open;
    // A cancelled prompt must be answered `cancelled`, so it cannot be handed over.
    if (earlier?.cancelling) throw new RpcError(-32600, "The running prompt is being cancelled");
    if (this.#unlisted.size >= LISTED_MAX)
      throw new RpcError(-32600, "Too many prompts are waiting in this turn");
    const uuid = randomUUID();
    this.#unlisted.add(uuid);
    return new Promise((resolve, reject) => {
      this.#open = { uuid, cancelling: undefined, resolve, reject };
      // The message joins the running turn, whose `result` reports the usage of both, so this
      // answer has none and the last one carries the whole increase.
      earlier?.resolve({ stopReason: "end_turn" });
      this.#inbox.push({
        type: "user",
        uuid,
        parent_tool_use_id: null,
        // Sends the text as it is, without the CLI reading `@` or `/` in it.
        client_composed: true,
        message: { role: "user", content: text.map((t) => ({ type: "text", text: t })) },
      });
      this.#wake();
    });
  }

  cancel(): void {
    const open = this.#open;
    if (!open || open.cancelling) return;
    const interrupt = () => void this.#q.interrupt().catch(() => {});
    open.cancelling = setInterval(interrupt, INTERRUPT_MS);
    interrupt();
  }

  close(): void {
    this.#closed = true;
    clearInterval(this.#open?.cancelling);
    if (this.#child) killTree(this.#child);
  }

  async *#prompts(): AsyncGenerator<SDKUserMessage> {
    for (;;) {
      let next = this.#inbox.shift();
      while (next) {
        yield next;
        next = this.#inbox.shift();
      }
      await new Promise<void>((resolve) => {
        this.#wake = resolve;
      });
    }
  }

  /** A control request that fails because the CLI died is left to the death report. */
  async #control(request: () => Promise<void>): Promise<void> {
    try {
      await request();
    } catch (error) {
      if (this.#child) await awaitExit(this.#child, STDERR_DRAIN_MS);
      throw error;
    }
  }

  async #consume(): Promise<void> {
    let cause = "its output ended";
    try {
      for await (const message of this.#q) this.#onMessage(message);
    } catch (error) {
      cause = messageOf(error);
    }
    // A CLI that exits reports itself; this covers a stream that fails while the CLI runs on.
    if (this.#child) await awaitExit(this.#child, 1000);
    if (!this.#opened || this.#closed || this.#dead) return;
    this.#dead = true;
    this.#hooks.dying();
    if (this.#child) killTree(this.#child);
    this.#hooks.died(`claude-acp: the claude CLI output failed: ${cause}`);
  }

  async #onExit(): Promise<void> {
    const child = this.#child;
    // A CLI that dies while its session opens fails that request instead.
    if (!child || !this.#opened || this.#closed || this.#dead) return;
    this.#dead = true;
    this.#hooks.dying();
    clearInterval(this.#open?.cancelling);
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, STDERR_DRAIN_MS);
      child.stderr?.once("end", () => {
        clearTimeout(timer);
        resolve();
      });
    });
    // The SDK's own error text misleads: it can name an earlier turn's failure, or word the death
    // so that pi-swarm retries it.
    const how = child.signalCode
      ? `was killed by ${child.signalCode}`
      : `exited with code ${child.exitCode}`;
    const stderr = this.#stderr();
    this.#hooks.died(`claude-acp: the claude CLI ${how}${stderr ? `: ${stderr}` : ""}`);
  }

  #onMessage(message: SDKMessage): void {
    if (message.type === "rate_limit_event") {
      if (message.rate_limit_info.status === "rejected") this.#rejection = message.rate_limit_info;
    } else if (message.type === "result") {
      this.#onResult(message);
    } else if (message.type === "assistant" || message.type === "user") {
      // Output is forwarded during a cancel too: the CLI can start the added prompts' turn
      // before an interrupt reaches it, and a tool call in that turn has really run.
      if (message.type === "assistant" && message.parent_tool_use_id === null && message.error)
        this.#turnError = message.error;
      for (const update of updatesOf(message)) this.#hooks.update(update);
    }
  }

  #onResult(result: SDKResultMessage): void {
    const error = this.#turnError;
    this.#turnError = undefined;
    const listed = result.user_message_uuids ?? [];
    for (const uuid of listed) this.#unlisted.delete(uuid);
    if (!result.is_error) this.#rejection = undefined;
    const open = this.#open;
    // Only a `result` that lists the open prompt settles it. A failure of answered prompts alone
    // is not its own: the CLI still runs it as another turn. A cancel goes on until then too.
    if (!open || !listed.includes(open.uuid) || this.#dead) return;
    this.#open = undefined;
    this.#unlisted.clear();
    const answer = (stopReason: string) => {
      const totals = totalsOf(result.modelUsage);
      const usage = usageSince(totals, this.#baseline);
      this.#baseline = totals;
      open.resolve({ stopReason, usage });
    };
    if (open.cancelling) {
      // The interrupts stop before the answer is written, so none reaches the next prompt.
      clearInterval(open.cancelling);
      answer("cancelled");
    } else if (result.is_error) {
      // Its tokens stay unreported until the next answer that carries usage.
      open.reject(new RpcError(-32603, failureMessage(result, error, this.#rejection)));
    } else {
      answer("end_turn");
    }
  }
}
