// The phase gate on a model's read of a skill's SKILL.md, for harnesses with no Skill tool whose
// adapter maps that read to a Skill call (bin/agy-hook.ts, bin/codex-hook.ts). The read is gated as
// the Skill call it stands for, with the rule every adapter applies: the message that issued it must
// name the plan (rules/plan.md#sequence). Where the harness does not expose that message, as
// Antigravity may not, the call's text is the user's latest input, which an orchestrator's names no
// plan: then a read naming no plan passes while some plan can run the phase. A blocked read gets a
// hint when some plan can run the phase.
//
// A shell read is resolved by shellSkillRead: `cd` targets, simple variable assignments, the
// plugin-root variables, and globs are followed, so `cd <skill dir> && cat SKILL.md` or
// `cat <skill dir>/SKILL.m?` resolve to the skill they read. A command that reaches a gated phase's
// skill directory in a form it cannot resolve, such as a command substitution, is reported as
// unresolved, which the adapter refuses rather than passing.

import * as fs from "node:fs";
import * as path from "node:path";
import { GATED_PHASES } from "../hooks/commands.ts";
import { asciiLower } from "./bytes.ts";
import { gateCheck, gateIndexed, isPhaseCall } from "./gate-check.ts";
import { type GateCtx, type HookInput, member, str } from "./hook-input.ts";
import { PlanLib, planMentions } from "./plan-lib.ts";
import { isDir, isFile, P } from "./sys.ts";
import { tryMainRoot } from "./utils.ts";

/** The skill slug if `filePath` names a skill's SKILL.md (`…/skills/<slug>/SKILL.md`); "" for none. */
export const skillFromPath = (filePath: string): string => {
  const m = /(?:^|\/)skills\/([a-z0-9-]+)\/SKILL\.md$/i.exec(filePath.replace(/\\/g, "/"));
  return m?.[1] ?? "";
};

/** Whether `text` invokes an orchestrator (`autopilot` or `run-stack`). */
const isOrchestratorInput = (text: string): boolean =>
  /^[ \t\n\v\f\r]*\/?(?:skill:(?:dev[:-])?|dev[:-])?(?:autopilot|run-stack)(?:[^a-z0-9_-]|$)/i.test(
    text.replace(/_/g, "-"),
  );

const PHASE_ENTRY_STATUSES: Record<string, readonly string[]> = {
  "review-feature": ["planning", "needs-changes", "ready"],
  "execute-feature": ["approved", "auto-approved"],
  "review-code": ["implemented"],
  "create-pr": ["reviewed"],
};

/** How many runnable plans a blocked phase load lists. */
const LISTED = 3;

/**
 * Up to `LISTED` plans in the main root's `docs/plans/` that pass `gateIndexed` for `skill`, as
 * absolute paths. A `Status: ready` plan counts for `review-feature` only when its review is stale
 * (not current `ready`), so a plan awaiting the user's approval does not permanently unlock the gate.
 */
const runnablePlans = (skill: string, ctx: GateCtx): string[] => {
  const found: string[] = [];
  const lower = asciiLower(skill);
  const slug = lower.startsWith("dev:") ? lower.slice(4) : lower;
  const allowedStatuses = PHASE_ENTRY_STATUSES[slug];
  if (!allowedStatuses) return found;
  const root = tryMainRoot(ctx.cwd, ctx.env);
  if (!root) return found;
  const plansDir = path.join(root, "docs", "plans");
  let stacks: fs.Dirent[];
  try {
    stacks = fs.readdirSync(P(plansDir), { withFileTypes: true, encoding: "latin1" });
  } catch {
    return found;
  }
  const lib = new PlanLib(root, ctx);
  const indexed = new Set<string>();
  for (const stack of stacks) {
    const stackDir = path.join(plansDir, stack.name);
    if (!isDir(stackDir)) continue;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(P(stackDir), { withFileTypes: true, encoding: "latin1" });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!/^pr[1-9][0-9]*\.spec\.md$/.test(entry.name)) continue;
      const planPath = path.join(stackDir, entry.name);
      if (!isFile(planPath)) continue;
      const status = lib.status(planPath);
      if (!allowedStatuses.includes(status)) continue;
      if (!indexed.has(stackDir)) {
        lib.indexStack(planPath);
        indexed.add(stackDir);
      }
      if (slug === "review-feature" && status === "ready" && lib.reviewState(planPath) === "ready")
        continue;
      if (gateIndexed(slug, planPath, lib) === undefined) found.push(planPath);
      if (found.length === LISTED) return found;
    }
  }
  return found;
};

