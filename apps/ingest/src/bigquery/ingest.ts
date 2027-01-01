import type { Scope } from "effect";

/**
 * BigQueryIngest — the single write path into `raw_items` (ADR 0011).
 *
 * Rows are appended through the BigQuery Storage Write API default stream:
 * ~60 ms per append once the connection is warm, no DML jobs, no per-table
 * mutation queue. Every observation is a new row; readers dedupe through
 * `latestRawItems` and `/compact` deletes superseded rows daily.
 */
import { adapt, managedwriter, protos } from "@google-cloud/bigquery-storage";
import { Context, Duration, Effect, Layer, Option, Schedule, SynchronizedRef } from "effect";

import type { RawItemsTable } from "./raw-items.js";
import type { RawItemRow } from "./schema.js";

import { BigQueryClient } from "./client.js";
import { BigQueryWriteError } from "./errors.js";
import { RAW_ITEM_IDENTITY } from "./raw-items.js";
export { BigQueryWriteError } from "./errors.js";

// --- Service interface ---

export interface AppendResult {
  readonly appendedCount: number;
  /** Rows dropped because a later row in the same call had the same identity. */
  readonly collapsedCount: number;
}

export interface BigQueryIngest {
  readonly appendItems: (items: readonly RawItemRow[]) => Effect.Effect<AppendResult, BigQueryWriteError>;
}

export const BigQueryIngest = Context.GenericTag<BigQueryIngest>("@pokedojo/BigQueryIngest");

/** Sends one AppendRows request. Must fail with `retryable: true` only when re-sending is safe. */
export type AppendRowsFn = (rows: readonly JsonRow[]) => Effect.Effect<void, BigQueryWriteError>;

export interface BigQueryIngestDeps {
  readonly appendRows: AppendRowsFn;
  /** AppendRows caps a request at 10 MB; stay under it with margin. */
  readonly maxRequestBytes?: number;
  readonly now?: () => Date;
  readonly retrySchedule?: Schedule.Schedule<unknown, BigQueryWriteError>;
}

/** A row as the Storage Write API JSONWriter expects it. */
export interface JsonRow extends WriterJsonObject {
  category: string;
  content_hash: string;
  content_type: string;
  ingested_at: Date;
  metadata: null | string;
  published_at: Date | null;
  row_id: string;
  run_id: string;
  source: string;
  source_item_id: string;
  tags: string[];
  title: string;
}

/** The writer's (unexported) index-signature JSONObject row type. */
type WriterJsonObject = Parameters<managedwriter.JSONWriter["appendRows"]>[0][number];

const DEFAULT_MAX_REQUEST_BYTES = 8 * 1024 * 1024;

const DEFAULT_RETRY_SCHEDULE = Schedule.intersect(
  Schedule.recurs(3),
  Schedule.jittered(Schedule.exponential("200 millis")),
);

// --- Core (pure wiring, testable through the AppendRowsFn seam) ---

const identityKey = (row: RawItemRow): string =>
  JSON.stringify(RAW_ITEM_IDENTITY.map((column) => row[column]));

function collapseByIdentity(items: readonly RawItemRow[]): readonly RawItemRow[] {
  const latest = new Map<string, RawItemRow>();
  for (const item of items) {
    const key = identityKey(item);
    // Delete first so the surviving row takes the position of its last observation.
    latest.delete(key);
    latest.set(key, item);
  }
  return [...latest.values()];
}

const toJsonRow = (item: RawItemRow, ingestedAt: Date): JsonRow => ({
  category: item.category,
  content_hash: item.content_hash,
  content_type: item.content_type,
  ingested_at: ingestedAt,
  metadata: item.metadata == null ? null : JSON.stringify(item.metadata),
  published_at: item.published_at ? new Date(item.published_at) : null,
  row_id: item.row_id,
  run_id: item.run_id,
  source: item.source,
  source_item_id: item.source_item_id,
  tags: [...item.tags],
  title: item.title,
});

// UTF-8 bytes of the JSON encoding: an upper-bound proxy for the protobuf payload.
const sizeOf = (item: RawItemRow): number => Buffer.byteLength(JSON.stringify(toJsonRow(item, new Date(0))), "utf8") + 1;

