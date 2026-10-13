import { Schema as S } from "effect";

/**
 * A battle log delivered by PTCGL Tracker (or pasted), keyed by
 * sha256(normalizeBattleLog(rawLog)). `rawLog` is the only copy until the
 * log is assigned to a Game; after that it is null.
 */

export const SyncedLogPreviewSchema = S.Struct({
  localPlayerName: S.NullOr(S.String),
  opponentArchetypeDetected: S.NullOr(S.String),
  opponentName: S.NullOr(S.String),
  players: S.Array(S.String),
  winner: S.NullOr(S.Literal("local", "opponent")),
});

export type SyncedLogPreview = S.Schema.Type<typeof SyncedLogPreviewSchema>;

export const SyncedLogSchema = S.Struct({
  appVersion: S.NullOr(S.String),
  gameId: S.NullOr(S.String),
  id: S.String,
  origin: S.Literal("paste", "tracker"),
  parseError: S.NullOr(S.String),
  playerName: S.NullOr(S.String),
  preview: S.NullOr(SyncedLogPreviewSchema),
  rawLog: S.NullOr(S.String),
  receivedAt: S.Number,
  savedAt: S.Number,
  status: S.Literal("assigned", "dismissed", "pending"),
  tokenId: S.NullOr(S.String),
});

export type SyncedLog = S.Schema.Type<typeof SyncedLogSchema>;
