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
  /** Card ID used as the key for role lookups (e.g. "ASC-264" or "energy-psychic") */
  readonly id: string;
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
  const sections: Record<string, { count: number; name: string; ref: { collectorNumber: number; setCode: string } }[]> = {
    Energy: [],
    "Pokémon": [],
    Trainer: [],
  };

  for (const card of coreCards) {
    const copies = Math.round(card.avgCopies);
    if (copies <= 0) continue;

    const sectionType = sectionMap[card.category];
    // Parse card ID back to setCode-number for buildCardIdMap compatibility
    const [setCode, numStr] = card.id.split("-");
    const collectorNumber = Number(numStr) || 0;
    sections[sectionType].push({
      count: copies,
      name: card.name,
      ref: { collectorNumber, setCode },
    });
  }

  const syntheticDecklist = {
    computedTotal: Object.values(sections).flat().reduce((sum, e) => sum + e.count, 0),
    sections: [
      { declaredCount: 0, entries: sections["Pokémon"], type: "Pokémon" as const },
      { declaredCount: 0, entries: sections.Trainer, type: "Trainer" as const },
      { declaredCount: 0, entries: sections.Energy, type: "Energy" as const },
    ],
  };

  return scoreDeck(syntheticDecklist, roleMap);
}
