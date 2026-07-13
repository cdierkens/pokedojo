import type { GameIR } from "@pokedojo/types";

import type { Parser, ParseResult } from "../combinators.js";
import type { Token } from "../tokens.js";
import type { Ctx } from "./helpers.js";

import { many, ParseError } from "../combinators.js";
import { anyEffect } from "./effects.js";
import { playerFor, primaryMatching } from "./helpers.js";

type ActionKind = GameIR.ActionKind;
type GameAction = GameIR.GameAction;
type GameEffect = GameIR.GameEffect;

// ---------------------------------------------------------------------------
// Regexes (ported from packages/logic/src/game-log/parsers/*.ts)
// ---------------------------------------------------------------------------

const PLAY_POKEMON_RE =
  /^(?<actor>\S+) played (?<name>.+) to the (?<slot>Active Spot|Bench)\.$/;
const PLAY_STADIUM_RE =
  /^(?<actor>\S+) played (?<name>.+) to the Stadium spot\.$/;
const PLAY_ITEM_RE = /^(?<actor>\S+) played (?<name>.+)\.$/;

const ATTACH_RE =
  /^(?<actor>\S+) attached (?<name>.+) to (?<target>.+?) (?:on the (?<bench>Bench)|in the (?<active>Active Spot))\.$/;
const EVOLVE_RE =
  /^(?<actor>\S+) evolved (?<from>.+) to (?<to>.+) (?:on the (?<bench>Bench)|in the (?<active>Active Spot))\.$/;
const RETREAT_RE = /^(?<actor>\S+) retreated (?<name>.+) to the Bench\.$/;
const PROMOTE_RE =
  /^(?<actor>\S+?)['\u2019]s (?<name>.+) is now in the Active Spot\.$/;

const ATTACK_RE =
  /^(?<actor>\S+?)['\u2019]s (?<card>.+?) used (?<attack>.+?) on \S+?['\u2019]s (?<target>.+?) for (?<damage>\d+) damage\.$/;
const ABILITY_RE =
  /^(?<actor>\S+?)['\u2019]s (?<card>.+?) used (?<ability>.+)\.$/;

const PRIZE_MULTI_RE = /^(?<actor>\S+) took (?<count>\d+) Prize cards\.$/;
const PRIZE_SINGLE_RE = /^(?<actor>\S+) took a Prize card\.$/;

const TURN_END_RE = /^(?<actor>\S+) ended their turn\.$/;
const CONCEDE_RE = /^(?<loser>\S+) conceded\. \S+ wins\.$/;

// ---------------------------------------------------------------------------
// Helpers to build actions with effects
// ---------------------------------------------------------------------------

export function anyAction(ctx: Ctx): Parser<GameAction> {
  const parsers: readonly Parser<GameAction>[] = [
    // Structural / terminal
    concedeAction(ctx),
    passAction(ctx),
    // Combat (more specific than "played X")
    attackAction(ctx),
    abilityAction(ctx),
    // Transitions
    evolveAction(ctx),
    retreatAction(ctx),
    promoteAction(ctx),
    attachOrTool(ctx),
    // Plays
    playPokemon(ctx),
    playStadium(ctx),
    // Prizes
    takePrizeAction(ctx),
    // Catch-all
    playItem(ctx),
  ];
  return (cursor) => {
    let deepest: null | ParseResult<GameAction> = null;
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
        error: new ParseError({ reason: "no action matched" }),
        ok: false,
      }
    );
  };
}

function abilityAction(ctx: Ctx): Parser<GameAction> {
  return actionOf(ctx, ABILITY_RE, (g) => ({
    actor: playerFor(g.actor, ctx.selfHandle),
    card: { name: g.card },
    kind: "USE_ABILITY",
  }));
}

// ---------------------------------------------------------------------------
// Play family (Pokemon → Stadium → Item catch-all)
// ---------------------------------------------------------------------------

/** Wrap a primary-matching parser + effect harvesting into a Parser<GameAction>. */
function actionOf(
  ctx: Ctx,
  re: RegExp,
  build: (
    groups: Record<string, string>,
    token: Token,
  ) => { actor: GameIR.Side; card?: GameIR.GameCardRef; kind: ActionKind },
  opts: { readonly collectEffects?: boolean } = {},
): Parser<GameAction> {
  const collect = opts.collectEffects !== false;
  const parsePrimary = primaryMatching(re);
  const effectsParser = many(anyEffect(ctx));
  return (cursor) => {
    const r = parsePrimary(cursor);
    if (!r.ok) return r;
    const built = build(r.value.groups, r.value.token);
    if (!collect) {
      return {
        cursor: r.cursor,
        ok: true,
        value: buildAction(
          built.actor,
          built.kind,
          r.value.token,
          [],
          built.card,
        ),
      };
    }
    const eff = effectsParser(r.cursor);
    const effects = eff.ok ? eff.value : [];
    const nextCursor = eff.ok ? eff.cursor : r.cursor;
    return {
      cursor: nextCursor,
      ok: true,
      value: buildAction(
        built.actor,
        built.kind,
        r.value.token,
        effects,
        built.card,
      ),
    };
  };
}

