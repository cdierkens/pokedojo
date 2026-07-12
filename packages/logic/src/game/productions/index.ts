import type { GameIR } from "@pokedojo/types";

import type { Parser } from "../combinators.js";
import type { Token } from "../tokens.js";
import type { Ctx } from "./helpers.js";

import { advance, currentToken, ParseError } from "../combinators.js";
import { anyAction } from "./actions.js";
import { anyEvent } from "./events.js";

type Move = GameIR.Move;

/**
 * Try to parse the next Move as an Event first (more specific
 * patterns like KNOCK_OUT, DAMAGE, WIN) then an Action (generic PLAY
 * variants). Falls through to `UnknownMove` on `primary` tokens.
 */
export function anyMove(ctx: Ctx): Parser<Move> {
  const evt = anyEvent(ctx);
  const act = anyAction(ctx);
  return (cursor) => {
    const t = currentToken(cursor);
    if (t === null) {
      return {
        cursor,
        error: new ParseError({ reason: "end of input" }),
        ok: false,
      };
    }
    // Skip decorations transparently.
    if (t.kind === "decoration" || t.kind === "blank") {
      return { cursor: advance(cursor), ok: true, value: unknownAt(ctx, t) };
    }
    const e = evt(cursor);
    if (e.ok) {
      return { cursor: e.cursor, ok: true, value: e.value };
    }
    const a = act(cursor);
    if (a.ok) {
      return { cursor: a.cursor, ok: true, value: a.value };
    }
    // Neither matched: emit UnknownMove for primary tokens; skip sub tokens
    // that dangled without an action to absorb them.
    if (t.kind === "primary") {
      return {
        cursor: advance(cursor),
        ok: true,
        value: unknownAt(ctx, t),
      };
    }
    // Advance past sub/bullet/decoration without emitting a Move.
    return { cursor: advance(cursor), ok: true, value: unknownAt(ctx, t) };
  };
}

function unknownAt(ctx: Ctx, t: Token): Move {
  return {
    actor: ctx.chunkActor,
    context: [],
    effects: [],
    kind: "UNKNOWN",
    raw: t.raw,
    span: { endLine: t.lineNumber, startLine: t.lineNumber },
    type: "action",
  };
}
