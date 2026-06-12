import { Schema as S } from "effect";

import { BoardStateSchema, DecisionScenarioSchema } from "./index.js";

// ─── Literals ───────────────────────────────────────────────────────────────

export const KataFormatLiteral = S.Literal(
  "quiz",
  "true-false",
  "sequencing",
  "decision",
);
export type KataFormat = S.Schema.Type<typeof KataFormatLiteral>;

export const KataTechniqueLiteral = S.Literal(
  "rules",
  "card-recall",
  "sequencing",
  "board-reading",
  "resource-mgmt",
  "card-text",
);
export type KataTechnique = S.Schema.Type<typeof KataTechniqueLiteral>;

// ─── Quiz ───────────────────────────────────────────────────────────────────

export const QuizChoiceSchema = S.Struct({
  id: S.String,
  isCorrect: S.Boolean,
  text: S.String,
});
export type QuizChoice = S.Schema.Type<typeof QuizChoiceSchema>;

export const QuizQuestionSchema = S.Struct({
  cardRefs: S.optional(S.Array(S.String)),
  choices: S.Array(QuizChoiceSchema),
  explanation: S.String,
  id: S.String,
  question: S.String,
});
export type QuizQuestion = S.Schema.Type<typeof QuizQuestionSchema>;

export const QuizKataContentSchema = S.Struct({
  questionPool: S.Array(QuizQuestionSchema),
});
export type QuizKataContent = S.Schema.Type<typeof QuizKataContentSchema>;

// ─── True/False ─────────────────────────────────────────────────────────────

export const TrueFalseQuestionSchema = S.Struct({
  cardRefs: S.optional(S.Array(S.String)),
  explanation: S.String,
  id: S.String,
  isTrue: S.Boolean,
  statement: S.String,
});
export type TrueFalseQuestion = S.Schema.Type<typeof TrueFalseQuestionSchema>;

export const TrueFalseKataContentSchema = S.Struct({
  questionPool: S.Array(TrueFalseQuestionSchema),
});
export type TrueFalseKataContent = S.Schema.Type<
  typeof TrueFalseKataContentSchema
>;

// ─── Sequencing ─────────────────────────────────────────────────────────────

export const SequencingActionSchema = S.Struct({
  correctPosition: S.Number,
  id: S.String,
  text: S.String,
});
export type SequencingAction = S.Schema.Type<typeof SequencingActionSchema>;

export const SequencingQuestionSchema = S.Struct({
  actions: S.Array(SequencingActionSchema),
  boardState: BoardStateSchema,
  explanation: S.String,
  id: S.String,
  setup: S.String,
});
export type SequencingQuestion = S.Schema.Type<typeof SequencingQuestionSchema>;

export const SequencingKataContentSchema = S.Struct({
  questionPool: S.Array(SequencingQuestionSchema),
});
export type SequencingKataContent = S.Schema.Type<
  typeof SequencingKataContentSchema
>;

// ─── Decision Trainer Content ───────────────────────────────────────────────

export const DecisionKataContentSchema = S.Struct({
  scenario: DecisionScenarioSchema,
});
export type DecisionKataContent = S.Schema.Type<
  typeof DecisionKataContentSchema
>;

// ─── Gym Leader ─────────────────────────────────────────────────────────────

export const GymLeaderPartSchema = S.Struct({
  content: S.Unknown,
  format: KataFormatLiteral,
});
export type GymLeaderPart = S.Schema.Type<typeof GymLeaderPartSchema>;

export const GymLeaderContentSchema = S.Struct({
  character: S.optional(S.String),
  parts: S.Array(GymLeaderPartSchema),
  passingScore: S.Number,
  theme: S.optional(S.String),
  title: S.String,
});
export type GymLeaderContent = S.Schema.Type<typeof GymLeaderContentSchema>;

// ─── Kata ───────────────────────────────────────────────────────────────────

export const KataSchema = S.Struct({
  beltSlug: S.String,
  content: S.Unknown,
  format: KataFormatLiteral,
  order: S.Number,
  passingScore: S.Number,
  questionsPerAttempt: S.Number,
  slug: S.String,
  technique: KataTechniqueLiteral,
  title: S.String,
});
export type Kata = S.Schema.Type<typeof KataSchema>;

// ─── Belt ───────────────────────────────────────────────────────────────────

export const BeltSchema = S.Struct({
  description: S.String,
  gymLeaderSlug: S.optional(S.String),
  kataRefs: S.Array(S.String),
  name: S.String,
  order: S.Number,
  requiredGraduations: S.Number,
  slug: S.String,
});
export type Belt = S.Schema.Type<typeof BeltSchema>;

// ─── User Progress ──────────────────────────────────────────────────────────

export const UserBeltProgressSchema = S.Struct({
  beltEarned: S.Boolean,
  graduatedKatas: S.Array(S.String),
  gymLeaderAttempts: S.Number,
  gymLeaderPassed: S.Boolean,
  highestUnlocked: S.Number,
  lastActivityAt: S.optional(S.String),
});
export type UserBeltProgress = S.Schema.Type<typeof UserBeltProgressSchema>;