/**
 * The hint a blocked load of gated phase `slug` gets on a harness that loads it by name or by
 * reading its SKILL.md: the message that loads it must name the plan, and the plans that can run
 * it now. "" when none can.
 */
export const phaseLoadHint = (slug: string, ctx: GateCtx): string => {
  let plans: string[];
  // The hint only adds to a refusal; a failure to list plans never replaces it.
  try {
    plans = runnablePlans(slug, ctx);
  } catch {
    return "";
  }
  if (plans.length === 0) return "";
  return ` To run ${slug}, load its skill in a message that says \`Starting ${slug} on <plan path>\` and names no other plan (rules/plan.md#sequence). Plans that can run it now: ${plans.join(", ")}.`;
};

/**
 * The gate's refusal of `mapped`, a Skill call an adapter mapped from a SKILL.md read, or of any
 * other mapped call; undefined to pass. `issuer` says whether the call's text is the message that
 * issued the read; when false it is the user's latest input. Throws as gateCheck does.
 */
export const skillReadBlock = (
  mapped: HookInput,
  ctx: GateCtx,
  issuer: boolean,
): string | undefined => {
  const verdict = gateCheck(mapped, ctx);
  if (!verdict || !("block" in verdict)) return undefined;
  const skill = str(member(mapped["tool_input"], "skill")) ?? "";
  const args = str(member(mapped["tool_input"], "arguments")) ?? "";
  const lower = asciiLower(skill);
  const slug = lower.startsWith("dev:") ? lower.slice(4) : lower;
  const hint = isPhaseCall(mapped) ? phaseLoadHint(slug, ctx) : "";
  if (!issuer && hint !== "" && (isOrchestratorInput(args) || planMentions(args).length === 0))
    return undefined;
  return verdict.block + hint;
};

/** What a shell command reads of the plugin's skills: a skill, an unresolved gated read, or nothing. */
export type ShellRead = { slug: string } | { unresolved: string } | undefined;

/** Where a shell command runs: its directory, the plugin's install roots, and the user's home. */
export type ShellReadAt = { cwd: string; roots: readonly string[]; home: string };

const GLOB = /[*?[]/;

const realOr = (p: string): string => {
  try {
    return fs.realpathSync(p);
  } catch {
    return path.resolve(p);
  }
};

/** `target`, or its real path, when it lies inside one of `roots`; "" otherwise. */
const insideRoot = (target: string, roots: readonly string[]): string => {
  for (const root of roots)
    for (const r of new Set([path.resolve(root), realOr(root)]))
      for (const t of new Set([target, realOr(target)])) {
        const rel = path.relative(r, t);
        if (rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel)) return t;
      }
  return "";
};

/** The gated phase whose skill directory holds `target` (a path inside a root); "" for none. */
const gatedDir = (target: string, roots: readonly string[]): string => {
  for (const root of roots)
    for (const r of new Set([path.resolve(root), realOr(root)])) {
      const rel = path.relative(r, target).replace(/\\/g, "/");
      const m = /^skills\/([^/]+)(?:\/|$)/i.exec(rel);
      const slug = asciiLower(m?.[1] ?? "");
      if (GATED_PHASES.includes(slug)) return slug;
    }
  return "";
};

