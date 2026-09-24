import type { SourceActiveRun, SourceHealth, SourceRunSummary, SourceStatus } from "@pokedojo/types";

import { Effect, Layer, Schema } from "effect";

import { decodeFirestoreDoc } from "../decode.js";
import { FirestoreClient, FirestoreClientLive } from "../firestore-client.js";
import { classifyFirestoreError, type FirestoreInfraError } from "./errors.js";
import { IngestStatusQueries } from "./ingest-status.js";

const INGEST_RUNS_COLLECTION = "ingest_runs";

/** A run is stale when it completed more than 48h ago (mirrors ingest-framework). */
const STALE_THRESHOLD_MS = 48 * 60 * 60 * 1000;

/**
 * Sources tracked by the ingest health dashboard. Mirrors `KNOWN_SOURCES` in
 * `@pokedojo/ingest-framework`; duplicated here (not imported) so `packages/db`
 * — the app-path read layer — never depends on the pipeline framework.
 */
export const TRACKED_SOURCES = [
  "limitless-decklists",
  "limitless-matchups",
  "limitless-meta",
  "limitless-tournaments",
  "pokebeach-articles",
  "pokemon-news",
  "pokemoncard-articles",
  "reddit-posts",
  "tcgdex",
  "tcgplayer-articles",
  "twitter",
  "youtube-community",
  "youtube-vods",
] as const;

/** Firestore `Timestamp` decodes to a plain `Date`; encodes back to {seconds,nanoseconds}. */
const FirestoreTimestampSchema = Schema.transform(
  Schema.Struct({ nanoseconds: Schema.Number, seconds: Schema.Number }),
  Schema.DateFromSelf,
  {
    decode: (t) => new Date(t.seconds * 1000 + t.nanoseconds / 1_000_000),
    encode: (d) => ({
      nanoseconds: (d.getMilliseconds() % 1000) * 1_000_000,
      seconds: Math.floor(d.getTime() / 1000),
    }),
  },
);

const RunStatusSchema = Schema.Literal(
  "completed",
  "completed_with_errors",
  "dispatched",
  "dispatching",
  "failed",
  "running",
);

const IngestRunDocSchema = Schema.Struct({
  completedAt: Schema.optionalWith(Schema.NullOr(FirestoreTimestampSchema), { default: () => null }),
  errors: Schema.optionalWith(Schema.Array(Schema.String), { default: () => [] }),
  itemsFailed: Schema.optionalWith(Schema.Number, { default: () => 0 }),
  itemsProcessed: Schema.optionalWith(Schema.Number, { default: () => 0 }),
  source: Schema.String,
  startedAt: FirestoreTimestampSchema,
  status: RunStatusSchema,
  totalDispatched: Schema.optionalWith(Schema.NullOr(Schema.Number), { default: () => null }),
});

interface IngestRunDoc {
  readonly completedAt: Date | null;
  readonly errors: readonly string[];
  readonly id: string;
  readonly itemsFailed: number;
  readonly itemsProcessed: number;
  readonly source: string;
  readonly startedAt: Date;
  readonly status: "completed" | "completed_with_errors" | "dispatched" | "dispatching" | "failed" | "running";
}

const decodeRun = decodeFirestoreDoc(IngestRunDocSchema);

const decodeRuns = (params: {
  readonly collection: string;
  readonly docs: readonly { readonly data: unknown; readonly id: string }[];
  readonly operation: string;
}): Effect.Effect<readonly IngestRunDoc[]> =>
  Effect.gen(function* () {
    const decoded = yield* Effect.all(
      params.docs.map((doc) =>
        decodeRun({
          collection: params.collection,
          docId: doc.id,
          operation: params.operation,
          raw: doc.data,
        }),
      ),
      { concurrency: "unbounded" },
    );
    const runs: IngestRunDoc[] = [];
    for (let i = 0; i < decoded.length; i++) {
      const run = decoded[i];
      const id = params.docs[i]?.id ?? "";
      if (run !== null) runs.push({ ...run, id });
    }
    return runs;
  });

