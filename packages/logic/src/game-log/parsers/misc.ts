import type { LineMatcher } from "../dispatch.js";

import { playerFor } from "../dispatch.js";

const MENU_CHOICE_RE = /^(?<actor>\S+) chose (?<choice>.+?)\.?$/;

const TURN_END_RE = /^(?<actor>\S+) ended their turn\.$/;

const WIN_RE = /^(?:All Prize cards taken|Opponent took all of their Prize cards)\. (?<winner>\S+) wins\.$/;

const CONCEDE_RE = /^(?<loser>\S+) conceded\. (?<winner>\S+) wins\.$/;

const menuChoice: LineMatcher = ({ line }, ctx) => {
  if (line.kind !== "sub") return null;
  const match = MENU_CHOICE_RE.exec(line.text);
  if (!match?.groups) return null;
  return {
    kind: "MENU_CHOICE",
    meta: {
      choice: match.groups.choice,
      context: ctx.currentPrimary ?? "",
    },
    player: playerFor(match.groups.actor, ctx.selfHandle),
    turnNumber: ctx.turnNumber,
  };
};

const turnEnd: LineMatcher = ({ line }, ctx) => {
  const match = TURN_END_RE.exec(line.text);
  if (!match?.groups) return null;
  return {
    kind: "TURN_END",
    meta: {},
    player: playerFor(match.groups.actor, ctx.selfHandle),
    turnNumber: ctx.turnNumber,
  };
};

// WIN entry belongs to the winner from self's POV; if the opponent wins
// we emit LOSE (still tagged player=self so the workshop UI can key off
// "did I win" without inspecting the actor).
const win: LineMatcher = ({ line }, ctx) => {
  const match = WIN_RE.exec(line.text);
  if (!match?.groups) return null;
  const winner = match.groups.winner;
  return {
    kind: winner === ctx.selfHandle ? "WIN" : "LOSE",
    meta: {},
    player: "self",
    turnNumber: ctx.turnNumber,
  };
};

// Concessions: "<loser> conceded. <winner> wins." — emit WIN/LOSE with
// meta.conceded=true so the UI can distinguish from prize-out finishes.
const concede: LineMatcher = ({ line }, ctx) => {
  const match = CONCEDE_RE.exec(line.text);
  if (!match?.groups) return null;
  const winner = match.groups.winner;
  return {
    kind: winner === ctx.selfHandle ? "WIN" : "LOSE",
    meta: { conceded: true },
    player: "self",
    turnNumber: ctx.turnNumber,
  };
};

// Order: turnEnd before menuChoice (menuChoice is greedier) is not
// strictly needed since menuChoice only matches sub-lines, but keep
// specific matchers before catch-alls.
export const miscMatchers: readonly LineMatcher[] = [turnEnd, win, concede, menuChoice];
