import { HttpClient, HttpClientRequest } from "@effect/platform";
import { Array as A, Context, Effect, Layer, Option, Schedule } from "effect";
import * as S from "effect/Schema";

import { FirestoreClient } from "./firestore-client.js";
import { PokeDojoCard, TcgDexCard, TcgDexCardSchema } from "./schemas.js";

// --- Errors ---

export interface RegistryService {
  readonly syncStandardCards: () => Effect.Effect<number, DbError | FetchError | ParseError, FirestoreClient | HttpClient.HttpClient>;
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

export const RegistryService = Context.GenericTag<RegistryService>("@pokedojo/RegistryService");

// --- Implementation ---

const CardSummarySchema = S.Struct({
  id: S.String,
});

const CardListSchema = S.Array(CardSummarySchema);

export const RegistryServiceLive = Layer.succeed(
  RegistryService,
  RegistryService.of({
    syncStandardCards: () =>
      Effect.gen(function* () {
        const client = yield* HttpClient.HttpClient;
        const { db } = yield* FirestoreClient;

        // 1. Fetch IDs for Standard legal cards (Regulation Marks H, I, J)
        const marks = ["H", "I", "J"];
        yield* Effect.logInfo(
          `Fetching card IDs for regulation marks: ${marks.join(", ")}`,
        );

        const allCardIds = yield* Effect.forEach(
          marks,
          (mark) =>
            Effect.gen(function* () {
              const request = HttpClientRequest.get(`https://api.tcgdex.net/v2/en/cards`).pipe(
                HttpClientRequest.appendUrlParam("regulationMark", mark)
              );
              const response = yield* client.execute(request).pipe(
                Effect.mapError((e) => new FetchError(e))
              );
              const json = yield* response.json.pipe(
                Effect.mapError((e) => new FetchError(e))
              );
              const summaries = yield* S.decodeUnknown(CardListSchema)(json).pipe(
                Effect.mapError((e) => new ParseError(e))
              );
              return summaries.map((s) => s.id);
            }),
          { concurrency: "inherit" }
        ).pipe(
          Effect.map(A.flatten),
          Effect.map((ids) => Array.from(new Set(ids)))
        );

        yield* Effect.logInfo(
          `Found ${allCardIds.length} unique Standard-legal card IDs.`,
        );

        // 2. Fetch full metadata for each card with concurrency
        yield* Effect.logInfo(
          "Fetching full card metadata (this may take a while)...",
        );

        const results = yield* Effect.forEach(
          allCardIds,
          (id) =>
            Effect.gen(function* () {
              const req = HttpClientRequest.get(`https://api.tcgdex.net/v2/en/cards/${id}`);
              const res = yield* client.execute(req).pipe(
                Effect.mapError((e) => new FetchError(e))
              );
              const json = yield* res.json.pipe(
                Effect.mapError((e) => new FetchError(e))
              );
              return yield* S.decodeUnknown(TcgDexCardSchema)(json).pipe(
                Effect.mapError((e) => new ParseError(e))
              );
            }).pipe(
              Effect.retry({
                schedule: Schedule.exponential("100 millis"),
                times: 3,
              }),
              Effect.either
            ),
          { concurrency: 10 }
        );

        const validCards: TcgDexCard[] = A.filterMap(results, (e) =>
          e._tag === "Right" ? Option.some(e.right) : Option.none()
        );
        
        yield* Effect.logInfo(
          `Successfully fetched ${validCards.length} cards. Syncing to Firestore...`,
        );

        // 3. Batch processing for Firestore using Array.chunksOf
        const BATCH_SIZE = 500;
        const batches = A.chunksOf(validCards, BATCH_SIZE);

        yield* Effect.forEach(
          batches,
          (chunk, index) =>
            Effect.gen(function* () {
              const batch = db.batch();

              for (const card of chunk) {
                const cardRef = db.collection("cards").doc(card.id);

                const cardData: PokeDojoCard = {
                  id: card.id,
                  name: card.name,
                  subtypes: card.stage ? [card.stage] : [],
                  supertype: card.category,
                  ...(card.hp !== undefined ? { hp: card.hp.toString() } : {}),
                  abilities: (card.abilities || []).map((a) => ({
                    name: a.name,
                    text: a.text,
                    type: a.type,
                  })),
                  attacks: (card.attacks || []).map((a) => ({
                    convertedEnergyCost: a.cost?.length || 0,
                    cost: a.cost || [],
                    damage: a.damage?.toString() || "",
                    name: a.name,
                    text: a.effect || "",
                  })),
                  rules: [],
                  types: card.types || [],
                  ...(card.regulationMark !== undefined
                    ? { regulationMark: card.regulationMark }
                    : {}),
                  images: {
                    large: card.image ? `${card.image}/high` : "",
                    small: card.image ? `${card.image}/low` : "",
                  },
                  number: card.localId,
                  set: {
                    id: card.set.id,
                    name: card.set.name,
                  },
                  updatedAt: new Date().toISOString(),
                };

                batch.set(cardRef, cardData, { merge: true });
              }

              yield* Effect.tryPromise({
                catch: (e) => new DbError(e),
                try: () => batch.commit(),
              });

              yield* Effect.logInfo(
                `Synced batch ${index + 1} of ${batches.length}...`,
              );
            }),
          { concurrency: 1 }
        );

        return validCards.length;
      }),
  })
);
