import { Schema as S } from "effect";

/** Which player took the action / owns the object. */
export const SideSchema = S.Literal("self", "opponent");
export type Side = S.Schema.Type<typeof SideSchema>;

/** 1-based inclusive source-line range. */
export const SpanSchema = S.Struct({
  endLine: S.Number,
  startLine: S.Number,
});
export type Span = S.Schema.Type<typeof SpanSchema>;

/** A player handle as it appears in the log. */
export const PlayerRefSchema = S.Struct({
  handle: S.String,
});
export type PlayerRef = S.Schema.Type<typeof PlayerRefSchema>;

/**
 * Card reference used by the game parser. `cardId` is left blank in
 * F1 and populated by a downstream card-resolution service in F2.
 *
 * NOTE: intentionally NOT `CardRef` — that name is taken by
 * `../pro-replay.ts` where `cardId` is required.
 */
export const GameCardRefSchema = S.Struct({
  cardId: S.optional(S.String),
  name: S.String,
});
export type GameCardRef = S.Schema.Type<typeof GameCardRefSchema>;
