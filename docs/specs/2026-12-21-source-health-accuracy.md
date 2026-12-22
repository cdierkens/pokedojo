# Technical spec: schedule-aware and output-aware source health (#567)

## Problem

Source health disagrees with the scheduler and with what sources actually
produce:

- `TRACKED_INGEST_SOURCES` lists 13 ids while 17 scheduled sources write runs.
- Both status classifiers use a flat 48-hour staleness threshold, so weekly
  `limitless-meta` is stale 5 days of every 7.
- Health only looks at the latest run, so sources completing with zero items
  (`twitter`, `youtube-vods`) stay green forever.

## Decisions

- Cadence and output-policy metadata live in a shared map in `@pokedojo/types`,
  consumed by both `@pokedojo/ingest-framework` and `@pokedojo/db`.
- `SourceStatus` gains an additive `output` signal. Existing `health` values
  are unchanged. The signal is shown by `pnpm ops status` and `/showcase`, and
  a sustained zero-output run emits a structured warning that Pulumi monitoring
  alerts on.
- Sources may declare an intentionally quiet output policy (`tcgdex`). Quiet
  sources still show run health and last-output age, but do not enter the
  zero-output state on normal quiet days.
- Source schedules and data collection behavior do not change.

## Shared types and pure logic (`packages/types/src/ingest-status.ts`)

```ts
export type SourceCadence = "daily" | "weekly";
export type SourceOutputPolicy = "quiet" | "required";

export interface IngestSourceHealthConfig {
  readonly cadence: SourceCadence;       // run schedule
  readonly outputCadence: SourceCadence; // expected output cadence (rss-feeds runs daily, outputs weekly)
  readonly outputPolicy: SourceOutputPolicy;
}

export const TRACKED_INGEST_SOURCES: readonly string[]; // derived from config, 17 ids

export const RECENT_RUNS_LIMIT = 15;

export const SourceOutputStateSchema = S.Literal(
  "healthy",
  "quiet",
  "unknown",
  "zero-output",
);
export type SourceOutputState = S.Schema.Type<typeof SourceOutputStateSchema>;

export const SourceOutputSchema = S.Struct({
  consecutiveZeroRuns: S.Number,
  lastOutputAt: S.NullOr(S.String),
  state: SourceOutputStateSchema,
});
export type SourceOutput = S.Schema.Type<typeof SourceOutputSchema>;

export interface SourceRunHealthSnapshot {
  readonly completedAt: Date | null;
  readonly itemsProcessed: number;
  readonly startedAt: Date;
  readonly status: SourceRunStatus;
}

export function classifySourceHealth(args: {
  readonly activeRun: SourceRunHealthSnapshot | null;
  readonly lastRun: SourceRunHealthSnapshot | null;
  readonly now: Date;
  readonly recentRuns: readonly SourceRunHealthSnapshot[];
  readonly source: string;
}): { readonly health: SourceHealth; readonly output: SourceOutput };
```

Thresholds:

- Run staleness: `cadence interval + 24h` (`daily` = 48h, `weekly` = 8d).
- Output freshness for `required` sources: `daily` = 72h / 3
  consecutive zero runs; `weekly` = 14d / 2 weekly runs. `rss-feeds` keeps
  the daily run cadence but has the weekly output cadence because its podcast
  feed updates weekly.
- Output history uses completed/`completed_with_errors` runs, newest first.
  `lastOutputAt` is the completion/start anchor of the newest run with
  `itemsProcessed > 0` in the recent-run window. A completed run is the raw
  output signal for `raw_items` work units.
- `quiet` sources report `quiet` once output is older than the freshness
  window, never `zero-output`.
- No completed run in the recent window => `unknown`.

`SourceStatusSchema` adds `output: SourceOutputSchema`; existing fields stay
unchanged.

## Read paths

- `packages/ingest-framework/src/run-store.ts`: add
  `getRecentRuns(source, limit): Effect.Effect<readonly IngestRun[], TrackerError>`
  querying `source == source`, ordered by `startedAt desc`, limited.
- `packages/ingest-framework/src/status.ts`: fetch recent runs alongside latest
  and active runs; classify through `classifySourceHealth`.
- `packages/db/src/queries/ingest-status-firestore.ts`: fetch decoded recent
  runs using the same bounded query; classify through the same
  `classifySourceHealth`. Remove the flat `STALE_THRESHOLD_MS`.

## Output alerting

- `apps/ingest/src/orchestration/dispatch-orchestrator.ts`: when a dispatch
  discovers zero units (a completed zero-output run), read recent runs and
  classify output. If state is `zero-output`, log warning
  `"Source completed with zero output"` with `source` and count annotations.
- `infra/ingest-monitoring.ts`: log-based metric `pokedojo/ingest_zero_output`
  plus an alert policy on that metric. No scheduler/source changes.

## Display

- `scripts/commands/status.ts`: add an Output column and zero-output summary
  count.
- `apps/web/app/features/showcase/demo-artifacts.ts`: mark the four missing
  scheduled sources as tracked (17 total).
- `apps/web/app/routes/showcase.tsx`: show `zero-output` / `quiet` output
  badges; leave healthy output unbadged.

## Tests

- `packages/ingest-framework/src/status.test.ts`: weekly source is healthy
  within its cadence (5 days) and stale after cadence + grace; zero-output
  source reports `zero-output`; quiet source reports `quiet`; all 17 tracked
  sources appear.
- `packages/db/src/queries/ingest-status-firestore.test.ts`: same cadence and
  zero-output coverage through the Firestore read path, including 17 tracked
  sources.
- `apps/ingest/src/orchestration/dispatch-orchestrator.test.ts`: zero-unit run
  logs the alertable zero-output warning when threshold is met; quiet source
  does not.
- `apps/web/app/features/showcase/demo-artifacts.test.ts`: 18 catalog entries
  with the 17 tracked ids matching `TRACKED_SOURCES`.
- `apps/web/app/features/showcase/showcase-loader.test.ts`: fixture includes
  the additive `output` field.

## Verification

- `pnpm lint`
- `pnpm typecheck`
- `pnpm test`
- targeted status/db tests
- `pnpm ops status` (read-only manual QA if credentials available)
- `pulumi preview` for the monitoring change (preview only, no cloud mutation)
