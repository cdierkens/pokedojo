import { Schema as S } from "effect";

// ---------------------------------------------------------------------------
// Card Reference (name + TCGDex ID for rendering)
// ---------------------------------------------------------------------------

export const CardRefSchema = S.Struct({
  cardId: S.String.pipe(S.annotations({ description: "TCGDex card ID, e.g. 'sv6-92'" })),
  name: S.String.pipe(S.annotations({ description: "Display name, e.g. 'Dragapult ex'" })),
});

export type CardRef = S.Schema.Type<typeof CardRefSchema>;

// ---------------------------------------------------------------------------
// Energy Attachment (tracks which energy is on which pokemon)
// ---------------------------------------------------------------------------

export const EnergyAttachmentSchema = S.Struct({
  attachedTo: S.String.pipe(S.annotations({ description: "Card ID of the pokemon this energy is on" })),
  cardId: S.String.pipe(S.annotations({ description: "Card ID of the energy card" })),
});

export type EnergyAttachment = S.Schema.Type<typeof EnergyAttachmentSchema>;

// ---------------------------------------------------------------------------
// Replay Board State (enhanced with CardRef + energy tracking)
// ---------------------------------------------------------------------------

export const ReplayBoardStateSchema = S.Struct({
  active: S.Union(CardRefSchema, S.Null),
  bench: S.Array(CardRefSchema),
  deckCount: S.Number,
  discard: S.Array(CardRefSchema),
  energyAttached: S.Array(EnergyAttachmentSchema),
  hand: S.Array(CardRefSchema),
  prizes: S.Number,
  stadium: S.optional(S.Union(CardRefSchema, S.Null)),
});

export type ReplayBoardState = S.Schema.Type<typeof ReplayBoardStateSchema>;

// ---------------------------------------------------------------------------
// Action Event (XState event types for the replay machine)
// ---------------------------------------------------------------------------

export const ActionEventTypeSchema = S.Literal(
  "ATTACH_ENERGY",
  "ATTACK",
  "CONCEDE",
  "EVOLVE",
  "PASS",
  "PLAY_ITEM",
  "PLAY_POKEMON",
  "PLAY_STADIUM",
  "PLAY_SUPPORTER",
  "PLAY_TOOL",
  "PROMOTE",
  "RETREAT",
  "SWITCH_ACTIVE",
  "TAKE_PRIZE",
  "USE_ABILITY",
);

export type ActionEventType = S.Schema.Type<typeof ActionEventTypeSchema>;

export const ActionEventSchema = S.Struct({
  attackName: S.optional(S.Union(S.String, S.Null)),
  cardId: S.optional(S.Union(S.String, S.Null)),
  detail: S.optional(S.Union(S.String, S.Null)),
  targetId: S.optional(S.Union(S.String, S.Null)),
  type: ActionEventTypeSchema,
});

export type ActionEvent = S.Schema.Type<typeof ActionEventSchema>;

// ---------------------------------------------------------------------------
// Action Alternative (a plausible wrong play + reasoning)
// ---------------------------------------------------------------------------

export const ActionAlternativeSchema = S.Struct({
  action: ActionEventSchema,
  reasoning: S.String.pipe(S.annotations({ description: "Why this alternative is suboptimal" })),
});

export type ActionAlternative = S.Schema.Type<typeof ActionAlternativeSchema>;

// ---------------------------------------------------------------------------
// Action Step (one decision point in the turn)
// ---------------------------------------------------------------------------

export const ActionStepSchema = S.Struct({
  actionIndex: S.Number.pipe(S.annotations({ description: "Position in the turn sequence" })),
  boardAfter: ReplayBoardStateSchema,
  correctAction: ActionEventSchema,
  difficulty: S.Literal("advanced", "beginner", "intermediate"),
  explanation: S.Struct({
    alternatives: S.Array(ActionAlternativeSchema),
    why: S.String.pipe(S.annotations({ description: "Why this was the correct play" })),
  }),
});

export type ActionStep = S.Schema.Type<typeof ActionStepSchema>;

// ---------------------------------------------------------------------------
// Source Match Metadata
// ---------------------------------------------------------------------------

export const SourceMatchSchema = S.Struct({
  deckA: S.String,
  deckB: S.String,
  eventName: S.String,
  playerA: S.String,
  playerB: S.String,
  stage: S.String,
  winner: S.String,
});

export type SourceMatch = S.Schema.Type<typeof SourceMatchSchema>;

// ---------------------------------------------------------------------------
// Pro Replay Scenario (top-level, one turn)
// ---------------------------------------------------------------------------

export const ProReplayScenarioSchema = S.Struct({
  // Action sequence (ordered)
  actions: S.Array(ActionStepSchema),

  // Decklists (for card resolution & reference)
  decklists: S.Struct({
    opponent: S.Array(CardRefSchema),
    player: S.Array(CardRefSchema),
  }),

  // Description of this turn's significance
  description: S.String,

  // Overall scenario difficulty (highest action difficulty in the turn)
  difficulty: S.Literal("advanced", "beginner", "intermediate"),

  // Pipeline metadata
  generatedAt: S.String,

  // Identity
  gymSlug: S.Literal("play-like-a-pro"),

  // Initial board state (before any actions this turn)
  initialBoard: S.Struct({
    opponent: ReplayBoardStateSchema,
    opponentHandCount: S.Number,
    player: ReplayBoardStateSchema,
  }),

  runId: S.String,
  slug: S.String,

  // Source metadata
  sourceItemId: S.String,
  sourceMatch: SourceMatchSchema,

  // Approval workflow status
  status: S.optional(S.Literal("approved", "draft", "rejected")),

  title: S.String,

  // Turn info
  turnNumber: S.Number,

  // Which player perspective (winner)
  winnerSide: S.Literal("a", "b"),
});

export type ProReplayScenario = S.Schema.Type<typeof ProReplayScenarioSchema>;
