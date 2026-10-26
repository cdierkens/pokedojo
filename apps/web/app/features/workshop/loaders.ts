import type { ArchetypeDetectionProfile, FormatWindowStatus, UnmatchedBattleLogLineError, WorkspaceStoreError } from "@pokedojo/logic";
import type { BattleLog, Deck, DeckVersion, FormatWindowDoc, Game } from "@pokedojo/types";

import { FormatWindowQueries } from "@pokedojo/db";
import { formatWindowStatus, parseBattleLog, refreshGameSummary, resolveLineage, SyncedLogStore, WorkspaceStore } from "@pokedojo/logic";
import { Effect, Layer, Option } from "effect";

/**
 * Workshop read programs. Written against the `WorkspaceStore` service so
 * server loaders provide the uid-scoped Firestore layer and tests provide
 * the in-memory one. Pure reads: nothing here writes back.
 */

export interface CurrentFormatWindow {
  readonly status: FormatWindowStatus;
  readonly window: FormatWindowDoc | null;
}

export interface DeckDetail {
  readonly allDecks: readonly Deck[];
  readonly currentVersion: DeckVersion | null;
  readonly deck: Deck;
  readonly games: readonly Game[];
}

/**
 * The current Standard window is ingest-owned. A missing, malformed, or
 * unreachable document degrades to missing so it never blocks the Workshop.
 */
export const loadCurrentFormatWindow = (
  now: Date = new Date(),
): Effect.Effect<CurrentFormatWindow, never, FormatWindowQueries> =>
  Effect.gen(function* () {
    const queries = yield* FormatWindowQueries;
    const window = Option.getOrNull(yield* queries.getCurrent("standard"));
    return { status: formatWindowStatus(window, now), window };
  }).pipe(
    Effect.catchAll((error) => {
      const missing: CurrentFormatWindow = { status: "missing", window: null };
      return Effect.as(
        Effect.logWarning(`workshop: current format window unavailable: ${String(error)}`),
        missing,
      );
    }),
  );

export interface GameReview {
  readonly battleLog: BattleLog;
  readonly deck: Deck;
  readonly game: Game;
}

/** Pending synced logs; any failure reads as 0 so the count never breaks the page it decorates. */
export const countInbox = <E extends { readonly message: string }>(store: Layer.Layer<SyncedLogStore, E>): Effect.Effect<number> =>
  Effect.flatMap(SyncedLogStore, (logs) => logs.countPending).pipe(
    Effect.provide(store),
    Effect.catchAll((error) => Effect.as(Effect.logWarning(`workshop: inbox count unavailable: ${error.message}`), 0)),
  );

export const loadDecks: Effect.Effect<readonly Deck[], WorkspaceStoreError, WorkspaceStore> = Effect.gen(
  function* () {
    const store = yield* WorkspaceStore;
    return yield* store.listDecks;
  },
);

/** Deck, current version and games across its lineage; `null` when the deck is not in this workspace. */
export const loadDeckDetail = (
  deckId: string,
  profiles: readonly ArchetypeDetectionProfile[],
): Effect.Effect<DeckDetail | null, WorkspaceStoreError, WorkspaceStore> =>
  Effect.gen(function* () {
    const store = yield* WorkspaceStore;
    const deckOpt = yield* store.getDeck(deckId);
    if (Option.isNone(deckOpt)) return null;
    const deck = deckOpt.value;

    const [currentVersionOpt, allDecks] = yield* Effect.all(
      [store.getDeckVersion(deck.currentVersionId), store.listDecks],
      { concurrency: "unbounded" },
    );
    const lineage = resolveLineage(deckId, allDecks);
    const lineageDecks = lineage.decks.length === 0 ? [deck] : lineage.decks;
    const stored = (yield* Effect.all(
      lineageDecks.map((lineageDeck) => store.listGamesForDeck(lineageDeck.id)),
      { concurrency: 4 },
    )).flat();
    const games = yield* Effect.all(
      stored.map((game) => refreshIfStale(game, profiles)),
      { concurrency: 4 },
    );

    return {
      allDecks,
      currentVersion: Option.getOrNull(currentVersionOpt),
      deck,
      games,
    };
  });

/** Game with its parsed log; `null` when the game or deck is not in this workspace. */
export const loadGameReview = (
  deckId: string,
  gameId: string,
): Effect.Effect<GameReview | null, UnmatchedBattleLogLineError | WorkspaceStoreError, WorkspaceStore> =>
  Effect.gen(function* () {
    const store = yield* WorkspaceStore;
    const [gameOpt, deckOpt] = yield* Effect.all([store.getGame(gameId), store.getDeck(deckId)], {
      concurrency: "unbounded",
    });
    if (Option.isNone(gameOpt) || Option.isNone(deckOpt)) return null;

    const game = yield* refreshIfStale(gameOpt.value, []);
    const battleLog = yield* parseBattleLog(game.rawLog, {
      localPlayerName: game.localPlayerName ?? undefined,
    });
    return { battleLog, deck: deckOpt.value, game };
  });

// Only unsettled games are re-parsed: legacy rows without a detected local
// player, or ones whose outcome the parser could not yet resolve. Bounds the
// per-request parse cost to the games that can still change.
const refreshIfStale = (game: Game, profiles: readonly ArchetypeDetectionProfile[]): Effect.Effect<Game> =>
  game.localPlayerName === null || game.summary.winner === null ? refreshGameSummary(game, profiles) : Effect.succeed(game);
