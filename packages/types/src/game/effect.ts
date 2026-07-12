import { Schema as S } from "effect";

import { GameCardRefSchema, SideSchema, SpanSchema } from "./primitives.js";

export const EFFECT_KINDS = [
  "DRAW",
  "REVEAL",
  "SHUFFLE",
  "DISCARD_FROM_HAND",
  "DISCARD_FROM_POKEMON",
  "PUT_ON_TOP",
  "PUT_ON_BOTTOM",
  "RECOVER_TO_HAND",
  "ADD_TO_HAND",
  "SEARCH_DECK",
  "MENU_CHOICE",
  "ITEM_ACTIVATED",
  "TOOL_ACTIVATED",
] as const;

export const EffectKindSchema = S.Literal(...EFFECT_KINDS);
export type EffectKind = S.Schema.Type<typeof EffectKindSchema>;

/**
 * Sub-action triggered by an Action (draw from Professor's Research,
 * shuffle after search, reveal from Iono, etc.). Effects are nested
 * under their triggering Action — they never appear at the top level.
 */
export const GameEffectSchema = S.Struct({
  actor: SideSchema,
  cards: S.optional(S.Array(GameCardRefSchema)),
  count: S.optional(S.Number),
  kind: EffectKindSchema,
  raw: S.String,
  span: SpanSchema,
});
export type GameEffect = S.Schema.Type<typeof GameEffectSchema>;
