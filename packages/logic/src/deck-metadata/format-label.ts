import { parseFormatLabel } from "@dierkens.dev/ptcg-decklist-tools";
import { Effect } from "effect";

import { normalizeFormatLabel } from "../ruleset/ruleset.js";
import { InvalidFormatWindowError } from "./errors.js";

/**
 * Validate a custom window through the decklist-tools catalog. The current
 * window and a deck's existing stored window bypass this and stay opaque.
 */
export const parseCustomFormatLabel = (
  input: string,
): Effect.Effect<string, InvalidFormatWindowError> => {
  const trimmed = input.trim();
  const parsed = parseFormatLabel(trimmed);
  if (!parsed.ok) {
    return Effect.fail(
      new InvalidFormatWindowError({
        field: "format",
        input: trimmed,
        message: parsed.error.message,
        reason: parsed.error.code,
      }),
    );
  }

  const label = normalizeFormatLabel(parsed.value.label);
  if (label === null) {
    return Effect.fail(
      new InvalidFormatWindowError({
        field: "format",
        input: trimmed,
        message: "That window label is not a storable BASE-LATEST label.",
        reason: "invalid-label",
      }),
    );
  }

  return Effect.succeed(label);
};
