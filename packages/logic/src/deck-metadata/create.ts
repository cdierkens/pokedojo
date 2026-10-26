import type { FormatWindowDoc, RulesetRef } from "@pokedojo/types";

import { isKnownRulesetId } from "@pokedojo/types";
import { Effect } from "effect";

import type { RulesetWriteInput } from "./ruleset.js";

import { FormatNotAllowedError, InvalidFormatWindowError, InvalidRulesetError } from "./errors.js";
import { parseCustomFormatLabel } from "./format-label.js";
import { normalizeRulesetForWrite } from "./ruleset.js";

export interface CreateDeckMetadataInput {
  readonly currentWindow: FormatWindowDoc | null;
  /** An existing stored window for edits; always opaque. */
  readonly existingFormat?: null | string;
  /** `undefined` means the field was absent; `null` or `""` means explicit not-set. */
  readonly format: null | string | undefined;
  readonly ruleset: RulesetWriteInput;
}

export interface DeckMetadata {
  readonly format: null | string;
  readonly ruleset: RulesetRef;
}

/**
 * Resolve the metadata a create (or import) write should persist.
 * Current-window and existing-window labels are opaque; only new custom
 * windows go through decklist-tools.
 */
export const resolveCreateDeckMetadata = (
  input: CreateDeckMetadataInput,
): Effect.Effect<
  DeckMetadata,
  FormatNotAllowedError | InvalidFormatWindowError | InvalidRulesetError
> =>
  Effect.gen(function* () {
    const ruleset = yield* normalizeRulesetForWrite(input.ruleset);
    const format = input.format?.trim() ?? "";
    const knownNonStandard = isKnownRulesetId(ruleset.id) && ruleset.id !== "standard";

    if (knownNonStandard) {
      if (format !== "") {
        return yield* new FormatNotAllowedError({
          field: "format",
          format,
          message: `${ruleset.label ?? ruleset.id} decks cannot carry a set window.`,
          ruleset,
        });
      }
      return { format: null, ruleset };
    }

    if (format === "") {
      if (ruleset.id === "standard" && input.format === undefined) {
        return { format: input.currentWindow?.label ?? null, ruleset };
      }
      return { format: null, ruleset };
    }

    if (format === input.currentWindow?.label || format === input.existingFormat) {
      return { format, ruleset };
    }

    return { format: yield* parseCustomFormatLabel(format), ruleset };
  });
