/**
 * Parse decklists from transcript markdown and resolve set codes to TCGdex card IDs.
 *
 * Decklist format in transcript:
 *   4 Dreepy ASC 158
 *   → count=4, name="Dreepy", setCode="ASC", number="158"
 *   → cardId = "me02.5-158" (tcgdex ID)
 *
 * Set codes resolve through the generated set catalog in @pokedojo/logic.
 */

import { padLocalId, SET_BY_LIVE_CODE, SET_CATALOG } from "@pokedojo/logic";

// ---------------------------------------------------------------------------
// Decklist entry
// ---------------------------------------------------------------------------

export interface DecklistEntry {
  readonly cardId: string;
  readonly count: number;
  readonly name: string;
}

export interface ParsedDecklists {
  readonly playerA: readonly DecklistEntry[];
  readonly playerB: readonly DecklistEntry[];
}

// ---------------------------------------------------------------------------
// Parser
// ---------------------------------------------------------------------------

/**
 * Parse a single decklist line like "4 Dreepy ASC 158" into a DecklistEntry.
 * Returns null if the line doesn't match the expected format.
 */
export function parseDecklistLine(line: string): DecklistEntry | null {
  const trimmed = line.trim();
  if (!trimmed) return null;

  // Format: <count> <card name> <setCode> <number>
  // Card names can have spaces (e.g. "Mega Lucario ex", "Lillie's Determination")
  // Set code is always 2-3 uppercase letters, number is digits
  const match = /^(\d+)\s+(.+?)\s+([A-Z]{2,4})\s+(\d+)$/.exec(trimmed);
  if (!match) return null;

  const count = parseInt(match[1], 10);
  const name = match[2];
  const setCode = match[3];
  const number = match[4];

  const set = SET_BY_LIVE_CODE.get(setCode)
    ?? SET_CATALOG.find((entry) => entry.selfHosted && entry.liveCode === setCode);
  if (!set) {
    // Unknown set code — use raw format
    return { cardId: `${setCode.toLowerCase()}-${number}`, count, name };
  }

  return { cardId: `${set.tcgdexId}-${padLocalId(number, set.paddingWidth)}`, count, name };
}

/**
 * Parse all decklists from a transcript markdown string.
 * Expects sections with "### Player Name" headers followed by card lines.
 */
export function parseDecklistsFromTranscript(transcript: string): ParsedDecklists {
  const lines = transcript.split("\n");
  const playerACards: DecklistEntry[] = [];
  const playerBCards: DecklistEntry[] = [];

  let currentPlayer: "a" | "b" | null = null;
  let decklistSectionStarted = false;

  for (const line of lines) {
    // Detect the "## Decklists" section
    if (line.trim().toLowerCase().startsWith("## decklist")) {
      decklistSectionStarted = true;
      continue;
    }

    if (!decklistSectionStarted) continue;

    // Detect player headers (### Player Name)
    if (line.trim().startsWith("### ")) {
      if (currentPlayer === null) {
        currentPlayer = "a";
      } else {
        currentPlayer = "b";
      }
      continue;
    }

    // Skip section headers like "**Pokémon: 22**", "**Trainer: 30**", "**Energy: 8**"
    if (line.trim().startsWith("**") && line.trim().endsWith("**")) continue;

    // Try to parse as a decklist line
    if (currentPlayer) {
      const entry = parseDecklistLine(line);
      if (entry) {
        if (currentPlayer === "a") {
          playerACards.push(entry);
        } else {
          playerBCards.push(entry);
        }
      }
    }
  }

  return { playerA: playerACards, playerB: playerBCards };
}

/**
 * Convert ParsedDecklists to the format expected by PassContext.decklists
 */
export function toPassContextDecklists(parsed: ParsedDecklists): {
  readonly playerA: readonly { readonly cardId: string; readonly name: string }[];
  readonly playerB: readonly { readonly cardId: string; readonly name: string }[];
} {
  return {
    playerA: parsed.playerA.map((e) => ({ cardId: e.cardId, name: e.name })),
    playerB: parsed.playerB.map((e) => ({ cardId: e.cardId, name: e.name })),
  };
}
