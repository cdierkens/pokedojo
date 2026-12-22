import { Schema as S } from "effect";

import { BoardStateSchema } from "./board.js";

export const PLATFORM_NAME = "PokeDojo";

export { ArchetypeProfileSchema, CoreCardSchema, VariableCardSchema } from "./archetype-profile.js";
export type { ArchetypeProfile, CoreCard, VariableCard } from "./archetype-profile.js";

export { ArchetypeDetectionSchema, BattleLogAnalysisSchema } from "./battle-log-analysis.js";
export type { ArchetypeDetection, BattleLogAnalysis } from "./battle-log-analysis.js";

export {
  BattleLogSchema,
  MainEntrySchema,
  PhaseSchema,
  PhaseTypeSchema,
  SubEntrySchema,
  TemplateEventSchema,
} from "./battle-log.js";
export type {
  BattleLog,
  MainEntry,
  Phase,
  PhaseType,
  SubEntry,
  TemplateEvent,
} from "./battle-log.js";

export {
  BoardStateSchema,
  DecisionChoiceSchema,
  DecisionScenarioSchema,
  DecisionStepSchema,
} from "./board.js";
export type {
  BoardState,
  DecisionChoice,
  DecisionScenario,
  DecisionStep,
} from "./board.js";

export { CardFaceSchema } from "./card-face.js";
export type { CardFace } from "./card-face.js";
export {
  CARD_FUNCTION_VERBS,
  CardFunctionEntrySchema,
  CardFunctionsSchema,
  FUNCTION_SOURCES,
  LOW_CONFIDENCE_THRESHOLD,
} from "./card-function.js";
export type {
  CardFunctionEntry,
  CardFunctions,
  CardFunctionVerb,
  FunctionSource,
} from "./card-function.js";

export { DeckVersionSchema } from "./deck-version.js";
export type { DeckVersion } from "./deck-version.js";

export { DeckReadSchema, DeckSchema, FormatWindowLabelSchema } from "./deck.js";
export type { Deck } from "./deck.js";

export {
  CardReferenceSchema,
  DecklistEntrySchema,
  DecklistSchema,
  DecklistSectionSchema,
} from "./decklist.js";
export type {
  CardReference,
  Decklist,
  DecklistEntry,
  DecklistSection,
} from "./decklist.js";

export { FormatWindowDocSchema } from "./format-window.js";
export type { FormatWindowDoc } from "./format-window.js";

export {
  GAME_ACTION_KINDS,
  GAME_EVENT_KINDS,
  GameActionSchema,
  GameEntrySchema,
  GameEventSchema,
  UnclassifiedSchema,
} from "./game-action.js";
export type {
  GameAction,
  GameEntry,
  GameEvent,
  UnclassifiedEntry,
} from "./game-action.js";

export { GameSummarySchema } from "./game-summary.js";
export type { GameSummary } from "./game-summary.js";

export { GameSchema } from "./game.js";
export type { Game } from "./game.js";

export {
  GlossaryCategoryLiteral,
  GlossaryConfidenceLiteral,
  GlossaryDocSchema,
  GlossarySourceRefSchema,
} from "./glossary-doc.js";
export type {
  GlossaryCategory,
  GlossaryConfidence,
  GlossaryDoc,
  GlossarySourceRef,
} from "./glossary-doc.js";

export { GlossaryTermSchema, SourceRefSchema } from "./glossary.js";

export type { GlossaryTerm, SourceRef } from "./glossary.js";
export {
  IndexerCountsSchema,
  IndexerReportReadSchema,
  IndexerReportSchema,
  LegacyIndexerReportSchema,
} from "./indexer-report.js";

export type { IndexerCounts, IndexerReport, LegacyIndexerReport } from "./indexer-report.js";
export {
  classifySourceHealth,
  classifySourceOutput,
  getSourceHealthConfig,
  INGEST_SOURCE_HEALTH_CONFIG,
  outputStaleAfterMs,
  RECENT_RUNS_LIMIT,
  runStaleAfterMs,
  TRACKED_INGEST_SOURCES,
} from "./ingest-status.js";

export {
  SourceActiveRunSchema,
  SourceCadenceSchema,
  SourceCatalogEntrySchema,
  SourceHealthSchema,
  SourceOutputPolicySchema,
  SourceOutputSchema,
  SourceOutputStateSchema,
  SourceRunStatusSchema,
  SourceRunSummarySchema,
  SourceStatusSchema,
} from "./ingest-status.js";
export type {
  IngestSourceHealthConfig,
  SourceActiveRun,
  SourceCadence,
  SourceCatalogEntry,
  SourceHealth,
  SourceOutput,
  SourceOutputPolicy,
  SourceOutputState,
  SourceRunHealthSnapshot,
  SourceRunStatus,
  SourceRunSummary,
  SourceStatus,
} from "./ingest-status.js";

