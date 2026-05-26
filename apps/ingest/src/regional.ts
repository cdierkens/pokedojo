import { HttpClient, HttpClientRequest } from "@effect/platform";
import { Array as A, Context, Effect, Layer, Schedule } from "effect";
import * as S from "effect/Schema";

import { FirestoreClient } from "./firestore-client.js";
import { PokedataRegionalSchema } from "./schemas.js";

// --- Errors ---

export interface RegionalService {
  readonly syncRegionals: (eventIds: string[]) => Effect.Effect<number, DbError | FetchError | ParseError, FirestoreClient | HttpClient.HttpClient>;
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

export const RegionalService = Context.GenericTag<RegionalService>("@pokedojo/RegionalService");

// --- Implementation ---

const DIVISIONS = ["masters", "seniors", "juniors"] as const;

const BASE_URL = "https://pokedata.ovh/standings";

export const RegionalServiceLive = Layer.succeed(
  RegionalService,
  RegionalService.of({
    syncRegionals: (eventIds: string[]) =>
      Effect.gen(function* () {
        const client = yield* HttpClient.HttpClient;
        const { db } = yield* FirestoreClient;

        let totalStandings = 0;

        for (const eventId of eventIds) {
          const paddedId = eventId.padStart(7, "0");
          yield* Effect.logInfo(`\nSyncing Regional event ${paddedId}...`);

          // 1. Save Tournament Metadata
          const tournamentRef = db.collection("tournaments").doc(paddedId);
          yield* Effect.tryPromise({
            catch: (e) => new DbError(e),
            try: () => tournamentRef.set({
              id: paddedId,
              source: "pokedata.ovh",
              syncedAt: new Date().toISOString(),
            }, { merge: true }),
          });

          // 2. Fetch each division
          for (const division of DIVISIONS) {
            const divisionCapitalized = division.charAt(0).toUpperCase() + division.slice(1);
            const url = `${BASE_URL}/${paddedId}/${division}/${paddedId}_${divisionCapitalized}.json?`;
            yield* Effect.logInfo(`  Fetching ${division} division...`);

            const request = HttpClientRequest.get(url);
            const response = yield* client.execute(request).pipe(
              Effect.retry({
                schedule: Schedule.exponential("200 millis"),
                times: 3,
              }),
              Effect.mapError((e) => new FetchError(e))
            );

            // Skip if division doesn't exist (404)
            if (response.status === 404) {
              yield* Effect.logInfo(
                `  No ${division} standings found, skipping.`,
              );
              continue;
            }

            const json = yield* response.json.pipe(
              Effect.mapError((e) => new FetchError(e))
            );

            const standings = yield* S.decodeUnknown(PokedataRegionalSchema)(json).pipe(
              Effect.mapError((e) => new ParseError(e))
            );

            if (standings.length === 0) {
              yield* Effect.logInfo(
                `  No ${division} standings found, skipping.`,
              );
              continue;
            }

            yield* Effect.logInfo(
              `  Found ${standings.length} ${division} players.`,
            );

            // 3. Batch write to Firestore
            const BATCH_SIZE = 500;
            const batches = A.chunksOf(standings, BATCH_SIZE);

            yield* Effect.forEach(
              batches,
              (chunk, batchIndex) =>
                Effect.gen(function* () {
                  const batch = db.batch();

                  for (const standing of chunk) {
                    const standingId = `${paddedId}_${division}_${standing.placing}`;
                    const standingRef = db.collection("standings").doc(standingId);

                    const docData: Record<string, unknown> = {
                       
                      decklist: standing.decklist || null,
                      division,
                      drop: standing.drop,
                      name: standing.name,
                      placing: standing.placing,
                      record: standing.record,
                       
                      resistances: standing.resistances || null,
                      rounds: standing.rounds,
                      source: "pokedata.ovh",
                      syncedAt: new Date().toISOString(),
                      tournamentId: paddedId,
                    };

                    batch.set(standingRef, docData, { merge: true });
                  }

                  yield* Effect.tryPromise({
                    catch: (e) => new DbError(e),
                    try: () => batch.commit(),
                  });

                  yield* Effect.logInfo(
                    `  Synced ${division} batch ${batchIndex + 1} of ${batches.length}...`,
                  );
                }),
              { concurrency: 1 }
            );

            totalStandings += standings.length;
          }
        }

        return totalStandings;
      }),
  })
);