/** Strips unquoted `#...` shell comments while keeping `#` inside quotes or words intact. */
const stripShellComments = (command: string): string => {
  let out = "";
  let quote = "";
  let atWordStart = true;
  for (let i = 0; i < command.length; i++) {
    const ch = command[i] ?? "";
    if (quote === "'") {
      out += ch;
      if (ch === "'") quote = "";
      atWordStart = false;
      continue;
    }
    if (ch === "\\" && i + 1 < command.length) {
      out += ch + (command[i + 1] ?? "");
      i++;
      atWordStart = false;
      continue;
    }
    if (quote === '"') {
      out += ch;
      if (ch === '"') quote = "";
      atWordStart = false;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      out += ch;
      atWordStart = false;
      continue;
    }
    if (ch === "#" && atWordStart) {
      while (i < command.length && command[i] !== "\n") i++;
      if (i < command.length) out += "\n";
      atWordStart = true;
      continue;
    }
    out += ch;
    atWordStart = /[ \t\r\n;|&(]/.test(ch);
  }
  return out;
};

/** Splits a shell command into segments on unquoted `&&`, `||`, `;`, `|`, `&`, and newlines. */
const splitShellSegments = (command: string): string[] => {
  const out: string[] = [];
  let cur = "";
  let quote = "";
  for (let i = 0; i < command.length; i++) {
    const ch = command[i] ?? "";
    if (quote === "'") {
      cur += ch;
      if (ch === "'") quote = "";
      continue;
    }
    if (ch === "\\" && i + 1 < command.length) {
      cur += ch + (command[i + 1] ?? "");
      i++;
      continue;
    }
    if (quote === '"') {
      cur += ch;
      if (ch === '"') quote = "";
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      cur += ch;
      continue;
    }
    if ((ch === "&" || ch === "|") && command[i + 1] === ch) {
      out.push(cur);
      cur = "";
      i++;
      continue;
    }
    if (ch === ";" || ch === "|" || ch === "&" || ch === "\n") {
      out.push(cur);
      cur = "";
      continue;
    }
    cur += ch;
  }
  out.push(cur);
  return out;
};

/** Splits a segment into shell words, preserving quoted spaces and escapes. */
const splitShellWords = (segment: string): string[] => {
  const out: string[] = [];
  let cur = "";
  let quote = "";
  for (let i = 0; i < segment.length; i++) {
    const ch = segment[i] ?? "";
    if (quote === "'") {
      cur += ch;
      if (ch === "'") quote = "";
      continue;
    }
    if (ch === "\\" && i + 1 < segment.length) {
      cur += ch + (segment[i + 1] ?? "");
      i++;
      continue;
    }
    if (quote === '"') {
      cur += ch;
      if (ch === '"') quote = "";
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      cur += ch;
      continue;
    }
    if (/[ \t\r\n<>()`]/.test(ch)) {
      if (cur !== "") {
        out.push(cur);
        cur = "";
      }
      continue;
    }
    cur += ch;
  }
  if (cur !== "") out.push(cur);
  return out;
};

/** One shell word with its quotes and backslash escapes removed. */
const unquoteWord = (word: string): string => word.replace(/\\(.)/g, "$1").replace(/['"]/g, "");

/** `word` with `~`, `$HOME`, the plugin-root variables, and assigned variables expanded. */
const expandWord = (word: string, vars: Map<string, string>, at: ShellReadAt): string =>
  word
    .replace(/^~(?=\/|$)/, at.home)
    .replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)[^}]*\}|\$([A-Za-z_][A-Za-z0-9_]*)/g, (m, a, b) => {
      const name = (a ?? b) as string;
      if (name === "DEV_LIB" || name === "PLUGIN_ROOT") return at.roots[0] ?? m;
      if (name === "HOME") return at.home;
      return vars.get(name) ?? m;
    });

/** Whether `base` is an ancestor directory of one of `roots` (so a glob under `base` can reach it). */
const ancestorOfRoot = (base: string, roots: readonly string[]): boolean => {
  for (const root of roots)
    for (const r of new Set([path.resolve(root), realOr(root)]))
      for (const bDir of new Set([base, realOr(base)])) {
        const rel = path.relative(bDir, r);
        if (rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel)) return true;
      }
  return false;
};

/** Whether a glob pattern `word` under `cwd` could match a `skills/` path inside one of `roots`. */
const globCouldReachRoot = (word: string, cwd: string, roots: readonly string[]): boolean => {
  if (!/skills|skill/i.test(word)) return false;
  const resolved = path.resolve(cwd, word).replace(/\\/g, "/");
  const idx = resolved.search(GLOB);
  const fixedPrefix = idx === -1 ? resolved : resolved.slice(0, idx);
  for (const root of roots)
    for (const r of new Set([path.resolve(root), realOr(root)])) {
      const rNorm = r.replace(/\\/g, "/");
      if (rNorm.startsWith(fixedPrefix) || fixedPrefix.startsWith(`${rNorm}/`)) return true;
    }
  return false;
};

/** The paths a glob word matches, when its fixed prefix lies inside, at, or above a plugin root. */
const globAt = (
  word: string,
  cwd: string,
  roots: readonly string[],
): { paths: string[]; couldReach: boolean } => {
  const fixed = word.slice(0, word.search(GLOB));
  const base = path.resolve(cwd, fixed.slice(0, fixed.lastIndexOf("/") + 1) || ".");
  const inRoot =
    insideRoot(base, roots) !== "" ||
    roots.some((r) => path.resolve(r) === base || realOr(r) === realOr(base));
  const ancestor = !inRoot && /skills|skill/i.test(word) && ancestorOfRoot(base, roots);
  if (!inRoot && !ancestor) return { paths: [], couldReach: false };
  let paths: string[] = [];
  try {
    paths = fs.globSync(word, { cwd }).map((m) => path.resolve(cwd, m));
  } catch {
    paths = [];
  }
  return {
    paths,
    couldReach: ancestor && paths.length === 0 && globCouldReachRoot(word, cwd, roots),
  };
};

/** Whether a command's text names the plugin's skills in a way only a shell could resolve. */
const namesGatedSkill = (cleanCommand: string, roots: readonly string[]): boolean => {
  const text = unquoteWord(cleanCommand);
  const plugin =
    /\$\{?!?(?:DEV_LIB|PLUGIN_ROOT)\b/.test(text) ||
    /\b(?:DEV_LIB|PLUGIN_ROOT)\b/.test(text) ||
    roots.some((r) => text.includes(path.resolve(r)) || text.includes(realOr(r)));
  if (!plugin) return false;
  if (/(?:\/|\}|`|\\)SKILL(?:\.md|[*?[{$`(]|$)/i.test(text) || /\bSKILL\.md\b/i.test(text))
    return true;
  for (const m of text.matchAll(/skills\/([^ \t\r\n/]*)/gi)) {
    const part = m[1] ?? "";
    if (GATED_PHASES.includes(asciiLower(part)) || /[*?[{$`(]/.test(part)) return true;
  }
  return false;
};

/**
 * The plugin skill a shell command reads, following `cd`, simple assignments, the plugin-root
 * variables, and globs: a gated phase's skill first, else any other skill. A command that reaches a
 * gated phase's skill directory, or names the plugin's skills, in a form this cannot resolve is
 * `unresolved` with the phase when known. A skill file outside the plugin, such as this
 * repository's sources, is no skill read.
 */
export const shellSkillRead = (command: string, at: ShellReadAt): ShellRead => {
  const clean = stripShellComments(command);
  const vars = new Map<string, string>();
  let cwd = at.cwd;
  let gated = "";
  let other = "";
  let touched = "";
  let unresolvedGlob = false;
  for (const segment of splitShellSegments(clean)) {
    const rawWords = splitShellWords(segment);
    const words = rawWords.map((w) => expandWord(unquoteWord(w), vars, at)).filter((w) => w !== "");
    let k = 0;
    for (; k < words.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[k] ?? ""); k++) {
      const w = words[k] ?? "";
      const eq = w.indexOf("=");
      vars.set(w.slice(0, eq), w.slice(eq + 1));
    }
    if (words[k] === "cd" || words[k] === "pushd") {
      const dir = words.slice(k + 1).find((w) => !w.startsWith("-"));
      cwd = path.resolve(cwd, dir ?? at.home);
      const inside = insideRoot(cwd, at.roots);
      if (inside !== "") touched ||= gatedDir(inside, at.roots);
      continue;
    }
    for (const word of words.slice(k)) {
      if (word.startsWith("-") && !word.includes("/")) continue;
      if (GLOB.test(word)) {
        const res = globAt(word, cwd, at.roots);
        if (res.couldReach) unresolvedGlob = true;
        for (const p of res.paths) {
          const inside = insideRoot(p, at.roots);
          if (inside === "") continue;
          const slug = skillFromPath(inside);
          if (slug === "") touched ||= gatedDir(inside, at.roots);
          else if (GATED_PHASES.includes(asciiLower(slug))) gated ||= slug;
          else other ||= slug;
        }
        continue;
      }
      const p = path.resolve(cwd, word);
      const inside = insideRoot(p, at.roots);
      if (inside === "") continue;
      const slug = skillFromPath(inside);
      if (slug === "") touched ||= gatedDir(inside, at.roots);
      else if (GATED_PHASES.includes(asciiLower(slug))) gated ||= slug;
      else other ||= slug;
    }
  }
  if (gated !== "") return { slug: gated };
  if (touched !== "") return { unresolved: touched };
  if (other !== "") return { slug: other };
  if (unresolvedGlob) return { unresolved: "" };
  return namesGatedSkill(clean, at.roots) ? { unresolved: "" } : undefined;
};

/** The refusal of a shell command that reaches a gated phase's skill in a form the gate cannot read. */
export const unresolvedReadBlock = (phase: string, root: string): string => {
  const slug = phase === "" ? "<phase>" : phase;
  return `This command reaches the dev plugin's ${phase === "" ? "skills" : `${phase} skill`} in a form the phase gate cannot resolve, so it blocks. To load a phase's skill, read ${root}/skills/${slug}/SKILL.md by that literal path, alone, in a message that says \`Starting ${slug} on <plan path>\` (rules/plan.md#sequence).`;
};
