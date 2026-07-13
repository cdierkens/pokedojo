import { Schema as S } from "effect";

import { GameCardRefSchema, SpanSchema } from "./primitives.js";

const SideSetupSchema = S.Struct({
  initialActive: GameCardRefSchema,
  initialBench: S.Array(GameCardRefSchema),
  mulligans: S.Number,
  openingHand: S.NullOr(S.Array(GameCardRefSchema)),
});

export const SetupSchema = S.Struct({
  opponent: SideSetupSchema,
  self: SideSetupSchema,
  span: SpanSchema,
});
export type Setup = S.Schema.Type<typeof SetupSchema>;
