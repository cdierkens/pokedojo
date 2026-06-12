import { Schema as S } from "effect";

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
