import type { DeckVersionMigrationError, SyncedLogStoreError, WorkspaceStoreError } from "@pokedojo/logic";
import type { ParseResult } from "effect";

import { battleLogKey } from "@pokedojo/db";
import { migrateDeckVersion, SyncedLogStore, WorkspaceStore } from "@pokedojo/logic";
import { DeckSchema, GameSchema } from "@pokedojo/types";
import { Data, Effect, Schema } from "effect";

export type ImportBundleError =
  | DeckVersionMigrationError
  | ParseResult.ParseError
  | SyncedLogStoreError
  | WorkspaceStoreError;

/** The uploaded backup was not JSON. */
export class BundleSyntaxError extends Data.TaggedError("BundleSyntaxError")<{
  readonly message: string;
}> {}

export const ExportBundle = Schema.Struct({
  decks: Schema.Array(DeckSchema),
  exportedAt: Schema.Number,
  games: Schema.Array(GameSchema),
  version: Schema.Literal(2),
  versions: Schema.Array(Schema.Unknown),
});

export type ExportBundleT = Schema.Schema.Type<typeof ExportBundle>;

export interface ImportSummary {
  readonly decks: number;
  readonly games: number;
  readonly versions: number;
}

/** Parse the uploaded backup text; a `SyntaxError` means it was not JSON. */
export const parseBundleJson = (text: string): Effect.Effect<unknown, BundleSyntaxError> =>
  Effect.try({
    catch: (cause) => new BundleSyntaxError({ message: cause instanceof Error ? cause.message : "invalid JSON" }),
    try: (): unknown => JSON.parse(text),
  });

/**
 * Import a workshop backup bundle. Decodes the bundle, lazily migrates any
 * legacy text-only versions (decklistText) to the structured decklist, and
 * saves everything through the WorkspaceStore. Each imported Game gets a Synced
 * log record, so a tracker post of the same log stays out of the Inbox. Fails
 * explicitly when a version is malformed (migration is all-or-nothing).
 */
export function importBundleEffect(
  raw: unknown,
): Effect.Effect<ImportSummary, ImportBundleError, SyncedLogStore | WorkspaceStore> {
  return Effect.gen(function* () {
    const bundle = yield* Schema.decodeUnknown(ExportBundle)(raw);
    const versions = yield* Effect.all(
      bundle.versions.map((version) => migrateDeckVersion(version)),
    );
    yield* Effect.gen(function* () {
      const store = yield* WorkspaceStore;
      const logs = yield* SyncedLogStore;
      for (const deck of bundle.decks) {
        yield* store.saveDeck(deck);
      }
      for (const version of versions) {
        yield* store.saveDeckVersion(version);
      }
      for (const game of bundle.games) {
        yield* store.saveGame(game);
        yield* logs.recordExistingGame(battleLogKey(game.rawLog), game);
      }
    });
    return {
      decks: bundle.decks.length,
      games: bundle.games.length,
      versions: versions.length,
    };
  });
}