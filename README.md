# dev-stack

`dev` is a plan-backed development workflow plugin for Claude Code, Pi, DeepSeek Harness (DSH), OpenCode, Antigravity (`agy`), and Codex: skills, subagents, phase gates, shared rules, and the `/dev-stack-*` commands. [plan.md](plugins/dev/rules/plan.md) and the files it lists own the workflow; a gate blocks each phase until its entry status holds.

## Install

Requires Node 24 or later on `PATH`; the Pi adapter requires Pi 1.11 or later. Build first: `npm install && npm run build`, which writes `dist/dev/` (Claude Code, Pi, DSH, OpenCode), `dist/dev-agy/` (Antigravity), and `dist/dev-codex/` (Codex). `npm run build:claude`, `npm run build:agy`, or `npm run build:codex` writes one of them.

| Harness | Install | Skills |
| ------- | ------- | ------ |
| Claude Code | `claude plugin marketplace add ~/dev-stack`, then `/plugin install dev@dev-stack` | `/dev:<skill>` |
| Pi | `pi install ~/dev-stack` | `/dev:<skill>` or `/skill:<skill>` |
| DSH | `plugin_manager` action `install_bundle` with the checkout's absolute path (a linked bundle) | `dev-<skill>` |
| OpenCode | add `/absolute/path/dev-stack/dist/dev/opencode` to `plugins` in `opencode.json(c)` | `/dev-<skill>` command, or skill ID `dev-<skill>` |
| Antigravity (`agy`) | `agy plugin install ~/dev-stack/dist/dev-agy` | `<skill>` |
| Codex | `codex plugin marketplace add ~/dev-stack`, then `codex plugin add dev@dev-stack`; in Codex, `/hooks` and `t` trust the plugin's hooks, which run only once trusted. For the agents, `mkdir -p ~/.codex/agents && ln -sf ~/dev-stack/dist/dev-codex/codex/agents/*.toml ~/.codex/agents/`; after a rebuild that adds, renames, or removes an agent, `npm run check:codex-agents` lists each missing, wrong, or stale link with the command that fixes it | `$dev:<skill>` |

`dist/` is not committed: rebuild after each change to `plugins/dev/`. Claude Code, Antigravity, and Codex copy the plugin on install, so reinstall after a rebuild:

- Claude Code: `/plugin`, or `CLAUDE_CODE_PLUGIN_DIRS=~/dev-stack/dist/dev claude` and restart.
- Antigravity: `agy plugin install ~/dev-stack/dist/dev-agy` and restart.
- Codex: `codex plugin add dev@dev-stack` and restart, then trust any hook `/hooks` lists for review.

Pi and OpenCode load the build in place (`/reload`); DSH does too (restart the session).

The plugin injects [CORE.md](plugins/dev/rules/CORE.md), [CODING.md](plugins/dev/rules/CODING.md), and [GIT.md](plugins/dev/rules/GIT.md) and defines `$DEV_LIB` as its install root, so no `CLAUDE.md`, `AGENTS.md`, or `GEMINI.md` pointer is needed.

## Harness support

Each tier groups harnesses by how far they differ from Claude Code; the feature table below gives the details.

