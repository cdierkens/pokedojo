import { Context, Effect, Layer } from "effect";

import type { IngestRun, RunStats } from "./types.js";

import {
  FirestoreIndexMissingError,
  FirestoreNotFoundError,
  FirestorePermissionError,
  RunTrackerError,
} from "./errors.js";

// --- Service Interface ---

export interface RunTracker {
  readonly completeRun: (
    runId: string,
    stats: RunStats
  ) => Effect.Effect<void, TrackerError>;
  readonly failRun: (
    runId: string,
    errors: readonly string[]
  ) => Effect.Effect<void, TrackerError>;
  readonly getLastRun: (
    source: string
  ) => Effect.Effect<IngestRun | null, TrackerError>;
  readonly startRun: (
    source: string
  ) => Effect.Effect<IngestRun, TrackerError>;
}

type TrackerError =
  | FirestoreIndexMissingError
  | FirestoreNotFoundError
  | FirestorePermissionError
  | RunTrackerError;

export const RunTracker =
  Context.GenericTag<RunTracker>("@pokedojo/RunTracker");

// --- gRPC error code mapping ---

const classifyFirestoreError = (
  cause: unknown,
  operation: string
): TrackerError => {
  const code = extractGrpcCode(cause);
  const msg = cause instanceof Error ? cause.message : String(cause);

  switch (code) {
    case 5:
      return new FirestoreNotFoundError({
        cause,
        message: `Firestore NOT_FOUND: ${msg}`,
        operation,
      });
    case 7:
      return new FirestorePermissionError({
        cause,
        message: `Firestore PERMISSION_DENIED: ${msg}`,
        operation,
      });
    case 9: {
      const indexUrl = extractIndexUrl(msg);
      return new FirestoreIndexMissingError({
        cause,
        indexUrl,
        message: `Firestore FAILED_PRECONDITION: ${msg}`,
        operation,
      });
    }
    default:
      return new RunTrackerError({
        cause,
        message: `Firestore error in ${operation}: ${msg}`,
        operation,
      });
  }
};

const extractGrpcCode = (err: unknown): null | number => {
  if (err == null || typeof err !== "object") return null;
  if (!("code" in err)) return null;
  const record = Object.assign({}, err);
  const code = record.code;
  return typeof code === "number" ? code : null;
};

const extractIndexUrl = (msg: string): string | undefined => {
  const match = /https:\/\/console\.firebase\.google\.com[^\s]+/.exec(msg);
  return match?.[0];
};

// --- Firestore Implementation ---

const INGEST_RUNS_COLLECTION = "ingest_runs";

/** Minimal Firestore-compatible interface for framework usage */
 
export interface IngestFirestoreClient {
  readonly db: {
    batch(): any; // eslint-disable-line @typescript-eslint/no-explicit-any
    collection(path: string): any; // eslint-disable-line @typescript-eslint/no-explicit-any
  };
}

export const RunTrackerLive = (client: IngestFirestoreClient) =>
  Layer.succeed(
    RunTracker,
    RunTracker.of({
      completeRun: (runId, stats) =>
        Effect.tryPromise({
          catch: (cause) => classifyFirestoreError(cause, `completeRun(${runId})`),
          try: async () => {
            await client.db
              .collection(INGEST_RUNS_COLLECTION)
              .doc(runId)
              .update({
                completedAt: new Date(),
                errors: stats.errors,
                itemsFailed: stats.itemsFailed,
                itemsProcessed: stats.itemsProcessed,
                status: "completed",
              });
          },
        }),

      failRun: (runId, errors) =>
        Effect.tryPromise({
          catch: (cause) => classifyFirestoreError(cause, `failRun(${runId})`),
          try: async () => {
            await client.db
              .collection(INGEST_RUNS_COLLECTION)
              .doc(runId)
              .update({
                completedAt: new Date(),
                errors: [...errors],
                status: "failed",
              });
          },
        }),

      getLastRun: (source) =>
        Effect.tryPromise({
          catch: (cause) => classifyFirestoreError(cause, `getLastRun(${source})`),
          try: async () => {
            const snapshot = await client.db
              .collection(INGEST_RUNS_COLLECTION)
              .where("source", "==", source)
              .where("status", "==", "completed")
              .orderBy("startedAt", "desc")
              .limit(1)
              .get();

            if (snapshot.empty) return null;

            const doc = snapshot.docs[0];
            const data = doc.data();

            const toDate = (val: unknown): Date => {
              if (val != null && typeof val === "object" && "toDate" in val) {
                const fn = (val as never as { toDate: () => Date }).toDate; // eslint-disable-line @typescript-eslint/consistent-type-assertions -- Firestore Timestamp has toDate()
                if (typeof fn === "function") return fn.call(val);
              }
              return new Date(String(val));
            };

            const startedAt = toDate(data.startedAt);
            const completedAt = data.completedAt != null
              ? toDate(data.completedAt)
              : null;

            const errorsRaw = data.errors;
            const errors: readonly string[] = Array.isArray(errorsRaw)
              ? errorsRaw.map(String)
              : [];

            const statusRaw = String(data.status ?? "completed");
            const status: IngestRun["status"] =
              statusRaw === "running" || statusRaw === "failed"
                ? statusRaw
                : "completed";

            return {
              completedAt,
              errors,
              id: doc.id,
              itemsFailed: Number(data.itemsFailed ?? 0),
              itemsProcessed: Number(data.itemsProcessed ?? 0),
              metadata: typeof data.metadata === "object" && data.metadata != null
                ? data.metadata
                : undefined,
              source: String(data.source),
              startedAt,
              status,
            } satisfies IngestRun;
          },
        }),

      startRun: (source) =>
        Effect.tryPromise({
          catch: (cause) => classifyFirestoreError(cause, `startRun(${source})`),
          try: async () => {
            const id = `${source}-${Date.now()}`;
            const run: IngestRun = {
              completedAt: null,
              errors: [],
              id,
              itemsFailed: 0,
              itemsProcessed: 0,
              source,
              startedAt: new Date(),
              status: "running",
            };
            await client.db
              .collection(INGEST_RUNS_COLLECTION)
              .doc(id)
              .set({ ...run });
            return run;
          },
        }),
    })
  );
