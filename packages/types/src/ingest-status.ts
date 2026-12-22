import { Schema as S } from "effect";

/**
 * Per-source cadence and output expectations for health classification.
 * Shared by `@pokedojo/ingest-framework` (pipeline status) and `@pokedojo/db`
 * (app-path read layer) so schedule-aware thresholds cannot drift.
 */
export const SourceCadenceSchema = S.Literal("daily", "weekly");
export type SourceCadence = S.Schema.Type<typeof SourceCadenceSchema>;

export const SourceOutputPolicySchema = S.Literal("quiet", "required");
export interface IngestSourceHealthConfig {
  readonly cadence: SourceCadence;
  /** Expected cadence of actual output rows; can be slower than the run schedule. */
  readonly outputCadence: SourceCadence;
  readonly outputPolicy: SourceOutputPolicy;
}

export type SourceOutputPolicy = S.Schema.Type<typeof SourceOutputPolicySchema>;

const DAILY_REQUIRED: IngestSourceHealthConfig = {
  cadence: "daily",
  outputCadence: "daily",
  outputPolicy: "required",
};
const DAILY_WEEKLY_OUTPUT: IngestSourceHealthConfig = {
  cadence: "daily",
  outputCadence: "weekly",
  outputPolicy: "required",
};
const DAILY_QUIET: IngestSourceHealthConfig = {
  cadence: "daily",
  outputCadence: "daily",
  outputPolicy: "quiet",
};
const WEEKLY_REQUIRED: IngestSourceHealthConfig = {
  cadence: "weekly",
  outputCadence: "weekly",
  outputPolicy: "required",
};

export const INGEST_SOURCE_HEALTH_CONFIG: Readonly<Record<string, IngestSourceHealthConfig>> = {
  "limitless-decklists": DAILY_REQUIRED,
  "limitless-matchups": DAILY_REQUIRED,
  "limitless-meta": WEEKLY_REQUIRED,
  "limitless-play-decklists": DAILY_REQUIRED,
  "limitless-tournaments": DAILY_REQUIRED,
  "pokebeach-articles": DAILY_REQUIRED,
  "pokegym-articles": DAILY_REQUIRED,
  "pokemon-news": DAILY_REQUIRED,
  "pokemoncard-articles": DAILY_REQUIRED,
  "reddit-posts": DAILY_REQUIRED,
  "rss-feeds": DAILY_WEEKLY_OUTPUT,
  tcgdex: DAILY_QUIET,
  "tcgplayer-articles": DAILY_REQUIRED,
  twitter: DAILY_REQUIRED,
  "youtube-community": DAILY_REQUIRED,
  "youtube-creators": DAILY_REQUIRED,
  "youtube-vods": DAILY_REQUIRED,
};

/**
 * The canonical set of ingest sources tracked by the health dashboard.
 * Shared by `@pokedojo/ingest-framework` (the pipeline's own status read) and
 * `@pokedojo/db` (the app-path read layer) so the two can never drift.
 */
export const TRACKED_INGEST_SOURCES: readonly string[] = Object.keys(INGEST_SOURCE_HEALTH_CONFIG);

const DEFAULT_SOURCE_HEALTH_CONFIG = DAILY_REQUIRED;

export const getSourceHealthConfig = (source: string): IngestSourceHealthConfig =>
  INGEST_SOURCE_HEALTH_CONFIG[source] ?? DEFAULT_SOURCE_HEALTH_CONFIG;

/**
 * Ingest source status — the web-facing read model for pipeline health.
 * Produced by `@pokedojo/db`'s IngestStatusQueries; consumed by the /showcase
 * route. Mirrors the health classification of the ingest run tracker.
 */
export const SourceHealthSchema = S.Literal("failing", "healthy", "running", "stale");
export type SourceHealth = S.Schema.Type<typeof SourceHealthSchema>;

export const SourceRunStatusSchema = S.Literal(
  "completed",
  "completed_with_errors",
  "dispatched",
  "dispatching",
  "failed",
  "running",
);
export type SourceRunStatus = S.Schema.Type<typeof SourceRunStatusSchema>;

/** Summary of a source's most recent completed/terminal run. */
export const SourceRunSummarySchema = S.Struct({
  completedAt: S.NullOr(S.String),
  durationMs: S.NullOr(S.Number),
  errors: S.Array(S.String),
  id: S.String,
  itemsFailed: S.Number,
  itemsProcessed: S.Number,
  startedAt: S.String,
  status: SourceRunStatusSchema,
});
export type SourceRunSummary = S.Schema.Type<typeof SourceRunSummarySchema>;

/** A run currently in progress (dispatched/dispatching/running). */
export const SourceActiveRunSchema = S.Struct({
  id: S.String,
  itemsFailed: S.Number,
  itemsProcessed: S.Number,
  startedAt: S.String,
  status: SourceRunStatusSchema,
});
export type SourceActiveRun = S.Schema.Type<typeof SourceActiveRunSchema>;

export const SourceOutputStateSchema = S.Literal("healthy", "quiet", "unknown", "zero-output");
export type SourceOutputState = S.Schema.Type<typeof SourceOutputStateSchema>;

export const SourceOutputSchema = S.Struct({
  consecutiveZeroRuns: S.Number,
  lastOutputAt: S.NullOr(S.String),
  state: SourceOutputStateSchema,
});
export type SourceOutput = S.Schema.Type<typeof SourceOutputSchema>;

