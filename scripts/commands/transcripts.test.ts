import type { Exit } from "effect";

import { Cause, Effect, Logger, Option } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { BigQueryIngest as BigQueryIngestService } from "../../apps/ingest/src/bigquery/ingest.js";
import type { RawItemRow } from "../../apps/ingest/src/bigquery/schema.js";
import type { TranscriptService } from "../../apps/ingest/src/youtube/index.js";

import { BigQueryWriteError } from "../../apps/ingest/src/bigquery/errors.js";
import { BigQueryIngest } from "../../apps/ingest/src/bigquery/ingest.js";
import { TranscriptFetchError } from "../../apps/ingest/src/youtube/index.js";
import { parseCommandArgs } from "./test-cli.js";
import {
  formatSummary,
  runTranscriptsBackfill,
  type TranscriptBackfillDeps,
  TranscriptBackfillFailedError,
  transcriptsCommand,
} from "./transcripts.js";

const makeRow = (id: string, title = `Video ${id}`): RawItemRow => ({
  category: "community",
  content_hash: `hash-${id}`,
  content_type: "vod_transcript",
  ingested_at: "2026-10-01T00:00:00.000Z",
  metadata: { channel: "Example" },
  published_at: null,
  row_id: `youtube:vod:${id}`,
  run_id: "run-original",
  source: "youtube",
  source_item_id: id,
  tags: ["tcg"],
  title,
});

const failureOf = <A, E>(exit: Exit.Exit<A, E>): E | undefined => {
  if (exit._tag !== "Failure") return undefined;
  const failure = Cause.failureOption(exit.cause);
  return Option.isSome(failure) ? failure.value : undefined;
};

const captureLogs = () => {
  const logs: string[] = [];
  const logger = Logger.replace(
    Logger.defaultLogger,
    Logger.make(({ message }) => {
      logs.push(Array.isArray(message) ? message.map(String).join(" ") : String(message));
    }),
  );
  return { logger, logs };
};

