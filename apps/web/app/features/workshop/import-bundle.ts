import { WorkspaceStore } from "@pokedojo/logic";
import { migrateDeckVersion } from "@pokedojo/logic";
import { DeckSchema, GameSchema } from "@pokedojo/types";
import { Effect, Schema } from "effect";

export const ExportBundle = Schema.Struct({
  decks: Schema.Array(DeckSchema),
  exportedAt: Schema.Number,
  games: Schema.Array(GameSchema),
  version: Schema.Literal(2),
  versions: Schema.Array(Schema.Unknown),
});

export type ExportBundleT = Schema.Schema.Type<typeof ExportBundle>;

/**
 * Import a workshop backup bundle. Decodes the bundle, lazily migrates any
 * legacy text-only versions (decklistText) to the structured decklist, and
 * saves everything through the WorkspaceStore. Fails explicitly when a version
 * is malformed (migration is all-or-nothing).
 */
export function importBundleEffect(raw: unknown) {
  return Effect.gen(function* () {
    const bundle = yield* Schema.decodeUnknown(ExportBundle)(raw);
    const versions = yield* Effect.all(
      bundle.versions.map((version) => migrateDeckVersion(version)),
    );
    yield* Effect.gen(function* () {
      const store = yield* WorkspaceStore;
      for (const deck of bundle.decks) {
        yield* store.saveDeck(deck);
      }
      for (const version of versions) {
        yield* store.saveDeckVersion(version);
      }
      for (const game of bundle.games) {
        yield* store.saveGame(game);
      }
    });
    return {
      decks: bundle.decks.length,
      games: bundle.games.length,
      versions: versions.length,
    };
  });
}