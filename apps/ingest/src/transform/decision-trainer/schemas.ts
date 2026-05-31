import * as S from "effect/Schema";

// ---------------------------------------------------------------------------
// Pass 1: Structural Extraction
// ---------------------------------------------------------------------------

/**
 * Lenient extraction action schema — accepts what the LLM returns.
 * The `kind` field is a string (not a literal union) so we can normalize
 * or classify as UNCLASSIFIED in post-processing rather than failing the
 * entire extraction pass.
 *
 * After extraction, a normalization step maps these to strict GameEntry
 * (from @pokedojo/types) before persistence.
 */
export const ExtractedActionSchema = S.Struct({
  /** Optional detail about the action (search targets, discard choices, etc.) */
  detail: S.optional(S.Union(S.String, S.Null)),
  /** Taxonomy kind — should be one of GAME_ACTION_KINDS or GAME_EVENT_KINDS */
  kind: S.String,
  /** Metadata object — shape depends on kind (cardId, targetId, etc.) */
  meta: S.optional(S.Union(
    S.Record({ key: S.String, value: S.Unknown }),
    S.Null,
  )),
  /** For UNCLASSIFIED entries — raw text from the transcript */
  raw_description: S.optional(S.Union(S.String, S.Null)),
});

export type ExtractedAction = S.Schema.Type<typeof ExtractedActionSchema>;

/** @deprecated Use ExtractedActionSchema — kept for legacy scenario pass compatibility */
export const ActionSchema = S.Struct({
  action_type: S.Literal(
    "attach_energy",
    "attack",
    "bench",
    "draw",
    "evolve",
    "other",
    "play_card",
    "promote",
    "retreat",
    "search_deck",
    "use_ability",
  ),
  card_name: S.optional(S.Union(S.String, S.Null)),
  notes: S.optional(S.Union(S.String, S.Null)),
  sub_actions: S.optional(S.Union(S.Array(S.String), S.Null)),
});

/** @deprecated */
export type Action = S.Schema.Type<typeof ActionSchema>;

export const TurnSchema = S.Struct({
  actions: S.Array(ExtractedActionSchema),
  board_state_delta: S.optional(S.Union(S.String, S.Null)),
  player: S.String,
  turn_number: S.Number,
});

export type Turn = S.Schema.Type<typeof TurnSchema>;

export const MatchMetadataSchema = S.Struct({
  deck_a: S.String,
  deck_b: S.String,
  event: S.String,
  player_a: S.String,
  player_b: S.String,
  stage: S.String,
  tournament_id: S.optional(S.Union(S.String, S.Null)),
  tournament_name: S.optional(S.Union(S.String, S.Null)),
  winner: S.optional(S.Union(S.String, S.Null)),
});

export type MatchMetadata = S.Schema.Type<typeof MatchMetadataSchema>;

// ---------------------------------------------------------------------------
// Decklists (pipeline-wide input for card resolution & LLM context)
// ---------------------------------------------------------------------------

export const DecklistEntrySchema = S.Struct({
  card_id: S.String,
  card_name: S.String,
  count: S.Number,
});

export type DecklistEntry = S.Schema.Type<typeof DecklistEntrySchema>;

export const DecklistsSchema = S.Struct({
  player_a: S.Array(DecklistEntrySchema),
  player_b: S.Array(DecklistEntrySchema),
});

export type Decklists = S.Schema.Type<typeof DecklistsSchema>;

export const VodExtractionSchema = S.Struct({
  extracted_at: S.String,
  match_metadata: MatchMetadataSchema,
  prompt_hash: S.String,
  row_id: S.String,
  run_id: S.String,
  source_item_id: S.String,
  turn_count: S.Number,
  turns: S.Array(TurnSchema),
});

export type VodExtraction = S.Schema.Type<typeof VodExtractionSchema>;

// ---------------------------------------------------------------------------
// LLM response shape (what the model returns before we enrich with run metadata)
// ---------------------------------------------------------------------------

export const ExtractionLLMResponseSchema = S.Struct({
  match_metadata: MatchMetadataSchema,
  turns: S.Array(TurnSchema),
});

export type ExtractionLLMResponse = S.Schema.Type<typeof ExtractionLLMResponseSchema>;

