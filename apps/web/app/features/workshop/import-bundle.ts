import type {
  DeckVersionMigrationError,
  FormatNotAllowedError,
  InvalidRulesetError,
  SyncedLogImportResult,
  SyncedLogStoreError,
  WorkspaceStoreError,
} from "@pokedojo/logic";
import type { ParseResult } from "effect";

import { battleLogKey } from "@pokedojo/db";
import { migrateDeckVersion, SyncedLogStore, validateStoredDeckMetadata, WorkspaceStore } from "@pokedojo/logic";
import { DeckReadSchema, DeckSchema, GameSchema } from "@pokedojo/types";
import { Data, Effect, Schema } from "effect";

export type ImportBundleError =
  | DeckVersionMigrationError
  | FormatNotAllowedError
  | InvalidRulesetError
  | ParseResult.ParseError
  | SyncedLogStoreError
  | WorkspaceStoreError;

/** The uploaded backup was not JSON. */
export class BundleSyntaxError extends Data.TaggedError("BundleSyntaxError")<{
  readonly message: string;
}> {}

const BundleBase = {
  exportedAt: Schema.Number,
  games: Schema.Array(GameSchema),
  versions: Schema.Array(Schema.Unknown),
} as const;

export const ExportBundleV3 = Schema.Struct({
  ...BundleBase,
  decks: Schema.Array(DeckSchema),
  version: Schema.Literal(3),
});

export const ExportBundleV2 = Schema.Struct({
  ...BundleBase,
  decks: Schema.Array(DeckReadSchema),
  version: Schema.Literal(2),
});

/** v3 is strict; v2 normalises the old deck `format` enum on read. */
export const ExportBundle = Schema.Union(ExportBundleV3, ExportBundleV2);

export type ExportBundleT = Schema.Schema.Type<typeof ExportBundle>;

export interface ImportSummary {
  readonly decks: number;
  /** Games skipped because their log is already another Game in the workspace. */
  readonly duplicates: number;
  readonly games: number;
  /** Games skipped because their deck is in neither the bundle nor the workspace. */
  readonly orphaned: number;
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
 * saves everything through the WorkspaceStore. Each Game is written together
 * with its Synced log record, so a tracker post of the same log stays out of
 * the Inbox; Games go oldest first, and a Game whose log is already another
 * Game, or whose deck is missing, is skipped. Fails
 * explicitly when a version is malformed (migration is all-or-nothing).
 */
export function importBundleEffect(
  raw: unknown,
): Effect.Effect<ImportSummary, ImportBundleError, SyncedLogStore | WorkspaceStore> {
  return Effect.gen(function* () {
    const bundle = yield* Schema.decodeUnknown(ExportBundle)(raw);
    const decks = yield* Effect.all(
      bundle.decks.map((deck) =>
        Effect.map(validateStoredDeckMetadata(deck), (metadata) => ({
          ...deck,
          ...metadata,
        })),
      ),
      { concurrency: "unbounded" },
    );
    const versions = yield* Effect.all(
      bundle.versions.map((version) => migrateDeckVersion(version)),
    );
    const store = yield* WorkspaceStore;
    const logs = yield* SyncedLogStore;
    for (const deck of decks) {
      yield* store.saveDeck(deck);
    }
    for (const version of versions) {
      yield* store.saveDeckVersion(version);
    }
    const outcomes = { "deck-missing": 0, duplicate: 0, imported: 0 } satisfies Record<SyncedLogImportResult, number>;
    // Oldest first (id breaks ties), so a log carried twice keeps its oldest Game, as the backfill does.
    const games = [...bundle.games].sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
    for (const game of games) {
      outcomes[yield* logs.importAssign(battleLogKey(game.rawLog), game)] += 1;
    }
    return {
      decks: decks.length,
      duplicates: outcomes.duplicate,
      games: outcomes.imported,
      orphaned: outcomes["deck-missing"],
      versions: versions.length,
    };
  });
}