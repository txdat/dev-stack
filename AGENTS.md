# AGENTS.md

Guidance for AI agents working in this repository.

## What this repository is

The `dev` plugin for Claude Code, Pi, DeepSeek Harness (DSH), OpenCode, Antigravity, and Codex: rules, skills, agents, gates, and helper CLIs for plan-backed development. [README.md](README.md) gives the layout and install. [CORE.md](plugins/dev/rules/CORE.md) is the global rules file the plugin injects, so it is already in your context. Don't restate it here or in other files.

Edits to this repository are direct edits, not plan-backed work. See [scope.md](plugins/dev/rules/scope.md).

## Goal

Every unit of prose in the prose set ([Changing rules](#changing-rules) step 2) must be:

- **Obvious:** the reader can tell when the rule applies, who acts, and what to do, without inferring an unstated condition.
- **Thin:** it carries only what an agent needs to act and would not do by default; cut background and repeated context.
- **Easy to follow:** it reads in one pass, structured under [Length](#length).
- **Loaded on demand:** a rule file the plugin injects on every harness is named in uppercase, such as `CORE.md`, and holds only what every session needs; `delegation-<harness>.md` is injected on its harness only. Every other rule lives in a file that a trigger in [CORE.md — Load on demand](plugins/dev/rules/CORE.md#load-on-demand), or a link from the step that needs it, loads.
- **Never restated:** it links to the policy's owner under [Writing rules](#writing-rules) instead of repeating, summarizing, or paraphrasing it.
- **Cache-stable:** a unit in a file the plugin injects holds no value that changes between the turns or sessions of one install, such as a date, a branch, or the working directory. The text an adapter injects then stays byte-identical, so the harness's prompt cache reuses it instead of billing it again.

A reviewer under [Changing rules](#changing-rules) step 3 marks each unit that fails one of these as blocking.

## Writing rules

- **Each policy has one owner.** Each file owns the policy it states, and holds only the policies its name covers. Other files link to it as `[file — Section](path#anchor)` instead of paraphrasing it. A copied rule drifts from its source. Before adding a rule, find the file that already owns that topic and edit it there.
- **Links resolve from the source file's directory.** Files under `plugins/dev/` ship as their build, `dist/dev/`, which loads without the rest of the checkout, so their links must resolve inside `dist/dev/`. There, CLIs and modules are `.js`: rules, skills, agents, manifests, and user-facing messages name `bin/<name>.js`, never the `.ts` source.
- **Headings and paths are load-bearing.** Before renaming a heading, a file, or a `bin/` CLI, grep for links in `plugins/dev/` and for anchors and paths in `core/` block messages, such as `CORE.md#work` or `rules/plan.md#sequence`.
- **Rules must be harness-neutral.** Claude Code, Pi, DSH, OpenCode, Antigravity, and Codex read these files. Phrase tool-specific steps the way existing files do: "where installed", "Without a Skill tool, read … with the file-read tool, or with `cat` where the harness has no file-read tool", "where the harness has one".
- **Style:** terse, declarative, and imperative, without filler or rigid templates. Word choice follows [Wording](#wording); length and structure follow [Length](#length).
- **Skill files** start with frontmatter (`name`, `description`, and optional `model` and `effort`), then `# /<name> — <summary>`, and stay short. Agent files carry `name`, `description`, `tools`, and optional `model` and `effort`.

## Wording

Pick words for what they commit the reader to. The existing rules use this vocabulary consistently; keep to it.

| Intent | Write | Example |
|---|---|---|
| Required action | A bare imperative | "Run the TC tests and affected tests yourself at the final tip." |
| Fact the reader relies on, or a mechanism | Present tense | "A gate blocks each phase until its entry status holds." |
| Required property of a result or artifact | `must` | "Assertions must tell the required result from a plausible wrong one." |
| Prohibition | `never`, followed by the alternative or the consequence | "Never invent authors…; missing identity or auth blocks the operation." |
| Who may act, or how far a rule reaches | `only`, with the actor named | "`approved` — the user only, from `ready`" |
| Permission that is otherwise withheld | `may` | "The reviewer may read, run tests, and inspect Git." |
| Consequence | A defined verb: `blocks`, `stops`, `never blocks`, `report` | "A failure stops that step and everything depending on it under …" |
| Example | `such as` | "Execution decides only details that are not design choices, such as names and internal structure." |

- Avoid soft or hedged words: `should`, `consider`, `try to`, `ideally`, `as needed`, `appropriate`, `if relevant`. Each leaves the reader to guess whether the rule applies. State the condition instead: "when X, do Y". The rule prose uses none of these, and `always` appears only once.
- Don't use emphasis to add force. The rules contain no `MUST`, `IMPORTANT`, or emphatic bold; bold marks list labels only. A rule that needs emphasis needs a clearer condition or consequence.
- Name the actor whenever more than one could act: "the user", "the main agent", "the reviewer", "autopilot". The passive voice hides who owns a step.
- Use one term per concept. Reuse the defined terms exactly: status names, `AC`/`TC`/`ST`/`PC`/`DD`, Base, Branch, PR target, worktree, scratch. Never use a synonym for variety; a reader takes a new word to mean a new thing.
- Be concrete. Give limits as numbers ("after two re-reviews", "three failed fix-and-verify attempts"). Write fields, statuses, paths, and commands in backticks, exactly as a script or gate reads them.
- Scope each rule by its trigger, not by an adjective. Write "before changing security, concurrency, … behavior", not "for important changes".

## Length

This section covers each unit that a change adds, or whose rule it changes, in the prose set that [Changing rules](#changing-rules) step 2 lists.

A unit is a paragraph or a list item; tables, code blocks, and frontmatter are not units. In injected rule text, each paragraph of a string is a unit. Backticked text and link text count as words.

- A unit must stay within 80 words, and each of its sentences within 40; agents miss conditions buried in longer text.
- When a unit exceeds 80 words, split it into a numbered list for ordered steps or a bulleted list for cases, one step or case per item. When a sentence exceeds 40 words, split it into shorter sentences.
- A sentence must carry at most two conditions. A condition is a clause that limits when the rule applies, such as one starting with `when`, `where`, `while`, `before`, `once`, `until`, `unless`, or `except`; alternatives joined by `or` form one condition. Put each further condition in its own list item under that sentence.
- A unit must state one rule or one mechanism. Within a sentence, state the trigger, then the action, then the consequence.
- When an agent needs a rule's reason to decide a case the rule does not name, the rule may carry that reason in one clause.
- A rule must carry at most one `such as` list.

`test/prose.test.ts` fails on a unit that holds a banned word from [Wording](#wording), or that exceeds a Length limit and is not listed in `test/prose-baseline.json` at that length or longer. The baseline keys a unit by its file and first eight words; rewording them or moving the file makes the unit new. After a change shrinks or splits a listed unit, rewrite the baseline with `PROSE_BASELINE=update node --test --test-isolation=none test/prose.test.ts`, which refuses while any unit is new or grew.

## Changing rules

Write rules in English only, whatever language the request uses.

Before editing any file in the prose set (step 2), except a typo or link fix that does not change meaning, the main agent writes a short design in the task's temporary directory:

- the policy owner, and what the rule requires before and after the change;
- what the change gains and costs, compared against at least one simpler alternative, such as narrowing scope or moving a check into code;
- each other unit in the prose set whose policy or contract the change contradicts, constrains, or forces to change, and any further unit those edits force to change.

The main agent stops before editing when either of these holds. It shows the design and options to the user, and edits only after the user approves:

- the change is coupled: the third item names any unit beyond mechanical updates, such as paths, anchors, or table rows;
- a simpler alternative changes what the rule covers and the user has not chosen between them.

1. **Tighten once.** After drafting, the main agent tightens the change once. It cuts hedges and filler and brings the change to [Goal](#goal) and within [Length](#length), without changing what the rule requires.
2. **Check consistency.** The prose set is `README.md`, this file, the Markdown under `plugins/dev/rules/`, `plugins/dev/skills/`, and `plugins/dev/agents/`, and the rule text that `plugins/dev/hooks/commands.ts`, `scripts/build-agy.ts`, `scripts/build-codex.ts`, and `plugins/dev/bin/codex-hook.ts` build or inject.
   - When the change moves, splits, renames, or removes a section, file, term, or path, or changes a policy that another file links to, applies, or restates, the main agent reads every file in that set whole.
   - Otherwise, when the change alters meaning or a heading, path, or term, the main agent greps that set for each changed file's path, each changed section's anchor, and each term the change touches, and reads each matching file whole.
   - The main agent fixes, in any file, each mechanical inconsistency involving what the change touches, such as a stale path, anchor, or renamed term. This applies whether the change creates it or leaves it.
   - When step 2 finds an unapproved policy contradiction, a stale owner, or coupling across units, the main agent stops and takes it to the user through the pre-edit design check before editing those units.
3. **Review.** A fresh agent that has not seen the conversation reviews the change, including step 2's fixes, against this file. It returns findings marked as blocking or as notes.
4. **Fix and re-review.** The main agent fixes each blocking finding within [Length](#length), checks consistency again under step 2, and does not tighten again. Keep that reviewer for delta re-reviews; stop when no blocking finding remains, and follow [review.md — Rounds](plugins/dev/rules/review.md#rounds) for re-review scope, fresh-reviewer fallback, and the round limit.

## Adding or renaming a skill or agent

1. The file: `plugins/dev/skills/<name>/SKILL.md` or `plugins/dev/agents/<name>.md`, its frontmatter `name` matching the folder or file name.
2. Its row in [README.md](README.md).
3. For a dev phase the gate must recognize, `GATED_PHASES` in `hooks/commands.ts` and its cases in `test/`.

## Adding a harness

A harness is supported when its adapter runs the gates, injects `rules/`, and loads the skills and `/dev-stack-*` commands, and its driver passes all four lanes in [test/autopilot-e2e.test.ts](test/autopilot-e2e.test.ts).

1. The adapter, in `hooks/` for an engine that runs the plugin module itself, `bin/<harness>-hook.ts` for one that pipes hook JSON to a gate CLI, or a directory such as `pi/`, `dsh/`, or `opencode/` for one that imports `core/` directly. An adapter that reaches `core/` directly maps the harness's tool calls and typed prompts onto [hook-input.ts](plugins/dev/core/hook-input.ts); it never restates the gate's policy.
2. Its row in the [README.md](README.md) install table.
3. Its driver in [test/autopilot-e2e.test.ts](test/autopilot-e2e.test.ts): autopilot's direct-edit lane, autopilot's plan-backed lane, run-stack's plan-backed lane, and the record guard's restore lane, which checks the plans after a shell call.

## Code

All code is TypeScript; Node 24 runs the CLIs, the gate, the build, and the tests. Tests run the `.ts` sources under Node, and `test/dist.test.ts` checks a fresh build.

Code must have the thinnest footprint and the fastest tool call:

- **Thinnest footprint:** no runtime dependency, dead code, unused export, option nothing reads, pass-through wrapper, or second implementation of one concept. `plugins/claude-acp/` may have one runtime dependency, the Claude Agent SDK.
- **Fastest tool call:** an adapter passes each tool call it can rule out from the tool name and arguments before it starts a process or reads a file.

`npm run build:claude` (`scripts/build.ts`) compiles `plugins/dev/` to JavaScript in `dist/dev/` and copies its rules, skills, agents, and manifests beside it. `npm run build:agy` (`scripts/build-agy.ts`) builds `dist/dev-agy/` for Antigravity, and `npm run build:codex` (`scripts/build-codex.ts`) builds `dist/dev-codex/` for Codex. `npm run build` runs all three.

The Claude Code marketplace, the Pi package, and the DSH bundle load `dist/dev/`; the Codex marketplace (`.agents/plugins/marketplace.json`) loads `dist/dev-codex/`.

- Erasable syntax only (no enums, namespaces, or parameter properties), with explicit `.ts` import specifiers; the build rewrites them to `.js`.
- `core/` holds the workflow logic as synchronous code on Node's APIs (`node:*` modules), which Node and the Pi and DSH hosts provide. Pi's extension and the DSH Host plugin in `dsh/` import core directly. The Claude plugin module in `hooks/` runs in the engine without Node, so it reaches core by running `bin/` CLIs through `$.process.run`. Biome's `noNodejsModules` and `tsconfig.engine.json` keep Node out of `hooks/`.
- Every caller of a `bin/` CLI, including the `hooks/` module, the Antigravity and Codex hooks, the rules, and the skills, runs it as `node $DEV_LIB/bin/<name>.js`, as the injected rules header states. Code takes the invocation from `NODE` in `hooks/commands.ts`, which builds that header.
- Core functions never call `process.exit` or `chdir`, take the working directory as an argument, and keep no module-level cache. CLIs write with `process.stdout.write` and set `process.exitCode`.
- Plans are read as bytes (latin1) and matched with ASCII-only classes, never `\s` or locale-aware case folding, so hashes and parsing match the original bash under `LC_ALL=C`.
- The gate fails closed on a phase it gates; the record guard and the serial-test check fail open. `bin/hook.ts` catches every error: on a phase-gate event it denies, on a guard or serial-check event it passes. An adapter that cannot run it at all (node missing, timeout, unreadable output) passes the call with a visible warning, as a failed Claude Code hook does.
- Core writes byte strings (`core/bytes.ts`): files are read and written as latin1, and `git hash-object` gets bytes, never a UTF-8 re-encoding of them.

The gate reads plan header fields and IDs, never prose. A change to the plan schema, statuses, or stack rules in [plan.md](plugins/dev/rules/plan.md) and the `plan-*.md` files it lists needs matching changes in `core/` and `test/`.

Tests that need a repository build scratch Git repos under `/tmp`, whose `docs/plans` hold their plans, ignore those through each repo's `.git/info/exclude` with `GIT_CONFIG_GLOBAL=/dev/null`, and set `AI_WORKTREES_ROOT` so they never touch `~/wt`.

## Auditing

When auditing the repository's prose, `core/` code, or their contract alignment, read [docs/audit.md](docs/audit.md) for the criteria, evidence tests, and severity levels.

## Commands

```
npm install           # dev dependencies, from package-lock.json
npm run build         # build:claude, build:agy, then build:codex
npm run build:claude  # compile plugins/dev into dist/dev
npm run build:agy     # compile plugins/dev into dist/dev-agy
npm run build:codex   # compile plugins/dev into dist/dev-codex
npm run typecheck     # tsc 7 over tsconfig.engine.json and tsconfig.node.json
npm run lint          # biome check
npm run format        # biome check --write
npm test              # node --test, serial
npm run test:engine   # plugins/dev/hooks/*.test.ts under `claude plugin test`, on a scratch build
npm run check         # typecheck, lint, test, test:engine, then build
npm run check:codex-agents   # Codex agent links in $CODEX_HOME/agents (default ~/.codex/agents) against dist/dev-codex
node --test --test-isolation=none test/<file>.test.ts   # one test file
```

`plugins/claude-acp/` is a package of its own, for Linux only. `npm run check` runs none of the commands below, though its lint step covers the directory.

```
cd plugins/claude-acp
npm ci --ignore-scripts   # the package's dependencies, from its package-lock.json
npm run build             # compile src/ into dist/
npm run typecheck         # tsc 7 over src/ and test/
npm test                  # unit tests, on a fake query
# PI_SWARM_DIR: absolute path of a pi-swarm 0.5.2 checkout, after `npm run devtools` in it
PI_SWARM_DIR=<pi-swarm 0.5.2 checkout> npm run test:e2e   # the bundled CLI, a fake API, and pi-swarm
```
