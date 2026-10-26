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

/** Player-confirmed archetype snapshot from the tracker's deck library. */
export const DeckHintArchetypeSchema = S.Struct({
  cards: S.Array(S.String),
  id: S.optionalWith(S.NullOr(S.String), { default: () => null }),
  label: S.String,
});

export type DeckHintArchetype = S.Schema.Type<typeof DeckHintArchetypeSchema>;

/** Optional decklist identity metadata; never required to read a hint. */
export const DeckHintIdentitySchema = S.Struct({
  catalogContextId: S.optionalWith(S.NullOr(S.String), { default: () => null }),
  catalogVersion: S.optionalWith(S.NullOr(S.String), { default: () => null }),
  deckId: S.String,
  hashVersion: S.Number,
  listId: S.String,
});

export type DeckHintIdentity = S.Schema.Type<typeof DeckHintIdentitySchema>;

/**
 * Non-authoritative deck identity attached by PTCGL Tracker. It helps the
 * player choose a deck in the Inbox; the raw log and the player's assignment
 * remain the source of truth.
 */
export const DeckHintSchema = S.Struct({
  archetype: S.optionalWith(S.NullOr(DeckHintArchetypeSchema), { default: () => null }),
  decklist: S.String,
  format: S.String,
  identity: S.optionalWith(S.NullOr(DeckHintIdentitySchema), { default: () => null }),
  opponentArchetype: S.optionalWith(S.NullOr(DeckHintArchetypeSchema), { default: () => null }),
});

export type DeckHint = S.Schema.Type<typeof DeckHintSchema>;

export const SyncedLogSchema = S.Struct({
  appVersion: S.NullOr(S.String),
  deckHint: S.optionalWith(S.NullOr(DeckHintSchema), { default: () => null }),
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
