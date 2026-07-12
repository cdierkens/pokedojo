/**
 * PTCG Live Game Log Parser
 *
 * Deterministic, LLM-free parser that turns a raw pasted PTCG Live game
 * log into a structured `ParsedGameLog`. Pure function — no I/O, no
 * side effects, safe to call in the browser or server.
 */

import type { GameLogEntry } from "@pokedojo/types";

import { Effect } from "effect";

import type { ParsedGameLog, UnparsedLine } from "./types.js";

import { dispatchChunk } from "./dispatcher.js";
import { tokenize } from "./tokenizer.js";
import { GameLogParseError } from "./types.js";

export function parseGameLog(
  source: string,
  selfHandle: string,
): Effect.Effect<ParsedGameLog, GameLogParseError> {
  return Effect.gen(function* () {
    if (source.trim().length === 0) {
      return yield* Effect.fail(new GameLogParseError("Empty log input"));
    }

    const chunks = yield* tokenize(source).pipe(
      Effect.mapError(
        (cause) =>
          new GameLogParseError(`Tokenizer failed: ${cause.message}`),
      ),
    );

    const entries: GameLogEntry[] = [];
    const unparsedLines: UnparsedLine[] = [];

    for (const chunk of chunks) {
      if (chunk.turnNumber > 0 && chunk.actor !== null) {
        entries.push({
          kind: "TURN_START",
          meta: {},
          player: chunk.actor === selfHandle ? "self" : "opponent",
          turnNumber: chunk.turnNumber,
        });
      }
      const { entries: chunkEntries, unparsedBlocks } = dispatchChunk(
        chunk,
        selfHandle,
      );
      entries.push(...chunkEntries);
      for (const block of unparsedBlocks) {
        if (isDecoration(block.line.text)) continue;
        unparsedLines.push({
          lineNumber: block.line.lineNumber,
          raw: block.line.text,
        });
        entries.push({
          kind: "UNPARSED",
          meta: { raw: block.line.text },
          player: chunk.actor === selfHandle ? "self" : "opponent",
          turnNumber: chunk.turnNumber,
        });
      }
    }

    return { entries, selfHandle, source, unparsedLines };
  });
}

/**
 * True if a line is header/decoration with no game state signal.
 * Dropped from `unparsedLines` so coverage metrics reflect real
 * matcher gaps rather than tokenizer noise.
 */
function isDecoration(text: string): boolean {
  if (text === "Setup") return true;
  if (text === "Pokémon Checkup") return true;
  if (/^\S+?['’]s Turn$/.test(text)) return true;
  if (text === "Damage breakdown:") return true;
  // Redundant "N drawn cards." sub-header under OPENING_HAND_DRAW.
  if (/^\d+ drawn cards\.$/.test(text)) return true;
  // Coin toss winner announcement is implicit in COIN_FLIP + TURN_ORDER_CHOICE.
  if (text.endsWith(" won the coin toss.")) return true;
  // "X was switched with Y to become the Active Pokémon." is always
  // followed by a "Y is now in the Active Spot." line that triggers
  // PROMOTE, so the switch line itself carries no unique signal.
  if (text.endsWith(" to become the Active Pokémon.")) return true;
  return false;
}
