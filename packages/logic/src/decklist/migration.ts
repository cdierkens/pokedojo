import type { DeckVersion } from "@pokedojo/types";

import { DeckVersionSchema } from "@pokedojo/types";
import { Data, Effect, Schema } from "effect";

import { parseDecklist } from "./parser.js";
import { toDecklist } from "./serialize.js";

const decodeDeckVersion = Schema.decodeUnknown(DeckVersionSchema, {
  onExcessProperty: "ignore",
});

export class DeckVersionMigrationError extends Data.TaggedError(
  "DeckVersionMigrationError",
)<{
  readonly cause?: unknown;
  readonly message: string;
}> {}

/**
 * Lazy migration for deck versions. Accepts either the current shape
 * ({ decklist }) or the legacy text-only shape ({ decklistText }); parses the
 * text into a structured decklist when structure is absent. Fails explicitly
 * when neither is present or the data is malformed.
 */
export function migrateDeckVersion(
  raw: unknown,
): Effect.Effect<DeckVersion, DeckVersionMigrationError> {
  return Effect.gen(function* () {
    const record = toRecord(raw);
    if (record === null) {
      return yield* Effect.fail(
        new DeckVersionMigrationError({ message: "Deck version is not an object." }),
      );
    }

    if (typeof record.decklist === "object" && record.decklist !== null) {
      return yield* decodeDeckVersion(record).pipe(
        Effect.mapError((cause) =>
          new DeckVersionMigrationError({ cause, message: "Failed to decode deck version." }),
        ),
      );
    }

    const text = typeof record.decklistText === "string" ? record.decklistText : null;
    if (text === null) {
      return yield* Effect.fail(
        new DeckVersionMigrationError({
          message: "Deck version has no decklist and no parseable decklistText.",
        }),
      );
    }

    const parsed = parseDecklist(text);
    const firstError = parsed.errors[0];
    if (firstError !== undefined) {
      return yield* Effect.fail(
        new DeckVersionMigrationError({
          cause: parsed.errors,
          message: `Line ${firstError.line}: ${firstError.message} (${firstError.rawLine})`,
        }),
      );
    }

    const decklist = toDecklist(parsed);
    return yield* decodeDeckVersion({ ...record, decklist }).pipe(
      Effect.mapError((cause) =>
        new DeckVersionMigrationError({
          cause,
          message: "Failed to decode migrated deck version.",
        }),
      ),
    );
  });
}

function toRecord(value: unknown): null | Record<string, unknown> {
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    // eslint-disable-next-line @typescript-eslint/consistent-type-assertions -- boundary narrowing from unknown object
    return value as Record<string, unknown>;
  }
  return null;
}