// ---------------------------------------------------------------------------
// Pass 2: Strategic Annotation
// ---------------------------------------------------------------------------

export const SequencingAuditSchema = S.Struct({
  explanation: S.optional(S.Union(S.String, S.Null)),
  rules_applied: S.Array(S.String),
  status: S.Literal("optimal", "suboptimal", "critical_error"),
});

export type SequencingAudit = S.Schema.Type<typeof SequencingAuditSchema>;

export const AnnotatedTurnSchema = S.Struct({
  actions: S.Array(ExtractedActionSchema),
  player: S.String,
  sequencing_audit: SequencingAuditSchema,
  strategic_notes: S.optional(S.Union(S.String, S.Null)),
  turn_number: S.Number,
});

export type AnnotatedTurn = S.Schema.Type<typeof AnnotatedTurnSchema>;

export const DecisionPointSchema = S.Struct({
  context: S.String,
  decision_type: S.Literal(
    "bench_positioning",
    "energy_routing",
    "prize_mapping",
    "resource_management",
    "sequencing",
    "tempo",
  ),
  difficulty: S.Literal("advanced", "beginner", "intermediate"),
  optimal_play: S.String,
  player: S.String,
  turn_number: S.Number,
  why: S.String,
});

export type DecisionPoint = S.Schema.Type<typeof DecisionPointSchema>;

export const VodAnnotationSchema = S.Struct({
  annotated_at: S.String,
  annotated_turns: S.Array(AnnotatedTurnSchema),
  key_decision_points: S.Array(DecisionPointSchema),
  match_metadata: MatchMetadataSchema,
  prompt_hash: S.String,
  row_id: S.String,
  run_id: S.String,
  source_item_id: S.String,
});

export type VodAnnotation = S.Schema.Type<typeof VodAnnotationSchema>;

export const AnnotationLLMResponseSchema = S.Struct({
  annotated_turns: S.Array(AnnotatedTurnSchema),
  key_decision_points: S.Array(DecisionPointSchema),
});

export type AnnotationLLMResponse = S.Schema.Type<typeof AnnotationLLMResponseSchema>;

// ---------------------------------------------------------------------------
// Pass 3: Scenario Generation
// ---------------------------------------------------------------------------

export const ChoiceSchema = S.Struct({
  detail: S.String,
  feedback: S.String,
  is_correct: S.Boolean,
  label: S.String,
});

export type Choice = S.Schema.Type<typeof ChoiceSchema>;

export const ScenarioSetupSchema = S.Struct({
  board_state_description: S.String,
  hand_description: S.String,
  narrative: S.String,
  prizes_taken: S.Struct({ a: S.Number, b: S.Number }),
});

export type ScenarioSetup = S.Schema.Type<typeof ScenarioSetupSchema>;

export const ScenarioExplanationSchema = S.Struct({
  correct_choice_index: S.Number,
  dojo_discipline: S.String,
  follow_up_line: S.String,
  full_explanation: S.String,
});

export type ScenarioExplanation = S.Schema.Type<typeof ScenarioExplanationSchema>;

export const DecisionScenarioSchema = S.Struct({
  choices: S.Array(ChoiceSchema),
  decks: S.Struct({ a: S.String, b: S.String }),
  difficulty: S.Literal("advanced", "beginner", "intermediate"),
  event_name: S.String,
  explanation: ScenarioExplanationSchema,
  generated_at: S.String,
  players: S.Struct({ a: S.String, b: S.String }),
  prompt: S.String,
  prompt_hash: S.String,
  row_id: S.String,
  run_id: S.String,
  scenario_id: S.String,
  setup: ScenarioSetupSchema,
  source_item_id: S.String,
  turn_number: S.Number,
});

export type DecisionScenario = S.Schema.Type<typeof DecisionScenarioSchema>;

export const ScenarioLLMResponseSchema = S.Struct({
  scenarios: S.Array(S.Struct({
    choices: S.Array(ChoiceSchema),
    explanation: ScenarioExplanationSchema,
    prompt: S.String,
    setup: ScenarioSetupSchema,
  })),
});

export type ScenarioLLMResponse = S.Schema.Type<typeof ScenarioLLMResponseSchema>;
