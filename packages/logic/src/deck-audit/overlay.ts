import type { CardRoleMap } from "./scorer.js";
/**
 * Archetype Overlay — computes reference radar scores from an archetype's core cards.
 *
 * Builds a synthetic decklist from the profile's core cards (using avgCopies),
 * then runs the same scorer to produce a reference polygon for the radar overlay.
 */
import type { RadarScore } from "./types.js";

import { scoreDeck } from "./scorer.js";

/** Minimal core card shape (subset of ArchetypeProfileDoc.coreCards) */
export interface OverlayCoreCard {
  readonly avgCopies: number;
  readonly category: "energy" | "pokemon" | "trainer";
  /** Card ID for role lookups (e.g. "ASC-264"). Falls back to "SYN-{index}" if absent. */
  readonly id?: string;
  readonly name: string;
  readonly weightedInclusion: number;
}

/**
 * Compute radar scores for an archetype's "typical winning deck"
 * by building a synthetic decklist from core cards.
 *
 * roleMap must be keyed by card ID matching coreCards[].id.
 */
export function computeOverlay(
  coreCards: readonly OverlayCoreCard[],
  roleMap: CardRoleMap,
): readonly RadarScore[] {
  const sectionMap = { energy: "Energy", pokemon: "Pokémon", trainer: "Trainer" } as const;
  const sections: Record<string, { count: number; name: string; ref: { collectorNumber: string; setCode: string } }[]> = {
    Energy: [],
    "Pokémon": [],
    Trainer: [],
  };

  let synIndex = 0;
  for (const card of coreCards) {
    const copies = Math.round(card.avgCopies);
    if (copies <= 0) continue;

    const sectionType = sectionMap[card.category];
    // Use card.id if available, otherwise synthesize a unique placeholder
    const cardIdStr = card.id ?? `SYN-${synIndex++}`;
    // Split on first hyphen only to handle multi-hyphen IDs (e.g. "PR-SV-165", "energy-psychic")
    const hyphenIdx = cardIdStr.indexOf("-");
    const setCode = hyphenIdx >= 0 ? cardIdStr.slice(0, hyphenIdx) : cardIdStr;
    // Keep the raw localId string — Number() would corrupt non-numeric ids ("SV-165" → 0)
    const collectorNumber = hyphenIdx >= 0 ? cardIdStr.slice(hyphenIdx + 1) : "0";
    sections[sectionType].push({
      count: copies,
      name: card.name,
      ref: { collectorNumber, setCode },
    });
  }

  const syntheticDecklist = {
    computedTotal: Object.values(sections).flat().reduce((sum, e) => sum + e.count, 0),
    errors: [],
    sections: [
      { declaredCount: 0, entries: sections["Pokémon"], type: "Pokémon" as const },
      { declaredCount: 0, entries: sections.Trainer, type: "Trainer" as const },
      { declaredCount: 0, entries: sections.Energy, type: "Energy" as const },
    ],
  };

  return scoreDeck(syntheticDecklist, roleMap);
}
