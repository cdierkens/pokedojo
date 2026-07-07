/**
 * Shared parser dispatch types.
 *
 * The parser walks each turn chunk and groups each primary/sub line
 * with the consecutive bullet lines that follow it (bullets carry
 * detail: revealed card names, damage breakdown items, etc.). Each
 * resulting `LineBlock` is handed to every matcher; the first matcher
 * to return non-null wins.
 */

import type { GameLogEntry } from "@pokedojo/types";

import type { LineToken, TurnChunk } from "./tokenizer.js";

export interface LineBlock {
  readonly bullets: readonly LineToken[];
  readonly line: LineToken;
}

export interface LineContext {
  /** Chunk actor (null for Setup). Individual line matchers usually
   *  derive the acting player from the line's subject, not this. */
  readonly chunkActor: null | string;
  /** Text of the most recent primary line in the same chunk. Sub-line
   *  matchers use this to fill "source" fields (e.g. DRAW_EFFECT). */
  readonly currentPrimary: null | string;
  readonly selfHandle: string;
  readonly turnNumber: number;
}

export type LineMatcher = (
  block: LineBlock,
  ctx: LineContext,
) => GameLogEntry | null;

/**
 * Groups a chunk's tokens into `LineBlock`s. A primary or sub line
 * "owns" the bullet lines that immediately follow it until the next
 * primary/sub line.
 */
export function groupIntoBlocks(chunk: TurnChunk): readonly LineBlock[] {
  const blocks: { bullets: LineToken[]; line: LineToken }[] = [];
  for (const token of chunk.lines) {
    if (token.kind === "bullet") {
      const last = blocks[blocks.length - 1];
      if (last) last.bullets.push(token);
      continue;
    }
    blocks.push({ bullets: [], line: token });
  }
  return blocks;
}

/**
 * Parses a bullet body into a list of card names.
 * Bullet lines look like: "Ultra Ball, Slowpoke, Kyurem" — comma-separated.
 */
export function parseBulletCardList(bullets: readonly LineToken[]): string[] {
  const names: string[] = [];
  for (const bullet of bullets) {
    for (const chunk of bullet.text.split(",")) {
      const trimmed = chunk.trim();
      if (trimmed.length > 0) names.push(trimmed);
    }
  }
  return names;
}

/** Maps an actor name to player identity. */
export function playerFor(
  actor: string,
  selfHandle: string,
): "opponent" | "self" {
  return actor === selfHandle ? "self" : "opponent";
}
