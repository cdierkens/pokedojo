import { Effect } from "effect";

import type { GameIR } from "@pokedojo/types";

import { lex } from "./lexer.js";
import { ParseError } from "./combinators.js";

type Game = GameIR.Game;

/**
 * Top-level entry point. Lex → parse → return a fully-typed Game IR.
 *
 * F1 skeleton: returns a stub `Game` for non-empty input; empty input
 * fails with `ParseError`. Productions land in Phase 3 (per plan
 * `.agents/plans/feat-game-parser-v2.md`).
 */
export function parseGame(source: string): Effect.Effect<Game, ParseError> {
  return Effect.gen(function* () {
    if (source.trim().length === 0) {
      return yield* Effect.fail(new ParseError({ reason: "empty log" }));
    }
    const tokens = lex(source);
    const totalLines = tokens.filter(
      (t) => t.kind !== "blank" && t.kind !== "decoration",
    ).length;

    return {
      coinFlip: { call: "heads", caller: "self", winner: "self" },
      coverage: {
        ratio: 0,
        recognizedLines: 0,
        totalLines,
        unknownNodes: 0,
      },
      outcome: { endedAtTurn: null, reason: null, span: null, winner: null },
      perspective: "self",
      players: {
        opponent: { handle: "unknown" },
        self: { handle: "cdierkens" },
      },
      setup: {
        opponent: {
          initialActive: { name: "?" },
          initialBench: [],
          mulligans: 0,
          openingHand: null,
        },
        self: {
          initialActive: { name: "?" },
          initialBench: [],
          mulligans: 0,
          openingHand: null,
        },
        span: { endLine: 1, startLine: 1 },
      },
      source,
      turnOrder: { first: "self" },
      turns: [],
    };
  });
}

// Re-export for consumers
export { ParseError } from "./combinators.js";
