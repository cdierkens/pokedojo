/**
 * PTCG Live Game Log Parser
 *
 * Deterministic, LLM-free parser that turns a raw pasted PTCG Live game
 * log into a structured `ParsedGameLog`. Pure function — no I/O, no
 * side effects, safe to call in the browser or server.
 *
 * The public entry point is `parseGameLog`. The current implementation
 * is a skeleton: it accepts input, preserves the source verbatim, and
 * records every non-blank line as `unparsedLines`. Per-kind parsers
 * are added in subsequent batches and will progressively drain
 * `unparsedLines` into `entries`.
 */

import { Effect } from "effect";

import type { ParsedGameLog, UnparsedLine } from "./types.js";

import { GameLogParseError } from "./types.js";

export function parseGameLog(
  source: string,
  selfHandle: string,
): Effect.Effect<ParsedGameLog, GameLogParseError> {
  return Effect.gen(function* () {
    if (source.trim().length === 0) {
      return yield* Effect.fail(new GameLogParseError("Empty log input"));
    }

    const unparsedLines: UnparsedLine[] = [];
    const rawLines = source.split("\n");
    for (let index = 0; index < rawLines.length; index++) {
      const raw = rawLines[index];
      if (raw.trim().length === 0) continue;
      unparsedLines.push({ lineNumber: index + 1, raw });
    }

    return {
      entries: [],
      selfHandle,
      source,
      unparsedLines,
    };
  });
}
