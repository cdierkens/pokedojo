import { Effect, Context, Layer, Schedule, Array as A, Option } from "effect";
import * as S from "effect/Schema";
import { HttpClient, HttpClientRequest } from "@effect/platform";
import { db } from "@pokedojo/db";
import { TcgDexCardSchema, PokeDojoCard, TcgDexCard } from "./schemas.js";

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

export interface RegistryService {
  readonly syncStandardCards: () => Effect.Effect<number, FetchError | ParseError | DbError, HttpClient.HttpClient>;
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

        // 1. Fetch IDs for Standard legal cards (Regulation Marks H, I, J)
        const marks = ["H", "I", "J"];
        console.log(`Fetching card IDs for regulation marks: ${marks.join(", ")}`);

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

        console.log(`Found ${allCardIds.length} unique Standard-legal card IDs.`);

        // 2. Fetch full metadata for each card with concurrency
        console.log("Fetching full card metadata (this may take a while)...");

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
                times: 3,
                schedule: Schedule.exponential("100 millis"),
              }),
              Effect.either
            ),
          { concurrency: 10 }
        );

        const validCards: TcgDexCard[] = A.filterMap(results, (e) =>
          e._tag === "Right" ? Option.some(e.right) : Option.none()
        );
        
        console.log(`Successfully fetched ${validCards.length} cards. Syncing to Firestore...`);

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
                  supertype: card.category,
                  subtypes: card.stage ? [card.stage] : [],
                  ...(card.hp !== undefined ? { hp: card.hp.toString() } : {}),
                  types: card.types || [],
                  rules: [],
                  attacks: (card.attacks || []).map((a) => ({
                    name: a.name,
                    cost: a.cost || [],
                    convertedEnergyCost: a.cost?.length || 0,
                    damage: a.damage?.toString() || "",
                    text: a.effect || "",
                  })),
                  abilities: (card.abilities || []).map((a) => ({
                    name: a.name,
                    text: a.text,
                    type: a.type,
                  })),
                  ...(card.regulationMark !== undefined
                    ? { regulationMark: card.regulationMark }
                    : {}),
                  images: {
                    small: card.image ? `${card.image}/low` : "",
                    large: card.image ? `${card.image}/high` : "",
                  },
                  set: {
                    id: card.set.id,
                    name: card.set.name,
                  },
                  number: card.localId,
                  updatedAt: new Date().toISOString(),
                };

                batch.set(cardRef, cardData, { merge: true });
              }

              yield* Effect.tryPromise({
                try: () => batch.commit(),
                catch: (e) => new DbError(e),
              });

              console.log(`Synced batch ${index + 1} of ${batches.length}...`);
            }),
          { concurrency: 1 }
        );

        return validCards.length;
      }),
  })
);
