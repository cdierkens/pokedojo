import type { BattleLog } from "@pokedojo/types";

/** Every player name a parsed log mentions (turn titles and event actors), sorted. */
export function collectPlayerNames(parsed: BattleLog): readonly string[] {
  const names = new Set<string>();
  for (const phase of parsed.phases) {
    const turn = /^(.+?)['’]s Turn$/u.exec(phase.plainTextPhaseTitle);
    const turnName = turn?.[1];
    if (turnName !== undefined) names.add(turnName);
    for (const main of phase.mainEntries) {
      const playerName = main.event.groups.playerName;
      if (playerName !== undefined) names.add(playerName);
    }
  }
  return [...names].sort((a, b) => a.localeCompare(b));
}
