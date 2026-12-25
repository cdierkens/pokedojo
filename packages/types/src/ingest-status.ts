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
  "youtube-vods": DAILY_WEEKLY_OUTPUT,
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
  /** Actual raw rows written. Legacy run docs lack this; fall back to itemsProcessed. */
  readonly rowsWritten?: number;
  readonly startedAt: Date;
  readonly status: SourceRunStatus;
}

export type SourceStatus = S.Schema.Type<typeof SourceStatusSchema>;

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