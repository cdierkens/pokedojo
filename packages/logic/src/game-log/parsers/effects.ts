import type { LineMatcher } from "../dispatch.js";

import { parseBulletCardList, playerFor } from "../dispatch.js";

const DISCARD_HAND_COUNT_RE =
  /^(?<actor>\S+) discarded (?<count>\d+) cards\.$/;

const DISCARD_HAND_SINGLE_RE = /^(?<actor>\S+) discarded (?<card>.+)\.$/;

const DISCARD_POKEMON_COUNT_RE =
  /^(?<count>\d+) cards? were discarded from (?<owner>\S+?)['’]s (?<card>.+)\.$/;

const DISCARD_POKEMON_SINGLE_RE =
  /^(?<card>.+?) was discarded from (?<owner>\S+?)['’]s (?<from>.+)\.$/;

const ACTIVATED_RE = /^(?<card>.+) was activated\.$/;

const discardFromHand: LineMatcher = ({ bullets, line }, ctx) => {
  const countMatch = DISCARD_HAND_COUNT_RE.exec(line.text);
  if (countMatch?.groups) {
    return {
      kind: "DISCARD_FROM_HAND",
      meta: {
        cardNames: parseBulletCardList(bullets),
        source: ctx.currentPrimary ?? "",
      },
      player: playerFor(countMatch.groups.actor, ctx.selfHandle),
      turnNumber: ctx.turnNumber,
    };
  }
  const singleMatch = DISCARD_HAND_SINGLE_RE.exec(line.text);
  if (singleMatch?.groups) {
    return {
      kind: "DISCARD_FROM_HAND",
      meta: {
        cardNames: [singleMatch.groups.card],
        source: ctx.currentPrimary ?? "",
      },
      player: playerFor(singleMatch.groups.actor, ctx.selfHandle),
      turnNumber: ctx.turnNumber,
    };
  }
  return null;
};

const discardFromPokemon: LineMatcher = ({ bullets, line }, ctx) => {
  const countMatch = DISCARD_POKEMON_COUNT_RE.exec(line.text);
  if (countMatch?.groups) {
    const { card, owner } = countMatch.groups;
    return {
      kind: "DISCARD_FROM_POKEMON",
      meta: {
        cardNames: parseBulletCardList(bullets),
        fromName: card,
        source: ctx.currentPrimary ?? "",
      },
      player: playerFor(owner, ctx.selfHandle),
      turnNumber: ctx.turnNumber,
    };
  }
  const singleMatch = DISCARD_POKEMON_SINGLE_RE.exec(line.text);
  if (singleMatch?.groups) {
    const { card, from, owner } = singleMatch.groups;
    return {
      kind: "DISCARD_FROM_POKEMON",
      meta: {
        cardNames: [card],
        fromName: from,
        source: ctx.currentPrimary ?? "",
      },
      player: playerFor(owner, ctx.selfHandle),
      turnNumber: ctx.turnNumber,
    };
  }
  return null;
};

// Without a card database we can't distinguish tools from items/energies.
// Everything "was activated" ships as ITEM_ACTIVATED. TOOL_ACTIVATED is
// reserved for future enrichment. Player defaults to the chunk actor
// (whoever's turn it is).
const activated: LineMatcher = ({ line }, ctx) => {
  const match = ACTIVATED_RE.exec(line.text);
  if (!match?.groups) return null;
  const owner = ctx.chunkActor ?? ctx.selfHandle;
  return {
    kind: "ITEM_ACTIVATED",
    meta: { cardName: match.groups.card },
    player: playerFor(owner, ctx.selfHandle),
    turnNumber: ctx.turnNumber,
  };
};

// discardFromPokemon must come before discardFromHand since "X was
// discarded from Y's Z." would otherwise match the more permissive
// discardFromHand pattern. Order also matters vs plays.ts consumers.
export const effectMatchers: readonly LineMatcher[] = [
  discardFromPokemon,
  discardFromHand,
  activated,
];
