/**
 * Title Parser — extracts player names from YouTube VOD titles.
 *
 * Handles common formats from official Pokémon TCG tournament streams:
 * - "Player A vs Player B | Event"
 * - "Player A Vs Player B - Context | Event"
 * - "Player A vs. Player B Event Year"
 * - "Pokémon TCG - Player A vs Player B | Event"
 */

export interface ParsedPlayers {
  readonly player1: string;
  readonly player2: string;
}

/**
 * Parse two player names from a YouTube VOD title.
 * Returns null if the title doesn't contain a recognizable "vs" separator.
 */
export function parsePlayersFromTitle(title: string): ParsedPlayers | null {
  if (!title) return null;

  // Strip common prefixes before player names
  let cleaned = title.replace(/^Pokémon\s+TCG\s*[-–—:]\s*/i, "");

  // Find the "vs" separator (case-insensitive, optional period)
  const vsMatch = cleaned.match(/^(.+?)\s+(?:vs\.?|VS\.?|Vs\.?)\s+(.+)$/);
  if (!vsMatch) return null;

  const player1Raw = vsMatch[1].trim();
  let player2Raw = vsMatch[2].trim();

  // Player2 ends at the first pipe or dash separator (event info follows)
  const separatorMatch = player2Raw.match(/^(.+?)\s+[-–—|]\s/);
  if (separatorMatch) {
    player2Raw = separatorMatch[1].trim();
  } else {
    // No explicit separator — try to detect where the name ends and event starts
    // Event names often start with a year (4 digits) or known keywords
    const eventBoundary = player2Raw.match(
      /^(.+?)\s+(?:\d{4}|NAIC|EUIC|LAIC|OCIC|Worlds|Regional|International|Championship)/,
    );
    if (eventBoundary) {
      player2Raw = eventBoundary[1].trim();
    }
  }

  if (!player1Raw || !player2Raw) return null;

  return { player1: player1Raw, player2: player2Raw };
}
