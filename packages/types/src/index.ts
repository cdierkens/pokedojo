import { Schema as S } from "effect";

export const PLATFORM_NAME = "PokeDojo";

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

/**
 * Board State Snapshot
 */
export const BoardStateSchema = S.Struct({
  active: S.String.pipe(S.annotations({ description: "Card ID of the active Pokémon" })),
  bench: S.Array(S.String).pipe(S.annotations({ description: "List of Card IDs on the bench" })),
  deckCount: S.Number.pipe(S.annotations({ description: "Number of cards remaining in deck" })),
  discard: S.Array(S.String).pipe(S.annotations({ description: "List of Card IDs in discard" })),
  hand: S.Array(S.String).pipe(S.annotations({ description: "List of Card IDs in hand" })),
  prizes: S.Number.pipe(S.annotations({ description: "Number of prize cards remaining" })),
});

export type BoardState = S.Schema.Type<typeof BoardStateSchema>;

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

/**
 * Decision Trainer Scenario (Multi-Step Card Chain)
 */
export const DecisionChoiceSchema = S.Struct({
  choiceText: S.String,
  consequenceNarrative: S.String,
  explanation: S.String,
  id: S.String,
  isCorrect: S.Boolean,
  nextStepId: S.Union(S.String, S.Null),
});

export const DecisionStepSchema = S.Struct({
  boardState: BoardStateSchema,
  choices: S.Array(DecisionChoiceSchema),
  contextNarrative: S.String,
  id: S.String,
  opponentBoard: S.optional(BoardStateSchema).pipe(S.withDecodingDefault(() => ({
    active: '',
    bench: [],
    deckCount: 60,
    discard: [],
    hand: [],
    prizes: 6,
  }))),
  opponentHandCount: S.optional(S.Number).pipe(S.withDecodingDefault(() => 3)),
  question: S.String,
  stepNumber: S.Number,
});

export const DecisionScenarioSchema = S.Struct({
  description: S.String,
  gymSlug: S.String,
  slug: S.String,
  steps: S.Array(DecisionStepSchema),
  title: S.String,
});

export type DecisionChoice = S.Schema.Type<typeof DecisionChoiceSchema>;
export type DecisionScenario = S.Schema.Type<typeof DecisionScenarioSchema>;
export type DecisionStep = S.Schema.Type<typeof DecisionStepSchema>;