| Tier | Harnesses | Defining difference from Claude Code |
| ---- | --------- | ------------------------------------ |
| Full | Claude Code | None: the reference harness |
| Full, with differences | Codex, OpenCode, DSH | A skill load takes its plan from the message; every gate and named-agent reviews remain |
| Gated at the skill read only | Antigravity | No gate on a typed skill, and a restored plan is reported at the end of the turn |
| Subagents only with pi-swarm | Pi | Subagents need pi-swarm 0.4.7 or later, used under [`rules/delegation-pi.md`](plugins/dev/rules/delegation-pi.md); without it, no subagents: every review runs in the main session, under [delegation.md — Subagents](plugins/dev/rules/delegation.md#subagents) |

[test/autopilot-e2e.test.ts](test/autopilot-e2e.test.ts) drives every harness's gate entry point, Claude Code's `bin/hook.js` included, with simulated tool calls and prompts; only Claude Code's plugin module runs on its own engine (`npm run test:engine`).

Compared with Claude Code. ✅ same as Claude Code, ⚠️ supported with a difference, ❌ not supported.

| Feature | Claude Code | Pi | DSH | OpenCode | Antigravity | Codex |
| ------- | ----------- | -- | --- | -------- | ----------- | ----- |
| Rules and `$DEV_LIB` injected | `prompt.context` block, subagents included | ✅ `before_agent_start` | ✅ system-prompt section | ✅ `context` session hook | ✅ `SessionStart` | ✅ `SessionStart` and `SubagentStart` |
| Phase gate on a model's skill load | Skill tool; plan from its argument | ⚠️ read of `SKILL.md`; plan from the message | ⚠️ `skill` tool; plan from the message | ⚠️ `skill` tool; plan from the message | ⚠️ `read_file` of `SKILL.md`; plan from the message | ⚠️ shell read of `SKILL.md`; plan from the message |
| Phase gate on a typed skill | `/dev:<skill>` | ✅ `/dev:<skill>`, `/skill:<skill>` | ⚠️ `/dev-<skill>`; a refusal ends the turn without its reason | ✅ `/dev-<skill>`, `@dev-<skill>` | ❌ no prompt gate; gated only at the `SKILL.md` read | ✅ `$dev:<skill>`, anywhere in the prompt |
| Record guard and serial-test check | Bash, Edit, Write, MultiEdit | ✅ bash, edit, write | ✅ bash, edit, write | ⚠️ shell, edit, write; `patch` checked as the writes it makes, and refused when it deletes or moves a file under `docs/plans`, `docs/runbook`, `docs/architecture` or cannot be checked there | ✅ `run_command`, `edit_file`, `write_file` | ⚠️ Bash; `apply_patch` checked as the writes it makes, and refused when it deletes or moves a file under `docs/plans`, `docs/runbook`, `docs/architecture` or cannot be checked there |
| Plan-check report after a shell call: what it restored or kept | on the call | ✅ | ✅ | ✅ | ⚠️ at the end of the turn | ✅ |
| `/dev-stack-*` commands | ✅; writes only from the terminal or Remote Control | ✅ | ✅ | ✅ | ✅ | ✅ |
| Named agents | `dev:<name>` | ⚠️ with pi-swarm, workers started with `swarm` and given the agent file; without it, skills run each step in the main session ([delegation.md — Subagents](plugins/dev/rules/delegation.md#subagents)) | ⚠️ `subagent` tool given the agent file | ⚠️ `subagent` tool given the agent file | ⚠️ native subagents, started with `swarm` | ⚠️ `spawn_agent` with `agent_type` `dev-<name>`, a role linked from `dist/dev-codex/codex/agents/`, or given the agent file |
| Skill `model` and `effort` frontmatter | `model` for a typed `/dev:<skill>` only; `effort` for the rest of the turn | ❌ ignored | ❌ ignored | ❌ ignored | ❌ stripped (delegated roles use their agent's mapped model and effort) | ❌ stripped (delegated roles use their agent's mapped model and effort) |
| Agent `model` and `effort` frontmatter | the agent's default when a call passes none | ⚠️ not read; with pi-swarm, [`rules/delegation-pi.md`](plugins/dev/rules/delegation-pi.md) reads each role's model from its `$PI_*_MODEL` env var, else `$PI_DEFAULT_MODEL`, else `deepseek/deepseek-flash:high`, and takes the thinking level from a `:<level>` suffix on the model, after converting OpenCode's `#<level>`, else the level the user names, else `high` | ⚠️ not read; [`rules/delegation-dsh.md`](plugins/dev/rules/delegation-dsh.md) reads each role's model from its `$PI_*_MODEL` env var, else `$PI_DEFAULT_MODEL`, else the session's route, uses a route only where `list_subagent_models` lists it, and takes `reasoning_effort` from a `#<level>` or `:<level>` suffix, else the level the user names, else `high` where the model lists it | ⚠️ not read; [`rules/delegation-opencode.md`](plugins/dev/rules/delegation-opencode.md) reads each role's model from its `$PI_*_MODEL` env var, else `$PI_DEFAULT_MODEL`, else `deepseek/deepseek-flash#high`, converting Pi's `:<level>` to `#<level>`, keeping a `#<variant>` already on the model, else `#high` where the model lists it | ⚠️ stripped from agent frontmatter (`agy` accepts only tiers there); mapped to Gemini 4 models (`opus` to `gemini-4-neon`, `sonnet` and `haiku` to `gemini-helium`, `fable` to `gemini-4-carbon`, suffixed with `-<effort>`) in `swarm` delegation | ⚠️ stripped from agent frontmatter; mapped to Codex models (`haiku` to `gpt-6-luna`, `sonnet` to `gpt-6.1-terra`, `opus` to `gpt-6.2-sol`, `fable` to `gpt-6.2-astra`) and passed with `effort` to `spawn_agent`, and set in each role file |

Where the plan comes from the message, enter a gated phase by asking the model to run the skill on the plan, so a refusal carries its reason.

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
| Diagnose a bug and hand its fix to design-feature | [fix-bug](plugins/dev/skills/fix-bug/SKILL.md) |
| Design/review system boundaries | [design-system](plugins/dev/skills/design-system/SKILL.md), [review-system](plugins/dev/skills/review-system/SKILL.md) |
| Design/review an infrastructure runbook | [design-infra](plugins/dev/skills/design-infra/SKILL.md), [review-infra](plugins/dev/skills/review-infra/SKILL.md) |
| Write a manual QA checklist from an issue, a PR, or a plan | [create-qa-checklist](plugins/dev/skills/create-qa-checklist/SKILL.md) |
| Convert a QA checklist to automated tests, run them against a running app, and write a report | [run-qa-checklist](plugins/dev/skills/run-qa-checklist/SKILL.md) |
| Capture a standalone issue | [create-issue](plugins/dev/skills/create-issue/SKILL.md) |
| Extract session lessons | [recap](plugins/dev/skills/recap/SKILL.md) |
| Write or read a session handoff | [handoff](plugins/dev/skills/handoff/SKILL.md) |

## Agents

`dev:<name>` in Claude Code. DSH's delegation rule ([`rules/delegation-dsh.md`](plugins/dev/rules/delegation-dsh.md)) hands these files to the `subagent` tool; OpenCode's ([`rules/delegation-opencode.md`](plugins/dev/rules/delegation-opencode.md)) does; on Pi, Antigravity, and Codex, the delegation rules ([`rules/delegation-pi.md`](plugins/dev/rules/delegation-pi.md), [`rules/delegation-agy.md`](plugins/dev/rules/delegation-agy.md), [`rules/delegation-codex.md`](plugins/dev/rules/delegation-codex.md)) hand them to `swarm` and `spawn_agent`.

| Need | Agent |
|---|---|
| Implement a plan or an assigned chunk | [executor](plugins/dev/agents/executor.md) |
| Diagnose a bug | [inspector](plugins/dev/agents/inspector.md) |
| Design or revise plans and design documents | [planner](plugins/dev/agents/planner.md) |
| Review a plan or design document (review-feature, review-system, review-infra) | [plan-reviewer](plugins/dev/agents/plan-reviewer.md) |
| Review code (review-code, review-change, project-instruction review) | [code-reviewer](plugins/dev/agents/code-reviewer.md) |

## Layout

```
plugins/dev/          the plugin's sources; their build ships alone
  skills/, agents/    skills and subagents
  rules/              CORE.md, CODING.md, GIT.md, scope.md, edit.md, delegation.md, worktree.md, design-principles.md, plan.md and the plan-*.md files it lists, artifact.md, review.md, documents.md, diagrams.md, frontend-design.md, delegation-pi.md, delegation-agy.md, delegation-codex.md, delegation-opencode.md, delegation-dsh.md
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

[AGENTS.md](AGENTS.md) owns the conventions and the `npm run` commands; `npm run check` runs them all.
