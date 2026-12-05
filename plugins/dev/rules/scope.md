# Scope

The workflow applies when the user invokes a phase — design-feature, review-feature, execute-feature, review-code, or create-pr — or [run-stack](../skills/run-stack/SKILL.md), which runs review-feature through create-pr, or [autopilot](../skills/autopilot/SKILL.md), for the changes it routes plan-backed. It covers application code and developer tooling other than this dev flow, with their tests, including refactors.

Docs, declarative config, and this dev flow — its skills and its [scripts](../bin) with their tests — take the direct-edit path under [CORE.md — Work](CORE.md#work). Inside plan work, such a change of the plan's unit of work goes on the plan's Branch with its implementation, after its proof commit.

The exception is a `Type: config` plan: a declarative config change that must merge as its own PR within a stack, such as a flag a plan above it reads.

A mixed change follows the workflow for its code.

A unit of work is a set of changes connected by chains of needs: change X needs change Y when X fails to build, fails its ACs or tests, or is unsafe to merge without Y. A change that needs no other change, and that no other change needs, is its own unit. Sharing files or an issue is not a need.

Each unit takes its own plan-backed stack or direct edit, and its own PRs. A unit may span several plans of one stack, such as a refactor below the feature that needs it; no plan, stack, or PR holds two units.

A change is contained when it stays in one module and changes no contract, data model, dependency, or rollout behavior. fix-bug recommends a contained change for a direct edit and any other change the workflow covers for plan-backed delivery; [autopilot.md — Triage](../skills/autopilot/SKILL.md#1-triage) owns autopilot's routing.

A module is a package, a service, or, in a repository with neither, a top-level source directory. Every directory inside one module, such as `src/board/` and `src/extension/` of a single-package repository, is part of that module.
