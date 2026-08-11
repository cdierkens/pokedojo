/**
 * Derive a lightweight `GameSummary` from a parsed BattleLog.
 *
 * Every read here is expressed in the game's own vocabulary — the
 * `blog_loc_*` template keys that appear in `MainEntry.event` /
 * `SubEntry.event` — so this file has no coupling to any invented
 * enum. If the client ships a new template we care about (e.g. a
 * concession end-game variant), the change is a new templateKey
 * literal here, nothing else.
 */

import type { BattleLog, GameSummary, MainEntry, SubEntry } from "@pokedojo/types";

export interface DeriveGameSummaryOptions {
  readonly localPlayerName: string;
}

/**
 * Which player took the credit for an in-log event. `self` means the
 * viewer (the `localPlayerName` passed to `parseBattleLog`); `opponent`
 * is anyone else. Ties into `GameSummary.prizesByPlayer` /
 * `.knockoutsByPlayer` where the keys are the same shape.
 */
type Credit = "opponent" | "self";

export function deriveGameSummary(
  log: BattleLog,
  options: DeriveGameSummaryOptions,
): GameSummary {
  const { localPlayerName } = options;
  const prizes: Record<Credit, number> = { opponent: 0, self: 0 };
  const knockouts: Record<Credit, number> = { opponent: 0, self: 0 };
  let firstKnockoutBy: Credit | null = null;
  let turnCount = 0;
  let totalEntries = 0;
  let winner: Credit | null = null;

  const creditOf = (playerName: string | undefined): Credit =>
    playerName === localPlayerName ? "self" : "opponent";
  const otherOf = (credit: Credit): Credit => (credit === "self" ? "opponent" : "self");

  for (const phase of log.phases) {
    if (phase.battlePhase === "Player" || phase.battlePhase === "Opponent") turnCount += 1;
    for (const main of phase.mainEntries) {
      totalEntries += 1 + main.subEntries.length;
      applyEvent(main, "main");
      for (const sub of main.subEntries) applyEvent(sub, "sub");
    }
  }

  return {
    firstKnockoutBy,
    knockoutsByPlayer: knockouts,
    prizesByPlayer: prizes,
    totalEntries,
    turnCount,
    winner,
  };

  function applyEvent(node: MainEntry | SubEntry, level: "main" | "sub"): void {
    const { groups, templateKey } = node.event;
    switch (templateKey) {
      case "blog_loc_end_game": {
        // "[gameEndReason]. [playerName] wins." — playerName IS the winner.
        winner = creditOf(groups.playerName);
        return;
      }
      case "blog_loc_knockout": {
        // "[playerName]'s [cardName] was Knocked Out!" — playerName is the
        // OWNER of the KO'd Pokémon; credit goes to the opposite side.
        const owner = creditOf(groups.playerName);
        const credited = otherOf(owner);
        knockouts[credited] += 1;
        if (firstKnockoutBy === null) firstKnockoutBy = credited;
        return;
      }
      case "blog_loc_took_prize_cards": {
        // "[playerName] took [numCards] Prize cards."
        const count = Number.parseInt(groups.numCards ?? "0", 10);
        if (Number.isFinite(count)) prizes[creditOf(groups.playerName)] += count;
        return;
      }
      case "blog_loc_took_single_prize_card": {
        // "[playerName] took a Prize card."
        prizes[creditOf(groups.playerName)] += 1;
        return;
      }
      default:
        // Every other template is irrelevant to the summary. `level` is
        // kept in the signature so future breakdowns (main vs sub-entry
        // attribution) can rely on it without another walk.
        void level;
        return;
    }
  }
}