function chunkByBytes(items: readonly RawItemRow[], maxBytes: number): RawItemRow[][] {
  const chunks: RawItemRow[][] = [];
  let current: RawItemRow[] = [];
  let bytes = 2;
  for (const item of items) {
    const size = sizeOf(item);
    if (current.length > 0 && bytes + size > maxBytes) {
      chunks.push(current);
      current = [];
      bytes = 2;
    }
    current.push(item);
    bytes += size;
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

export const makeBigQueryIngest = (deps: BigQueryIngestDeps): BigQueryIngest => {
  const now = deps.now ?? (() => new Date());
  const maxBytes = deps.maxRequestBytes ?? DEFAULT_MAX_REQUEST_BYTES;
  const retrySchedule = deps.retrySchedule ?? DEFAULT_RETRY_SCHEDULE;

  // ingested_at is stamped per attempt and strictly increases per writer: a
  // retry of a timed-out attempt that actually landed, or a second append of
  // the same item, is always newer, so compaction never meets an exact twin.
  let lastStamp = 0;
  const nextStamp = (): Date => {
    lastStamp = Math.max(now().getTime(), lastStamp + 1);
    return new Date(lastStamp);
  };
  const appendChunk = (chunk: readonly RawItemRow[]) =>
    Effect.suspend(() => {
      const stamp = nextStamp();
      return deps.appendRows(chunk.map((item) => toJsonRow(item, stamp)));
    }).pipe(Effect.retry({ schedule: retrySchedule, while: (e) => e.retryable === true }));

  return {
    appendItems: (items) => {
      if (items.length === 0) return Effect.succeed({ appendedCount: 0, collapsedCount: 0 });
      const rows = collapseByIdentity(items);
      const collapsedCount = items.length - rows.length;
      const oversized = rows.filter((row) => sizeOf(row) + 2 > maxBytes);
      if (oversized.length > 0) {
        // No request can carry these, so retrying is pointless; fail before writing anything.
        return Effect.fail(
          new BigQueryWriteError({
            details: oversized.slice(0, 10).map((row) => ({
              message: `${String(sizeOf(row))} bytes exceeds the ${String(maxBytes)}-byte request budget`,
              reason: "row too large",
              row_id: row.row_id,
            })),
            failedRows: oversized.length,
            message: `bq.append: ${String(oversized.length)} row(s) exceed the append request budget`,
            retryable: false,
            totalFailedRows: oversized.length,
          }),
        );
      }
      const chunks = chunkByBytes(rows, maxBytes);
      return Effect.gen(function* () {
        if (collapsedCount > 0) {
          yield* Effect.logWarning(
            `bq.append: collapsed ${String(collapsedCount)} duplicate row(s) by identity in one call; kept the last observation of each.`,
          );
        }
        for (const chunk of chunks) {
          yield* appendChunk(chunk);
        }
        return { appendedCount: rows.length, collapsedCount };
      }).pipe(
        Effect.withSpan("bqWrite.append", {
          attributes: { chunkCount: chunks.length, collapsedCount, itemCount: items.length },
        }),
      );
    },
  };
};

/**
 * Wrap a BigQueryIngest to inject `sourceDisplayName` into every row's
 * metadata, so rows are self-describing for downstream consumers.
 */
export function withDisplayName(ingest: BigQueryIngest, displayName: string): BigQueryIngest {
  return {
    appendItems: (items) =>
      ingest.appendItems(
        items.map((item) => ({
          ...item,
          metadata: {
            ...(typeof item.metadata === "object" && item.metadata !== null ? item.metadata : {}),
            sourceDisplayName: displayName,
          },
        })),
      ),
  };
}

// --- Storage Write API transport ---

const APPEND_TIMEOUT = "60 seconds";

export interface AppendResponse {
  readonly error?: null | { readonly code?: null | number; readonly message?: null | string };
  readonly rowErrors?: null | readonly { readonly index?: unknown; readonly message?: null | string }[];
}

/** The slice of `managedwriter.JSONWriter` the appender uses. */
export interface AppendWriter {
  appendRows(rows: JsonRow[]): { getResult(): Promise<AppendResponse> };
  close(): void;
}

/** Opens a JSONWriter on the table's `_default` stream. */
export const makeStorageWriteAppender = (
  table: RawItemsTable,
  resolveProjectId: () => Promise<string>,
): Effect.Effect<AppendRowsFn, never, Scope.Scope> =>
  Effect.gen(function* () {
    const client = new managedwriter.WriterClient();
    yield* Effect.addFinalizer(() => Effect.sync(() => client.close()));

    const openWriter = Effect.tryPromise({
      catch: (e) =>
        new BigQueryWriteError({ message: `Storage Write API connect failed: ${String(e)}`, retryable: true }),
      try: async () => {
        const projectId = table.projectId ?? (await resolveProjectId());
        const streamId = `projects/${projectId}/datasets/${table.dataset}/tables/${table.table}/streams/_default`;
        const stream = await client.getWriteStream({
          streamId,
          view: protos.google.cloud.bigquery.storage.v1.WriteStreamView.FULL,
        });
        if (!stream.tableSchema) {
          return Promise.reject(new Error(`no table schema returned for ${streamId}`));
        }
        const protoDescriptor = adapt.convertStorageSchemaToProto2Descriptor(stream.tableSchema, "root");
        const connection = await client.createStreamConnection({ streamId });
        return new managedwriter.JSONWriter({ connection, protoDescriptor });
      },
    });

    return yield* makeReconnectingAppender(openWriter);
  });

/**
 * Opens one writer lazily and reuses it. Any transport failure or timeout
 * closes it so the next attempt reconnects; Cloud Run may freeze an idle
 * instance long enough for the server to drop the stream.
 */
export const makeReconnectingAppender = (
  openWriter: Effect.Effect<AppendWriter, BigQueryWriteError>,
  timeout: Duration.DurationInput = APPEND_TIMEOUT,
): Effect.Effect<AppendRowsFn, never, Scope.Scope> =>
  Effect.gen(function* () {
    const ref = yield* SynchronizedRef.make<Option.Option<AppendWriter>>(Option.none());
    yield* Effect.addFinalizer(() =>
      SynchronizedRef.get(ref).pipe(Effect.map(Option.map((writer) => writer.close()))),
    );

    const acquire = SynchronizedRef.modifyEffect(ref, (current) =>
      Option.match(current, {
        onNone: () => Effect.map(openWriter, (writer) => [writer, Option.some(writer)] as const),
        onSome: (writer) => Effect.succeed([writer, current] as const),
      }),
    );

    const discard = (writer: AppendWriter) =>
      SynchronizedRef.update(ref, (current) => {
        if (Option.isSome(current) && current.value === writer) {
          writer.close();
          return Option.none();
        }
        return current;
      });

    return (rows: readonly JsonRow[]) =>
      Effect.gen(function* () {
        const writer = yield* acquire;
        const response: AppendResponse = yield* Effect.tryPromise({
          catch: (e) => new BigQueryWriteError({ message: `Storage Write API append failed: ${String(e)}`, retryable: true }),
          try: () => writer.appendRows([...rows]).getResult(),
        }).pipe(
          Effect.timeoutFail({
            duration: timeout,
            onTimeout: () => new BigQueryWriteError({ message: `Storage Write API append timed out after ${Duration.format(timeout)}`, retryable: true }),
          }),
          Effect.tapError(() => discard(writer)),
        );

        if (response.rowErrors && response.rowErrors.length > 0) {
          return yield* Effect.fail(
            new BigQueryWriteError({
              details: response.rowErrors.slice(0, 10).map((rowError) => ({
                message: rowError.message ?? "unknown",
                reason: `row ${String(rowError.index)}`,
                row_id: rows[Number(rowError.index)]?.row_id,
              })),
              failedRows: response.rowErrors.length,
              message: `Storage Write API rejected ${String(response.rowErrors.length)} of ${String(rows.length)} row(s)`,
              retryable: false,
              totalFailedRows: response.rowErrors.length,
            }),
          );
        }
        if (response.error?.code) {
          yield* discard(writer);
          return yield* Effect.fail(
            new BigQueryWriteError({
              failedRows: rows.length,
              message: `Storage Write API append error ${String(response.error.code)}: ${response.error.message ?? ""}`,
              retryable: true,
            }),
          );
        }
      }).pipe(Effect.withSpan("bqWrite.appendRows", { attributes: { rowCount: rows.length } }));
  });

export const BigQueryIngestLive = Layer.scoped(
  BigQueryIngest,
  Effect.gen(function* () {
    const client = yield* BigQueryClient;
    const appendRows = yield* makeStorageWriteAppender(
      { dataset: client.dataset, table: client.table },
      () => client.instance.getProjectId(),
    );
    return makeBigQueryIngest({ appendRows });
  }),
);
