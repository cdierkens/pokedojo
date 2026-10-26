import type { Deck } from "@pokedojo/types";

import { isKnownRulesetId } from "@pokedojo/types";
import { Effect } from "effect";

import type { DeckMetadata } from "./create.js";

import { FormatNotAllowedError, InvalidRulesetError } from "./errors.js";
import { normalizeRulesetForWrite } from "./ruleset.js";

/**
 * Validate a deck that already has the current shape (v3 backup). Normalizes
 * open rulesets and rejects a window on a known non-Standard ruleset.
 */
export const validateStoredDeckMetadata = (
  deck: Pick<Deck, "format" | "ruleset">,
): Effect.Effect<DeckMetadata, FormatNotAllowedError | InvalidRulesetError> =>
  Effect.gen(function* () {
    const ruleset = yield* normalizeRulesetForWrite(deck.ruleset);
    if (deck.format !== null && isKnownRulesetId(ruleset.id) && ruleset.id !== "standard") {
      return yield* new FormatNotAllowedError({
        field: "format",
        format: deck.format,
        message: `${ruleset.label ?? ruleset.id} decks cannot carry a set window.`,
        ruleset,
      });
    }
    return { format: deck.format, ruleset };
  });
