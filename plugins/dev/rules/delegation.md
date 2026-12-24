# Delegation

How the main agent hands a chunk of work to a subagent. The harness's delegation rule, injected where the harness has one, names its tool, its models, and its message or resume tool.

## Subagents

Use the most specific agent type whose description and tools fit the chunk, else general-purpose. Where a named agent is not installed, the general-purpose agent gets that agent's md file as its instructions.

Subagents run on the current harness only. A reviewer's isolation follows [review.md — Reviewer](review.md#reviewer).

Without subagents, run each delegated step in this session, one at a time, and say so.

## Handoff

A subagent starts without the conversation, so its prompt carries the whole handoff:

- its agent file, `$DEV_LIB/agents/<role>.md`, where it has one, and the skill it runs, `$DEV_LIB/skills/<name>/SKILL.md`, where it runs one;
- for a phase, its plan path under [plan.md — Artifact](plan.md#artifact);
- its inputs, exclusive files, verification, delegated commits, off-limits actions, report directory ([Return](#return)), and expected return, which opens with the lines in [Return](#return);
- any `Failed fixes: <n>/<limit>`, and that others share the codebase.

Give each agent, skill, or rule file the subagent reads by its path, never its pasted text. Write the job's own inputs, off-limits actions, and the [Return](#return) lines it owes in the prompt.

Supply a missing input before the subagent starts, never a guess; one no source has goes to the user.

The main agent integrates the result and verifies it, unless the skill that delegates the chunk assigns the verification to the chunk.

Where a skill or a rule keeps a subagent across rounds, send each next round through the harness's message or resume tool instead of starting a new subagent.

## Return

A subagent's return opens with these lines, each only where its job produces the value:

```text
Verdict: <the review's verdict>
Stopped: <reason>
Tip: <full SHA of the commit reviewed, or the branch tip left>
Commits: <SHA> ...
Check: <command> — pass|fail|unrun
Failed fix: <failure>|none
Report: <absolute path>
```

When the rest of the expected return fits in three sentences, the subagent gives it below the lines, without `Report:`. Otherwise it writes the rest to a new file in the report directory the handoff passes, names that file in `Report:`, and adds at most three sentences below the lines. It never overwrites an earlier report.

The main agent sets that report directory to `docs/handoff/<session-id>/` (the path `node $DEV_LIB/bin/handoff-path.js [<session-id>]` prints, with `.md` removed), or to the task's temporary directory when `handoff-path.js` fails. A reviewer passes the same directory to its child subagents. When the task finishes or is abandoned without a handoff, the main agent deletes that directory; otherwise [handoff — Resume](../skills/handoff/SKILL.md#resume) owns its cleanup.

Every job may write its report file, whatever its other write limits. When the subagent's platform instructions forbid the file, it gives the rest below the lines instead.

The agent that started the subagent reads only the parts of a report its next step needs. It hands a report on by its path, and only to an agent whose inputs allow everything in it.

`Check:` and `Failed fix:` repeat, one line per check and per failed fix-and-verify attempt. A job that commits changes or makes fix-and-verify attempts gives `Failed fix: none` when no attempt failed.

When a line the job owes, or a file the return names, is missing, the agent that started the subagent asks it for what is missing through the harness's message or resume tool. Where the harness has no such tool, that agent never infers what is missing from the prose:

- For `Tip:` on a committing job, or for `Commits:`, it reads Git.
- For `Check:`, it reruns the check.
- For `Verdict:`, or for `Tip:` on a review job, it runs the review again.
- For a report, it runs a review job again; for any other job, it tells the user the detail is lost.
- For `Stopped:` or `Failed fix:`, it tells the user the value is unknown.

## Models

Take each of a subagent's model and effort from the first of these sources that sets it:

1. the model and effort the user names;
2. for a reviewer's child subagent, the reviewer's model and effort from the reviewer's handoff ([review.md — Reviewer](review.md#reviewer));
3. the harness's delegation rule, where the harness has one;
4. the agent file's frontmatter.

From a harness's delegation rule:

- For a row with an env var, read it in the spawning process's environment; when it is unset or empty, fall back as the harness rule says.
- A role or step that two rows claim takes the earlier row.

When a spawn fails on that model, retry as the harness rule says, or without the model where there is none, and report the model that ran. The reviewer retries a child subagent's failed spawn as the main agent would retry the reviewer's spawn.
