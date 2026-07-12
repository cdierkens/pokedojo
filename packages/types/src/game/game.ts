import { Schema as S } from "effect";

import { CoverageSchema } from "./coverage.js";
import { OutcomeSchema } from "./outcome.js";
import { PlayerRefSchema, SideSchema } from "./primitives.js";
import { SetupSchema } from "./setup.js";
import { TurnSchema } from "./turn.js";

/**
 * Parsed in-memory representation of a PTCG Live game log.
 *
 * Produced by `packages/logic/src/game/parser.parseGame`. This is the
 * IR consumed by workshop UI, feedback tooling, and (F2) the
 * board-state evaluator. It is NOT the stored workshop record — that
 * is `SavedGame` from `../saved-game.js`.
 */
export const GameSchema = S.Struct({
  boardTimeline: S.optional(S.Array(S.Unknown)),
  coinFlip: S.Struct({
    call: S.Literal("heads", "tails"),
    caller: SideSchema,
    winner: SideSchema,
  }),
  coverage: CoverageSchema,
  outcome: OutcomeSchema,
  perspective: SideSchema,
  players: S.Struct({
    opponent: PlayerRefSchema,
    self: PlayerRefSchema,
  }),
  setup: SetupSchema,
  source: S.String,
  turnOrder: S.Struct({ first: SideSchema }),
  turns: S.Array(TurnSchema),
});
export type Game = S.Schema.Type<typeof GameSchema>;
