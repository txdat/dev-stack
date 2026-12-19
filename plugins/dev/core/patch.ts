// The `*** Begin Patch` format that Codex's apply_patch and OpenCode's patch take, modeled for the
// record guard: each file a patch writes becomes the Write call that leaves the same text, so the
// guard judges it as it judges a Write. A delete or move of a guarded file, or a patch it cannot
// model that names one, is refused.

import * as path from "node:path";
import { b, trimSpace, utf8 } from "./bytes.ts";
import { gateCheck } from "./gate-check.ts";
import type { GateCtx } from "./hook-input.ts";
import { GUARDED_PATH, snapshotPlans } from "./record-guard.ts";
import { readBytes, realpathM } from "./sys.ts";

/** One file a patch call writes, as the Write call that leaves the same text. */
export type PatchWrite = { file: string; content: string };

/** What a patch call does: the files it writes, and those it deletes or moves away. */
export type PatchOps = { writes: PatchWrite[]; removes: string[] };

/**
 * The files `patch` (the `*** Begin Patch` format) adds, updates, or moves to, each with its
 * text after the patch, and the files it deletes or moves from; undefined when the patch cannot be
 * modeled, such as a hunk whose old lines do not appear in order.
 */
export const patchOps = (patch: string, cwd: string): PatchOps | undefined => {
  const lines = patch.replace(/\r\n?/g, "\n").replace(/\n$/, "").split("\n");
  if (lines[0]?.trim() !== "*** Begin Patch" || lines.at(-1)?.trim() !== "*** End Patch")
    return undefined;
  const writes: PatchWrite[] = [];
  const removes: string[] = [];
  const pending = new Map<string, string>();
  const keyOf = (f: string) => realpathM(b(f), b(cwd));
  let i = 1;
  const header = (line: string, tag: string) =>
    line.startsWith(tag) ? line.slice(tag.length).trim() : undefined;
  while (i < lines.length - 1) {
    const line = lines[i] ?? "";
    const add = header(line, "*** Add File: ");
    const del = header(line, "*** Delete File: ");
    const upd = header(line, "*** Update File: ");
    i++;
    if (add !== undefined) {
      const body: string[] = [];
      while (i < lines.length - 1 && !(lines[i] ?? "").startsWith("*** ")) {
        const l = lines[i++] ?? "";
        if (!l.startsWith("+")) return undefined;
        body.push(b(l.slice(1)));
      }
      const content = body.length === 0 ? "" : `${body.join("\n")}\n`;
      pending.set(keyOf(add), content);
      writes.push({ file: add, content });
    } else if (del !== undefined) {
      pending.delete(keyOf(del));
      removes.push(del);
    } else if (upd !== undefined) {
      const updKey = keyOf(upd);
      const moveTo = header(lines[i] ?? "", "*** Move to: ");
      if (moveTo !== undefined) {
        i++;
        removes.push(upd);
      }
      const raw = pending.has(updKey) ? pending.get(updKey) : readBytes(updKey);
      if (raw === undefined) return undefined;
      if (moveTo !== undefined) pending.delete(updKey);
      const crlf = raw.includes("\r\n");
      const current = crlf ? raw.replace(/\r\n/g, "\n") : raw;
      let eol = current.endsWith("\n");
      const fileLines = current === "" ? [] : (eol ? current.slice(0, -1) : current).split("\n");
      let at = 0;
      while (i < lines.length - 1 && !(lines[i] ?? "").startsWith("*** ")) {
        const hunkHead = lines[i] ?? "";
        if (!hunkHead.startsWith("@@")) return undefined;
        i++;
        const anchor = b(hunkHead.slice(2).trim());
        let anchored = false;
        if (anchor !== "") {
          // The file's lines are bytes: an exact line first, then one trimmed of ASCII space only,
          // so a 0xA0 byte inside a UTF-8 character, such as "à", is never trimmed away.
          let found = fileLines.findIndex((l, k) => k >= at && l === anchor);
          if (found === -1)
            found = fileLines.findIndex((l, k) => k >= at && trimSpace(l) === anchor);
          if (found === -1) return undefined;
          at = found + 1;
          anchored = true;
        }
        const old: string[] = [];
        const next: string[] = [];
        let eof = false;
        while (i < lines.length - 1) {
          const l = lines[i] ?? "";
          if (l === "*** End of File") {
            eof = true;
            i++;
            continue;
          }
          if (l.startsWith("@@") || l.startsWith("*** ")) break;
          i++;
          const sign = l[0] ?? " ";
          const body = b(l.slice(1));
          if (sign === " " || l === "") {
            old.push(body);
            next.push(body);
          } else if (sign === "-") old.push(body);
          else if (sign === "+") next.push(body);
          else return undefined;
        }
        if (old.length === 0) {
          if (current === "" && next.length > 0) eol = true;
          const pos = anchored ? at : fileLines.length;
          fileLines.splice(pos, 0, ...next);
          at = pos + next.length;
          continue;
        }
        // An end-of-file hunk matches only at the file's end, as Codex applies it; OpenCode's patch
        // tool takes the same format.
        let pos = -1;
        const matches = (k: number) => old.every((o, j) => fileLines[k + j] === o);
        if (eof) {
          const k = fileLines.length - old.length;
          if (k >= at && matches(k)) pos = k;
        } else
          for (let k = at; k + old.length <= fileLines.length; k++)
            if (matches(k)) {
              pos = k;
              break;
            }
        if (pos === -1) return undefined;
        fileLines.splice(pos, old.length, ...next);
        at = pos + next.length;
      }
      const sep = crlf ? "\r\n" : "\n";
      const out = fileLines.length === 0 ? "" : fileLines.join(sep) + (eol ? sep : "");
      const target = moveTo ?? upd;
      pending.set(keyOf(target), out);
      writes.push({ file: target, content: out });
    } else if (line.trim() !== "") return undefined;
  }
  return { writes, removes };
};

