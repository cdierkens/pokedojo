import type { SourceActiveRun, SourceRunStatus, SourceRunSummary, SourceStatus } from "@pokedojo/types";

import {
  classifySourceHealth,
  RECENT_RUNS_LIMIT,
  SourceRunStatusSchema,
  TRACKED_INGEST_SOURCES,
} from "@pokedojo/types";
import { Effect, Layer, Schema } from "effect";

import { decodeFirestoreDoc } from "../decode.js";
import { FirestoreClient, FirestoreClientLive } from "../firestore-client.js";
import { classifyFirestoreError, type FirestoreInfraError } from "./errors.js";
import { IngestStatusQueries } from "./ingest-status.js";

const INGEST_RUNS_COLLECTION = "ingest_runs";

/**
 * Sources tracked by the ingest health dashboard. Shared with the pipeline
 * framework via `@pokedojo/types` so the two can never drift.
 */
export const TRACKED_SOURCES = TRACKED_INGEST_SOURCES;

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

const IngestRunDocSchema = Schema.Struct({
  completedAt: Schema.optionalWith(Schema.NullOr(FirestoreTimestampSchema), { default: () => null }),
  errors: Schema.optionalWith(Schema.Array(Schema.String), { default: () => [] }),
  itemsFailed: Schema.optionalWith(Schema.Number, { default: () => 0 }),
  itemsProcessed: Schema.optionalWith(Schema.Number, { default: () => 0 }),
  source: Schema.String,
  startedAt: FirestoreTimestampSchema,
  status: SourceRunStatusSchema,
});

interface IngestRunDoc {
  readonly completedAt: Date | null;
  readonly errors: readonly string[];
  readonly id: string;
  readonly itemsFailed: number;
  readonly itemsProcessed: number;
  readonly source: string;
  readonly startedAt: Date;
  readonly status: SourceRunStatus;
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
    // Bounded read: backed by the ingest-runs-source-started composite index
    // (infra/ingest.ts), so a page load never fetches every historical run.
    const snapshot = yield* Effect.tryPromise({
      catch: (err) => classifyFirestoreError(`ingestStatus.latestRun(${source})`, err),
      try: () => db.collection(INGEST_RUNS_COLLECTION).where("source", "==", source).orderBy("startedAt", "desc").limit(1).get(),
    });
    const runs = yield* decodeRuns({
      collection: INGEST_RUNS_COLLECTION,
      docs: snapshot.docs.map((doc) => ({ data: doc.data(), id: doc.id })),
      operation: `ingestStatus.latestRun(${source})`,
    });
    return runs[0] ?? null;
  });

const recentRuns = (
  db: FirebaseFirestore.Firestore,
  source: string,
  limit: number,
): Effect.Effect<readonly IngestRunDoc[], FirestoreInfraError> =>
  Effect.gen(function* () {
    const snapshot = yield* Effect.tryPromise({
      catch: (err) => classifyFirestoreError(`ingestStatus.recentRuns(${source})`, err),
      try: () =>
        db
          .collection(INGEST_RUNS_COLLECTION)
          .where("source", "==", source)
          .orderBy("startedAt", "desc")
          .limit(limit)
          .get(),
    });
    return yield* decodeRuns({
      collection: INGEST_RUNS_COLLECTION,
      docs: snapshot.docs.map((doc) => ({ data: doc.data(), id: doc.id })),
      operation: `ingestStatus.recentRuns(${source})`,
    });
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
            const [last, active, recent] = yield* Effect.all([
              latestRun(db, source),
              activeRun(db, source),
              recentRuns(db, source, RECENT_RUNS_LIMIT),
            ]);
            const { health, output } = classifySourceHealth({
              activeRun: active,
              lastRun: last,
              now,
              recentRuns: recent,
              source,
            });
            return {
              activeRun: active !== null ? toActiveRunSummary(active) : null,
              health,
              lastRun: last !== null ? toRunSummary(last) : null,
              output,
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