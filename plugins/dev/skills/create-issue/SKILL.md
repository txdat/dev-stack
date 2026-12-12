---
name: create-issue
description: "Create a GitHub issue, standalone or for a plan to link."
model: haiku
effort: medium
---

# /create-issue — Capture a Standalone Issue

Write a specific title and body from the supplied problem, context, and expected outcome. Ask only for missing essentials, and apply requested labels and milestone. Create it with `node $DEV_LIB/bin/dev-utils.js issue-create <title> <body-file> [gh options]` under [GIT.md — Ownership](../../rules/GIT.md#ownership), then return its URL. When it fails, report its error and the body file's path, kept for a retry.
