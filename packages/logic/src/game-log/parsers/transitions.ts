import type { LineMatcher } from "../dispatch.js";

import { playerFor } from "../dispatch.js";

const ATTACH_RE =
  /^(?<actor>\S+) attached (?<name>.+) to (?<target>.+?) (?:on the (?<bench>Bench)|in the (?<active>Active Spot))\.$/;

const EVOLVE_RE =
  /^(?<actor>\S+) evolved (?<from>.+) to (?<to>.+) (?:on the (?<bench>Bench)|in the (?<active>Active Spot))\.$/;

const RETREAT_RE = /^(?<actor>\S+) retreated (?<name>.+) to the Bench\.$/;

const PROMOTE_RE = /^(?<actor>\S+?)['’]s (?<name>.+) is now in the Active Spot\.$/;

/** True if the card name looks like an energy card. Heuristic: ends
 *  with " Energy" (all attach lines for tools name a specific tool). */
function isEnergyName(name: string): boolean {
  return name.endsWith(" Energy");
}

const attach: LineMatcher = ({ line }, ctx) => {
  const match = ATTACH_RE.exec(line.text);
  if (!match?.groups) return null;
  const { active, actor, name, target } = match.groups;
  const position = active ? "active" : "bench";
  const player = playerFor(actor, ctx.selfHandle);
  if (isEnergyName(name)) {
    return {
      kind: "ATTACH_ENERGY",
      meta: { energyName: name, position, targetName: target },
      player,
      turnNumber: ctx.turnNumber,
    };
  }
  return {
    kind: "PLAY_TOOL",
    meta: { cardName: name, targetName: target },
    player,
    turnNumber: ctx.turnNumber,
  };
};

const evolve: LineMatcher = ({ line }, ctx) => {
  const match = EVOLVE_RE.exec(line.text);
  if (!match?.groups) return null;
  const { active, actor, from, to } = match.groups;
  return {
    kind: "EVOLVE",
    meta: {
      fromName: from,
      position: active ? "active" : "bench",
      toName: to,
    },
    player: playerFor(actor, ctx.selfHandle),
    turnNumber: ctx.turnNumber,
  };
};

const retreat: LineMatcher = ({ line }, ctx) => {
  const match = RETREAT_RE.exec(line.text);
  if (!match?.groups) return null;
  const { actor, name } = match.groups;
  return {
    kind: "RETREAT",
    meta: { fromName: name },
    player: playerFor(actor, ctx.selfHandle),
    turnNumber: ctx.turnNumber,
  };
};

const promote: LineMatcher = ({ line }, ctx) => {
  const match = PROMOTE_RE.exec(line.text);
  if (!match?.groups) return null;
  const { actor, name } = match.groups;
  return {
    kind: "PROMOTE",
    meta: { toName: name },
    player: playerFor(actor, ctx.selfHandle),
    turnNumber: ctx.turnNumber,
  };
};

export const transitionMatchers: readonly LineMatcher[] = [
  attach,
  evolve,
  retreat,
  promote,
];
