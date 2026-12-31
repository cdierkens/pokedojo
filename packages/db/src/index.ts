import { Timestamp } from "@google-cloud/firestore";

import { getDb } from './firestore.js';

export { COLLECTION_SCOPES, isScoped } from './collections.js';
export { decodeFirestoreDoc, decodeFirestoreDocOrFail, decodeFirestoreDocs, FirestoreDecodeError } from './decode.js';
export { EmbeddingIndex } from "./embeddings/embedding-index.js";
export { EmbeddingIndexError, EmbeddingIndexLive, makeEmbeddingIndex } from "./embeddings/embedding-index.js";
export { getDb, Timestamp };
export type { ScoredCard } from "./embeddings/embedding-index.js";
export { embeddingsObjectPath, EmbeddingStore, EmbeddingStoreError, EmbeddingStoreLive, makeEmbeddingStore } from "./embeddings/embedding-store.js";
export type { BlobIO, EmbeddingRow } from "./embeddings/embedding-store.js";
export { buildEmbeddingText, EmbeddingCardDocSchema } from "./embeddings/embedding-text.js";
export type { EmbeddingCardDoc } from "./embeddings/embedding-text.js";
export { FirestoreClient, FirestoreClientLive } from './firestore-client.js';
export type { FirestoreClient as FirestoreClientType } from './firestore-client.js';
export { WAITLIST_COLLECTION } from './firestore.js';
export type { UserDoc } from './firestore.js';
export { addToWaitlist, firestoreDatabaseId, firestoreProjectId, listWaitlistEmails, ListWaitlistError, unsubscribeFromWaitlist, UnsubscribeWaitlistError } from './firestore.js';
export type { UnsubscribeWaitlistResult } from './firestore.js';
export { VertexAiError, VertexAiLive, VertexParseError } from './llm/vertex.js';
export { VertexAiService } from './llm/vertex.js';
export type { VertexModel } from './llm/vertex.js';

export type { NewsletterEditionDoc } from './newsletter-schema.js';
export {
  isValidNewsletterIsoDateTime,
  NewsletterEditionDocSchema,
  NewsletterPublishedAtSchema,
} from './newsletter-schema.js';
export type { HighlightVerb } from './newsletter-verb.js';
export { highlightVerb } from './newsletter-verb.js';
export { ArchetypeProfileQueriesLayer, ArchetypeProfileQueriesLive } from './queries/archetype-profiles-firestore.js';
export { ArchetypeProfileQueries } from './queries/archetype-profiles.js';
export type { ArchetypeProfileDoc, ArchetypeProfileQueryError } from './queries/archetype-profiles.js';
export { CardBuilderSearch, CardBuilderSearchError, CardBuilderSearchLive, makeCardBuilderSearch } from "./queries/card-builder-search.js";
export { CardFunctionClassifierLive, makeCardFunctionClassifier } from './queries/card-function-classifier-firestore.js';
export { CardFunctionClassifier, CardFunctionClassifyError } from './queries/card-function-classifier.js';
export type { CardFunctionClassifierError } from './queries/card-function-classifier.js';
export { CARD_FUNCTION_EVAL_CASES, CardFunctionEvalError, runCardFunctionEval } from './queries/card-function-eval.js';
export type { EvalCase, EvalResult, EvalTargetExpectation } from './queries/card-function-eval.js';
export { CardFunctionQueryParserLive, makeCardFunctionQueryParser } from "./queries/card-function-parser-live.js";
export { CardFunctionQueryParser } from "./queries/card-function-parser.js";
export { CardFunctionParseError } from "./queries/card-function-parser.js";
export { makeFirestoreReclassifyStore } from './queries/card-function-reclassify-firestore.js';
export { buildSeedDoc, BulkReclassifyError, reclassifyPool } from './queries/card-function-reclassify.js';
export type { ReclassifyOptions, ReclassifyResult, ReclassifyStore } from './queries/card-function-reclassify.js';
export { CardFunctionSearchLive, makeCardFunctionSearch } from "./queries/card-function-search-live.js";

export type { CardFunctionSearchDeps } from "./queries/card-function-search-live.js";
export { CardFunctionSearch } from "./queries/card-function-search.js";
export { CardFunctionSearchError } from "./queries/card-function-search.js";
export { CardFunctionQueriesLayer, CardFunctionQueriesLive, makeCardFunctionQueries } from './queries/card-functions-firestore.js';
export { CardFunctionQueries } from './queries/card-functions.js';
export { CardRepositoryLayer, CardRepositoryLive, makeCardRepository } from './queries/card-repository-firestore.js';
export { CardSearchLayer, CardSearchLive, makeCardSearch } from './queries/card-search-firestore.js';
export {
  CardSearchQuotaStoreLayer,
  CardSearchQuotaStoreLive,
  makeFirestoreCardSearchQuotaStore,
} from "./queries/card-search-quota-firestore.js";

export { CardSearch } from './queries/card-search.js';
export type { CardAbilitySummary, CardAttackSummary, CardSearchOptions, CardSearchQueryError, CardSearchResult, CardWeaknessSummary } from './queries/card-search.js';
export { DojoQueriesLayer, DojoQueriesLive } from './queries/dojo-firestore.js';

