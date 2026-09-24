import { Schema as S } from "effect";

/**
 * The canonical set of ingest sources tracked by the health dashboard.
 * Shared by `@pokedojo/ingest-framework` (the pipeline's own status read) and
 * `@pokedojo/db` (the app-path read layer) so the two can never drift.
 */
export const TRACKED_INGEST_SOURCES = [
  "limitless-decklists",
  "limitless-matchups",
  "limitless-meta",
  "limitless-tournaments",
  "pokebeach-articles",
  "pokemon-news",
  "pokemoncard-articles",
  "reddit-posts",
  "tcgdex",
  "tcgplayer-articles",
  "twitter",
  "youtube-community",
  "youtube-vods",
] as const;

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

export const SourceStatusSchema = S.Struct({
  activeRun: S.NullOr(SourceActiveRunSchema),
  health: SourceHealthSchema,
  lastRun: S.NullOr(SourceRunSummarySchema),
  source: S.String,
});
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