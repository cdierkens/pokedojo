import type { Decklist, DecklistEntry, DecklistSection } from "@pokedojo/types";

import type { ParsedDecklist } from "./types.js";

const SECTION_ORDER: readonly DecklistSection["type"][] = ["Pokémon", "Trainer", "Energy"];

/**
 * Serialize a structured decklist into TCG Live export text: section headers
 * with computed counts, one "count name SET NUM" line per entry, a blank line
 * between sections, and a "Total Cards: N" footer. Sections are emitted in
 * canonical order (Pokémon, Trainer, Energy), merging any duplicate sections of
 * the same type so no cards are dropped. Returns "" for an empty decklist.
 */
export function serializeDecklist(decklist: Decklist): string {
  const entriesByType = new Map<DecklistSection["type"], DecklistEntry[]>();
  for (const section of decklist.sections) {
    const existing = entriesByType.get(section.type);
    if (existing === undefined) {
      entriesByType.set(section.type, [...section.entries]);
    } else {
      existing.push(...section.entries);
    }
  }

  const lines: string[] = [];
  let total = 0;
  for (const type of SECTION_ORDER) {
    const entries = entriesByType.get(type);
    if (entries === undefined) continue;
    const sectionTotal = entries.reduce((sum, entry) => sum + entry.count, 0);
    if (sectionTotal === 0) continue;
    total += sectionTotal;
    lines.push(`${type}: ${sectionTotal}`);
    for (const entry of entries) {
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