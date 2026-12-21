import type { StatusSummary } from "@pokedojo/ingest-framework";
import type { IndexerReport } from "@pokedojo/types";

import { FirestoreDecodeError } from "@pokedojo/db";
import { Effect, Either } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  describeIndexerError,
  formatDuration,
  formatIndexer,
  formatTable,
  formatTimeAgo,
  handleStatusError,
  IndexerReportReadError,
  renderStatusJson,
  renderStatusText,
  statusCommand,
} from "./status.js";
import { parseCommandArgs } from "./test-cli.js";

const makeSummary = (): StatusSummary => ({
  sources: [
    {
      activeRun: null,
      health: "healthy",
      lastRun: {
        completedAt: "2026-12-21T10:00:00.000Z",
        durationMs: 65_000,
        errors: [],
        id: "run-healthy",
        itemsFailed: 2,
        itemsProcessed: 10,
        startedAt: "2026-12-21T09:58:55.000Z",
        status: "completed",
      },
      source: "tcgdex",
    },
    {
      activeRun: null,
      health: "failing",
      lastRun: null,
      source: "limitless",
    },
    {
      activeRun: {
        id: "run-active",
        itemsFailed: 0,
        itemsProcessed: 3,
        startedAt: "2026-12-21T10:00:00.000Z",
        totalDispatched: 5,
      },
      health: "running",
      lastRun: null,
      source: "youtube",
    },
    {
      activeRun: null,
      health: "stale",
      lastRun: null,
      source: "reddit",
    },
  ],
  summary: {
    failing: 1,
    healthy: 1,
    running: 1,
    stale: 1,
    totalSources: 4,
  },
});

const makeReport = (overrides: Partial<IndexerReport> = {}): IndexerReport => ({
  classified: { added: 12, before: 100, failed: ["SSP-001"] },
  durationMs: 5_000,
  embedded: { added: 8, before: 0, failed: [] },
  legalCount: 130,
  lowConfidence: 4,
  ranAt: new Date().toISOString(),
  ruleset: "standard",
  zeroEntryClassified: 2,
  ...overrides,
});

const ORIGINAL_EXIT_CODE = process.exitCode;

afterEach(() => {
  process.exitCode = ORIGINAL_EXIT_CODE;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("ops status", () => {
  it("parses the --json flag with a false default", async () => {
    expect(await parseCommandArgs(statusCommand, [])).toEqual({ json: false });
    expect(await parseCommandArgs(statusCommand, ["--json"])).toEqual({ json: true });
  });

  it("formats durations and relative times", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-21T12:00:00.000Z"));

    expect(formatDuration(null)).toBe("—");
    expect(formatDuration(500)).toBe("500ms");
    expect(formatDuration(5_000)).toBe("5s");
    expect(formatDuration(65_000)).toBe("1m 5s");
    expect(formatDuration(120_000)).toBe("2m");

    expect(formatTimeAgo(null)).toBe("never");
    expect(formatTimeAgo("2026-12-21T11:55:00.000Z")).toBe("5m ago");
    expect(formatTimeAgo("2026-12-21T10:30:00.000Z")).toBe("1h ago");
    expect(formatTimeAgo("2026-12-18T12:00:00.000Z")).toBe("3d ago");
  });

  it("renders the source health table with icons, item counts, and summary", () => {
    const table = formatTable(makeSummary());

    expect(table).toContain("Source");
    expect(table).toContain("tcgdex");
    expect(table).toContain("✓ healthy");
    expect(table).toContain("10/2");
    expect(table).toContain("1m 5s");
    expect(table).toContain("limitless");
    expect(table).toContain("✗ failing");
    expect(table).toContain("never");
    expect(table).toContain("youtube");
    expect(table).toContain("● running");
    expect(table).toContain("3/0");
    expect(table).toContain("reddit");
    expect(table).toContain("⚠ stale");
    expect(table).toContain("Summary: 1 healthy, 1 failing, 1 stale, 1 running");
  });

  it("formats the indexer report and its missing or error states", () => {
    expect(formatIndexer(null, 0)).toBe("card-function-indexer (standard): never run");

    const output = formatIndexer(makeReport(), 7);
    expect(output).toContain("card-function-indexer (standard): ran");
    expect(output).toContain("in 5s");
    expect(output).toContain("legal 130 · classified +12 (1 failed) · embedded +8 (0 failed)");
    expect(output).toContain("unclassified 18 · zero-entry 7 · low-confidence 4");
  });

  it("describes indexer read and decode errors", () => {
    expect(
      describeIndexerError(
        new FirestoreDecodeError({
          collection: "indexer_reports",
          docId: "standard",
          issue: "ranAt: missing",
          operation: "status",
        }),
      ),
    ).toBe("report malformed (ranAt: missing)");
    expect(
      describeIndexerError(new IndexerReportReadError({ cause: new Error("permission denied") })),
    ).toBe("report unavailable (Error: permission denied)");
  });

  it("renders JSON with indexer data and overrides zero-entry count when available", () => {
    const raw = renderStatusJson(makeSummary(), Either.right(makeReport()), Either.right(9));
    const output: unknown = JSON.parse(raw);

    expect(output).toMatchObject({
      indexer: {
        legalCount: 130,
        ruleset: "standard",
        zeroEntryClassified: 9,
      },
      summary: { failing: 1, healthy: 1, running: 1, stale: 1, totalSources: 4 },
    });
  });

  it("renders JSON indexer null and error branches", () => {
    const missing: unknown = JSON.parse(
      renderStatusJson(makeSummary(), Either.right(null), Either.right(0)),
    );
    expect(missing).toMatchObject({ indexer: null });

    const failed: unknown = JSON.parse(
      renderStatusJson(
        makeSummary(),
        Either.left(new IndexerReportReadError({ cause: new Error("unavailable") })),
        Either.left(new Error("ignore")),
      ),
    );
    expect(failed).toMatchObject({
      indexer: { error: "report unavailable (Error: unavailable)" },
    });
  });

  it("renders text status with table and indexer line", () => {
    const text = renderStatusText(makeSummary(), Either.right(makeReport()), Either.right(4));
    expect(text).toContain("Summary: 1 healthy, 1 failing, 1 stale, 1 running");
    expect(text).toContain("\n\ncard-function-indexer (standard): ran");
    expect(text).toContain("zero-entry 4");

    const failed = renderStatusText(
      makeSummary(),
      Either.left(
        new FirestoreDecodeError({
          collection: "indexer_reports",
          docId: "standard",
          issue: "missing ranAt",
          operation: "status",
        }),
      ),
      Either.right(0),
    );
    expect(failed).toContain("\n\ncard-function-indexer: report malformed (missing ranAt)");
  });

  it("error handler reports the failure and sets a failing exit code", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    process.exitCode = undefined;

    await Effect.runPromise(handleStatusError(new Error("firestore down")));

    expect(errorSpy).toHaveBeenCalledWith("Failed to fetch status:", "Error: firestore down");
    expect(process.exitCode).toBe(1);
  });
});
