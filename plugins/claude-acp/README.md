# claude-acp

An Agent Client Protocol (ACP) server over the Claude Agent SDK. pi-swarm starts one process for each worker, so a `claude#<model>[:<thinking>]` worker runs on the Claude Code CLI that ships with the SDK, not on the machine's own `claude`.

The worker has no swarm tools. Its reply reaches the board through pi-swarm's automatic post.

## Requirements

- Linux.
- Node 24.
- pi-swarm 0.5.2 or later. An older version ignores the whole `claude` entry below.

## Authentication

Use one of these:

- A Claude Code login under the config directory the worker uses, which is `CLAUDE_CONFIG_DIR`, else `~/.claude`.
- `ANTHROPIC_API_KEY` in the environment pi-swarm runs in.

A key set only in a Claude Code settings file does not apply.

With an API key, the prompt cache lasts 5 minutes; with a Claude subscription, 1 hour. When workers on a key wait longer than 5 minutes between turns, set `ENABLE_PROMPT_CACHING_1H=1` in the environment pi-swarm runs in. Writes to the 1-hour cache cost more.

## Install and build

The bridge, from the repository root. The install takes several hundred MB, mostly the bundled CLI.

```sh
cd plugins/claude-acp
npm ci --ignore-scripts
npm run build
```

The `dev` plugin, from the repository root. Keep `--ignore-scripts`: it skips the root's `install` script, which installs the plugin into your agent CLIs and needs the build first.

```sh
npm ci --ignore-scripts
npm run build:claude
```

## Configure pi-swarm

Add the `claude` agent to `<agentDir>/pi-swarm.json`, which is `~/.pi/agent/pi-swarm.json` by default. Replace `/path/to/dev-stack` with the absolute path of this repository.

```json
{
  "acpAgents": {
    "claude": {
      "command": [
        "node",
        "/path/to/dev-stack/plugins/claude-acp/dist/claude-acp.js",
        "--plugin-dir",
        "/path/to/dev-stack/dist/dev"
      ],
      "thinkingConfigId": "effort",
      "steer": "inject"
    }
  }
}
```

`--plugin-dir <absolute path>` loads a Claude Code plugin into the worker, and may be repeated. The bridge exits at startup when a path is relative or is not a directory.

Pass the built `dist/dev`, never the source `plugins/dev`: the source gives the dev skills without their gates.

To run a role on the worker, set its variable to a `claude#` reference, such as `PI_PLANNER_MODEL='claude#opus:high'`.

## Tests

In `plugins/claude-acp`, after the install above, the unit tests run with:

```sh
npm test
```

The end-to-end tests also need:

- `npm ci --ignore-scripts` in the repository root, since they build the `dev` plugin.
- `PI_SWARM_DIR`, the absolute path of a pi-swarm 0.5.2 checkout, after `npm run devtools` in it.

```sh
PI_SWARM_DIR=/path/to/pi-swarm npm run test:e2e
```

Both layers use a fake model and spend no tokens.

## Limits

Settings and tools:

- The machine's managed settings still apply.
- User and project settings do not load, `CLAUDE.md` files included, and auto memory is neither read nor written.
- The worker lacks `CronCreate`, `ListAgents`, `Monitor`, `ReportFindings`, `ScheduleWakeup`, `SendMessage`, and `Workflow`. It cannot message other Claude sessions or continue a finished subagent, and it refuses messages from other sessions.
- Claude Code's bundled skills, such as `/code-review` and `/simplify`, are off. Skills of a `--plugin-dir` plugin load.
- `CLAUDE_CODE_EFFORT_LEVEL`, `ANTHROPIC_DEFAULT_OPUS_MODEL`, `ANTHROPIC_DEFAULT_SONNET_MODEL`, `ANTHROPIC_DEFAULT_HAIKU_MODEL`, and `ANTHROPIC_DEFAULT_FABLE_MODEL` have no effect on a worker. Name the full model ID in the reference instead.

Turns:

- A level kept across a model switch does not survive a stop. The revived worker gets `workerThinkingLevel`, or the model's default without it. A level written in the model reference does survive.
- A message that arrives during a long text reply without a tool call is answered only after that reply.

Processes:

- After a SIGKILL of the bridge, the CLI finishes its turn.
- After a crash of the CLI, a command it started can go on.
- A command whose shell has exited, such as one started with `nohup … &`, survives `swarm kill`.

Token counts:

- pi-swarm does not record the tokens of a failed turn when the worker stops before its next answer.
- It does not record the tokens of a turn that was running when the bridge got SIGKILL.
