import type { LineMatcher } from "../dispatch.js";

import { playerFor } from "../dispatch.js";

// NOTE: Damage breakdown lines (`- Damage breakdown: ...`) are not parsed
// here yet; ATTACK always returns `breakdown: []`. Aggregating those into
// the preceding ATTACK entry is deferred to the dispatch post-processing
// step (Task 14).
//
// Without a card database, non-damaging attacks (e.g., "used Delightful
// Kiss.") are indistinguishable from abilities and classify as USE_ABILITY.

const ATTACK_RE =
  /^(?<actor>\S+?)['’]s (?<card>.+?) used (?<attack>.+?) on \S+?['’]s (?<target>.+?) for (?<damage>\d+) damage\.$/;

const ABILITY_RE =
  /^(?<actor>\S+?)['’]s (?<card>.+?) used (?<ability>.+)\.$/;

const DAMAGE_RE =
  /^\S+?['’]s (?<target>.+?) took (?<amount>\d+) damage\.$/;

const KNOCK_OUT_RE =
  /^(?<actor>\S+?)['’]s (?<target>.+?) was Knocked Out!$/;

// "TSLAUJ put 2 damage counters on TSLAUJ's Slowpoke." (count variant)
// "TSLAUJ put a damage counter on TSLAUJ's Meowth ex." (single)
// Each counter = 10 HP damage.
const DAMAGE_COUNTER_MULTI_RE =
  /^\S+ put (?<count>\d+) damage counters on (?<owner>\S+?)['’]s (?<target>.+)\.$/;
const DAMAGE_COUNTER_SINGLE_RE =
  /^\S+ put a damage counter on (?<owner>\S+?)['’]s (?<target>.+)\.$/;

const attack: LineMatcher = ({ line }, ctx) => {
  const match = ATTACK_RE.exec(line.text);
  if (!match?.groups) return null;
  const { actor, attack: attackName, damage, target } = match.groups;
  return {
    kind: "ATTACK",
    meta: {
      attackName,
      breakdown: [],
      damage: Number.parseInt(damage, 10),
      targetName: target,
    },
    player: playerFor(actor, ctx.selfHandle),
    turnNumber: ctx.turnNumber,
  };
};

const ability: LineMatcher = ({ line }, ctx) => {
  const match = ABILITY_RE.exec(line.text);
  if (!match?.groups) return null;
  const { ability: abilityName, actor, card } = match.groups;
  return {
    kind: "USE_ABILITY",
    meta: { abilityName, cardName: card },
    player: playerFor(actor, ctx.selfHandle),
    turnNumber: ctx.turnNumber,
  };
};

const damageEvent: LineMatcher = ({ line }, ctx) => {
  if (line.kind !== "sub") return null;
  const match = DAMAGE_RE.exec(line.text);
  if (!match?.groups) return null;
  // Owner of the pokemon that took damage is the opponent of the actor.
  const ownerMatch = /^(?<owner>\S+?)['’]s /.exec(line.text);
  const owner = ownerMatch?.groups?.owner ?? "";
  return {
    kind: "DAMAGE",
    meta: {
      amount: Number.parseInt(match.groups.amount, 10),
      targetName: match.groups.target,
    },
    player: playerFor(owner, ctx.selfHandle),
    turnNumber: ctx.turnNumber,
  };
};

const knockOut: LineMatcher = ({ line }, ctx) => {
  const match = KNOCK_OUT_RE.exec(line.text);
  if (!match?.groups) return null;
  const { actor, target } = match.groups;
  return {
    kind: "KNOCK_OUT",
    meta: { targetName: target },
    player: playerFor(actor, ctx.selfHandle),
    turnNumber: ctx.turnNumber,
  };
};

// Damage counter placements (Freezing Shroud, Painful Memories, etc.)
// are surfaced as DAMAGE entries so summary metrics stay meaningful.
const damageCounter: LineMatcher = ({ line }, ctx) => {
  const multi = DAMAGE_COUNTER_MULTI_RE.exec(line.text);
  if (multi?.groups) {
    const { count, owner, target } = multi.groups;
    return {
      kind: "DAMAGE",
      meta: { amount: Number.parseInt(count, 10) * 10, targetName: target },
      player: playerFor(owner, ctx.selfHandle),
      turnNumber: ctx.turnNumber,
    };
  }
  const single = DAMAGE_COUNTER_SINGLE_RE.exec(line.text);
  if (single?.groups) {
    const { owner, target } = single.groups;
    return {
      kind: "DAMAGE",
      meta: { amount: 10, targetName: target },
      player: playerFor(owner, ctx.selfHandle),
      turnNumber: ctx.turnNumber,
    };
  }
  return null;
};

// ATTACK must come before ABILITY (more specific pattern).
export const combatMatchers: readonly LineMatcher[] = [
  attack,
  ability,
  damageEvent,
  damageCounter,
  knockOut,
];
