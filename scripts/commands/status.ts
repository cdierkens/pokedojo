/**
 * `pnpm ops status` — Show ingest pipeline health
 *
 * Queries Firestore directly (no HTTP dependency) to show:
 * - Per-source health status (healthy/failing/stale/running)
 * - Last run timestamp and duration
 * - Items processed/failed
 */
import { Command, Options } from "@effect/cli";
import { decodeFirestoreDocOrFail, type FirestoreDecodeError, getDb, makeFirestoreReclassifyStore } from "@pokedojo/db";
import { getStatusSummary, type StatusSummary } from "@pokedojo/ingest-framework";
import { type IndexerReport, IndexerReportReadSchema } from "@pokedojo/types";
import { Data, Effect } from "effect";

import { RunTrackerLayer } from "../lib/firestore.js";

// --- Formatting ---

const HEALTH_ICONS: Record<string, string> = {
  failing: "✗",
  healthy: "✓",
  running: "●",
  stale: "⚠",
};

const HEALTH_LABELS: Record<string, string> = {
  failing: "failing",
  healthy: "healthy",
  running: "running",
  stale: "stale",
};

const OUTPUT_ICONS: Record<string, string> = {
  healthy: "✓",
  quiet: "◌",
  unknown: "?",
  "zero-output": "⚠",
};

const OUTPUT_LABELS: Record<string, string> = {
  healthy: "healthy",
  quiet: "quiet",
  unknown: "unknown",
  "zero-output": "zero-output",
};

