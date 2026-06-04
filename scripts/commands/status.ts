/**
 * `pnpm ops status` — Show ingest pipeline health
 *
 * Queries Firestore directly (no HTTP dependency) to show:
 * - Per-source health status (healthy/failing/stale/running)
 * - Last run timestamp and duration
 * - Items processed/failed
 */
import { Args, Command, Options } from "@effect/cli";
import { Effect } from "effect";

import { getStatusSummary, type SourceStatus, type StatusSummary } from "@pokedojo/ingest-framework";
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

const formatDuration = (ms: number | null): string => {
  if (ms === null) return "—";
  if (ms < 1000) return `${ms}ms`;
  const seconds = Math.floor(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  return remainingSeconds > 0 ? `${minutes}m ${remainingSeconds}s` : `${minutes}m`;
};

const formatTimeAgo = (isoDate: string | null): string => {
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

const formatTable = (summary: StatusSummary): string => {
  const lines: string[] = [];

  // Header
  lines.push(
    `${pad("Source", 26)} ${pad("Status", 12)} ${pad("Last Run", 12)} ${pad("Duration", 10)} Items`
  );
  lines.push("─".repeat(75));

  // Rows
  for (const s of summary.sources) {
    const icon = HEALTH_ICONS[s.health] ?? "?";
    const label = HEALTH_LABELS[s.health] ?? s.health;
    const lastRunTime = s.lastRun ? formatTimeAgo(s.lastRun.completedAt ?? s.lastRun.startedAt) : "never";
    const duration = s.lastRun ? formatDuration(s.lastRun.durationMs) : "—";
    const items = s.lastRun
      ? `${s.lastRun.itemsProcessed}/${s.lastRun.itemsFailed}`
      : s.activeRun
        ? `${s.activeRun.itemsProcessed}/${s.activeRun.itemsFailed}`
        : "—";

    lines.push(
      `${pad(s.source, 26)} ${icon} ${pad(label, 10)} ${pad(lastRunTime, 12)} ${pad(duration, 10)} ${items}`
    );
  }

  // Summary footer
  lines.push("");
  lines.push(
    `Summary: ${summary.summary.healthy} healthy, ${summary.summary.failing} failing, ` +
    `${summary.summary.stale} stale, ${summary.summary.running} running`
  );

  return lines.join("\n");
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

      if (json) {
        yield* Effect.sync(() => console.log(JSON.stringify(summary, null, 2)));
      } else {
        yield* Effect.sync(() => console.log(formatTable(summary)));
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
