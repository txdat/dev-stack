# Design Documents

The lifecycle of runbooks ([design-infra](../skills/design-infra/SKILL.md)) and architecture documents ([design-system](../skills/design-system/SKILL.md)). [artifact.md](artifact.md) owns their naming, prose language, and pseudo code, and [review.md](review.md) how their reviews run.

## Lifecycle

Each document is named under [artifact.md — Naming and language](artifact.md#naming-and-language) and is committed. Its design skill creates it; the main agent commits each change an agent makes to it, on a branch that is not protected ([GIT.md — Branches](GIT.md#branches)), named by the project's convention. Its header is `Key: value` lines before the first section heading, outside code fences, each key once:

```text
Status: draft
Spec: -
Issue: #N|none
```

| Status | Set by |
|---|---|
| `draft` | the design skill when it creates the document, `doc-review` with `needs-changes`, or the user returning an approved document for a change |
| `ready` | `node $DEV_LIB/bin/dev-stack.js doc-review <document> ready` |
| `approved` | the user only, from `ready` |
| `executed` | a runbook only: the main agent, from `approved`, after [review-infra](../skills/review-infra/SKILL.md)'s after-execution audit, under [Runbook](#runbook) |

Unless the request is review-only, the main agent records each review-system or review-infra verdict with `doc-review <document> ready|needs-changes`. A review that returns no verdict records nothing.

`Spec:` starts as `-` and holds the hash of the document without its `Status:` and `Spec:` lines, line-ending carriage returns, and trailing blank lines. `doc-review` sets it, or resets it to `-` with `needs-changes`; an agent may also reset a draft's `Spec:` to `-`.

A review or approval holds only while `Spec:` equals that hash, so the user approves only a `ready` document whose Spec holds. After approval the document is frozen except for its Status line; a needed change to an approved document goes to the user with options and a recommendation.

`node $DEV_LIB/bin/dev-stack.js doc-check <document>` prints the Status and whether Spec holds. It exits 1 when a `ready` or later document's Spec does not hold, or when the header is malformed. These agents run it:

- The main agent, when it hands a `ready` document to the user for approval; it stops on exit 1.
- The main agent, before handing an approved runbook to the user to execute; it stops on exit 1 or a Status below `approved`.
- The agent running design-feature, before planning from an architecture document's `DC-n`; it stops on exit 1 or a Status below `approved`.

The [gate](../core/gate-check.js) refuses an agent's edit-tool call that:

- changes a document's `Status:` or `Spec:` line, other than a runbook's `approved` to `executed` or a draft's `Spec:` reset to `-`;
- drops the `Status:` or `Spec:` line, or repeats a header key;
- creates a document at a Status other than `draft` or a Spec other than `-`;
- changes a frozen document;
- writes a runbook's `log` below `approved`, or changes an entry already in it.

The gate never checks a shell command against documents, as they are tracked files that Git operations change. `doc-check` catches a shell change to a reviewed body or to `Spec:`. Nothing catches a shell command that rewrites a runbook's `log`, or one that sets `Status:`, such as an agent approving or executing a document itself. Nothing gates an append or `executed` on a runbook whose Spec no longer holds.

## Revise

On `NEEDS CHANGES`, the agent running the design skill fixes each blocking finding in the document and takes a finding that needs a new decision to the user with options and a recommendation. The main agent then hands the document back to the review, within the rounds [review.md — Rounds](review.md#rounds) allows.

## Runbook

A runbook lives at `docs/runbook/<issue>_<slug>/runbook.md`; its section heading is a `## ` line. Its execution record is the `log` beside it, which is never committed. Before the `log`'s first entry, the main agent runs `git check-ignore -q <log>`; when that fails, it adds `/docs/runbook/*/log` to the file `git rev-parse --git-path info/exclude` names. No gate verifies it.

The `log` takes `EX-n` entries, appended with an edit tool, only while the runbook is `approved` or `executed`. Before appending an after-execution audit's `EX-n` entry or setting `executed`, the main agent runs `doc-check`; on exit 1 or a Status below `approved`, it appends nothing to the `log` and never sets `executed`.

The main agent sets `executed` only when the audit's `EX-n` entry states that every criterion holds and no work remains.

## Architecture

An architecture document lives at `docs/architecture/<issue>_<slug>.html`; its section heading is an `<h2>`, and it carries the header lines in a `<pre>` under its `<h1>`.
