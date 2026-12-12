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
import { P } from "./sys.ts";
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

/**
 * Whether any plan in the main root's `docs/plans/` passes `gateIndexed` for `skill`. A
 * `Status: ready` plan counts for `review-feature` only when its review is stale (not current
 * `ready`), so a plan awaiting the user's approval does not permanently unlock the gate.
 */
const hasRunnablePlan = (skill: string, ctx: GateCtx): boolean => {
  const lower = asciiLower(skill);
  const slug = lower.startsWith("dev:") ? lower.slice(4) : lower;
  const allowedStatuses = PHASE_ENTRY_STATUSES[slug];
  if (!allowedStatuses) return false;
  const root = tryMainRoot(ctx.cwd, ctx.env);
  if (!root) return false;
  const plansDir = path.join(root, "docs", "plans");
  let stacks: fs.Dirent[];
  try {
    stacks = fs.readdirSync(P(plansDir), { withFileTypes: true, encoding: "latin1" });
  } catch {
    return false;
  }
  const lib = new PlanLib(root, ctx);
  const indexed = new Set<string>();
  for (const stack of stacks) {
    if (!stack.isDirectory()) continue;
    const stackDir = path.join(plansDir, stack.name);
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(P(stackDir), { withFileTypes: true, encoding: "latin1" });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isFile() || !/^pr[1-9][0-9]*\.spec\.md$/.test(entry.name)) continue;
      const planPath = path.join(stackDir, entry.name);
      const status = lib.status(planPath);
      if (!allowedStatuses.includes(status)) continue;
      if (!indexed.has(stackDir)) {
        lib.indexStack(planPath);
        indexed.add(stackDir);
      }
      if (slug === "review-feature" && status === "ready" && lib.reviewState(planPath) === "ready")
        continue;
      if (gateIndexed(slug, planPath, lib) === undefined) return true;
    }
  }
  return false;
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
  const runnable = isPhaseCall(mapped) && hasRunnablePlan(skill, ctx);
  if (!issuer && runnable && (isOrchestratorInput(args) || planMentions(args).length === 0))
    return undefined;
  const hint = runnable
    ? ` To run ${slug} on a runnable plan, read its SKILL.md in a message that says \`Starting ${slug} on <plan path>\` and names no other plan (rules/plan.md#sequence).`
    : "";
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

/** The paths a glob word matches, when its fixed prefix lies inside a plugin root. */
const globAt = (word: string, cwd: string, roots: readonly string[]): string[] => {
  const fixed = word.slice(0, word.search(GLOB));
  const base = path.resolve(cwd, fixed.slice(0, fixed.lastIndexOf("/") + 1) || ".");
  const inRoot =
    insideRoot(base, roots) !== "" ||
    roots.some((r) => path.resolve(r) === base || realOr(r) === realOr(base));
  if (!inRoot) return [];
  try {
    return fs.globSync(word, { cwd }).map((m) => path.resolve(cwd, m));
  } catch {
    return [];
  }
};

/** Whether a command's text names the plugin's skills in a way only a shell could resolve. */
const namesGatedSkill = (command: string, roots: readonly string[]): boolean => {
  const text = unquoteWord(command);
  const plugin =
    /\$\{?(?:DEV_LIB|PLUGIN_ROOT)/.test(text) ||
    roots.some((r) => text.includes(path.resolve(r)) || text.includes(realOr(r)));
  if (!plugin) return false;
  if (/SKILL(?![A-Za-z])/i.test(text)) return true;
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
  const vars = new Map<string, string>();
  let cwd = at.cwd;
  let gated = "";
  let other = "";
  let touched = "";
  for (const segment of command.split(/&&|\|\||[;|&\n]/)) {
    const words = [...segment.matchAll(/[^ \t\r\n<>()`]+/g)]
      .map((m) => expandWord(unquoteWord(m[0]), vars, at))
      .filter((w) => w !== "");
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
      const paths = GLOB.test(word) ? globAt(word, cwd, at.roots) : [path.resolve(cwd, word)];
      for (const p of paths) {
        const inside = insideRoot(p, at.roots);
        if (inside === "") continue;
        const slug = skillFromPath(inside);
        if (slug === "") touched ||= gatedDir(inside, at.roots);
        else if (GATED_PHASES.includes(asciiLower(slug))) gated ||= slug;
        else other ||= slug;
      }
    }
  }
  if (gated !== "") return { slug: gated };
  if (touched !== "") return { unresolved: touched };
  if (other !== "") return { slug: other };
  return namesGatedSkill(command, at.roots) ? { unresolved: "" } : undefined;
};

/** The refusal of a shell command that reaches a gated phase's skill in a form the gate cannot read. */
export const unresolvedReadBlock = (phase: string, root: string): string => {
  const slug = phase === "" ? "<phase>" : phase;
  return `This command reaches the dev plugin's ${phase === "" ? "skills" : `${phase} skill`} in a form the phase gate cannot resolve, so it blocks. To load a phase's skill, read ${root}/skills/${slug}/SKILL.md by that literal path, alone, in a message that says \`Starting ${slug} on <plan path>\` (rules/plan.md#sequence).`;
};
