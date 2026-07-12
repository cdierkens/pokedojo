import type { GameIR } from "@pokedojo/types";

import type { Parser, ParseResult } from "../combinators.js";
import type { Token } from "../tokens.js";
import type { Ctx } from "./helpers.js";

import { many, ParseError } from "../combinators.js";
import { bulletsToCards, bulletToken } from "./helpers.js";
import { playerFor, primaryMatching, subMatching } from "./helpers.js";

type EventKind = GameIR.EventKind;
type GameEvent = GameIR.GameEvent;

// ---------------------------------------------------------------------------
// Regexes (setup + outcomes + damage + knockouts + turn-draw)
// ---------------------------------------------------------------------------

const COIN_FLIP_RE =
  /^(?<actor>\S+) chose (?<result>heads|tails) for the (?<reason>.+)\.$/;
const OPENING_HAND_RE =
  /^(?<actor>\S+) drew (?<count>\d+) cards for the opening hand\.$/;
const MULLIGAN_RE = /^(?<actor>\S+) mulliganed\.$/;

const DRAW_FOR_TURN_RE = /^(?<actor>\S+) drew (?<what>.+)\.$/;

const WIN_RE =
  /^(?:All Prize cards taken|Opponent took all of their Prize cards)\. (?<winner>\S+) wins\.$/;
// Concede handled as Action.CONCEDE — outcome derived from it in post-pass.

