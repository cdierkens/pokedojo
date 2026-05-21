import { Schema as S } from "effect";

export const PLATFORM_NAME = "PokeDojo";

export { GlossaryTermSchema, SourceRefSchema } from "./glossary.js";
export type { GlossaryTerm, SourceRef } from "./glossary.js";

/**
 * Core TCG Card Definition
 */
export const CardSchema = S.Struct({
  id: S.String.pipe(S.annotations({ description: "Unique ID from TCGdex or internal DB" })),
  name: S.String,
  supertype: S.Literal("Pokémon", "Trainer", "Energy"),
  subtypes: S.optional(S.Array(S.String)).pipe(S.withDecodingDefault(() => [])),
  hp: S.optional(S.String),
  types: S.optional(S.Array(S.String)).pipe(S.withDecodingDefault(() => [])),
  rules: S.optional(S.Array(S.String)).pipe(S.withDecodingDefault(() => [])),
});

export type Card = S.Schema.Type<typeof CardSchema>;

/**
 * Board State Snapshot
 */
export const BoardStateSchema = S.Struct({
  active: S.String.pipe(S.annotations({ description: "Card ID of the active Pokémon" })),
  bench: S.Array(S.String).pipe(S.annotations({ description: "List of Card IDs on the bench" })),
  hand: S.Array(S.String).pipe(S.annotations({ description: "List of Card IDs in hand" })),
  discard: S.Array(S.String).pipe(S.annotations({ description: "List of Card IDs in discard" })),
  prizes: S.Number.pipe(S.annotations({ description: "Number of prize cards remaining" })),
  deckCount: S.Number.pipe(S.annotations({ description: "Number of cards remaining in deck" })),
});

export type BoardState = S.Schema.Type<typeof BoardStateSchema>;

/**
 * Interactive Lesson Scenario (Jump Start)
 */
export const ScenarioOptionSchema = S.Struct({
  id: S.String,
  text: S.String,
  isCorrect: S.Boolean,
  feedback: S.String,
  nextStepId: S.Union(S.String, S.Null),
});

export const JumpStartScenarioSchema = S.Struct({
  id: S.String,
  gymNumber: S.Number,
  title: S.String,
  description: S.String,
  initialBoardState: BoardStateSchema,
  question: S.String,
  options: S.Array(ScenarioOptionSchema),
  logicConceptId: S.String.pipe(S.annotations({ description: "Links to concepts.json (e.g., sequencing)" })),
});

export type JumpStartScenario = S.Schema.Type<typeof JumpStartScenarioSchema>;

/**
 * Battle Log Audit Result
 */
export const SequencingAuditSchema = S.Struct({
  status: S.Literal("Optimal", "Suboptimal"),
  issue: S.optional(S.String),
  correction: S.optional(S.String),
  logicId: S.optional(S.String),
});

export type SequencingAudit = S.Schema.Type<typeof SequencingAuditSchema>;

/**
 * Glossary Concept Definition (Relational)
 */
export const GlossaryConceptSchema = S.Struct({
  id: S.String,
  name: S.String,
  aliases: S.Array(S.String),
  category: S.Literal("Game State", "Strategy", "Advanced Logic", "Resource Management"),
  related: S.optional(S.Array(S.String)).pipe(S.withDecodingDefault(() => [])),
  definition: S.String,
  developer_rule: S.optional(S.String),
});

export type GlossaryConcept = S.Schema.Type<typeof GlossaryConceptSchema>;

/**
 * Decision Trainer Scenario (Multi-Step Card Chain)
 */
export const DecisionChoiceSchema = S.Struct({
  id: S.String,
  choiceText: S.String,
  isCorrect: S.Boolean,
  consequenceNarrative: S.String,
  explanation: S.String,
  nextStepId: S.Union(S.String, S.Null),
});

export const DecisionStepSchema = S.Struct({
  id: S.String,
  stepNumber: S.Number,
  boardState: BoardStateSchema,
  opponentBoard: S.optional(BoardStateSchema).pipe(S.withDecodingDefault(() => ({
    active: '',
    bench: [],
    hand: [],
    discard: [],
    prizes: 6,
    deckCount: 60,
  }))),
  opponentHandCount: S.optional(S.Number).pipe(S.withDecodingDefault(() => 3)),
  question: S.String,
  contextNarrative: S.String,
  choices: S.Array(DecisionChoiceSchema),
});

export const DecisionScenarioSchema = S.Struct({
  slug: S.String,
  gymSlug: S.String,
  title: S.String,
  description: S.String,
  steps: S.Array(DecisionStepSchema),
});

export type DecisionChoice = S.Schema.Type<typeof DecisionChoiceSchema>;
export type DecisionStep = S.Schema.Type<typeof DecisionStepSchema>;
export type DecisionScenario = S.Schema.Type<typeof DecisionScenarioSchema>;
