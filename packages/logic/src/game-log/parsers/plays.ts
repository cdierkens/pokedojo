import type { LineMatcher } from "../dispatch.js";

import { playerFor } from "../dispatch.js";

const PLAY_POKEMON_RE =
  /^(?<actor>\S+) played (?<name>.+) to the (?<slot>Active Spot|Bench)\.$/;

const PLAY_STADIUM_RE =
  /^(?<actor>\S+) played (?<name>.+) to the Stadium spot\.$/;

const PLAY_ITEM_RE = /^(?<actor>\S+) played (?<name>.+)\.$/;

const playPokemon: LineMatcher = ({ line }, ctx) => {
  const match = PLAY_POKEMON_RE.exec(line.text);
  if (!match?.groups) return null;
  const { actor, name, slot } = match.groups;
  return {
    kind: "PLAY_POKEMON",
    meta: {
      cardName: name,
      position: slot === "Active Spot" ? "active" : "bench",
    },
    player: playerFor(actor, ctx.selfHandle),
    turnNumber: ctx.turnNumber,
  };
};

const playStadium: LineMatcher = ({ line }, ctx) => {
  const match = PLAY_STADIUM_RE.exec(line.text);
  if (!match?.groups) return null;
  const { actor, name } = match.groups;
  return {
    kind: "PLAY_STADIUM",
    meta: { cardName: name },
    player: playerFor(actor, ctx.selfHandle),
    turnNumber: ctx.turnNumber,
  };
};

const playItem: LineMatcher = ({ line }, ctx) => {
  const match = PLAY_ITEM_RE.exec(line.text);
  if (!match?.groups) return null;
  const { actor, name } = match.groups;
  return {
    kind: "PLAY_ITEM",
    meta: { cardName: name },
    player: playerFor(actor, ctx.selfHandle),
    turnNumber: ctx.turnNumber,
  };
};

// Order matters: more-specific matchers first, PLAY_ITEM last (catch-all).
export const playMatchers: readonly LineMatcher[] = [
  playPokemon,
  playStadium,
  playItem,
];