/** Every file a patch's headers name, moved-to targets included, for a patch it cannot model. */
const patchFiles = (patch: string): string[] =>
  [...patch.matchAll(/^\*\*\* (?:(?:Add|Update|Delete) File|Move to): (.+)$/gm)].map((m) =>
    (m[1] ?? "").trim(),
  );

/** Whether `file`, resolved from `cwd` lexically or through symlinks, is under a guarded directory family. */
const guarded = (file: string, cwd: string): boolean => {
  const real = realpathM(b(file), b(cwd)).replace(/\\/g, "/");
  const lexical = path.posix.resolve(b(cwd), b(file)).replace(/\\/g, "/");
  return GUARDED_PATH.test(real) || GUARDED_PATH.test(lexical);
};

/**
 * The record guard's refusal of a patch call named `tool`, such as `apply_patch`; undefined to
 * pass. Its writes are judged as Write calls, and the plans are snapshotted for the check after
 * the call. A delete or move of a guarded file, or a patch it cannot model that names one, is
 * refused: the guard judges a file's change from its content, which neither leaves.
 */
export const patchBlock = (
  tool: string,
  patch: string,
  callId: string,
  ctx: GateCtx,
  cwd: string,
): string | undefined => {
  const ops = patchOps(patch, cwd);
  if (ops === undefined) {
    const file = patchFiles(patch).find((f) => guarded(f, cwd));
    if (file !== undefined)
      return `${tool} on ${file} could not be checked by the record guard: each hunk's old lines must match the file exactly. Re-read ${file} and patch it with its exact lines.`;
  }
  const removed = ops?.removes.find((f) => guarded(f, cwd));
  if (removed !== undefined)
    return `${tool} never deletes or moves ${removed}: the record guard cannot check that change under docs/plans, docs/runbook, or docs/architecture. dev-stack.js renumber moves a plan and drop removes one; for a runbook or architecture document, ask the user.`;
  for (const w of ops?.writes ?? []) {
    const result = gateCheck(
      {
        hook_event_name: "PreToolUse",
        tool_name: "Write",
        tool_use_id: callId,
        tool_input: { file_path: w.file, content: w.content, raw_latin1: true },
      },
      ctx,
    );
    if (result && "block" in result) return utf8(result.block);
  }
  snapshotPlans({ hook_event_name: "PreToolUse", tool_use_id: callId, cwd }, ctx);
  return undefined;
};