function attachOrTool(ctx: Ctx): Parser<GameAction> {
  return actionOf(ctx, ATTACH_RE, (g) => {
    const actor = playerFor(g.actor, ctx.selfHandle);
    if (isEnergyName(g.name)) {
      return { actor, card: { name: g.name }, kind: "ATTACH_ENERGY" };
    }
    return { actor, card: { name: g.name }, kind: "PLAY_TOOL" };
  });
}

function attackAction(ctx: Ctx): Parser<GameAction> {
  return actionOf(ctx, ATTACK_RE, (g) => ({
    actor: playerFor(g.actor, ctx.selfHandle),
    card: { name: g.card },
    kind: "ATTACK",
  }));
}

// ---------------------------------------------------------------------------
// Transitions (attach/evolve/retreat/promote)
// ---------------------------------------------------------------------------

function buildAction(
  actor: GameIR.Side,
  kind: ActionKind,
  primaryToken: Token,
  effects: readonly GameEffect[],
  card?: GameIR.GameCardRef,
): GameAction {
  const start = primaryToken.lineNumber;
  const end =
    effects.length === 0 ? start : effects[effects.length - 1].span.endLine;
  return {
    actor,
    ...(card === undefined ? {} : { card }),
    effects,
    kind,
    raw: primaryToken.raw,
    span: { endLine: end, startLine: start },
    type: "action",
  };
}

function concedeAction(ctx: Ctx): Parser<GameAction> {
  return actionOf(
    ctx,
    CONCEDE_RE,
    (g) => ({
      actor: playerFor(g.loser, ctx.selfHandle),
      kind: "CONCEDE",
    }),
    { collectEffects: false },
  );
}

function evolveAction(ctx: Ctx): Parser<GameAction> {
  return actionOf(ctx, EVOLVE_RE, (g) => ({
    actor: playerFor(g.actor, ctx.selfHandle),
    card: { name: g.to },
    kind: "EVOLVE",
  }));
}

function isEnergyName(name: string): boolean {
  return name.endsWith(" Energy");
}

function passAction(ctx: Ctx): Parser<GameAction> {
  return actionOf(
    ctx,
    TURN_END_RE,
    (g) => ({
      actor: playerFor(g.actor, ctx.selfHandle),
      kind: "PASS",
    }),
    { collectEffects: false },
  );
}

// ---------------------------------------------------------------------------
// Combat (attack + ability)
// ---------------------------------------------------------------------------

function playItem(ctx: Ctx): Parser<GameAction> {
  return actionOf(ctx, PLAY_ITEM_RE, (g) => ({
    actor: playerFor(g.actor, ctx.selfHandle),
    card: { name: g.name },
    kind: "PLAY_ITEM",
  }));
}

function playPokemon(ctx: Ctx): Parser<GameAction> {
  return actionOf(ctx, PLAY_POKEMON_RE, (g) => ({
    actor: playerFor(g.actor, ctx.selfHandle),
    card: { name: g.name },
    kind: "PLAY_POKEMON",
  }));
}

// ---------------------------------------------------------------------------
// Prizes
// ---------------------------------------------------------------------------

function playStadium(ctx: Ctx): Parser<GameAction> {
  return actionOf(ctx, PLAY_STADIUM_RE, (g) => ({
    actor: playerFor(g.actor, ctx.selfHandle),
    card: { name: g.name },
    kind: "PLAY_STADIUM",
  }));
}

// ---------------------------------------------------------------------------
// Lifecycle (pass / concede)
// ---------------------------------------------------------------------------

function promoteAction(ctx: Ctx): Parser<GameAction> {
  return actionOf(ctx, PROMOTE_RE, (g) => ({
    actor: playerFor(g.actor, ctx.selfHandle),
    card: { name: g.name },
    kind: "PROMOTE",
  }));
}

function retreatAction(ctx: Ctx): Parser<GameAction> {
  return actionOf(ctx, RETREAT_RE, (g) => ({
    actor: playerFor(g.actor, ctx.selfHandle),
    card: { name: g.name },
    kind: "RETREAT",
  }));
}

// ---------------------------------------------------------------------------
// Dispatch — most specific first; playItem is catch-all last.
// ---------------------------------------------------------------------------

function takePrizeAction(ctx: Ctx): Parser<GameAction> {
  const multi = actionOf(ctx, PRIZE_MULTI_RE, (g) => ({
    actor: playerFor(g.actor, ctx.selfHandle),
    kind: "TAKE_PRIZE",
  }));
  const single = actionOf(ctx, PRIZE_SINGLE_RE, (g) => ({
    actor: playerFor(g.actor, ctx.selfHandle),
    kind: "TAKE_PRIZE",
  }));
  return (cursor) => {
    const m = multi(cursor);
    if (m.ok) return m;
    return single(cursor);
  };
}
