import type { GameIR } from "@pokedojo/types";

import type { Parser } from "../combinators.js";
import type { Ctx } from "./helpers.js";

import { many, ParseError } from "../combinators.js";
import { bulletsToCards, bulletToken, subMatching } from "./helpers.js";
import { playerFor } from "./helpers.js";

type GameEffect = GameIR.GameEffect;

// ---------------------------------------------------------------------------
// Effect regexes (ported from packages/logic/src/game-log/parsers/*.ts)
// ---------------------------------------------------------------------------

const DRAW_COUNT_RE =
  /^(?<actor>\S+) drew (?<count>\d+) cards(?: and played them to the Bench)?\.$/;
const DRAW_SINGLE_RE =
  /^(?<actor>\S+) drew (?<card>.+?)(?: and played it to the Bench)?\.$/;

const SHUFFLE_RE =
  /^(?<actor>\S+) shuffled (?:their (?:deck|hand)|a card into their deck|\d+ cards? into their deck)\.$/;
const PUT_ON_TOP_RE = /^(?<actor>\S+) put (?<card>.+) on top of their deck\.$/;
const PUT_ON_BOTTOM_RE =
  /^(?<actor>\S+) put (?<count>\d+) cards on the bottom of their deck\.$/;
const RECOVER_COUNT_RE =
  /^(?<actor>\S+) moved \S+?['\u2019]s (?<count>\d+) cards? to their hand\.$/;
const RECOVER_SINGLE_RE =
  /^(?<actor>\S+) moved \S+?['\u2019]s (?<card>.+) to their hand\.$/;

const DISCARD_HAND_COUNT_RE =
  /^(?<actor>\S+) discarded (?<count>\d+) cards\.$/;
const DISCARD_HAND_SINGLE_RE = /^(?<actor>\S+) discarded (?<card>.+)\.$/;
const DISCARD_POKEMON_COUNT_RE =
  /^(?<count>\d+) cards? were discarded from (?<owner>\S+?)['\u2019]s (?<card>.+)\.$/;
const DISCARD_POKEMON_SINGLE_RE =
  /^(?<card>.+?) was discarded from (?<owner>\S+?)['\u2019]s (?<from>.+)\.$/;

const ADD_TO_HAND_NAMED_RE =
  /^(?<card>.+?) was added to (?<owner>\S+?)['\u2019]s hand\.$/;
const ADD_TO_HAND_OPAQUE_RE =
  /^A card was added to (?<owner>\S+?)['\u2019]s hand\.$/;

const MENU_CHOICE_RE = /^(?<actor>\S+) chose (?<choice>.+?)\.?$/;

const ACTIVATED_RE = /^(?<card>.+) was activated\.$/;

// ---------------------------------------------------------------------------
// Individual effect parsers
// ---------------------------------------------------------------------------

export function anyEffect(ctx: Ctx): Parser<GameEffect> {
  const parsers: readonly Parser<GameEffect>[] = [
    discardFromPokemonEffect(ctx),
    discardFromHandEffect(ctx),
    drawEffect(ctx),
    shuffleEffect(ctx),
    putOnTopEffect(ctx),
    putOnBottomEffect(ctx),
    recoverToHandEffect(ctx),
    addToHandEffect(ctx),
    activatedEffect(ctx),
    menuChoiceEffect(ctx),
  ];
  return (cursor) => {
    for (const p of parsers) {
      const r = p(cursor);
      if (r.ok) return r;
    }
    return {
      cursor,
      error: new ParseError({ reason: "no effect matched" }),
      ok: false,
    };
  };
}

function activatedEffect(ctx: Ctx): Parser<GameEffect> {
  const parse = subMatching(ACTIVATED_RE);
  return (cursor) => {
    const r = parse(cursor);
    if (!r.ok) return r;
    const effect: GameEffect = {
      actor: ctx.chunkActor,
      cards: [{ name: r.value.groups.card }],
      kind: "ITEM_ACTIVATED",
      raw: r.value.token.raw,
      span: {
        endLine: r.value.token.lineNumber,
        startLine: r.value.token.lineNumber,
      },
    };
    return { cursor: r.cursor, ok: true, value: effect };
  };
}

function addToHandEffect(ctx: Ctx): Parser<GameEffect> {
  const parseOpaque = subMatching(ADD_TO_HAND_OPAQUE_RE);
  const parseNamed = subMatching(ADD_TO_HAND_NAMED_RE);
  return (cursor) => {
    const o = parseOpaque(cursor);
    if (o.ok) {
      const effect: GameEffect = {
        actor: playerFor(o.value.groups.owner, ctx.selfHandle),
        count: 1,
        kind: "ADD_TO_HAND",
        raw: o.value.token.raw,
        span: {
          endLine: o.value.token.lineNumber,
          startLine: o.value.token.lineNumber,
        },
      };
      return { cursor: o.cursor, ok: true, value: effect };
    }
    const n = parseNamed(cursor);
    if (!n.ok) return n;
    const effect: GameEffect = {
      actor: playerFor(n.value.groups.owner, ctx.selfHandle),
      cards: [{ name: n.value.groups.card }],
      count: 1,
      kind: "ADD_TO_HAND",
      raw: n.value.token.raw,
      span: {
        endLine: n.value.token.lineNumber,
        startLine: n.value.token.lineNumber,
      },
    };
    return { cursor: n.cursor, ok: true, value: effect };
  };
}

function discardFromHandEffect(ctx: Ctx): Parser<GameEffect> {
  const parseCount = subMatching(DISCARD_HAND_COUNT_RE);
  const parseSingle = subMatching(DISCARD_HAND_SINGLE_RE);
  return (cursor) => {
    const c = parseCount(cursor);
    if (c.ok) {
      const bullets = many(bulletToken)(c.cursor);
      const bulletList = bullets.ok ? bullets.value : [];
      const nextCursor = bullets.ok ? bullets.cursor : c.cursor;
      const endTok = bulletList[bulletList.length - 1] ?? c.value.token;
      const effect: GameEffect = {
        actor: playerFor(c.value.groups.actor, ctx.selfHandle),
        cards: bulletsToCards(bulletList),
        count: Number.parseInt(c.value.groups.count, 10),
        kind: "DISCARD_FROM_HAND",
        raw: c.value.token.raw,
        span: {
          endLine: endTok.lineNumber,
          startLine: c.value.token.lineNumber,
        },
      };
      return { cursor: nextCursor, ok: true, value: effect };
    }
    const s = parseSingle(cursor);
    if (!s.ok) return s;
    const effect: GameEffect = {
      actor: playerFor(s.value.groups.actor, ctx.selfHandle),
      cards: [{ name: s.value.groups.card }],
      count: 1,
      kind: "DISCARD_FROM_HAND",
      raw: s.value.token.raw,
      span: {
        endLine: s.value.token.lineNumber,
        startLine: s.value.token.lineNumber,
      },
    };
    return { cursor: s.cursor, ok: true, value: effect };
  };
}

function discardFromPokemonEffect(ctx: Ctx): Parser<GameEffect> {
  const parseCount = subMatching(DISCARD_POKEMON_COUNT_RE);
  const parseSingle = subMatching(DISCARD_POKEMON_SINGLE_RE);
  return (cursor) => {
    const c = parseCount(cursor);
    if (c.ok) {
      const bullets = many(bulletToken)(c.cursor);
      const bulletList = bullets.ok ? bullets.value : [];
      const nextCursor = bullets.ok ? bullets.cursor : c.cursor;
      const endTok = bulletList[bulletList.length - 1] ?? c.value.token;
      const effect: GameEffect = {
        actor: playerFor(c.value.groups.owner, ctx.selfHandle),
        cards: bulletsToCards(bulletList),
        count: Number.parseInt(c.value.groups.count, 10),
        kind: "DISCARD_FROM_POKEMON",
        raw: c.value.token.raw,
        span: {
          endLine: endTok.lineNumber,
          startLine: c.value.token.lineNumber,
        },
      };
      return { cursor: nextCursor, ok: true, value: effect };
    }
    const s = parseSingle(cursor);
    if (!s.ok) return s;
    const effect: GameEffect = {
      actor: playerFor(s.value.groups.owner, ctx.selfHandle),
      cards: [{ name: s.value.groups.card }],
      count: 1,
      kind: "DISCARD_FROM_POKEMON",
      raw: s.value.token.raw,
      span: {
        endLine: s.value.token.lineNumber,
        startLine: s.value.token.lineNumber,
      },
    };
    return { cursor: s.cursor, ok: true, value: effect };
  };
}

function drawEffect(ctx: Ctx): Parser<GameEffect> {
  const parseCount = subMatching(DRAW_COUNT_RE);
  const parseSingle = subMatching(DRAW_SINGLE_RE);
  return (cursor) => {
    // Try count first (more specific)
    const c = parseCount(cursor);
    if (c.ok) {
      const bullets = many(bulletToken)(c.cursor);
      const bulletList = bullets.ok ? bullets.value : [];
      const nextCursor = bullets.ok ? bullets.cursor : c.cursor;
      const revealed = bulletsToCards(bulletList);
      const start = c.value.token.lineNumber;
      const endTok = bulletList[bulletList.length - 1] ?? c.value.token;
      const effect: GameEffect = {
        actor: playerFor(c.value.groups.actor, ctx.selfHandle),
        cards: revealed,
        count: Number.parseInt(c.value.groups.count, 10),
        kind: "DRAW",
        raw: c.value.token.raw,
        span: { endLine: endTok.lineNumber, startLine: start },
      };
      return { cursor: nextCursor, ok: true, value: effect };
    }
    const s = parseSingle(cursor);
    if (!s.ok) return s;
    if (s.value.groups.card === "a card") {
      // Opaque single draw (e.g. "X drew a card." sublinked from effect)
      const effect: GameEffect = {
        actor: playerFor(s.value.groups.actor, ctx.selfHandle),
        count: 1,
        kind: "DRAW",
        raw: s.value.token.raw,
        span: {
          endLine: s.value.token.lineNumber,
          startLine: s.value.token.lineNumber,
        },
      };
      return { cursor: s.cursor, ok: true, value: effect };
    }
    const effect: GameEffect = {
      actor: playerFor(s.value.groups.actor, ctx.selfHandle),
      cards: [{ name: s.value.groups.card }],
      count: 1,
      kind: "DRAW",
      raw: s.value.token.raw,
      span: {
        endLine: s.value.token.lineNumber,
        startLine: s.value.token.lineNumber,
      },
    };
    return { cursor: s.cursor, ok: true, value: effect };
  };
}

function menuChoiceEffect(ctx: Ctx): Parser<GameEffect> {
  const parse = subMatching(MENU_CHOICE_RE);
  return (cursor) => {
    const r = parse(cursor);
    if (!r.ok) return r;
    const effect: GameEffect = {
      actor: playerFor(r.value.groups.actor, ctx.selfHandle),
      kind: "MENU_CHOICE",
      raw: r.value.token.raw,
      span: {
        endLine: r.value.token.lineNumber,
        startLine: r.value.token.lineNumber,
      },
    };
    return { cursor: r.cursor, ok: true, value: effect };
  };
}

function putOnBottomEffect(ctx: Ctx): Parser<GameEffect> {
  const parse = subMatching(PUT_ON_BOTTOM_RE);
  return (cursor) => {
    const r = parse(cursor);
    if (!r.ok) return r;
    const effect: GameEffect = {
      actor: playerFor(r.value.groups.actor, ctx.selfHandle),
      count: Number.parseInt(r.value.groups.count, 10),
      kind: "PUT_ON_BOTTOM",
      raw: r.value.token.raw,
      span: {
        endLine: r.value.token.lineNumber,
        startLine: r.value.token.lineNumber,
      },
    };
    return { cursor: r.cursor, ok: true, value: effect };
  };
}

function putOnTopEffect(ctx: Ctx): Parser<GameEffect> {
  const parse = subMatching(PUT_ON_TOP_RE);
  return (cursor) => {
    const r = parse(cursor);
    if (!r.ok) return r;
    const effect: GameEffect = {
      actor: playerFor(r.value.groups.actor, ctx.selfHandle),
      cards: [{ name: r.value.groups.card }],
      kind: "PUT_ON_TOP",
      raw: r.value.token.raw,
      span: {
        endLine: r.value.token.lineNumber,
        startLine: r.value.token.lineNumber,
      },
    };
    return { cursor: r.cursor, ok: true, value: effect };
  };
}

function recoverToHandEffect(ctx: Ctx): Parser<GameEffect> {
  const parseCount = subMatching(RECOVER_COUNT_RE);
  const parseSingle = subMatching(RECOVER_SINGLE_RE);
  return (cursor) => {
    const c = parseCount(cursor);
    if (c.ok) {
      const bullets = many(bulletToken)(c.cursor);
      const bulletList = bullets.ok ? bullets.value : [];
      const nextCursor = bullets.ok ? bullets.cursor : c.cursor;
      const endTok = bulletList[bulletList.length - 1] ?? c.value.token;
      const effect: GameEffect = {
        actor: playerFor(c.value.groups.actor, ctx.selfHandle),
        cards: bulletsToCards(bulletList),
        count: Number.parseInt(c.value.groups.count, 10),
        kind: "RECOVER_TO_HAND",
        raw: c.value.token.raw,
        span: {
          endLine: endTok.lineNumber,
          startLine: c.value.token.lineNumber,
        },
      };
      return { cursor: nextCursor, ok: true, value: effect };
    }
    const s = parseSingle(cursor);
    if (!s.ok) return s;
    const effect: GameEffect = {
      actor: playerFor(s.value.groups.actor, ctx.selfHandle),
      cards: [{ name: s.value.groups.card }],
      count: 1,
      kind: "RECOVER_TO_HAND",
      raw: s.value.token.raw,
      span: {
        endLine: s.value.token.lineNumber,
        startLine: s.value.token.lineNumber,
      },
    };
    return { cursor: s.cursor, ok: true, value: effect };
  };
}

// ---------------------------------------------------------------------------
// Dispatch — try effects in specificity order.
// ---------------------------------------------------------------------------

function shuffleEffect(ctx: Ctx): Parser<GameEffect> {
  const parse = subMatching(SHUFFLE_RE);
  return (cursor) => {
    const r = parse(cursor);
    if (!r.ok) return r;
    const effect: GameEffect = {
      actor: playerFor(r.value.groups.actor, ctx.selfHandle),
      kind: "SHUFFLE",
      raw: r.value.token.raw,
      span: {
        endLine: r.value.token.lineNumber,
        startLine: r.value.token.lineNumber,
      },
    };
    return { cursor: r.cursor, ok: true, value: effect };
  };
}
