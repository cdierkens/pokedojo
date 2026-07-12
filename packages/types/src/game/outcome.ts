import { Schema as S } from "effect";

import { SideSchema, SpanSchema } from "./primitives.js";

export const OutcomeSchema = S.Struct({
  endedAtTurn: S.NullOr(S.Number),
  reason: S.NullOr(
    S.Literal("concede", "prize-out", "deck-out", "bench-out"),
  ),
  span: S.NullOr(SpanSchema),
  winner: S.NullOr(SideSchema),
});
export type Outcome = S.Schema.Type<typeof OutcomeSchema>;
