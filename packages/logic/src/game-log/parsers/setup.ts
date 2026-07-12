import type { LineMatcher } from "../dispatch.js";

import { parseBulletCardList, playerFor } from "../dispatch.js";

const COIN_FLIP_RE =
  /^(?<actor>\S+) chose (?<result>heads|tails) for the (?<reason>.+)\.$/;

const TURN_ORDER_RE =
  /^(?<actor>\S+) decided to go (?<order>first|second)\.$/;

const OPENING_HAND_RE =
  /^(?<actor>\S+) drew (?<count>\d+) cards for the opening hand\.$/;

const coinFlip: LineMatcher = ({ line }, ctx) => {
  const match = COIN_FLIP_RE.exec(line.text);
  if (!match?.groups) return null;
  const { actor, reason, result } = match.groups;
  if (result !== "heads" && result !== "tails") return null;
  return {
    kind: "COIN_FLIP",
    meta: { reason, result },
    player: playerFor(actor, ctx.selfHandle),
    turnNumber: 0,
  };
};

const turnOrder: LineMatcher = ({ line }, ctx) => {
  const match = TURN_ORDER_RE.exec(line.text);
  if (!match?.groups) return null;
  const { actor, order } = match.groups;
  return {
    kind: "TURN_ORDER_CHOICE",
    meta: { goesFirst: order === "first" },
    player: playerFor(actor, ctx.selfHandle),
    turnNumber: 0,
  };
};

const openingHand: LineMatcher = ({ bullets, line }, ctx) => {
  const match = OPENING_HAND_RE.exec(line.text);
  if (!match?.groups) return null;
  const { actor, count } = match.groups;
  return {
    kind: "OPENING_HAND_DRAW",
    meta: {
      count: Number.parseInt(count, 10),
      revealed: parseBulletCardList(bullets),
    },
    player: playerFor(actor, ctx.selfHandle),
    turnNumber: 0,
  };
};

export const setupMatchers: readonly LineMatcher[] = [
  coinFlip,
  turnOrder,
  openingHand,
];
