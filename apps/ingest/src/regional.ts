import { Effect, Context, Layer, Schedule, Array as A } from "effect";
import * as S from "effect/Schema";
import { HttpClient, HttpClientRequest } from "@effect/platform";
import { db } from "@pokedojo/db";
import { PokedataRegionalSchema } from "./schemas.js";

// --- Errors ---

export class FetchError {
  readonly _tag = "FetchError";
  constructor(readonly reason: unknown) {}
}

export class ParseError {
  readonly _tag = "ParseError";
  constructor(readonly reason: unknown) {}
}

export class DbError {
  readonly _tag = "DbError";
  constructor(readonly reason: unknown) {}
}

// --- Service Definition ---

export interface RegionalService {
  readonly syncRegionals: (eventIds: string[]) => Effect.Effect<number, FetchError | ParseError | DbError, HttpClient.HttpClient>;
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

        let totalStandings = 0;

        for (const eventId of eventIds) {
          const paddedId = eventId.padStart(7, "0");
          console.log(`\nSyncing Regional event ${paddedId}...`);

          // 1. Save Tournament Metadata
          const tournamentRef = db.collection("tournaments").doc(paddedId);
          yield* Effect.tryPromise({
            try: () => tournamentRef.set({
              id: paddedId,
              source: "pokedata.ovh",
              syncedAt: new Date().toISOString(),
            }, { merge: true }),
            catch: (e) => new DbError(e),
          });

          // 2. Fetch each division
          for (const division of DIVISIONS) {
            const divisionCapitalized = division.charAt(0).toUpperCase() + division.slice(1);
            const url = `${BASE_URL}/${paddedId}/${division}/${paddedId}_${divisionCapitalized}.json?`;
            console.log(`  Fetching ${division} division...`);

            const request = HttpClientRequest.get(url);
            const response = yield* client.execute(request).pipe(
              Effect.retry({
                times: 3,
                schedule: Schedule.exponential("200 millis"),
              }),
              Effect.mapError((e) => new FetchError(e))
            );

            // Skip if division doesn't exist (404)
            if (response.status === 404) {
              console.log(`  No ${division} standings found, skipping.`);
              continue;
            }

            const json = yield* response.json.pipe(
              Effect.mapError((e) => new FetchError(e))
            );

            const standings = yield* S.decodeUnknown(PokedataRegionalSchema)(json).pipe(
              Effect.mapError((e) => new ParseError(e))
            );

            if (standings.length === 0) {
              console.log(`  No ${division} standings found, skipping.`);
              continue;
            }

            console.log(`  Found ${standings.length} ${division} players.`);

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
                      tournamentId: paddedId,
                      division,
                      source: "pokedata.ovh",
                      name: standing.name,
                      placing: standing.placing,
                      record: standing.record,
                      resistances: standing.resistances || null,
                      decklist: standing.decklist || null,
                      drop: standing.drop,
                      rounds: standing.rounds,
                      syncedAt: new Date().toISOString(),
                    };

                    batch.set(standingRef, docData, { merge: true });
                  }

                  yield* Effect.tryPromise({
                    try: () => batch.commit(),
                    catch: (e) => new DbError(e),
                  });

                  console.log(`  Synced ${division} batch ${batchIndex + 1} of ${batches.length}...`);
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