const formatDuration = (ms: null | number): string => {
  if (ms === null) return "—";
  if (ms < 1000) return `${ms}ms`;
  const seconds = Math.floor(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  return remainingSeconds > 0 ? `${minutes}m ${remainingSeconds}s` : `${minutes}m`;
};

const formatTimeAgo = (isoDate: null | string): string => {
  if (!isoDate) return "never";
  const diff = Date.now() - new Date(isoDate).getTime();
  const hours = Math.floor(diff / (1000 * 60 * 60));
  if (hours < 1) {
    const minutes = Math.floor(diff / (1000 * 60));
    return `${minutes}m ago`;
  }
  if (hours < 48) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
};

const pad = (str: string, len: number): string =>
  str + " ".repeat(Math.max(0, len - str.length));

export const formatTable = (summary: StatusSummary): string => {
  const lines: string[] = [];

  // Header
  lines.push(
    `${pad("Source", 26)} ${pad("Status", 12)} ${pad("Output", 13)} ${pad("Last Output", 12)} ${pad("Last Run", 12)} ${pad("Duration", 10)} Items`
  );
  lines.push("─".repeat(101));

  // Rows
  for (const s of summary.sources) {
    const icon = HEALTH_ICONS[s.health] ?? "?";
    const label = HEALTH_LABELS[s.health] ?? s.health;
    const outputIcon = OUTPUT_ICONS[s.output.state] ?? "?";
    const outputLabel = OUTPUT_LABELS[s.output.state] ?? s.output.state;
    const lastOutput = s.output.lastOutputAt ? formatTimeAgo(s.output.lastOutputAt) : "none recent";
    const lastRunTime = s.lastRun ? formatTimeAgo(s.lastRun.completedAt ?? s.lastRun.startedAt) : "never";
    const duration = s.lastRun ? formatDuration(s.lastRun.durationMs) : "—";
    const items = s.lastRun
      ? `${s.lastRun.itemsProcessed}/${s.lastRun.itemsFailed}`
      : s.activeRun
        ? `${s.activeRun.itemsProcessed}/${s.activeRun.itemsFailed}`
        : "—";

    lines.push(
      `${pad(s.source, 26)} ${icon} ${pad(label, 10)} ${outputIcon} ${pad(outputLabel, 11)} ${pad(lastOutput, 12)} ${pad(lastRunTime, 12)} ${pad(duration, 10)} ${items}`
    );
  }

  // Summary footer
  lines.push("");
  lines.push(
    `Summary: ${summary.summary.healthy} healthy, ${summary.summary.failing} failing, ` +
    `${summary.summary.stale} stale, ${summary.summary.running} running, ` +
    `${summary.summary.zeroOutput} zero-output`
  );

  return lines.join("\n");
};

// --- Indexer report ---

class IndexerReportReadError extends Data.TaggedError("IndexerReportReadError")<{
  readonly cause: unknown;
}> {}

const readIndexerReport = (
  ruleset: string,
): Effect.Effect<IndexerReport | null, FirestoreDecodeError | IndexerReportReadError> =>
  Effect.gen(function* () {
    const snap = yield* Effect.tryPromise({
      catch: (cause) => new IndexerReportReadError({ cause }),
      try: () => getDb().collection("indexer_reports").doc(ruleset).get(),
    });
    if (!snap.exists) return null;
    return yield* decodeFirestoreDocOrFail(IndexerReportReadSchema)({
      collection: "indexer_reports",
      docId: ruleset,
      operation: "status",
      raw: snap.data(),
    });
  });

const describeIndexerError = (error: FirestoreDecodeError | IndexerReportReadError): string =>
  error._tag === "FirestoreDecodeError"
    ? `report malformed (${error.issue})`
    : `report unavailable (${String(error.cause)})`;

const readStandardZeroEntryCount = (): Effect.Effect<number, unknown> =>
  Effect.map(makeFirestoreReclassifyStore(getDb()).listEmptyLegalCardIds("standard"), (ids) => ids.length);

const formatIndexer = (report: IndexerReport | null, zeroEntryClassified: number): string => {
  if (report === null) return "card-function-indexer (standard): never run";
  const gaps = report.legalCount - (report.classified.before + report.classified.added);
  return [
    `card-function-indexer (${report.ruleset}): ran ${formatTimeAgo(report.ranAt)} in ${formatDuration(report.durationMs)}`,
    `  legal ${report.legalCount} · classified +${report.classified.added} (${report.classified.failed.length} failed) · embedded +${report.embedded.added} (${report.embedded.failed.length} failed)`,
    `  unclassified ${Math.max(0, gaps)} · zero-entry ${zeroEntryClassified} · low-confidence ${report.lowConfidence}`,
  ].join("\n");
};

// --- Command Definition ---

const jsonFlag = Options.boolean("json").pipe(
  Options.withDescription("Output as JSON instead of table format"),
  Options.withDefault(false),
);

export const statusCommand = Command.make("status", { json: jsonFlag }).pipe(
  Command.withDescription("Show ingest pipeline health status"),
  Command.withHandler(({ json }) =>
    Effect.gen(function* () {
      const summary = yield* getStatusSummary;
      const indexer = yield* Effect.either(readIndexerReport("standard"));
      const zeroEntryCount = yield* Effect.either(readStandardZeroEntryCount());

      if (json) {
        const indexerJson = indexer._tag === "Right"
          ? indexer.right === null
            ? null
            : { ...indexer.right, zeroEntryClassified: zeroEntryCount._tag === "Right" ? zeroEntryCount.right : indexer.right.zeroEntryClassified }
          : { error: describeIndexerError(indexer.left) };
        yield* Effect.sync(() => console.log(JSON.stringify({ ...summary, indexer: indexerJson }, null, 2)));
      } else {
        yield* Effect.sync(() => console.log(formatTable(summary)));
        const line =
          indexer._tag === "Right"
            ? formatIndexer(indexer.right, zeroEntryCount._tag === "Right" ? zeroEntryCount.right : (indexer.right?.zeroEntryClassified ?? 0))
            : `card-function-indexer: ${describeIndexerError(indexer.left)}`;
        yield* Effect.sync(() => console.log(`\n${line}`));
      }
    }).pipe(
      Effect.provide(RunTrackerLayer),
      Effect.catchAll((error) =>
        Effect.sync(() => {
          console.error("Failed to fetch status:", String(error));
          process.exitCode = 1;
        })
      ),
    )
  ),
);
