/**
 * DecklistSourceLive — Firestore-backed implementation of DecklistSource.
 *
 * Queries the `standings` collection to find player decklists by:
 * 1. tournamentId (from video metadata)
 * 2. Player name fuzzy matching (case-insensitive, ignores country suffixes like "[US]")
 *
 * Standings doc structure:
 * - Doc ID: `{tournamentId}_{division}_{placing}`
 * - Fields: name, division, placing, tournamentId, decklist
 * - decklist: { pokemon: [{name, set, number, count}], trainer: [...], energy: [...] }
 */
import { Context, Effect, Layer } from "effect";

import type { DecklistCard, DecklistSourceApi } from "./context-resolver.js";

import { DecklistNotFoundError, DecklistSource } from "./context-resolver.js";
import {
  nameMatches,
  normalizeTournamentId,
} from "./player-matching.js";

// ---------------------------------------------------------------------------
// Firestore dependency (injected so tests can mock)
// ---------------------------------------------------------------------------

export interface FirestoreClientApi {
  readonly queryStandings: (options: {
    readonly division: string;
    readonly tournamentId: string;
  }) => Effect.Effect<readonly StandingDoc[], FirestoreQueryError>;
}

export interface RawDecklistCard {
  readonly count: number;
  readonly name: string;
  readonly number: string;
  readonly set: string;
}

export interface StandingDoc {
  readonly decklist: null | {
    readonly energy: readonly RawDecklistCard[];
    readonly pokemon: readonly RawDecklistCard[];
    readonly trainer: readonly RawDecklistCard[];
  };
  readonly division: string;
  readonly name: string;
  readonly placing: number;
  readonly tournamentId: string;
}

export class FirestoreClient extends Context.Tag("FirestoreClient")<
  FirestoreClient,
  FirestoreClientApi
>() {}

export class FirestoreQueryError extends Error {
  readonly _tag = "FirestoreQueryError";
  constructor(message: string, readonly cause?: unknown) {
    super(message);
  }
}

// ---------------------------------------------------------------------------
// Convert raw Firestore decklist to DecklistCard[]
// ---------------------------------------------------------------------------

function rawToDecklistCards(raw: readonly RawDecklistCard[]): readonly DecklistCard[] {
  return raw.map((card) => ({
    cardId: `${card.set}-${card.number}`,
    count: card.count,
    name: card.name,
    set: card.set,
  }));
}

function standingToDeck(standing: StandingDoc): readonly DecklistCard[] {
  if (!standing.decklist) return [];
  const { energy, pokemon, trainer } = standing.decklist;
  return [
    ...rawToDecklistCards(pokemon),
    ...rawToDecklistCards(trainer),
    ...rawToDecklistCards(energy),
  ];
}

// ---------------------------------------------------------------------------
// Live Layer
// ---------------------------------------------------------------------------

export const DecklistSourceLive: Layer.Layer<DecklistSource, never, FirestoreClient> =
  Layer.effect(
    DecklistSource,
    Effect.gen(function* () {
      const firestore = yield* FirestoreClient;

      const fetchDecklists: DecklistSourceApi["fetchDecklists"] = (options) =>
        Effect.gen(function* () {
          const tournamentId = normalizeTournamentId(options.tournamentId);

          const standings = yield* Effect.mapError(
            firestore.queryStandings({ division: "masters", tournamentId }),
            (err) =>
              new DecklistNotFoundError({
                message: `Firestore query failed: ${err.message}`,
                tournamentId: options.tournamentId,
              }),
          );

          // Find player 1
          const player1Standing = standings.find((s) => nameMatches(s.name, options.player1));
          if (!player1Standing) {
            return yield* Effect.fail(
              new DecklistNotFoundError({
                message: `Player "${options.player1}" not found in tournament ${options.tournamentId} standings`,
                player: options.player1,
                tournamentId: options.tournamentId,
              }),
            );
          }

          // Find player 2
          const player2Standing = standings.find((s) => nameMatches(s.name, options.player2));
          if (!player2Standing) {
            return yield* Effect.fail(
              new DecklistNotFoundError({
                message: `Player "${options.player2}" not found in tournament ${options.tournamentId} standings`,
                player: options.player2,
                tournamentId: options.tournamentId,
              }),
            );
          }

          // Check both have decklists
          if (!player1Standing.decklist) {
            return yield* Effect.fail(
              new DecklistNotFoundError({
                message: `Player "${options.player1}" has no decklist in standings`,
                player: options.player1,
                tournamentId: options.tournamentId,
              }),
            );
          }
          if (!player2Standing.decklist) {
            return yield* Effect.fail(
              new DecklistNotFoundError({
                message: `Player "${options.player2}" has no decklist in standings`,
                player: options.player2,
                tournamentId: options.tournamentId,
              }),
            );
          }

          const deckA = standingToDeck(player1Standing);
          const deckB = standingToDeck(player2Standing);

          yield* Effect.logInfo(
            `Resolved decklists: ${options.player1} (${deckA.length} cards) vs ${options.player2} (${deckB.length} cards)`,
          );

          return { deckA, deckB };
        });

      return { fetchDecklists } satisfies DecklistSourceApi;
    }),
  );

// ---------------------------------------------------------------------------
// Firestore Client Live (actual @google-cloud/firestore)
// ---------------------------------------------------------------------------

export const FirestoreClientLive: Layer.Layer<FirestoreClient> = Layer.succeed(
  FirestoreClient,
  {
    queryStandings: (options) =>
      Effect.tryPromise({
        catch: (e) => new FirestoreQueryError(`Failed to query standings: ${e}`, e),
        try: async () => {
          const { Firestore } = await import("@google-cloud/firestore");
          const db = new Firestore();

          const snap = await db
            .collection("standings")
            .where("tournamentId", "==", options.tournamentId)
            .where("division", "==", options.division)
            .get();

          return snap.docs.map((doc) => {
            const data = doc.data();
            return {
              decklist: data.decklist ?? null,
              division: String(data.division ?? ""),
              name: String(data.name ?? ""),
              placing: Number(data.placing ?? 0),
              tournamentId: String(data.tournamentId ?? ""),
            } satisfies StandingDoc;
          });
        },
      }),
  },
);
