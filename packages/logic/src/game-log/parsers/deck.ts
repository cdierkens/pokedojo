import type { LineMatcher } from "../dispatch.js";

import { parseBulletCardList, playerFor } from "../dispatch.js";

const SHUFFLE_RE =
  /^(?<actor>\S+) shuffled (?:their (?:deck|hand)|a card into their deck|\d+ cards? into their deck)\.$/;

const PUT_ON_TOP_RE =
  /^(?<actor>\S+) put (?<card>.+) on top of their deck\.$/;

const PUT_ON_BOTTOM_RE =
  /^(?<actor>\S+) put (?<count>\d+) cards on the bottom of their deck\.$/;

const RECOVER_COUNT_RE =
  /^(?<actor>\S+) moved \S+?['’]s (?<count>\d+) cards? to their hand\.$/;

const RECOVER_SINGLE_RE =
  /^(?<actor>\S+) moved \S+?['’]s (?<card>.+) to their hand\.$/;

const shuffle: LineMatcher = ({ line }, ctx) => {
  const match = SHUFFLE_RE.exec(line.text);
  if (!match?.groups) return null;
  return {
    kind: "SHUFFLE",
    meta: {},
    player: playerFor(match.groups.actor, ctx.selfHandle),
    turnNumber: ctx.turnNumber,
  };
};

const putOnTop: LineMatcher = ({ line }, ctx) => {
  const match = PUT_ON_TOP_RE.exec(line.text);
  if (!match?.groups) return null;
  return {
    kind: "PUT_ON_TOP",
    meta: {
      cardName: match.groups.card,
      source: ctx.currentPrimary ?? "",
    },
    player: playerFor(match.groups.actor, ctx.selfHandle),
    turnNumber: ctx.turnNumber,
  };
};

const putOnBottom: LineMatcher = ({ line }, ctx) => {
  const match = PUT_ON_BOTTOM_RE.exec(line.text);
  if (!match?.groups) return null;
  return {
    kind: "PUT_ON_BOTTOM",
    meta: {
      count: Number.parseInt(match.groups.count, 10),
      source: ctx.currentPrimary ?? "",
    },
    player: playerFor(match.groups.actor, ctx.selfHandle),
    turnNumber: ctx.turnNumber,
  };
};

const recoverToHand: LineMatcher = ({ bullets, line }, ctx) => {
  const countMatch = RECOVER_COUNT_RE.exec(line.text);
  if (countMatch?.groups) {
    return {
      kind: "RECOVER_TO_HAND",
      meta: {
        cardNames: parseBulletCardList(bullets),
        source: ctx.currentPrimary ?? "",
      },
      player: playerFor(countMatch.groups.actor, ctx.selfHandle),
      turnNumber: ctx.turnNumber,
    };
  }
  const singleMatch = RECOVER_SINGLE_RE.exec(line.text);
  if (singleMatch?.groups) {
    return {
      kind: "RECOVER_TO_HAND",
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

export const deckMatchers: readonly LineMatcher[] = [
  shuffle,
  putOnTop,
  putOnBottom,
  recoverToHand,
];
