/**
 * EmbeddingStore — write side of the per-ruleset GCS embedding blobs.
 * Read side is `EmbeddingIndex`. Both address blobs via `embeddingsObjectPath`.
 */
import type { Ruleset } from "@pokedojo/logic";

import { Storage } from "@google-cloud/storage";
import { Context, Data, Effect, Layer, Schema } from "effect";

export const EmbeddingsBlobSchema = Schema.Struct({
  dimensions: Schema.Number,
  generatedAt: Schema.String,
  vectors: Schema.Record({ key: Schema.String, value: Schema.Array(Schema.Number) }),
  version: Schema.Number,
});
export type EmbeddingsBlob = typeof EmbeddingsBlobSchema.Type;

export const embeddingsObjectPath = (ruleset: Ruleset): string => `card-embeddings/${ruleset}.json`;

/** Object-storage seam; `read` returns null when the object does not exist. */
export interface BlobIO {
  readonly read: (path: string) => Effect.Effect<null | string, EmbeddingStoreError>;
  readonly write: (path: string, body: string) => Effect.Effect<void, EmbeddingStoreError>;
}

export interface EmbeddingRow {
  readonly cardId: string;
  readonly vector: readonly number[];
}

export interface EmbeddingStore {
  /** Merge `rows` into the ruleset's blob (read-merge-write). Rejects dimension mismatches. */
  readonly append: (ruleset: Ruleset, rows: readonly EmbeddingRow[]) => Effect.Effect<void, EmbeddingStoreError>;
  /** cardIds currently present in the ruleset's blob; empty when the blob is missing. */
  readonly ids: (ruleset: Ruleset) => Effect.Effect<ReadonlySet<string>, EmbeddingStoreError>;
}

export class EmbeddingStoreError extends Data.TaggedError("EmbeddingStoreError")<{
  readonly cause?: unknown;
  readonly message: string;
}> {}

export const EmbeddingStore = Context.GenericTag<EmbeddingStore>("@pokedojo/EmbeddingStore");

const parseBlob = (raw: string): Effect.Effect<EmbeddingsBlob, EmbeddingStoreError> =>
  Effect.gen(function* () {
    const parsed = yield* Effect.try({
      catch: (e) => new EmbeddingStoreError({ cause: e, message: "Invalid embedding blob JSON" }),
      try: () => JSON.parse(raw),
    });
    return yield* Schema.decodeUnknown(EmbeddingsBlobSchema)(parsed).pipe(
      Effect.mapError((e) => new EmbeddingStoreError({ cause: e, message: "Invalid embedding blob" })),
    );
  });

export function makeEmbeddingStore(io: BlobIO): EmbeddingStore {
  const load = (ruleset: Ruleset): Effect.Effect<EmbeddingsBlob | null, EmbeddingStoreError> =>
    Effect.gen(function* () {
      const raw = yield* io.read(embeddingsObjectPath(ruleset));
      return raw === null ? null : yield* parseBlob(raw);
    });

  return {
    append: (ruleset, rows) =>
      Effect.gen(function* () {
        if (rows.length === 0) return;
        const current = yield* load(ruleset);
        const dimensions = current?.dimensions ?? rows[0]?.vector.length ?? 0;
        for (const row of rows) {
          if (row.vector.length !== dimensions) {
            return yield* new EmbeddingStoreError({
              message: `Dimension mismatch for ${row.cardId}: expected ${dimensions}, got ${row.vector.length}`,
            });
          }
        }
        const vectors: Record<string, readonly number[]> = { ...(current?.vectors ?? {}) };
        for (const row of rows) vectors[row.cardId] = row.vector;
        const next: EmbeddingsBlob = {
          dimensions,
          generatedAt: new Date().toISOString(),
          vectors,
          version: current?.version ?? 1,
        };
        yield* io.write(embeddingsObjectPath(ruleset), JSON.stringify(next));
      }),

    ids: (ruleset) =>
      Effect.map(load(ruleset), (blob) => new Set(blob === null ? [] : Object.keys(blob.vectors))),
  };
}

// ---------------------------------------------------------------------------
// GCS-backed Live layer
// ---------------------------------------------------------------------------

const EMBEDDINGS_BUCKET = process.env.EMBEDDINGS_BUCKET;

const requireBucket = (): Effect.Effect<string, EmbeddingStoreError> =>
  EMBEDDINGS_BUCKET
    ? Effect.succeed(EMBEDDINGS_BUCKET)
    : Effect.fail(new EmbeddingStoreError({ message: "EMBEDDINGS_BUCKET is not set" }));

const gcsBlobIO: BlobIO = {
  read: (path) =>
    Effect.gen(function* () {
      const bucket = yield* requireBucket();
      const file = new Storage().bucket(bucket).file(path);
      const [exists] = yield* Effect.tryPromise({
        catch: (e) => new EmbeddingStoreError({ cause: e, message: `exists(${path}) failed` }),
        try: () => file.exists(),
      });
      if (!exists) return null;
      const [buf] = yield* Effect.tryPromise({
        catch: (e) => new EmbeddingStoreError({ cause: e, message: `download(${path}) failed` }),
        try: () => file.download(),
      });
      return buf.toString("utf8");
    }),
  write: (path, body) =>
    Effect.gen(function* () {
      const bucket = yield* requireBucket();
      yield* Effect.tryPromise({
        catch: (e) => new EmbeddingStoreError({ cause: e, message: `save(${path}) failed` }),
        try: () => new Storage().bucket(bucket).file(path).save(body, { contentType: "application/json" }),
      });
    }),
};

export const EmbeddingStoreLive = Layer.sync(EmbeddingStore, () => makeEmbeddingStore(gcsBlobIO));
