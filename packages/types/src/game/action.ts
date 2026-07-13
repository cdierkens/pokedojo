import { Schema as S } from "effect";

import { GameEffectSchema } from "./effect.js";
import { GameCardRefSchema, SideSchema, SpanSchema } from "./primitives.js";

export const ACTION_KINDS = [
  "PLAY_ITEM",
  "PLAY_SUPPORTER",
  "PLAY_STADIUM",
  "PLAY_TOOL",
  "PLAY_POKEMON",
  "EVOLVE",
  "ATTACH_ENERGY",
  "RETREAT",
  "ATTACK",
  "USE_ABILITY",
  "SWITCH_ACTIVE",
  "PROMOTE",
  "TAKE_PRIZE",
  "PASS",
  "CONCEDE",
  "UNKNOWN",
] as const;

export const ActionKindSchema = S.Literal(...ACTION_KINDS);
export type ActionKind = S.Schema.Type<typeof ActionKindSchema>;

export const GameActionSchema = S.Struct({
  actor: SideSchema,
  card: S.optional(GameCardRefSchema),
  context: S.optional(S.Array(S.String)),
  effects: S.Array(GameEffectSchema),
  kind: ActionKindSchema,
  raw: S.String,
  span: SpanSchema,
  type: S.Literal("action"),
});
export type GameAction = S.Schema.Type<typeof GameActionSchema>;