const makeHarness = (options: {
  appendFailure?: BigQueryWriteError;
  candidates: readonly RawItemRow[];
  transcript?: (videoId: string) => ReturnType<TranscriptService["getTranscript"]>;
} = { candidates: [] }) => {
  const discoverCalls: (undefined | { limit?: number })[] = [];
  const transcriptCalls: string[] = [];
  const appendCalls: (readonly RawItemRow[])[] = [];
  let transcriptServiceCreated = 0;
  const ingest: BigQueryIngestService = {
    appendItems: (items) => {
      appendCalls.push(items);
      return options.appendFailure === undefined
        ? Effect.succeed({ appendedCount: items.length, collapsedCount: 0 })
        : Effect.fail(options.appendFailure);
    },
  };
  const deps: TranscriptBackfillDeps = {
    discoverMissingTranscripts: (opts) => {
      discoverCalls.push(opts);
      return Effect.succeed(options.candidates);
    },
    makeTranscriptService: () => {
      transcriptServiceCreated++;
      return {
        getTranscript: (videoId) => {
          transcriptCalls.push(videoId);
          return options.transcript?.(videoId) ??
            Effect.succeed([{ duration: 1000, lang: "en", offset: 0, text: `text ${videoId}` }]);
        },
      };
    },
    newRunId: () => "transcripts-backfill-test",
  };
  const run = (args: {
    batch?: number;
    concurrency?: number;
    delay?: number;
    dryRun?: boolean;
    json?: boolean;
    limit?: Option.Option<number>;
  } = {}) =>
    runTranscriptsBackfill(
      {
        batch: args.batch ?? 10,
        concurrency: args.concurrency ?? 2,
        delay: args.delay ?? 0,
        dryRun: args.dryRun ?? false,
        json: args.json ?? false,
        limit: args.limit ?? Option.none(),
      },
      deps,
    ).pipe(Effect.provideService(BigQueryIngest, ingest));
  return {
    appendCalls,
    discoverCalls,
    run,
    get transcriptCalls() {
      return transcriptCalls;
    },
    get transcriptServiceCreated() {
      return transcriptServiceCreated;
    },
  };
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("ops transcripts backfill", () => {
  it("parses defaults and explicit options", async () => {
    expect(await parseCommandArgs(transcriptsCommand, [])).toEqual({
      batch: 10,
      concurrency: 2,
      delay: 8000,
      dryRun: false,
      json: false,
      limit: Option.none(),
    });
    expect(
      await parseCommandArgs(transcriptsCommand, [
        "--batch",
        "5",
        "--concurrency",
        "3",
        "--delay",
        "0",
        "--dry-run",
        "--json",
        "--limit",
        "7",
      ]),
    ).toEqual({
      batch: 5,
      concurrency: 3,
      delay: 0,
      dryRun: true,
      json: true,
      limit: Option.some(7),
    });
  });

  it("dry-run lists candidates without fetching or writing", async () => {
    const harness = makeHarness({
      candidates: [makeRow("vid-1", "Finals game 1"), makeRow("vid-2", "Finals game 2")],
    });
    const { logger, logs } = captureLogs();

    await Effect.runPromise(harness.run({ dryRun: true, limit: Option.some(2) }).pipe(Effect.provide(logger)));

    expect(harness.discoverCalls).toEqual([{ limit: 2 }]);
    expect(harness.transcriptServiceCreated).toBe(0);
    expect(harness.transcriptCalls).toEqual([]);
    expect(harness.appendCalls).toEqual([]);
    expect(logs.join("\n")).toContain("Found 2 videos needing transcripts.");
    expect(logs.join("\n")).toContain("  vid-1 — Finals game 1");
    expect(logs.join("\n")).toContain("  vid-2 — Finals game 2");
  });

  it("stops without writing when no videos are missing transcripts", async () => {
    const harness = makeHarness({ candidates: [] });
    const { logger, logs } = captureLogs();

    await Effect.runPromise(harness.run().pipe(Effect.provide(logger)));

    expect(harness.transcriptServiceCreated).toBe(0);
    expect(harness.appendCalls).toEqual([]);
    expect(logs.join("\n")).toContain("No videos found with missing transcripts.");
  });

  it("apply fetches transcripts and appends rows with the backfill run id", async () => {
    const harness = makeHarness({
      candidates: [makeRow("vid-1"), makeRow("vid-2")],
      transcript: (videoId) =>
        Effect.succeed([
          { duration: 1000, lang: "en", offset: 0, text: `hello ${videoId}` },
          { duration: 1000, lang: "en", offset: 1000, text: "world" },
        ]),
    });
    const { logger, logs } = captureLogs();

    await Effect.runPromise(harness.run({ batch: 2, delay: 0 }).pipe(Effect.provide(logger)));

    expect(harness.transcriptCalls).toEqual(["vid-1", "vid-2"]);
    expect(harness.appendCalls).toHaveLength(1);
    const rows = harness.appendCalls[0] ?? [];
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      content_type: "vod_transcript",
      row_id: "youtube:vod:vid-1",
      run_id: "transcripts-backfill-test",
      source_item_id: "vid-1",
    });
    expect(rows[0]?.metadata).toMatchObject({
      channel: "Example",
      transcript_text: "hello vid-1 world",
    });
    expect(logs.join("\n")).toContain("Fetched:     2");
    expect(logs.join("\n")).toContain("Errors:      0");
  });

  it("splits candidates into batches and appends once per batch", async () => {
    const harness = makeHarness({
      candidates: [makeRow("vid-1"), makeRow("vid-2"), makeRow("vid-3")],
    });
    const { logger } = captureLogs();

    await Effect.runPromise(harness.run({ batch: 2, delay: 0 }).pipe(Effect.provide(logger)));

    expect(harness.appendCalls.map((batch) => batch.map((row) => row.source_item_id))).toEqual([
      ["vid-1", "vid-2"],
      ["vid-3"],
    ]);
  });

  it("records unavailable captions with the sentinel row", async () => {
    const harness = makeHarness({
      candidates: [makeRow("vid-none")],
      transcript: () => Effect.succeed(null),
    });
    const { logger, logs } = captureLogs();

    await Effect.runPromise(harness.run().pipe(Effect.provide(logger)));

    expect(harness.appendCalls).toHaveLength(1);
    expect(harness.appendCalls[0]?.[0]?.metadata).toMatchObject({
      transcript_text: "__unavailable__",
    });
    expect(logs.join("\n")).toContain("Unavailable: 1");
    expect(logs.join("\n")).toContain("sentinel written");
  });

  it("fails after reporting transcript fetch errors without appending a row", async () => {
    const harness = makeHarness({
      candidates: [makeRow("vid-err")],
      transcript: (videoId) =>
        Effect.fail(new TranscriptFetchError(videoId, "Transcript fetch failed: timeout")),
    });
    const { logger, logs } = captureLogs();

    const exit = await Effect.runPromiseExit(harness.run().pipe(Effect.provide(logger)));

    const error = failureOf(exit);
    expect(error).toBeInstanceOf(TranscriptBackfillFailedError);
    if (error instanceof TranscriptBackfillFailedError) {
      expect(error.errors).toEqual([
        { error: "Transcript fetch failed: timeout", videoId: "vid-err" },
      ]);
      expect(error.total).toBe(1);
      expect(error.message).toBe("Transcript backfill recorded 1 error(s) while processing 1 video(s)");
    }
    expect(harness.appendCalls).toEqual([]);
    expect(logs.join("\n")).toContain("vid-err — error: Transcript fetch failed: timeout");
    expect(logs.join("\n")).toContain("Errors:      1");
  });

  it("fails after printing JSON when the BigQuery append fails", async () => {
    const harness = makeHarness({
      appendFailure: new BigQueryWriteError({ message: "quota exceeded", retryable: true }),
      candidates: [makeRow("vid-1"), makeRow("vid-2")],
    });
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const { logger } = captureLogs();

    const exit = await Effect.runPromiseExit(
      harness.run({ batch: 2, json: true }).pipe(Effect.provide(logger)),
    );

    const error = failureOf(exit);
    expect(error).toBeInstanceOf(TranscriptBackfillFailedError);
    if (error instanceof TranscriptBackfillFailedError) {
      expect(error.errors).toHaveLength(2);
      expect(error.total).toBe(2);
      expect(error.message).toBe("Transcript backfill recorded 2 error(s) while processing 2 video(s)");
    }
    expect(harness.appendCalls).toHaveLength(1);
    expect(logSpy).toHaveBeenCalledTimes(1);
    const raw = logSpy.mock.calls[0]?.[0];
    expect(typeof raw).toBe("string");
    if (typeof raw === "string") {
      const summary: unknown = JSON.parse(raw);
      expect(summary).toMatchObject({
        errors: [
          { error: "BQ append failed: quota exceeded", videoId: "vid-1" },
          { error: "BQ append failed: quota exceeded", videoId: "vid-2" },
        ],
        fetched: 0,
        total: 2,
        unavailable: 0,
      });
    }
  });

  it("formats the text summary with error details and truncation", () => {
    const errors = Array.from({ length: 22 }, (_, i) => ({
      error: `failed ${String(i)}`,
      videoId: `vid-${String(i)}`,
    }));
    const output = formatSummary({ errors, fetched: 3, total: 25, unavailable: 1 });

    expect(output).toContain("Fetched:     3");
    expect(output).toContain("Unavailable: 1");
    expect(output).toContain("Errors:      22");
    expect(output).toContain("Total:       25");
    expect(output).toContain("vid-0: failed 0");
    expect(output).toContain("... and 2 more");
  });
});
