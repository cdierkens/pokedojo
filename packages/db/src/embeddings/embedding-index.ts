/**
 * EmbeddingIndex — in-memory brute-force cosine retrieval over a single GCS
 * blob of card embeddings (cardId → number[768]).
 *
 * Loads lazily on first use and caches for the instance lifetime.
 */
import { Storage } from "@google-cloud/storage";
import { cosineSimilarity } from "@pokedojo/logic";
import { Context, Data, Effect, Layer, Schema } from "effect";

export interface EmbeddingIndex {
  readonly getVector: (
    cardId: string,
  ) => Effect.Effect<null | readonly number[], EmbeddingIndexError>;

  /** Rank all cards by cosine similarity to the query vector; returns topK. */
  readonly search: (
    queryVector: readonly number[],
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
  let cache: null | ReadonlyMap<string, readonly number[]> = null;

  const load = (): Effect.Effect<ReadonlyMap<string, readonly number[]>, EmbeddingIndexError> =>
    Effect.gen(function* () {
      if (cache !== null) return cache;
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
      cache = new Map(Object.entries(decoded.vectors));
      return cache;
    });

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

export const EmbeddingIndexLive = Layer.sync(EmbeddingIndex, () =>
  makeEmbeddingIndex(loadFromGcs),
);
