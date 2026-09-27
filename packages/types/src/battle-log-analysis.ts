import { Schema as S } from "effect";

import { GameSummarySchema } from "./game-summary.js";

/**
 * One archetype candidate scored against a battle log, mirroring the shape
 * produced by `detectOpponentArchetype` in @pokedojo/logic.
 */
export const ArchetypeDetectionSchema = S.Struct({
  archetype: S.String,
  confidence: S.Number,
  matchedSignatureCards: S.Array(S.String),
});
export type ArchetypeDetection = S.Schema.Type<typeof ArchetypeDetectionSchema>;

/**
 * The full analysis of a single PTCG Live battle-log export: detected locale,
 * resolved player identities, a compact summary, and (in a later slice) the
 * archetype detection results.
 */
export const BattleLogAnalysisSchema = S.Struct({
  archetype: S.NullOr(S.Array(ArchetypeDetectionSchema)),
  locale: S.String,
  opponentName: S.NullOr(S.String),
  playerName: S.String,
  summary: GameSummarySchema,
});
export type BattleLogAnalysis = S.Schema.Type<typeof BattleLogAnalysisSchema>;