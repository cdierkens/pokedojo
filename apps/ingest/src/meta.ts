import { HttpClient, HttpClientRequest } from "@effect/platform";
import { Context, Effect, Layer } from "effect";
import * as S from "effect/Schema";

import { FirestoreClient } from "./firestore-client.js";

// --- Schemas ---

export const LimitlessTournamentSchema = S.Struct({
  date: S.String,
  format: S.String,
  game: S.String,
  id: S.String,
  name: S.String,
  players: S.Number,
});

export const LimitlessDecklistCardSchema = S.Struct({
  count: S.Number,
  name: S.String,
  number: S.optional(S.String),
  set: S.optional(S.String),
});

export const LimitlessDecklistSchema = S.Struct({
  energy: S.optional(S.Array(LimitlessDecklistCardSchema)).pipe(S.withDecodingDefault(() => [])),
  pokemon: S.optional(S.Array(LimitlessDecklistCardSchema)).pipe(S.withDecodingDefault(() => [])),
  trainer: S.optional(S.Array(LimitlessDecklistCardSchema)).pipe(S.withDecodingDefault(() => [])),
});

export const LimitlessStandingSchema = S.Struct({
  deck: S.optional(S.Union(
    S.Struct({
      id: S.String,
      name: S.String,
    }),
    S.Struct({}),
    S.Null
  )),
  decklist: S.optional(S.Union(LimitlessDecklistSchema, S.Null)),
  name: S.String,
  placing: S.Union(S.Number, S.Null),
  player: S.String,
});

// --- Errors ---

export interface MetaService {
  readonly syncRecentTournaments: (days: number) => Effect.Effect<number, DbError | FetchError | ParseError, FirestoreClient | HttpClient.HttpClient>;
}

export class DbError {
  readonly _tag = "DbError";
  constructor(readonly reason: unknown) {}
}

export class FetchError {
  readonly _tag = "FetchError";
  constructor(readonly reason: unknown) {}
}

// --- Service Definition ---

export class ParseError {
  readonly _tag = "ParseError";
  constructor(readonly reason: unknown) {}
}

export const MetaService = Context.GenericTag<MetaService>("@pokedojo/MetaService");

// --- Implementation ---

export const MetaServiceLive = Layer.succeed(
  MetaService,
  MetaService.of({
    syncRecentTournaments: (days: number) =>
      Effect.gen(function* () {
        const client = yield* HttpClient.HttpClient;
        const { db } = yield* FirestoreClient;

        yield* Effect.logInfo(
          "Fetching PTCG Standard tournaments from Play Limitless...",
        );

        const request = HttpClientRequest.get("https://play.limitlesstcg.com/api/tournaments").pipe(
          HttpClientRequest.appendUrlParam("game", "PTCG"),
          HttpClientRequest.appendUrlParam("format", "STANDARD")
        );

        const response = yield* client.execute(request).pipe(
          Effect.mapError((e) => new FetchError(e))
        );

        const json = yield* response.json.pipe(
          Effect.mapError((e) => new FetchError(e))
        );

        const tournaments = yield* S.decodeUnknown(S.Array(LimitlessTournamentSchema))(json).pipe(
          Effect.mapError((e) => new ParseError(e))
        );

        // Filter by date
        const cutoff = new Date();
        cutoff.setDate(cutoff.getDate() - days);
        
        const recentTournaments = tournaments.filter(t => new Date(t.date) > cutoff);
        recentTournaments.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
        
        yield* Effect.logInfo(
          `Found ${recentTournaments.length} tournaments in the last ${days} days.`,
        );

        let totalStandings = 0;

        // Process each tournament
        yield* Effect.forEach(
          recentTournaments,
          (tournament) =>
            Effect.gen(function* () {
              yield* Effect.logInfo(
                `Processing tournament: ${tournament.name} (${tournament.date})`,
              );

              // 1. Save Tournament Metadata
              const tournamentRef = db.collection("tournaments").doc(tournament.id);
              yield* Effect.tryPromise({
                catch: (e) => new DbError(e),
                try: () => tournamentRef.set({
                  ...tournament,
                  updatedAt: new Date().toISOString(),
                }, { merge: true }),
              });

              // 2. Fetch Standings
              const standingsReq = HttpClientRequest.get(`https://play.limitlesstcg.com/api/tournaments/${tournament.id}/standings`);
              const standingsRes = yield* client.execute(standingsReq).pipe(
                Effect.mapError((e) => new FetchError(e))
              );
              const standingsJson = yield* standingsRes.json.pipe(
                Effect.mapError((e) => new FetchError(e))
              );
              const standings = yield* S.decodeUnknown(S.Array(LimitlessStandingSchema))(standingsJson).pipe(
                Effect.mapError((e) => new ParseError(e))
              );

              // 3. Sync Standings to Firestore
              // Filter out null placings and ensure we have decklists for top 32
              const topStandings = standings.filter(s => 
                s.placing !== null && 
                s.placing <= 32 && 
                s.decklist !== null && 
                s.decklist !== undefined
              );
              
              const batch = db.batch();
              for (const standing of topStandings) {
                // Standing ID: tournamentId_placing
                const standingId = `${tournament.id}_${standing.placing}`;
                const standingRef = db.collection("standings").doc(standingId);
                
                // Clean up data for Firestore (remove nulls and empty objects)
                const cleanedStanding = JSON.parse(JSON.stringify({
                  ...standing,
                  tournamentId: tournament.id,
                  updatedAt: new Date().toISOString(),
                }));

                batch.set(standingRef, cleanedStanding, { merge: true });
              }

              yield* Effect.tryPromise({
                catch: (e) => new DbError(e),
                try: () => batch.commit(),
              });

              totalStandings += topStandings.length;
              yield* Effect.logInfo(
                `Synced ${topStandings.length} standings for ${tournament.name}`,
              );
            }),
          { concurrency: 2 } // Be polite to Limitless API
        );

        return totalStandings;
      }),
  })
);