/**
 * Core TCG Card Definition
 */
export const CardSchema = S.Struct({
  hp: S.optional(S.String),
  id: S.String.pipe(S.annotations({ description: "Unique ID from TCGdex or internal DB" })),
  name: S.String,
  rules: S.optional(S.Array(S.String)).pipe(S.withDecodingDefault(() => [])),
  subtypes: S.optional(S.Array(S.String)).pipe(S.withDecodingDefault(() => [])),
  supertype: S.Literal("Pokémon", "Trainer", "Energy"),
  types: S.optional(S.Array(S.String)).pipe(S.withDecodingDefault(() => [])),
});

export type Card = S.Schema.Type<typeof CardSchema>;

export {
  BeltSchema,
  DecisionKataContentSchema,
  GymLeaderContentSchema,
  GymLeaderPartSchema,
  KataFormatLiteral,
  KataSchema,
  KataTechniqueLiteral,
  QuizChoiceSchema,
  QuizKataContentSchema,
  QuizQuestionSchema,
  SequencingActionSchema,
  SequencingKataContentSchema,
  SequencingQuestionSchema,
  TrueFalseKataContentSchema,
  TrueFalseQuestionSchema,
  UserBeltProgressSchema,
} from "./kata.js";
export type {
  Belt,
  DecisionKataContent,
  GymLeaderContent,
  GymLeaderPart,
  Kata,
  KataFormat,
  KataTechnique,
  QuizChoice,
  QuizKataContent,
  QuizQuestion,
  SequencingAction,
  SequencingKataContent,
  SequencingQuestion,
  TrueFalseKataContent,
  TrueFalseQuestion,
  UserBeltProgress,
} from "./kata.js";

export {
  ActionAlternativeSchema,
  ActionEventSchema,
  ActionEventTypeSchema,
  ActionStepSchema,
  CardRefSchema,
  EnergyAttachmentSchema,
  ProReplayScenarioSchema,
  ReplayBoardStateSchema,
  SourceMatchSchema,
} from "./pro-replay.js";
export type {
  ActionAlternative,
  ActionEvent,
  ActionEventType,
  ActionStep,
  CardRef,
  EnergyAttachment,
  ProReplayScenario,
  ReplayBoardState,
  SourceMatch,
} from "./pro-replay.js";

/**
 * Interactive Lesson Scenario (Jump Start)
 */
export const ScenarioOptionSchema = S.Struct({
  feedback: S.String,
  id: S.String,
  isCorrect: S.Boolean,
  nextStepId: S.Union(S.String, S.Null),
  text: S.String,
});

export const JumpStartScenarioSchema = S.Struct({
  description: S.String,
  gymNumber: S.Number,
  id: S.String,
  initialBoardState: BoardStateSchema,
  logicConceptId: S.String.pipe(S.annotations({ description: "Links to concepts.json (e.g., sequencing)" })),
  options: S.Array(ScenarioOptionSchema),
  question: S.String,
  title: S.String,
});

export type JumpStartScenario = S.Schema.Type<typeof JumpStartScenarioSchema>;

/**
 * Battle Log Audit Result
 */
export const SequencingAuditSchema = S.Struct({
  correction: S.optional(S.String),
  issue: S.optional(S.String),
  logicId: S.optional(S.String),
  status: S.Literal("Optimal", "Suboptimal"),
});

export type SequencingAudit = S.Schema.Type<typeof SequencingAuditSchema>;

/**
 * Glossary Concept Definition (Relational)
 */
export const GlossaryConceptSchema = S.Struct({
  aliases: S.Array(S.String),
  category: S.Literal("Game State", "Strategy", "Advanced Logic", "Resource Management"),
  definition: S.String,
  developer_rule: S.optional(S.String),
  id: S.String,
  name: S.String,
  related: S.optional(S.Array(S.String)).pipe(S.withDecodingDefault(() => [])),
});

export type GlossaryConcept = S.Schema.Type<typeof GlossaryConceptSchema>;

export {
  isKnownRulesetId,
  KNOWN_RULESET_IDS,
  KNOWN_RULESET_LABELS,
  RulesetRefSchema,
} from "./ruleset.js";
export type { KnownRulesetId, RulesetId, RulesetRef } from "./ruleset.js";

export {
  DeckHintArchetypeSchema,
  DeckHintIdentitySchema,
  DeckHintSchema,
  SyncedLogPreviewSchema,
  SyncedLogSchema,
} from "./synced-log.js";
export type { DeckHint, DeckHintArchetype, DeckHintIdentity, SyncedLog, SyncedLogPreview } from "./synced-log.js";

export { TRACKER_TOKEN_SCOPE, TrackerTokenLabelSchema, TrackerTokenSchema } from "./tracker-token.js";
export type { TrackerToken } from "./tracker-token.js";
