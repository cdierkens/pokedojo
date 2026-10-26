import type { RulesetRef } from "@pokedojo/types";

import { isKnownRulesetId, KNOWN_RULESET_LABELS } from "@pokedojo/types";
import { Effect } from "effect";

import { InvalidRulesetError } from "./errors.js";

export const OPEN_RULESET_ID_PATTERN = /^[a-z0-9][a-z0-9:_-]*$/;

const MAX_OPEN_RULESET_ID_LENGTH = 64;
const MAX_OPEN_RULESET_LABEL_LENGTH = 120;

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

  if (!OPEN_RULESET_ID_PATTERN.test(normalizedId) || normalizedId.length > MAX_OPEN_RULESET_ID_LENGTH) {
    return Effect.fail(
      new InvalidRulesetError({
        field: "rulesetId",
        message: "Use at most 64 lowercase letters, numbers, colons, underscores, or hyphens; start with a letter or number.",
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
  if (label.length > MAX_OPEN_RULESET_LABEL_LENGTH) {
    return Effect.fail(
      new InvalidRulesetError({
        field: "rulesetLabel",
        message: "Use a display name of 120 characters or fewer.",
        reason: "label",
        value: trimmed,
      }),
    );
  }

  return Effect.succeed({ id: normalizedId, label });
};
