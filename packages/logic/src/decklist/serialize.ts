import type { Decklist, DecklistSection } from "@pokedojo/types";

import type { ParsedDecklist } from "./types.js";

const SECTION_ORDER: readonly ("Energy" | "Pokémon" | "Trainer")[] = [
  "Pokémon",
  "Trainer",
  "Energy",
];

/**
 * Serialize a structured decklist into TCG Live export text: section headers
 * with computed counts, one "count name SET NUM" line per entry, a blank line
 * between sections, and a "Total Cards: N" footer. Sections are emitted in
 * canonical order (Pokémon, Trainer, Energy). Returns "" for an empty decklist.
 */
export function serializeDecklist(decklist: Decklist): string {
  const ordered = SECTION_ORDER.map((type) =>
    decklist.sections.find((section) => section.type === type),
  ).filter((section): section is DecklistSection => section !== undefined);

  const lines: string[] = [];
  let total = 0;
  for (const section of ordered) {
    const sectionTotal = section.entries.reduce((sum, entry) => sum + entry.count, 0);
    if (sectionTotal === 0) continue;
    total += sectionTotal;
    lines.push(`${section.type}: ${sectionTotal}`);
    for (const entry of section.entries) {
      lines.push(`${entry.count} ${entry.name} ${entry.ref.setCode} ${entry.ref.collectorNumber}`);
    }
    lines.push("");
  }
  if (total === 0) return "";
  lines.push(`Total Cards: ${total}`);
  return lines.join("\n");
}

/**
 * Convert a parsed decklist into the minimal stored structure, dropping the
 * parser's diagnostics (declaredCount, computedTotal, declaredTotal).
 */
export function toDecklist(parsed: ParsedDecklist): Decklist {
  return {
    sections: parsed.sections.map((section) => ({
      entries: [...section.entries],
      type: section.type,
    })),
  };
}