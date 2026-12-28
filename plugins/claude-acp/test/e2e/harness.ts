// What every end-to-end case shares: a clean environment, temporary directories, the bridge as a
// raw JSON-RPC child or behind pi-swarm, and process inspection through /proc. Processes are only
// ever signalled by process ID.

import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TestContext } from "node:test";
import { rpc, textPrompt, until } from "../rpc.ts";
import { fakeApi, type Reply, type Request } from "./fake-api.ts";

export const PACKAGE = join(import.meta.dirname, "../..");
const BRIDGE = join(PACKAGE, "src/claude-acp.ts");

const piSwarm = process.env["PI_SWARM_DIR"];
if (!piSwarm) throw new Error("set PI_SWARM_DIR to a pi-swarm 0.5.2 checkout");
export const PI_SWARM = piSwarm;

// Read before a case points TMPDIR at its own directory.
const TMP = tmpdir();
let built: string | undefined;
/** The dev plugin, built once per run into a temporary directory. */
export const devPlugin = (): string => {
  if (built) return built;
  const dir = mkdtempSync(join(TMP, "claude-acp-dev-"));
  process.on("exit", () => rmSync(dir, { recursive: true, force: true }));
  const out = join(dir, "dev");
  const env = { ...process.env, NODE_DISABLE_COMPILE_CACHE: "1" };
  const cwd = join(PACKAGE, "../..");
  execFileSync(process.execPath, ["scripts/build.ts", "--out", out], { cwd, env, stdio: "pipe" });
  built = out;
  return out;
};

const childrenOf = (pid: number): number[] => {
  try {
    return readdirSync(`/proc/${pid}/task`)
      .flatMap((task) =>
        readFileSync(`/proc/${pid}/task/${task}/children`, "utf8").split(" ").filter(Boolean),
      )
      .map(Number);
  } catch {
    return [];
  }
};
export const descendants = (pid: number): number[] =>
  childrenOf(pid).flatMap((child) => [child, ...descendants(child)]);
export const alive = (pid: number): boolean => {
  try {
    return !/^State:\s+Z/m.test(readFileSync(`/proc/${pid}/status`, "utf8"));
  } catch {
    return false;
  }
};
const argvOf = (pid: number): string[] => {
  try {
    return readFileSync(`/proc/${pid}/cmdline`, "utf8").split("\0").filter(Boolean);
  } catch {
    return [];
  }
};
/** The processes sleeping for exactly this duration. */
export const sleepers = (seconds: string): number[] =>
  readdirSync("/proc")
    .filter((name) => /^\d+$/.test(name))
    .map(Number)
    .filter((pid) => {
      const [command, argument] = argvOf(pid);
      return command === "sleep" && argument === seconds;
    });
/** A sleep duration above 300 s that no other run uses. */
export const duration = (tag: number) => `${300 + tag}.${process.pid}${Date.now() % 100_000}`;

export const signal = (pid: number, name: NodeJS.Signals = "SIGKILL") => {
  try {
    process.kill(pid, name);
  } catch {
    // Already gone.
  }
};

interface World {
  dir: string;
  cwd: string;
  api: Awaited<ReturnType<typeof fakeApi>>;
  /** Runs before the directory goes, latest first; `t.after` runs its hooks earliest first. */
  defer(cleanup: () => unknown): void;
}

/**
 * A temporary directory, a fake API, and an environment that reaches only it. After the case it
 * runs the deferred cleanups, restores the environment, and removes the directory.
 */
export const world = async (
  t: TestContext,
  script?: (request: Request) => Reply | undefined,
  { env = {}, side = 0, subscription = false } = {},
): Promise<World> => {
  const dir = mkdtempSync(join(tmpdir(), "claude-acp-e2e-"));
  const cwd = join(dir, "work");
  const config = join(dir, "config");
  mkdirSync(cwd);
  mkdirSync(config);
  const api = await fakeApi(script, side);
  const saved = { ...process.env };
  for (const name of Object.keys(process.env))
    if (/^(CLAUDE|ANTHROPIC|AI_AGENT)/.test(name)) delete process.env[name];
  Object.assign(process.env, {
    ANTHROPIC_BASE_URL: api.url,
    ...(subscription ? { CLAUDE_CODE_OAUTH_TOKEN: "dummy" } : { ANTHROPIC_API_KEY: "dummy" }),
    CLAUDE_CONFIG_DIR: config,
    CLAUDE_CODE_MAX_RETRIES: "0",
    // The Git calls of a gate must not read the user's configuration.
    GIT_CONFIG_GLOBAL: "/dev/null",
    // Nor may a gate resolve the real worktree root, `~/wt`.
    AI_WORKTREES_ROOT: join(dir, "wt"),
    // The CLI writes under it, so it goes with the case's directory.
    TMPDIR: dir,
    ...env,
  });
  const cleanups: (() => unknown)[] = [];
  t.after(async () => {
    for (const cleanup of cleanups.reverse()) await cleanup();
    // Assigning a new object to process.env would leave the real environment as it is.
    for (const name of Object.keys(process.env)) if (!(name in saved)) delete process.env[name];
    Object.assign(process.env, saved);
    api.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  });
  return { dir, cwd, api, defer: (cleanup) => void cleanups.push(cleanup) };
};

