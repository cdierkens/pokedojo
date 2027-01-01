export { BatchLoader, BatchLoaderLive } from "./batch-loader.js";
export {
  DiscoverError,
  EnqueueError,
  FetchError,
  FirestoreIndexMissingError,
  FirestoreNotFoundError,
  FirestorePermissionError,
  LoadError,
  RunTrackerError,
  SourceMutexError,
  TransformError,
  UnknownSourceError,
} from "./errors.js";
export {
  PipelineChainError,
  PipelineInputReadError,
  PipelineIntermediateReadError,
  PipelineNotRegisteredError,
  PipelineOutputWriteError,
  PipelinePassError,
  PipelineUnitAlreadyProcessedError,
} from "./pipeline-errors.js";
export { makePipelineUnitId, parsePipelineUnitId, PipelineRunTracker } from "./pipeline-tracker.js";
export type { ChainResult, OrphanedUnit } from "./pipeline-tracker.js";
export { PipelineOrchestrator } from "./pipeline.js";
export type {
  DistributedPipeline,
  PipelineDispatchError,
  PipelineDispatchParams,
  PipelineDispatchResult,
  PipelineInputQueryConfig,
  PipelinePassConfig,
  PipelineTaskPayload,
  PipelineWorkError,
  PipelineWorkResult,
} from "./pipeline.js";
export {
  compactRawItemsStatement,
  latestRawItems,
  RAW_ITEM_IDENTITY,
  rawItemsDuplicateReportQuery,
  rawItemsTableFromEnv,
  tableRef,
} from "./raw-items.js";
export type { RawItemsRelation, RawItemsSlice, RawItemsTable } from "./raw-items.js";
export { RunCompletion, RunCompletionLive } from "./run-completion.js";
export { RunStore, RunStoreLive } from "./run-store.js";
export {
  classifyFirestoreError,
  docToIngestRun,
  extractGrpcCode,
  extractIndexUrl,
  INGEST_RUNS_COLLECTION,
  toDate,
  UNITS_SUBCOLLECTION,
} from "./run-tracker-shared.js";
export type {
  FirestoreTransaction,
  IngestFirestoreClient,
  TrackerError,
} from "./run-tracker-shared.js";
export { generateSearchTokens } from "./search-tokens.js";
export { SourceMutex, SourceMutexLive } from "./source-mutex.js";
export type {
  DiscoverContext,
  Source,
  WatermarkContext,
  WorkContext,
  WorkResult,
} from "./source.js";
export { isTransientError, TransientWorkError, WorkError } from "./source.js";
export { StaleUnitSweeper, StaleUnitSweeperLive } from "./stale-unit-sweeper.js";
export type { SweepResult, SweepRunResult } from "./stale-unit-sweeper.js";
export { getStatusSummary, KNOWN_SOURCES } from "./status.js";
export type {
  ActiveRunSummary,
  RunSummary,
  SourceHealth,
  SourceStatus,
  StatusSummary,
} from "./status.js";
export type { IngestRun, RunStats, WorkUnit } from "./types.js";
export type { ClaimResult, UnitRecord, UnitStatus, UnitTransition } from "./unit-record.js";
export { UnitTracker, UnitTrackerLive } from "./unit-tracker.js";
export { createWatermarkedSource } from "./watermarked-source.js";
export type { WatermarkedDiscoverContext, WatermarkedSourceConfig } from "./watermarked-source.js";
export { dedupeUnits } from "./watermarked-source.js";
