<p align="center">
  <img src="icon.svg" width="180" height="180" alt="dev-stack icon: a stack of three layers with a terminal prompt on the top layer">
</p>

<h1 align="center">dev-stack</h1>

`dev` is a plugin that gives coding agents a plan-backed development workflow, from a request to PRs. It runs on Claude Code, Pi, DeepSeek Harness (DSH), OpenCode, Antigravity (`agy`), and Codex.

It ships skills, subagents, shared rules, `/dev-stack-*` commands, and gates that block each phase until its entry status holds. [plan.md](plugins/dev/rules/plan.md) and the files it lists own the workflow.

## Install

Requires Node 24 or later on `PATH`; the Pi adapter requires Pi 1.11 or later.

1. Clone this repository. The commands below assume `~/dev-stack`.
2. Build the plugin: `npm install --ignore-scripts && npm run build`. The flag skips this package's `install` script, which installs the plugin and needs the build first.
3. Install it in your harness:

| Harness | Install | Run a skill |
| ------- | ------- | ----------- |
| Claude Code | `claude plugin marketplace add ~/dev-stack`, then `/plugin install dev@dev-stack` | `/dev:<skill>` |
| Pi | `pi install ~/dev-stack` | `/dev:<skill>` or `/skill:<skill>` |
| DSH | `plugin_manager` action `install_bundle` with the checkout's absolute path (a linked bundle) | `/dev-<skill>`, or skill ID `dev-<skill>` |
| OpenCode | add `/absolute/path/dev-stack/dist/dev/opencode` to `plugins` in `opencode.json(c)` | `/dev-<skill>` command, or skill ID `dev-<skill>` |
| Antigravity (`agy`) | `agy plugin install ~/dev-stack/dist/dev-agy` | `<skill>` |
| Codex | `codex plugin marketplace add ~/dev-stack`, then `codex plugin add dev@dev-stack`, then the two steps below | `$dev:<skill>` |

Codex needs two more steps:

1. In Codex, open `/hooks` and press `t` to trust the plugin's hooks, which run only once trusted.
2. Link the agents: `mkdir -p ~/.codex/agents && ln -sf ~/dev-stack/dist/dev-codex/codex/agents/*.toml ~/.codex/agents/`.

The plugin injects [CORE.md](plugins/dev/rules/CORE.md), [CODING.md](plugins/dev/rules/CODING.md), and [GIT.md](plugins/dev/rules/GIT.md) and defines `$DEV_LIB` as its install root, so no `CLAUDE.md`, `AGENTS.md`, or `GEMINI.md` pointer is needed.

### Rebuild and update

`dist/` is not committed: rebuild after each change to `plugins/dev/`. `npm run build` writes all three outputs; each has its own command.

| Output | Harnesses | Command |
| ------ | --------- | ------- |
| `dist/dev/` | Claude Code, Pi, DSH, OpenCode | `npm run build:claude` |
| `dist/dev-agy/` | Antigravity | `npm run build:agy` |
| `dist/dev-codex/` | Codex | `npm run build:codex` |

Claude Code, Antigravity, and Codex copy the plugin on install; the others load the build in place. After a rebuild:

- **Claude Code:** reinstall with `/plugin` and restart, or start a session with `CLAUDE_CODE_PLUGIN_DIRS=~/dev-stack/dist/dev claude`.
- **Antigravity:** reinstall with `agy plugin install ~/dev-stack/dist/dev-agy` and restart.
- **Codex:** reinstall with `codex plugin add dev@dev-stack` and restart, then trust any hook `/hooks` lists for review. When the rebuild adds, renames, or removes an agent, run `npm run check:codex-agents`; it lists each missing, wrong, or stale link with the command that fixes it.
- **Pi and OpenCode:** run `/reload`.
- **DSH:** restart the session.

## Harness differences

Claude Code is the reference harness. These differences affect how you use the others:

- **Every other harness:** when the model loads a gated phase's skill, the gate reads the plan from the model's message when it names one, else from your latest message.
- **DSH:** a refused skill you type ends the turn without its reason. Ask the model to run the skill on the plan instead.
- **Antigravity:** no gate checks a skill you type; the gate runs only when the model reads the skill's `SKILL.md`.
- **Pi:** subagents need pi-swarm 0.4.7 or later. Without it, every step, reviews included, runs in the main session.

## Skills

[skills/README.md](plugins/dev/skills/README.md) diagrams the flow from a request to PRs.