export const SourceStatusSchema = S.Struct({
  activeRun: S.NullOr(SourceActiveRunSchema),
  health: SourceHealthSchema,
  lastRun: S.NullOr(SourceRunSummarySchema),
  output: SourceOutputSchema,
  source: S.String,
});
/** Minimal run fields both status read paths share for classification. */
export interface SourceRunHealthSnapshot {
  readonly completedAt: Date | null;
  readonly itemsProcessed: number;
  readonly startedAt: Date;
  readonly status: SourceRunStatus;
}

export type SourceStatus = S.Schema.Type<typeof SourceStatusSchema>;

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const RUN_STALE_GRACE_MS = DAY_MS;

/** Recent-run window used for zero-output detection; also caps consecutive count. */
export const RECENT_RUNS_LIMIT = 15;

const CADENCE_INTERVAL_MS: Readonly<Record<SourceCadence, number>> = {
  daily: DAY_MS,
  weekly: 7 * DAY_MS,
};

const OUTPUT_STALE_AFTER_MS: Readonly<Record<SourceCadence, number>> = {
  daily: 3 * DAY_MS,
  weekly: 14 * DAY_MS,
};

export const runStaleAfterMs = (cadence: SourceCadence): number =>
  CADENCE_INTERVAL_MS[cadence] + RUN_STALE_GRACE_MS;

export const outputStaleAfterMs = (outputCadence: SourceCadence): number =>
  OUTPUT_STALE_AFTER_MS[outputCadence];

const zeroOutputRunThreshold = (cadence: SourceCadence, outputCadence: SourceCadence): number =>
  Math.max(1, Math.ceil(outputStaleAfterMs(outputCadence) / CADENCE_INTERVAL_MS[cadence]));

const isCompletedStatus = (status: SourceRunStatus): boolean =>
  status === "completed" || status === "completed_with_errors";

export const classifySourceOutput = (args: {
  readonly cadence: SourceCadence;
  readonly now: Date;
  readonly outputCadence: SourceCadence;
  readonly outputPolicy: SourceOutputPolicy;
  readonly recentRuns: readonly SourceRunHealthSnapshot[];
}): SourceOutput => {
  const completedRuns = [...args.recentRuns]
    .filter((run) => isCompletedStatus(run.status))
    .sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime());

  if (completedRuns.length === 0) {
    return { consecutiveZeroRuns: 0, lastOutputAt: null, state: "unknown" };
  }

  let consecutiveZeroRuns = 0;
  let lastOutputAt: Date | null = null;
  for (const run of completedRuns) {
    if (run.itemsProcessed > 0) {
      lastOutputAt = run.completedAt ?? run.startedAt;
      break;
    }
    consecutiveZeroRuns += 1;
  }

  const lastOutputAtIso = lastOutputAt?.toISOString() ?? null;
  const ageMs = lastOutputAt ? args.now.getTime() - lastOutputAt.getTime() : null;
  const outputIsFresh = ageMs !== null && ageMs <= outputStaleAfterMs(args.outputCadence);

  if (args.outputPolicy === "quiet") {
    return {
      consecutiveZeroRuns,
      lastOutputAt: lastOutputAtIso,
      state: outputIsFresh ? "healthy" : "quiet",
    };
  }

  const isZeroOutput = consecutiveZeroRuns >= zeroOutputRunThreshold(args.cadence, args.outputCadence) ||
    (lastOutputAt !== null && !outputIsFresh);

  return {
    consecutiveZeroRuns,
    lastOutputAt: lastOutputAtIso,
    state: isZeroOutput ? "zero-output" : "healthy",
  };
};

export const classifySourceHealth = (args: {
  readonly activeRun: null | SourceRunHealthSnapshot;
  readonly lastRun: null | SourceRunHealthSnapshot;
  readonly now: Date;
  readonly recentRuns: readonly SourceRunHealthSnapshot[];
  readonly source: string;
}): { readonly health: SourceHealth; readonly output: SourceOutput } => {
  const config = getSourceHealthConfig(args.source);
  let health: SourceHealth;

  if (args.activeRun) {
    health = "running";
  } else if (!args.lastRun) {
    health = "stale";
  } else if (args.lastRun.status === "failed" || args.lastRun.status === "completed_with_errors") {
    health = "failing";
  } else if (args.lastRun.status !== "completed") {
    health = "running";
  } else {
    const anchor = args.lastRun.completedAt ?? args.lastRun.startedAt;
    health = args.now.getTime() - anchor.getTime() > runStaleAfterMs(config.cadence)
      ? "stale"
      : "healthy";
  }

  return {
    health,
    output: classifySourceOutput({
      cadence: config.cadence,
      now: args.now,
      outputCadence: config.outputCadence,
      outputPolicy: config.outputPolicy,
      recentRuns: args.recentRuns,
    }),
  };
};

/**
 * Authored catalog entry for an ingest source — id (the source key used by
 * dispatch/status), human name, one-line description, content type, and whether
 * it is health-tracked in the run dashboard.
 */
export const SourceCatalogEntrySchema = S.Struct({
  contentType: S.String,
  description: S.String,
  id: S.String,
  name: S.String,
  tracked: S.Boolean,
});
export type SourceCatalogEntry = S.Schema.Type<typeof SourceCatalogEntrySchema>;