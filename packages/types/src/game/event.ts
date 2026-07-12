import { Schema as S } from "effect";

import { GameCardRefSchema, SideSchema, SpanSchema } from "./primitives.js";

export const EVENT_KINDS = [
  "KNOCK_OUT",
  "DRAW_FOR_TURN",
  "COIN_FLIP",
  "MULLIGAN",
  "DECK_OUT",
  "BENCH_OUT",
  "SPECIAL_CONDITION_CHECK",
  "DAMAGE",
  "WIN",
  "LOSE",
] as const;

export const EventKindSchema = S.Literal(...EVENT_KINDS);
export type EventKind = S.Schema.Type<typeof EventKindSchema>;

export const GameEventSchema = S.Struct({
  actor: SideSchema,
  amount: S.optional(S.Number),
  card: S.optional(GameCardRefSchema),
  kind: EventKindSchema,
  raw: S.String,
  span: SpanSchema,
  type: S.Literal("event"),
});
export type GameEvent = S.Schema.Type<typeof GameEventSchema>;
