/**
 * Parse decklists from transcript markdown and resolve set codes to TCGdex card IDs.
 *
 * Decklist format in transcript:
 *   4 Dreepy ASC 158
 *   → count=4, name="Dreepy", setCode="ASC", number="158"
 *   → cardId = "me02.5-158" (tcgdex ID)
 */

// ---------------------------------------------------------------------------
// Set Code → TCGdex Set ID mapping
//
// Subset of LIVE_CODE_TO_TCGDEX_ID (packages/logic/src/card-image/ref.ts) used
// by the decision-trainer transcript parser. Keep in sync — a consistency test
// pins every entry here to the canonical table.
// ---------------------------------------------------------------------------

export const SET_CODE_TO_TCGDEX: Record<string, string> = {
  ASC: "me02.5",  // Ascended Heroes
  CRI: "me04",    // Chaos Rising
  DRI: "sv10",    // Destined Rivals
  JTG: "sv09",    // Journey Together
  MEE: "mee",     // Mega Evolution Energy
  MEG: "me01",    // Mega Evolution
  MEP: "mep",     // MEP Black Star Promos
  PFL: "me02",    // Phantasmal Flames
  POR: "me03",    // Perfect Order
  PRE: "sv08.5",  // Prismatic Evolutions
  SCR: "sv07",    // Stellar Crown
  SFA: "sv06.5",  // Shrouded Fable
  SSP: "sv08",    // Surging Sparks
  TEF: "sv05",    // Temporal Forces
  TWM: "sv06",    // Twilight Masquerade
};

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

  const tcgdexSetId = SET_CODE_TO_TCGDEX[setCode];
  if (!tcgdexSetId) {
    // Unknown set code — use raw format
    return { cardId: `${setCode.toLowerCase()}-${number}`, count, name };
  }

  // Zero-pad number to 3 digits for TCGdex
  const paddedNumber = number.padStart(3, "0");
  const cardId = `${tcgdexSetId}-${paddedNumber}`;

  return { cardId, count, name };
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
