/**
 * Orphan Detector — finds pokemon in the decklist that aren't
 * in the archetype's high-inclusion core cards.
 */
import type { ParsedDecklist } from "../decklist/types.js";
import type { ArchetypeProfile, CoreCard, OrphanWarning } from "./types.js";

const KEY_PARTNER_THRESHOLD = 0.7;

export function detectOrphans(
  decklist: ParsedDecklist,
  profile: ArchetypeProfile,
): readonly OrphanWarning[] {
  const corePokemon = profile.coreCards
    .filter((c: CoreCard) => c.category === "pokemon" && c.weightedInclusion >= KEY_PARTNER_THRESHOLD)
    .map((c: CoreCard) => c.name);

  const result: OrphanWarning[] = [];

  for (const section of decklist.sections) {
    if (section.type !== "Pokémon") continue;
    for (const entry of section.entries) {
      if (corePokemon.includes(entry.name)) continue;
      result.push({
        card: entry.name,
        issue: `${entry.name} does not appear in ${profile.variantName}'s core cards`,
        suggestion: `Consider replacing ${entry.name} with a core pokemon from ${profile.variantName}.`,
      });
    }
  }

  return result;
}
