/**
 * EmbeddingIndex — in-memory brute-force cosine retrieval over a single GCS
 * blob of card embeddings (cardId → number[768]).
 *
 * Loads lazily on first use and caches for the instance lifetime.
 */
import { Storage } from "@google-cloud/storage";
import { cosineSimilarity } from "@pokedojo/logic";
import { Context, Data, Effect, Layer, Schema, SynchronizedRef } from "effect";

export interface EmbeddingIndex {
  readonly getVector: (
    cardId: string,
  ) => Effect.Effect<null | readonly number[], EmbeddingIndexError>;

  /** Rank all cards by cosine similarity to the query vector; returns topK. */
  readonly search: (
    queryVector: readonly number[],
    topK: number,
  ) => Effect.Effect<readonly ScoredCard[], EmbeddingIndexError>;

  /** Rank only `candidateIds` by cosine similarity to the query vector; returns topK. */
  readonly searchWithin: (
    queryVector: readonly number[],
    candidateIds: readonly string[],
    topK: number,
  ) => Effect.Effect<readonly ScoredCard[], EmbeddingIndexError>;

  readonly size: () => Effect.Effect<number, EmbeddingIndexError>;
}

export interface ScoredCard {
  readonly cardId: string;
  readonly score: number;
}

export class EmbeddingIndexError extends Data.TaggedError("EmbeddingIndexError")<{
  readonly cause?: unknown;
  readonly message: string;
}> {}

export const EmbeddingIndex = Context.GenericTag<EmbeddingIndex>("@pokedojo/EmbeddingIndex");

// ---------------------------------------------------------------------------
// Blob shape
// ---------------------------------------------------------------------------

const EmbeddingsBlobSchema = Schema.Struct({
  dimensions: Schema.Number,
  generatedAt: Schema.String,
  vectors: Schema.Record({ key: Schema.String, value: Schema.Array(Schema.Number) }),
  version: Schema.Number,
});

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

export function makeEmbeddingIndex(
  loadBlob: () => Effect.Effect<string, EmbeddingIndexError>,
): EmbeddingIndex {
  const loadMap = (): Effect.Effect<ReadonlyMap<string, readonly number[]>, EmbeddingIndexError> =>
    Effect.gen(function* () {
      const raw = yield* loadBlob();
      const parsed = yield* Effect.try({
        catch: (e) =>
          new EmbeddingIndexError({
            message: `Invalid embedding blob JSON: ${e instanceof Error ? e.message : String(e)}`,
          }),
        try: () => JSON.parse(raw),
      });
      const decoded = yield* Schema.decodeUnknown(EmbeddingsBlobSchema)(parsed).pipe(
        Effect.mapError((e) => new EmbeddingIndexError({ message: `Invalid embedding blob: ${String(e)}` })),
      );
      return new Map(Object.entries(decoded.vectors));
    });

  const runner = SynchronizedRef.unsafeMake<
    Effect.Effect<ReadonlyMap<string, readonly number[]>, EmbeddingIndexError> | null
  >(null);

  const load = (): Effect.Effect<ReadonlyMap<string, readonly number[]>, EmbeddingIndexError> =>
    SynchronizedRef.modifyEffect(runner, (existing) =>
      existing === null
        ? Effect.map(Effect.cached(loadMap()), (cached) => [cached, cached])
        : Effect.succeed([existing, existing]),
    ).pipe(Effect.flatMap((cached) => cached));

  return {
    getVector: (cardId) =>
      Effect.gen(function* () {
        const vectors = yield* load();
        return vectors.get(cardId) ?? null;
      }),

    search: (queryVector, topK) =>
      Effect.gen(function* () {
        const vectors = yield* load();
        const scored: ScoredCard[] = [];
        for (const [cardId, vec] of vectors) {
          scored.push({ cardId, score: cosineSimilarity(queryVector, vec) });
        }
        scored.sort((a, b) => b.score - a.score);
        return scored.slice(0, Math.max(0, topK));
      }),

    searchWithin: (queryVector, candidateIds, topK) =>
      Effect.gen(function* () {
        const vectors = yield* load();
        const scored: ScoredCard[] = [];
        for (const cardId of candidateIds) {
          const vec = vectors.get(cardId);
          if (vec === undefined) continue;
          scored.push({ cardId, score: cosineSimilarity(queryVector, vec) });
        }
        scored.sort((a, b) => b.score - a.score);
        return scored.slice(0, Math.max(0, topK));
      }),

    size: () =>
      Effect.gen(function* () {
        const vectors = yield* load();
        return vectors.size;
      }),
  };
}

// ---------------------------------------------------------------------------
// GCS-backed Live layer
// ---------------------------------------------------------------------------

const EMBEDDINGS_BUCKET = process.env.EMBEDDINGS_BUCKET;
const EMBEDDINGS_OBJECT = "card-embeddings/standard.json";

const loadFromGcs = (): Effect.Effect<string, EmbeddingIndexError> =>
  Effect.gen(function* () {
    if (!EMBEDDINGS_BUCKET) {
      return yield* Effect.fail(
        new EmbeddingIndexError({ message: "EMBEDDINGS_BUCKET is not set" }),
      );
    }
    return yield* Effect.tryPromise({
      catch: (e) =>
        new EmbeddingIndexError({
          cause: e,
          message: `Failed to load embedding blob: ${e instanceof Error ? e.message : String(e)}`,
        }),
      try: async () => {
        const [buf] = await new Storage().bucket(EMBEDDINGS_BUCKET).file(EMBEDDINGS_OBJECT).download();
        return buf.toString("utf8");
      },
    });
  });

const embeddingIndexInstance = makeEmbeddingIndex(loadFromGcs);

export const EmbeddingIndexLive = Layer.sync(EmbeddingIndex, () => embeddingIndexInstance);
