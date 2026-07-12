import type { GameLogEntry } from "@pokedojo/types";

import type { LineBlock, LineContext, LineMatcher } from "./dispatch.js";
import type { TurnChunk } from "./tokenizer.js";

import { groupIntoBlocks } from "./dispatch.js";
import { combatMatchers } from "./parsers/combat.js";
import { deckMatchers } from "./parsers/deck.js";
import { drawMatchers } from "./parsers/draws.js";
import { effectMatchers } from "./parsers/effects.js";
import { miscMatchers } from "./parsers/misc.js";
import { playMatchers } from "./parsers/plays.js";
import { prizeMatchers } from "./parsers/prizes.js";
import { setupMatchers } from "./parsers/setup.js";
import { transitionMatchers } from "./parsers/transitions.js";

/**
 * Ordered dispatch table. Order matters: more-specific patterns first,
 * catch-alls (like PLAY_ITEM) last. `plays.ts` includes a catch-all
 * `X played Y.` matcher so it must come after setup (which claims the
 * setup-only `chose ... for the coin flip.` lines) and after combat's
 * `used ...` patterns.
 */
const ALL_MATCHERS: readonly LineMatcher[] = [
  ...setupMatchers,
  ...combatMatchers, // combat before plays (attack "used ..." shouldn't fall through)
  ...transitionMatchers,
  ...drawMatchers,
  ...deckMatchers,
  ...effectMatchers,
  ...prizeMatchers,
  ...miscMatchers,
  ...playMatchers, // catch-all "X played Y." lives here
];

/**
 * Dispatches every block in a chunk through the matcher table. Emits
 * `UNPARSED` entries for blocks no matcher claimed. Tracks
 * `currentPrimary` so sub-line matchers can attribute effects. Also
 * returns a per-block `trace` mapping the source line number to the
 * matched entry (or null when unparsed), used by the parser to build
 * the annotated debug log.
 */
export function dispatchChunk(
  chunk: TurnChunk,
  selfHandle: string,
): {
  entries: GameLogEntry[];
  trace: { entry: GameLogEntry | null; lineNumber: number }[];
  unparsedBlocks: LineBlock[];
} {
  const entries: GameLogEntry[] = [];
  const unparsedBlocks: LineBlock[] = [];
  const trace: { entry: GameLogEntry | null; lineNumber: number }[] = [];
  let currentPrimary: null | string = null;

  for (const block of groupIntoBlocks(chunk)) {
    if (block.line.kind === "primary") {
      currentPrimary = block.line.text;
    }
    const ctx: LineContext = {
      chunkActor: chunk.actor,
      currentPrimary,
      selfHandle,
      turnNumber: chunk.turnNumber,
    };
    let matched: GameLogEntry | null = null;
    for (const matcher of ALL_MATCHERS) {
      matched = matcher(block, ctx);
      if (matched) break;
    }
    if (matched) {
      entries.push(matched);
    } else {
      unparsedBlocks.push(block);
    }
    trace.push({ entry: matched, lineNumber: block.line.lineNumber });
  }

  return { entries, trace, unparsedBlocks };
}
