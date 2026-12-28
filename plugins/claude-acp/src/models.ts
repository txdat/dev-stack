// The selected model and its thinking level.

import type { EffortLevel, ModelInfo, Query } from "@anthropic-ai/claude-agent-sdk";
import { messageOf, RpcError } from "./errors.ts";

export interface Selection {
  model: string;
  /** The levels of the current model, lowest first; empty for a model without levels. */
  levels: readonly EffortLevel[];
  /** The level the bridge applied, if any. */
  level: EffortLevel | undefined;
}

const plain = (id: string): string => id.toLowerCase().replace(/\[1m\]$/, "");

export const levelsOf = (rows: readonly ModelInfo[], id: string): readonly EffortLevel[] => {
  const wanted = plain(id);
  const row =
    rows.find((r) => plain(r.value) === wanted) ??
    rows.find((r) => r.resolvedModel !== undefined && plain(r.resolvedModel) === wanted);
  return row?.supportedEffortLevels ?? [];
};

export const switchModel = async (q: Query, selection: Selection, id: string): Promise<void> => {
  try {
    await q.setModel(id);
  } catch (error) {
    throw new RpcError(-32602, `Unknown model ID: ${id}: ${messageOf(error)}`);
  }
  // setModel() accepts models that the startup list omits; a fresh list includes them.
  const levels = levelsOf((await q.reinitialize()).models, id);
  const { level } = selection;
  if (level !== undefined) {
    const kept = levels.includes(level)
      ? level
      : selection.levels
          .slice(0, selection.levels.indexOf(level))
          .findLast((lower) => levels.includes(lower));
    // The CLI would lower the level by itself but raise it again on the next model.
    if (kept !== level) {
      await q.applyFlagSettings({ effortLevel: kept ?? null });
      selection.level = kept;
    }
  }
  selection.model = id;
  selection.levels = levels;
};

export const setLevel = async (q: Query, selection: Selection, value: string): Promise<void> => {
  const { model, levels } = selection;
  if (levels.length === 0)
    throw new RpcError(-32602, `Model ${model} supports no thinking levels, so not "${value}"`);
  const level = levels.find((l) => l === value);
  if (level === undefined)
    throw new RpcError(
      -32602,
      `Model ${model} does not support thinking level "${value}"; supported levels: ${levels.join(", ")}`,
    );
  await q.applyFlagSettings({ effortLevel: level });
  selection.level = level;
};
