// An edit tool's call simulated for the record guard (record-guard.ts): the text a file holds after
// the call, so the guard judges it before it lands.

import { type Json, member, str } from "./hook-input.ts";

// ── edit tools, before they run ──────────────────────────────────────

/** The cache keys the simulated plan texts are held under; no path contains a NUL. */
export const NEW = "\u0000new";
export const OLD_LF = "\u0000old";

export const lf = (text: string): string => text.replace(/\r\n?/g, "\n");

/** A Write call's content as a byte string (already latin1 when `raw_latin1: true`). */
export const writeBytes = (t: Json | undefined): string | undefined => {
  const c = member(t, "content");
  if (c === undefined || c === null) return "";
  if (typeof c !== "string") return undefined;
  return member(t, "raw_latin1") === true ? c : str(c);
};

/**
 * Edit's or MultiEdit's replacements applied as literal strings, each string passed through
 * `norm` first; undefined when one cannot apply.
 */
export const applyEdits = (
  text: string,
  t: Json | undefined,
  norm = (x: string) => x,
): string | undefined => {
  const edits = member(t, "edits");
  const list: (Json | undefined)[] =
    edits === undefined || edits === null || edits === false
      ? [t]
      : Array.isArray(edits)
        ? edits
        : [];
  if (list.length === 0) return undefined;
  let out = text;
  for (const e of list) {
    const pick = (key: string): Json | undefined => {
      const v = member(e, key);
      return v === null || v === false ? undefined : v;
    };
    const oldS = pick("old_string") ?? "";
    const newS = pick("new_string") ?? "";
    if (typeof oldS !== "string" || typeof newS !== "string") return undefined;
    const o = norm(str(oldS) as string);
    const n = norm(str(newS) as string);
    const parts = out.split(o);
    if (o === "" || parts.length < 2) return undefined;
    out = pick("replace_all") ? parts.join(n) : `${parts[0]}${n}${parts.slice(1).join(o)}`;
  }
  return out;
};