/** The bridge as a child process, with a raw JSON-RPC client on it. */
export const rawBridge = (w: World, args: readonly string[] = []) => {
  const child = spawn(process.execPath, [BRIDGE, ...args], {
    cwd: w.cwd,
    stdio: ["pipe", "pipe", "pipe"],
  });
  let stderr = "";
  child.stderr.on("data", (data) => {
    stderr += data;
  });
  const client = rpc(child.stdin, child.stdout);
  const exited = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve) => {
    child.on("close", (code, name) => {
      client.close(`the bridge exited (${name ?? code}): ${stderr}`);
      resolve({ code, signal: name });
    });
  });
  const pid = child.pid as number;
  w.defer(async () => {
    const left = descendants(pid);
    signal(pid);
    for (const p of left) signal(p);
    await exited;
  });
  const request = async (method: string, params: object) => {
    const answer = await client.request(method, params);
    if (answer.error) throw new Error(`${method}: ${answer.error.code} ${answer.error.message}`);
    return answer.result ?? {};
  };
  const open = async () => {
    await request("initialize", { protocolVersion: 1, clientCapabilities: {} });
    const { sessionId } = await request("session/new", { cwd: w.cwd, mcpServers: [] });
    return sessionId as string;
  };
  const prompt = (value: string) => client.request("session/prompt", textPrompt(value));
  /** The text of the message chunks after the first `from` updates. */
  const replyText = (from = 0) =>
    client
      .updates()
      .slice(from)
      .filter((u) => u["sessionUpdate"] === "agent_message_chunk")
      .map((u) => (u["content"] as { text: string }).text)
      .join("");
  /** The bridge's CLI child, once it runs. */
  const cli = () => until("the CLI", () => childrenOf(pid)[0]);
  return {
    child,
    client,
    exited,
    request,
    open,
    prompt,
    replyText,
    cli,
    pid,
    stderr: () => stderr,
  };
};

/** The profile that runs the bridge's sources, with these arguments. */
export const profile = (...args: string[]) => ({
  claude: {
    command: [process.execPath, BRIDGE, ...args],
    thinkingConfigId: "effort",
    steer: "inject",
  },
});

/** pi-swarm on the bridge, as `claude#<model>` workers. */
export const swarm = async (
  w: World,
  acpAgents: { claude: { command: readonly string[] } } = profile(),
) => {
  const { SwarmSession } = await import(join(PI_SWARM, "src/extension/session.ts"));
  const agentDir = join(w.dir, "agent");
  mkdirSync(agentDir);
  const usage: { usage: object }[] = [];
  const session = await SwarmSession.open({
    agentDir,
    cwd: w.cwd,
    sessionId: "s1",
    availableModels: () => [],
    allModels: () => [],
    scopedModels: () => [],
    coordinatorModel: "faux/faux-1",
    setCoordinatorModel: async () => true,
    shutdownTimeoutMs: 2000,
    recordUsage: (record: { usage: object }) => usage.push(record),
    notify: () => {},
    wakeCoordinator: () => {},
    acpAgents,
  });
  const script = acpAgents.claude.command[1];
  /** The bridges this process started. */
  const bridges = () => childrenOf(process.pid).filter((pid) => argvOf(pid)[1] === script);
  w.defer(async () => {
    const left = bridges().flatMap((pid) => [pid, ...descendants(pid)]);
    await session.close({ discard: true }).catch(() => {});
    for (const pid of left) if (alive(pid)) signal(pid);
  });
  const actions = session.actions;
  const add = (name: string, model: string, brief = `brief for ${name}`) =>
    actions.add("coordinator", { name, brief, model, workspace: "inherit" }) as Promise<unknown>;
  const state = (name: string, wanted: string) =>
    until(`${name} to be ${wanted}`, () => session.roster.get(name)?.state === wanted);
  const posts = (): { member: string; text: string }[] => session.board.recentPosts(1000);
  return {
    actions,
    add,
    state,
    posts,
    bridges,
    usage,
    post: (value: string) => actions.post("coordinator", value) as Promise<unknown>,
  };
};
