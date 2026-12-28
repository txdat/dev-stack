// The CLI's process and everything that descends from it.

import { type ChildProcess, spawn } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import type { SpawnOptions } from "@anthropic-ai/claude-agent-sdk";

/** How much of the CLI's stderr a death report keeps. */
const STDERR_TAIL = 2000;

export const spawnCli = (options: SpawnOptions) => {
  const child = spawn(options.command, options.args, {
    cwd: options.cwd,
    env: options.env,
    stdio: ["pipe", "pipe", "pipe"],
  });
  let stderr = "";
  child.stderr.on("data", (data) => {
    stderr = (stderr + data).slice(-STDERR_TAIL);
  });
  return { child, stderr: () => stderr.trim() };
};

const exited = (child: ChildProcess): boolean =>
  child.exitCode !== null || child.signalCode !== null;

/** Resolves once the child has exited, or after `ms`. */
export const awaitExit = (child: ChildProcess, ms: number): Promise<void> =>
  new Promise((resolve) => {
    if (exited(child)) return resolve();
    const timer = setTimeout(resolve, ms);
    child.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
  });

const send = (pid: number, signal: NodeJS.Signals): void => {
  try {
    process.kill(pid, signal);
  } catch {
    // Already gone.
  }
};

const childrenOf = (pid: number): number[] => {
  try {
    return readdirSync(`/proc/${pid}/task`).flatMap((task) => {
      try {
        const children = readFileSync(`/proc/${pid}/task/${task}/children`, "utf8");
        return children.split(" ").filter(Boolean).map(Number);
      } catch {
        return [];
      }
    });
  } catch {
    return [];
  }
};

/**
 * Kills the child and its descendants. Each shell command has its own session, so no process
 * group reaches them all. A process is stopped before its children are read, and the walk repeats
 * until it finds no new one; otherwise a shell that starts a command between the read and the
 * kill would leave it behind. The child dies last, so the others stay its descendants.
 */
export const killTree = (child: ChildProcess): void => {
  const root = child.pid;
  if (root === undefined || exited(child)) return;
  send(root, "SIGSTOP");
  const tree = new Set([root]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const pid of tree)
      for (const next of childrenOf(pid))
        if (!tree.has(next)) {
          send(next, "SIGSTOP");
          tree.add(next);
          grew = true;
        }
  }
  for (const pid of [...tree].reverse()) send(pid, "SIGKILL");
};
