---
name: explain
description: "Explain how a codebase mechanism works, for questions such as \"how does X work\", \"why does X do Y\", or \"walk me through X\", or for a diagram of how X flows."
model: sonnet
effort: high
---

# /explain — How It Works

Answer how a part of the codebase works. Scope the answer to the question and change nothing outside `/tmp`; locate the code under [explore](../explore/SKILL.md).

Trace the mechanism from its trigger to its observable result: the entry point, each step of control and data flow in execution order, the state each step reads or writes, and how failures exit. Read each definition a step calls; never infer behavior from names. When reading leaves a claim open, settle it by running existing tests that write only under `/tmp`, or read-only commands.

Take design reasons only from code, comments, tests, docs, or history, such as `git log -L` or `git blame`; list a design reason no source states as open, never infer it.

When the question spans two or more mechanisms, walk through only the top-level flow, then list each mechanism under it in the page's mechanisms table, with its entry point and a follow-up question.

## Page

Write the whole explanation to `/tmp/<slug>.html`, in the language of the answer. Its `<slug>` is `explain-<repo>-<mechanism>`, with the repository's directory name and the mechanism's name, each as lowercase words joined by hyphens.

1. Copy [template.html](template.html) to that path, and keep its styles and layout.
2. Set `<html lang>` to the page's language and replace each `{placeholder}`, repeating an element for each further item. Remove a field that has no value, such as the commit outside a Git repository.
3. Write `<` as `&lt;` and `&` as `&amp;` in text and code outside a diagram.
4. Give each step its `file:line`. Keep its code block only where the exact lines decide the behavior.
5. Draw the flow under [diagrams.md](../../rules/diagrams.md), which also gives the Mermaid import's version, one `<figure>` per diagram: a `sequenceDiagram` for calls between components, a `flowchart` for branching. Label each node or participant with its file and symbol.
6. Separate what the code shows from inference under [CODING.md — Changes and evidence](../../rules/CODING.md#changes-and-evidence), and put each inference and open claim in the last section.
7. Remove each section that has no content, with its `nav` link. A mechanism with a single step has a flow section only when the user asks for a diagram. A page without diagrams has no `<script>`.

## Brief

Return only a brief in the conversation; the page holds the detail:

- the answer, in at most three sentences;
- up to five points the user needs most, such as a gotcha or an invariant, each with its `file:line`;
- what stays open;
- the page's path, and any diagram left unrendered.

Stop when the question is answered.