const latestRun = (db: FirebaseFirestore.Firestore, source: string): Effect.Effect<IngestRunDoc | null, FirestoreInfraError> =>
  Effect.gen(function* () {
    const snapshot = yield* Effect.tryPromise({
      catch: (err) => classifyFirestoreError(`ingestStatus.latestRun(${source})`, err),
      try: () => db.collection(INGEST_RUNS_COLLECTION).where("source", "==", source).get(),
    });
    const runs = yield* decodeRuns({
      collection: INGEST_RUNS_COLLECTION,
      docs: snapshot.docs.map((doc) => ({ data: doc.data(), id: doc.id })),
      operation: `ingestStatus.latestRun(${source})`,
    });
    const sorted = [...runs].sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime());
    return sorted[0] ?? null;
  });

const activeRun = (db: FirebaseFirestore.Firestore, source: string): Effect.Effect<IngestRunDoc | null, FirestoreInfraError> =>
  Effect.gen(function* () {
    const snapshot = yield* Effect.tryPromise({
      catch: (err) => classifyFirestoreError(`ingestStatus.activeRun(${source})`, err),
      try: () =>
        db
          .collection(INGEST_RUNS_COLLECTION)
          .where("source", "==", source)
          .where("status", "in", ["dispatched", "dispatching", "running"])
          .limit(1)
          .get(),
    });
    const runs = yield* decodeRuns({
      collection: INGEST_RUNS_COLLECTION,
      docs: snapshot.docs.map((doc) => ({ data: doc.data(), id: doc.id })),
      operation: `ingestStatus.activeRun(${source})`,
    });
    return runs[0] ?? null;
  });

const classifyHealth = (
  lastRun: IngestRunDoc | null,
  activeRun: IngestRunDoc | null,
  now: Date,
): SourceHealth => {
  if (activeRun) return "running";
  if (lastRun === null) return "stale";
  if (lastRun.status === "failed" || lastRun.status === "completed_with_errors") return "failing";
  if (lastRun.status !== "completed") return "running";
  const anchor = lastRun.completedAt ?? lastRun.startedAt;
  return now.getTime() - anchor.getTime() > STALE_THRESHOLD_MS ? "stale" : "healthy";
};

const toRunSummary = (run: IngestRunDoc): SourceRunSummary => ({
  completedAt: run.completedAt?.toISOString() ?? null,
  durationMs: run.completedAt !== null ? run.completedAt.getTime() - run.startedAt.getTime() : null,
  errors: run.errors.slice(0, 5),
  id: run.id,
  itemsFailed: run.itemsFailed,
  itemsProcessed: run.itemsProcessed,
  startedAt: run.startedAt.toISOString(),
  status: run.status,
});

const toActiveRunSummary = (run: IngestRunDoc): SourceActiveRun => ({
  id: run.id,
  itemsFailed: run.itemsFailed,
  itemsProcessed: run.itemsProcessed,
  startedAt: run.startedAt.toISOString(),
  status: run.status,
});

export const makeIngestStatusQueries = (db: FirebaseFirestore.Firestore): IngestStatusQueries => ({
  listSourceStatus: () =>
    Effect.gen(function* () {
      const now = new Date();
      const statuses = yield* Effect.all(
        TRACKED_SOURCES.map((source) =>
          Effect.gen(function* () {
            const [last, active] = yield* Effect.all([latestRun(db, source), activeRun(db, source)]);
            const health = classifyHealth(last, active, now);
            return {
              activeRun: active !== null ? toActiveRunSummary(active) : null,
              health,
              lastRun: last !== null ? toRunSummary(last) : null,
              source,
            } satisfies SourceStatus;
          }),
        ),
        { concurrency: 5 },
      );
      return statuses;
    }),
});

export const IngestStatusQueriesLive = Layer.effect(
  IngestStatusQueries,
  Effect.map(FirestoreClient, ({ db }) => makeIngestStatusQueries(db)),
);

export const IngestStatusQueriesLayer = Layer.provide(IngestStatusQueriesLive, FirestoreClientLive);