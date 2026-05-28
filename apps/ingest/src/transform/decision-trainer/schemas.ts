import * as S from "effect/Schema";

// ---------------------------------------------------------------------------
// Pass 1: Structural Extraction
// ---------------------------------------------------------------------------

export const ActionSchema = S.Struct({
  action_type: S.Literal(
    "attach_energy",
    "attack",
    "bench",
    "evolve",
    "other",
    "play_card",
    "retreat",
    "use_ability",
  ),
  card_name: S.String,
  notes: S.optional(S.Union(S.String, S.Null)),
  sub_actions: S.optional(S.Union(S.Array(S.String), S.Null)),
});

export type Action = S.Schema.Type<typeof ActionSchema>;

export const TurnSchema = S.Struct({
  actions: S.Array(ActionSchema),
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
});

export type MatchMetadata = S.Schema.Type<typeof MatchMetadataSchema>;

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
