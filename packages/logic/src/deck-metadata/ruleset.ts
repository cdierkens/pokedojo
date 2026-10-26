import type { RulesetRef } from "@pokedojo/types";

import { isKnownRulesetId, KNOWN_RULESET_LABELS } from "@pokedojo/types";
import { Effect } from "effect";

import { InvalidRulesetError } from "./errors.js";

export const OPEN_RULESET_ID_PATTERN = /^[a-z0-9][a-z0-9:_-]*$/;

export interface RulesetWriteInput {
  readonly id: string;
  readonly label?: null | string;
}

/**
 * Write-side ruleset normalization. Known ids canonicalize; open ids are
 * trimmed, lowercased, shape-checked, and require a non-empty display label.
 */
export const normalizeRulesetForWrite = (
  input: RulesetWriteInput,
): Effect.Effect<RulesetRef, InvalidRulesetError> => {
  const trimmed = input.id.trim();
  if (trimmed === "") {
    return Effect.fail(
      new InvalidRulesetError({
        field: "rulesetId",
        message: "Choose a ruleset.",
        reason: "id",
        value: trimmed,
      }),
    );
  }

  const normalizedId = trimmed.toLowerCase();
  if (isKnownRulesetId(normalizedId)) {
    return Effect.succeed({ id: normalizedId, label: KNOWN_RULESET_LABELS[normalizedId] });
  }

  if (!OPEN_RULESET_ID_PATTERN.test(normalizedId)) {
    return Effect.fail(
      new InvalidRulesetError({
        field: "rulesetId",
        message: "Use lowercase letters, numbers, colons, underscores, or hyphens; start with a letter or number.",
        reason: "id",
        value: trimmed,
      }),
    );
  }

  const label = input.label?.trim() ?? "";
  if (label === "") {
    return Effect.fail(
      new InvalidRulesetError({
        field: "rulesetLabel",
        message: "Give this ruleset a display name.",
        reason: "label",
        value: trimmed,
      }),
    );
  }

  return Effect.succeed({ id: normalizedId, label });
};
