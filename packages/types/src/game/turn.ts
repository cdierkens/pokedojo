import { Schema as S } from "effect";

import { MoveSchema } from "./move.js";
import { SideSchema, SpanSchema } from "./primitives.js";

export const TurnSchema = S.Struct({
  actor: SideSchema,
  end: S.NullOr(
    S.Struct({
      kind: S.Literal("TURN_END", "GAME_END"),
      span: SpanSchema,
    }),
  ),
  moves: S.Array(MoveSchema),
  span: SpanSchema,
  turnNumber: S.Number,
});
export type Turn = S.Schema.Type<typeof TurnSchema>;
