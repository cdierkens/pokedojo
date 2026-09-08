/**
 * Decklist Parser
 *
 * Parses TCG Live deck export format into structured data.
 * Pure function — no side effects or dependencies.
 */

import type { CardReference } from "../card-registry/types.js";
import type {
  DecklistEntry,
  DecklistSection,
  DecklistSectionType,
  ParsedDecklist,
} from "./types.js";

/** Pattern matching section headers like "Pokémon: 12" or "Pokemon: 12" */
const SECTION_HEADER_RE = /^(Pok[eé]mon|Trainer|Energy):\s*(\d+)$/i;

/** Pattern matching the "Total Cards: 60" footer */
const TOTAL_FOOTER_RE = /^Total Cards:\s*(\d+)$/i;

/**
 * Pattern matching a card line.
 * Groups: (count) (cardName) (setCode) (collectorNumber)
 *
 * The card name is everything between count and the last two tokens (setCode + number).
 * We parse from the end: the last token is always the collector number,
 * the second-to-last is the set code, and everything else is the name.
 * The collector number is kept as a string (promos use ids like "TG017").
 */
const CARD_LINE_RE = /^(\d+)\s+(.+)\s+([A-Z][A-Za-z0-9]+)\s+([A-Z0-9]*[0-9][A-Z0-9]*)$/;

/**
 * Parse a TCG Live deck export string into structured decklist data.
 *
 * Handles:
 * - Section headers (Pokémon/Trainer/Energy with counts)
 * - Card lines with counts, names (including special chars), set codes, and collector numbers
 * - Energy type notation (e.g., "{G}", "{F}{D}{Y}")
 * - "Total Cards: N" footer
 * - Windows/Unix line endings
 * - Extra whitespace
 */
export function parseDecklist(input: string): ParsedDecklist {
  const lines = input.replace(/\r\n/g, "\n").split("\n");

  const sections: DecklistSection[] = [];
  let currentType: DecklistSectionType | null = null;
  let currentDeclaredCount = 0;
  let currentEntries: DecklistEntry[] = [];
  let declaredTotal: number | undefined;

  for (const rawLine of lines) {
    const line = rawLine.trim();

    if (!line) continue;

    // Check for total footer
    const totalMatch = TOTAL_FOOTER_RE.exec(line);
    if (totalMatch) {
      declaredTotal = parseInt(totalMatch[1], 10);
      continue;
    }

    // Check for section header
    const headerMatch = SECTION_HEADER_RE.exec(line);
    if (headerMatch) {
      // Flush previous section
      if (currentType !== null) {
        sections.push({
          declaredCount: currentDeclaredCount,
          entries: currentEntries,
          type: currentType,
        });
      }
      currentType = normalizeSectionType(headerMatch[1]);
      currentDeclaredCount = parseInt(headerMatch[2], 10);
      currentEntries = [];
      continue;
    }

    // Try to parse as a card line
    const entry = parseCardLine(line);
    if (entry && currentType !== null) {
      currentEntries.push(entry);
    }
  }

  // Flush last section
  if (currentType !== null) {
    sections.push({
      declaredCount: currentDeclaredCount,
      entries: currentEntries,
      type: currentType,
    });
  }

  const computedTotal = sections.reduce(
    (sum, section) =>
      sum + section.entries.reduce((s, entry) => s + entry.count, 0),
    0,
  );

  return { computedTotal, declaredTotal, sections };
}

function normalizeSectionType(raw: string): DecklistSectionType {
  const lower = raw.toLowerCase();
  if (lower.startsWith("pok")) return "Pokémon";
  if (lower === "trainer") return "Trainer";
  return "Energy";
}

function parseCardLine(line: string): DecklistEntry | null {
  const match = CARD_LINE_RE.exec(line);
  if (!match) return null;

  const count = parseInt(match[1], 10);
  const name = match[2].trim();
  const setCode = match[3];
  const collectorNumber = match[4];

  const ref: CardReference = { collectorNumber, setCode };
  return { count, name, ref };
}
