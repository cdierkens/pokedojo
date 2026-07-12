import type { LineMatcher } from "../dispatch.js";

import { playerFor } from "../dispatch.js";

const PRIZE_MULTI_RE = /^(?<actor>\S+) took (?<count>\d+) Prize cards\.$/;
const PRIZE_SINGLE_RE = /^(?<actor>\S+) took a Prize card\.$/;

const ADD_TO_HAND_NAMED_RE =
  /^(?<card>.+?) was added to (?<owner>\S+?)['’]s hand\.$/;
const ADD_TO_HAND_OPAQUE_RE =
  /^A card was added to (?<owner>\S+?)['’]s hand\.$/;

const takePrize: LineMatcher = ({ line }, ctx) => {
  const multi = PRIZE_MULTI_RE.exec(line.text);
  if (multi?.groups) {
    const { actor, count } = multi.groups;
    return {
      kind: "TAKE_PRIZE",
      meta: { count: Number.parseInt(count, 10) },
      player: playerFor(actor, ctx.selfHandle),
      turnNumber: ctx.turnNumber,
    };
  }
  const single = PRIZE_SINGLE_RE.exec(line.text);
  if (single?.groups) {
    return {
      kind: "TAKE_PRIZE",
      meta: { count: 1 },
      player: playerFor(single.groups.actor, ctx.selfHandle),
      turnNumber: ctx.turnNumber,
    };
  }
  return null;
};

const addToHand: LineMatcher = ({ line }, ctx) => {
  const opaque = ADD_TO_HAND_OPAQUE_RE.exec(line.text);
  if (opaque?.groups) {
    return {
      kind: "ADD_TO_HAND",
      meta: { cardName: "", source: "" },
      player: playerFor(opaque.groups.owner, ctx.selfHandle),
      turnNumber: ctx.turnNumber,
    };
  }
  const named = ADD_TO_HAND_NAMED_RE.exec(line.text);
  if (named?.groups) {
    const { card, owner } = named.groups;
    return {
      kind: "ADD_TO_HAND",
      meta: { cardName: card, source: ctx.currentPrimary ?? "" },
      player: playerFor(owner, ctx.selfHandle),
      turnNumber: ctx.turnNumber,
    };
  }
  return null;
};

// Opaque matcher must be tried first (it's more specific).
export const prizeMatchers: readonly LineMatcher[] = [takePrize, addToHand];