export { BeltNotFoundError, DojoQueries, KataNotFoundError } from './queries/dojo.js';
export type { DojoQueryError } from './queries/dojo.js';
export { classifyFirestoreError, FirestoreConnectionError, FirestorePermissionError, FirestoreUnknownError } from './queries/errors.js';
export type { FirestoreInfraError } from './queries/errors.js';
export { FormatWindowQueriesLayer, FormatWindowQueriesLive, makeFormatWindowQueries } from './queries/format-windows-firestore.js';

export { InMemoryFormatWindowQueriesLayer, makeInMemoryFormatWindowQueries } from './queries/format-windows-in-memory.js';
export type { FormatWindowLookup } from './queries/format-windows-in-memory.js';
export { FormatWindowQueries } from './queries/format-windows.js';
export { GlossaryQueriesLayer, GlossaryQueriesLive } from './queries/glossary-firestore.js';
export { GlossaryNotFoundError, GlossaryQueries } from './queries/glossary.js';
export type { GlossaryDocumentSummary, GlossaryMetadataPatch, GlossaryMetadataPatchEntry, GlossaryQueryError, GlossaryWriteError, ListOptions, SearchOptions } from './queries/glossary.js';
export { IngestStatusQueriesLayer, IngestStatusQueriesLive, makeIngestStatusQueries, TRACKED_SOURCES } from './queries/ingest-status-firestore.js';
export { IngestStatusQueries } from './queries/ingest-status.js';
export type { IngestStatusError } from './queries/ingest-status.js';
export { makeMatchupBaselineQueries, MatchupBaselineQueriesLayer, MatchupBaselineQueriesLive } from './queries/matchup-baselines-firestore.js';

export { MatchupBaselineQueries } from './queries/matchup-baselines.js';
export type { MatchupBaselineDoc, MatchupBaselineQueryError } from './queries/matchup-baselines.js';

export { NewsletterQueriesLayer, NewsletterQueriesLive } from './queries/newsletter-firestore.js';
export {
  EditionNotFoundError,
  EditionPublishConflictError,
  EditionStatusConflictError,
  NewsletterQueries,
} from './queries/newsletter.js';
export type {
  NewsletterFirestoreError,
  NewsletterListError,
  NewsletterPublishError,
  NewsletterStatus,
  NewsletterTransitionError,
} from './queries/newsletter.js';
export { makeReleaseNotesQueries, ReleaseNotesQueriesLayer, ReleaseNotesQueriesLive } from './queries/release-notes-firestore.js';
export {
  ReleaseNoteAlreadyPublishedError,
  ReleaseNoteNotFoundError,
  ReleaseNotePublishConflictError,
  ReleaseNotesQueries,
} from './queries/release-notes.js';
export type {
  ReleaseNotesListError,
  ReleaseNotesPublishError,
  ReleaseNotesReadError,
  ReleaseNotesWriteError,
} from './queries/release-notes.js';
export { ScenarioQueriesLayer, ScenarioQueriesLive } from './queries/scenarios-firestore.js';

export { ScenarioNotFoundError, ScenarioQueries } from './queries/scenarios.js';
export { makeSetCatalogQueries, SetCatalogQueriesLayer, SetCatalogQueriesLive } from './queries/set-catalog-firestore.js';

export { SetCatalogQueries } from './queries/set-catalog.js';
export type { SetCatalogQueryError, SetDoc } from './queries/set-catalog.js';
export {
  makeStandardCardPool,
  resetStandardPoolCacheForTests,
  STANDARD_POOL_TTL_MS,
  StandardCardPool,
  StandardCardPoolLive,
} from "./queries/standard-card-pool.js";
export type { StandardCardPoolData, StandardCardPoolOptions, StandardCardPoolService } from "./queries/standard-card-pool.js";
export type { ReleaseNoteDoc } from './release-notes-schema.js';
export {
  ReleaseNoteDateSchema,
  ReleaseNoteDocSchema,
  ReleaseNoteRangeSchema,
  ReleaseNoteStatusSchema,
} from './release-notes-schema.js';
export {
  scenarioDocRef,
  SCENARIOS_COLLECTION,
  scenariosRef,
  USER_PROGRESS_COLLECTION,
  userProgressDocRef,
  userProgressRef,
} from './scenarios.js';
export type { ScenarioDoc, UserProgressDoc } from './schemas.js';
export { ScenarioDocSchema, UserProgressDocSchema } from './schemas.js';
export { ScopedDb, ScopedDbLayer, ScopedDbLive } from './scoped-db.js';
export { MANUAL_FUNCTION_SEED } from './seed/card-functions-manual.js';
export type { ManualFunctionSeed } from './seed/card-functions-manual.js';
export { BackfillFailure, type BackfillOptions, type BackfillReport, backfillSyncedLogRecords, type WorkspaceStores } from './tracker-sync/backfill-records.js';
export { battleLogKey } from './tracker-sync/log-key.js';
export { makeFirestoreSyncedLogStore, SyncedLogStoreLayer, SyncedLogStoreLive } from './tracker-sync/synced-log-store-firestore.js';
export { generateTrackerToken, hashTrackerToken, makeFirestoreTrackerTokenStore, TrackerTokenStoreLayer, TrackerTokenStoreLive } from './tracker-sync/tracker-token-store-firestore.js';
export { makeFirestoreWorkspaceDirectory, WorkspaceDirectoryLayer, WorkspaceDirectoryLive } from './workspace/workspace-directory-firestore.js';
export { makeFirestoreWorkspaceStore, WorkspaceStoreLayer, WorkspaceStoreLive } from './workspace/workspace-store-firestore.js';