const KNOCK_OUT_RE =
  /^(?<actor>\S+?)['\u2019]s (?<target>.+?) was Knocked Out!$/;
const DAMAGE_RE = /^\S+?['\u2019]s (?<target>.+?) took (?<amount>\d+) damage\.$/;
const DAMAGE_COUNTER_MULTI_RE =
  /^\S+ put (?<count>\d+) damage counters on (?<owner>\S+?)['\u2019]s (?<target>.+)\.$/;
const DAMAGE_COUNTER_SINGLE_RE =
  /^\S+ put a damage counter on (?<owner>\S+?)['\u2019]s (?<target>.+)\.$/;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function buildEvent(
  actor: GameIR.Side,
  kind: EventKind,
  token: Token,
  extras: {
    readonly amount?: number;
    readonly card?: GameIR.GameCardRef;
    readonly endLine?: number;
  } = {},
): GameEvent {
  return {
    actor,
    ...(extras.amount === undefined ? {} : { amount: extras.amount }),
    ...(extras.card === undefined ? {} : { card: extras.card }),
    kind,
    raw: token.raw,
    span: {
      endLine: extras.endLine ?? token.lineNumber,
      startLine: token.lineNumber,
    },
    type: "event",
  };
}

// ---------------------------------------------------------------------------
// Setup events (coin flip / opening hand / mulligan) — primary tokens
// ---------------------------------------------------------------------------

function coinFlipEvent(ctx: Ctx): Parser<GameEvent> {
  const parse = primaryMatching(COIN_FLIP_RE);
  return (cursor) => {
    const r = parse(cursor);
    if (!r.ok) return r;
    return {
      cursor: r.cursor,
      ok: true,
      value: buildEvent(
        playerFor(r.value.groups.actor, ctx.selfHandle),
        "COIN_FLIP",
        r.value.token,
      ),
    };
  };
}

function damageCounterEvent(ctx: Ctx): Parser<GameEvent> {
  const parseMulti = primaryMatching(DAMAGE_COUNTER_MULTI_RE);
  const parseSingle = primaryMatching(DAMAGE_COUNTER_SINGLE_RE);
  return (cursor) => {
    const m = parseMulti(cursor);
    if (m.ok) {
      return {
        cursor: m.cursor,
        ok: true,
        value: buildEvent(
          playerFor(m.value.groups.owner, ctx.selfHandle),
          "DAMAGE",
          m.value.token,
          {
            amount: Number.parseInt(m.value.groups.count, 10) * 10,
            card: { name: m.value.groups.target },
          },
        ),
      };
    }
    const s = parseSingle(cursor);
    if (!s.ok) return s;
    return {
      cursor: s.cursor,
      ok: true,
      value: buildEvent(
        playerFor(s.value.groups.owner, ctx.selfHandle),
        "DAMAGE",
        s.value.token,
        { amount: 10, card: { name: s.value.groups.target } },
      ),
    };
  };
}

function damageEvent(ctx: Ctx): Parser<GameEvent> {
  const parse = subMatching(DAMAGE_RE);
  return (cursor) => {
    const r = parse(cursor);
    if (!r.ok) return r;
    const ownerMatch = /^(?<owner>\S+?)['\u2019]s /.exec(r.value.token.text);
    const owner = ownerMatch?.groups?.owner ?? "";
    return {
      cursor: r.cursor,
      ok: true,
      value: buildEvent(
        playerFor(owner, ctx.selfHandle),
        "DAMAGE",
        r.value.token,
        {
          amount: Number.parseInt(r.value.groups.amount, 10),
          card: { name: r.value.groups.target },
        },
      ),
    };
  };
}

// ---------------------------------------------------------------------------
// Draw for turn — "X drew a card." / "X drew Ultra Ball." on a primary token
// (NOT preceded by a "used" line; that would be an ability draw effect).
// ---------------------------------------------------------------------------

function drawForTurnEvent(ctx: Ctx): Parser<GameEvent> {
  const parse = primaryMatching(DRAW_FOR_TURN_RE);
  return (cursor) => {
    const r = parse(cursor);
    if (!r.ok) return r;
    const what = r.value.groups.what;
    const card = what === "a card" ? undefined : { name: what };
    return {
      cursor: r.cursor,
      ok: true,
      value: buildEvent(
        playerFor(r.value.groups.actor, ctx.selfHandle),
        "DRAW_FOR_TURN",
        r.value.token,
        card === undefined ? { amount: 1 } : { amount: 1, card },
      ),
    };
  };
}

// ---------------------------------------------------------------------------
// Combat events (knockout / damage / damage-counter) — primary tokens
// ---------------------------------------------------------------------------

function knockOutEvent(ctx: Ctx): Parser<GameEvent> {
  const parse = primaryMatching(KNOCK_OUT_RE);
  return (cursor) => {
    const r = parse(cursor);
    if (!r.ok) return r;
    return {
      cursor: r.cursor,
      ok: true,
      value: buildEvent(
        playerFor(r.value.groups.actor, ctx.selfHandle),
        "KNOCK_OUT",
        r.value.token,
        { card: { name: r.value.groups.target } },
      ),
    };
  };
}

function mulliganEvent(ctx: Ctx): Parser<GameEvent> {
  const parse = primaryMatching(MULLIGAN_RE);
  return (cursor) => {
    const r = parse(cursor);
    if (!r.ok) return r;
    return {
      cursor: r.cursor,
      ok: true,
      value: buildEvent(
        playerFor(r.value.groups.actor, ctx.selfHandle),
        "MULLIGAN",
        r.value.token,
      ),
    };
  };
}

function openingHandEvent(ctx: Ctx): Parser<GameEvent> {
  const parse = primaryMatching(OPENING_HAND_RE);
  return (cursor) => {
    const r = parse(cursor);
    if (!r.ok) return r;
    let c = r.cursor;
    const drawnHeader = subMatching(/^\d+ drawn cards\.$/)(c);
    if (drawnHeader.ok) c = drawnHeader.cursor;
    const bullets = many(bulletToken)(c);
    if (bullets.ok) c = bullets.cursor;
    const endLine =
      c.tokens[c.index - 1]?.lineNumber ?? r.value.token.lineNumber;
    return {
      cursor: c,
      ok: true,
      value: buildEvent(
        playerFor(r.value.groups.actor, ctx.selfHandle),
        "DRAW_FOR_TURN",
        r.value.token,
        { amount: Number.parseInt(r.value.groups.count, 10), endLine },
      ),
    };
  };
}

// ---------------------------------------------------------------------------
// Outcome events (WIN / LOSE) — primary tokens
// ---------------------------------------------------------------------------

function winEvent(ctx: Ctx): Parser<GameEvent> {
  const parse = primaryMatching(WIN_RE);
  return (cursor) => {
    const r = parse(cursor);
    if (!r.ok) return r;
    const winner = r.value.groups.winner;
    const isSelf = winner.toLowerCase() === ctx.selfHandle.toLowerCase();
    return {
      cursor: r.cursor,
      ok: true,
      value: buildEvent(
        "self",
        isSelf ? "WIN" : "LOSE",
        r.value.token,
      ),
    };
  };
}

// ---------------------------------------------------------------------------
// Dispatch
// ---------------------------------------------------------------------------

void bulletsToCards;

export function anyEvent(ctx: Ctx): Parser<GameEvent> {
  const parsers: readonly Parser<GameEvent>[] = [
    // Setup phase
    coinFlipEvent(ctx),
    openingHandEvent(ctx),
    mulliganEvent(ctx),
    // Combat
    knockOutEvent(ctx),
    damageCounterEvent(ctx),
    damageEvent(ctx),
    // Outcome
    winEvent(ctx),
    // General turn draw — LAST because "X drew Y." is very permissive
    drawForTurnEvent(ctx),
  ];
  return (cursor) => {
    let deepest: null | ParseResult<GameEvent> = null;
    for (const p of parsers) {
      const r = p(cursor);
      if (r.ok) return r;
      if (deepest === null || r.cursor.index > deepest.cursor.index) {
        deepest = r;
      }
    }
    return (
      deepest ?? {
        cursor,
        error: new ParseError({ reason: "no event matched" }),
        ok: false,
      }
    );
  };
}
