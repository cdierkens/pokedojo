import type { GameIR } from "@pokedojo/types";

import type { Cursor, Parser, ParseResult } from "../combinators.js";
import type { Token } from "../tokens.js";

import { advance, currentToken, ParseError, satisfy } from "../combinators.js";

/**
 * Turn/dispatch context threaded through productions. Set once per
 * turn by the top-level parser and re-used by every production that
 * needs actor resolution or "current primary" context.
 */
export interface Ctx {
  readonly chunkActor: Side;
  readonly selfHandle: string;
}
type GameCardRef = GameIR.GameCardRef;

interface Matched {
  readonly groups: Record<string, string>;
  readonly token: Token;
}

type Side = GameIR.Side;

/** Map a raw handle to `self` / `opponent` (case-insensitive). */
export function playerFor(handle: string, selfHandle: string): Side {
  return handle.toLowerCase() === selfHandle.toLowerCase()
    ? "self"
    : "opponent";
}

/** Match a `primary` token whose text matches `re`. */
export function primaryMatching(re: RegExp): Parser<Matched> {
  return (cursor) => {
    const t = currentToken(cursor);
    if (t?.kind !== "primary") {
      return failMatch(cursor, "expected primary token");
    }
    const m = re.exec(t.text);
    if (!m?.groups) {
      return failMatch(cursor, `primary text did not match ${re.source}`);
    }
    return {
      cursor: advance(cursor),
      ok: true,
      value: { groups: m.groups, token: t },
    };
  };
}

/** Match a `sub` or `bullet` token whose text matches `re`. */
export function subMatching(re: RegExp): Parser<Matched> {
  return (cursor) => {
    const t = currentToken(cursor);
    if (t === null || (t.kind !== "sub" && t.kind !== "bullet")) {
      return failMatch(cursor, "expected sub token");
    }
    const m = re.exec(t.text);
    if (!m?.groups) {
      return failMatch(cursor, `sub text did not match ${re.source}`);
    }
    return {
      cursor: advance(cursor),
      ok: true,
      value: { groups: m.groups, token: t },
    };
  };
}

function failMatch(cursor: Cursor, reason: string): ParseResult<Matched> {
  return { cursor, error: new ParseError({ reason }), ok: false };
}

/** Consume the next `bullet` token. */
export const bulletToken: Parser<Token> = satisfy(
  (t) => t.kind === "bullet",
  "bullet",
);

/** Parse bullet tokens' text into card refs (comma-separated list). */
export function bulletsToCards(
  bullets: readonly Token[],
): readonly GameCardRef[] {
  const cards: GameCardRef[] = [];
  for (const b of bullets) {
    for (const name of b.text.split(",")) {
      const trimmed = name.trim();
      if (trimmed.length > 0) cards.push({ name: trimmed });
    }
  }
  return cards;
}
