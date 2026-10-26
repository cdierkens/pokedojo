import type { Deck, FormatWindowDoc } from "@pokedojo/types";

import { isKnownRulesetId } from "@pokedojo/types";
import { Effect } from "effect";

import type { DeckMetadata } from "./create.js";
import type { RulesetWriteInput } from "./ruleset.js";

import { FormatNotAllowedError, InvalidFormatWindowError, InvalidRulesetError } from "./errors.js";
import { parseCustomFormatLabel } from "./format-label.js";
import { normalizeRulesetForWrite } from "./ruleset.js";

export interface EditDeckMetadataInput {
  readonly currentWindow: FormatWindowDoc | null;
  readonly deck: Deck;
  readonly format: string;
  readonly ruleset: RulesetWriteInput;
}

/**
 * Resolve the metadata an edit should persist. A ruleset change to a known
 * non-Standard value clears a stale window; an unchanged known non-Standard
 * deck rejects a supplied window. Existing and current windows stay opaque.
 */
export const resolveEditDeckMetadata = (
  input: EditDeckMetadataInput,
): Effect.Effect<
  DeckMetadata,
  FormatNotAllowedError | InvalidFormatWindowError | InvalidRulesetError
> =>
  Effect.gen(function* () {
    const ruleset = yield* normalizeRulesetForWrite(input.ruleset);
    const rulesetChanged = ruleset.id !== input.deck.ruleset.id.toLowerCase();
    const format = input.format.trim();
    const knownNonStandard = isKnownRulesetId(ruleset.id) && ruleset.id !== "standard";

    if (knownNonStandard) {
      if (!rulesetChanged && format !== "") {
        return yield* new FormatNotAllowedError({
          field: "format",
          format,
          message: `${ruleset.label ?? ruleset.id} decks cannot carry a set window.`,
          ruleset,
        });
      }
      return { format: null, ruleset };
    }

    if (format === "") return { format: null, ruleset };
    if (format === input.currentWindow?.label || format === input.deck.format) {
      return { format, ruleset };
    }
    return { format: yield* parseCustomFormatLabel(format), ruleset };
  });
