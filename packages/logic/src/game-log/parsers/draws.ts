import type { LineMatcher } from "../dispatch.js";

import { parseBulletCardList, playerFor } from "../dispatch.js";

const DRAW_FOR_TURN_RE = /^(?<actor>\S+) drew (?<what>.+)\.$/;

const DRAW_COUNT_RE =
  /^(?<actor>\S+) drew (?<count>\d+) cards(?: and played them to the Bench)?\.$/;

const DRAW_SINGLE_RE =
  /^(?<actor>\S+) drew (?<card>.+?)(?: and played it to the Bench)?\.$/;

const drawForTurn: LineMatcher = ({ line }, ctx) => {
  if (line.kind !== "primary") return null;
  const match = DRAW_FOR_TURN_RE.exec(line.text);
  if (!match?.groups) return null;
  const { actor, what } = match.groups;
  const revealed = what === "a card" ? [] : [what];
  return {
    kind: "DRAW_FOR_TURN",
    meta: { count: 1, revealed },
    player: playerFor(actor, ctx.selfHandle),
    turnNumber: ctx.turnNumber,
  };
};

const drawEffect: LineMatcher = ({ bullets, line }, ctx) => {
  if (line.kind !== "sub") return null;
  const source = ctx.currentPrimary ?? "";

  const countMatch = DRAW_COUNT_RE.exec(line.text);
  if (countMatch?.groups) {
    const { actor, count } = countMatch.groups;
    return {
      kind: "DRAW_EFFECT",
      meta: {
        count: Number.parseInt(count, 10),
        revealed: parseBulletCardList(bullets),
        source,
      },
      player: playerFor(actor, ctx.selfHandle),
      turnNumber: ctx.turnNumber,
    };
  }

  const singleMatch = DRAW_SINGLE_RE.exec(line.text);
  if (singleMatch?.groups) {
    const { actor, card } = singleMatch.groups;
    if (card === "a card") return null;
    return {
      kind: "DRAW_EFFECT",
      meta: {
        count: 1,
        revealed: [card],
        source,
      },
      player: playerFor(actor, ctx.selfHandle),
      turnNumber: ctx.turnNumber,
    };
  }

  return null;
};

export const drawMatchers: readonly LineMatcher[] = [drawForTurn, drawEffect];
