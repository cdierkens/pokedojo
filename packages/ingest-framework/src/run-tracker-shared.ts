import type { IngestRun } from "./types.js";

import {
  FirestoreIndexMissingError,
  FirestoreNotFoundError,
  FirestorePermissionError,
  RunTrackerError,
} from "./errors.js";

export const INGEST_RUNS_COLLECTION = "ingest_runs";
export const UNITS_SUBCOLLECTION = "units";

/** Minimal Firestore transaction interface */
export interface FirestoreTransaction {
  get(ref: any): Promise<any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  set(ref: any, data: Record<string, unknown>): void; // eslint-disable-line @typescript-eslint/no-explicit-any
  update(ref: any, data: Record<string, unknown>): void; // eslint-disable-line @typescript-eslint/no-explicit-any
}

/** Minimal Firestore-compatible interface for framework usage */
export interface IngestFirestoreClient {
  readonly db: {
    batch(): any; // eslint-disable-line @typescript-eslint/no-explicit-any
    collection(path: string): any; // eslint-disable-line @typescript-eslint/no-explicit-any
    runTransaction(fn: (tx: FirestoreTransaction) => Promise<any>): Promise<any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  };
}

export type TrackerError =
  | FirestoreIndexMissingError
  | FirestoreNotFoundError
  | FirestorePermissionError
  | RunTrackerError;

export const extractGrpcCode = (err: unknown): null | number => {
  if (err == null || typeof err !== "object") return null;
  if (!("code" in err)) return null;
  const record = Object.assign({}, err);
  const code = record.code;
  return typeof code === "number" ? code : null;
};

export const extractIndexUrl = (msg: string): string | undefined => {
  const match = /https:\/\/console\.firebase\.google\.com[^\s]+/.exec(msg);
  return match?.[0];
};

export const classifyFirestoreError = (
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

export const toDate = (val: unknown): Date => {
  if (val != null && typeof val === "object" && "toDate" in val) {
    const fn = (val as never as { toDate: () => Date }).toDate; // eslint-disable-line @typescript-eslint/consistent-type-assertions -- Firestore Timestamp has toDate()
    if (typeof fn === "function") return fn.call(val);
  }
  return new Date(String(val));
};

export const docToIngestRun = (doc: {
  data(): Record<string, unknown>;
  id: string;
}): IngestRun => {
  const data = doc.data();

  const startedAt = toDate(data.startedAt);
  const completedAt = data.completedAt != null ? toDate(data.completedAt) : null;

  const errorsRaw = data.errors;
  const errors: readonly string[] = Array.isArray(errorsRaw)
    ? errorsRaw.map(String)
    : [];

  const statusRaw = String(data.status ?? "completed");
  const status: IngestRun["status"] =
    statusRaw === "running" || statusRaw === "failed" || statusRaw === "completed_with_errors" ||
    statusRaw === "dispatching" || statusRaw === "dispatched"
      ? statusRaw
      : "completed";

  return {
    completedAt,
    errors,
    id: doc.id,
    itemsFailed: Number(data.itemsFailed ?? 0),
    itemsProcessed: Number(data.itemsProcessed ?? 0),
    metadata: typeof data.metadata === "object" && data.metadata != null
      ? (data.metadata as Record<string, unknown>) // eslint-disable-line @typescript-eslint/consistent-type-assertions -- narrowed above
      : undefined,
    params: typeof data.params === "object" && data.params != null
      ? (data.params as Record<string, unknown>) // eslint-disable-line @typescript-eslint/consistent-type-assertions -- narrowed above
      : undefined,
    rowsWritten: typeof data.rowsWritten === "number" ? data.rowsWritten : undefined,
    source: String(data.source),
    startedAt,
    status,
    succeededIds: Array.isArray(data.succeededIds)
      ? data.succeededIds.filter((id): id is string => typeof id === "string")
      : undefined,
    totalDispatched: data.totalDispatched != null ? Number(data.totalDispatched) : undefined,
    watermark: typeof data.watermark === "object" && data.watermark != null
      ? (data.watermark as Record<string, unknown>) // eslint-disable-line @typescript-eslint/consistent-type-assertions -- narrowed above
      : undefined,
  } satisfies IngestRun;
};