| Need | Skill |
|---|---|
| Gather facts about existing code | [explore](plugins/dev/skills/explore/SKILL.md) |
| Explain how existing code works, as an HTML page and a brief | [explain](plugins/dev/skills/explain/SKILL.md) |
| Settle requirements and tradeoffs by interview before design, a bug fix, or a direct edit | [grill-me](plugins/dev/skills/grill-me/SKILL.md) |
| Split work into units, route each to a direct edit or a stack of plans, and design it | [design-feature](plugins/dev/skills/design-feature/SKILL.md) |
| Review a plan before approval | [review-feature](plugins/dev/skills/review-feature/SKILL.md) |
| Implement an approved or auto-approved plan | [execute-feature](plugins/dev/skills/execute-feature/SKILL.md) |
| Review implemented work | [review-code](plugins/dev/skills/review-code/SKILL.md) |
| Review a direct edit before its PR, or an open PR | [review-change](plugins/dev/skills/review-change/SKILL.md) |
| Publish reviewed PRs | [create-pr](plugins/dev/skills/create-pr/SKILL.md) |
| Split a PR into atomic PRs, on request only | [split-pr-atomic](plugins/dev/skills/split-pr-atomic/SKILL.md) |
| Rebuild an open PR chain so one merge does not force rebases, on request only | [rebase-pr-stack](plugins/dev/skills/rebase-pr-stack/SKILL.md) |
| Deliver routed units, a stack of plans or an `edit.md`, to PRs | [run-stack](plugins/dev/skills/run-stack/SKILL.md) |
| Run the whole flow from an issue, a requirement, or this session's grill-me brief, auto-approving | [autopilot](plugins/dev/skills/autopilot/SKILL.md) |
| Run autopilot's triage, design, plan review, and auto-approval only, and print the units for run-stack to deliver | [autopilot-design](plugins/dev/skills/autopilot-design/SKILL.md) |
| Diagnose a bug and hand its fix to design-feature | [fix-bug](plugins/dev/skills/fix-bug/SKILL.md) |
| Design/review system boundaries | [design-system](plugins/dev/skills/design-system/SKILL.md), [review-system](plugins/dev/skills/review-system/SKILL.md) |
| Design/review an infrastructure runbook | [design-infra](plugins/dev/skills/design-infra/SKILL.md), [review-infra](plugins/dev/skills/review-infra/SKILL.md) |
| Write a manual QA checklist from an issue, a PR, or a plan | [create-qa-checklist](plugins/dev/skills/create-qa-checklist/SKILL.md) |
| Convert a QA checklist to automated tests, run them against a running app, and write a report | [run-qa-checklist](plugins/dev/skills/run-qa-checklist/SKILL.md) |
| Capture a standalone issue | [create-issue](plugins/dev/skills/create-issue/SKILL.md) |
| Extract session lessons | [recap](plugins/dev/skills/recap/SKILL.md) |
| Write or read a session handoff | [handoff](plugins/dev/skills/handoff/SKILL.md) |

## Agents

Claude Code runs an agent as `dev:<name>`. The other harnesses start one under their own `delegation-<harness>.md` in [rules/](plugins/dev/rules/), which also sets its model and effort.

| Need | Agent |
|---|---|
| Implement a plan or an assigned chunk | [executor](plugins/dev/agents/executor.md) |
| Diagnose a bug | [inspector](plugins/dev/agents/inspector.md) |
| Design or revise plans and design documents | [planner](plugins/dev/agents/planner.md) |
| Review a plan or design document (review-feature, review-system, review-infra) | [plan-reviewer](plugins/dev/agents/plan-reviewer.md) |
| Review code (review-code, review-change, project-instruction review, combined review) | [code-reviewer](plugins/dev/agents/code-reviewer.md) |

## Layout

```
plugins/dev/          the plugin's sources; their build ships alone
  skills/, agents/    skills and subagents
  rules/              CORE.md, CODING.md, and GIT.md, injected everywhere; delegation-<harness>.md, injected on its
                      harness; the others, loaded on demand
  core/               workflow logic: plans, stacks, gates
  bin/                CLIs over core; hook.ts, agy-hook.ts, and codex-hook.ts are the gates
  hooks/              Claude Code plugin module (no Node)
  pi/, dsh/, opencode/, agy/, codex/   the other harness adapters
scripts/
  build.ts            builds dist/dev
  build-agy.ts        builds dist/dev-agy
  build-codex.ts      builds dist/dev-codex
  build-lib.ts        the build steps they share
test/                 node --test suites
```

[AGENTS.md](AGENTS.md) owns the conventions and the `npm run` commands.
