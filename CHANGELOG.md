# Changelog

All notable changes to the `dev` plugin are recorded here. Versions follow the plugin manifests.

## [1.0.1] - 2026-12-09

### Fixed

- **Pi delegation authorization:** `rules/pi-swarm.md` said artifact.md's no-subagent fallback never applies while pi-swarm is loaded, while pi-swarm's `swarm` tool forbids starting a swarm the user did not ask for. An agent that obeyed the tool had no valid path. The rule now authorizes `swarm` without `/swarm` for each delegation the dev skills and rules call for, as `rules/agy-swarm.md` does, and the fallback applies when `swarm` is unavailable or the user declines it.
- **Test scratch cleanup:** the test helpers now remove every scratch directory they create under `/tmp` when the test process exits; repeated `npm test` runs had filled `/tmp`.
- **Worker gates on Pi:** pi-swarm's default `workerExtensions: "none"` keeps the dev extension, its rules, and its gates out of every worker. `rules/pi-swarm.md` now requires `workerExtensions: "load"` in `pi-swarm.json`.

### Changed

- **pi-swarm 0.3.5 or later:** the waiting rules follow 0.3.5. `swarm_wait` returns at once, with the posts that would wake the member or with `parked`; on `parked`, the member ends its turn. The runtime parks an idle worker that has no park, and a reload returns workers as stopped, revived by the next post that would wake them.
- **Worker thinking level:** set `workerThinkingLevel: "high"` in `pi-swarm.json`; `defaultThinkingLevel` in `settings.json` applies only without it.
- **README:** Pi is described with and without pi-swarm instead of as a harness without subagents.

## [1.0.0] - 2026-12-08

- Test-first proof for autopilot's direct edit, checked by `dev-check.js sequence` and `dev-check.js red`; autopilot creates each direct edit's worktree from `origin/<Base>` (#97).
