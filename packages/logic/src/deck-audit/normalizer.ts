/**
 * Energy Name Normalizer — maps TCG Live export format to canonical names.
 *
 * TCG Live exports energy as "Basic {P} Energy", "Basic {R} Energy", etc.
 * The ingest pipeline (Limitless) stores them as "Psychic Energy", "Fire Energy", etc.
 * This module normalizes both directions to canonical form.
 */

const ENERGY_TYPE_MAP: ReadonlyMap<string, string> = new Map([
  ["{C}", "Colorless"],
  ["{D}", "Darkness"],
  ["{F}", "Fighting"],
  ["{G}", "Grass"],
  ["{L}", "Lightning"],
  ["{M}", "Metal"],
  ["{N}", "Dragon"],
  ["{P}", "Psychic"],
  ["{R}", "Fire"],
  ["{W}", "Water"],
]);

const TCGLIVE_PATTERN = /^Basic \{([A-Z])\} Energy$/;
const CANONICAL_PATTERN = /^(Colorless|Darkness|Fighting|Grass|Lightning|Metal|Dragon|Psychic|Fire|Water) Energy$/;

/**
 * Build a card count map from a decklist with normalized energy names.
 */
export function buildNormalizedCardMap(
  sections: readonly { entries: readonly { count: number; name: string }[] }[],
): Map<string, number> {
  const cards = new Map<string, number>();
  for (const section of sections) {
    for (const entry of section.entries) {
      const name = normalizeEnergyName(entry.name);
      cards.set(name, (cards.get(name) ?? 0) + entry.count);
    }
  }
  return cards;
}

/**
 * Normalize an energy card name to canonical form (e.g., "Psychic Energy").
 * Returns the original name unchanged if it's not an energy card.
 */
export function normalizeEnergyName(name: string): string {
  // Already canonical?
  if (CANONICAL_PATTERN.test(name)) {
    return name;
  }

  // TCG Live format: "Basic {P} Energy" → "Psychic Energy"
  const match = TCGLIVE_PATTERN.exec(name);
  if (match) {
    const code = `{${match[1]}}`;
    const typeName = ENERGY_TYPE_MAP.get(code);
    if (typeName) {
      return `${typeName} Energy`;
    }
  }

  // Also handle "Basic Fire Energy" or "Fire Energy - Basic" variants
  for (const [, typeName] of ENERGY_TYPE_MAP) {
    if (name.includes(typeName) && name.toLowerCase().includes("energy")) {
      return `${typeName} Energy`;
    }
  }

  return name;
}
