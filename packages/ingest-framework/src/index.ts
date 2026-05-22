// Adapters
export { tcgdexCardsSource } from "./adapters/tcgdex-cards.js";

export type { TcgdexCardsConfig } from "./adapters/tcgdex-cards.js";

// Services
export { BatchLoader, BatchLoaderLive } from "./batch-loader.js";
export type { IngestFirestoreClient, LoadResult } from "./batch-loader.js";
// Errors
export {
  DiscoverError,
  FetchError,
  LoadError,
  RunTrackerError,
  TransformError,
} from "./errors.js";

export { RunTracker, RunTrackerLive } from "./run-tracker.js";
// Runner
export { runIngest } from "./runner.js";

export type { IngestResult } from "./runner.js";

// Search Tokens
export { generateSearchTokens } from "./search-tokens.js";

// Set Mapping
export {
  buildCardDocId,
  buildTcgdexCardId,
  LIVE_TO_TCGDEX,
  TCGDEX_TO_LIVE,
  ZERO_PADDED_SETS,
} from "./set-mapping.js";
// Types
export type {
  Budget,
  ExecutionMode,
  IngestRun,
  IngestRunnerConfig,
  IngestSource,
  OutputItem,
  RunContext,
  RunStats,
  WorkUnit,
} from "./types.js";
